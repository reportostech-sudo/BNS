import ExcelJS from 'exceljs';
import { dailySiteReportPdf } from './daily-site-report-pdf.js';
import { siteReportTables } from './public/daily-site-report-format.js';

const text = (value) => String(value ?? '');
const day = (value) => text(value).slice(0, 10);
const safeName = (value) =>
  text(value)
    .replace(/[^a-z0-9]+/gi, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 80) || 'site-report';

const numericQuantity = (value) => (value == null || value === '' ? null : Number(value));

function siteReportSheet(workbook, report, company) {
  const page = workbook.addWorksheet('Daily Site Report', {
    pageSetup: {
      paperSize: 9,
      orientation: 'portrait',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
    },
  });
  [7, 32, 11.44, 11.44, 11.44, 11.44, 10, 38].forEach((width, index) => {
    page.getColumn(index + 1).width = width;
  });
  const border = { style: 'thin', color: { argb: 'FF627168' } };
  const row = (text, ranges, options = {}) => {
    const target = page.addRow([]);
    ranges.forEach(([from, to], index) => {
      if (from !== to) page.mergeCells(target.number, from, target.number, to);
      const cell = target.getCell(from);
      cell.value = text[index] ?? '';
      cell.font = { name: 'Times New Roman', size: options.size || 10, bold: !!options.bold };
      cell.alignment = {
        horizontal: options.center ? 'center' : 'left',
        vertical: 'middle',
        wrapText: true,
      };
      if (options.grid) cell.border = { top: border, bottom: border, left: border, right: border };
    });
    const lines = ranges.map(([from, to], index) => {
      let room = 0;
      for (let column = from; column <= to; column++) room += page.getColumn(column).width;
      return String(text[index] ?? '')
        .split('\n')
        .reduce((total, line) => total + Math.max(1, Math.ceil(line.length / room)), 0);
    });
    target.height = Math.min(400, Math.max(18, ...lines.map((count) => count * 13 + 4)));
  };
  const project = report.snapshot.project;
  for (const heading of [company, 'Project: ' + project.name, 'DAILY SITE REPORT'])
    row([heading], [[1, 8]], { bold: true, size: 12, center: true });
  row(['Client: ' + text(project.client)], [[1, 8]]);
  row(
    ['Contract No: ' + project.code, 'Date: ' + day(report.report_date)],
    [
      [1, 4],
      [5, 8],
    ],
  );
  row(
    [
      report.status +
        ' | Version ' +
        report.version +
        (report.day_status === 'No work' ? ' | No work' : ''),
    ],
    [[1, 8]],
    { bold: true },
  );
  const allColumns = Array.from({ length: 8 }, (_, index) => [index + 1, index + 1]);
  const grids = {
    manpower: [
      [1, 1],
      [2, 3],
      [4, 4],
      [5, 7],
      [8, 8],
    ],
    equipment: [
      [1, 1],
      [2, 2],
      [3, 3],
      [4, 4],
      [5, 5],
      [6, 7],
      [8, 8],
    ],
    activity: [
      [1, 1],
      [2, 2],
      [3, 3],
      [4, 4],
      [5, 5],
      [6, 7],
      [8, 8],
    ],
    inspections: [
      [1, 1],
      [2, 2],
      [3, 8],
    ],
    visits: [
      [1, 1],
      [2, 3],
      [4, 8],
    ],
    interruptions: [
      [1, 1],
      [2, 3],
      [4, 8],
    ],
  };
  for (const section of siteReportTables(report)) {
    const grid = grids[section.key] || allColumns;
    row(
      [section.letter, section.title],
      [
        [1, 1],
        [2, 8],
      ],
      { bold: true, grid: true },
    );
    const labels = section.fields.map((field) => field[1]);
    row(section.numbered ? ['S.N.', ...labels] : labels, grid, { bold: true, grid: true });
    (section.rows.length ? section.rows : [['None recorded']]).forEach((values, index) => {
      const total = section.key === 'labour' && index === section.rows.length - 1;
      row(
        section.numbered ? [total || !section.rows.length ? '' : index + 1, ...values] : values,
        grid,
        { grid: true, bold: total },
      );
    });
  }
  row(['Prepared by: ' + text(report.created_by_name)], [[1, 8]]);
  row(['Verified and submitted by: ' + text(report.verified_by_name)], [[1, 8]]);
  row(['Approved by: ' + text(report.reviewed_by_name)], [[1, 8]]);
}

