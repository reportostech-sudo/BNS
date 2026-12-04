import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateFuelInvoice } from '../fuel-invoice.js';
test('invoice accepts image bytes and rejects unsupported or oversized proof', () => {
  const data = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0]).toString('base64');
  assert.equal(validateFuelInvoice({ name: 'invoice.png', data }).type, 'image/png');
  assert.throws(() =>
    validateFuelInvoice({ data: Buffer.from('<script>bad</script>').toString('base64') }),
  );
  assert.throws(() =>
    validateFuelInvoice({ data: Buffer.alloc(3 * 1024 * 1024 + 1).toString('base64') }),
  );
});
