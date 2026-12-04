import test from 'node:test';
import assert from 'node:assert/strict';
import { loadScreenData, overviewIncludes } from '../public/screen-data.js';

test('screens load their own dependencies and clear data from the previous screen', async () => {
  const calls = [];
  const options = {
    api: async (path) => {
      calls.push(path);
      return {};
    },
    can: () => true,
    pageAllowed: () => true,
    director: true,
  };
  const profile = await loadScreenData({ ...options, page: 'Profile' });
  assert.deepEqual(calls, []);
  assert.deepEqual(profile.commerce.bills, []);
  await loadScreenData({ ...options, page: 'Accounts' });
  assert(calls.includes('commerce'));
  assert(!calls.includes('labour'));
  assert(!calls.includes('users'));
  assert.equal(overviewIncludes('Profile'), 'projects');
  assert.equal(overviewIncludes('Daily progress'), 'projects,tasks');
});
