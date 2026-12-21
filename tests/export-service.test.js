import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { createExport } from '../export-service.js';

const request = {
  company: 'Bidari Construction',
  title: 'Daily progress',
  headers: ['Date', 'Project', 'Activity', 'Status'],
  rows: [
    ['2026-10-25', 'Durbar Marg', 'Electrical wiring', 'Approved'],
    ['2026-10-24', 'Water Supply', 'Pipe laying', 'Pending'],
  ],
  from: '2026-10-01',
  to: '2026-10-31',
};

test('Excel export is a readable formatted workbook containing every filtered row', async () => {
  const result = await createExport({ ...request, format: 'xlsx' });
  assert.equal(result.type, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  assert.equal(result.buffer.subarray(0, 2).toString(), 'PK');
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(result.buffer);
  const sheet = workbook.worksheets[0];
  assert.equal(sheet.getCell('A1').value, 'Bidari Construction');
  assert.equal(sheet.getCell('A4').value, 'Date');
  assert.equal(sheet.getCell('B5').value, 'Durbar Marg');
  assert.equal(sheet.getCell('D6').value, 'Pending');
  assert.ok(sheet.autoFilter);
});

test('PDF export is a multi-column PDF with report metadata', async () => {
  const result = await createExport({ ...request, format: 'pdf' });
  assert.equal(result.type, 'application/pdf');
  assert.equal(result.buffer.subarray(0, 5).toString(), '%PDF-');
  assert.ok(result.buffer.length > 1000);
  assert.match(result.filename, /daily-progress.*\.pdf$/);
});

test('register exports preserve labeled lines and make room for multiline rows', async () => {
  const quantities = 'Delivered: 3,500 kg\nAccepted: 3,000 kg\nRejected: 500 kg';
  const report = {
    ...request,
    title: 'Goods receipts',
    layout: 'register',
    headers: [
      'Goods receipt',
      'Material & supplier',
      'Quantities',
      'Store & receiver',
      'Delivery balance',
    ],
    rows: [
      [
        'GRN-0001\nReceived: 2026-10-25',
        'Reinforcement steel\nProfessional Steel',
        quantities,
        'Store / yard: Main store\nReceived by: Inspector',
        'Balance pending\nInspection: Damaged in transit',
      ],
    ],
  };
  const { buffer } = await createExport({ ...report, format: 'xlsx' });
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  const sheet = workbook.worksheets[0];
  assert.equal(sheet.getCell('C5').value, quantities);
  assert.equal(sheet.getCell('C5').alignment.wrapText, true);
  assert.ok(sheet.getRow(5).height >= 48);
  assert.equal(sheet.pageSetup.orientation, 'landscape');
  const pdf = await createExport({ ...report, format: 'pdf' });
  assert.equal(pdf.buffer.toString('latin1').match(/\/Type \/Page\b/g)?.length, 1);
  const longNotes = await createExport({
    ...report,
    format: 'pdf',
    rows: [
      report.rows[0].map((value, index) =>
        index === 4 ? 'Inspection line for this receipt\n'.repeat(100) : value,
      ),
    ],
  });
  assert.ok(longNotes.buffer.toString('latin1').match(/\/Type \/Page\b/g).length > 1);
});

test('exports reject unsupported formats and oversized tables', async () => {
  await assert.rejects(() => createExport({ ...request, format: 'csv' }), /PDF or Excel/);
  await assert.rejects(
    () =>
      createExport({
        ...request,
        format: 'xlsx',
        rows: Array.from({ length: 10001 }, () => ['x']),
      }),
    /10,000/,
  );
});
