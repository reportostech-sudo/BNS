import { workStageOptions } from './work-stage-selection.js';
import { kathmanduToday } from './ui-utils.js';
import { canReviewSubmission } from './review-access.js';
import { bindPartyPickers, partyPicker } from './party-picker.js';
import {
  escapeHtml as e,
  formatNpr,
  formatQuantity as q,
  shortDate as d,
  statusBadge as badge,
} from './ui-utils.js';
import {
  orderMoney,
  orderQuantity,
  purchaseOrderDetails,
  purchaseOrderHeaders,
} from './purchase-order-details.js?v=1';

const cash = formatNpr;

function purchaseOrderSheet(details, canViewCost) {
  const headers = canViewCost ? purchaseOrderHeaders : purchaseOrderHeaders.slice(0, 4);
  return `<article class="po-sheet" aria-label="Purchase order document">
    <header class="po-letterhead">
      <h3>${e(details.company)}</h3>
      ${details.letterhead ? `<p>${e(details.letterhead)}</p>` : ''}
      <p class="po-document-title">Purchase order</p>
    </header>
    <dl class="po-meta">${details.metadata
      .map(([label, value]) => `<div><dt>${e(label)}</dt><dd>${e(value || '—')}</dd></div>`)
      .join('')}</dl>
    <div class="po-parties">
      ${details.panels
        .map(
          ([label, value]) =>
            `<section><h4 class="po-band">${e(label)}</h4><p>${e(value || '—')}</p></section>`,
        )
        .join('')}
    </div>
    ${details.requestNumber ? `<p class="po-request">Material request <strong>${e(details.requestNumber)}</strong></p>` : ''}
    <div class="po-items-scroll" role="region" aria-label="Purchase order items" tabindex="0">
      <table class="po-items${canViewCost ? ' po-items-priced' : ''}" aria-label="Order items">
        <thead><tr>${headers.map((label) => `<th scope="col">${e(label)}</th>`).join('')}</tr></thead>
        <tbody>
          <tr><td>1</td><td class="po-description">${e(details.description)}</td>
            <td>${orderQuantity(details.quantity)}</td><td>${e(details.unit)}</td>
            ${canViewCost ? `<td>${orderMoney(details.rate)}</td><td>${orderMoney(details.totals[0][1])}</td>` : ''}
          </tr>
          ${`<tr aria-hidden="true">${'<td></td>'.repeat(headers.length)}</tr>`.repeat(3)}
        </tbody>
      </table>
    </div>
    <div class="po-summary${canViewCost ? ' po-summary-priced' : ''}">
      <section class="po-comments"><h4 class="po-band">Comments / Special instructions</h4><p>${e(details.terms)}</p></section>
      ${
        canViewCost
          ? `<dl class="po-totals" aria-label="Order totals">${details.totals
              .map(
                ([label, amount]) =>
                  `<div><dt>${e(label)}</dt><dd>${orderMoney(amount)}</dd></div>`,
              )
              .join('')}</dl>`
          : ''
      }
    </div>
    ${canViewCost ? '' : '<p class="po-cost-note">Commercial values are restricted by your permissions.</p>'}
    ${details.cancellation ? `<section class="po-cancellation"><h4 class="po-band">Cancelled undelivered balance</h4><p>${e(details.cancellation)}</p></section>` : ''}
    <div class="po-authorization">
      <h4>Authorized by</h4><p>${e(details.issuer)}</p>
      ${details.issuedDate ? `<p>${e(details.issuedDate)}</p>` : ''}
    </div>
    <footer class="po-sheet-footer">${e(details.reference)}</footer>
  </article>`;
}

export function materialRequestReviewAction(request, records, user) {
  const director = user?.role === 'director';
  if (!director && !canReviewSubmission(user, request.submitted_by)) return null;
  if (request.status === 'Pending Verification' && records.can_verify) return 'verify';
  if (
    request.status === 'Head Office Review' &&
    records.can_approve &&
    (director || canReviewSubmission(user, request.verified_by))
  )
    return 'approve';
  return null;
}

export function canReviewSupplierAward(rfq, records, user) {
  return (
    records.can_approve_sourcing &&
    rfq.status === 'Pending Award' &&
    (user?.role === 'director' || canReviewSubmission(user, rfq.recommended_by))
  );
}

function activeRequestRfq(rfqs, requestId) {
  return rfqs.find(
    (rfq) => rfq.request_id === requestId && !['Rejected', 'Cancelled'].includes(rfq.status),
  );
}

function sourcingActions(rfq, quotes, records, user, onRequest = false) {
  const collectingQuotes = ['Open', 'Evaluation'].includes(rfq.status),
    canRecord = records.can_manage_sourcing && collectingQuotes,
    canRecommend = canRecord && quotes.length > 0,
    canReview = canReviewSupplierAward(rfq, records, user),
    canCancel = records.can_manage_sourcing && (collectingQuotes || rfq.status === 'Pending Award'),
    primary = onRequest ? 'btn' : 'linkbutton',
    secondary = onRequest ? 'btn secondary' : 'linkbutton',
    id = e(rfq.id);
  return {
    related: `<button class="linkbutton" data-sourcing-history="${id}">RFQ history</button>${canCancel ? `<button class="linkbutton" data-cancel-rfq="${id}">Cancel RFQ</button>` : ''}${canReview ? `<button class="linkbutton danger-link" data-review-rfq="${id}:reject">Reject award</button>` : ''}`,
    next: `${canRecord ? `<button class="${canRecommend ? secondary : primary}" data-add-quotation="${id}">Record quotation</button>` : ''}${canRecommend ? `<button class="${primary}" data-recommend-quotation="${id}">Compare & recommend</button>` : ''}${canReview ? `<button class="${primary}" data-review-rfq="${id}:approve">Approve award</button>` : ''}`,
  };
}

const byLatest = (timestamp) => (a, b) =>
  String(timestamp(b) || '').localeCompare(String(timestamp(a) || ''));

export const latestRequestUpdate = (request) =>
  request.reviewed_at || request.verified_at || request.submitted_at || request.request_date;

function orderBalance(order, receipts) {
  const accepted = receipts
    .filter((receipt) => receipt.purchase_order_id === order.id)
    .reduce((total, receipt) => total + Number(receipt.accepted_quantity || 0), 0);
  const cancelled = Number(order.cancelled_quantity || 0);
  const remaining = Math.max(0, Number((Number(order.quantity) - accepted - cancelled).toFixed(3)));
  return { accepted, cancelled, remaining };
}

export function materialRequestWorkflow(request, records) {
  const orders = (records.purchase_orders || [])
    .filter((order) => order.request_id === request.id)
    .sort(byLatest((order) => order.issued_at || order.po_date));
  const order = orders.find((row) => row.status !== 'Cancelled');
  const receipts = (records.goods_receipts || [])
    .filter((receipt) => orders.some((row) => row.id === receipt.purchase_order_id))
    .sort(byLatest((receipt) => receipt.received_at || receipt.receipt_date));
  const issues = (records.stock_issues || [])
    .filter((issue) => issue.request_id === request.id)
    .sort(byLatest((issue) => issue.created_at || issue.transaction_date));
  const bills = (records.supplier_bills || []).filter((bill) =>
    orders.some((row) => row.id === bill.purchase_order_id && row.status !== 'Cancelled'),
  );
  const rfqs = (records.rfqs || []).filter((row) => row.request_id === request.id);
  const rfq = activeRequestRfq(rfqs, request.id);
  const rejected = ['Rejected', 'Cancelled'].includes(request.status);
  const approved = request.status === 'Approved' || Boolean(order);
  const balance = order && orderBalance(order, receipts);
  const issued = issues.reduce((total, issue) => total + Number(issue.quantity || 0), 0);
  const controlled = Number(
    request.approved_quantity ?? request.verified_quantity ?? request.quantity,
  );
  const remainingIssue = Math.max(
    0,
    Number(((order ? balance.accepted : controlled) - issued).toFixed(6)),
  );
  const awaitingDelivery = order?.status === 'Issued' && balance.remaining > 0;
  const deliveryClosed = order?.status === 'Closed' && !balance.accepted;
  const activeBills = bills.filter((bill) => bill.status !== 'Voided');
  const settled =
    activeBills.length > 0 &&
    activeBills.every(
      (bill) =>
        bill.status === 'Posted' && bill.outstanding != null && Number(bill.outstanding) === 0,
    );
  const open = !rejected && (!order || awaitingDelivery);
  const amount = (quantity) => `${q(quantity)} ${request.unit || ''}`.trim();
  const sourcing = {
    Open: [
      'Record supplier quotations',
      'Procurement team',
      'Enter supplier offers before comparing them.',
    ],
    Evaluation: [
      'Compare supplier quotations',
      'Procurement team',
      'Compare the offers and recommend a supplier.',
    ],
    'Pending Award': [
      'Review supplier award',
      'Sourcing approver',
      'Review the recommended supplier.',
    ],
    Awarded: [
      'Create purchase order',
      'Purchase order issuer',
      'Create the order from the approved award.',
    ],
  }[rfq?.status];
  let step, next;
  if (rejected) {
    step = 1;
    next = ['Request closed', '', 'The request was ' + request.status.toLowerCase() + '.'];
  } else if (!approved) {
    step = 1;
    next =
      request.status === 'Head Office Review'
        ? ['Head Office approval required', 'Head Office approver', 'Review the verified quantity.']
        : [
            'Project verification required',
            'Project Manager',
            'Confirm the specification, quantity and site requirement.',
          ];
  } else if (!order) {
    step = rfq?.status === 'Awarded' ? 3 : 2;
    next = sourcing || [
      'Arrange supplier purchase',
      'Procurement team',
      'Start sourcing or create a direct purchase order.',
    ];
  } else if (awaitingDelivery) {
    step = 4;
    next = [
      'Awaiting supplier delivery',
      'Supplier / Storekeeper',
      `${amount(balance.accepted)} accepted · ${amount(balance.remaining)} still due.`,
    ];
  } else if (deliveryClosed) {
    step = 4;
    next = ['Delivery closed', '', 'No stock was accepted against the order.'];
  } else {
    step = 5;
    next = [
      balance.cancelled ? 'Delivery closed with balance cancelled' : 'Delivery completed',
      '',
      `${amount(balance.accepted)} accepted into stock. Track handovers in Stock issue and supplier invoices in Accounts.`,
    ];
  }
  const stages = [
    ['Request', 'Submitted'],
    ['Approval', approved ? 'Approved' : request.status],
    [
      'Sourcing',
      order && !rfq
        ? 'Direct order'
        : rfq?.status || (rfqs.length ? 'No active RFQ' : 'Not started'),
    ],
    ['Purchase order', order ? order.po_no : 'Not issued'],
    [
      'Delivery',
      order
        ? `${amount(balance.accepted)} accepted${awaitingDelivery ? ' · ' + amount(balance.remaining) + ' due' : ''}${balance.cancelled ? ' · ' + amount(balance.cancelled) + ' cancelled' : ''}`
        : 'Not received',
    ],
    [
      'Site issue',
      issued > 0
        ? `${amount(issued)} issued${remainingIssue ? ' · ' + amount(remainingIssue) + ' remaining' : ''}`
        : 'Tracked in Stock issue',
    ],
    ['Payment', settled ? 'Paid' : activeBills.length ? 'Invoice linked' : 'No invoice visible'],
  ];
  const updatedAt = [
    latestRequestUpdate(request),
    rfq?.reviewed_at || rfq?.recommended_at || rfq?.created_at,
    order?.issued_at || order?.po_date,
    receipts[0]?.received_at || receipts[0]?.receipt_date,
    issues[0]?.created_at || issues[0]?.transaction_date,
  ]
    .filter(Boolean)
    .sort()
    .at(-1);
  return {
    orders,
    order,
    receipts,
    issues,
    bills,
    rfq,
    rejected,
    approved,
    controlled,
    issued,
    remainingIssue,
    settled,
    balance,
    deliveryClosed,
    open,
    step,
    next,
    stages,
    updatedAt,
  };
}

