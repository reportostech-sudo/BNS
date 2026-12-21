/* eslint no-control-regex: "off" -- remove control characters from user-supplied names */
import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';

const clean = (value) =>
  String(value ?? '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .trim()
    .slice(0, 5000);
const safeName = (value) =>
  clean(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60) || 'report';
const longestLine = (value) =>
  value.split('\n').reduce((length, line) => Math.max(length, line.length), 0);

function validate(body) {
  const title = clean(body.title).slice(0, 160) || 'Data report';
  const format = body.format;
  if (!['xlsx', 'pdf'].includes(format))
    throw Object.assign(new Error('Export format must be PDF or Excel'), { status: 400 });
  if (!Array.isArray(body.headers) || !body.headers.length || body.headers.length > 30)
    throw Object.assign(new Error('Export requires 1 to 30 columns'), { status: 400 });
  if (!Array.isArray(body.rows) || body.rows.length > 10000)
    throw Object.assign(new Error('Export is limited to 10,000 rows'), { status: 400 });
  const headers = body.headers.map(clean);
  const rows = body.rows.map((row) => {
    if (!Array.isArray(row)) throw Object.assign(new Error('Invalid export row'), { status: 400 });
    return headers.map((_, i) => clean(row[i]));
  });
  return {
    title,
    format,
    headers,
    rows,
    register: body.layout === 'register',
    company: clean(body.company).slice(0, 100) || 'Construction workspace',
    from: clean(body.from).slice(0, 10),
    to: clean(body.to).slice(0, 10),
  };
}

async function excel(report) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = report.company;
  workbook.created = new Date();
  const sheet = workbook.addWorksheet('Report', { views: [{ state: 'frozen', ySplit: 4 }] });
  sheet.mergeCells(1, 1, 1, report.headers.length);
  sheet.getCell(1, 1).value = report.company;
  sheet.getCell(1, 1).font = { bold: true, size: 16, color: { argb: 'FF173D35' } };
  sheet.mergeCells(2, 1, 2, report.headers.length);
  sheet.getCell(2, 1).value = report.title;
  sheet.getCell(2, 1).font = { bold: true, size: 13 };
  sheet.mergeCells(3, 1, 3, report.headers.length);
  sheet.getCell(3, 1).value =
    `Exported ${new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kathmandu', dateStyle: 'medium', timeStyle: 'short' }).format(new Date())}${report.from || report.to ? ` · Date filter ${report.from || 'Beginning'} to ${report.to || 'Today'}` : ''}`;
  sheet.getCell(3, 1).font = { italic: true, size: 9, color: { argb: 'FF66776D' } };
  const header = sheet.getRow(4);
  header.values = report.headers;
  header.height = 24;
  header.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF214F40' } };
    cell.alignment = { vertical: 'middle', wrapText: true };
    cell.border = { bottom: { style: 'thin', color: { argb: 'FF173D35' } } };
  });
  const columnWidths = report.headers.map((heading, index) => {
    const values = [heading, ...report.rows.slice(0, 250).map((row) => row[index])];
    const cap = report.register ? 56 : 42;
    const width = Math.min(cap, Math.max(12, ...values.map((value) => longestLine(value) + 2)));
    sheet.getColumn(index + 1).width = width;
    return width;
  });
  report.rows.forEach((values, index) => {
    const row = sheet.addRow(values);
    row.alignment = { vertical: 'top', wrapText: true };
    if (report.register) {
      const lines = values.map((value, column) =>
        value
          .split('\n')
          .reduce(
            (count, line) =>
              count + Math.max(1, Math.ceil(line.length / (columnWidths[column] - 2))),
            0,
          ),
      );
      row.height = Math.min(409, Math.max(...lines) * 16 + 6);
    }
    if (index % 2)
      row.eachCell(
        (cell) =>
          (cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF3F7F1' } }),
      );
    row.eachCell(
      (cell) => (cell.border = { bottom: { style: 'hair', color: { argb: 'FFD9E3D8' } } }),
    );
  });
  sheet.autoFilter = {
    from: { row: 4, column: 1 },
    to: { row: Math.max(4, report.rows.length + 4), column: report.headers.length },
  };
  sheet.pageSetup = {
    orientation: report.register || report.headers.length > 5 ? 'landscape' : 'portrait',
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    paperSize: 9,
    ...(report.register ? { printTitlesRow: '1:4' } : {}),
    margins: { left: 0.25, right: 0.25, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 },
  };
  sheet.headerFooter.oddFooter = 'Page &P of &N';
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

function splitPdfCell(value, fits) {
  const parts = [];
  let remaining = value;
  while (!fits(remaining)) {
    let start = 1;
    let end = remaining.length;
    while (start < end) {
      const middle = Math.ceil((start + end) / 2);
      if (fits(remaining.slice(0, middle))) start = middle;
      else end = middle - 1;
    }
    const chunk = remaining.slice(0, start);
    const lineEnd = Math.max(chunk.lastIndexOf('\n'), chunk.lastIndexOf(' ')) + 1;
    const split = lineEnd > start * 0.8 ? lineEnd : start;
    parts.push(remaining.slice(0, split).trimEnd());
    remaining = remaining.slice(split).trimStart();
  }
  return [...parts, remaining];
}

function pdf(report) {
  return new Promise((resolve, reject) => {
    const landscape = report.headers.length > 4,
      doc = new PDFDocument({
        size: 'A4',
        layout: landscape ? 'landscape' : 'portrait',
        margin: 30,
        bufferPages: true,
        info: { Title: report.title, Author: report.company },
      }),
      chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('error', reject);
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    const pageWidth = doc.page.width - 60,
      weights = report.headers.map((h, i) =>
        Math.min(
          2.4,
          Math.max(
            0.7,
            Math.max(h.length, ...report.rows.slice(0, 80).map((r) => longestLine(r[i]))) / 18,
          ),
        ),
      ),
      total = weights.reduce((a, b) => a + b, 0),
      widths = weights.map((w) => (pageWidth * w) / total);
    const drawHeader = () => {
      doc.fillColor('#173d35').font('Helvetica-Bold').fontSize(15).text(report.company);
      doc.fillColor('#263d35').fontSize(12).text(report.title, { continued: false });
      doc
        .fillColor('#6b7c72')
        .font('Helvetica')
        .fontSize(8)
        .text(
          `Exported ${new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kathmandu', dateStyle: 'medium', timeStyle: 'short' }).format(new Date())}${report.from || report.to ? `  |  ${report.from || 'Beginning'} to ${report.to || 'Today'}` : ''}`,
        );
      doc.moveDown(0.7);
    };
    const drawTableHeader = () => {
      const y = doc.y;
      doc.rect(30, y, pageWidth, 24).fill('#214f40');
      let x = 30;
      report.headers.forEach((h, i) => {
        doc
          .fillColor('white')
          .font('Helvetica-Bold')
          .fontSize(report.register ? 9 : 7)
          .text(h, x + 4, y + 7, { width: widths[i] - 8, height: 14, ellipsis: true });
        x += widths[i];
      });
      doc.y = y + 24;
    };
    drawHeader();
    drawTableHeader();
    const bottom = doc.page.height - 35;
    const maxCellHeight = Math.floor(bottom - doc.y - 12);
    const cellFont = () =>
      doc
        .fillColor('#314b40')
        .font('Helvetica')
        .fontSize(report.register ? 9 : 7);
    const optionsFor = (i) => ({
      width: Math.max(1, widths[i] - (report.register ? 12 : 8)),
      align: 'left',
      lineGap: report.register ? 2 : 0,
    });
    const renderRow = (row, rowIndex) => {
      cellFont();
      const contentHeight = Math.max(
        ...row.map((value, i) => doc.heightOfString(value, optionsFor(i))),
      );
      const height = Math.max(
        22,
        report.register ? contentHeight + 12 : Math.min(58, contentHeight + 10),
      );
      if (doc.y + height > bottom) {
        doc.addPage();
        drawHeader();
        drawTableHeader();
      }
      const y = doc.y;
      if (rowIndex % 2 === 1) doc.rect(30, y, pageWidth, height).fill('#f3f7f1');
      let x = 30;
      row.forEach((v, i) => {
        const padding = report.register ? 6 : 4;
        cellFont().text(v, x + padding, y + 6, {
          ...optionsFor(i),
          height: height - (report.register ? 6 : 8),
          ...(report.register ? {} : { ellipsis: true }),
        });
        doc.rect(x, y, widths[i], height).strokeColor('#d9e3d8').lineWidth(0.3).stroke();
        x += widths[i];
      });
      doc.y = y + height;
    };
    report.rows.forEach((row, rowIndex) => {
      if (!report.register) {
        renderRow(row, rowIndex);
        return;
      }
      cellFont();
      const chunks = row.map((value, i) =>
        splitPdfCell(value, (part) => doc.heightOfString(part, optionsFor(i)) <= maxCellHeight),
      );
      const count = Math.max(...chunks.map((parts) => parts.length));
      for (let index = 0; index < count; index++) {
        const values = chunks.map((parts) => parts[index] ?? '');
        if (index && !values[0] && row[0]) values[0] = row[0].split('\n')[0] + ' (continued)';
        renderRow(values, rowIndex);
      }
    });
    if (!report.rows.length)
      doc
        .fillColor('#6b7c72')
        .fontSize(10)
        .text('No matching records.', 30, doc.y + 12);
    const pages = doc.bufferedPageRange();
    for (let i = 0; i < pages.count; i++) {
      doc.switchToPage(i);
      const bottomMargin = doc.page.margins.bottom;
      doc.page.margins.bottom = 0;
      doc
        .fillColor('#75847b')
        .fontSize(7)
        .text(`Page ${i + 1} of ${pages.count}`, 30, doc.page.height - 22, {
          width: pageWidth,
          align: 'right',
          lineBreak: false,
        });
      doc.page.margins.bottom = bottomMargin;
    }
    doc.end();
  });
}

export async function createExport(body) {
  const report = validate(body),
    buffer = report.format === 'xlsx' ? await excel(report) : await pdf(report);
  return {
    buffer,
    type:
      report.format === 'xlsx'
        ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        : 'application/pdf',
    filename: `${safeName(report.company)}-${safeName(report.title)}-${new Date().toISOString().slice(0, 10)}.${report.format}`,
  };
}
