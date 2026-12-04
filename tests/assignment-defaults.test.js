import { test } from 'node:test';
import assert from 'node:assert/strict';
import { selectSingleAssignments } from '../public/assignment-defaults.js';
test('single assignment is selected and dependencies notified; multiple choices stay unset', () => {
  let changes = 0;
  const single = {
      options: [{ value: '' }, { value: 'site-1' }],
      value: '',
      dispatchEvent: () => changes++,
    },
    multiple = {
      options: [{ value: '' }, { value: 'machine-1' }, { value: 'machine-2' }],
      value: '',
      dispatchEvent: () => changes++,
    };
  const root = { querySelectorAll: () => [single, multiple] };
  selectSingleAssignments(root);
  assert.equal(single.value, 'site-1');
  assert.equal(multiple.value, '');
  assert.equal(changes, 1);
  selectSingleAssignments(root);
  assert.equal(changes, 1);
});