export function procurementView({
  records,
  projects,
  materials,
  user,
  section = null,
  showDeliveryQueue = section === 'Goods receipts',
  showSourcingQueue = false,
}) {
  const requests = records.requests || [],
    orders = records.purchase_orders || [],
    receipts = records.goods_receipts || [],
    rfqs = records.rfqs || [],
    quotations = records.quotations || [],
    ordered = orders.reduce(
      (n, o) =>
        n + Number(o.quantity) * Number(o.unit_rate || 0) * (1 + Number(o.tax_rate || 0) / 100),
      0,
    ),
    accepted = receipts.reduce((n, r) => n + Number(r.accepted_quantity), 0);
  const requestCards = requests
    .map((request) => ({ request, workflow: materialRequestWorkflow(request, records) }))
    .sort(byLatest(({ workflow }) => workflow.updatedAt))
    .map(({ request: r, workflow }) => {
      const {
        order: linkedOrder,
        rfq: activeRfq,
        controlled,
        issued,
        balance,
        remainingIssue,
      } = workflow;
      const project = projects.find((p) => p.id === r.project_id),
        issueTarget = balance ? balance.accepted : controlled,
        progress = Math.min(100, issueTarget > 0 ? (issued / issueTarget) * 100 : 0),
        reviewAction = materialRequestReviewAction(r, records, user),
        rfqActions = activeRfq
          ? sourcingActions(
              activeRfq,
              quotations.filter((quote) => quote.rfq_id === activeRfq.id),
              records,
              user,
              true,
            )
          : null,
        primaryAction = reviewAction
          ? `<button class="btn" data-review-request="${r.id}:${reviewAction}">${reviewAction === 'verify' ? 'Verify request' : 'Review & approve'}</button>`
          : r.status === 'Approved' && records.can_manage_sourcing && !activeRfq && !linkedOrder
            ? `<button class="btn" data-create-rfq="${r.id}">Start supplier RFQ</button>`
            : r.status === 'Approved' &&
                records.can_order &&
                !linkedOrder &&
                (!activeRfq || activeRfq.status === 'Awarded')
              ? `<button class="btn" data-make-po="${r.id}">${activeRfq?.status === 'Awarded' ? 'Create PO from award' : 'Create direct PO'}</button>`
              : linkedOrder?.status === 'Issued' && records.can_receive
                ? `<button class="btn" data-receive-po="${linkedOrder.id}">Receive delivery</button>`
                : '';
      return {
        open: workflow.open,
        sourcing: workflow.open && [2, 3].includes(workflow.step),
        html: `<article class="material-request-card" data-record-id="${e(r.id)}"><header><div><button class="request-number" data-demand-detail="${e(r.id)}">${e(r.request_no)}</button><span>${d(r.request_date)} · Required by ${d(r.required_date)}</span></div>${badge(r.status)}</header>
          <div class="material-request-card-body">
            <section class="request-item"><h3>${e(r.item_description)}</h3><p>${e(r.specification)}</p><div class="request-tags"><span>${e(project?.name || 'Project')}</span><span>${e(r.priority || 'Normal')} priority</span></div></section>
            <section class="request-quantity"><small>${workflow.approved ? 'Approved quantity' : 'Requested quantity'}</small><strong>${q(controlled)} <span>${e(r.unit)}</span></strong>
              ${balance ? `<p>${q(balance.accepted)} accepted${balance.remaining && linkedOrder.status === 'Issued' ? ' · ' + q(balance.remaining) + ' due from supplier' : ''}${balance.cancelled ? ' · ' + q(balance.cancelled) + ' cancelled' : ''}</p>` : ''}
              ${issueTarget > 0 && issued > 0 ? `<div class="request-issue-progress"><span style="width:${progress}%"></span></div><p>${q(issued)} issued${remainingIssue > 0 ? ' · ' + q(remainingIssue) + ' left to issue' : ''}</p>` : ''}
            </section>
            <section class="request-owner"><small>${workflow.open ? 'Next step' : 'Outcome'}</small><strong>${e(workflow.next[0])}</strong><p>${e(workflow.next[1])}</p>${workflow.updatedAt ? `<p>Updated ${d(workflow.updatedAt)}</p>` : ''}</section>
          </div><footer><div class="request-related">${linkedOrder ? `<button class="linkbutton" data-view-po="${e(linkedOrder.id)}">View purchase order</button>` : ''}${rfqActions?.related || ''}</div><div class="request-actions"><button class="btn secondary" data-demand-detail="${e(r.id)}">Track request</button>${primaryAction}${!linkedOrder && rfqActions ? rfqActions.next : ''}</div></footer></article>`,
      };
    });
  const sourcingQueue = showSourcingQueue ? requestCards.filter((row) => row.sourcing) : [];
  const orderRows = [...orders]
    .sort(byLatest((order) => order.issued_at || order.po_date))
    .map((order) => {
      const request = requests.find((row) => row.id === order.request_id);
      const project = projects.find((row) => row.id === order.project_id);
      const { accepted: received, cancelled, remaining: pending } = orderBalance(order, receipts);
      const withUnit = (amount) => `${q(amount)}${request?.unit ? ' ' + e(request.unit) : ''}`;
      const details = records.can_view_cost
        ? purchaseOrderDetails({ order, request, project })
        : null;
      return `<tr data-record-id="${e(order.id)}" data-date-from="${e(d(order.po_date))}" data-date-to="${e(d(order.delivery_date))}">
        <td><a class="report-link register-reference" data-export-line href="#materials" data-view-po="${e(order.id)}">${e(order.po_no)}</a>
          <dl class="register-facts">
            <div><dt>PO date</dt> <dd data-export-line="PO date">${e(d(order.po_date) || '—')}</dd></div>
            <div><dt>Delivery due</dt> <dd data-export-line="Delivery due">${e(d(order.delivery_date) || '—')}</dd></div>
          </dl>
        </td>
        <td><strong class="register-primary" data-export-line>${e(order.supplier_name || '—')}</strong>
          ${request?.item_description ? `<span class="register-item" data-export-line>${e(request.item_description)}</span>` : ''}
          ${project?.name ? `<small class="register-secondary" data-export-line>${e(project.name)}</small>` : ''}
        </td>
        <td><dl class="register-facts register-quantities">
          <div><dt>Ordered</dt> <dd data-export-line="Ordered">${withUnit(order.quantity)}</dd></div>
          <div><dt>Accepted</dt> <dd data-export-line="Accepted">${withUnit(received)}</dd></div>
          <div><dt>Pending</dt> <dd data-export-line="Pending">${withUnit(pending)}</dd></div>
          ${cancelled > 0 ? `<div><dt>Cancelled</dt> <dd data-export-line="Cancelled">${withUnit(cancelled)}</dd></div>` : ''}
        </dl></td>
        ${
          details
            ? `<td><div class="register-money">
          <div><small>Unit rate</small> <span data-export-line="Unit rate">NPR ${orderMoney(details.rate)}</span></div>
          <div><small>Total incl. tax</small> <strong data-export-line="Total incl. tax">NPR ${orderMoney(details.totals[2][1])}</strong></div>
          <small data-export-line>Tax ${q(order.tax_rate ?? 0, 3)}%</small>
        </div></td>`
            : ''
        }
        <td>${badge(order.status)}</td>
        <td><div class="register-actions">
          <button type="button" class="btn secondary" data-view-po="${e(order.id)}">View PO</button>
          ${details ? `<a class="linkbutton" href="/api/procurement/purchase-orders/${e(order.id)}/document?format=pdf">Download PDF</a>` : ''}
          ${order.status === 'Issued' && records.can_receive ? `<button type="button" class="btn" data-receive-po="${e(order.id)}">Receive goods</button>` : ''}
        </div></td>
      </tr>`;
    });
  const receiptRows = [...receipts]
    .sort(byLatest((receipt) => receipt.received_at || receipt.receipt_date))
    .map((receipt) => {
      const order = orders.find((row) => row.id === receipt.purchase_order_id);
      const request = requests.find((row) => row.id === order?.request_id);
      const material = materials.find((row) => row.id === receipt.material_id);
      const unit = material?.unit || request?.unit;
      const withUnit = (amount) => `${q(amount)}${unit ? ' ' + e(unit) : ''}`;
      const balance =
        receipt.remaining_action === 'Cancel'
          ? 'Balance cancelled'
          : receipt.remaining_action === 'Complete'
            ? 'Delivery complete'
            : 'Balance pending';
      return `<tr data-record-id="${e(receipt.id)}" data-date-from="${e(d(receipt.receipt_date))}" data-date-to="${e(d(receipt.expected_delivery_date))}">
        <td><strong class="register-primary register-reference" data-export-line>${e(receipt.grn_no)}</strong>
          <dl class="register-facts">
            <div><dt>Received</dt> <dd data-export-line="Received">${e(d(receipt.receipt_date) || '—')}</dd></div>
            <div><dt>Challan</dt> <dd data-export-line="Challan">${e(receipt.challan_no || '—')}</dd></div>
          </dl>
        </td>
        <td><strong class="register-primary" data-export-line>${e(material?.name || request?.item_description || '—')}</strong>
          ${order?.supplier_name ? `<span class="register-item" data-export-line>${e(order.supplier_name)}</span>` : ''}
          ${order ? `<a class="linkbutton register-order-link" data-export-line href="#materials" data-view-po="${e(order.id)}">${e(order.po_no)}</a>` : ''}
        </td>
        <td><dl class="register-facts register-quantities">
          <div><dt>Delivered</dt> <dd data-export-line="Delivered">${withUnit(receipt.received_quantity)}</dd></div>
          <div><dt>Accepted</dt> <dd data-export-line="Accepted">${withUnit(receipt.accepted_quantity)}</dd></div>
          <div><dt>Rejected</dt> <dd data-export-line="Rejected">${withUnit(receipt.rejected_quantity)}</dd></div>
        </dl></td>
        <td><dl class="register-facts register-location">
          <div><dt>Store / yard</dt> <dd data-export-line="Store / yard">${e(receipt.store_location || '—')}</dd></div>
          <div><dt>Received by</dt> <dd data-export-line="Received by">${e(receipt.received_by_name || '—')}</dd></div>
        </dl></td>
        <td><strong class="register-primary" data-export-line>${balance}</strong>
          ${Number(receipt.cancelled_quantity) > 0 ? `<small class="register-secondary" data-export-line>${withUnit(receipt.cancelled_quantity)} cancelled</small>` : ''}
          ${receipt.expected_delivery_date ? `<small class="register-secondary" data-export-line>Expected ${e(d(receipt.expected_delivery_date))}</small>` : ''}
          ${
            receipt.inspection_note || receipt.remaining_note
              ? `<details class="register-notes">
            <summary>View notes</summary>
            ${receipt.inspection_note ? `<div><strong>Inspection</strong> <p data-export-line="Inspection">${e(receipt.inspection_note)}</p></div>` : ''}
            ${receipt.remaining_note ? `<div><strong>Delivery balance</strong> <p data-export-line="Delivery balance">${e(receipt.remaining_note)}</p></div>` : ''}
          </details>`
              : ''
          }
        </td>
      </tr>`;
    });
  const sourcingCards = rfqs
    .map((rfq) => {
      const request = requests.find((row) => row.id === rfq.request_id),
        quotes = quotations.filter((quote) => quote.rfq_id === rfq.id),
        recommended = quotes.find((quote) => quote.id === rfq.recommended_quotation_id),
        actions = sourcingActions(rfq, quotes, records, user);
      return `<article class="sourcing-card"><div><strong>${e(rfq.rfq_no)} · ${e(request?.item_description)}</strong><small>${e(projects.find((project) => project.id === rfq.project_id)?.name)} · Due ${d(rfq.quotation_due_date)}</small></div>${badge(rfq.status)}<p>${quotes.length} quotation(s) · minimum ${e(rfq.minimum_quotes)}${recommended ? ` · recommended ${e(recommended.supplier_name)} at ${cash(recommended.total_amount)}` : ''}</p>${rfq.recommended_by_name ? `<p><strong>Recommended by:</strong> ${e(rfq.recommended_by_name)}</p>` : ''}${rfq.recommendation_note ? `<p><strong>Recommendation / exception reason:</strong> ${e(rfq.recommendation_note)}</p>` : ''}${rfq.terms ? `<p><strong>RFQ terms:</strong> ${e(rfq.terms)}</p>` : ''}${rfq.review_note ? `<p><strong>Review:</strong> ${e(rfq.review_note)} · ${e(rfq.reviewed_by_name)}</p>` : ''}<div class="ipc-actions">${actions.related}${actions.next}</div><div class="sourcing-quotes">${quotes.map((quote) => `<span class="${quote.technically_compliant ? '' : 'quote-noncompliant'}">${e(quote.supplier_name)} · ${cash(quote.total_amount)} · ${q(quote.quantity)} ${e(request?.unit)} at ${cash(quote.unit_rate)} · tax ${e(quote.tax_rate)}% · ${e(quote.delivery_days)} days · ${quote.technically_compliant ? 'Compliant' : 'Non-compliant'}${quote.commercial_note ? ` · ${e(quote.commercial_note)}` : ''}</span>`).join('')}</div></article>`;
    })
    .join('');
  return `${section ? '' : `<div class="page-heading"><div><h1>Procurement & receiving</h1><p class="sub">Control requests, sourcing, purchase orders, inspection and direct posting into site stock.</p></div><div class="actions">${records.can_request ? '<button class="btn" id="new-request">+ Material request</button>' : ''}</div></div><div class="procurement-stats"><article><span>Awaiting review</span><b>${requests.filter((r) => ['Pending Verification', 'Head Office Review'].includes(r.status)).length}</b><small>Project or Head Office action</small></article><article><span>Open purchase orders</span><b>${orders.filter((o) => o.status === 'Issued').length}</b><small>Awaiting delivery</small></article><article><span>Accepted receipts</span><b>${receipts.length}</b><small>Goods receipt entries</small></article>${records.can_view_cost ? `<article><span>Ordered value</span><b>${cash(ordered)}</b><small>Including entered tax</small></article>` : ''}</div>`}${section === 'Material requests' && records.can_request ? '<div class="material-panel-action"><button class="btn" id="new-request">+ Material request</button></div>' : ''}${!section && (records.can_manage_sourcing || records.can_approve_sourcing || rfqs.length) ? `<section class="card procurement-card"><div class="card-head"><div><h2>Supplier sourcing & quotation comparison</h2><p>RFQs, technical compliance and supplier award approvals</p></div></div><div class="sourcing-grid">${sourcingCards || '<p class="empty">Start an RFQ from an approved material request.</p>'}</div></section>` : ''}${
    showDeliveryQueue
      ? `<section class="card material-deliveries"><h2>Deliveries to verify</h2>${
          orders
            .filter((o) => o.status === 'Issued')
            .sort(byLatest((o) => o.issued_at || o.po_date))
            .map(
              (o) =>
                `<div class="delivery-queue-row"><div><strong>${e(o.po_no)}</strong><span>${e(o.supplier_name)} · ${q(orderBalance(o, receipts).remaining)} due</span></div>${records.can_receive ? `<button type="button" class="btn secondary" data-receive-po="${e(o.id)}">Receive & verify</button>` : ''}</div>`,
            )
            .join('') || '<p>No open deliveries.</p>'
        }</section>`
      : ''
  }${showSourcingQueue ? `<section class="card procurement-card"><div class="card-head"><h2>Approved requests to source or order</h2></div><div class="material-request-list">${sourcingQueue.map((row) => row.html).join('') || '<p class="empty">No approved requests are waiting for sourcing or an order.</p>'}</div></section>` : ''}${[
    [
      'Material requests',
      ['Request / dates', 'Item / project', 'Quantity', 'Status', 'Action'],
      requestCards,
      'No procurement requests yet.',
    ],
    [
      'Purchase orders',
      [
        'Purchase order',
        'Supplier & item',
        'Quantities',
        ...(records.can_view_cost ? ['Amounts'] : []),
        'Status',
        'Actions',
      ],
      orderRows,
      'No purchase orders issued.',
    ],
    [
      'Goods receipts',
      [
        'Goods receipt',
        'Material & supplier',
        'Quantities',
        'Store & receiver',
        'Decision at receipt',
      ],
      receiptRows,
      'No goods received yet.',
    ],
  ]
    .filter(([title]) => !section || title === section)
    .map(([title, heads, rows, empty]) =>
      title === 'Material requests'
        ? `<section class="card procurement-card material-request-register"><div class="card-head"><div><h2>${title}</h2></div></div><div class="material-request-list"><h3>In progress</h3>${
            rows
              .filter((row) => row.open)
              .map((row) => row.html)
              .join('') ||
            `<p class="empty">${rows.length ? 'No requests in progress.' : empty}</p>`
          }</div>${
            rows.some((row) => !row.open)
              ? `<details class="material-request-history"><summary>Closed requests · ${rows.filter((row) => !row.open).length}</summary><div class="material-request-list">${rows
                  .filter((row) => !row.open)
                  .map((row) => row.html)
                  .join('')}</div></details>`
              : ''
          }</section>`
        : `<section class="card procurement-card procurement-register"><div class="card-head"><div><h2>${title}</h2></div></div><div class="table-wrap"><table aria-label="${title}" data-export-layout="register" class="procurement-register-table ${title === 'Purchase orders' ? 'po-register-table' : 'grn-register-table'}"><thead><tr>${heads.map((h) => `<th scope="col">${h}</th>`).join('')}</tr></thead><tbody>${rows.join('') || `<tr><td class="empty" colspan="${heads.length}">${empty}</td></tr>`}</tbody></table></div></section>`,
    )
    .join('')}`;
}
export function sourcingHistoryView(rfq, events) {
  const history = events
    .filter((event) => event.rfq_id === rfq.id)
    .slice()
    .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
  const entries = history
    .map((event) => {
      const snapshot = event.snapshot || {};
      const date = new Date(event.created_at);
      const at = Number.isFinite(date.getTime())
        ? new Intl.DateTimeFormat('en-GB', {
            timeZone: 'Asia/Kathmandu',
            dateStyle: 'medium',
            timeStyle: 'short',
          }).format(date)
        : 'Time unavailable';
      const note =
        event.action === 'Supplier award recommended'
          ? snapshot.recommendation_note
          : snapshot.review_note;
      const quote = snapshot.quotation;
      return `<li><strong>${e(event.action)}</strong><p>${e(event.actor_name)} · ${e(at)} (Nepal)</p><p>Status: ${e(snapshot.status)}</p>${quote ? `<p>${e(quote.supplier_name)} · ${e(quote.quotation_reference)} · ${cash(quote.total_amount)}</p><p>${q(quote.quantity)} at ${cash(quote.unit_rate)} · tax ${e(quote.tax_rate)}% · ${quote.technically_compliant ? 'Compliant' : 'Non-compliant'}</p>` : ''}${note ? `<p class="report-notes">${e(note)}</p>` : ''}</li>`;
    })
    .join('');
  return `<div class="sourcing-history"><div class="modal-header"><h2>${e(rfq.rfq_no)} · Sourcing history</h2><button type="button" data-close aria-label="Close">×</button></div><div class="detail-body"><ol>${entries || '<li>No recorded events.</li>'}</ol></div></div>`;
}

