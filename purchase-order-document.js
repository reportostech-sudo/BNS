import PDFDocument from 'pdfkit';
import ExcelJS from 'exceljs';
import {
  orderMoney as money,
  orderQuantity as quantity,
  purchaseOrderHeaders as headers,
  purchaseOrderDetails,
} from './public/purchase-order-details.js';

const navy = '#293C70';
const ink = '#202B42';
const rule = '#C7CFDA';
const tint = '#E8EDF7';
const currencyFormat = '#,##0.00';

function excelDocument(details) {
  const book = new ExcelJS.Workbook();
  book.creator = details.company;
  const sheet = book.addWorksheet('Purchase order');
  sheet.views = [{ showGridLines: false }];
  sheet.columns = [
    { width: 8 },
    { width: 38 },
    { width: 15 },
    { width: 13 },
    { width: 18 },
    { width: 20 },
  ];
  const merge = (range, value, style = {}) => {
    sheet.mergeCells(range);
    const cell = sheet.getCell(range.split(':')[0]);
    cell.value = value;
    cell.alignment = { vertical: 'middle', wrapText: true, ...style.alignment };
    if (style.font) cell.font = style.font;
    if (style.fill) cell.fill = style.fill;
  };
  const fill = (color) => ({
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF' + color.slice(1) },
  });
  const muted = { name: 'Calibri', color: { argb: 'FF' + ink.slice(1) }, size: 11 };
  const band = { font: { ...muted, bold: true, color: { argb: 'FFFFFFFF' } }, fill: fill(navy) };
  const bold = { ...muted, bold: true };
  const center = { horizontal: 'center' };
  merge('A1:F1', details.company, {
    font: { ...bold, name: 'Cambria', size: 22 },
    alignment: center,
  });
  sheet.getRow(1).height = 38;
  merge('A2:F2', details.letterhead, { font: muted, alignment: center });
  sheet.getRow(2).height = 24;
  merge('A3:F3', 'PURCHASE ORDER', { ...band, alignment: center });
  sheet.getRow(3).height = 28;
  for (const [index, [label, value]] of details.metadata.entries()) {
    const row = 5 + Math.floor(index / 2);
    const first = index % 2 === 0;
    merge(
      (first ? 'A' : 'D') + row + ':' + (first ? 'C' : 'F') + row,
      label + '   ' + (value || '—'),
      { font: bold, fill: fill(tint) },
    );
    sheet.getRow(row).height = 29;
  }
  for (const [index, [label, value]] of details.panels.entries()) {
    const [first, last] = index === 0 ? ['A', 'C'] : ['D', 'F'];
    merge(first + '8:' + last + '8', label.toUpperCase(), band);
    merge(first + '9:' + last + '9', value || '—', { font: muted, alignment: { vertical: 'top' } });
    sheet.getRow(9).height = Math.min(
      180,
      Math.max(
        sheet.getRow(9).height || 46,
        16 * (Math.ceil(value.length / 44) + value.split('\n').length),
      ),
    );
  }
  sheet.getRow(8).height = 23;
  merge(
    'A11:F11',
    details.requestNumber ? 'Material request   ' + details.requestNumber : 'Order items',
    { font: bold },
  );
  sheet.getRow(12).values = headers;
  sheet.getRow(12).height = 24;
  sheet.getRow(12).eachCell((cell) => {
    cell.fill = band.fill;
    cell.font = band.font;
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
  });
  sheet.getRow(13).values = [
    1,
    details.description,
    details.quantity,
    details.unit,
    details.rate,
    details.totals[0][1],
  ];
  sheet.getRow(13).height = Math.min(
    360,
    Math.max(
      30,
      15 * (Math.ceil(details.description.length / 32) + details.description.split('\n').length),
    ),
  );
  for (let row = 13; row <= 16; row++) {
    for (let column = 1; column <= headers.length; column++) {
      const cell = sheet.getRow(row).getCell(column);
      cell.font = muted;
      cell.alignment = { vertical: 'top', wrapText: true };
      cell.border = Object.fromEntries(
        ['top', 'left', 'bottom', 'right'].map((side) => [
          side,
          { style: 'thin', color: { argb: 'FF' + rule.slice(1) } },
        ]),
      );
    }
    if (row !== 13) sheet.getRow(row).height = 19;
  }
  for (const cell of ['E13', 'F13']) sheet.getCell(cell).numFmt = currencyFormat;
  merge('A17:D17', 'COMMENTS / SPECIAL INSTRUCTIONS', band);
  merge('A18:D19', details.terms, { font: muted, alignment: { vertical: 'top' } });
  const termsHeight = Math.min(
    390,
    Math.max(25, 8 * (Math.ceil(details.terms.length / 65) + details.terms.split('\n').length)),
  );
  sheet.getRow(18).height = termsHeight;
  sheet.getRow(19).height = termsHeight;
  for (const [index, [label, value]] of details.totals.entries()) {
    const row = 17 + index;
    sheet.getCell('E' + row).value = label;
    const amount = sheet.getCell('F' + row);
    amount.value = value;
    amount.numFmt = currencyFormat;
    for (const cell of [sheet.getCell('E' + row), amount]) {
      cell.font = bold;
      cell.fill = fill(index === 2 ? tint : '#F5F7FA');
      cell.alignment = { vertical: 'middle', horizontal: 'right' };
    }
  }
  let signatureRow = 21;
  if (details.cancellation) {
    merge('A21:F21', 'CANCELLED UNDELIVERED BALANCE', band);
    merge('A22:F22', details.cancellation, { font: muted, alignment: { vertical: 'top' } });
    sheet.getRow(22).height = Math.min(
      390,
      Math.max(
        45,
        15 *
          (Math.ceil(details.cancellation.length / 96) + details.cancellation.split('\n').length),
      ),
    );
    signatureRow = 24;
  }
  merge('D' + signatureRow + ':F' + signatureRow, 'Authorized by', { font: bold });
  merge(
    'D' + (signatureRow + 1) + ':F' + (signatureRow + 1),
    [details.issuer, details.issuedDate].filter(Boolean).join('   |   '),
    { font: muted },
  );
  sheet.getRow(signatureRow + 1).height = 29;
  sheet.pageSetup = {
    paperSize: 9,
    orientation: 'portrait',
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    printArea: 'A1:F' + (signatureRow + 1),
  };
  return book;
}

