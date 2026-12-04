import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bindSiteResources } from '../public/site-resources-ui.js';

test('machine name opens details and its fuel actions without a runtime error', () => {
  const previous = globalThis.document,
    events = {},
    machineButton = { dataset: { equipmentDetail: 'machine-1' } },
    nodes = new Map();
  const node = (key) => {
    if (!nodes.has(key))
      nodes.set(key, {
        addEventListener: (event, fn) => (events[key + ':' + event] = fn),
        classList: { add() {} },
      });
    return nodes.get(key);
  };
  globalThis.document = {
    querySelector: (selector) => node(selector),
    querySelectorAll: (selector) => (selector === '[data-equipment-detail]' ? [machineButton] : []),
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
    assert.equal(typeof events['#request-equipment-fuel:click'], 'function');
    assert.equal(typeof events['#transfer-equipment:click'], 'function');
  } finally {
    globalThis.document = previous;
  }
});
