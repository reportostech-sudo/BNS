import PDFDocument from 'pdfkit';
import { readReportMedia } from './report-media.js';
import { siteReportTables } from './public/daily-site-report-format.js';

const text = (value) => String(value ?? '');
const date = (value) => text(value).slice(0, 10);
const stamp = (value) =>
  value
    ? new Intl.DateTimeFormat('en-GB', {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: 'Asia/Kathmandu',
      }).format(new Date(value))
    : '';

export async function dailySiteReportPdf(report, company) {
  const margin = 32;
  const doc = new PDFDocument({
    size: 'A4',
    margins: { top: margin, left: margin, right: margin, bottom: margin + 20 },
    bufferPages: true,
    info: { Title: 'Approved Daily Site Report', Author: company },
  });
  const chunks = [];
  const output = new Promise((resolve, reject) => {
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('error', reject);
    doc.on('end', () => resolve(Buffer.concat(chunks)));
  });
  const width = doc.page.width - margin * 2;
  const bottom = doc.page.height - margin - 20;
  const project = report.snapshot.project;
  const title = (value, size) =>
    doc
      .font('Times-Bold')
      .fontSize(size)
      .fillColor('#1b2520')
      .text(value, margin, doc.y, { width, align: 'center' });
  const header = (continuation = false) => {
    doc.y = margin;
    title(company, continuation ? 11 : 14);
    if (!continuation) title('Project: ' + project.name, 11);
    title('DAILY SITE REPORT', continuation ? 11 : 14);
    if (!continuation) {
      doc
        .moveDown(0.2)
        .font('Times-Roman')
        .fontSize(9)
        .text('Client: ' + text(project.client));
      doc.text(
        'Contract No: ' +
          text(project.code) +
          '                                         Date: ' +
          date(report.report_date),
      );
    } else {
      title(project.code + ' | ' + date(report.report_date), 9);
    }
    title(
      'APPROVED | Version ' +
        report.version +
        (report.day_status === 'No work' ? ' | NO WORK' : ''),
      9,
    );
    doc.moveDown(0.5);
  };
  function newPage() {
    doc.addPage();
  }
  doc.on('pageAdded', () => header(true));
  function table(section) {
    const fields = section.numbered ? [['number', 'S.N.', 6], ...section.fields] : section.fields;
    const ratio = fields.reduce((total, field) => total + field[2], 0);
    const widths = fields.map((field) => (width * field[2]) / ratio);
    const fontOptions = (column) => ({ width: widths[column] - 8, lineGap: 1 });
    function rowHeight(values) {
      return Math.max(
        17,
        ...values.map((value, index) => doc.heightOfString(text(value), fontOptions(index)) + 8),
      );
    }
    function drawRow(values, height, shade) {
      let x = margin;
      const y = doc.y;
      if (shade) doc.save().rect(x, y, width, height).fill(shade).restore();
      values.forEach((value, index) => {
        doc.rect(x, y, widths[index], height).lineWidth(0.45).stroke('#667169');
        doc.fillColor('#1b2520').text(text(value), x + 4, y + 4, fontOptions(index));
        x += widths[index];
      });
      doc.x = margin;
      doc.y = y + height;
    }
    const labels = fields.map((field) => field[1]);
    const sectionHeader = (continued = false) => {
      doc.font('Times-Bold').fontSize(9);
      if (doc.y + rowHeight(labels) + 35 > bottom) newPage();
      doc
        .font('Times-Bold')
        .fontSize(9)
        .fillColor('#1b2520')
        .text(
          section.letter + '  ' + section.title + (continued ? ' (continued)' : ''),
          margin,
          doc.y,
        );
      doc.moveDown(0.22);
      drawRow(labels, rowHeight(labels), '#ecefeb');
    };
    sectionHeader();
    const values = section.rows.length
      ? section.rows
      : [section.numbered ? ['None recorded'] : ['', 'None recorded']];
    for (const [index, row] of values.entries()) {
      const total = section.key === 'labour' && row[0] === 'Total' && index === values.length - 1;
      let rest = (
        section.numbered ? [total || !section.rows.length ? '' : index + 1, ...row] : row
      ).map(text);
      rest = labels.map((_, column) => rest[column] || '');
      doc.font(total ? 'Times-Bold' : 'Times-Roman').fontSize(8.5);
      if (doc.y + rowHeight(rest) > bottom) {
        newPage();
        sectionHeader(true);
        doc.font(total ? 'Times-Bold' : 'Times-Roman').fontSize(8.5);
      }
      while (doc.y + rowHeight(rest) > bottom) {
        const available = bottom - doc.y - 8;
        const parts = rest.map((value, column) => {
          let low = 0;
          let high = value.length;
          while (low < high) {
            const middle = Math.ceil((low + high) / 2);
            if (doc.heightOfString(value.slice(0, middle), fontOptions(column)) <= available)
              low = middle;
            else high = middle - 1;
          }
          return [value.slice(0, low), value.slice(low)];
        });
        const segment = parts.map(([part]) => part);
        rest = parts.map(([, tail]) => tail);
        drawRow(segment, rowHeight(segment), total ? '#f3f4f2' : null);
        newPage();
        sectionHeader(true);
        doc.font(total ? 'Times-Bold' : 'Times-Roman').fontSize(8.5);
      }
      drawRow(rest, rowHeight(rest), total ? '#f3f4f2' : null);
    }
    doc.moveDown(0.65);
  }
  header();
  for (const section of siteReportTables(report)) table(section);
  if (doc.y + 112 > bottom) newPage();
  doc.font('Times-Bold').fontSize(11).text('Report sign-off', margin);
  doc.moveDown(0.35).font('Times-Roman').fontSize(9);
  doc.text('Prepared by: ' + text(report.created_by_name) + ' | ' + stamp(report.created_at));
  doc.text(
    'Verified and submitted by: ' +
      (report.verified_by_name || 'Not recorded') +
      ' | ' +
      stamp(report.submitted_at),
  );
  doc.text('Approved by: ' + text(report.reviewed_by_name) + ' | ' + stamp(report.reviewed_at));
  if (report.verification_note) doc.text('Verification note: ' + report.verification_note);
  if (report.review_note) doc.text('Approval note: ' + report.review_note);

  const additional = [
    ['Site summary', report.day_status === 'No work' ? '' : report.executive_summary],
    ['Look-ahead', report.lookahead],
    [
      'Site instructions',
      (report.site_instructions || [])
        .map((row) =>
          [row.reference, row.instruction, row.status, row.responsible_person, row.action_due]
            .filter(Boolean)
            .join(' | '),
        )
        .join('\n'),
    ],
    [
      'Next-day plan',
      (report.tomorrow_plan || [])
        .map((row) =>
          [
            row.activity,
            row.location,
            row.planned_quantity,
            row.unit,
            row.materials_equipment,
            row.responsible_person,
          ]
            .filter((value) => value != null && value !== '')
            .join(' | '),
        )
        .join('\n'),
    ],
    [
      'Safety observations',
      (report.snapshot.safety || [])
        .map((row) => [row.title, row.status, row.responsible_person].filter(Boolean).join(' | '))
        .join('\n'),
    ],
  ];
  for (const [label, value] of additional) {
    if (!value) continue;
    if (doc.y + 66 > bottom) newPage();
    doc.moveDown(0.45).font('Times-Bold').fontSize(10).text(label, margin);
    doc.font('Times-Roman').fontSize(9).text(value, { lineGap: 1 });
  }

  const photos = (report.snapshot.photos || []).filter((photo) => photo.type.startsWith('image/'));
  if (photos.length) {
    if (doc.y + 225 > bottom) newPage();
    doc.moveDown(0.45).font('Times-Bold').fontSize(10).text('Photo evidence');
    for (const photo of photos.slice(0, 12)) {
      try {
        const bytes = await readReportMedia(photo);
        if (doc.y + 195 > bottom) newPage();
        doc.image(bytes, { fit: [width, 160], align: 'center' });
        doc
          .font('Times-Roman')
          .fontSize(8)
          .text(photo.caption || photo.name || 'Site photo');
        doc.moveDown(0.5);
      } catch {
        doc
          .font('Times-Roman')
          .fontSize(8)
          .text('Evidence unavailable: ' + (photo.name || photo.id));
      }
    }
  }
  const pages = doc.bufferedPageRange();
  for (let index = 0; index < pages.count; index++) {
    doc.switchToPage(index);
    const footerMargin = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc
      .font('Times-Roman')
      .fontSize(8)
      .fillColor('#4b5750')
      .text(
        'APPROVED | ' + project.code + ' | Page ' + (index + 1) + ' of ' + pages.count,
        margin,
        doc.page.height - 24,
        { width, align: 'right', lineBreak: false },
      );
    doc.page.margins.bottom = footerMargin;
  }
  doc.end();
  return output;
}
