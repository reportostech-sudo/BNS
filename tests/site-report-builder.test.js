import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { createSiteReportBuilder } from '../site-report-builder.js';
import { siteReportTables } from '../public/daily-site-report-format.js';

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
    'verify:site_reports',
    'manage:timeline',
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
const preparer = {
  ...creator,
  id: 'preparer',
  permissions: creator.permissions.filter((permission) => permission !== 'verify:site_reports'),
};
const setup = () => {
  const memory = {
    projects: [project],
    project_milestones: [
      {
        id: 'stage',
        project_id: project.id,
        title: 'Gabion wall',
        history: [
          {
            action: 'Completion updated',
            at: '2026-11-03T09:00:00Z',
            previous_progress: 20,
            progress: 30,
          },
        ],
      },
    ],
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
          {
            id: 'worker',
            project_id: project.id,
            name: 'Worker One',
            trade: 'Mason',
            report_skill: 'Skilled',
            report_gender: 'Female',
          },
          {
            id: 'supervisor',
            project_id: project.id,
            name: 'Supervisor',
            trade: 'Site Supervisor',
          },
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
          {
            id: 'supervisor-attendance',
            project_id: project.id,
            worker_id: 'supervisor',
            work_date: '2026-11-03',
            status: 'Recorded',
            attendance_status: 'Present',
            work_status: 'Working',
            hours: 8,
          },
        ],
      }),
    },
    siteResources: {
      handle: async () => ({
        equipment: [
          { id: 'machine', name: 'Excavator', project_id: project.id, meter_unit: 'Hours' },
          { id: 'idle', name: 'Roller', project_id: project.id },
          { id: 'transferred', name: 'Moved pickup', project_id: project.id },
        ],
        equipment_transfers: [
          {
            equipment_id: 'transferred',
            from_project_id: 'head-office',
            to_project_id: project.id,
            transfer_date: '2026-11-04',
          },
        ],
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
        materials: [{ id: 'cement', name: 'Cement', unit: 'bags', opening_stock: 100 }],
        material_use_events: [
          {
            material_id: 'cement',
            event_date: '2026-11-03',
            type: 'Consumed',
            status: 'Approved',
            quantity: '20',
          },
          {
            material_id: 'cement',
            event_date: '2026-11-03',
            type: 'Waste',
            status: 'Pending',
            quantity: '2',
          },
        ],
        material_transactions: [
          {
            id: 'movement',
            material_id: 'cement',
            transaction_date: '2026-11-03',
            type: 'Issue',
            quantity: '30.250000',
            reference: 'ISS-1',
          },
          {
            material_id: 'cement',
            transaction_date: '2026-11-02',
            type: 'Receipt',
            quantity: '10',
          },
          {
            material_id: 'cement',
            transaction_date: '2026-11-03',
            type: 'Receipt',
            quantity: '7.5',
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

test('stage and task entries reuse the project draft, preserve saved work, and validate project scope', async () => {
  const { service } = setup();
  const access = { user: preparer, allowed: (id) => id === project.id };
  const body = {
    project_id: project.id,
    report_date: '2026-11-02',
    milestone_id: 'stage',
    resume: true,
  };
  await assert.rejects(
    service.handle({ ...access, method: 'POST', body: { ...body, milestone_id: 'another-stage' } }),
    { status: 404 },
  );
  const draft = await service.handle({ ...access, method: 'POST', body });
  assert.equal(draft.activity_lines[0].milestone_id, 'stage');
  assert.equal(draft.activity_lines[0].activity, 'Gabion wall');
  assert.equal(draft.activity_lines[0].achieved_quantity, undefined);
  const edited = await service.handle({
    ...access,
    method: 'PATCH',
    id: draft.id,
    body: {
      action: 'save',
      revision: draft.revision,
      executive_summary: 'Verified work',
      activity_lines: [{ ...draft.activity_lines[0], achieved_quantity: 5, unit: 'm³' }],
    },
  });
  const reopened = await service.handle({ ...access, method: 'POST', body });
  assert.equal(reopened.id, draft.id);
  assert.equal(reopened.revision, edited.revision);
  assert.equal(reopened.activity_lines[0].achieved_quantity, 5);
  const withTask = await service.handle({
    ...access,
    method: 'POST',
    body: { ...body, milestone_id: '', task_id: 'task' },
  });
  assert.equal(withTask.id, draft.id);
  assert.equal(withTask.activity_lines[0].task_id, 'task');
  assert.ok(withTask.activity_lines.some((line) => line.achieved_quantity === 5));
  const stageHistory = await service.handle({
    ...access,
    method: 'GET',
    body: { milestone_id: 'stage' },
  });
  assert.deepEqual(
    stageHistory.records.map((report) => report.id),
    [draft.id],
  );
});

test('builder snapshots operational registers without cost fields and enforces independent review', async () => {
  const { service } = setup();
  const draft = await service.handle({
    method: 'POST',
    body: { project_id: project.id, report_date: '2026-11-03' },
    user: preparer,
    allowed: () => true,
  });
  assert.equal(draft.version, 1);
  assert.equal(draft.snapshot.progress.length, 1);
  assert.equal(draft.snapshot.labour.summary.workers, 2);
  assert.equal(draft.snapshot.labour.summary.overtime_hours, 2);
  assert.deepEqual(draft.site_format.manpower, [
    { role: 'Supervisor', count: 1, names: 'Supervisor' },
  ]);
  assert.equal(draft.site_format.labour[0].skilled_female, 1);
  assert.equal(draft.snapshot.equipment[0].name, 'Excavator');
  assert.equal(draft.site_format.equipment[0].working_hours, 8);
  assert.deepEqual(draft.site_format.equipment[1], {
    name: 'Roller',
    status: 'Idle',
    working_hours: 0,
    remarks: 'No equipment log recorded',
  });
  assert.equal(draft.snapshot.materials[0].material_name, 'Cement');
  assert.equal(draft.site_format.materials[0].previous, 110);
  assert.equal(draft.site_format.materials[0].received, 7.5);
  assert.equal(draft.site_format.materials[0].consumed, 20);
  assert.match(
    draft.site_format.materials[0].remarks,
    /Issued from store 30.25 bags · Waste 2 bags/,
  );
  assert.equal(draft.site_format.materials[0].balance, 87.25);
  assert.match(
    draft.activity_lines.find((row) => row.activity === 'Gabion wall').remarks,
    /20% to 30%/,
  );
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
    user: preparer,
    allowed: () => true,
  });
  assert.equal(edited.revision, 2);
  assert.equal(edited.snapshot.progress[0].activity, 'Foundation concrete');
  assert.equal(edited.activity_lines[0].variance, -5);
  assert.equal(edited.activity_lines[0].location, 'Pier 1');
  assert.equal(edited.delays[0].lost_hours, 2);
  assert.equal(edited.site_instructions[0].reference, 'SI-01');
  assert.equal(edited.tomorrow_plan[0].planned_workers, 6);
  await assert.rejects(
    service.handle({
      method: 'PATCH',
      id: draft.id,
      body: { action: 'submit', revision: edited.revision },
      user: preparer,
      allowed: () => true,
    }),
    (error) => error.status === 403,
  );
  const submitted = await service.handle({
    method: 'PATCH',
    id: draft.id,
    body: { action: 'submit', revision: edited.revision },
    user: creator,
    allowed: () => true,
  });
  assert.equal(submitted.status, 'Pending');
  assert.equal(submitted.verified_by_name, creator.name);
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

test('a project manager can record a no-work day while other report sections remain visible', async () => {
  const { service } = setup();
  const draft = await service.handle({
    method: 'POST',
    body: { project_id: project.id, report_date: '2026-11-03' },
    user: preparer,
    allowed: () => true,
  });
  const update = (user, body) =>
    service.handle({
      id: draft.id,
      method: 'PATCH',
      user,
      allowed: () => true,
      body,
    });
  const decision = {
    action: 'day_status',
    revision: draft.revision,
    day_status: 'No work',
    no_work_reason: 'Site closed for heavy rain',
  };
  await assert.rejects(update(reviewer, decision), { status: 403 });
  const marked = await update(creator, decision);
  const tables = siteReportTables(marked);
  assert.deepEqual(tables.find((table) => table.key === 'activity').rows, [
    ['', 'No work performed', '', '', '', '', 'Site closed for heavy rain'],
  ]);
  assert.equal(tables.find((table) => table.key === 'equipment').rows.length, 2);
  const restored = await update(creator, {
    ...decision,
    revision: marked.revision,
    day_status: 'Normal',
  });
  assert.equal(restored.activity_lines.length, draft.activity_lines.length);
  assert.equal(restored.no_work_reason, '');
});

test('approved snapshot exports branded PDF and Excel and permits a new dated version', async () => {
  const { service } = setup();
  const first = await service.handle({
    method: 'POST',
    body: { project_id: project.id, report_date: '2026-11-03' },
    user: creator,
    allowed: () => true,
  });
  await assert.rejects(
    service.document(first.id, 'pdf', creator, () => true),
    (error) => error.status === 409,
  );
  const updated = await service.handle({
    method: 'PATCH',
    id: first.id,
    body: {
      action: 'save',
      revision: first.revision,
      executive_summary: 'Foundation concrete completed',
      site_format: {
        labour: [{ description: 'Formwork', skilled_male: '3', unskilled_female: '2' }],
        visits: [{ visitor: 'Client representative', comments: 'Reviewed the work area' }],
      },
    },
    user: creator,
    allowed: () => true,
  });
  const excel = await service.document(first.id, 'xlsx', creator, () => true);
  assert.equal(excel.buffer.subarray(0, 2).toString(), 'PK');
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(excel.buffer);
  assert.equal(workbook.getWorksheet('Materials').getCell('C2').value, 30.25);
  assert.equal(workbook.getWorksheet('Equipment').getCell('D2').value, 20);
  const main = workbook.getWorksheet('Daily Site Report');
  assert.equal(main.getCell('A3').value, 'DAILY SITE REPORT');
  assert.equal(main.getCell('E9').value, 'Supervisor');
  assert(main.getColumn(2).values.includes('Client representative'));
  assert(main.getColumn(2).values.includes('Labour details'));
  await service.handle({
    method: 'PATCH',
    id: first.id,
    body: { action: 'submit', revision: updated.revision },
    user: creator,
    allowed: () => true,
  });
  const pending = (
    await service.handle({ method: 'GET', body: {}, user: creator, allowed: () => true })
  ).records[0];
  await assert.rejects(
    service.document(first.id, 'pdf', creator, () => true),
    (error) => error.status === 409,
  );
  await service.handle({
    method: 'PATCH',
    id: first.id,
    body: { action: 'approve', revision: pending.revision, review_note: 'Checked site report' },
    user: reviewer,
    allowed: () => true,
  });
  const pdf = await service.document(first.id, 'pdf', creator, () => true);
  assert.equal(pdf.buffer.subarray(0, 5).toString(), '%PDF-');
  assert.match(pdf.filename, /BR-01-site-report-2026-11-03-v1-approved\.pdf/);
  const second = await service.handle({
    method: 'POST',
    body: { project_id: project.id, report_date: '2026-11-03' },
    user: creator,
    allowed: () => true,
  });
  assert.equal(second.version, 2);
});
