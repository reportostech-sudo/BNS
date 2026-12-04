import PDFDocument from 'pdfkit';
import ExcelJS from 'exceljs';

const day = (value) => String(value || '').slice(0, 10);
export async function correspondenceRegisterDocument(records, company, format) {
  const title = 'RFI & Submittal Register';
  if (format === 'xlsx') {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = company;
    const sheet = workbook.addWorksheet('Register', { views: [{ state: 'frozen', ySplit: 1 }] });
    sheet.columns = [
      ['Type', 12],
      ['Number', 18],
      ['Project', 28],
      ['Title', 38],
      ['Category', 20],
      ['Priority', 12],
      ['Status', 24],
      ['Due date', 14],
      ['Assigned to', 24],
      ['Schedule impact', 16],
      ['Delay days', 12],
      ['Prepared by', 22],
      ['Submitted', 14],
      ['Reviewed by', 22],
      ['Reviewed', 14],
    ].map(([header, width]) => ({ header, key: header.toLowerCase().replaceAll(' ', '_'), width }));
    for (const row of records)
      sheet.addRow({
        type: row.kind,
        number: row.number,
        project: row.project_name,
        title: row.title,
        category: row.category,
        priority: row.priority,
        status: row.status,
        due_date: day(row.due_date),
        assigned_to: row.assigned_to,
        schedule_impact: row.schedule_impact ? 'Yes' : 'No',
        delay_days: row.delay_days,
        prepared_by: row.created_by_name,
        submitted: day(row.submitted_at),
        reviewed_by: row.reviewed_by_name || '',
        reviewed: day(row.reviewed_at),
      });
    sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF173F5F' } };
    sheet.autoFilter = { from: 'A1', to: 'O1' };
    return {
      bytes: Buffer.from(await workbook.xlsx.writeBuffer()),
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      name: 'rfi-submittal-register.xlsx',
    };
  }
  const doc = new PDFDocument({ size: 'A4', margin: 36, layout: 'landscape' });
  const chunks = [];
  doc.on('data', (chunk) => chunks.push(chunk));
  const done = new Promise((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));
  doc.fontSize(17).fillColor('#173f5f').text(company).fontSize(14).text(title);
  doc
    .fontSize(8)
    .fillColor('#52606d')
    .text(`Generated ${day(new Date().toISOString())} · ${records.length} item(s)`)
    .moveDown();
  const widths = [45, 68, 130, 55, 90, 60, 60, 115];
  const headers = ['Type', 'Number', 'Title', 'Priority', 'Status', 'Due', 'Impact', 'Assigned to'];
  const row = (values, header = false) => {
    if (doc.y > 540) doc.addPage();
    const y = doc.y;
    let x = 36;
    for (let i = 0; i < values.length; i++) {
      if (header) doc.rect(x, y, widths[i], 18).fill('#173f5f').fillColor('white');
      else doc.rect(x, y, widths[i], 26).strokeColor('#d8e0e8').stroke().fillColor('#172b3a');
      doc
        .fontSize(7)
        .font(header ? 'Helvetica-Bold' : 'Helvetica')
        .text(String(values[i] ?? ''), x + 4, y + 5, {
          width: widths[i] - 8,
          height: header ? 12 : 19,
        });
      x += widths[i];
    }
    doc.y = y + (header ? 18 : 26);
  };
  row(headers, true);
  for (const item of records)
    row([
      item.kind,
      item.number,
      item.title,
      item.priority,
      item.status,
      day(item.due_date),
      item.schedule_impact ? `${item.delay_days} day(s)` : 'No',
      item.assigned_to,
    ]);
  doc.end();
  return { bytes: await done, type: 'application/pdf', name: 'rfi-submittal-register.pdf' };
}
