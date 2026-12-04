const esc = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (character) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character],
  );
export const reminderAge = (item) =>
  item.waiting_hours == null
    ? 'Submission time not recorded'
    : item.waiting_hours < 24
      ? 'Waiting ' + item.waiting_hours + ' hours'
      : 'Waiting ' + Math.floor(item.waiting_hours / 24) + ' days';

export async function openApprovalReminders(context) {
  const { api, modal, close, onOpen, toast, onChanged } = context;
  if (document.querySelector('#modal-root .modal'))
    return toast('Close the current form before opening reminders.');
  modal(
    '<div class="modal-header"><h2>Approval reminders</h2><button type="button" data-close aria-label="Close reminders">×</button></div><div class="workspace-search-body" id="approval-reminders-loading"><p role="status">Loading pending reviews…</p></div>',
  );
  const loading = document.querySelector('#approval-reminders-loading');
  try {
    const result = await api('reminders');
    if (!loading?.isConnected) return;
    let filter = 'all';
    const counts = {
      all: result.items.length,
      reminder: result.items.filter((item) => item.reminder_stage !== 'pending').length,
      escalated: result.items.filter((item) => item.reminder_stage === 'escalated').length,
    };
    function draw() {
      const visible = result.items.filter(
        (item) =>
          filter === 'all' ||
          (filter === 'reminder'
            ? item.reminder_stage !== 'pending'
            : item.reminder_stage === 'escalated'),
      );
      modal(
        `<div class="modal-header"><div><h2>Approval reminders</h2><p>Remind after ${result.policy.remind_after_hours} hours · Escalate after ${result.policy.escalate_after_hours} hours</p></div><button type="button" data-close aria-label="Close reminders">×</button></div><div class="workspace-search-body"><p class="accounts-note">Escalated items are prioritized for authorized reviewers, including managers and directors within their project access. Reviewed records leave this list automatically.</p><div class="reminder-tabs" aria-label="Review priority">${[
          ['all', 'All pending'],
          ['reminder', 'Overdue'],
          ['escalated', 'Escalated'],
        ]
          .map(
            ([key, label]) =>
              `<button class="btn ${filter === key ? '' : 'secondary'}" type="button" data-reminder-filter="${key}" aria-pressed="${filter === key}">${label} · ${counts[key]}</button>`,
          )
          .join(
            '',
          )}</div><ul class="reminder-results">${visible.map((item, index) => `<li><button type="button" data-reminder-index="${index}"><span class="reminder-stage ${esc(item.reminder_stage)}">${esc(item.reminder_label)}</span><strong>${esc(item.title)}</strong><small>${esc(item.detail)}</small><small>${esc(item.reviewer)} · ${esc(reminderAge(item))}</small><span class="search-result-arrow" aria-hidden="true">→</span></button></li>`).join('') || '<li class="empty">No pending reviews in this category.</li>'}</ul></div><div class="modal-footer">${result.can_manage ? '<button class="btn secondary" type="button" id="reminder-policy-edit">Reminder timings</button>' : ''}<button class="btn secondary" type="button" id="reminder-refresh">Refresh</button><button class="btn" type="button" data-close>Close</button></div>`,
      );
      document.querySelectorAll('[data-reminder-filter]').forEach((button) => {
        button.onclick = () => {
          filter = button.dataset.reminderFilter;
          draw();
        };
      });
      document.querySelectorAll('[data-reminder-index]').forEach((button) => {
        button.onclick = async () => {
          close();
          try {
            await onOpen(visible[Number(button.dataset.reminderIndex)]);
          } catch (error) {
            toast(error.message);
          }
        };
      });
      document.querySelector('#reminder-refresh').onclick = () => {
        close();
        openApprovalReminders(context);
      };
      document.querySelector('#reminder-policy-edit')?.addEventListener('click', settings);
    }
    function settings() {
      modal(
        `<form id="reminder-settings-form"><div class="modal-header"><h2>Approval reminder timings</h2><button type="button" data-close aria-label="Close reminder timings">×</button></div><div class="form-grid"><label class="field">Remind after (hours)<input type="number" name="remind_after_hours" min="1" max="720" step="1" value="${result.policy.remind_after_hours}" required></label><label class="field">Escalate after (hours)<input type="number" name="escalate_after_hours" min="2" max="2160" step="1" value="${result.policy.escalate_after_hours}" required></label><p class="accounts-note wide">These timings apply to pending reviews across the company. Escalation must be later than the first reminder. Existing project permissions and independent approval rules still apply.</p></div><p class="form-error" role="alert" id="reminder-settings-error"></p><div class="modal-footer"><button class="btn secondary" type="button" id="reminder-settings-back">Back</button><button class="btn" type="submit">Save timings</button></div></form>`,
      );
      document.querySelector('#reminder-settings-back').onclick = draw;
      document.querySelector('#reminder-settings-form').onsubmit = async (event) => {
        event.preventDefault();
        const submittedForm = event.target;
        const button = event.submitter;
        button.disabled = true;
        const values = Object.fromEntries(new FormData(event.target));
        try {
          await api('reminders/settings', 'PATCH', {
            remind_after_hours: Number(values.remind_after_hours),
            escalate_after_hours: Number(values.escalate_after_hours),
          });
          const reopen = submittedForm.isConnected;
          if (reopen) close();
          await onChanged();
          if (reopen && !document.querySelector('#modal-root .modal'))
            await openApprovalReminders(context);
          toast('Reminder timings saved');
        } catch (error) {
          if (submittedForm.isConnected) {
            submittedForm.querySelector('#reminder-settings-error').textContent = error.message;
            button.disabled = false;
          } else toast(error.message);
        }
      };
    }
    draw();
  } catch (error) {
    if (loading?.isConnected) close();
    toast(error.message);
  }
}
