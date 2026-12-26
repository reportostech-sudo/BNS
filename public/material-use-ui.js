import { formatQuantity, statusBadge } from './ui-utils.js';

const e = (v) =>
    String(v ?? '').replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
    ),
  q = (value) => formatQuantity(value ?? 0),
  day = (v) => String(v || '').slice(0, 10),
  today = () => new Date(Date.now() + 20700000).toISOString().slice(0, 10);
let selectedProject = '';
export function selectMaterialUseProject(projectId) {
  selectedProject = projectId;
}
export async function loadMaterialUse(context) {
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
  if (!projects.length) {
    root.innerHTML = '<p>No assigned projects.</p>';
    return;
  }
  if (!projectId && !projects.some((p) => p.id === selectedProject))
    selectedProject = projects[0].id;
  const project = projectId || selectedProject,
    path = 'projects/' + encodeURIComponent(project) + '/material-use';
  try {
    const data = await api(path);
    if (!root.isConnected || (!projectId && selectedProject !== project)) return;
    const table = (headers, rows) =>
      `<div class="table-wrap"><table><thead><tr>${headers.map((h) => `<th>${e(h)}</th>`).join('')}</tr></thead><tbody>${rows.join('') || `<tr><td colspan="${headers.length}">No records.</td></tr>`}</tbody></table></div>`;
    const eventTable = (events) =>
      table(
        [
          'Date / reference',
          'Issue / material',
          'Type / quantity',
          'Status / work package',
          'Notes / recorded by',
          'Review / correction',
        ],
        events
          .sort(
            (a, b) =>
              new Date(b.reviewed_at || b.created_at) - new Date(a.reviewed_at || a.created_at),
          )
          .map((v) => {
            const i = data.issues.find((i) => i.id === v.issue_id),
              p = data.packages.find((p) => p.id === v.cost_code_id);
            return `<tr data-record-id="${e(v.id)}"><td>${e(day(v.event_date))}<br><small>${e(v.reference)}</small></td><td>${e(i?.reference)}<br>${e(i?.material_name)}</td><td>${e(v.type)}<br>${q(v.quantity)} ${e(i?.unit)}</td><td>${statusBadge(v.status, true)}${p ? '<br>' + e(p.code + ' · ' + p.name) : ''}</td><td>${e(v.note)}<br><small>${e(v.created_by_name)}${v.reviewed_by_name ? ' · Reviewed by ' + e(v.reviewed_by_name) : ''}</small>${v.review_note ? '<br>' + e(v.review_note) : ''}</td><td>${v.can_review ? `<button class="btn" data-use-action="approve:${e(v.id)}">Approve</button> <button class="linkbutton" data-use-action="reject:${e(v.id)}">Reject</button>` : ''}${v.can_cancel ? `<button class="linkbutton" data-use-action="cancel:${e(v.id)}">Cancel submission</button>` : ''}${v.can_reverse ? `<button class="linkbutton" data-use-action="reverse:${e(v.id)}">Reverse / correct</button>` : ''}</td></tr>`;
          }),
      );
    root.innerHTML = `<section class="card"><div class="card-head"><div><h2>Site use & returns</h2><p>Issued stock remains accountable to the receiving team.</p></div>${projectId ? '' : `<label class="field">Project<select id="use-project">${projects.map((p) => `<option value="${e(p.id)}" ${p.id === project ? 'selected' : ''}>${e(p.name)}</option>`).join('')}</select></label>`}</div><div style="padding:0 20px 20px"><p class="accounts-note">Issuing material reduces the store balance. Record consumption and waste against the original issue, without deducting store stock a second time. Consumption, waste and returns reserve the reported quantity while awaiting review. Approval adds physically returned material back to available store stock.</p>${!data.enabled ? '<p class="summary-note">Recording site use requires PostgreSQL.</p>' : ''}${data.legacy_returns ? `<p class="summary-note">${data.legacy_returns} earlier unlinked return(s) remain in the stock ledger. Legacy issue balances must be reconciled to physically counted team stock before new use or returns. Legacy accounted quantities are unclassified; they are not asserted to be consumed or wasted.</p>` : ''}${table(
      [
        'Issue / date',
        'Material / team',
        'Issued',
        'Consumption',
        'Waste',
        'Returns',
        'Legacy accounted',
        'Team stock to account for',
        'Action',
      ],
      data.issues.map(
        (i) =>
          `<tr><td>${e(i.reference)}<br><small>${e(day(i.transaction_date))}</small></td><td>${e(i.material_name)} · ${e(i.unit)}<br>${e(i.party || 'Legacy recipient not recorded')}</td><td>${q(i.issued)}</td>${[
            [i.consumed, i.pending_consumption],
            [i.approved_waste, i.pending_waste],
            [i.returned, i.pending_return],
          ]
            .map(
              ([recorded, pending]) =>
                `<td><strong>${q(recorded)} recorded</strong>${Number(pending) > 0 ? `<small>${q(pending)} awaiting review</small>` : ''}</td>`,
            )
            .join(
              '',
            )}<td>${q(i.legacy_accounted)}</td><td>${i.tracked ? q(i.held) : 'Legacy: not reconciled'}</td><td>${i.tracked && (data.can_record || data.can_return) && Number(i.held) > 0 ? `<button class="btn" data-use-issue="${e(i.id)}">Record use / return</button>` : ''}${i.can_baseline ? `<button class="linkbutton" data-use-baseline="${e(i.id)}">Reconcile opening</button>` : ''}</td></tr>`,
      ),
    )}<h3 class="material-work-heading">Awaiting review</h3>${eventTable(data.events.filter((event) => event.status === 'Pending'))}
    <details class="material-work-history"><summary>Reviewed use, waste and returns</summary>${eventTable(data.events.filter((event) => event.status !== 'Pending'))}</details><details><summary>Review and correction activity</summary>${table(
      ['When', 'Action', 'User', 'Note'],
      data.history
        .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
        .map(
          (v) =>
            `<tr><td>${e(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kathmandu', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(v.created_at)))}</td><td>${e(v.action)} · ${e(v.status)}</td><td>${e(v.actor_name)}</td><td>${e(v.note)}</td></tr>`,
        ),
    )}</details><p class="accounts-note">Quantities use each item’s existing unit; units are never added together. This does not post financial expenses or calculate inventory valuation. Use Project stock transfers for dispatch and destination-confirmed receipts.</p></div></section>`;
    enhanceDataTables?.({ root, csrf, company, page: 'Site material use', toast });
    root.querySelector('#use-project')?.addEventListener('change', (event) => {
      selectedProject = event.target.value;
      loadMaterialUse(context);
    });
    const form = (title, body, save) => {
      modal(
        `<form id="material-use-form"><div class="modal-header"><h2>${e(title)}</h2><button type="button" data-close>×</button></div><div class="form-grid">${body}</div><p class="form-error" role="alert"></p><div class="modal-footer"><button type="button" class="btn secondary" data-close>Cancel</button><button class="btn">Save</button></div></form>`,
      );
      const f = document.querySelector('#material-use-form');
      f.onsubmit = async (event) => {
        event.preventDefault();
        event.submitter.disabled = true;
        try {
          const submitted = await save(f, Object.fromEntries(new FormData(f)));
          close();
          if (submitted?.offline_queued) return;
          await refresh();
        } catch (error) {
          f.querySelector('.form-error').textContent = error.message;
          event.submitter.disabled = false;
        }
      };
    };
    root.querySelectorAll('[data-use-issue]').forEach(
      (button) =>
        (button.onclick = () => {
          const i = data.issues.find((i) => i.id === button.dataset.useIssue),
            types = [
              ...(data.can_record ? ['Consumed', 'Waste'] : []),
              ...(data.can_return ? ['Returned'] : []),
            ];
          form(
            'Record issued material use',
            `<p class="wide">${e(i.material_name)} · ${e(i.reference)}<br>${e(i.party)} · Unaccounted quantity held: <b>${q(i.held)} ${e(i.unit)}</b></p><label class="field">Record type<select name="type">${types.map((t) => `<option>${t}</option>`).join('')}</select></label><label class="field">Quantity<input type="number" name="quantity" min="0.000001" max="${e(i.held)}" step="0.000001" required></label><label class="field">Use / return date<input type="date" name="event_date" min="${e(day(i.transaction_date))}" max="${today()}" value="${today()}" required></label><label class="field">Reference<input name="reference" value="USE-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}" maxlength="100" required></label><label class="field wide">Work package (optional)<select name="cost_code_id"><option value="">Not allocated</option>${data.packages.map((p) => `<option value="${e(p.id)}">${e(p.code + ' · ' + p.name)}</option>`).join('')}</select></label><label class="field wide">Work location, purpose / reason<textarea name="note" maxlength="1000" required></textarea></label><p class="accounts-note wide">An authorised reviewer must approve each submission. Submit a return once the storekeeper has physically received it. Approval adds that quantity to available store stock.</p>`,
            async (f, body) => {
              const result = await api(path, 'POST', { ...body, action: 'record', issue_id: i.id });
              if (result.offline_queued) return result;
              toast(result.replayed ? 'Existing use record recovered' : 'Submitted for review');
            },
          );
        }),
    );
    root.querySelectorAll('[data-use-baseline]').forEach(
      (button) =>
        (button.onclick = () => {
          const i = data.issues.find((i) => i.id === button.dataset.useBaseline);
          form(
            'Reconcile legacy issued stock',
            `<p class="wide">${e(i.reference)} · ${q(i.issued)} ${e(i.unit)} issued to ${e(i.party || 'the site team')}.</p><label class="field">Physically counted quantity still held by team<input type="number" name="held" min="0" max="${e(i.issued)}" step="0.000001" required></label><label class="field wide">Reconciliation evidence / explanation<textarea name="note" maxlength="1000" required></textarea></label><label class="check-row wide"><input type="checkbox" name="confirmed" required>I reconciled prior use and returns and checked the quantity physically held by the team.</label><p class="accounts-note wide">The rest is marked Legacy accounted without classifying it as consumption or waste. Existing store balances and old return records are unchanged. Do not create another issue for this old stock.</p>`,
            async (f, body) => {
              await api(path, 'POST', {
                ...body,
                action: 'baseline',
                issue_id: i.id,
                confirmed: f.elements.confirmed.checked,
              });
              toast('Legacy opening balance reconciled');
            },
          );
        }),
    );
    root.querySelectorAll('[data-use-action]').forEach(
      (button) =>
        (button.onclick = () => {
          const [action, id] = button.dataset.useAction.split(':'),
            v = data.events.find((v) => v.id === id);
          form(
            action === 'reverse'
              ? 'Reverse material use record'
              : action === 'approve'
                ? 'Approve material use'
                : action === 'reject'
                  ? 'Reject material use'
                  : 'Cancel material use submission',
            `<p class="wide">${e(v.type)} · ${q(v.quantity)} · ${e(v.reference)}<br>${e(v.note)}</p><label class="field wide">Review / correction reason<textarea name="note" maxlength="1000" required></textarea></label>${v.type === 'Returned' && action === 'approve' ? '<p class="accounts-note wide">Approval adds this quantity to available store stock.</p>' : ''}${v.type === 'Returned' && action === 'reverse' ? '<p class="accounts-note wide">Reversing this return deducts its quantity from store stock and requires enough stock to remain available.</p>' : ''}`,
            async (f, body) => {
              await api(path, 'POST', { ...body, action, event_id: id, version: v.version });
              toast('Material use review saved');
            },
          );
        }),
    );
  } catch (error) {
    if (root.isConnected) root.innerHTML = `<p class="form-error">${e(error.message)}</p>`;
  }
}
