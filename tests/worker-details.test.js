import { attendanceDashboard, openDashboardAttendance } from '../public/attendance-dashboard.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { workerSummary } from '../public/labour-ui.js';
const attendance = [
  {
    worker_id: 'w',
    work_date: '2026-09-01',
    status: 'Recorded',
    attendance_status: 'Present',
    work_status: 'Working',
    hours: 8,
    earned: 100,
  },
  {
    worker_id: 'w',
    work_date: '2026-10-01',
    status: 'Recorded',
    attendance_status: 'Present',
    work_status: 'Working',
    hours: 8,
    overtime_hours: 2,
    earned: 120,
  },
  {
    worker_id: 'w',
    work_date: '2026-10-02',
    status: 'Recorded',
    attendance_status: 'Half day',
    work_status: 'Idle',
    hours: 4,
    earned: 50,
  },
  {
    worker_id: 'w',
    work_date: '2026-10-03',
    status: 'Voided',
    attendance_status: 'Present',
    hours: 8,
    earned: 999,
  },
  { worker_id: 'other', work_date: '2026-10-04', status: 'Recorded', earned: 999 },
];
const payments = [
  { worker_id: 'w', payment_date: '2026-09-01', status: 'Recorded', amount: 20 },
  { worker_id: 'w', payment_date: '2026-10-01', status: 'Recorded', amount: 80 },
  { worker_id: 'w', payment_date: '2026-10-02', status: 'Voided', amount: 999 },
];
test('worker details isolate worker and exclude voided records from days and balances', () => {
  const s = workerSummary({ attendance, payments }, 'w');
  assert.equal(s.attendedDays, 3);
  assert.equal(s.halfDays, 1);
  assert.equal(s.workingDays, 2);
  assert.equal(s.hours, 20);
  assert.equal(s.overtime, 2);
  assert.equal(s.earned, 270);
  assert.equal(s.paid, 100);
  assert.equal(s.balance, 170);
  assert.equal(s.attendance.length, 4);
});
test('period preserves opening wages and advances; empty periods retain balance', () => {
  const s = workerSummary({ attendance, payments }, 'w', '2026-10-01', '2026-10-31');
  assert.equal(s.opening, 80);
  assert.equal(s.attendedDays, 2);
  assert.equal(s.earned, 170);
  assert.equal(s.balance, 170);
  const empty = workerSummary({ attendance, payments }, 'w', '2026-11-01', '2026-11-30');
  assert.equal(empty.attendedDays, 0);
  assert.equal(empty.opening, 170);
  assert.equal(empty.balance, 170);
});

test('dashboard attendance respects access and counts unmarked workers for today', () => {
  const records = {
      workers: [
        { id: 'w', active: true, name: 'Mason' },
        { id: 'z', active: true, name: 'Helper' },
      ],
      attendance: [
        {
          worker_id: 'w',
          project_id: 'p',
          work_date: '2026-10-30',
          attendance_status: 'Present',
          status: 'Recorded',
          hours: 8,
          stage_title: 'Foundation',
        },
      ],
    },
    props = { records, projects: [{ id: 'p', name: 'Site A' }], day: '2026-10-30' };
  assert.equal(attendanceDashboard({ ...props, can: () => false }), '');
  assert.equal(attendanceDashboard({ ...props, can: (p) => p === 'view:labour' }), '');
  const html = attendanceDashboard({ ...props, can: () => true });
  assert.match(html, /1 workers unmarked/);
  assert.match(html, /1 present/);
  assert.match(html, /Foundation/);
  assert.match(html, /dashboard-mark-attendance/);
});

test('quick attendance saves individual worker activity and uses the common work only as a fallback', async () => {
  const original = globalThis.document;
  let rowMarkup = '',
    saved;
  const row = (id, work) => ({
    dataset: { worker: id },
    querySelector: (key) =>
      key === '[data-include]'
        ? { checked: true }
        : key === '[data-hours]'
          ? { value: '8' }
          : { value: work },
  });
  const form = {
      elements: {
        project_id: { value: 'p' },
        milestone_id: { value: '', innerHTML: '' },
        work_description: { value: 'General site preparation' },
      },
      querySelectorAll: () => [row('a', 'Foundation reinforcement'), row('b', '   ')],
    },
    error = { textContent: '' };
  globalThis.document = {
    querySelector: (key) =>
      key === '#dashboard-attendance-form'
        ? form
        : key === '#dashboard-muster-rows'
          ? {
              set innerHTML(value) {
                rowMarkup = value;
              },
            }
          : error,
  };
  try {
    openDashboardAttendance({
      records: {
        workers: [
          { id: 'a', name: 'Ram', active: true, project_id: 'p' },
          { id: 'b', name: 'Shyam', active: true, project_id: 'p' },
        ],
        attendance: [],
        attendance_stages: [],
      },
      projects: [{ id: 'p', name: 'Building' }],
      can: () => true,
      day: '2026-11-01',
      modal() {},
      close() {},
      refresh: async () => {},
      toast() {},
      api: async (path, method, body) => {
        saved = body;
      },
    });
    assert(rowMarkup.includes('Work done / activity'));
    assert.match(rowMarkup, /data-worker-work/);
    await form.onsubmit({ preventDefault() {}, submitter: { disabled: false } });
    assert.equal(saved.entries[0].work_description, 'Foundation reinforcement');
    assert.equal(saved.entries[1].work_description, 'General site preparation');
    assert.equal(saved.entries[0].worker_id, 'a');
  } finally {
    globalThis.document = original;
  }
});
