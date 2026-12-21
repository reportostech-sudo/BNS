import { createServer } from 'node:net';

const maxPacket = 1024;
const maxBuffered = 8192;
const protocols = { login: 0x01, heartbeat: 0x13 };
const locations = new Set([0x12, 0x16, 0x22, 0x26]);
const alarms = new Set([0x16, 0x26]);
// WanWay S20 protocol §5.3.1.17. Other GT06 models can reuse these codes.
const wanwayAlarmTypes = new Map([
  [0x01, 'sos'],
  [0x02, 'power_cut'],
  [0x03, 'vibration'],
  [0x04, 'fence_enter'],
  [0x05, 'fence_exit'],
  [0x06, 'overspeed'],
  [0x09, 'movement'],
  [0x0a, 'signal_lost'],
  [0x0b, 'signal_restored'],
  [0x0c, 'power_on'],
  [0x0e, 'low_external_power'],
  [0x0f, 'external_power_protection'],
  [0x11, 'power_off'],
  [0x13, 'tamper'],
  [0x14, 'door'],
  [0x15, 'low_power_shutdown'],
  [0x29, 'rapid_acceleration'],
  [0x2c, 'collision'],
  [0x2d, 'rollover'],
  [0x30, 'harsh_braking'],
  [0x4c, 'sharp_turn'],
]);

// GT06 CRC-ITU uses reflected X.25 over the length through the packet serial.
export function gt06Crc(bytes) {
  let crc = 0xffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0x8408 : 0);
  }
  return crc ^ 0xffff;
}

function frameInfo(buffer) {
  if (buffer.length < 3) return;
  const extended = buffer[0] === 0x79 && buffer[1] === 0x79;
  if (!extended && !(buffer[0] === 0x78 && buffer[1] === 0x78))
    throw Error('Invalid GT06 packet prefix');
  const headerSize = extended ? 4 : 3;
  if (buffer.length < headerSize) return;
  const length = extended ? buffer.readUInt16BE(2) : buffer[2];
  if (length < 5 || length > maxPacket) throw Error('Invalid GT06 packet length');
  const end = headerSize + length + 2;
  if (buffer.length < end) return;
  if (buffer.readUInt16BE(end - 2) !== 0x0d0a) throw Error('Invalid GT06 packet terminator');
  const crcOffset = end - 4;
  return {
    extended,
    end,
    type: buffer[headerSize],
    serial: buffer.readUInt16BE(end - 6),
    data: buffer.subarray(headerSize + 1, end - 6),
    valid: gt06Crc(buffer.subarray(2, crcOffset)) === buffer.readUInt16BE(crcOffset),
  };
}

function acknowledge({ extended, type, serial }) {
  const headerSize = extended ? 4 : 3;
  const packet = Buffer.alloc(headerSize + 7, extended ? 0x79 : 0x78);
  if (extended) packet.writeUInt16BE(5, 2);
  else packet[2] = 5;
  packet[headerSize] = type;
  packet.writeUInt16BE(serial, headerSize + 1);
  packet.writeUInt16BE(gt06Crc(packet.subarray(2, headerSize + 3)), headerSize + 3);
  packet.writeUInt16BE(0x0d0a, headerSize + 5);
  return packet;
}

function gpsTime(data) {
  const [year, month, day, hour, minute, second] = data;
  const date = new Date(Date.UTC(2000 + year, month - 1, day, hour, minute, second));
  if (
    date.getUTCFullYear() !== 2000 + year ||
    date.getUTCMonth() + 1 !== month ||
    date.getUTCDate() !== day ||
    date.getUTCHours() !== hour ||
    date.getUTCMinutes() !== minute ||
    date.getUTCSeconds() !== second
  )
    return null;
  return date.toISOString();
}

