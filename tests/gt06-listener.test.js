import assert from 'node:assert/strict';
import { on, once } from 'node:events';
import { createConnection } from 'node:net';
import { test } from 'node:test';
import { gt06Crc, startGt06Listener } from '../gt06-listener.js';

function frame(type, data, serial, extended = false) {
  const length = extended ? Buffer.from([0, data.length + 5]) : Buffer.from([data.length + 5]);
  const content = Buffer.concat([length, Buffer.from([type]), data, Buffer.from([0, serial])]);
  const crc = Buffer.alloc(2);
  crc.writeUInt16BE(gt06Crc(content));
  return Buffer.concat([
    Buffer.alloc(2, extended ? 0x79 : 0x78),
    content,
    crc,
    Buffer.from([13, 10]),
  ]);
}

async function waitForFrame(socket, expected) {
  let received = Buffer.alloc(0);
  for await (const [chunk] of on(socket, 'data', { signal: AbortSignal.timeout(3000) })) {
    received = Buffer.concat([received, chunk]);
    if (received.includes(expected)) return;
  }
}

test(
  'direct GT06 handles fragmented login, signed GPS, heartbeat, and invalid packets',
  { timeout: 6000 },
  async () => {
    const reports = [];
    const alarms = [];
    const reported = Promise.withResolvers();
    const imei = '353413532150362';
    const listener = await startGt06Listener({
      host: '127.0.0.1',
      port: 0,
      record: async (device, position, ignition, health, alarm) => {
        if (device !== imei) return false;
        if (alarm) alarms.push({ position, alarm });
        reports.push([device, position, ignition, health]);
        if (position) reported.resolve();
        return true;
      },
      onError: reported.reject,
    });
    try {
      const connect = () => createConnection({ host: '127.0.0.1', port: listener.address.port });
      const unknown = connect();
      unknown.write(frame(0x01, Buffer.from('0999999999999999', 'hex'), 1));
      await once(unknown, 'close', { signal: AbortSignal.timeout(3000) });
      assert.deepEqual(reports, []);

      const socket = connect();
      const login = Buffer.from('78780d01035341353215036200022d060d0a', 'hex');
      const loginResponse = once(socket, 'data', { signal: AbortSignal.timeout(3000) });
      socket.write(login.subarray(0, 5));
      socket.write(login.subarray(5));
      assert.equal((await loginResponse)[0].toString('hex'), '787805010002eb470d0a');

      const gps = Buffer.alloc(18);
      gps.set([26, 12, 15, 10, 15, 0, 0xc8]);
      gps.writeUInt32BE(27.5 * 1800000, 7);
      gps.writeUInt32BE(85.25 * 1800000, 11);
      gps[15] = 42;
      gps.writeUInt16BE(0x1800 | 123, 16);
      const bad = frame(0x22, gps, 4);
      bad[11] ^= 1;
      socket.write(
        Buffer.concat([
          frame(0x13, Buffer.from([6, 5, 3, 0, 0]), 3),
          frame(0x13, Buffer.from([6, 0xf0, 2, 0x74, 2]), 4),
          bad,
          frame(0x22, gps, 5, true),
        ]),
      );
      await Promise.race([
        reported.promise,
        new Promise((_, reject) => {
          AbortSignal.timeout(3000).addEventListener('abort', () =>
            reject(Error('GT06 position was not recorded')),
          );
        }),
      ]);
      assert.deepEqual(reports, [
        [imei, undefined, undefined, undefined],
        [imei, null, true, { battery_level: 5, signal_level: 3, charging: true }],
        [imei, null, true, { external_voltage: 11.6, signal_level: 2, charging: true }],
        [
          imei,
          {
            recorded_at: '2026-12-15T10:15:00.000Z',
            latitude: -27.5,
            longitude: -85.25,
            speed_kph: 42,
            heading_deg: 123,
            ignition_on: true,
            satellites: 8,
          },
          undefined,
          undefined,
        ],
      ]);

      const alarmPacket = Buffer.alloc(32);
      gps.copy(alarmPacket);
      alarmPacket.writeUInt16BE(0x0800 | 123, 16); // The alarm has no valid GPS fix.
      alarmPacket[18] = 8;
      alarmPacket.set([0x12, 6, 4, 0x2c, 2], 27);
      let response = waitForFrame(socket, frame(0x26, Buffer.alloc(0), 6));
      socket.write(frame(0x26, alarmPacket, 6));
      await response;
      alarmPacket[30] = 0x4c;
      response = waitForFrame(socket, frame(0x26, Buffer.alloc(0), 7));
      socket.write(frame(0x26, alarmPacket, 7));
      await response;
      assert.deepEqual(alarms, [
        { position: null, alarm: { kind: 'collision', recorded_at: '2026-12-15T10:15:00.000Z' } },
        { position: null, alarm: { kind: 'sharp_turn', recorded_at: '2026-12-15T10:15:00.000Z' } },
      ]);
    } finally {
      await listener.close();
    }
  },
);
