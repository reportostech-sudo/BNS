import { formatQuantity } from './ui-utils.js';

const e = (v) =>
    String(v ?? '').replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
    ),
  today = () => new Date(Date.now() + 20700000).toISOString().slice(0, 10),
  q = (value) => formatQuantity(value ?? 0),
  norm = (v) =>
    String(v || '')
      .trim()
      .toLowerCase();
const submissionId = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const h = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return [h.slice(0, 8), h.slice(8, 12), h.slice(12, 16), h.slice(16, 20), h.slice(20)].join('-');
};
export async function loadMaterialTransfers(context) {
  const {
    root,
    projects,
    projectId,
    api,
    modal,
    close,
    refresh,
    toast,
    enhanceDataTables,
    csrf,
    company,
  } = context;
  if (!root) return;
  try {
    const data = await api('material-transfers');
    if (!root.isConnected) return;
    if (projectId) {
      data.transfers = data.transfers.filter(
        (transfer) =>
          transfer.source_project_id === projectId || transfer.destination_project_id === projectId,
      );
      const visible = new Set(data.transfers.map((transfer) => transfer.id));
      for (const key of ['events', 'corrections', 'losses'])
        data[key] = data[key].filter((row) => visible.has(row.transfer_id));
    }

    const name = (id) => data.projects.find((p) => p.id === id)?.name || 'Project',
      options = (items) =>
        items
          .map(
            (i) =>
              `<option value="${e(i.id)}" ${i.id === projectId ? 'selected' : ''}>${e(i.label ?? i.name)}</option>`,
          )
          .join(''),
      table = (headers, rows) =>
        `<div class="table-wrap"><table><thead><tr>${headers.map((h) => `<th>${e(h)}</th>`).join('')}</tr></thead><tbody>${rows.join('') || `<tr><td colspan="${headers.length}">No transfers.</td></tr>`}</tbody></table></div>`;
    root.innerHTML = `<section class="card"><div class="card-head"><div><h2>Project stock transfers</h2></div><button class="btn" id="dispatch-material">Dispatch stock</button></div><div style="padding:0 20px 20px"><p class="accounts-note">Dispatch deducts source stock. Only confirmed receipts add destination stock.</p>${table(
      [
        'Reference / date',
        'Route / material',
        'Dispatched',
        'Received',
        'Returned / lost',
        'In transit / reserved loss',
        'Actions',
      ],
      data.transfers.map(
        (t) =>
          `<tr><td>${e(t.reference)}<br>${e(String(t.dispatch_date).slice(0, 10))}</td><td>${e(name(t.source_project_id))} → ${e(name(t.destination_project_id))}<br>${e(t.material_name)} · ${e(t.specification)}</td><td>${q(t.quantity)} ${e(t.unit)}</td><td>${q(t.received)}</td><td>${q(t.returned)} / ${q(t.lost)}</td><td>${q(t.in_transit)} ${e(t.unit)}<br><small>${q(t.pending_loss)} awaiting loss review</small></td><td>${t.can_receive && Number(t.remaining) > 0 ? `<button class="linkbutton" data-transfer-receive="${e(t.id)}">Confirm receipt</button>` : ''}${Number(t.remaining) > 0 ? `${t.can_return ? `<button class="linkbutton" data-transfer-return="${e(t.id)}">Confirm return to source</button>` : ''}<button class="linkbutton" data-transfer-loss="${e(t.id)}">Report loss</button>` : ''}<button class="linkbutton" data-transfer-note="${e(t.id)}">History / note</button></td></tr>`,
      ),
    )}<details><summary>Correct a receipt, return or approved loss</summary><p class="accounts-note">An approved correction deducts the original receipt or return from its store and reopens the quantity in transit.</p>${table(
      ['Transfer / event', 'Quantity / recorded by', 'Correction'],
      data.events
        .filter((v) => ['Received', 'Returned', 'Loss approved'].includes(v.action))
        .map(
          (v) =>
            `<tr><td>${e(data.transfers.find((t) => t.id === v.transfer_id)?.reference)}<br>${e(v.action)} · ${e(String(v.event_date).slice(0, 10))}</td><td>${q(v.quantity)} ${e(data.transfers.find((t) => t.id === v.transfer_id)?.unit)}<br>${e(v.actor_name)}</td><td>${v.can_correct ? `<button class="linkbutton" data-request-correction="${e(v.id)}">Request correction</button>` : 'Check correction history / project access'}</td></tr>`,
        ),
    )}</details><h3>Correction requests</h3>${table(
      ['Transfer / original event', 'Quantity / status', 'Request / review', 'Actions'],
      data.corrections.map(
        (c) =>
          `<tr data-record-id="${e(c.id)}"><td>${e(data.transfers.find((t) => t.id === c.transfer_id)?.reference)}<br>${e(data.events.find((v) => v.id === c.event_id)?.action)}</td><td>${q(c.quantity)} ${e(data.transfers.find((t) => t.id === c.transfer_id)?.unit)}<br>${e(c.status)}</td><td>${e(c.created_by_name)} · ${e(c.note)}<br>${e(c.reviewed_by_name || '')} · ${e(c.review_note || '')}</td><td>${c.can_review ? `<button class="linkbutton" data-correction-review="approve_correction:${e(c.id)}">Approve reversal</button><button class="linkbutton" data-correction-review="reject_correction:${e(c.id)}">Reject</button>` : ''}${c.can_cancel ? `<button class="linkbutton" data-correction-review="cancel_correction:${e(c.id)}">Cancel request</button>` : ''}</td></tr>`,
      ),
    )}<h3>Loss requests</h3>${table(
      ['Loss request', 'Quantity / status', 'Reported by / review', 'Actions'],
      data.losses.map(
        (l) =>
          `<tr data-record-id="${e(l.id)}"><td>${e(data.transfers.find((t) => t.id === l.transfer_id)?.reference)}<br>${e(l.note)}</td><td>${q(l.quantity)} ${e(data.transfers.find((t) => t.id === l.transfer_id)?.unit)}<br>${e(l.status)}</td><td>${e(l.created_by_name)}${l.reviewed_by_name ? '<br>Reviewed by ' + e(l.reviewed_by_name) : ''}<br>${e(l.review_note || '')}</td><td>${l.can_review ? `<button class="linkbutton" data-loss-review="approve_loss:${e(l.id)}">Approve loss</button><button class="linkbutton" data-loss-review="reject_loss:${e(l.id)}">Reject</button>` : ''}${l.can_cancel ? `<button class="linkbutton" data-loss-review="cancel_loss:${e(l.id)}">Cancel request</button>` : ''}</td></tr>`,
      ),
    )}<p class="accounts-note">Earlier manual transfers are retained in the stock ledger. This workflow records quantities; it does not post a purchase or financial expense. Returns credit only undelivered quantities physically received back at source. Approved losses close quantities without adding store stock or posting an expense. Already received stock must use a new reverse-direction transfer.</p></div></section>`;
    enhanceDataTables?.({ root, csrf, company, page: 'Material transfers', toast });
    const form = (title, fields, save) => {
      modal(
        `<form id="transfer-form"><div class="modal-header"><h2>${e(title)}</h2><button type="button" data-close>×</button></div><div class="form-grid">${fields}<label class="field">Date<input type="date" name="event_date" value="${today()}" max="${today()}" required></label><label class="field wide">Delivery / discrepancy notes<textarea name="note" maxlength="1000" required></textarea></label></div><p class="form-error" role="alert"></p><div class="modal-footer"><button type="button" class="btn secondary" data-close>Cancel</button><button class="btn">Save</button></div></form>`,
      );
      const f = document.querySelector('#transfer-form'),
        request_id = submissionId();
      f.onsubmit = async (ev) => {
        ev.preventDefault();
        ev.submitter.disabled = true;
        try {
          await save({ ...Object.fromEntries(new FormData(f)), request_id });
          close();
          await refresh();
          toast('Transfer record saved');
        } catch (error) {
          f.querySelector('.form-error').textContent = error.message;
          ev.submitter.disabled = false;
        }
      };
      return f;
    };
    root.querySelector('#dispatch-material').onclick = () => {
      const f = form(
        'Dispatch material to another project',
        `<label class="field">Source project<select name="source_project">${options(projects)}</select></label><label class="field">Source material<select name="material_id" required></select></label><label class="field">Destination project<select name="destination_project_id" required></select></label><label class="field">Quantity<input type="number" name="quantity" min="0.000001" step="0.000001" required></label><label class="field">Dispatch / challan reference<input name="reference" maxlength="100" required></label>`,
        (body) => {
          delete body.source_project;
          return api('material-transfers', 'POST', { ...body, action: 'dispatch' });
        },
      );
      const update = () => {
        f.elements.material_id.innerHTML = options(
          data.materials
            .filter((m) => m.project_id === f.elements.source_project.value)
            .map((m) => ({
              ...m,
              label: m.name + ' · ' + m.unit + ' · ' + (m.specification || ''),
            })),
        );
        f.elements.destination_project_id.innerHTML = options(
          data.projects.filter((p) => p.id !== f.elements.source_project.value),
        );
      };
      f.elements.source_project.onchange = update;
      update();
    };
    root.querySelectorAll('[data-transfer-receive]').forEach(
      (b) =>
        (b.onclick = () => {
          const t = data.transfers.find((t) => t.id === b.dataset.transferReceive),
            matches = data.materials.filter(
              (m) =>
                m.project_id === t.destination_project_id &&
                norm(m.name) === norm(t.material_name) &&
                norm(m.unit) === norm(t.unit) &&
                norm(m.specification) === norm(t.specification),
            );
          form(
            'Confirm physical receipt',
            `<p class="wide">${e(t.reference)} · ${e(t.material_name)}<br>Remaining in transit: ${q(t.remaining)} ${e(t.unit)}</p><label class="field">Destination stock item<select name="material_id" required><option value="">Select matching item</option>${options(matches)}</select></label>${!matches.length ? '<p class="wide">Add an active destination stock item with the same material name, unit and specification first.</p>' : ''}<label class="field">Quantity physically received<input type="number" name="quantity" min="0.000001" max="${e(t.remaining)}" step="0.000001" required></label>`,
            (body) =>
              api('material-transfers', 'POST', {
                ...body,
                action: 'receive',
                transfer_id: t.id,
                version: t.version,
              }),
          );
        }),
    );
    root.querySelectorAll('[data-transfer-return],[data-transfer-loss]').forEach(
      (b) =>
        (b.onclick = () => {
          const returning = !!b.dataset.transferReturn,
            t = data.transfers.find(
              (t) => t.id === (b.dataset.transferReturn || b.dataset.transferLoss),
            );
          form(
            returning ? 'Confirm physical return at source' : 'Report in-transit loss',
            `<p class="wide">${e(t.reference)} · ${e(t.material_name)}<br>Unreserved quantity: ${q(t.remaining)} ${e(t.unit)}</p><label class="field">Quantity<input type="number" name="quantity" min="0.000001" max="${e(t.remaining)}" step="0.000001" required></label><p class="accounts-note wide">${returning ? 'Confirm only stock physically received back at the source store.' : 'Explain the shortage, damage and supporting delivery references. Another authorised user at the source must approve the loss. Pending quantities are reserved.'}</p>`,
            (body) =>
              api('material-transfers', 'POST', {
                ...body,
                action: returning ? 'return' : 'request_loss',
                transfer_id: t.id,
                version: t.version,
              }),
          );
        }),
    );
    root.querySelectorAll('[data-loss-review]').forEach(
      (b) =>
        (b.onclick = () => {
          const [action, id] = b.dataset.lossReview.split(':'),
            loss = data.losses.find((l) => l.id === id),
            t = data.transfers.find((t) => t.id === loss.transfer_id);
          form(
            action === 'approve_loss'
              ? 'Approve in-transit loss'
              : action === 'reject_loss'
                ? 'Reject loss request'
                : 'Cancel loss request',
            `<p class="wide">${e(t.reference)} · ${q(loss.quantity)} ${e(t.unit)}<br>${e(loss.note)}</p><p class="accounts-note wide">Approval records a quantity loss without posting a financial expense. Rejection or cancellation releases the reserved quantity for delivery or physical return.</p>`,
            (body) =>
              api('material-transfers', 'POST', {
                ...body,
                action,
                loss_id: id,
                transfer_id: t.id,
                version: t.version,
              }),
          );
        }),
    );
    root.querySelectorAll('[data-request-correction]').forEach(
      (b) =>
        (b.onclick = () => {
          const v = data.events.find((v) => v.id === b.dataset.requestCorrection),
            t = data.transfers.find((t) => t.id === v.transfer_id);
          form(
            'Request full event correction',
            `<p class="wide">${e(t.reference)} · ${e(v.action)} · ${q(v.quantity)} ${e(t.unit)}<br>Original record: ${e(v.actor_name)} · ${e(v.note)}</p><p class="accounts-note wide">Explain what was wrong and the physical stock checks performed. This requests reversal of the whole event. Stock stays unchanged until approval.</p>`,
            (body) =>
              api('material-transfers', 'POST', {
                ...body,
                action: 'request_correction',
                event_id: v.id,
                transfer_id: t.id,
                version: t.version,
              }),
          );
        }),
    );
    root.querySelectorAll('[data-correction-review]').forEach(
      (b) =>
        (b.onclick = () => {
          const [action, id] = b.dataset.correctionReview.split(':'),
            c = data.corrections.find((c) => c.id === id),
            t = data.transfers.find((t) => t.id === c.transfer_id);
          form(
            action === 'approve_correction'
              ? 'Approve event reversal'
              : action === 'reject_correction'
                ? 'Reject correction'
                : 'Cancel correction request',
            `<p class="wide">${e(t.reference)} · ${q(c.quantity)} ${e(t.unit)}<br>${e(c.created_by_name)} · ${e(c.note)}</p><p class="accounts-note wide">Approval reverses the full original event and reopens its quantity in transit. Receipt and return reversal requires enough available store stock. Record corrected details as a new event after approval. No financial expense is posted.</p>`,
            (body) =>
              api('material-transfers', 'POST', {
                ...body,
                action,
                correction_id: id,
                transfer_id: t.id,
                version: t.version,
              }),
          );
        }),
    );
    root.querySelectorAll('[data-transfer-note]').forEach(
      (b) =>
        (b.onclick = () => {
          const t = data.transfers.find((t) => t.id === b.dataset.transferNote);
          form(
            'Transfer history / follow-up',
            `<div class="wide">${table(
              ['When / user', 'Action / quantity', 'Note'],
              data.events
                .filter((v) => v.transfer_id === t.id)
                .map(
                  (v) =>
                    `<tr><td>${e(String(v.event_date).slice(0, 10))}<br>${e(v.actor_name)}</td><td>${e(v.action)} · ${q(v.quantity)} ${e(t.unit)}</td><td>${e(v.note)}</td></tr>`,
                ),
            )}</div>`,
            (body) =>
              api('material-transfers', 'POST', {
                ...body,
                action: 'note',
                transfer_id: t.id,
                version: t.version,
              }),
          );
        }),
    );
  } catch (error) {
    if (root.isConnected) root.innerHTML = `<p class="form-error">${e(error.message)}</p>`;
  }
}
