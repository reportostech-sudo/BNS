import test from 'node:test';
import assert from 'node:assert/strict';
import { stageFinish, stageDayCount, stageStartOnOrAfter } from '../public/stage-calendar.js';
test('stage targets count inclusive working days with selectable weekly off-days', () => {
  assert.equal(stageFinish('2026-10-30', 3, 'all'), '2026-11-01');
  assert.equal(stageFinish('2026-10-30', 3, 'sat'), '2026-11-02');
  assert.equal(stageFinish('2026-10-30', 3, 'sat_sun'), '2026-11-03');
  assert.equal(stageDayCount('2026-10-30', '2026-11-03', 'sat_sun'), 3);
  assert.equal(stageFinish('2026-10-30', 1), '2026-10-30');
  for (const n of [0, -1, 1.5, 3661, 'abc']) assert.throws(() => stageFinish('2026-10-30', n));
  assert.throws(() => stageFinish('2026-10-31', 1, 'sat'));
});

test('a suggested start uses the previous planned finish or the next working date', () => {
  assert.equal(stageStartOnOrAfter('2026-10-31'), '2026-10-31');
  assert.equal(stageStartOnOrAfter('2026-10-31', 'sat_sun'), '2026-11-02');
  assert.equal(stageStartOnOrAfter('2026-10-31', 'sat_sun', ['2026-11-02']), '2026-11-03');
});
