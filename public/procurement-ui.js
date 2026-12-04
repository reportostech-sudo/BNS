import {
  escapeHtml as e,
  formatNpr,
  formatQuantity as q,
  shortDate as d,
  statusBadge as badge,
} from './ui-utils.js';

const cash = (value) => formatNpr(value, 0);
export function procurementView({ records, projects, materials, user, section = null }) {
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
  const requestCards = [...requests]
    .sort((a, b) => d(b.request_date).localeCompare(d(a.request_date)))
    .map((r) => {
      const linkedOrder = orders.find((o) => o.request_id === r.id && o.status !== 'Cancelled'),
        activeRfq = rfqs.find(
          (rfq) => rfq.request_id === r.id && !['Rejected', 'Cancelled'].includes(rfq.status),
        ),
        issued = (records.stock_issues || [])
          .filter((t) => t.request_id === r.id)
          .reduce((n, t) => n + Number(t.quantity), 0);
      const controlled = r.approved_quantity ?? r.verified_quantity ?? r.quantity,
        project = projects.find((p) => p.id === r.project_id),
        progress = Math.min(100, Number(controlled) > 0 ? (issued / Number(controlled)) * 100 : 0),
        primaryAction =
          r.status === 'Pending Verification' && records.can_verify && r.submitted_by !== user?.id
            ? `<button class="btn" data-review-request="${r.id}:verify">Verify request</button>`
            : r.status === 'Head Office Review' &&
                records.can_approve &&
                r.submitted_by !== user?.id &&
                r.verified_by !== user?.id
              ? `<button class="btn" data-review-request="${r.id}:approve">Review & approve</button>`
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
      return `<article class="material-request-card"><header><div><button class="request-number" data-demand-detail="${r.id}">${e(r.request_no)}</button><span>${d(r.request_date)} · Required by ${d(r.required_date)}</span></div>${badge(r.status)}</header><div class="material-request-card-body"><section class="request-item"><small>Requested item</small><h3>${e(r.item_description)}</h3><p>${e(r.specification || 'No specification entered')}</p><div class="request-tags"><span>${e(project?.name || 'Project')}</span><span>${e(r.priority || 'Normal')} priority</span><span>${e(r.work_reference || r.purpose || 'No work reference')}</span></div></section><section class="request-quantity"><small>Controlled quantity</small><strong>${q(controlled)} <span>${e(r.unit)}</span></strong><p>Originally requested: ${q(r.quantity)} ${e(r.unit)}</p><div class="request-issue-progress"><span style="width:${progress}%"></span></div><p>${q(issued)} issued · ${q(Math.max(0, Number(controlled) - issued))} remaining</p></section><section class="request-owner"><small>Submitted by</small><strong>${e(r.submitted_by_name || 'Not recorded')}</strong><p>${activeRfq ? `${e(activeRfq.rfq_no)} · ${e(activeRfq.status)}` : linkedOrder ? `${e(linkedOrder.po_no)} · ${linkedOrder.status === 'Issued' ? 'Awaiting delivery' : 'Received into site stock'}` : 'Next step shown in Actions'}</p></section></div><footer><div class="request-related">${linkedOrder ? `<button class="linkbutton" data-view-po="${linkedOrder.id}">View purchase order</button>` : ''}${linkedOrder?.status === 'Closed' ? '<span>Delivery received · ready for stock issue</span>' : ''}</div><div class="request-actions"><button class="btn secondary" data-demand-detail="${r.id}">Track request</button>${primaryAction}</div></footer></article>`;
    });
  const orderRows = [...orders]
    .sort((a, b) => d(b.po_date).localeCompare(d(a.po_date)))
    .map((o) => {
      const request = requests.find((r) => r.id === o.request_id),
        received = receipts
          .filter((r) => r.purchase_order_id === o.id)
          .reduce((n, r) => n + Number(r.accepted_quantity), 0);
      return `<tr><td><button class="report-link" data-view-po="${o.id}">${e(o.po_no)}</button><small>${d(o.po_date)} · Delivery ${d(o.delivery_date)}</small></td><td>${e(o.supplier_name)}<small>${e(request?.item_description)} · ${e(projects.find((p) => p.id === o.project_id)?.name)}</small></td><td>${q(o.quantity)} ${e(request?.unit)}<small>${q(received)} accepted · ${q(Math.max(0, Number(o.quantity) - received - Number(o.cancelled_quantity || 0)))} pending${Number(o.cancelled_quantity) > 0 ? ' · ' + q(o.cancelled_quantity) + ' cancelled' : ''}</small></td>${records.can_view_cost ? `<td>${cash(o.unit_rate)}<small>${cash(Number(o.quantity) * Number(o.unit_rate) * (1 + Number(o.tax_rate) / 100))} incl. ${e(o.tax_rate)}% tax</small></td>` : ''}<td>${badge(o.status)}</td><td><button class="linkbutton" data-view-po="${o.id}">View PO</button>${records.can_view_cost ? `<a class="linkbutton" href="/api/procurement/purchase-orders/${o.id}/document?format=pdf">Download PDF</a>` : ''}${o.status === 'Issued' && records.can_receive ? `<button class="linkbutton" data-receive-po="${o.id}">Receive goods</button>` : ''}</td></tr>`;
    });
  const receiptRows = [...receipts]
    .sort((a, b) => d(b.receipt_date).localeCompare(d(a.receipt_date)))
    .map((r) => {
      const o = orders.find((x) => x.id === r.purchase_order_id),
        m = materials.find((x) => x.id === r.material_id);
      return `<tr><td><strong>${e(r.grn_no)}</strong><small>${d(r.receipt_date)} · Challan ${e(r.challan_no || '—')}</small></td><td>${e(m?.name)}<small>${e(o?.supplier_name)} · PO ${e(o?.po_no)}</small></td><td>${q(r.received_quantity)} received<small>${q(r.accepted_quantity)} accepted · ${q(r.rejected_quantity)} rejected</small></td><td>${e(r.store_location || '—')}</td><td>${e(r.received_by_name)}<small>${e(r.inspection_note)}</small><small>${r.remaining_action === 'Cancel' ? 'Balance cancelled' : r.remaining_action === 'Complete' ? 'Delivery complete' : 'Balance pending'}${r.expected_delivery_date ? ' · Expected ' + d(r.expected_delivery_date) : ''}</small><small>${e(r.remaining_note || '')}</small></td></tr>`;
    });
  const sourcingCards = rfqs
    .map((rfq) => {
      const request = requests.find((row) => row.id === rfq.request_id),
        quotes = quotations.filter((quote) => quote.rfq_id === rfq.id),
        recommended = quotes.find((quote) => quote.id === rfq.recommended_quotation_id);
      return `<article class="sourcing-card"><div><strong>${e(rfq.rfq_no)} · ${e(request?.item_description)}</strong><small>${e(projects.find((project) => project.id === rfq.project_id)?.name)} · Due ${d(rfq.quotation_due_date)}</small></div>${badge(rfq.status)}<p>${quotes.length} quotation(s) · minimum ${e(rfq.minimum_quotes)}${recommended ? ` · recommended ${e(recommended.supplier_name)} at ${cash(recommended.total_amount)}` : ''}</p>${rfq.recommended_by_name ? `<p><strong>Recommended by:</strong> ${e(rfq.recommended_by_name)}</p>` : ''}${rfq.recommendation_note ? `<p><strong>Recommendation / exception reason:</strong> ${e(rfq.recommendation_note)}</p>` : ''}${rfq.terms ? `<p><strong>RFQ terms:</strong> ${e(rfq.terms)}</p>` : ''}${rfq.review_note ? `<p><strong>Review:</strong> ${e(rfq.review_note)} · ${e(rfq.reviewed_by_name)}</p>` : ''}<div class="ipc-actions"><button class="linkbutton" data-sourcing-history="${rfq.id}">View history</button>${records.can_manage_sourcing && ['Open', 'Evaluation', 'Pending Award'].includes(rfq.status) ? `<button class="linkbutton" data-cancel-rfq="${rfq.id}">Cancel RFQ</button>` : ''}${records.can_manage_sourcing && ['Open', 'Evaluation'].includes(rfq.status) ? `<button class="linkbutton" data-add-quotation="${rfq.id}">+ Quotation</button>${quotes.length ? `<button class="linkbutton" data-recommend-quotation="${rfq.id}">Compare & recommend</button>` : ''}` : ''}${records.can_approve_sourcing && rfq.status === 'Pending Award' && rfq.recommended_by !== user?.id ? `<button class="linkbutton" data-review-rfq="${rfq.id}:approve">Approve award</button><button class="linkbutton danger-link" data-review-rfq="${rfq.id}:reject">Reject</button>` : ''}</div><div class="sourcing-quotes">${quotes.map((quote) => `<span class="${quote.technically_compliant ? '' : 'quote-noncompliant'}">${e(quote.supplier_name)} · ${cash(quote.total_amount)} · ${e(quote.quantity)} ${e(request?.unit)} at ${cash(quote.unit_rate)} · tax ${e(quote.tax_rate)}% · ${e(quote.delivery_days)} days · ${quote.technically_compliant ? 'Compliant' : 'Non-compliant'}${quote.commercial_note ? ` · ${e(quote.commercial_note)}` : ''}</span>`).join('')}</div></article>`;
    })
    .join('');
  return `${section ? '' : `<div class="page-heading"><div><h1>Procurement & receiving</h1><p class="sub">Control requests, sourcing, purchase orders, inspection and direct posting into site stock.</p></div><div class="actions">${records.can_request ? '<button class="btn" id="new-request">+ Material request</button>' : ''}</div></div><div class="summary-note">Request → Project Manager verification → Head Office approval → RFQ and quotation comparison → independent supplier award → purchase order → delivery and GRN.</div><div class="procurement-stats"><article><span>Awaiting review</span><b>${requests.filter((r) => ['Pending Verification', 'Head Office Review'].includes(r.status)).length}</b><small>Project or Head Office action</small></article><article><span>Open purchase orders</span><b>${orders.filter((o) => o.status === 'Issued').length}</b><small>Awaiting delivery</small></article><article><span>Accepted receipts</span><b>${receipts.length}</b><small>Goods receipt entries</small></article>${records.can_view_cost ? `<article><span>Ordered value</span><b>${cash(ordered)}</b><small>Including entered tax</small></article>` : ''}</div>`}${section === 'Material requests' && records.can_request ? '<div class="material-panel-action"><button class="btn" id="new-request">+ Material request</button></div>' : ''}${!section && (records.can_manage_sourcing || records.can_approve_sourcing || rfqs.length) ? `<section class="card procurement-card"><div class="card-head"><div><h2>Supplier sourcing & quotation comparison</h2><p>RFQs, technical compliance and independently approved supplier awards</p></div></div><div class="sourcing-grid">${sourcingCards || '<p class="empty">Start an RFQ from an approved material request.</p>'}</div></section>` : ''}${
    section === 'Goods receipts'
      ? `<section class="card material-deliveries"><h2>Deliveries to verify</h2>${
          orders
            .filter((o) => o.status === 'Issued')
            .map(
              (o) =>
                `<p><strong>${e(o.po_no)}</strong> · ${e(o.supplier_name)}${records.can_receive ? ` <button class="btn secondary" data-receive-po="${e(o.id)}">Receive & verify</button>` : ''}</p>`,
            )
            .join('') || '<p>No open deliveries.</p>'
        }</section>`
      : ''
  }${[
    [
      'Material requests',
      ['Request / dates', 'Item / project', 'Quantity', 'Status', 'Action'],
      requestCards,
      'No procurement requests yet.',
    ],
    [
      'Purchase orders',
      [
        'PO / dates',
        'Supplier / item',
        'Ordered / received',
        ...(records.can_view_cost ? ['Rate / value'] : []),
        'Status',
        'Action',
      ],
      orderRows,
      'No purchase orders issued.',
    ],
    [
      'Goods receipts',
      ['GRN / date', 'Material / supplier', 'Inspection quantities', 'Store', 'Received by'],
      receiptRows,
      'No goods received yet.',
    ],
  ]
    .filter(([title]) => !section || title === section)
    .map(([title, heads, rows, empty]) =>
      title === 'Material requests'
        ? `<section class="card procurement-card material-request-register"><div class="card-head"><div><h2>${title}</h2><p>Requests, approvals, sourcing and delivery status in one clear view</p></div><span class="request-count">${rows.length} request${rows.length === 1 ? '' : 's'}</span></div><div class="material-request-list">${rows.join('') || `<p class="empty">${empty}</p>`}</div></section>`
        : `<section class="card procurement-card"><div class="card-head"><div><h2>${title}</h2></div></div><div class="table-wrap"><table><thead><tr>${heads.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.join('') || `<tr><td class="empty" colspan="${heads.length}">${empty}</td></tr>`}</tbody></table></div></section>`,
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
      return `<li><strong>${e(event.action)}</strong><p>${e(event.actor_name)} · ${e(at)} (Nepal)</p><p>Status: ${e(snapshot.status)}</p>${quote ? `<p>${e(quote.supplier_name)} · ${e(quote.quotation_reference)} · ${cash(quote.total_amount)}</p><p>${e(quote.quantity)} at ${cash(quote.unit_rate)} · tax ${e(quote.tax_rate)}% · ${quote.technically_compliant ? 'Compliant' : 'Non-compliant'}</p>` : ''}${note ? `<p class="report-notes">${e(note)}</p>` : ''}</li>`;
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
  api,
  modal,
  close,
  refresh,
  toast,
}) {
  const open = (title, body, path, message, method = 'POST') => {
    modal(
      `<form id="procurement-form"><div class="modal-header"><h2>${title}</h2><button type="button" data-close>×</button></div><div class="form-grid">${body}</div><p class="form-error"></p><div class="modal-footer"><button type="button" class="btn secondary" data-close>Cancel</button><button class="btn">Save</button></div></form>`,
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
      } catch (err) {
        ev.target.querySelector('.form-error').textContent = err.message;
        ev.submitter.disabled = false;
      }
    };
  };
  document.querySelectorAll('[data-view-po]').forEach(
    (button) =>
      (button.onclick = () => {
        const o = records.purchase_orders.find((order) => order.id === button.dataset.viewPo);
        if (!o) return;
        const r = records.requests.find((request) => request.id === o.request_id),
          p = projects.find((project) => project.id === o.project_id),
          subtotal = Number(o.quantity) * Number(o.unit_rate || 0),
          tax = (subtotal * Number(o.tax_rate || 0)) / 100;
        modal(
          `<div class="modal-header"><div><h2>Purchase order · ${e(o.po_no)}</h2><p>${e(o.status)}</p></div><button data-close>×</button></div><div class="detail-body" style="display:block;overflow:auto;padding:22px"><div class="invoice-top"><div><h1>${e(branding?.company_name || 'Construction workspace')}</h1><p>${e(branding?.tagline || '')}</p></div></div><div class="invoice-parties"><div><h3>Supplier</h3><p>${e(o.supplier_name)}<br>PAN / VAT: ${e(o.supplier_pan || 'Not recorded')}</p></div><div><h3>Delivery</h3><p>${e(p?.name)}<br>${e(p?.location)}<br>PO date: ${d(o.po_date)}<br>Required delivery: ${d(o.delivery_date)}</p></div></div><h3>Material order</h3><p><strong>${e(r?.item_description)}</strong><br>${e(r?.specification)}<br>Request: ${e(r?.request_no)}</p><p>Ordered quantity: <strong>${e(o.quantity)} ${e(r?.unit)}</strong></p>${Number(o.cancelled_quantity) > 0 ? `<p class="summary-note">Undelivered balance cancelled: <strong>${e(o.cancelled_quantity)} ${e(r?.unit)}</strong><br>${e(o.balance_note)}<br>Recorded by ${e(o.balance_closed_by_name)}</p>` : ''}${records.can_view_cost ? `<dl class="invoice-totals"><dt>Unit rate</dt><dd>${cash(o.unit_rate)}</dd><dt>Subtotal</dt><dd>${cash(subtotal)}</dd><dt>Tax (${e(o.tax_rate)}%)</dt><dd>${cash(tax)}</dd><dt>Total (NPR)</dt><dd><strong>${cash(subtotal + tax)}</strong></dd></dl>` : '<p>Commercial values are restricted by your permissions.</p>'}<div class="summary-note"><strong>Next step</strong><br>${o.status === 'Issued' ? 'Download the PO and share it with your supplier. When the delivery reaches site, the storekeeper verifies the goods and records a GRN. Only accepted quantities enter stock.' : 'Goods have been received. The manager or supervisor requests stock under Materials → Stock requests for work; the storekeeper records the handover. Record supplier bills and payment in Accounts.'}</div><h3>Delivery and payment terms</h3><p style="white-space:pre-wrap">${e(o.terms || 'Not specified')}</p><p>Issued by ${e(o.issued_by_name)}</p></div><div class="modal-footer">${records.can_view_cost ? `<a class="btn" href="/api/procurement/purchase-orders/${o.id}/document?format=pdf">Download PDF</a><a class="btn secondary" href="/api/procurement/purchase-orders/${o.id}/document?format=xlsx">Download Excel</a><a class="btn secondary" target="_blank" rel="noopener" href="/api/procurement/purchase-orders/${o.id}/document?format=pdf&preview=1">View / print PDF</a>` : ''}${o.status === 'Issued' && records.can_receive ? '<button type="button" class="btn secondary" id="po-next-receive">Receive & verify delivery</button>' : ''}<button type="button" class="btn secondary" data-close>Close</button></div>`,
        );
        document.querySelector('.modal')?.classList.add('purchase-order-modal');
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
          `<option value="${e(m.id)}">${e(m.name)} · ${e(projects.find((p) => p.id === m.project_id)?.name)} · ${e(m.store_location || 'Store')} · ${e(m.stock)} ${e(m.unit)}</option>`,
      )
      .join('');
    open(
      'Request stock for site work',
      `<label class="field wide">Store stock item<select name="material_id" required><option value="">Select available stock item / store</option>${options}</select></label><label class="field">Request date<input name="request_date" type="date" value="${new Date().toISOString().slice(0, 10)}" required></label><label class="field">Required date<input name="required_date" type="date" value="${new Date().toISOString().slice(0, 10)}" required></label><label class="field">Quantity needed<input name="quantity" type="number" min="0.000001" step="0.000001" required></label><label class="field">Receiving team / responsible person<input name="recipient" maxlength="200" required></label><label class="field wide">Site activity / work location<textarea name="purpose" maxlength="1000" required></textarea></label><p class="accounts-note wide">The request number is automatic. No stock is deducted until the storekeeper issues material. If stock is unavailable, arrange a purchase or transfer first.</p>`,
      'procurement/store-requests',
      'Stock request sent to storekeeper',
    );
    if (materials.length === 1)
      document.querySelector('#procurement-form').elements.material_id.value = materials[0].id;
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
          `<input type="hidden" name="action" value="issue"><div class="summary-note wide"><strong>${e(r.request_no)} · ${e(m?.name)}</strong><br>Requested by ${e(r.requested_by_name)} · ${e(r.purpose)}<br>Receiving team: ${e(r.recipient)}<br>Store: ${e(m?.store_location)} · Available ${e(m?.stock)} ${e(m?.unit)}<br>Request balance: ${balance} ${e(m?.unit)}</div><label class="field">Quantity handed over<input name="quantity" type="number" min="0.000001" step="0.000001" max="${Math.min(balance, Number(m?.stock || 0))}" required></label><label class="field">Issue date<input name="transaction_date" type="date" value="${new Date().toISOString().slice(0, 10)}" required></label><label class="field">Issue slip<input name="reference" value="ISS-${Date.now().toString(36).toUpperCase()}" maxlength="100" required></label><label class="field wide">Handover remarks<textarea name="note" maxlength="1000"></textarea></label><p class="accounts-note wide">This deducts store stock once and opens custody with the receiving team. Record actual consumption, waste or physical returns under Issues & site use.</p>`,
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
          `<div class="modal-header"><div><h2>${e(r.request_no)} · Handover history</h2><p>${e(m?.name)} · ${e(m?.store_location)}</p></div><button type="button" data-close>×</button></div><div class="detail-body" style="display:block;overflow:auto;padding:20px"><p>Requested by <strong>${e(r.requested_by_name)}</strong> · ${d(r.request_date)}<br>Work: ${e(r.purpose)}<br>Receiving team: ${e(r.recipient)}<br>Status: ${e(r.status)}</p>${
            storeIssues
              .filter((t) => t.store_request_id === r.id)
              .map(
                (t) =>
                  `<section class="summary-note"><strong>${e(t.reference)} · ${e(t.quantity)} ${e(m?.unit)}</strong><br>Issued by ${e(t.created_by_name)} · ${d(t.transaction_date)}<br>Received by ${e(t.party)}<br>${e(t.remarks)}</section>`,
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
          `<div class="summary-note wide"><b>${e(r.request_no)} · ${e(r.item_description)}</b><br>Requested ${e(r.quantity)} ${e(r.unit)}${r.verified_quantity ? ` · Verified ${e(r.verified_quantity)} ${e(r.unit)}` : ''}<br>Required ${d(r.required_date)} · ${e(r.purpose)}<br>Requested by ${e(r.submitted_by_name)}</div><label class="field">Decision<select name="action"><option value="${e(action)}">${action === 'verify' ? 'Verify and forward' : 'Approve for PO'}</option><option value="reject">Reject</option></select></label><label class="field">${action === 'verify' ? 'Verified' : 'Final approved'} quantity<input name="quantity" type="number" min="0.001" step="0.001" value="${e(baseQuantity)}" required></label><label class="field wide">Review note / rejection reason<textarea name="note" maxlength="1000" rows="3"></textarea><small>A reason is required when changing quantity or rejecting.</small></label>`,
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
          `<input name="request_id" type="hidden" value="${r.id}"><div class="summary-note wide">${e(r.request_no)} · ${e(r.item_description)}<br>Approved balance: ${Number(r.quantity) - issued} ${e(r.unit)}<br>Work: ${e(r.work_reference || r.purpose)}</div><label class="field">Stock item<select name="material_id" required><option value="">Select matching stock</option>${available.map((m) => `<option value="${m.id}">${e(m.name)} · Available ${e(m.stock)} ${e(m.unit)}</option>`).join('')}</select></label><label class="field">Quantity to issue<input name="quantity" type="number" min="0.001" step="0.001" max="${Number(r.quantity) - issued}" required></label><label class="field">Issue date<input name="transaction_date" type="date" value="${today}" required></label><label class="field">Issue slip number<input name="reference" required maxlength="100"></label><label class="field wide">Received by / work team<input name="recipient" required maxlength="200"></label>`,
          'procurement/stock-issues',
          'Material issued and site stock updated',
        );
      }),
  );
  document.querySelectorAll('[data-demand-detail]').forEach(
    (b) =>
      (b.onclick = () => {
        const r = records.requests.find((x) => x.id === b.dataset.demandDetail),
          orders = records.purchase_orders.filter((o) => o.request_id === r.id),
          receipts = records.goods_receipts.filter((g) =>
            orders.some((o) => o.id === g.purchase_order_id),
          ),
          issues = (records.stock_issues || []).filter((t) => t.request_id === r.id),
          rfqs = (records.rfqs || []).filter((rfq) => rfq.request_id === r.id),
          bills = (records.supplier_bills || []).filter((bill) =>
            orders.some((order) => order.id === bill.purchase_order_id),
          ),
          rejected = ['Rejected', 'Cancelled'].includes(r.status),
          approved = r.status === 'Approved' || rfqs.length > 0 || orders.length > 0,
          currentStep = rejected
            ? 1
            : !approved
              ? 1
              : !rfqs.length && !orders.length
                ? 2
                : !orders.length
                  ? 3
                  : !receipts.length
                    ? 4
                    : !issues.length
                      ? 5
                      : 6,
          nextAction = rejected
            ? {
                label: 'Request closed',
                owner: 'Submitter',
                note: 'Create a revised request if the material is still required.',
              }
            : r.status === 'Pending Verification'
              ? {
                  label: 'Project verification required',
                  owner: 'Project Manager',
                  note: 'Confirm specification, quantity, priority and site requirement.',
                }
              : r.status === 'Head Office Review'
                ? {
                    label: 'Head Office approval required',
                    owner: 'Head Office approver',
                    note: 'Approve the verified quantity or return it with a reason.',
                  }
                : !rfqs.length && !orders.length
                  ? {
                      label: 'Start supplier sourcing',
                      owner: 'Procurement team',
                      note: 'Open an RFQ or prepare a direct purchase order.',
                    }
                  : !orders.length
                    ? {
                        label: 'Complete supplier award',
                        owner: 'Sourcing approver',
                        note: 'Compare quotations and approve the recommended supplier.',
                      }
                    : !receipts.length
                      ? {
                          label: 'Awaiting supplier delivery',
                          owner: 'Supplier / Storekeeper',
                          note: 'Verify delivery and record the goods receipt.',
                        }
                      : !issues.length
                        ? {
                            label: 'Ready for site issue',
                            owner: 'Storekeeper',
                            note: 'Issue accepted stock to the named work team.',
                          }
                        : {
                            label: 'Material issued to work',
                            owner: 'Site team / Accounts',
                            note: 'Record usage in daily progress and complete invoice matching.',
                          },
          stages = [
            ['Request', 'Submitted'],
            ['Approval', rejected ? 'Closed' : approved ? 'Approved' : r.status],
            ['Sourcing', rfqs.length ? 'RFQ created' : 'Not started'],
            ['Purchase order', orders.length ? 'PO issued' : 'Not started'],
            ['Delivery', receipts.length ? 'Received' : 'Not received'],
            ['Site issue', issues.length ? 'Issued' : 'Not issued'],
            ['Payment', bills.length ? bills[0].status : 'Not linked'],
          ];
        modal(
          `<div class="modal-header tracking-header"><div><span class="tracking-eyebrow">Material request tracking</span><h2>${e(r.request_no)}</h2><p>${e(r.item_description)} · ${e(projects.find((p) => p.id === r.project_id)?.name)}</p></div><button data-close aria-label="Close tracking">×</button></div><div class="detail-body material-tracking"><section class="tracking-current ${rejected ? 'is-rejected' : ''}"><div><small>Current stage</small><h3>${e(nextAction.label)}</h3><p>${e(nextAction.note)}</p></div><div><small>Action owner</small><strong>${e(nextAction.owner)}</strong></div></section><ol class="tracking-steps">${stages.map(([label, detail], index) => `<li class="${index < currentStep ? 'is-complete' : index === currentStep ? (rejected ? 'is-rejected' : 'is-current') : 'is-upcoming'}"><span class="tracking-step-marker">${index < currentStep ? '✓' : index + 1}</span><div><strong>${e(label)}</strong><small>${e(detail)}</small></div></li>`).join('')}</ol><section class="tracking-request-summary"><div><small>Quantity</small><strong>${q(r.quantity)} ${e(r.unit)}</strong></div><div><small>Priority</small><strong>${e(r.priority || 'Normal')}</strong></div><div><small>Required by</small><strong>${d(r.required_date)}</strong></div><div><small>Submitted by</small><strong>${e(r.submitted_by_name)}</strong></div></section><div class="tracking-detail-grid"><section><h3>Request details</h3><p><strong>${e(r.specification || 'No specification entered')}</strong></p><p>${e(r.purpose || 'No purpose entered')}</p><small>Work reference: ${e(r.work_reference || 'Not entered')}</small></section><section><h3>Approval record</h3><p>${badge(r.status)} ${r.reviewed_by_name ? `Reviewed by ${e(r.reviewed_by_name)}` : `Awaiting ${e(nextAction.owner)}`}</p>${r.review_note ? `<p>${e(r.review_note)}</p>` : ''}</section><section><h3>Purchase orders</h3>${orders.map((o) => `<p><strong>${e(o.po_no)} · ${e(o.supplier_name)}</strong><br>${q(o.quantity)} ${e(r.unit)} · ${e(o.status)}</p>`).join('') || '<p class="tracking-empty">No purchase order created yet.</p>'}</section><section><h3>Goods received</h3>${receipts.map((g) => `<p><strong>${e(g.grn_no)} · ${d(g.receipt_date)}</strong><br>${q(g.accepted_quantity)} accepted · ${q(g.rejected_quantity)} rejected · ${e(g.received_by_name)}</p>`).join('') || '<p class="tracking-empty">No delivery received yet.</p>'}</section><section><h3>Stock issued to work</h3>${issues.map((t) => `<p><strong>${d(t.transaction_date)} · ${e(t.reference)}</strong><br>${q(t.quantity)} ${e(r.unit)} · Received by ${e(t.party)}</p>`).join('') || '<p class="tracking-empty">No material issued to work yet.</p>'}</section><section><h3>Invoice and payment</h3>${
            bills
              .map(
                (b) =>
                  `<p>${e(b.number)} · ${e(b.status)} · ${cash(b.total)}<br>Settled ${cash(b.settled)} · Outstanding ${b.outstanding == null ? 'Not posted' : cash(b.outstanding)}</p>`,
              )
              .join('') ||
            '<p class="tracking-empty">No linked invoice visible, or Accounts access is required.</p>'
          }</section></div><p class="accounts-note">After stock is issued, reference this request in the daily progress report. Accounts matches the supplier invoice with the purchase order and accepted goods receipt.</p></div>`,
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
          `<input type="hidden" name="request_id" value="${request.id}"><div class="summary-note wide"><strong>${e(request.request_no)} · ${e(request.item_description)}</strong><br>${e(request.approved_quantity ?? request.quantity)} ${e(request.unit)} · ${e(request.specification)}</div><label class="field">RFQ number<input data-auto-rfq value="${e(nextNumber(today))}" disabled><small>Generated automatically when the RFQ is saved.</small></label><label class="field">Issue date<input name="issue_date" type="date" value="${today}" required></label><label class="field">Quotation due date<input name="quotation_due_date" type="date" value="${request.required_date}" required></label><label class="field">Minimum compliant quotations<select name="minimum_quotes"><option>3</option><option>2</option><option>1</option><option>4</option><option>5</option></select></label><label class="field wide">Commercial and delivery terms<textarea name="terms" rows="3" maxlength="2000"></textarea></label>`,
          'procurement/rfqs',
          'RFQ opened',
        );
        const form = document.querySelector('#procurement-form');
        form.elements.issue_date.addEventListener('change', () => {
          form.querySelector('[data-auto-rfq]').value = nextNumber(form.elements.issue_date.value);
        });
      }),
  );
  document.querySelectorAll('[data-add-quotation]').forEach(
    (button) =>
      (button.onclick = () => {
        const rfq = records.rfqs.find((row) => row.id === button.dataset.addQuotation),
          request = records.requests.find((row) => row.id === rfq.request_id);
        open(
          'Record supplier quotation',
          `<input type="hidden" name="rfq_id" value="${rfq.id}"><div class="summary-note wide"><strong>${e(rfq.rfq_no)} · ${e(request?.item_description)}</strong><br>Approved quantity ${e(request?.approved_quantity ?? request?.quantity)} ${e(request?.unit)}</div><label class="field">Supplier name<input name="supplier_name" required maxlength="200"></label><label class="field">PAN / VAT<input name="supplier_pan" maxlength="50"></label><label class="field">Quotation reference<input name="quotation_reference" required maxlength="100"></label><label class="field">Quotation date<input name="quotation_date" type="date" value="${today}" required></label><label class="field">Quoted quantity<input name="quantity" type="number" min="0.001" max="${e(request?.approved_quantity ?? request?.quantity)}" step="0.001" value="${e(request?.approved_quantity ?? request?.quantity)}" required></label><label class="field">Unit rate<input name="unit_rate" type="number" min="0" step="0.01" required></label><label class="field">Tax rate (%)<input name="tax_rate" type="number" min="0" max="100" step="0.001" value="13" required></label><label class="field">Delivery lead time (days)<input name="delivery_days" type="number" min="0" step="1" required></label><label class="check-row wide"><input type="checkbox" name="technically_compliant" value="true"><span>Technical specification has been checked and is compliant.</span></label><label class="field wide">Commercial evaluation note<textarea name="commercial_note" rows="2" maxlength="2000"></textarea></label>`,
          'procurement/quotations',
          'Supplier quotation recorded',
        );
      }),
  );
  document.querySelectorAll('[data-recommend-quotation]').forEach(
    (button) =>
      (button.onclick = () => {
        const rfq = records.rfqs.find((row) => row.id === button.dataset.recommendQuotation),
          quotes = records.quotations.filter((quote) => quote.rfq_id === rfq.id);
        modal(
          `<form id="quotation-recommendation"><div class="modal-header"><div><h2>Compare and recommend supplier</h2><p>${e(rfq.rfq_no)} · Select a technically compliant quotation.</p></div><button type="button" data-close>×</button></div><div class="form-grid"><div class="wide quotation-comparison">${[
            ...quotes,
          ]
            .sort((a, b) => Number(a.total_amount) - Number(b.total_amount))
            .map(
              (quote) =>
                `<label class="quotation-choice ${quote.technically_compliant ? '' : 'quote-noncompliant'}"><input type="radio" name="quotation_id" value="${quote.id}" ${quote.technically_compliant ? 'required' : 'disabled'}><span><strong>${e(quote.supplier_name)} · ${cash(quote.total_amount)}</strong><small>${e(quote.quantity)} units at ${cash(quote.unit_rate)} · tax ${e(quote.tax_rate)}% · delivery ${e(quote.delivery_days)} days · ${quote.technically_compliant ? 'Technically compliant' : 'Non-compliant'}</small><small>${e(quote.commercial_note)}</small></span></label>`,
            )
            .join(
              '',
            )}</div><label class="field wide">Recommendation / exception reason<textarea name="note" rows="3" maxlength="1000"></textarea></label></div><p class="form-error"></p><div class="modal-footer"><button type="button" class="btn secondary" data-close>Cancel</button><button class="btn">Submit recommendation</button></div></form>`,
        );
        document.querySelector('#quotation-recommendation').onsubmit = async (event) => {
          event.preventDefault();
          event.submitter.disabled = true;
          try {
            await api('procurement/rfqs/' + rfq.id, 'PATCH', {
              action: 'recommend',
              ...Object.fromEntries(new FormData(event.target)),
            });
            close();
            await refresh();
            toast('Supplier recommendation sent for independent approval');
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
        const [id, action] = button.dataset.reviewRfq.split(':');
        open(
          action === 'approve' ? 'Approve supplier award' : 'Reject supplier award',
          `<input type="hidden" name="action" value="${action}"><label class="field wide">${action === 'approve' ? 'Approval note' : 'Rejection reason'}<textarea name="note" rows="3" maxlength="1000" ${action === 'reject' ? 'required' : ''}></textarea></label>`,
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
              ? `<div class="summary-note wide"><strong>Approved supplier award</strong><br>${e(awardedQuote.supplier_name)} · ${e(awardedQuote.quantity)} ${e(r.unit)} · ${cash(awardedQuote.unit_rate)} · ${e(awardedQuote.tax_rate)}% tax. Award values are locked into the PO.</div><input type="hidden" name="supplier_name" value="${e(awardedQuote.supplier_name)}"><input type="hidden" name="supplier_pan" value="${e(awardedQuote.supplier_pan)}"><input type="hidden" name="quantity" value="${e(awardedQuote.quantity)}"><input type="hidden" name="unit_rate" value="${e(awardedQuote.unit_rate)}"><input type="hidden" name="tax_rate" value="${e(awardedQuote.tax_rate)}">`
              : `<label class="field wide">Saved supplier<select name="saved_supplier_id"><option value="">Enter supplier manually</option>${(
                  records.suppliers || []
                )
                  .slice()
                  .sort((a, b) => a.name.localeCompare(b.name))
                  .map(
                    (s) =>
                      `<option value="${e(s.id)}">${e(s.name)}${s.pan ? ' · ' + e(s.pan) : ''}</option>`,
                  )
                  .join(
                    '',
                  )}</select><small>Select a supplier registered in Accounts → Parties to fill its name and PAN / VAT.</small></label><label class="field">Supplier name<input name="supplier_name" required></label><label class="field">Supplier PAN / VAT<input name="supplier_pan"></label><label class="field">Order quantity<input name="quantity" type="number" min="0.001" max="${r.approved_quantity ?? r.quantity}" step="0.001" value="${r.approved_quantity ?? r.quantity}" required></label><label class="field">Unit rate (NPR)<input name="unit_rate" type="number" min="0" step="0.01" required></label><label class="field">Tax rate (%)<input name="tax_rate" type="number" min="0" step="0.001" value="13"></label>`
          }<label class="field wide">Delivery and payment terms<textarea name="terms" rows="3">${e(awardedRfq?.terms || '')}</textarea></label>`,
          'procurement/purchase-orders',
          'Purchase order issued',
        );
        const form = document.querySelector('#procurement-form');
        if (!form.elements.saved_supplier_id) return;
        form.elements.saved_supplier_id.onchange = () => {
          const supplier = (records.suppliers || []).find(
            (s) => s.id === form.elements.saved_supplier_id.value,
          );
          form.elements.supplier_name.value = supplier?.name || '';
          form.elements.supplier_pan.value = supplier?.pan || '';
          form.elements.supplier_name.readOnly = !!supplier;
          form.elements.supplier_pan.readOnly = !!supplier;
        };
      }),
  );
  document.querySelectorAll('[data-receive-po]').forEach(
    (b) =>
      (b.onclick = () => {
        const o = records.purchase_orders.find((x) => x.id === b.dataset.receivePo),
          prior = (records.goods_receipts || [])
            .filter((g) => g.purchase_order_id === o.id)
            .reduce((n, g) => n + Number(g.accepted_quantity), 0),
          outstanding = Math.max(
            0,
            Math.round((Number(o.quantity) - prior - Number(o.cancelled_quantity || 0)) * 1000) /
              1000,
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
          `<input type="hidden" name="purchase_order_id" value="${o.id}"><div class="summary-note wide"><strong>${e(request?.item_description)}</strong><br>PO quantity: ${e(o.quantity)} ${e(request?.unit)} · Already accepted: ${e(prior)}<br><strong>Outstanding before this delivery: ${e(outstanding)} ${e(request?.unit)}</strong><br>Enter the quantity actually delivered; the original PO quantity stays unchanged.</div><label class="field">Purchase order<input value="${e(o.po_no)} · ${e(o.supplier_name)}" disabled></label><label class="field">Stock item<select name="material_id" required><option value="">Select stock item</option><option value="new">+ Create new stock item at this site</option>${available.map((m) => `<option value="${m.id}">${e(m.name)} · ${e(m.stock)} ${e(m.unit)}</option>`).join('')}</select></label><label class="field" data-new-stock-field hidden>New stock item name<input name="new_material_name" value="${e(request?.item_description)}" maxlength="200"><small>Unit: ${e(request?.unit)} · from approved order</small></label><label class="field" data-new-stock-field hidden>Material category<select name="new_material_category"><option>Other</option><option>Cement</option><option>Steel</option><option>Aggregate</option><option>Electrical</option><option>Plumbing</option><option>Finishing</option></select></label><label class="field">GRN number<input name="grn_no" required></label><label class="field">Receipt date<input name="receipt_date" type="date" value="${today}" required></label><label class="field">Supplier challan<input name="challan_no"></label><label class="field">Quantity delivered now<input name="received_quantity" type="number" min="0.001" step="0.001" value="${outstanding}" required></label><label class="field">Accepted into stock<input name="accepted_quantity" type="number" min="0" max="${outstanding}" step="0.001" value="${outstanding}" required></label><label class="field">Rejected quantity<input name="rejected_quantity" type="number" min="0" step="0.001" value="0" required></label><div class="summary-note wide" id="delivery-balance" aria-live="polite"></div><label class="field" data-balance-field>Remaining quantity<select name="remaining_action"><option value="Pending">Supplier will deliver later</option><option value="Cancel">Cancel undelivered balance / out of stock</option></select></label><label class="field" data-balance-field>Expected next delivery (optional)<input name="expected_delivery_date" type="date"></label><label class="field wide" data-balance-field>Remarks for remaining quantity<textarea name="remaining_note" maxlength="1000" placeholder="Reason for short delivery, supplier commitment or cancellation reason"></textarea></label><label class="field">Store / yard<input name="store_location"></label><label class="field wide">Inspection note<textarea name="inspection_note" rows="3"></textarea></label>`,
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
  return `<section class="card"><div class="card-head"><div><h2>Store requests for site work</h2><p>Request existing store stock for an activity. The storekeeper records each handover; requesting does not reduce stock.</p></div>${records.can_request_store ? '<button class="btn" id="new-store-request">+ Request stock for work</button>' : ''}</div><div class="summary-note">Purchase requests bring material into the store. These requests authorize the storekeeper to hand available material to a named work team. Office, yard and site locations are shown against each stock item.</div><div class="table-wrap"><table><thead><tr>${['Request / project', 'Material / store', 'Requested / issued / balance', 'Work / recipient', 'Status / requester', 'Actions'].map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${
    requests
      .slice()
      .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
      .map((r) => {
        const m = materials.find((m) => m.id === r.material_id),
          issued = issues
            .filter((t) => t.store_request_id === r.id)
            .reduce((n, t) => n + Number(t.quantity), 0),
          open = ['Pending', 'Partially issued'].includes(r.status);
        return `<tr><td><strong>${e(r.request_no)}</strong><small>${e(name(r.project_id))} · Required ${d(r.required_date)}</small></td><td>${e(m?.name)}<small>${e(m?.store_location || 'Store')} · Available ${e(m?.stock)} ${e(m?.unit)}</small></td><td>${e(r.quantity)} ${e(m?.unit)}<small>${issued} issued · ${Math.max(0, Number(r.quantity) - issued)} ${open ? 'remaining' : 'unissued (closed)'}</small></td><td>${e(r.purpose)}<small>Receive: ${e(r.recipient)}</small></td><td>${badge(r.status)}<small>Requested by ${e(r.requested_by_name)}</small></td><td><button class="linkbutton" data-store-history="${r.id}">View handovers</button>${open && records.can_issue_store && (user?.role === 'director' || r.requested_by !== user?.id) ? `<button class="btn secondary" data-store-issue="${r.id}">Issue to work team</button><button class="linkbutton" data-store-close="${r.id}:reject">Decline / close balance</button>` : ''}${open && (r.requested_by === user?.id || user?.role === 'director') ? `<button class="linkbutton" data-store-close="${r.id}:cancel">Cancel balance</button>` : ''}</td></tr>`;
      })
      .join('') ||
    '<tr><td colspan="6" class="empty">No requests for using store stock yet.</td></tr>'
  }</tbody></table></div></section>`;
}
