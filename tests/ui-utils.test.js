import test from 'node:test';
import assert from 'node:assert/strict';
import {
  escapeHtml,
  formatNpr,
  formatQuantity,
  kathmanduToday,
  shortDate,
  statusBadge,
} from '../public/ui-utils.js';

test('shared UI helpers escape untrusted values and format display data', () => {
  assert.equal(
    escapeHtml(`<script title="x">Tom & Jerry's</script>`),
    '&lt;script title=&quot;x&quot;&gt;Tom &amp; Jerry&#39;s&lt;/script&gt;',
  );
  assert.equal(shortDate('2026-11-11T06:30:00.000Z'), '2026-11-11');
  assert.equal(formatNpr(123456.789, 2), 'NPR 1,23,456.79');
  assert.equal(formatQuantity('1.000'), '1');
  assert.equal(formatQuantity('5.500'), '5.5');
  assert.equal(formatQuantity('5.125'), '5.125');
  assert.equal(
    statusBadge('Pending Review', true),
    '<span class="badge Pending-Review">Pending Review</span>',
  );
});

test('Kathmandu date helper does not depend on the server timezone', () => {
  assert.equal(kathmanduToday(new Date('2026-11-10T18:30:00.000Z')), '2026-11-11');
});
