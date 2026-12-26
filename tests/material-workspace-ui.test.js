import test from 'node:test';
import assert from 'node:assert/strict';
import {
  procurementView,
  storeRequestsView,
  sourcingHistoryView,
  materialRequestWorkflow,
} from '../public/procurement-ui.js';
import { selectMaterialSection, siteResourcesView } from '../public/site-resources-ui.js';
const records = {
  requests: [],
  purchase_orders: [
    {
      id: 'o',
      po_no: 'PO-1',
      supplier_name: '<supplier>',
      status: 'Issued',
      project_id: 'p',
      quantity: 2,
    },
  ],
  goods_receipts: [],
  can_receive: true,
  can_request: true,
};
test('sourcing history shows scoped chronological decisions with escaped reasons', () => {
  const html = sourcingHistoryView({ id: 'rfq', rfq_no: 'RFQ-1' }, [
    { rfq_id: 'other', action: 'PRIVATE', created_at: '2026-11-01', snapshot: {} },
    {
      rfq_id: 'rfq',
      action: 'RFQ cancelled',
      actor_name: '<buyer>',
      created_at: '2026-11-02T00:00:00Z',
      snapshot: { status: 'Cancelled', review_note: '<changed scope>' },
    },
    {
      rfq_id: 'rfq',
      action: 'RFQ opened',
      actor_name: 'Buyer',
      created_at: '2026-11-01T00:00:00Z',
      snapshot: { status: 'Open' },
    },
  ]);
  assert.doesNotMatch(html, /PRIVATE/);
  assert.match(html, /&lt;buyer&gt;/);
  assert.match(html, /&lt;changed scope&gt;/);
  assert.match(html, /05:45/);
  assert(html.indexOf('RFQ opened') < html.indexOf('RFQ cancelled'));
});
test('award reviewers see the recommendation exception and comparable quote quantities', () => {
  const html = procurementView({
    records: {
      ...records,
      can_approve_sourcing: true,
      requests: [{ id: 'r', unit: 'bag', status: 'Approved' }],
      rfqs: [
        {
          id: 'rfq',
          request_id: 'r',
          status: 'Pending Award',
          minimum_quotes: 3,
          recommendation_note: '<Limited suppliers>',
          recommended_by_name: 'Buyer',
          recommended_by: 'buyer',
          terms: 'Delivery included',
        },
      ],
      quotations: [
        {
          rfq_id: 'rfq',
          supplier_name: 'Supplier',
          quantity: 20,
          unit_rate: 100,
          tax_rate: 13,
          total_amount: 2260,
          delivery_days: 2,
          technically_compliant: true,
          commercial_note: 'Valid for seven days',
        },
      ],
    },
    projects: [],
    materials: [],
    user: { id: 'reviewer' },
  });
  assert.match(html, /&lt;Limited suppliers&gt;/);
  assert.match(html, /Delivery included/);
  assert.match(html, /20 bag at/);
  assert.match(html, /tax 13%/);
  assert.match(html, /Valid for seven days/);
  assert.match(html, /data-review-rfq="rfq:approve"/);
});
test('receiving panel exposes open deliveries without unrelated request and order registers', () => {
  const html = procurementView({
    records,
    projects: [],
    materials: [],
    user: {},
    section: 'Goods receipts',
  });
  assert.match(html, /Deliveries to verify/);
  assert.match(html, /data-receive-po="o"/);
  assert.match(html, /&lt;supplier&gt;/);
  assert.match(html, /<h2>Goods receipts/);
  assert.doesNotMatch(html, /<h2>Material requests|<h2>Purchase orders|id="new-request"/);
});
test('request panel offers submission and excludes receiving and order registers', () => {
  const html = procurementView({
    records,
    projects: [],
    materials: [],
    user: {},
    section: 'Material requests',
  });
  assert.match(html, /id="new-request"/);
  assert.doesNotMatch(html, /<h2>Goods receipts|<h2>Purchase orders|Deliveries to verify/);
});
test('material workspace exposes procurement steps only to permitted users', () => {
  const html = siteResourcesView({
    page: 'Materials',
    records: { materials: [] },
    projects: [],
    can: (p) => p === 'record:material_use',
    user: {},
    procurement: {},
  });
  assert.match(html, /data-material-tab="use"/);
  assert.doesNotMatch(
    html,
    /data-material-tab="requests"|data-material-tab="orders"|data-material-tab="receipts"|data-material-tab="transfers"/,
  );
  assert.match(html, /Record use & returns/);
});

