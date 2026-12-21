import test from 'node:test';
import assert from 'node:assert/strict';
import { labourView, bindLabour } from '../public/labour-ui.js';
test('attendance UI displays review controls, state and history without exposing wages', () => {
  const saved = globalThis.document,
    button = { dataset: { labourTab: 'Attendance' } },
    date = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kathmandu',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  let html = '';
  const ctx = {
    can: (p) => ['view:labour', 'verify:attendance'].includes(p),
    projects: [{ id: 'p', name: 'Test site' }],
    records: {
      workers: [
        { id: 'w', project_id: 'p', name: '<worker>', code: 'WKR-1', trade: 'Mason', active: true },
      ],
      attendance: [
        {
          id: 'a',
          worker_id: 'w',
          project_id: 'p',
          work_date: date,
          attendance_status: 'Present',
          work_status: 'Working',
          work_description: 'Site work',
          hours: 8,
          overtime_hours: 0,
          status: 'Recorded',
          verification_status: 'Pending',
          can_verify: true,
          earned: '1234.00',
        },
      ],
      payments: [],
      reviews: [{ attendance_id: 'a' }],
      can_view_pay: false,
    },
    groups: [],
    render: () => {
      html = labourView(ctx);
    },
  };
  try {
    globalThis.document = {
      querySelectorAll: (selector) => (selector === '[data-labour-tab]' ? [button] : []),
      querySelector: () => null,
    };
    labourView(ctx);
    bindLabour();
    button.onclick();
    assert.match(html, /Site verification/);
    assert.match(html, /data-attendance-review="a"/);
    assert.match(html, /Review history/);
    assert.match(html, /Pending/);
    assert.match(html, /&lt;worker&gt;/);
    assert.doesNotMatch(html, /1234/);
    assert.match(html, /approved batch in Payroll/);
    ctx.records.attendance[0].can_verify = false;
    ctx.records.attendance[0].verification_block_reason =
      'You recorded this attendance. Another verifier is required.';
    html = labourView(ctx);
    assert.doesNotMatch(html, /data-attendance-review=/);
    assert.match(html, /Another verifier is required/);
    assert.doesNotMatch(html, /How attendance verification works/);
  } finally {
    globalThis.document = saved;
  }
});