function renderPdf(doc, details) {
  const left = doc.page.margins.left;
  const width = doc.page.width - left - doc.page.margins.right;
  const right = left + width;
  const bottom = doc.page.height - doc.page.margins.bottom;
  const body = (size = 10) => doc.font('Helvetica').fontSize(size).fillColor(ink);
  const bold = (size = 10, color = ink) =>
    doc.font('Helvetica-Bold').fontSize(size).fillColor(color);
  const box = (x, y, w, h, color) => doc.rect(x, y, w, h).fillAndStroke(color, rule);
  const band = (label, x, y, w) => {
    doc.rect(x, y, w, 21).fill(navy);
    bold(9, '#FFFFFF').text(label, x + 8, y + 6, { width: w - 16 });
  };

  const top = doc.page.margins.top;
  doc.lineWidth(2).moveTo(left, top).lineTo(right, top).stroke(navy);
  doc
    .lineWidth(0.6)
    .font('Times-Bold')
    .fontSize(26)
    .fillColor(navy)
    .text(details.company, left, top + 13, { width, align: 'center' });
  if (details.letterhead) body().text(details.letterhead, { width, align: 'center' });
  doc.moveDown(0.7);
  bold(14, navy).text('PURCHASE ORDER', { width, align: 'center', characterSpacing: 1.3 });

  let y = doc.y + 14;
  const metaWidth = width / 2;
  const metaValueWidth = metaWidth - 90;
  const metaHeight = Math.max(
    30,
    ...details.metadata.map(
      ([, value]) => body(9).heightOfString(String(value || '—'), { width: metaValueWidth }) + 14,
    ),
  );
  for (const [index, [label, value]] of details.metadata.entries()) {
    const x = left + (index % 2) * metaWidth;
    const cellY = y + Math.floor(index / 2) * metaHeight;
    box(x, cellY, metaWidth, metaHeight, '#F5F7FA');
    bold(8, navy).text(label.toUpperCase(), x + 8, cellY + 10, { width: 74 });
    body(9).text(String(value || '—'), x + 82, cellY + 8, { width: metaValueWidth });
  }
  y += 2 * metaHeight + 15;
  const panelWidth = (width - 12) / 2;
  const panelHeight = Math.max(
    60,
    ...details.panels.map(
      ([, value]) =>
        body().heightOfString(value || '—', { width: panelWidth - 16, lineGap: 3 }) + 20,
    ),
  );
  for (const [index, [label, value]] of details.panels.entries()) {
    const x = left + index * (panelWidth + 12);
    band(label.toUpperCase(), x, y, panelWidth);
    box(x, y + 21, panelWidth, panelHeight, '#FFFFFF');
    body().text(value || '—', x + 8, y + 30, { width: panelWidth - 16, lineGap: 3 });
  }

  y += panelHeight + 42;
  if (details.requestNumber) {
    body(9).text('Material request  ' + details.requestNumber, left, y, { width });
    y = doc.y + 6;
  }
  const widths = [36, width - 36 - 60 - 53 - 77 - 88, 60, 53, 77, 88];
  const xs = widths.map(
    (_, index) => left + widths.slice(0, index).reduce((sum, value) => sum + value, 0),
  );
  const columns = ['center', 'left', 'right', 'center', 'right', 'right'];
  const descriptionOptions = { width: widths[1] - 14, lineGap: 2 };
  const descriptionHeight = body().heightOfString(details.description, descriptionOptions);
  const longDescription = descriptionHeight > 160;
  doc.rect(left, y, width, 24).fill(navy);
  headers.forEach((header, index) => {
    bold(8.5, '#FFFFFF').text(header.toUpperCase(), xs[index] + 7, y + 8, {
      width: widths[index] - 14,
      align: columns[index],
    });
  });
  y += 24;
  const rowHeight = longDescription ? 31 : Math.max(31, descriptionHeight + 16);
  const values = [
    1,
    longDescription ? 'See material description below' : details.description,
    quantity(details.quantity),
    details.unit,
    money(details.rate),
    money(details.totals[0][1]),
  ];
  values.forEach((value, index) => {
    box(xs[index], y, widths[index], rowHeight, '#FFFFFF');
    body().text(String(value), xs[index] + 7, y + 8, {
      width: widths[index] - 14,
      align: columns[index],
      lineGap: 2,
    });
  });
  y += rowHeight;
  for (let row = 0; row < 3; row++) {
    widths.forEach((w, index) => box(xs[index], y, w, 18, row % 2 === 0 ? '#F7F9FC' : '#FFFFFF'));
    y += 18;
  }

  const totalsWidth = 190;
  const notesWidth = width - totalsWidth - 12;
  const compactTerms =
    !longDescription &&
    body().heightOfString(details.terms, {
      width: notesWidth - 16,
      lineGap: 3,
    }) +
      37 <=
      Math.min(160, bottom - y - 90);
  let afterNotes = y;
  if (compactTerms) {
    band('COMMENTS / SPECIAL INSTRUCTIONS', left, y, notesWidth);
    const notesHeight = Math.max(
      59,
      body().heightOfString(details.terms, { width: notesWidth - 16, lineGap: 3 }) + 16,
    );
    box(left, y + 21, notesWidth, notesHeight, '#FFFFFF');
    body().text(details.terms, left + 8, y + 29, { width: notesWidth - 16, lineGap: 3 });
    afterNotes = y + 21 + notesHeight;
  }
  details.totals.forEach(([label, amount], index) => {
    const rowY = y + index * 26;
    box(right - totalsWidth, rowY, totalsWidth, 26, index === 2 ? tint : '#F5F7FA');
    bold(9, navy).text(label, right - totalsWidth + 8, rowY + 8, { width: 79 });
    bold(10).text(money(amount), right - 96, rowY + 8, { width: 88, align: 'right' });
  });
  doc.x = left;
  doc.y = Math.max(y + 78, afterNotes) + 17;
  const note = (label, value) => {
    if (doc.y > bottom - 55) doc.addPage();
    bold(9, navy).text(label, left, doc.y, { width });
    doc.moveDown(0.35);
    body().text(value, left, doc.y, { width, lineGap: 3 });
    doc.moveDown(0.9);
  };
  if (longDescription) note('MATERIAL DESCRIPTION', details.description);
  if (!compactTerms) note('COMMENTS / SPECIAL INSTRUCTIONS', details.terms);
  if (details.cancellation) note('CANCELLED UNDELIVERED BALANCE', details.cancellation);
  if (doc.y > bottom - 65) doc.addPage();
  const signatureTop = Math.max(doc.y + 15, doc.page.height - 150);
  doc
    .moveTo(right - totalsWidth, signatureTop)
    .lineTo(right, signatureTop)
    .stroke(rule);
  bold(9, navy).text('AUTHORIZED BY', right - totalsWidth, signatureTop + 8, {
    width: totalsWidth,
    align: 'right',
  });
  body().text(details.issuer, { width: totalsWidth, align: 'right' });
  if (details.issuedDate) body(9).text(details.issuedDate, { width: totalsWidth, align: 'right' });

  const pages = doc.bufferedPageRange();
  for (let i = 0; i < pages.count; i++) {
    doc.switchToPage(i);
    const bottomMargin = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    const footerY = doc.page.height - 40;
    doc
      .moveTo(left, footerY - 7)
      .lineTo(right, footerY - 7)
      .stroke(rule);
    body(8).text(details.reference, left, footerY, { width: width - 100, lineBreak: false });
    body(8).text('Page ' + (i + 1) + ' of ' + pages.count, right - 90, footerY, {
      width: 90,
      align: 'right',
      lineBreak: false,
    });
    doc.page.margins.bottom = bottomMargin;
  }
}

export async function purchaseOrderDocument({ order, request, project, branding, format }) {
  if (!['pdf', 'xlsx'].includes(format))
    throw Object.assign(Error('Choose PDF or Excel'), { status: 400 });
  const details = purchaseOrderDetails({ order, request, project, branding });
  const filename = String(order.po_no).replace(/[^a-zA-Z0-9_-]/g, '-') + '.' + format;
  if (format === 'xlsx')
    return {
      buffer: Buffer.from(await excelDocument(details).xlsx.writeBuffer()),
      filename,
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    };
  const buffer = await new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margins: { top: 36, bottom: 60, left: 36, right: 36 },
      bufferPages: true,
      info: { Title: 'Purchase order ' + details.reference, Author: details.company },
    });
    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    renderPdf(doc, details);
    doc.end();
  });
  return { buffer, filename, type: 'application/pdf' };
}