test('material workspace exposes controlled physical counts only to assigned permissions', () => {
  const html = siteResourcesView({
    page: 'Materials',
    records: {
      materials: [{ id: 'm', project_id: 'p', name: 'Cement', stock: 100, unit: 'bags' }],
      material_stock_counts: [{ id: 'c', status: 'Pending' }],
    },
    projects: [{ id: 'p', name: 'Site A' }],
    can: (permission) => permission === 'approve:stock_counts',
    user: { id: 'reviewer' },
    procurement: {},
  });
  assert.match(html, /data-material-tab="counts"/);
  assert.match(html, /Physical counts 1/);
  assert.doesNotMatch(html, /data-material-tab="transfers"/);
});

test('requests with a PO show receiving next steps and hide direct stock issue', () => {
  const request = { id: 'r', status: 'Approved', request_no: 'MR-1', quantity: 50, unit: 'bags' };
  const common = {
    requests: [request],
    purchase_orders: [{ id: 'po', request_id: 'r', po_no: 'PO-1', status: 'Issued', quantity: 50 }],
    goods_receipts: [],
    can_issue: true,
    can_order: true,
    can_receive: true,
  };
  let html = procurementView({
    records: common,
    projects: [],
    materials: [],
    user: {},
    section: 'Material requests',
  });
  assert.doesNotMatch(html, /data-issue-demand|data-make-po/);
  assert.match(html, /data-view-po="po"/);
  assert.match(html, /data-receive-po="po"/);
  assert.match(html, /Awaiting supplier delivery/);
  html = procurementView({
    records: { ...common, can_receive: false },
    projects: [],
    materials: [],
    user: {},
    section: 'Material requests',
  });
  assert.doesNotMatch(html, /data-receive-po/);
  html = procurementView({
    records: { ...common, purchase_orders: [] },
    projects: [],
    materials: [],
    user: {},
    section: 'Material requests',
  });
  assert.doesNotMatch(html, /data-issue-demand/);
  assert.match(html, /data-make-po/);
  html = procurementView({
    records: {
      ...common,
      purchase_orders: [{ ...common.purchase_orders[0], status: 'Closed' }],
      goods_receipts: [{ purchase_order_id: 'po', accepted_quantity: 50 }],
    },
    projects: [],
    materials: [],
    user: {},
    section: 'Material requests',
  });
  assert.doesNotMatch(html, /data-issue-demand|data-receive-po/);
  assert.match(html, /Delivery completed/);
  assert.match(html, /Closed requests/);
  assert.match(html, /data-view-po="po"/);
});

test('partial deliveries stay pending and cancelled balances close without implying a stock issue', () => {
  const request = { id: 'r', status: 'Approved', quantity: 50, unit: 'bags' };
  const order = { id: 'po', request_id: 'r', status: 'Issued', quantity: 50 };
  const receipt = { purchase_order_id: 'po', accepted_quantity: 20 };
  const partial = materialRequestWorkflow(request, {
    purchase_orders: [order],
    goods_receipts: [receipt],
  });
  assert.equal(partial.open, true);
  assert.equal(partial.step, 4);
  assert.match(partial.next[2], /20 bags accepted · 30 bags still due/);
  const closed = materialRequestWorkflow(request, {
    purchase_orders: [{ ...order, status: 'Closed', cancelled_quantity: 30 }],
    goods_receipts: [receipt],
  });
  assert.equal(closed.open, false);
  assert.equal(closed.next[0], 'Delivery closed with balance cancelled');
  assert.match(closed.stages[4][1], /20 bags accepted · 30 bags cancelled/);
  assert.equal(closed.stages[5][1], 'Tracked in Stock issue');
});