export function bindProcurement({
  records,
  projects,
  materials,
  user,
  branding,
  can,
  api,
  modal,
  close,
  refresh,
  toast,
}) {
  const suppliers = records.suppliers || [];
  const savedSupplier = () =>
    partyPicker({
      name: 'saved_supplier_id',
      label: 'Saved supplier',
      parties: suppliers,
      placeholder: 'Enter supplier manually',
      required: false,
      canAdd: can?.('view:commerce') && can('manage:parties'),
      addType: 'Supplier',
      wide: true,
    });
  const bindSupplier = (form, defaults) => {
    bindPartyPickers(form, {
      api,
      parties: suppliers,
      defaults: () => ({
        name: form.elements.supplier_name.value || defaults?.name,
        pan: form.elements.supplier_pan.value || defaults?.pan,
      }),
    });
    form.elements.saved_supplier_id.addEventListener('change', () => {
      const supplier = suppliers.find((row) => row.id === form.elements.saved_supplier_id.value);
      form.elements.supplier_name.value = supplier?.name || '';
      form.elements.supplier_pan.value = supplier?.pan || '';
      form.elements.supplier_name.readOnly = Boolean(supplier);
      form.elements.supplier_pan.readOnly = Boolean(supplier);
    });
  };
  const open = (
    title,
    body,
    path,
    message,
    method = 'POST',
    { submitLabel = 'Save', afterSave } = {},
  ) => {
    modal(
      `<form id="procurement-form"><div class="modal-header"><h2>${title}</h2><button type="button" data-close>×</button></div><div class="form-grid">${body}</div><p class="form-error"></p><div class="modal-footer"><button type="button" class="btn secondary" data-close>Cancel</button><button class="btn">${submitLabel}</button></div></form>`,
    );
    document.querySelector('#procurement-form').onsubmit = async (ev) => {
      ev.preventDefault();
      ev.submitter.disabled = true;
      try {
        const saved = await api(path, method, Object.fromEntries(new FormData(ev.target)));
        close();
        await refresh();
        toast(
          message +
            (path === 'procurement/requests' && saved.request_no ? ' · ' + saved.request_no : ''),
        );
        if (path === 'procurement/purchase-orders' && saved.id)
          document.querySelector('[data-view-po="' + saved.id + '"]')?.click();
        afterSave?.(saved);
      } catch (err) {
        ev.target.querySelector('.form-error').textContent = err.message;
        ev.submitter.disabled = false;
      }
    };
  };
  document.querySelectorAll('[data-view-po]').forEach(
    (button) =>
      (button.onclick = (event) => {
        event.preventDefault();
        const o = records.purchase_orders.find((order) => order.id === button.dataset.viewPo);
        if (!o) return;
        const details = purchaseOrderDetails({
          order: o,
          request: records.requests.find((request) => request.id === o.request_id),
          project: projects.find((project) => project.id === o.project_id),
          branding,
        });
        const path = 'procurement/purchase-orders/' + o.id + '/document';
        modal(
          `<div class="modal-header"><h2>Purchase order · ${e(o.po_no)}</h2><button type="button" data-close aria-label="Close purchase order">×</button></div>
          <div class="detail-body">${purchaseOrderSheet(details, records.can_view_cost)}</div>
          <div class="modal-footer">
            ${records.can_view_cost ? `<a class="btn" href="/api/${path}?format=pdf">Download PDF</a><a class="btn secondary" href="/api/${path}?format=xlsx">Download Excel</a><a class="btn secondary" target="_blank" rel="noopener" href="/api/${path}?format=pdf&preview=1">View / print PDF</a>` : ''}
            ${records.can_view_cost && records.can_order ? '<button type="button" class="btn secondary" id="po-email-document">Email PDF</button>' : ''}
            ${o.status === 'Issued' && records.can_receive ? '<button type="button" class="btn secondary" id="po-next-receive">Receive & verify delivery</button>' : ''}
            <button type="button" class="btn secondary" data-close>Close</button>
          </div>`,
        );
        document.querySelector('.modal')?.classList.add('purchase-order-modal');
        document.querySelector('#po-email-document')?.addEventListener('click', () => {
          const subject = 'Purchase order ' + o.po_no;
          const message =
            'Hello,\n\nPlease find attached purchase order ' +
            o.po_no +
            '.\n\nThank you,\n' +
            (branding?.company_name || 'Purchasing team');
          modal(`<form id="po-email-form">
            <div class="modal-header"><div><h2>Email purchase order</h2><p>${e(subject)}</p></div><button type="button" data-close aria-label="Close">×</button></div>
            <div class="form-grid">
              <label class="field wide">Recipient email<input name="to" type="email" required maxlength="254" autocomplete="email"></label>
              <label class="field wide">Message<textarea name="message" rows="7" maxlength="4000" required>${e(message)}</textarea></label>
              <p class="accounts-note wide">The company mailer attaches the PDF. To use your own email app, download the PDF and attach it to your draft.</p>
              <p class="form-error wide" data-po-email-error role="alert"></p>
              <p class="accounts-note wide" data-po-email-status role="status"></p>
            </div>
            <div class="modal-footer">
              <button type="button" class="btn secondary" data-po-email-back>Back to PO</button>
              <a class="btn secondary" href="/api/${path}?format=pdf">Download PDF</a>
              <a class="btn secondary" data-po-email-draft href="mailto:">Open email draft</a>
              <button type="submit" class="btn" disabled>Send email</button>
            </div></form>`);
          const form = document.querySelector('#po-email-form');
          const status = form.querySelector('[data-po-email-status]');
          const error = form.querySelector('[data-po-email-error]');
          const draft = form.querySelector('[data-po-email-draft]');
          const back = form.querySelector('[data-po-email-back]');
          const send = form.querySelector('button[type="submit"]');
          back.onclick = () => button.click();
          const updateDraft = () => {
            const recipient = form.elements.to.validity.valid ? form.elements.to.value : '';
            draft.href =
              'mailto:' +
              encodeURIComponent(recipient).replace(/%40/g, '@') +
              '?subject=' +
              encodeURIComponent(subject) +
              '&body=' +
              encodeURIComponent(form.elements.message.value);
          };
          form.addEventListener('input', updateDraft);
          updateDraft();
          api(path + '?email=1')
            .then(({ mode }) => {
              if (!form.isConnected) return;
              if (mode === 'disabled') {
                status.textContent =
                  'Company email is disabled. You can use the email draft and attach the downloaded PDF.';
                return;
              }
              if (mode === 'preview') {
                send.textContent = 'Save email preview';
                status.textContent =
                  'Company email is in preview mode. Use the email draft to send from your own account.';
              }
              send.disabled = false;
            })
            .catch((err) => {
              if (form.isConnected) error.textContent = err.message;
            });
          form.onsubmit = async (event) => {
            event.preventDefault();
            if (send.disabled) return;
            send.disabled = back.disabled = true;
            error.textContent = '';
            status.textContent = 'Preparing purchase order email…';
            try {
              const result = await api(path, 'POST', Object.fromEntries(new FormData(form)));
              status.textContent = result.message;
              send.textContent = result.preview ? 'Saved to preview' : 'Email sent';
            } catch (err) {
              status.textContent = '';
              error.textContent = err.message;
              send.disabled = false;
            } finally {
              back.disabled = false;
            }
          };
        });
        document
          .querySelector('#po-next-receive')
          ?.addEventListener('click', () =>
            document.querySelector('[data-receive-po="' + o.id + '"]')?.click(),
          );
      }),
  );
  const storeRequests = records.store_requests || [],
    storeIssues = records.store_issues || [];
  document.querySelector('#new-store-request')?.addEventListener('click', () => {
    const options = materials
      .map(
        (m) =>
          `<option value="${e(m.id)}">${e(m.name)} · ${e(projects.find((p) => p.id === m.project_id)?.name)} · ${e(m.store_location || 'Store')} · ${q(m.stock)} ${e(m.unit)}</option>`,
      )
      .join('');
    open(
      'Request stock for site work',
      `<label class="field wide">Store stock item<select name="material_id" required><option value="">Select available stock item / store</option>${options}</select></label><label class="field wide">Work stage<select name="milestone_id" required disabled></select></label><label class="field">Request date<input name="request_date" type="date" value="${new Date().toISOString().slice(0, 10)}" required></label><label class="field">Required date<input name="required_date" type="date" value="${new Date().toISOString().slice(0, 10)}" required></label><label class="field">Quantity needed<input name="quantity" type="number" min="0.000001" step="0.000001" required></label><label class="field">Receiving team / responsible person<input name="recipient" maxlength="200" required></label><label class="field wide">Site activity / work location<textarea name="purpose" maxlength="1000" required></textarea></label><p class="accounts-note wide">The request number is automatic. No stock is deducted until the storekeeper issues material. If stock is unavailable, arrange a purchase or transfer first.</p>`,
      'procurement/store-requests',
      'Stock request sent to storekeeper',
    );
    const { material_id: item, milestone_id: stage } =
      document.querySelector('#procurement-form').elements;
    const updateStages = () => {
      const projectId = materials.find((material) => material.id === item.value)?.project_id;
      const { stages, preferred } = workStageOptions(
        (records.store_stages || []).filter((row) => row.project_id === projectId),
        kathmanduToday(),
      );
      const previous = stage.value;
      stage.disabled = !projectId;
      stage.innerHTML = !projectId
        ? '<option value="">Select a stock item first</option>'
        : `${stages.length ? '<option value="">Select a work stage</option>' : ''}
          ${stages.map((row) => `<option value="${e(row.id)}">${e(row.title)}${preferred.includes(row) ? ' · Running' : ''} · ${d(row.start_date)} → ${d(row.end_date)}</option>`).join('')}
          <option value="general">General site work</option>`;
      if (stages.some((row) => row.id === previous)) stage.value = previous;
      else if (preferred.length === 1) stage.value = preferred[0].id;
    };
    if (materials.length === 1) item.value = materials[0].id;
    item.onchange = updateStages;
    updateStages();
  });
  document.querySelectorAll('[data-store-issue]').forEach(
    (button) =>
      (button.onclick = () => {
        const r = storeRequests.find((r) => r.id === button.dataset.storeIssue),
          m = materials.find((m) => m.id === r.material_id),
          issued = storeIssues
            .filter((t) => t.store_request_id === r.id)
            .reduce((n, t) => n + Number(t.quantity), 0),
          balance = Math.max(0, Number(r.quantity) - issued);
        open(
          'Storekeeper · issue material',
          `<input type="hidden" name="action" value="issue"><div class="summary-note wide"><strong>${e(r.request_no)} · ${e(m?.name)}</strong><br>Requested by ${e(r.requested_by_name)} · ${e(r.purpose)}<br>Work stage: ${e(r.stage_title || 'No stage recorded')}<br>Receiving team: ${e(r.recipient)}<br>Store: ${e(m?.store_location)} · Available ${q(m?.stock)} ${e(m?.unit)}<br>Request balance: ${q(balance)} ${e(m?.unit)}</div><label class="field">Quantity handed over<input name="quantity" type="number" min="0.000001" step="0.000001" max="${Math.min(balance, Number(m?.stock || 0))}" required></label><label class="field">Issue date<input name="transaction_date" type="date" value="${new Date().toISOString().slice(0, 10)}" required></label><label class="field">Issue slip<input name="reference" value="ISS-${Date.now().toString(36).toUpperCase()}" maxlength="100" required></label><label class="field wide">Handover remarks<textarea name="note" maxlength="1000"></textarea></label><p class="accounts-note wide">This deducts store stock once and opens custody with the receiving team. Record actual consumption, waste or physical returns under Issues & site use.</p>`,
          'procurement/store-requests/' + r.id,
          'Material handed over and stock updated',
          'PATCH',
        );
      }),
  );
  document.querySelectorAll('[data-store-close]').forEach(
    (button) =>
      (button.onclick = () => {
        const [id, action] = button.dataset.storeClose.split(':');
        open(
          action === 'cancel'
            ? 'Cancel unissued request balance'
            : 'Decline / close unissued balance',
          '<input type="hidden" name="action" value="' +
            action +
            '"><label class="field wide">Reason<textarea name="note" maxlength="1000" required></textarea></label><p class="accounts-note wide">Existing issues remain in history. Previously issued stock is not returned or changed.</p>',
          'procurement/store-requests/' + id,
          'Stock request balance closed',
          'PATCH',
        );
      }),
  );
  document.querySelectorAll('[data-store-history]').forEach(
    (button) =>
      (button.onclick = () => {
        const r = storeRequests.find((r) => r.id === button.dataset.storeHistory),
          m = materials.find((m) => m.id === r.material_id);
        modal(
          `<div class="modal-header"><div><h2>${e(r.request_no)} · Handover history</h2><p>${e(m?.name)} · ${e(m?.store_location)}</p></div><button type="button" data-close>×</button></div><div class="detail-body" style="display:block;overflow:auto;padding:20px"><p>Requested by <strong>${e(r.requested_by_name)}</strong> · ${d(r.request_date)}<br>Work stage: ${e(r.stage_title || 'No stage recorded')}<br>Work: ${e(r.purpose)}<br>Receiving team: ${e(r.recipient)}<br>Status: ${e(r.status)}</p>${
            storeIssues
              .filter((t) => t.store_request_id === r.id)
              .map(
                (t) =>
                  `<section class="summary-note"><strong>${e(t.reference)} · ${q(t.quantity)} ${e(m?.unit)}</strong><br>Issued by ${e(t.created_by_name)} · ${d(t.transaction_date)}<br>Received by ${e(t.party)}<br>${e(t.remarks)}</section>`,
              )
              .join('') || '<p>No material handed over yet.</p>'
          }<p>${e(r.decision_note)}${r.decided_by_name ? ' · Recorded by ' + e(r.decided_by_name) : ''}</p></div>`,
        );
      }),
  );
  const projectOptions = projects
      .map((p) => `<option value="${p.id}">${e(p.name)}</option>`)
      .join(''),
    today = new Date().toISOString().slice(0, 10);
  document.querySelector('#new-request')?.addEventListener('click', () => {
    const itemFields = (index) =>
      `<fieldset class="material-request-line" data-request-line><legend><span>Item <b data-line-number>${index}</b></span><button type="button" class="linkbutton danger-link" data-remove-request-line aria-label="Remove item ${index}">Remove</button></legend><div class="material-request-fields"><label class="field material-description">Material / service description<input name="item_description" required maxlength="300" autocomplete="off" placeholder="e.g. OPC cement 53 grade"></label><label class="field material-specification">Specification <small>Brand, grade, size or other requirement</small><input name="specification" maxlength="500" autocomplete="off"></label><label class="field">Quantity<input name="quantity" inputmode="decimal" type="number" min="0.001" step="0.001" required placeholder="0"></label><label class="field">Unit<input name="unit" required maxlength="30" autocomplete="off" placeholder="bags, kg, m³"></label><label class="field">Priority<select name="priority"><option>Normal</option><option>Urgent</option><option>Work stopped</option></select></label><label class="field">Work / task reference<input name="work_reference" maxlength="300" autocomplete="off" placeholder="e.g. Basement slab"></label><label class="field material-purpose">Purpose / exact location <small>Optional; common purpose is used when blank.</small><textarea name="line_purpose" rows="2" maxlength="1000"></textarea></label></div></fieldset>`;
    modal(
      `<form id="multi-material-request-form" class="material-request-editor"><div class="modal-header"><div><h2>New material request</h2><p>Request several items together. Each item remains separately traceable.</p></div><button type="button" data-close aria-label="Close material request">×</button></div><div class="material-request-body"><section class="material-request-section"><h3>Request details</h3><div class="material-request-header-fields"><label class="field material-project">Project<select name="project_id" required><option value="">Select project</option>${projectOptions}</select></label><label class="field">Request date<input name="request_date" type="date" value="${today}" required></label><label class="field">Required by<input name="required_date" type="date" value="${today}" required></label><label class="field material-common-purpose">Common purpose / work location<textarea name="purpose" rows="2" maxlength="1000" placeholder="Used for any item without its own purpose"></textarea></label></div></section><section class="material-request-section material-items-section"><div class="material-items-heading"><div><h3>Requested items</h3><p>Add quantity and specification for each material or service.</p></div><span class="material-item-count" aria-live="polite"><b data-item-count>1</b> item</span></div><div id="material-request-lines">${itemFields(1)}</div><button type="button" class="btn secondary add-material-item" id="add-material-request-line">+ Add another item</button></section></div><p class="form-error" role="alert"></p><div class="modal-footer"><button type="button" class="btn secondary" data-close>Cancel</button><button class="btn">Submit request</button></div></form>`,
    );
    const form = document.querySelector('#multi-material-request-form'),
      host = form.querySelector('#material-request-lines');
    const renumber = () => {
      const lines = [...host.querySelectorAll('[data-request-line]')];
      lines.forEach((line, index) => {
        line.querySelector('[data-line-number]').textContent = index + 1;
        const remove = line.querySelector('[data-remove-request-line]');
        remove.hidden = lines.length === 1;
        remove.setAttribute('aria-label', `Remove item ${index + 1}`);
      });
      const count = form.querySelector('[data-item-count]');
      count.textContent = lines.length;
      count.parentElement.lastChild.textContent = lines.length === 1 ? ' item' : ' items';
    };
    const bindRemove = () => {
      host.querySelectorAll('[data-remove-request-line]').forEach(
        (button) =>
          (button.onclick = () => {
            button.closest('[data-request-line]').remove();
            renumber();
          }),
      );
      renumber();
    };
    form.querySelector('#add-material-request-line').onclick = () => {
      host.insertAdjacentHTML(
        'beforeend',
        itemFields(host.querySelectorAll('[data-request-line]').length + 1),
      );
      bindRemove();
      const added = host.querySelector('[data-request-line]:last-child');
      added?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      added?.querySelector('input')?.focus({ preventScroll: true });
    };
    bindRemove();
    form.onsubmit = async (event) => {
      event.preventDefault();
      const submit = event.submitter,
        common = new FormData(form),
        items = [...host.querySelectorAll('[data-request-line]')].map((line) => {
          const fields = line.querySelectorAll('input,select,textarea'),
            values = Object.fromEntries([...fields].map((field) => [field.name, field.value]));
          return {
            item_description: values.item_description,
            specification: values.specification,
            quantity: values.quantity,
            unit: values.unit,
            priority: values.priority,
            work_reference: values.work_reference,
            purpose: values.line_purpose,
          };
        });
      submit.disabled = true;
      try {
        const saved = await api('procurement/requests', 'POST', {
          project_id: common.get('project_id'),
          request_date: common.get('request_date'),
          required_date: common.get('required_date'),
          purpose: common.get('purpose'),
          items,
        });
        close();
        await refresh();
        toast(
          saved.requests
            ? `${saved.requests.length} material items submitted under ${saved.batch_no}`
            : 'Material request submitted',
        );
      } catch (error) {
        form.querySelector('.form-error').textContent = error.message;
        submit.disabled = false;
      }
    };
  });
  document.querySelectorAll('[data-review-request]').forEach(
    (b) =>
      (b.onclick = () => {
        const [id, action] = b.dataset.reviewRequest.split(':'),
          r = records.requests.find((x) => x.id === id),
          baseQuantity = action === 'verify' ? r.quantity : r.verified_quantity;
        open(
          action === 'verify' ? 'Project Manager verification' : 'Head Office approval',
          `<div class="summary-note wide"><b>${e(r.request_no)} · ${e(r.item_description)}</b><br>Requested ${q(r.quantity)} ${e(r.unit)}${r.verified_quantity ? ` · Verified ${q(r.verified_quantity)} ${e(r.unit)}` : ''}<br>Required ${d(r.required_date)} · ${e(r.purpose)}<br>Requested by ${e(r.submitted_by_name)}</div><label class="field">Decision<select name="action"><option value="${e(action)}">${action === 'verify' ? 'Verify and forward' : 'Approve for PO'}</option><option value="reject">Reject</option></select></label><label class="field">${action === 'verify' ? 'Verified' : 'Final approved'} quantity<input name="quantity" type="number" min="0.001" step="0.001" value="${e(baseQuantity)}" required></label><label class="field wide">Review note / rejection reason<textarea name="note" maxlength="1000" rows="3"></textarea><small>A reason is required when changing quantity or rejecting.</small></label>`,
          'procurement/requests/' + id,
          'Material request reviewed',
          'PATCH',
        );
      }),
  );
  document.querySelectorAll('[data-issue-demand]').forEach(
    (b) =>
      (b.onclick = () => {
        const r = records.requests.find((x) => x.id === b.dataset.issueDemand),
          issued = (records.stock_issues || [])
            .filter((t) => t.request_id === r.id)
            .reduce((n, t) => n + Number(t.quantity), 0),
          available = materials.filter(
            (m) =>
              m.project_id === r.project_id &&
              String(m.unit).toLowerCase() === String(r.unit).toLowerCase(),
          );
        open(
          'Issue material to site work',
          `<input name="request_id" type="hidden" value="${r.id}"><div class="summary-note wide">${e(r.request_no)} · ${e(r.item_description)}<br>Approved balance: ${q(Number(r.quantity) - issued)} ${e(r.unit)}<br>Work: ${e(r.work_reference || r.purpose)}</div><label class="field">Stock item<select name="material_id" required><option value="">Select matching stock</option>${available.map((m) => `<option value="${m.id}">${e(m.name)} · Available ${q(m.stock)} ${e(m.unit)}</option>`).join('')}</select></label><label class="field">Quantity to issue<input name="quantity" type="number" min="0.001" step="0.001" max="${Number(r.quantity) - issued}" required></label><label class="field">Issue date<input name="transaction_date" type="date" value="${today}" required></label><label class="field">Issue slip number<input name="reference" required maxlength="100"></label><label class="field wide">Received by / work team<input name="recipient" required maxlength="200"></label>`,
          'procurement/stock-issues',
          'Material issued and site stock updated',
        );
      }),
  );
  document.querySelectorAll('[data-demand-detail]').forEach(
    (b) =>
      (b.onclick = () => {
        const r = records.requests.find((x) => x.id === b.dataset.demandDetail),
          workflow = materialRequestWorkflow(r, records),
          { orders, receipts, issues, bills, approved, rejected, stages, step } = workflow,
          [label, owner, note] = workflow.next;
        modal(
          `<div class="modal-header tracking-header"><div><span class="tracking-eyebrow">Material request tracking</span><h2>${e(r.request_no)}</h2><p>${e(r.item_description)} · ${e(projects.find((p) => p.id === r.project_id)?.name)}</p></div><button data-close aria-label="Close tracking">×</button></div><div class="detail-body material-tracking"><section class="tracking-current ${workflow.open ? 'is-pending' : rejected ? 'is-rejected' : 'is-closed'}"><div><small>${workflow.open ? 'Current stage' : 'Outcome'}</small><h3>${e(label)}</h3><p>${e(note)}</p></div>${owner ? `<div><small>Action owner</small><strong>${e(owner)}</strong></div>` : ''}</section><ol class="tracking-steps">${stages
            .map(([title, detail], index) => {
              const state =
                index === 5 && workflow.issued > 0
                  ? workflow.remainingIssue > 0
                    ? 'pending'
                    : 'complete'
                  : index === 6 && workflow.settled
                    ? 'complete'
                    : index < step
                      ? 'complete'
                      : index === step && workflow.open
                        ? 'current'
                        : index === step && (rejected || workflow.deliveryClosed)
                          ? 'rejected'
                          : 'upcoming';
              const status = {
                complete: 'Completed',
                current: 'Pending',
                pending: 'Pending',
                rejected: 'Closed',
                upcoming:
                  rejected || workflow.deliveryClosed
                    ? 'Not applicable'
                    : !workflow.open
                      ? 'Separate register'
                      : 'Upcoming',
              }[state];
              return `<li class="is-${state}"${state === 'current' ? ' aria-current="step"' : ''}><span class="tracking-step-marker" aria-hidden="true">${state === 'complete' ? '✓' : index + 1}</span><div><strong>${e(title)}</strong><span class="tracking-step-state">${status}</span><small>${e(detail)}</small></div></li>`;
            })
            .join(
              '',
            )}</ol><section class="tracking-request-summary"><div><small>Quantity</small><strong>${q(r.quantity)} ${e(r.unit)}</strong></div><div><small>Priority</small><strong>${e(r.priority || 'Normal')}</strong></div><div><small>Required by</small><strong>${d(r.required_date)}</strong></div><div><small>Submitted by</small><strong>${e(r.submitted_by_name)}</strong></div></section><div class="tracking-detail-grid"><section><h3>Request details</h3><p><strong>${e(r.specification || 'No specification entered')}</strong></p><p>${e(r.purpose || 'No purpose entered')}</p><small>Work reference: ${e(r.work_reference || 'Not entered')}</small></section><section><h3>Approval record</h3><p>${badge(r.status)} ${r.reviewed_by_name ? `Reviewed by ${e(r.reviewed_by_name)}` : !approved && !rejected ? `Awaiting ${e(owner)}` : ''}</p>${r.review_note ? `<p>${e(r.review_note)}</p>` : ''}</section><section><h3>Purchase orders</h3>${orders.map((o) => `<p><strong>${e(o.po_no)} · ${e(o.supplier_name)}</strong><br>${q(o.quantity)} ${e(r.unit)} · ${e(o.status)}</p>`).join('') || '<p class="tracking-empty">No purchase order created yet.</p>'}</section><section><h3>Goods received</h3>${receipts.map((g) => `<p><strong>${e(g.grn_no)} · ${d(g.receipt_date)}</strong><br>${q(g.accepted_quantity)} accepted · ${q(g.rejected_quantity)} rejected · ${e(g.received_by_name)}</p>`).join('') || '<p class="tracking-empty">No delivery received yet.</p>'}</section><section><h3>Stock issued to work</h3>${issues.map((t) => `<p><strong>${d(t.transaction_date)} · ${e(t.reference)}</strong><br>${q(t.quantity)} ${e(r.unit)} · Received by ${e(t.party)}</p>`).join('') || '<p class="tracking-empty">No material issued to work yet.</p>'}</section><section><h3>Invoice and payment</h3>${
            bills
              .map(
                (b) =>
                  `<p>${e(b.number)} · ${e(b.status)} · ${cash(b.total)}<br>Settled ${cash(b.settled)} · Outstanding ${b.outstanding == null ? 'Not posted' : cash(b.outstanding)}</p>`,
              )
              .join('') ||
            '<p class="tracking-empty">No linked invoice visible, or Accounts access is required.</p>'
          }</section></div></div>`,
        );
      }),
  );
  document.querySelectorAll('[data-create-rfq]').forEach(
    (button) =>
      (button.onclick = () => {
        const request = records.requests.find((row) => row.id === button.dataset.createRfq),
          project = projects.find((row) => row.id === request.project_id),
          nextNumber = (issueDate) => {
            const code =
                String(project?.code || project?.id)
                  .toUpperCase()
                  .replace(/[^A-Z0-9-]/g, '')
                  .slice(0, 50) || String(project?.id).slice(0, 8).toUpperCase(),
              prefix = `RFQ-${code}-${String(issueDate).slice(0, 4)}-`,
              sequence = (records.rfqs || []).reduce((highest, rfq) => {
                if (rfq.project_id !== request.project_id) return highest;
                const number = String(rfq.rfq_no || '').toUpperCase();
                if (!number.startsWith(prefix)) return highest;
                const suffix = number.slice(prefix.length);
                return /^\d+$/.test(suffix) ? Math.max(highest, Number(suffix)) : highest;
              }, 0);
            return prefix + String(sequence + 1).padStart(4, '0');
          };
        open(
          'Open request for quotation',
          `<input type="hidden" name="request_id" value="${request.id}"><div class="summary-note wide"><strong>${e(request.request_no)} · ${e(request.item_description)}</strong><br>${q(request.approved_quantity ?? request.quantity)} ${e(request.unit)} · ${e(request.specification)}</div><label class="field">RFQ number<input data-auto-rfq value="${e(nextNumber(today))}" disabled><small>Generated automatically when the RFQ is saved.</small></label><label class="field">Issue date<input name="issue_date" type="date" value="${today}" required></label><label class="field">Quotation due date<input name="quotation_due_date" type="date" value="${request.required_date}" required></label><label class="field">Minimum compliant quotations<select name="minimum_quotes"><option>3</option><option>2</option><option>1</option><option>4</option><option>5</option></select></label><label class="field wide">Commercial and delivery terms<textarea name="terms" rows="3" maxlength="2000"></textarea></label>`,
          'procurement/rfqs',
          'RFQ opened',
        );
        const form = document.querySelector('#procurement-form');
        form.elements.issue_date.addEventListener('change', () => {
          form.querySelector('[data-auto-rfq]').value = nextNumber(form.elements.issue_date.value);
        });
      }),
  );
  function openQuotation(rfq, quote) {
    const request = records.requests.find((row) => row.id === rfq.request_id),
      approvedQuantity = request?.approved_quantity ?? request?.quantity;
    open(
      quote ? 'Edit supplier quotation' : 'Record supplier quotation',
      `<input type="hidden" name="rfq_id" value="${e(rfq.id)}"><div class="summary-note wide"><strong>${e(rfq.rfq_no)} · ${e(request?.item_description)}</strong><br>Approved quantity ${e(approvedQuantity)} ${e(request?.unit)}</div>${savedSupplier()}<label class="field">Supplier name<input name="supplier_name" required maxlength="200" value="${e(quote?.supplier_name)}"></label><label class="field">PAN / VAT<input name="supplier_pan" maxlength="50" value="${e(quote?.supplier_pan)}"></label><label class="field">Quotation reference<input name="quotation_reference" required maxlength="100" value="${e(quote?.quotation_reference)}"></label><label class="field">Quotation date<input name="quotation_date" type="date" value="${e(quote?.quotation_date ?? today)}" required></label><label class="field">Quoted quantity<input name="quantity" type="number" min="0.001" max="${e(approvedQuantity)}" step="0.001" value="${e(quote?.quantity ?? approvedQuantity)}" required></label><label class="field">Unit rate<input name="unit_rate" type="number" min="0" step="0.01" value="${e(quote?.unit_rate)}" required></label><label class="field">Tax rate (%)<input name="tax_rate" type="number" min="0" max="100" step="0.001" value="${e(quote?.tax_rate ?? 13)}" required></label><label class="field">Delivery lead time (days)<input name="delivery_days" type="number" min="0" step="1" value="${e(quote?.delivery_days)}" required></label><input type="hidden" name="technically_compliant" value="false"><label class="check-row wide"><input type="checkbox" name="technically_compliant" value="true" ${quote?.technically_compliant ? 'checked' : ''}><span>Technical specification has been checked and is compliant.</span></label><label class="field wide">Commercial evaluation note<textarea name="commercial_note" rows="2" maxlength="2000">${e(quote?.commercial_note)}</textarea></label>`,
      quote ? 'procurement/quotations/' + quote.id : 'procurement/quotations',
      quote ? 'Supplier quotation updated' : 'Supplier quotation recorded',
      quote ? 'PATCH' : 'POST',
      {
        submitLabel: 'Save & compare',
        afterSave: () =>
          document.querySelector(`[data-recommend-quotation="${CSS.escape(rfq.id)}"]`)?.click(),
      },
    );
    bindSupplier(document.querySelector('#procurement-form'), {
      name: quote?.supplier_name,
      pan: quote?.supplier_pan,
    });
  }
  document.querySelectorAll('[data-add-quotation]').forEach((button) => {
    button.onclick = () =>
      openQuotation(records.rfqs.find((row) => row.id === button.dataset.addQuotation));
  });
  document.querySelectorAll('[data-recommend-quotation]').forEach(
    (button) =>
      (button.onclick = () => {
        const rfq = records.rfqs.find((row) => row.id === button.dataset.recommendQuotation),
          quotes = records.quotations
            .filter((quote) => quote.rfq_id === rfq.id)
            .sort((a, b) => Number(a.total_amount) - Number(b.total_amount)),
          eligible = quotes.filter((quote) => quote.technically_compliant),
          needsReason = eligible.length < Number(rfq.minimum_quotes);
        modal(
          `<form id="quotation-recommendation"><div class="modal-header"><div><h2>Compare and recommend supplier</h2><p>${e(rfq.rfq_no)} · Select a technically compliant quotation.</p></div><button type="button" data-close>×</button></div><div class="form-grid"><p class="summary-note wide">${eligible.length} of ${e(rfq.minimum_quotes)} required compliant quotations. ${eligible.length === 0 ? 'Edit a quotation to confirm compliance if it meets the specification, or record another offer.' : needsReason ? 'Explain why fewer offers were evaluated to submit the recommendation.' : ''}</p><div class="wide quotation-comparison">${quotes
            .map(
              (quote) =>
                `<div class="quotation-comparison-row"><label class="quotation-choice ${quote.technically_compliant ? '' : 'quote-noncompliant'}"><input type="radio" name="quotation_id" value="${e(quote.id)}" ${quote.technically_compliant ? (eligible.length === 1 ? 'required checked' : 'required') : 'disabled'}><span><strong>${e(quote.supplier_name)} · ${cash(quote.total_amount)}</strong><small>${q(quote.quantity)} units at ${cash(quote.unit_rate)} · tax ${e(quote.tax_rate)}% · delivery ${e(quote.delivery_days)} days · ${quote.technically_compliant ? 'Technically compliant' : 'Non-compliant'}</small><small>${e(quote.commercial_note)}</small></span></label><button type="button" class="linkbutton" data-edit-quotation="${e(quote.id)}" aria-label="Edit quotation from ${e(quote.supplier_name)}">Edit quotation</button></div>`,
            )
            .join(
              '',
            )}</div>${eligible.length ? `<label class="field wide">${needsReason ? 'Exception reason' : 'Recommendation note'}<textarea name="note" rows="3" maxlength="1000" ${needsReason ? 'required' : ''}></textarea></label>` : ''}</div><p class="form-error"></p><div class="modal-footer"><button type="button" class="btn secondary" data-close>Close</button><button type="button" class="btn secondary" data-compare-add-quotation>Record another quotation</button><button class="btn" ${eligible.length ? '' : 'disabled'}>Submit recommendation</button></div></form>`,
        );
        const comparison = document.querySelector('#quotation-recommendation');
        comparison.querySelector('[data-compare-add-quotation]').onclick = () => openQuotation(rfq);
        comparison.querySelectorAll('[data-edit-quotation]').forEach((edit) => {
          edit.onclick = () =>
            openQuotation(
              rfq,
              quotes.find((quote) => quote.id === edit.dataset.editQuotation),
            );
        });
        comparison.onsubmit = async (event) => {
          event.preventDefault();
          event.submitter.disabled = true;
          try {
            await api('procurement/rfqs/' + rfq.id, 'PATCH', {
              action: 'recommend',
              ...Object.fromEntries(new FormData(event.target)),
            });
            close();
            await refresh();
            toast('Supplier recommendation ready for approval');
          } catch (error) {
            event.target.querySelector('.form-error').textContent = error.message;
            event.submitter.disabled = false;
          }
        };
      }),
  );
  document.querySelectorAll('[data-sourcing-history]').forEach((button) => {
    button.onclick = () => {
      const rfq = (records.rfqs || []).find((row) => row.id === button.dataset.sourcingHistory);
      if (!rfq) return;
      modal(sourcingHistoryView(rfq, records.sourcing_events || []));
    };
  });
  document.querySelectorAll('[data-cancel-rfq]').forEach((button) => {
    button.onclick = () =>
      open(
        'Cancel request for quotation',
        '<input type="hidden" name="action" value="cancel"><label class="field wide">Cancellation reason<textarea name="note" rows="3" maxlength="1000" required></textarea></label>',
        'procurement/rfqs/' + button.dataset.cancelRfq,
        'RFQ cancelled; its quotation history is retained',
        'PATCH',
      );
  });
  document.querySelectorAll('[data-review-rfq]').forEach(
    (button) =>
      (button.onclick = () => {
        const [id, action] = button.dataset.reviewRfq.split(':'),
          rfq = (records.rfqs || []).find((row) => row.id === id),
          quote = (records.quotations || []).find(
            (row) => row.id === rfq?.recommended_quotation_id,
          );
        open(
          action === 'approve' ? 'Approve supplier award' : 'Reject supplier award',
          `<input type="hidden" name="action" value="${action}">${quote ? `<div class="summary-note wide"><strong>${e(rfq.rfq_no)} · ${e(quote.supplier_name)}</strong><br>${q(quote.quantity)} at ${cash(quote.unit_rate)} · ${cash(quote.total_amount)} incl. tax${rfq.recommendation_note ? `<p>${e(rfq.recommendation_note)}</p>` : ''}</div>` : ''}<label class="field wide">${action === 'approve' ? 'Approval note' : 'Rejection reason'}<textarea name="note" rows="3" maxlength="1000" ${action === 'reject' ? 'required' : ''}></textarea></label>`,
          'procurement/rfqs/' + id,
          action === 'approve' ? 'Supplier award approved' : 'Supplier award rejected',
          'PATCH',
        );
      }),
  );
  document.querySelectorAll('[data-make-po]').forEach(
    (b) =>
      (b.onclick = () => {
        const r = records.requests.find((x) => x.id === b.dataset.makePo),
          awardedRfq = records.rfqs.find(
            (rfq) => rfq.request_id === r.id && rfq.status === 'Awarded',
          ),
          awardedQuote = records.quotations.find(
            (quote) => quote.id === awardedRfq?.recommended_quotation_id,
          );
        open(
          'Issue purchase order',
          `<input type="hidden" name="request_id" value="${r.id}">${awardedQuote ? `<input type="hidden" name="sourcing_quotation_id" value="${awardedQuote.id}">` : ''}<label class="field">Approved request<input value="${e(r.request_no)} · ${e(r.item_description)}" disabled></label><label class="field">PO number<input value="Auto-generated on issue" disabled><small>Unique project-based number is assigned when saved.</small></label><label class="field">PO date<input name="po_date" type="date" value="${today}" required></label><label class="field">Delivery date<input name="delivery_date" type="date" value="${r.required_date}" required></label>${
            awardedQuote
              ? `<div class="summary-note wide"><strong>Approved supplier award</strong><br>${e(awardedQuote.supplier_name)} · ${q(awardedQuote.quantity)} ${e(r.unit)} · ${cash(awardedQuote.unit_rate)} · ${e(awardedQuote.tax_rate)}% tax. Award values are locked into the PO.</div><input type="hidden" name="supplier_name" value="${e(awardedQuote.supplier_name)}"><input type="hidden" name="supplier_pan" value="${e(awardedQuote.supplier_pan)}"><input type="hidden" name="quantity" value="${e(awardedQuote.quantity)}"><input type="hidden" name="unit_rate" value="${e(awardedQuote.unit_rate)}"><input type="hidden" name="tax_rate" value="${e(awardedQuote.tax_rate)}">`
              : `${savedSupplier()}<label class="field">Supplier name<input name="supplier_name" required></label><label class="field">Supplier PAN / VAT<input name="supplier_pan"></label><label class="field">Order quantity<input name="quantity" type="number" min="0.001" max="${r.approved_quantity ?? r.quantity}" step="0.001" value="${r.approved_quantity ?? r.quantity}" required></label><label class="field">Unit rate (NPR)<input name="unit_rate" type="number" min="0" step="0.01" required></label><label class="field">Tax rate (%)<input name="tax_rate" type="number" min="0" step="0.001" value="13"></label>`
          }<label class="field wide">Delivery and payment terms<textarea name="terms" rows="3">${e(awardedRfq?.terms || '')}</textarea></label>`,
          'procurement/purchase-orders',
          'Purchase order issued',
        );
        const form = document.querySelector('#procurement-form');
        if (form.elements.saved_supplier_id) bindSupplier(form);
      }),
  );
  document.querySelectorAll('[data-receive-po]').forEach(
    (b) =>
      (b.onclick = () => {
        const o = records.purchase_orders.find((x) => x.id === b.dataset.receivePo),
          { accepted: prior, remaining: outstanding } = orderBalance(
            o,
            records.goods_receipts || [],
          ),
          request = records.requests.find((r) => r.id === o.request_id),
          available = materials.filter(
            (m) =>
              m.project_id === o.project_id &&
              String(m.unit).trim().toLowerCase() ===
                String(request?.unit || '')
                  .trim()
                  .toLowerCase(),
          );
        open(
          'Receive and inspect goods',
          `<input type="hidden" name="purchase_order_id" value="${o.id}"><section class="receipt-intake-summary wide" aria-label="Purchase order quantities">
            <strong>${e(request?.item_description)}</strong>
            <dl>
              <div><dt>PO quantity</dt><dd>${q(o.quantity)} ${e(request?.unit)}</dd></div>
              <div><dt>Already accepted</dt><dd>${q(prior)} ${e(request?.unit)}</dd></div>
              <div><dt>Outstanding</dt><dd>${q(outstanding)} ${e(request?.unit)}</dd></div>
            </dl>
          </section>
          <h3 class="receipt-form-heading wide">Delivery details</h3>
          <label class="field">Purchase order<input value="${e(o.po_no)} · ${e(o.supplier_name)}" disabled></label>
          <label class="field">Stock item<select name="material_id" required><option value="">Select stock item</option><option value="new">+ Create new stock item at this site</option>${available.map((m) => `<option value="${m.id}">${e(m.name)} · ${q(m.stock)} ${e(m.unit)}</option>`).join('')}</select></label>
          <label class="field" data-new-stock-field hidden>New stock item name<input name="new_material_name" value="${e(request?.item_description)}" maxlength="200"><small>Unit: ${e(request?.unit)} · from approved order</small></label>
          <label class="field" data-new-stock-field hidden>Material category<select name="new_material_category"><option>Other</option><option>Cement</option><option>Steel</option><option>Aggregate</option><option>Electrical</option><option>Plumbing</option><option>Finishing</option></select></label>
          <label class="field">GRN number<input name="grn_no" required></label>
          <label class="field">Receipt date<input name="receipt_date" type="date" value="${today}" required></label>
          <label class="field">Supplier challan<input name="challan_no"></label><h3 class="receipt-form-heading wide">Quantity inspection</h3>
          <label class="field">Quantity delivered now<input name="received_quantity" type="number" min="0.001" step="0.001" value="${outstanding}" required></label>
          <label class="field">Accepted into stock<input name="accepted_quantity" type="number" min="0" max="${outstanding}" step="0.001" value="${outstanding}" required></label>
          <label class="field">Rejected quantity<input name="rejected_quantity" type="number" min="0" step="0.001" value="0" required></label><div class="summary-note wide" id="delivery-balance" aria-live="polite"></div><label class="field" data-balance-field>Remaining quantity<select name="remaining_action"><option value="Pending">Supplier will deliver later</option><option value="Cancel">Cancel undelivered balance / out of stock</option></select></label>
          <label class="field" data-balance-field>Expected next delivery (optional)<input name="expected_delivery_date" type="date"></label>
          <label class="field wide" data-balance-field>Remarks for remaining quantity<textarea name="remaining_note" maxlength="1000" placeholder="Reason for short delivery, supplier commitment or cancellation reason"></textarea></label><h3 class="receipt-form-heading wide">Store and inspection notes</h3>
          <label class="field">Store / yard<input name="store_location"></label>
          <label class="field wide">Inspection note<textarea name="inspection_note" rows="3"></textarea></label>`,
          'procurement/goods-receipts',
          'Goods received and accepted stock posted',
        );
        const form = document.querySelector('#procurement-form'),
          stock = form.elements.material_id,
          toggle = () => {
            const fresh = stock.value === 'new';
            form
              .querySelectorAll('[data-new-stock-field]')
              .forEach((label) => (label.hidden = !fresh));
            form.elements.new_material_name.required = fresh;
            form.elements.store_location.required = fresh;
            const selected = available.find((m) => m.id === stock.value);
            form.elements.store_location.readOnly = !fresh && !!selected;
            if (selected) form.elements.store_location.value = selected.store_location || '';
          };
        stock.addEventListener('change', toggle);
        if (!available.length) stock.value = 'new';
        toggle();
        const balance = () => {
          const left = Math.max(
              0,
              Math.round(
                (outstanding - Number(form.elements.accepted_quantity.value || 0)) * 1000,
              ) / 1000,
            ),
            cancel = form.elements.remaining_action.value === 'Cancel';
          document.querySelector('#delivery-balance').textContent =
            'Remaining after acceptance: ' +
            left +
            ' ' +
            (request?.unit || '') +
            (left > 0
              ? cancel
                ? ' · Will be cancelled; only accepted stock is recorded.'
                : ' · Kept open for a later delivery.'
              : ' · Order will be fully received.');
          form
            .querySelectorAll('[data-balance-field]')
            .forEach((field) => (field.hidden = left === 0));
          form.elements.remaining_note.required = left > 0;
          form.elements.expected_delivery_date.disabled = left === 0 || cancel;
        };
        form.elements.received_quantity.oninput = () => {
          form.elements.accepted_quantity.value = Math.max(
            0,
            Number(form.elements.received_quantity.value || 0) -
              Number(form.elements.rejected_quantity.value || 0),
          );
          balance();
        };
        form.elements.rejected_quantity.oninput = form.elements.received_quantity.oninput;
        form.elements.accepted_quantity.oninput = balance;
        form.elements.remaining_action.onchange = balance;
        balance();
      }),
  );
}

