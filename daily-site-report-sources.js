import { stockEffect } from './site-resources.js';
import { equipmentFormatRows, siteManagementRoles } from './public/daily-site-report-format.js';
import { formatQuantity } from './public/ui-utils.js';

const day = (value) => String(value || '').slice(0, 10);
const summarize = (values) => [...new Set(values.filter(Boolean))].join(' · ').slice(0, 1000);
const rounded = (value) => Number(value.toFixed(6));
const present = (row) => ['Present', 'Half day'].includes(row.attendance_status);
const normalize = (value) =>
  String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

export function reportAttendance(individual, groups, subcontract) {
  const roles = new Map(siteManagementRoles.map((role) => [normalize(role), role]));
  roles.set('authorized representative', 'Authorized Representatives');
  roles.set('authorised representative', 'Authorized Representatives');
  roles.set('engineer', 'Site Engineer');
  roles.set('site supervisor', 'Supervisor');
  roles.set('pm', 'Project Manager');
  const manpower = new Map();
  const labour = new Map();
  const attended = individual.filter(
    (row) => present(row) && row.verification_status !== 'Returned',
  );
  const rows = attended.length
    ? attended
    : groups.map((row) => ({
        trade: row.trade,
        count: Number(row.workers),
        group: true,
      }));
  for (const entry of [...rows, ...subcontract.filter(present)]) {
    const role = entry.report_designation || roles.get(normalize(entry.trade));
    const count = entry.count ?? 1;
    if (role && !entry.subcontract) {
      if (!entry.group && entry.worker_name) {
        const names = manpower.get(role) || [];
        names.push(entry.worker_name);
        manpower.set(role, names);
      }
      continue;
    }
    const description =
      [entry.stage_title, entry.work_description, entry.trade].find((value) => value?.trim()) ||
      'Site work';
    const keyForWork = entry.subcontract
      ? description + '|' + entry.subcontract_order_id
      : description;
    const row = labour.get(keyForWork) || { description };
    const skill = entry.report_skill?.toLowerCase();
    const gender = entry.report_gender?.toLowerCase();
    const key =
      ['skilled', 'unskilled'].includes(skill) && ['male', 'female'].includes(gender)
        ? skill + '_' + gender
        : 'unclassified_count';
    row[key] = (row[key] || 0) + count;
    if (entry.subcontract) {
      row.contractor = [entry.contractor || 'Subcontract crew', entry.work_order]
        .filter(Boolean)
        .join(' · ');
      row.workers = [...(row.workers || []), entry.worker_name].filter(Boolean);
      if (entry.verification_status === 'Verified') row.verified = (row.verified || 0) + 1;
      else row.pending = (row.pending || 0) + 1;
    } else if (entry.group) row.remarks = 'Group attendance';
    labour.set(keyForWork, row);
  }
  return {
    manpower: siteManagementRoles.flatMap((role) => {
      const names = manpower.get(role);
      return names?.length
        ? [
            {
              role,
              count: names.length,
              names: names.sort((a, b) => a.localeCompare(b)).join(', '),
            },
          ]
        : [];
    }),
    labour: [...labour.values()].map(({ contractor, workers, verified, pending, ...row }) =>
      contractor
        ? {
            ...row,
            remarks: summarize([
              contractor,
              workers.join(', '),
              verified && verified + ' verified',
              pending && pending + ' awaiting verification',
            ]),
          }
        : row,
    ),
  };
}