test('store request register separates requester and storekeeper controls and escapes handover details', () => {
  const common = {
    store_requests: [
      {
        id: 's',
        project_id: 'p',
        material_id: 'm',
        request_no: 'SR-1',
        quantity: '10.000000',
        purpose: '<footings>',
        recipient: 'Crew',
        status: 'Partially issued',
        requested_by: 'pm',
        requested_by_name: 'Manager',
      },
    ],
    store_issues: [{ store_request_id: 's', quantity: '4.250000' }],
    can_request_store: true,
    can_issue_store: false,
  };
  let html = storeRequestsView({
    records: common,
    materials: [
      { id: 'm', name: 'Cement', stock: '8.500000', unit: 'bags', store_location: 'Office store' },
    ],
    projects: [],
    user: { id: 'pm', role: 'project_manager' },
  });
  assert.match(html, /new-store-request/);
  assert.doesNotMatch(html, /data-store-issue=/);
  assert.match(html, /5.75 remaining/);
  assert.match(html, /&lt;footings&gt;/);
  assert.match(html, /Office store/);
  assert.match(html, /10 bags/);
  assert.match(html, /8\.5 bags/);
  assert.match(html, /4\.25 issued/);
  assert.doesNotMatch(html, /\.\d*0000/);
  html = storeRequestsView({
    records: { ...common, can_request_store: false, can_issue_store: true },
    materials: [],
    projects: [],
    user: { id: 'sk', role: 'storekeeper' },
  });
  assert.match(html, /data-store-issue="s"/);
  assert.doesNotMatch(html, /id="new-store-request"/);
});

test('storekeepers can manage site fuel stock and approved equipment refills', () => {
  selectMaterialSection('fuel');
  try {
    const html = siteResourcesView({
      page: 'Materials',
      records: {
        equipment: [
          { id: 'machine', name: 'Site crane', project_id: 'p' },
          { id: 'other-machine', name: 'JCB', project_id: 'other' },
        ],
        materials: [
          {
            id: 'drum',
            project_id: 'p',
            name: 'Diesel',
            store_location: 'Drum 1',
            stock: '155.000000',
            minimum: '30.500000',
            is_fuel_stock: true,
          },
          { id: 'cement', project_id: 'p', name: 'Cement', store_location: 'Store', stock: 50 },
        ],
        equipment_fuel_requests: [
          {
            id: 'ready',
            equipment_id: 'machine',
            project_id: 'p',
            approved_quantity: 25,
            can_fulfil: true,
            fuel_stock_options: [{ id: 'drum' }],
          },
          { id: 'elsewhere', equipment_id: 'other-machine', project_id: 'other', can_fulfil: true },
        ],
      },
      projects: [
        { id: 'p', name: 'West Site' },
        { id: 'other', name: 'East Site' },
      ],
      can: (permission) => permission === 'create:materials',
    });
    assert.match(html, /Site crane/);
    assert.match(html, /West Site/);
    assert.match(html, /Drum 1/);
    assert.match(html, /155 L/);
    assert.match(html, /30\.5 L/);
    assert.doesNotMatch(html, /155\.000000|30\.500000/);
    assert.match(html, /data-fuel-receipt="drum"/);
    assert.match(html, /id="new-fuel-drum"/);
    assert.match(html, /data-add-site-drum="other"/);
    assert.doesNotMatch(html, /Cement/);
    assert.match(html, /data-drum-refill="ready"/);
    assert.doesNotMatch(html, /data-drum-refill="elsewhere"/);
  } finally {
    selectMaterialSection('stock');
  }
});
