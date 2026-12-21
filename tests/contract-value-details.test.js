import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { formatNpr } from '../public/ui-utils.js';
const source = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
function evaluate(name, ctx) {
  const body = source.split('function ' + name + '(')[1].split('\nfunction ')[0];
  vm.runInNewContext('function ' + name + '(' + body, ctx);
  return ctx[name];
}
const escape = (v) =>
  String(v ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
test('contract value breakdown shows exact assigned-project amounts and total without HTML injection', () => {
  const ctx = { uiCan: () => true, esc: escape, formatNpr },
    html = evaluate(
      'contractValueBreakdownHtml',
      ctx,
    )([
      {
        name: '<Building>',
        code: 'BLD',
        type: 'Building',
        location: 'Kathmandu',
        budget: 250000.5,
      },
      { name: 'Road', budget: 750000.5 },
    ]);
  assert.match(html, /&lt;Building&gt;/);
  assert.match(html, /NPR 2,50,000.50/);
  assert.match(html, /NPR 7,50,000.50/);
  assert.match(html, /NPR 10,00,001<\/strong>/);
  assert.match(html, /25.0%/);
  assert.doesNotMatch(html, /<Building>/);
});
test('contract value drilldown is permission gated and zero-project data is valid', () => {
  assert.equal(
    evaluate('contractValueBreakdownHtml', { uiCan: () => false })([{ budget: 123456 }]),
    '',
  );
  const html = evaluate('contractValueBreakdownHtml', {
    uiCan: () => true,
    esc: escape,
    formatNpr,
  })([]);
  assert.match(html, /No assigned projects/);
  assert.match(html, /NPR 0<\/strong>/);
  const ctx = { uiCan: () => true, icon: () => '' };
  assert.match(
    evaluate('stat', ctx)('Total contract value', '1 Cr', 'NPR', 'finance'),
    /data-contract-values/,
  );
  ctx.uiCan = () => false;
  assert.doesNotMatch(
    ctx.stat('Total contract value', '1 Cr', 'NPR', 'finance'),
    /data-contract-values/,
  );
});
