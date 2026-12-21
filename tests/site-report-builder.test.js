import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { createSiteReportBuilder } from '../site-report-builder.js';

const project = {
  id: 'project',
  name: 'Bridge project',
  code: 'BR-01',
  location: 'Kaski',
  manager: 'Manager',
};
const creator = {
  id: 'creator',
  name: 'Site supervisor',
  role: 'site_supervisor',
  permissions: [
    'create:daily_reports',
    'view:labour',
    'create:equipment',
    'view:safety',
    'view:quality',
  ],
};
const reviewer = {
  id: 'reviewer',
  name: 'Project manager',
  role: 'project_manager',
  permissions: ['approve:daily_reports'],
};
const setup = () => {
  const memory = {
    projects: [project],
    daily_reports: [
      {
        id: 'progress',
        project_id: project.id,
        report_date: '2026-11-03',
        activity: 'Foundation concrete',
        quantity: 20,
        unit: 'm3',
        workers: 8,
        weather: 'Clear',
        notes: 'Cube samples collected',
        status: 'Approved',
        attachments: [],
      },
    ],
    tasks: [
      {
        id: 'task',
        project_id: project.id,
        title: 'Inspect reinforcement',
        assignee: 'Engineer',
        due_date: '2026-11-03',
        priority: 'High',
        status: 'Done',
      },
    ],
  };
  const service = createSiteReportBuilder({
    pool: null,
    memory,
    labour: {
      auditData: async () => ({
        labour_workers: [
          { id: 'worker', project_id: project.id, name: 'Worker One', trade: 'Mason' },
        ],
        labour_attendance: [
          {
            id: 'attendance',
            project_id: project.id,
            worker_id: 'worker',
            work_date: '2026-11-03',
            status: 'Recorded',
            attendance_status: 'Present',
            work_status: 'Worked',
            hours: 8,
            overtime_hours: 2,
            work_description: 'Formwork',
            verification_status: 'Verified',
            earned: 999999,
          },
        ],
      }),
    },
    siteResources: {
      handle: async () => ({
        equipment: [{ id: 'machine', name: 'Excavator' }],
        equipment_logs: [
          {
            id: 'log',
            equipment_id: 'machine',
            log_date: '2026-11-03',
            status: 'Working',
            work_description: 'Excavation',
            opening_meter: 10,
            closing_meter: 18,
            fuel_quantity: 20,
            fuel_cost: 999999,
            approval_status: 'Approved',
          },
        ],
        materials: [{ id: 'cement', name: 'Cement', unit: 'bags' }],
        material_transactions: [
          {
            id: 'movement',
            material_id: 'cement',
            transaction_date: '2026-11-03',
            type: 'Issue',
            quantity: '30.250000',
            reference: 'ISS-1',
          },
        ],
      }),
    },
    quality: {
      handle: async () => ({
        records: [
          {
            id: 'quality',
            title: 'Concrete inspection',
            status: 'Passed',
            responsible_person: 'Engineer',
            created_at: '2026-11-03T01:00:00Z',
            updated_at: '2026-11-03T02:00:00Z',
          },
        ],
      }),
    },
    safety: {
      handle: async () => ({
        records: [
          {
            id: 'safety',
            title: 'Excavation edge',
            status: 'Closed',
            responsible_person: 'Supervisor',
            occurred_on: '2026-11-03',
            updated_at: '2026-11-03T03:00:00Z',
          },
        ],
      }),
    },
  });
  return { memory, service };
};

