import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bindSiteResources } from '../public/site-resources-ui.js';

test('machine name opens details and its fuel actions without a runtime error', () => {
  const previous = globalThis.document,
    events = {},
    machineButton = { dataset: { equipmentDetail: 'machine-1' } },
    refillButton = { dataset: { fuelFulfil: 'fuel-1' } },
    nodes = new Map();
  const refillForm = {
    dataset: {},
    elements: {
      refill_source: { value: 'drum-1' },
      refill_amount: { closest: () => ({}) },
      invoice_photo: { closest: () => ({}) },
      fulfilled_quantity: {},
    },
    querySelector: () => ({}),
  };
  const node = (key) => {
    if (!nodes.has(key))
      nodes.set(key, {
        addEventListener: (event, fn) => (events[key + ':' + event] = fn),
        classList: { add() {} },
        dataset: {},
        querySelectorAll: () => [],
        insertAdjacentHTML() {},
        querySelector: (selector) => (selector === '[data-log-work]' ? node(selector) : null),
      });
    return nodes.get(key);
  };
  globalThis.document = {
    querySelector: (selector) => (selector === '#fuel-fulfil-form' ? refillForm : node(selector)),
    querySelectorAll: (selector) =>
      ({
        '[data-equipment-detail]': [machineButton],
        '[data-fuel-fulfil]': [refillButton],
      })[selector] || [],
  };
  let html = '';
  try {
    bindSiteResources({
      page: 'Equipment',
      records: {
        equipment: [
          {
            id: 'machine-1',
            name: 'Site truck',
            registration: 'TR-1',
            project_id: 'site-1',
            hours: 100,
            meter_unit: 'Kilometres',
          },
        ],
        equipment_logs: [],
        equipment_fuel_requests: [
          {
            id: 'fuel-1',
            equipment_id: 'machine-1',
            status: 'Approved',
            requested_quantity: 200,
            approved_quantity: 180,
            can_fulfil: true,
            can_fulfil_station: true,
            fuel_stock_options: [{ id: 'drum-1', label: 'Diesel · Drum 1', stock: 80 }],
            request_date: '2026-10-27',
          },
        ],
      },
      projects: [{ id: 'site-1', name: 'Site one' }],
      can: () => true,
      user: { id: 'admin' },
      api: async () => {},
      modal: (value) => (html = value),
      close() {},
      refresh() {},
      toast() {},
    });
    assert.doesNotThrow(() => machineButton.onclick());
    assert.match(html, /Site truck/);
    assert.match(html, /Fuel approvals and refills/);
    assert.match(html, /Record refill/);
    assert.match(html, /Transfer history/);
    assert.match(html, /Work billing/);
    assert.equal(typeof events['[data-log-work]:click'], 'function');
    assert.equal(typeof events['#request-equipment-fuel:click'], 'function');
    assert.equal(typeof events['#transfer-equipment:click'], 'function');
    assert.doesNotThrow(() => refillButton.onclick());
    assert.match(html, /Site drum · Diesel · Drum 1 · 80 L available/);
    assert.match(html, /Fuel station/);
    assert.equal(refillForm.elements.invoice_photo.required, false);
    assert.equal(refillForm.elements.fulfilled_quantity.max, 80);
    refillForm.elements.refill_source.value = 'station';
    refillForm.elements.refill_source.onchange();
    assert.equal(refillForm.elements.invoice_photo.required, true);
    assert.equal(refillForm.elements.fulfilled_quantity.max, 180);
  } finally {
    globalThis.document = previous;
  }
});