export function storeRequestsView({ records, materials, projects, user }) {
  const requests = records.store_requests || [],
    issues = records.store_issues || [],
    name = (id) => projects.find((p) => p.id === id)?.name || 'Project';
  const pending = (row) => ['Pending', 'Partially issued'].includes(row.status);
  const renderTable = (rows, empty) =>
    `<div class="table-wrap"><table><thead><tr>${['Request / project', 'Material / store', 'Requested / issued / balance', 'Work stage / recipient', 'Status / requester', 'Actions'].map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${
      rows
        .sort(byLatest((row) => row.decided_at || row.created_at || row.request_date))
        .map((r) => {
          const m = materials.find((m) => m.id === r.material_id),
            issued = issues
              .filter((t) => t.store_request_id === r.id)
              .reduce((n, t) => n + Number(t.quantity), 0),
            open = pending(r);
          return `<tr data-record-id="${e(r.id)}"><td><strong>${e(r.request_no)}</strong><small>${e(name(r.project_id))} · Required ${d(r.required_date)}</small></td><td>${e(m?.name)}<small>${e(m?.store_location || 'Store')} · Available ${q(m?.stock)} ${e(m?.unit)}</small></td><td>${q(r.quantity)} ${e(m?.unit)}<small>${q(issued)} issued · ${q(Math.max(0, Number(r.quantity) - issued))} ${open ? 'remaining' : 'unissued (closed)'}</small></td><td><strong>${e(r.stage_title || 'No stage recorded')}</strong><small>${e(r.purpose)}</small><small>Receive: ${e(r.recipient)}</small></td><td>${badge(r.status)}<small>Requested by ${e(r.requested_by_name)}</small></td><td><div class="register-actions">${open && records.can_issue_store && (user?.role === 'director' || canReviewSubmission(user, r.requested_by)) ? `<button class="btn" data-store-issue="${r.id}">Issue to work team</button><button class="linkbutton" data-store-close="${r.id}:reject">Decline / close balance</button>` : ''}${open && (r.requested_by === user?.id || user?.role === 'director') ? `<button class="linkbutton" data-store-close="${r.id}:cancel">Cancel balance</button>` : ''}<button class="btn secondary" data-store-history="${e(r.id)}">View handovers</button></div></td></tr>`;
        })
        .join('') || `<tr><td colspan="6" class="empty">${empty}</td></tr>`
    }</tbody></table></div>`;
  const closed = requests.filter((row) => !pending(row));
  return `<section class="card"><div class="card-head"><div><h2>Store requests for site work</h2><p>Request available stock for a work team and record each handover.</p></div>${records.can_request_store ? '<button class="btn" id="new-store-request">+ Request stock for work</button>' : ''}</div>
    <h3 class="material-work-heading">Awaiting stock issue</h3>${renderTable(requests.filter(pending), 'No stock requests awaiting issue.')}
    ${closed.length ? `<details class="material-work-history"><summary>Closed stock requests · ${closed.length}</summary>${renderTable(closed, '')}</details>` : ''}
  </section>`;
}