async function excel(report, company) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = company;
  siteReportSheet(workbook, report, company);
  const overview = workbook.addWorksheet('Overview');
  overview.addRows([
    [company, 'Daily Site Management Report'],
    ['Project', report.snapshot.project.name],
    ['Date', day(report.report_date)],
    ['Version', report.version],
    ['Status', report.status],
    [
      'Executive summary',
      report.day_status === 'No work' ? report.no_work_reason : report.executive_summary,
    ],
    ['Delays / blockers', report.delay_notes],
    ['Look-ahead', report.lookahead],
  ]);
  overview.getColumn(1).width = 24;
  overview.getColumn(2).width = 90;
  overview.getColumn(2).alignment = { wrapText: true, vertical: 'top' };
  const sheet = (name, headers, rows) => {
    const ws = workbook.addWorksheet(name);
    ws.addRow(headers);
    ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF214F40' } };
    rows.forEach((row) => ws.addRow(row));
    headers.forEach((header, index) => {
      ws.getColumn(index + 1).width = Math.max(14, Math.min(45, header.length + 8));
      ws.getColumn(index + 1).alignment = { wrapText: true, vertical: 'top' };
    });
    ws.autoFilter = { from: 'A1', to: { row: 1, column: headers.length } };
    return ws;
  };
  sheet(
    'Progress',
    [
      'Activity',
      'Location',
      'Work package / BOQ',
      'Planned quantity',
      'Achieved quantity',
      'Unit',
      'Variance',
      'Responsible person',
      'Remarks',
    ],
    (report.day_status === 'No work'
      ? [{ activity: 'No work performed', remarks: report.no_work_reason }]
      : report.activity_lines || report.snapshot.progress
    ).map((row) => [
      row.activity,
      row.location,
      row.work_package,
      numericQuantity(row.planned_quantity),
      numericQuantity(row.achieved_quantity ?? row.quantity),
      row.unit,
      numericQuantity(row.variance),
      row.responsible_person,
      row.remarks ?? row.notes,
    ]),
  );
  sheet(
    'Delays',
    [
      'Category',
      'Description',
      'Affected activity',
      'Lost hours',
      'Owner',
      'Action',
      'Target',
      'Status',
    ],
    (report.delays || []).map((row) => [
      row.category,
      row.description,
      row.affected_activity,
      row.lost_hours,
      row.owner,
      row.corrective_action,
      row.target_date,
      row.status,
    ]),
  );
  sheet(
    'Site Instructions',
    ['Reference', 'Instruction', 'Issued by', 'Responsible', 'Due', 'Status'],
    (report.site_instructions || []).map((row) => [
      row.reference,
      row.instruction,
      row.issued_by,
      row.responsible_person,
      row.action_due,
      row.status,
    ]),
  );
  sheet(
    'Tomorrow Plan',
    ['Activity', 'Location', 'Quantity', 'Unit', 'Workers', 'Materials / equipment', 'Responsible'],
    (report.tomorrow_plan || []).map((row) => [
      row.activity,
      row.location,
      numericQuantity(row.planned_quantity),
      row.unit,
      row.planned_workers,
      row.materials_equipment,
      row.responsible_person,
    ]),
  );
  sheet(
    'Labour',
    ['Worker', 'Trade', 'Attendance', 'Hours', 'Overtime', 'Work details'],
    report.snapshot.labour.rows.map((row) => [
      row.worker_name,
      row.trade,
      row.attendance_status,
      row.hours,
      row.overtime_hours,
      row.work_description,
    ]),
  );
  sheet(
    'Equipment',
    ['Equipment', 'Status', 'Work details', 'Fuel', 'Approval'],
    report.snapshot.equipment.map((row) => [
      row.name,
      row.status,
      row.work_description,
      numericQuantity(row.fuel_quantity),
      row.approval_status,
    ]),
  );
  sheet(
    'Materials',
    ['Material', 'Movement', 'Quantity', 'Unit', 'Reference'],
    report.snapshot.materials.map((row) => [
      row.material_name,
      row.type,
      numericQuantity(row.quantity),
      row.unit,
      row.reference,
    ]),
  );
  sheet(
    'Safety & Quality',
    ['Type', 'Title', 'Status', 'Responsible person'],
    [...report.snapshot.safety, ...report.snapshot.quality].map((row) => [
      row.kind,
      row.title,
      row.status,
      row.responsible_person,
    ]),
  );
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

export async function siteReportDocument(report, company, format) {
  if (!['pdf', 'xlsx'].includes(format))
    throw Object.assign(Error('Choose PDF or Excel'), { status: 400 });
  const buffer =
    format === 'pdf' ? await dailySiteReportPdf(report, company) : await excel(report, company);
  return {
    buffer,
    type:
      format === 'pdf'
        ? 'application/pdf'
        : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    filename: `${safeName(report.snapshot.project.code)}-site-report-${day(report.report_date)}-v${report.version}${format === 'pdf' ? '-approved' : ''}.${format}`,
  };
}
