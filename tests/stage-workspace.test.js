import { stageChatMessages } from '../public/stage-chat.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadStageWorkspace, stageWorkspaceTabs } from '../public/stage-workspace.js';
test('stage tabs respect independent financial and stock permissions', () => {
  assert.deepEqual(
    stageWorkspaceTabs(() => false),
    ['Overview', 'Work', 'Work packages'],
  );
  assert(!stageWorkspaceTabs((p) => p === 'view:labour').includes('Expenses'));
  assert(stageWorkspaceTabs((p) => p === 'create:procurement').includes('Materials'));
});
function fixture(tab, permissions) {
  let html = '';
  const content = {
      isConnected: true,
      set innerHTML(value) {
        html = value;
      },
      querySelector: () => null,
      querySelectorAll: () => [],
    },
    root = {
      innerHTML: '',
      querySelector: (s) =>
        s === '#stage-workspace-content' ? content : { onclick: null, addEventListener() {} },
      querySelectorAll: () => [],
    };
  const stage = { id: 's', project_id: 'p', title: 'Clearance', progress: 20, history: [] };
  return {
    root,
    stages: [stage],
    read: () => html,
    stage,
    project: { id: 'p', name: 'Project' },
    tab,
    can: (p) => permissions.includes(p),
    api: async () => ({}),
    data: {
      daily_reports: [
        {
          id: 'r',
          project_id: 'p',
          milestone_id: 's',
          activity: 'VISIBLE WORK',
          notes: 'Done',
          status: 'Pending',
        },
        { id: 'x', project_id: 'p', milestone_id: 'other', activity: 'OTHER STAGE SECRET' },
        { id: 'z', project_id: 'other', milestone_id: 's', activity: 'OTHER PROJECT SECRET' },
      ],
      expenses: [
        {
          project_id: 'p',
          milestone_id: 's',
          amount: 4321,
          status: 'Approved',
          description: 'PRIVATE COST',
        },
      ],
    },
    labour: { attendance: [], workers: [] },
    procurement: { requests: [] },
    money: String,
    enhanceDataTables() {},
  };
}
test('stage work view isolates project and stage records', async () => {
  const f = fixture('Work', []);
  await loadStageWorkspace(f);
  assert.match(f.read(), /VISIBLE WORK/);
  assert.doesNotMatch(f.read(), /SECRET|PRIVATE COST/);
});
test('stage finance view hides costs without permission', async () => {
  const f = fixture('Expenses', []);
  await loadStageWorkspace(f);
  assert.doesNotMatch(f.read(), /4321|PRIVATE COST/);
  const permitted = fixture('Expenses', ['view:expenses']);
  await loadStageWorkspace(permitted);
  assert.match(permitted.read(), /PRIVATE COST/);
  assert.match(permitted.read(), /4321/);
});

test('chat renders own messages, escaped captions and compact photo previews', () => {
  const html = stageChatMessages(
    [
      {
        id: 'm',
        actor_id: 'u',
        actor_name: 'User',
        message: '<script>test</script>',
        created_at: '2026-10-31T08:00:00Z',
        attachments: [{ id: 'file', name: '<photo>.png' }],
      },
    ],
    'u',
  );
  assert.match(html, /stage-chat-bubble mine/);
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /api\/stage-chat-files\/file/);
  assert.match(html, /data-stage-photo="file"/);
});
