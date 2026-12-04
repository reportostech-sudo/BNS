import test from 'node:test';
import assert from 'node:assert/strict';
import { validateSchedule } from '../timeline.js';
const a = { id: 'a', project_id: 'p', progress: 0, dependencies: [] },
  b = { id: 'b', project_id: 'p', progress: 0, dependencies: ['a'] };
test('dependencies reject cross-project, self references and cycles', () => {
  assert.throws(() => validateSchedule({ ...a, dependencies: ['a'] }, [a, b]), /other milestones/);
  assert.throws(
    () => validateSchedule({ ...a, dependencies: ['x'] }, [a, b, { id: 'x', project_id: 'q' }]),
    /other milestones/,
  );
  assert.throws(() => validateSchedule({ ...a, dependencies: ['b'] }, [a, b]), /cycle/);
  assert.throws(() => validateSchedule({ ...b, dependencies: ['a', 'a'] }, [a, b]), /unique/);
});
test('finish-to-start progression and reopening protect downstream work', () => {
  assert.throws(() => validateSchedule({ ...b, progress: 10 }, [a, b]), /Complete predecessor/);
  assert.doesNotThrow(() => validateSchedule({ ...b, progress: 10 }, [{ ...a, progress: 100 }, b]));
  assert.throws(
    () => validateSchedule(a, [a, { ...b, progress: 10 }]),
    /dependent milestone has started/,
  );
});
test('blockers require accountability and must be resolved before completion', () => {
  assert.throws(
    () => validateSchedule({ ...a, blocker_reason: 'Missing drawing' }, [a]),
    /responsible person/,
  );
  assert.throws(
    () =>
      validateSchedule(
        {
          ...a,
          progress: 100,
          blocker_reason: 'Missing drawing',
          blocker_owner: 'Engineer',
          blocker_due: '2026-11-01',
        },
        [a],
      ),
    /Resolve/,
  );
  assert.throws(
    () => validateSchedule({ ...a, actual_start: '2026-10-02', actual_finish: '2026-10-01' }, [a]),
    /precede/,
  );
});
