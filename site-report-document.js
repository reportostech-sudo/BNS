import PDFDocument from 'pdfkit';
import ExcelJS from 'exceljs';
import { readReportMedia } from './report-media.js';
import { formatQuantity } from './public/ui-utils.js';

const text = (value) => String(value ?? '');
const day = (value) => text(value).slice(0, 10);
const safeName = (value) =>
  text(value)
    .replace(/[^a-z0-9]+/gi, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 80) || 'site-report';

async function pdf(report, company) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 42, bufferPages: true });
    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('error', reject);
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    const width = doc.page.width - 84;
    const heading = (title) => {
      if (doc.y > doc.page.height - 110) doc.addPage();
      doc.moveDown(0.7).fillColor('#173d35').font('Helvetica-Bold').fontSize(12).text(title);
      doc.moveDown(0.25);
    };
    const lines = (rows, format) => {
      if (!rows.length)
        return doc.fillColor('#718175').font('Helvetica').fontSize(8).text('No records.');
      for (const row of rows) {
        if (doc.y > doc.page.height - 70) doc.addPage();
        doc
          .fillColor('#314b40')
          .font('Helvetica')
          .fontSize(8)
          .text('• ' + format(row), { width });
        doc.moveDown(0.18);
      }
    };
    doc.rect(0, 0, doc.page.width, 94).fill('#173d35');
    doc.fillColor('white').font('Helvetica-Bold').fontSize(18).text(company, 42, 28);
    doc.fontSize(14).text('Daily Site Management Report', 42, 52);
    doc
      .fillColor('#d9e8df')
      .font('Helvetica')
      .fontSize(9)
      .text(
        `${report.snapshot.project.name} · ${day(report.report_date)} · Version ${report.version}`,
        42,
        72,
      );
    doc.y = 112;
    doc
      .fillColor('#314b40')
      .font('Helvetica-Bold')
      .fontSize(10)
      .text(`Status: ${report.status}   |   Prepared by: ${report.created_by_name}`);
    heading('Executive summary');
    doc
      .font('Helvetica')
      .fontSize(9)
      .text(report.executive_summary || 'No executive summary entered.');
    heading('Detailed work progress');
    lines(
      report.activity_lines || report.snapshot.progress,
      (row) =>
        `${row.activity}${row.location ? ` · ${row.location}` : ''}${row.work_package ? ` · ${row.work_package}` : ''} · planned ${formatQuantity(row.planned_quantity)} ${row.unit || ''} · achieved ${formatQuantity(row.achieved_quantity ?? row.quantity)} ${row.unit || ''} · variance ${formatQuantity(row.variance)}`,
    );
    heading('Labour & attendance');
    doc
      .font('Helvetica')
      .fontSize(9)
      .text(
        `${report.snapshot.labour.summary.workers} workers · ${report.snapshot.labour.summary.entries} attendance entries · ${report.snapshot.labour.summary.hours} regular hours · ${report.snapshot.labour.summary.overtime_hours} overtime hours`,
      );
    lines(
      report.snapshot.labour.rows,
      (row) =>
        `${row.worker_name} · ${row.trade} · ${row.attendance_status} · ${row.work_description || 'No work detail'}`,
    );
    heading('Equipment activity');
    lines(
      report.snapshot.equipment,
      (row) =>
        `${row.name} · ${row.status} · ${row.work_description || 'No work detail'} · ${row.approval_status}`,
    );
    heading('Materials & stock movement');
    lines(
      report.snapshot.materials,
      (row) =>
        `${row.material_name} · ${row.type} · ${formatQuantity(row.quantity)} ${row.unit} · ${row.reference || 'No reference'}`,
    );
    heading('Safety and quality');
    lines(
      [...report.snapshot.safety, ...report.snapshot.quality],
      (row) =>
        `${row.kind} · ${row.title} · ${row.status} · ${row.responsible_person || 'Owner not recorded'}`,
    );
    heading('Delays and blockers');
    lines(
      report.delays || [],
      (row) =>
        `${row.category} · ${row.description} · ${row.status} · ${row.lost_hours ?? 0} lost hour(s) · owner ${row.owner || 'not assigned'} · ${row.corrective_action || 'No corrective action'}`,
    );
    doc.font('Helvetica-Bold').fontSize(9).text('Delays / blockers');
    doc.font('Helvetica').text(report.delay_notes || 'No delays or blockers entered.');
    heading('Site instructions and decisions');
    lines(
      report.site_instructions || [],
      (row) =>
        `${row.reference || 'Instruction'} · ${row.instruction} · ${row.status} · responsible ${row.responsible_person || 'not assigned'}`,
    );
    heading('Next-day plan');
    lines(
      report.tomorrow_plan || [],
      (row) =>
        `${row.activity}${row.location ? ` · ${row.location}` : ''} · ${formatQuantity(row.planned_quantity)} ${row.unit || ''} · ${row.planned_workers ?? '—'} workers · ${row.materials_equipment || 'No resource detail'}`,
    );
    doc.moveDown(0.4).font('Helvetica-Bold').text('Additional look-ahead notes');
    doc.font('Helvetica').text(report.lookahead || 'No look-ahead entered.');
    heading('Photo evidence');
    const photos = report.snapshot.photos.filter((photo) => photo.type.startsWith('image/'));
    const finish = async () => {
      for (const photo of photos.slice(0, 12)) {
        try {
          const bytes = await readReportMedia(photo);
          if (doc.y > doc.page.height - 210) doc.addPage();
          doc.image(bytes, { fit: [width, 160], align: 'center' });
          doc
            .font('Helvetica')
            .fontSize(7)
            .fillColor('#607167')
            .text(photo.name || 'Site photo');
          doc.moveDown(0.5);
        } catch {
          doc
            .font('Helvetica')
            .fontSize(8)
            .text(`Evidence unavailable: ${photo.name || photo.id}`);
        }
      }
      if (!photos.length)
        doc
          .font('Helvetica')
          .fontSize(8)
          .text('No site photos attached to daily progress records.');
      const pages = doc.bufferedPageRange();
      for (let index = 0; index < pages.count; index++) {
        doc.switchToPage(index);
        doc
          .fillColor('#748178')
          .font('Helvetica')
          .fontSize(7)
          .text(
            `Generated by Nirman · Page ${index + 1} of ${pages.count}`,
            42,
            doc.page.height - 28,
            {
              width,
              align: 'right',
            },
          );
      }
      doc.end();
    };
    finish().catch(reject);
  });
}

const numericQuantity = (value) => (value == null || value === '' ? null : Number(value));

async function excel(report, company) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = company;
  const overview = workbook.addWorksheet('Overview');
  overview.addRows([
    [company, 'Daily Site Management Report'],
    ['Project', report.snapshot.project.name],
    ['Date', day(report.report_date)],
    ['Version', report.version],
    ['Status', report.status],
    ['Executive summary', report.executive_summary],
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
    (report.activity_lines || report.snapshot.progress).map((row) => [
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
  const buffer = format === 'pdf' ? await pdf(report, company) : await excel(report, company);
  return {
    buffer,
    type:
      format === 'pdf'
        ? 'application/pdf'
        : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    filename: `${safeName(report.snapshot.project.code)}-site-report-${day(report.report_date)}-v${report.version}.${format}`,
  };
}
