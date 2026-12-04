import PDFDocument from 'pdfkit';
import ExcelJS from 'exceljs';
const date = (v) => String(v || '').slice(0, 10),
  money = (v) =>
    Number(v || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export async function purchaseOrderDocument({ order, request, project, branding, format }) {
  if (!['pdf', 'xlsx'].includes(format))
    throw Object.assign(Error('Choose PDF or Excel'), { status: 400 });
  const subtotal = Math.round(Number(order.quantity) * Number(order.unit_rate) * 100) / 100,
    tax = Math.round(subtotal * Number(order.tax_rate || 0)) / 100,
    total = subtotal + tax;
  const filename = String(order.po_no).replace(/[^a-zA-Z0-9_-]/g, '-') + '.' + format;
  if (format === 'xlsx') {
    const book = new ExcelJS.Workbook();
    book.creator = branding.company_name;
    const sheet = book.addWorksheet('Purchase order');
    sheet.columns = [{ width: 28 }, { width: 38 }, { width: 16 }, { width: 16 }, { width: 18 }];
    sheet.mergeCells('A1:E1');
    sheet.getCell('A1').value = branding.company_name;
    sheet.getCell('A1').font = { bold: true, size: 20 };
    sheet.mergeCells('A2:E2');
    sheet.getCell('A2').value = 'PURCHASE ORDER · ' + order.po_no;
    for (const row of [
      ['Status', order.status],
      ['PO date', date(order.po_date)],
      ['Supplier', order.supplier_name],
      ['Supplier PAN / VAT', order.supplier_pan || 'Not recorded'],
      ['Project', project?.name || ''],
      ['Deliver to', project?.location || project?.name || ''],
      ['Required delivery', date(order.delivery_date)],
      ['Material request', request?.request_no || ''],
    ])
      sheet.addRow(row);
    sheet.addRow([]);
    const head = sheet.addRow([
      'Description / specification',
      'Quantity',
      'Unit',
      'Rate (NPR)',
      'Amount (NPR)',
    ]);
    head.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    head.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF214F40' } };
    sheet.addRow([
      request?.item_description + (request?.specification ? ' · ' + request.specification : ''),
      Number(order.quantity),
      request?.unit || '',
      Number(order.unit_rate),
      subtotal,
    ]);
    sheet.addRow(['Subtotal', '', '', '', subtotal]);
    sheet.addRow(['Tax ' + Number(order.tax_rate || 0) + '%', '', '', '', tax]);
    sheet.addRow(['Total (NPR)', '', '', '', total]);
    sheet.addRow(['Delivery / payment terms', order.terms || 'Not specified']);
    if (Number(order.cancelled_quantity) > 0) {
      sheet.addRow([
        'Cancelled undelivered quantity',
        Number(order.cancelled_quantity),
        request?.unit || '',
      ]);
      sheet.addRow(['Cancellation reason', order.balance_note || '']);
      sheet.addRow(['Recorded by', order.balance_closed_by_name || '']);
    }
    sheet.addRow(['Issued by', order.issued_by_name || '']);
    sheet.addRow(['Issued at', order.issued_at ? new Date(order.issued_at).toISOString() : '']);
    sheet.eachRow((row) => {
      row.alignment = { vertical: 'top', wrapText: true };
      row.height = Math.max(24, Number(row.number === 12 ? 48 : 24));
    });
    sheet.pageSetup = {
      paperSize: 9,
      orientation: 'portrait',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
    };
    return {
      buffer: Buffer.from(await book.xlsx.writeBuffer()),
      filename,
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    };
  }
  const buffer = await new Promise((resolve, reject) => {
    const doc = new PDFDocument({
        size: 'A4',
        margin: 48,
        bufferPages: true,
        info: { Title: 'Purchase order ' + order.po_no, Author: branding.company_name },
      }),
      chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    const width = doc.page.width - 96;
    const paragraph = (label, value) => {
      doc.font('Helvetica-Bold').fontSize(10).fillColor('#214f40').text(label);
      doc
        .font('Helvetica')
        .fontSize(11)
        .fillColor('#263d35')
        .text(String(value || 'Not specified'), { width, lineGap: 4 });
      doc.moveDown(0.7);
    };
    doc
      .font('Helvetica-Bold')
      .fontSize(22)
      .fillColor('#173d35')
      .text(branding.company_name, { width });
    doc
      .font('Helvetica')
      .fontSize(10)
      .fillColor('#6b7c72')
      .text(branding.tagline || '');
    doc.moveDown();
    doc.font('Helvetica-Bold').fontSize(18).fillColor('#173d35').text('PURCHASE ORDER');
    doc.fontSize(12).text(order.po_no + '  |  ' + order.status);
    doc.moveDown();
    paragraph(
      'ORDER DATE / REQUIRED DELIVERY',
      date(order.po_date) + ' / ' + date(order.delivery_date),
    );
    paragraph(
      'SUPPLIER',
      order.supplier_name + '\nPAN / VAT: ' + (order.supplier_pan || 'Not recorded'),
    );
    paragraph(
      'PROJECT / DELIVERY LOCATION',
      (project?.name || '') + '\n' + (project?.location || ''),
    );
    paragraph('MATERIAL REQUEST', request?.request_no || '');
    paragraph(
      'MATERIAL / SPECIFICATION',
      (request?.item_description || '') +
        (request?.specification ? '\n' + request.specification : ''),
    );
    doc
      .font('Helvetica-Bold')
      .fontSize(10)
      .fillColor('#214f40')
      .text(
        'ORDERED QUANTITY                    UNIT RATE (NPR)                    LINE TOTAL (NPR)',
      );
    doc.moveDown(0.5);
    doc
      .font('Helvetica')
      .fontSize(11)
      .fillColor('#263d35')
      .text(
        `${order.quantity} ${request?.unit || ''}                         ${money(order.unit_rate)}                         ${money(subtotal)}`,
      );
    doc.moveDown();
    if (Number(order.cancelled_quantity) > 0)
      paragraph(
        'CANCELLED UNDELIVERED BALANCE',
        `${order.cancelled_quantity} ${request?.unit || ''}\n${order.balance_note || ''}\nRecorded by: ${order.balance_closed_by_name || ''}\nOriginal ordered quantity and value are retained below; supplier invoices must match accepted receipts.`,
      );
    paragraph(
      'ORDER VALUE',
      `Subtotal: NPR ${money(subtotal)}\nTax (${Number(order.tax_rate || 0)}%): NPR ${money(tax)}\nTOTAL: NPR ${money(total)}`,
    );
    paragraph('DELIVERY AND PAYMENT TERMS', order.terms || 'Not specified');
    paragraph('ISSUED BY', order.issued_by_name || 'Authorized purchasing team');
    const pages = doc.bufferedPageRange();
    for (let i = 0; i < pages.count; i++) {
      doc.switchToPage(i);
      doc
        .font('Helvetica')
        .fontSize(8)
        .fillColor('#718175')
        .text(order.po_no + ' · Page ' + (i + 1) + ' of ' + pages.count, 48, doc.page.height - 34, {
          width,
          align: 'right',
          lineBreak: false,
        });
    }
    doc.end();
  });
  return { buffer, filename, type: 'application/pdf' };
}