function gpsFix(data, ignition, recordedAt) {
  if (data.length < 18 || !recordedAt) return null;
  const flags = data.readUInt16BE(16);
  if (!(flags & 0x1000)) return null;
  const latitude = ((flags & 0x0400 ? 1 : -1) * data.readUInt32BE(7)) / 1800000;
  const longitude = ((flags & 0x0800 ? -1 : 1) * data.readUInt32BE(11)) / 1800000;
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
  const heading = flags & 0x03ff;
  return {
    recorded_at: recordedAt,
    latitude,
    longitude,
    speed_kph: data[15],
    heading_deg: heading <= 360 ? heading : null,
    ignition_on: ignition,
    satellites: data[6] & 0x0f,
  };
}

function wanwayAlarm(data, recordedAt) {
  const status = 19 + data[18];
  if (!recordedAt || data[18] !== 8 || data.length !== status + 5) return null;
  const language = data[status + 4];
  const kind = wanwayAlarmTypes.get(data[status + 3]);
  return kind && (language === 1 || language === 2) ? { kind, recorded_at: recordedAt } : null;
}

export async function startGt06Listener({ host, port, record, onError }) {
  const sockets = new Set();
  const server = createServer({ highWaterMark: 4096 }, (socket) => {
    sockets.add(socket);
    socket.once('close', () => sockets.delete(socket));
    socket.setTimeout(20000, () => socket.destroy());
    socket.on('error', () => {});
    async function read() {
      let buffer = Buffer.alloc(0);
      let imei;
      let ignition = null;
      for await (const chunk of socket) {
        if (buffer.length + chunk.length > maxBuffered) break;
        buffer = Buffer.concat([buffer, chunk]);
        let packet;
        try {
          packet = frameInfo(buffer);
        } catch {
          break;
        }
        while (packet) {
          buffer = buffer.subarray(packet.end);
          if (packet.valid && !socket.destroyed) {
            if (packet.type === protocols.login) {
              const terminal = packet.data.subarray(0, 8).toString('hex');
              if (!/^0[0-9]{15}$/.test(terminal)) return;
              imei = terminal.slice(1);
              ignition = null;
              if (!(await record(imei))) return;
              socket.setTimeout(15 * 60_000);
              socket.write(acknowledge(packet));
            } else if (!imei) return;
            else if (packet.type === protocols.heartbeat && packet.data.length >= 1) {
              ignition = Boolean(packet.data[0] & 0x02);
              const [terminal, battery, signal, extension] = packet.data;
              let health = null;
              if (packet.data.length >= 5 && signal <= 4 && battery <= 6) {
                health = {
                  battery_level: battery,
                  signal_level: signal,
                  charging: Boolean(terminal & 0x04),
                };
              } else if (packet.data.length === 5 && signal <= 4 && (battery & 0xf0) === 0xf0) {
                // The WanWay status variant uses the voltage grade and extension bytes for input voltage.
                health = {
                  signal_level: signal,
                  external_voltage: (((battery & 0x0f) << 8) | extension) / 10,
                  charging: Boolean(terminal & 0x04),
                };
              }
              if (!(await record(imei, null, ignition, health))) return;
              socket.write(acknowledge(packet));
            } else if (locations.has(packet.type)) {
              const time = gpsTime(packet.data);
              const fix = gpsFix(packet.data, ignition, time);
              const alarm = packet.type === 0x26 && wanwayAlarm(packet.data, time);
              const matched = alarm
                ? await record(imei, fix, null, null, alarm)
                : await record(imei, fix);
              if (!matched) return;
              if (alarms.has(packet.type)) socket.write(acknowledge(packet));
            }
          }
          try {
            packet = frameInfo(buffer);
          } catch {
            return;
          }
        }
      }
    }
    read()
      .catch((error) => {
        if (!socket.destroyed && error.status !== 503) onError?.(error);
      })
      .finally(() => socket.destroy());
  });
  server.maxConnections = 128;
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.off('error', reject);
      resolve();
    });
  });
  server.on('error', (error) => onError?.(error));
  return {
    address: server.address(),
    close() {
      return new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
        for (const socket of sockets) socket.destroy();
      });
    },
  };
}