test('builder snapshots operational registers without cost fields and enforces independent review', async () => {
  const { service } = setup();
  const draft = await service.handle({
    method: 'POST',
    body: { project_id: project.id, report_date: '2026-11-03' },
    user: creator,
    allowed: () => true,
  });
  assert.equal(draft.version, 1);
  assert.equal(draft.snapshot.progress.length, 1);
  assert.equal(draft.snapshot.labour.summary.workers, 1);
  assert.equal(draft.snapshot.labour.summary.overtime_hours, 2);
  assert.equal(draft.snapshot.equipment[0].name, 'Excavator');
  assert.equal(draft.snapshot.materials[0].material_name, 'Cement');
  assert.equal(draft.snapshot.safety.length, 1);
  assert.equal(draft.snapshot.quality.length, 1);
  assert(!JSON.stringify(draft).includes('999999'));

  const edited = await service.handle({
    method: 'PATCH',
    id: draft.id,
    body: {
      action: 'save',
      revision: draft.revision,
      executive_summary: 'Foundation work completed safely.',
      delay_notes: 'No delay.',
      lookahead: 'Start column reinforcement.',
      activity_lines: [
        {
          activity: 'Foundation concrete',
          location: 'Pier 1',
          work_package: 'BOQ 4.2',
          planned_quantity: 25,
          achieved_quantity: 20,
          unit: 'm3',
          responsible_person: 'Site engineer',
          remarks: 'Cube samples collected',
        },
      ],
      delays: [
        {
          category: 'Material',
          description: 'Late aggregate delivery',
          lost_hours: 2,
          owner: 'Supplier',
          corrective_action: 'Confirm next dispatch',
          status: 'Open',
        },
      ],
      site_instructions: [
        {
          reference: 'SI-01',
          instruction: 'Protect completed concrete',
          issued_by: 'Consultant',
          responsible_person: 'Supervisor',
          status: 'Open',
        },
      ],
      tomorrow_plan: [
        {
          activity: 'Column reinforcement',
          location: 'Pier 1',
          planned_quantity: 2,
          unit: 'columns',
          planned_workers: 6,
          materials_equipment: 'Rebar and crane',
          responsible_person: 'Site engineer',
        },
      ],
    },
    user: creator,
    allowed: () => true,
  });
  assert.equal(edited.revision, 2);
  assert.equal(edited.snapshot.progress[0].activity, 'Foundation concrete');
  assert.equal(edited.activity_lines[0].variance, -5);
  assert.equal(edited.activity_lines[0].location, 'Pier 1');
  assert.equal(edited.delays[0].lost_hours, 2);
  assert.equal(edited.site_instructions[0].reference, 'SI-01');
  assert.equal(edited.tomorrow_plan[0].planned_workers, 6);
  const submitted = await service.handle({
    method: 'PATCH',
    id: draft.id,
    body: { action: 'submit', revision: edited.revision },
    user: creator,
    allowed: () => true,
  });
  assert.equal(submitted.status, 'Pending');
  await assert.rejects(
    service.handle({
      method: 'PATCH',
      id: draft.id,
      body: { action: 'approve', revision: submitted.revision },
      user: { ...creator, permissions: [...creator.permissions, 'approve:daily_reports'] },
      allowed: () => true,
    }),
    (error) => error.status === 403,
  );
  const approved = await service.handle({
    method: 'PATCH',
    id: draft.id,
    body: { action: 'approve', revision: submitted.revision, review_note: 'Checked' },
    user: reviewer,
    allowed: () => true,
  });
  assert.equal(approved.status, 'Approved');
  await assert.rejects(
    service.handle({
      method: 'PATCH',
      id: draft.id,
      body: { action: 'save', revision: 1, executive_summary: 'Stale' },
      user: creator,
      allowed: () => true,
    }),
    (error) => error.status === 409,
  );
});

test('approved snapshot exports branded PDF and Excel and permits a new dated version', async () => {
  const { service } = setup();
  const first = await service.handle({
    method: 'POST',
    body: { project_id: project.id, report_date: '2026-11-03' },
    user: creator,
    allowed: () => true,
  });
  const pdf = await service.document(first.id, 'pdf', creator, () => true);
  const excel = await service.document(first.id, 'xlsx', creator, () => true);
  assert.equal(pdf.buffer.subarray(0, 5).toString(), '%PDF-');
  assert.equal(excel.buffer.subarray(0, 2).toString(), 'PK');
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(excel.buffer);
  assert.equal(workbook.getWorksheet('Materials').getCell('C2').value, 30.25);
  assert.equal(workbook.getWorksheet('Equipment').getCell('D2').value, 20);
  assert.match(pdf.filename, /BR-01-site-report-2026-11-03-v1\.pdf/);
  await service.handle({
    method: 'PATCH',
    id: first.id,
    body: { action: 'submit', revision: first.revision },
    user: creator,
    allowed: () => true,
  });
  const pending = (
    await service.handle({ method: 'GET', body: {}, user: creator, allowed: () => true })
  ).records[0];
  await service.handle({
    method: 'PATCH',
    id: first.id,
    body: { action: 'reject', revision: pending.revision, review_note: 'Add detail' },
    user: reviewer,
    allowed: () => true,
  });
  const second = await service.handle({
    method: 'POST',
    body: { project_id: project.id, report_date: '2026-11-03' },
    user: creator,
    allowed: () => true,
  });
  assert.equal(second.version, 2);
});