export function reportEquipment(inventory, transfers, logs, projectId, date) {
  const byMachine = Map.groupBy(logs, (row) => row.equipment_id || row.id);
  const transfersByMachine = Map.groupBy(transfers, (row) => row.equipment_id);
  const result = [];
  for (const machine of inventory) {
    const changes = (transfersByMachine.get(machine.id) || [])
      .slice()
      .sort(
        (a, b) =>
          day(a.transfer_date).localeCompare(day(b.transfer_date)) ||
          String(a.created_at || '').localeCompare(String(b.created_at || '')),
      );
    const last = changes.findLast((row) => day(row.transfer_date) <= date);
    const location = last
      ? last.to_project_id
      : changes.length
        ? changes[0].from_project_id
        : machine.project_id;
    if (byMachine.has(machine.id) || location !== projectId || machine.active === false) continue;
    if (!changes.length && machine.deployed_date && day(machine.deployed_date) > date) continue;
    result.push({
      name: machine.name,
      status: 'Idle',
      working_hours: 0,
      remarks: 'No equipment log recorded',
    });
  }
  for (const entries of byMachine.values()) {
    entries.sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || '')));
    const formatted = equipmentFormatRows({ equipment: entries });
    const first = formatted[0],
      last = formatted.at(-1);
    const working = formatted.some((row) => row.status === 'Working');
    const hours = formatted.map((row) => row.working_hours).filter((value) => value != null);
    result.push({
      name: first.name,
      opening_meter: first.opening_meter,
      closing_meter: last.closing_meter,
      working_hours: hours.length
        ? rounded(hours.reduce((total, value) => total + Number(value), 0))
        : working
          ? null
          : 0,
      status: working ? 'Working' : last.status,
      remarks: summarize([
        formatted.length > 1 && formatted.length + ' logs',
        ...formatted.map((row) => row.remarks),
        formatted.length > 1 && summarize(formatted.map((row) => row.status)),
      ]),
    });
  }
  return result.sort((a, b) => a.name.localeCompare(b.name));
}

export function reportMaterialBalances(resources, reportDate) {
  const movements = Map.groupBy(resources.material_transactions || [], (row) => row.material_id);
  const use = Map.groupBy(
    (resources.material_use_events || []).filter(
      (row) =>
        day(row.event_date) === reportDate &&
        ['Consumed', 'Waste'].includes(row.type) &&
        ['Recorded', 'Pending', 'Approved'].includes(row.status),
    ),
    (row) => row.material_id,
  );
  return (resources.materials || []).flatMap((material) => {
    let received = 0,
      issued = 0,
      adjustment = 0,
      before = 0;
    const references = [];
    const incoming = movements.get(material.id) || [];
    const useRows = use.get(material.id) || [];
    for (const row of incoming) {
      const on = day(row.transaction_date),
        effect = stockEffect[row.type];
      if (on > reportDate || effect == null) continue;
      const quantity = Number(row.quantity);
      if (on < reportDate) before += quantity * effect;
      else {
        if (row.type.startsWith('Adjustment')) adjustment += quantity * effect;
        else if (effect > 0) received += quantity;
        else issued += quantity;
        references.push(row.reference);
      }
    }
    const opening = material.opening_stock ?? material.stock;
    const previous = opening == null ? null : Number(opening) + before;
    if (
      !previous &&
      !received &&
      !issued &&
      !adjustment &&
      !useRows.length &&
      !references.some(Boolean)
    )
      return [];
    const consumed = useRows.filter((row) => row.type === 'Consumed');
    const waste = useRows.filter((row) => row.type === 'Waste');
    const quantity = (rows) =>
      rounded(rows.reduce((total, row) => total + Number(row.quantity), 0));
    const pending = useRows.filter((row) => row.status === 'Pending');
    return [
      {
        name: material.name,
        unit: material.unit,
        previous: previous == null ? null : rounded(previous),
        received: rounded(received),
        consumed: consumed.length ? quantity(consumed) : null,
        balance: previous == null ? null : rounded(previous + received - issued + adjustment),
        remarks: summarize([
          material.store_location,
          issued && 'Issued from store ' + formatQuantity(issued) + ' ' + material.unit,
          waste.length && 'Waste ' + formatQuantity(quantity(waste)) + ' ' + material.unit,
          adjustment && 'Stock adjustment ' + formatQuantity(adjustment),
          pending.length && pending.length + ' use or waste record(s) awaiting review',
          ...useRows.map((row) => [row.type, row.reference, row.note].filter(Boolean).join(' ')),
          ...references,
        ]),
      },
    ];
  });
}

