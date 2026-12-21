import { escapeHtml as e, formatQuantity, shortDate } from './ui-utils.js';

export const purposeOptions = [
  'Unclassified',
  'Company work',
  'Travel',
  'Client work',
  'Supplier work',
];
const direction = { 'Client work': 'Sale', 'Supplier work': 'Purchase' };

export function equipmentBillingPanel({ logs, projects, canLog, canDraft }) {
  const choices = logs.filter((row) => row.work_purpose && row.work_purpose !== 'Unclassified');
  return `<section class="equipment-detail-section" data-equipment-work>
    <h3>Work billing</h3>
    <p>Log site work hours separately from travel and idle meter time. Accounts uses approved site work hours for client invoices and supplier bills.</p>
    <div class="actions">
      ${canLog ? '<button type="button" class="btn secondary" data-log-work>Add work or travel log</button>' : ''}
      ${canDraft ? '<button type="button" class="btn" data-draft-equipment-work disabled>Prepare bill</button>' : ''}
      <span data-selected-work role="status"></span>
    </div>
    ${
      choices.length
        ? `<div class="table-wrap" data-no-pagination="true"><table>
      <thead><tr>${canDraft ? '<th>Select</th>' : ''}<th>Date / reference</th><th>Location</th><th>Purpose</th><th>Site work hours</th><th>Status</th></tr></thead>
      <tbody>${choices
        .map((row) => {
          const project = projects.find((item) => item.id === row.project_id);
          const selectable =
            direction[row.work_purpose] &&
            row.approval_status === 'Approved' &&
            !row.work_bill_status &&
            project &&
            Number(row.work_hours) > 0;
          return `<tr>${
            canDraft
              ? `<td>${
                  selectable
                    ? `<input type="checkbox" data-work-select value="${e(row.id)}" aria-label="Select work log ${e(row.reference)}">`
                    : '—'
                }</td>`
              : ''
          }
          <td>${e(shortDate(row.log_date))}<small>${e(row.reference)}</small></td>
          <td>${e(row.project_id === null ? 'Head Office' : project?.name || 'Project')}</td><td>${e(row.work_purpose)}</td>
          <td>${row.work_hours == null ? '—' : formatQuantity(row.work_hours, 3) + ' hr'}</td>
          <td>${e(
            row.work_bill_status === 'Draft'
              ? 'On draft bill'
              : row.work_bill_status === 'Posted'
                ? 'Billed'
                : row.approval_status || 'Approved',
          )}</td></tr>`;
        })
        .join('')}</tbody>
    </table></div>`
        : '<p class="accounts-note">No work or travel logs with a billing purpose have been recorded.</p>'
    }
  </section>`;
}

export function bindEquipmentBillingPanel(root, { logs, vehicle, onLog, onDraft }) {
  root.querySelector('[data-log-work]')?.addEventListener('click', onLog);
  const button = root.querySelector('[data-draft-equipment-work]');
  if (!button) return;
  const boxes = [...root.querySelectorAll('[data-work-select]')];
  const status = root.querySelector('[data-selected-work]');
  const byId = new Map(logs.map((log) => [log.id, log]));
  function selection() {
    const chosen = boxes.filter((box) => box.checked).map((box) => byId.get(box.value));
    const first = chosen[0];
    const hours =
      chosen.reduce((total, row) => total + Math.round(Number(row.work_hours) * 1000), 0) / 1000;
    return { chosen, first, hours };
  }
  function renderSelection() {
    const { chosen, first, hours } = selection();
    for (const box of boxes) {
      const row = byId.get(box.value);
      box.disabled = Boolean(
        first &&
        (first.project_id !== row.project_id ||
          first.work_purpose !== row.work_purpose ||
          (chosen.length >= 100 && !box.checked)),
      );
    }
    button.disabled = !chosen.length;
    button.textContent =
      first?.work_purpose === 'Client work'
        ? 'Prepare client invoice'
        : first?.work_purpose === 'Supplier work'
          ? 'Prepare supplier bill'
          : 'Prepare bill';
    status.textContent = first ? formatQuantity(hours, 3) + ' approved hours selected' : '';
  }
  root.addEventListener('change', renderSelection);
  button.onclick = () => {
    const { chosen, first, hours } = selection();
    if (!first) return;
    onDraft({
      ids: chosen.map((row) => row.id),
      type: direction[first.work_purpose],
      projectId: first.project_id,
      quantity: String(hours),
      rate: vehicle.rental_basis === 'Hourly' ? vehicle.rental_rate : undefined,
      description: [vehicle.name, vehicle.registration, 'Approved on-site work']
        .join(' · ')
        .slice(0, 300),
      notes: ('Equipment work logs: ' + chosen.map((row) => row.reference).join(', ')).slice(
        0,
        2000,
      ),
    });
  };
}
