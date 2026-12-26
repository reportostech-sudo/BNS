import { test } from 'node:test';
import assert from 'node:assert/strict';
import { labourTodaySnapshot } from '../public/labour-today.js';
test('today labour details use attendance site, include present and half-day workers, exclude absent and voided', () => {
  const day = '2026-10-28',
    base = {
      work_date: day,
      status: 'Recorded',
      attendance_status: 'Present',
      project_id: 'site-b',
      work_description: 'Basement reinforcement',
      hours: 8,
    };
  const snapshot = labourTodaySnapshot({
    day,
    projects: [
      { id: 'site-a', name: 'Road site' },
      { id: 'site-b', name: 'Building site' },
    ],
    workers: [
      { id: 'worker-1', name: 'Ram', project_id: 'site-a', trade: 'Steel fixer' },
      { id: 'worker-2', name: 'Sita', trade: 'Mason' },
    ],
    attendance_stages: [{ id: 'stage-b', project_id: 'site-b', title: 'Current stage title' }],
    attendance: [
      {
        ...base,
        id: '1',
        worker_id: 'worker-1',
        milestone_id: 'stage-b',
        stage_title: 'Recorded stage title',
      },
      {
        ...base,
        id: '2',
        worker_id: 'worker-2',
        milestone_id: 'stage-b',
        attendance_status: 'Half day',
        hours: 4,
      },
      { ...base, id: '3', worker_id: 'absent', attendance_status: 'Absent' },
      { ...base, id: '4', worker_id: 'voided', status: 'Voided' },
      { ...base, id: '5', worker_id: 'yesterday', work_date: '2026-10-27' },
    ],
    groups: [{ work_date: day, workers: 12, project_id: 'site-b', trade: 'Masons' }],
  });
  assert.equal(snapshot.workerCount, 2);
  assert.equal(snapshot.present[0].worker_name, 'Ram');
  assert.equal(snapshot.present[0].site_name, 'Building site');
  assert.equal(snapshot.present[0].stage_title, 'Recorded stage title');
  assert.equal(snapshot.present[1].stage_title, 'Current stage title');
  assert.equal(snapshot.present[0].work_description, 'Basement reinforcement');
  assert.equal(snapshot.groups.length, 1);
  assert.equal(snapshot.recordedCount, 3);
});