export function reportWorkLines({
  progress,
  stages,
  attendance,
  logs,
  measurements,
  items,
  date,
  timeZone,
}) {
  const stageById = new Map(stages.map((row) => [row.id, row]));
  const stageByCode = new Map(
    stages.filter((row) => row.cost_code_id).map((row) => [row.cost_code_id, row]),
  );
  const eventDate = new Intl.DateTimeFormat('en-CA', { timeZone });
  const evidence = new Map();
  const add = (id, value) => {
    if (stageById.has(id)) evidence.set(id, [...(evidence.get(id) || []), value]);
  };
  for (const stage of stages) {
    if (day(stage.actual_start) === date) add(stage.id, 'Stage started');
    if (day(stage.actual_finish) === date) add(stage.id, 'Stage completed');
    for (const event of stage.history || []) {
      if (
        event.action !== 'Completion updated' ||
        !event.at ||
        eventDate.format(new Date(event.at)) !== date
      )
        continue;
      add(
        stage.id,
        'Stage progress ' +
          event.previous_progress +
          '% to ' +
          event.progress +
          '%' +
          (event.note ? ' · ' + event.note : ''),
      );
    }
    if (
      stage.blocker_reason &&
      (day(stage.blocker_due) === date ||
        (stage.history || []).some(
          (event) =>
            event.blocker_reason && event.at && eventDate.format(new Date(event.at)) === date,
        ))
    )
      add(stage.id, 'Blocker: ' + stage.blocker_reason);
  }
  for (const row of attendance)
    if (
      present(row) &&
      ['Working', 'Completed'].includes(row.work_status) &&
      row.verification_status !== 'Returned'
    )
      add(
        row.milestone_id,
        row.subcontract
          ? summarize([
              row.contractor || 'Subcontract crew',
              row.work_order,
              'Crew attendance recorded',
            ])
          : 'Labour attendance recorded',
      );
  for (const row of logs)
    if (row.status === 'Working') add(row.milestone_id, 'Equipment activity recorded');
  const used = new Set();
  const lines = progress
    .filter((row) => row.status !== 'Rejected')
    .map((row) => {
      const notes = used.has(row.milestone_id) ? [] : evidence.get(row.milestone_id) || [];
      used.add(row.milestone_id);
      return {
        activity: row.activity,
        location: '',
        work_package: '',
        planned_quantity: null,
        achieved_quantity: row.quantity == null ? null : Number(row.quantity),
        unit: row.unit || '',
        variance: null,
        responsible_person: '',
        remarks: summarize([
          row.notes,
          stageById.get(row.milestone_id)?.title,
          row.status === 'Pending' && 'Source progress entry pending review',
          ...notes,
        ]),
        source_report_id: row.id,
        milestone_id: row.milestone_id || null,
      };
    });
  const reportedActivities = new Map(lines.map((line) => [normalize(line.activity), line]));
  const itemById = new Map(items.map((row) => [row.id, row]));
  for (const row of measurements) {
    const item = itemById.get(row.boq_item_id);
    if (!item) continue;
    const stage = stageByCode.get(item.cost_code_id);
    const reported = reportedActivities.get(normalize(item.description));
    if (reported) {
      reported.boq_item ||= item.item_no;
      reported.milestone_id ||= stage?.id || null;
      reported.location ||= row.location || '';
      reported.remarks = summarize([reported.remarks, row.reference]);
      continue;
    }
    const notes = used.has(stage?.id) ? [] : evidence.get(stage?.id) || [];
    if (stage) used.add(stage.id);
    lines.push({
      activity: item.description,
      milestone_id: stage?.id || null,
      boq_item: item.item_no,
      location: row.location || '',
      achieved_quantity: Number(row.quantity),
      unit: item.unit,
      remarks: summarize([row.notes, row.reference, ...notes]),
    });
  }
  for (const [id, notes] of evidence) {
    if (!used.has(id))
      lines.push({
        activity: stageById.get(id).title,
        milestone_id: id,
        remarks: summarize(notes),
      });
  }
  return lines;
}
