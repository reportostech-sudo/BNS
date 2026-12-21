import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildReplayTimeline } from '../public/vehicle-route-replay.js';

test('replay starts at the oldest fix and skips long gaps without changing recorded speeds', () => {
  const start = Date.parse('2026-12-15T10:00:00Z');
  const fix = (minutes, speed) => ({
    fix_at: new Date(start + minutes * 60000).toISOString(),
    position: { latitude: 27.7, longitude: 85.3, speed_kph: speed },
  });
  const frames = buildReplayTimeline([fix(28, null), fix(3, 21), fix(1, 7)]);
  assert.deepEqual(
    frames.map((frame) => frame.index),
    [2, 1, 0],
  );
  assert.deepEqual(
    frames.map((frame) => frame.elapsed),
    [0, 120000, 125000],
  );
  assert.deepEqual(
    frames.map((frame) => frame.jump),
    [false, false, true],
  );
  assert.deepEqual(
    frames.map((frame) => frame.position.speed_kph),
    [7, 21, null],
  );
});
