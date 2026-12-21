const e = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const date = (v) => (v ? String(v).slice(0, 10) : 'Not recorded');
const time = (v) =>
  v
    ? new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Kathmandu',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date(v))
    : 'Not recorded';
const labels = {
  title: 'Title',
  description: 'Description',
  assignee: 'Assignee',
  due_date: 'Due date',
  priority: 'Priority',
  status: 'Status',
  linked_report_id: 'Daily report attachment',
};
const messagesHtml = (messages, current) =>
  messages
    .map(
      (m) =>
        `<article class="task-message ${m.author_id === current ? 'mine' : ''}"><div><b>${e(m.author_name)}</b><small>${e(m.author_role.replaceAll('_', ' '))} · ${time(m.created_at)}</small></div><p>${e(m.body)}</p><div class="task-files">${(m.attachments || []).map((f) => `<a href="/api/task-files/${encodeURIComponent(f.id)}" target="_blank" rel="noopener">${f.type.startsWith('image/') ? `<img src="/api/task-files/${encodeURIComponent(f.id)}" alt="${e(f.name)}" loading="lazy">` : ''}<span>${e(f.name)} · ${Math.ceil(f.size / 1024)} KB ↗</span></a>`).join('')}</div></article>`,
    )
    .join('') || '<p class="empty">Start the task discussion. Messages stay with this task.</p>';
const historyHtml = (history) =>
  history
    .map(
      (h) =>
        `<div class="report-event"><div class="report-event-head"><b>${e(h.action)}</b><span>Revision ${h.task_version}</span></div><p>${e(h.actor_name)} <small>· ${e(h.actor_role.replaceAll('_', ' '))}</small></p><small>${time(h.created_at)}</small>${
          Object.keys(h.changes || {}).length
            ? `<dl class="report-changes">${Object.entries(h.changes)
                .map(
                  ([key, v]) =>
                    `<div><dt>${e(labels[key] || key)}</dt><dd>${key === 'linked_report_id' ? 'Attached to a daily report' : `${e(v.before) || '(empty)'} → <b>${e(v.after) || '(empty)'}</b>`}</dd></div>`,
                )
                .join('')}</dl>`
            : ''
        }</div>`,
    )
    .join('') ||
  '<p class="accounts-note">Earlier history was not recorded for this legacy/sample task.</p>';
export function taskSnapshotsHtml(tasks = []) {
  if (!tasks.length) return '';
  return `<section class="attached-tasks"><h2>Completed tasks & discussions</h2><p class="accounts-note">Saved at report attachment time. Later task messages do not change this report.</p>${tasks.map((t) => `<details class="task-snapshot"><summary><b>${e(t.title)}</b><span>${e(t.assignee)} · ${t.messages.length} messages</span></summary><p class="task-description">${e(t.description) || 'No description.'}</p><p class="accounts-note">Completed by ${e(t.completed_by_name)} · ${time(t.completed_at)}<br>Attached by ${e(t.attached_by_name)} · ${time(t.attached_at)}</p><h3>Saved discussion</h3><div class="task-saved-messages">${messagesHtml(t.messages)}</div><h3>Saved task history</h3>${historyHtml(t.history)}</details>`).join('')}</section>`;
}
export async function openTask({
  id,
  api,
  modal,
  close,
  refresh,
  toast,
  projectName,
  user,
  reports,
  createReport,
  viewReport,
  draft = '',
}) {
  const options = {
    id,
    api,
    modal,
    close,
    refresh,
    toast,
    projectName,
    user,
    reports,
    createReport,
    viewReport,
  };
  try {
    const detail = await api('tasks/' + id),
      t = detail.task;
    const mobile = Boolean(globalThis.matchMedia?.('(max-width:750px)').matches);
    let lastInteraction = Date.now();
    modal(
      `<div class="modal-header"><div><h2>Task details & discussion</h2><p class="sub">${e(projectName(t.project_id))}</p></div><button data-close aria-label="Close">×</button></div><div class="task-panel"><div class="report-title"><h2>${e(t.title)}</h2><span class="badge ${e(t.status.replaceAll(' ', '-'))}">${e(t.status)}</span></div><details class="task-details-toggle" ${mobile ? '' : 'open'}><summary>Task details & actions <span>Assignee, dates, status and report</span></summary><div class="task-details-content"><p class="task-description">${e(t.description) || 'No description provided.'}</p><div class="report-facts"><div><small>Assigned to</small><b>${e(t.assignee)}</b></div><div><small>Due date / priority</small><b>${date(t.due_date)} · ${e(t.priority)}</b></div></div><dl class="report-people"><div><dt>Created by</dt><dd>${e(t.created_by_name)}</dd><small>${time(t.created_at)}</small></div><div><dt>Last task update by</dt><dd>${e(t.updated_by_name)}</dd><small>${time(t.updated_at)}</small></div>${t.status === 'Done' ? `<div><dt>Completed by</dt><dd>${e(t.completed_by_name)}</dd><small>${time(t.completed_at)}</small></div>` : ''}</dl>${detail.linked_report ? `<div class="summary-note">Attached to daily report · ${date(detail.linked_report.report_date)} · ${e(detail.linked_report.status)}<br><button class="linkbutton" id="open-task-report">View saved report</button><p>Later discussion remains on this task and will not change the saved report copy.</p></div>` : t.status === 'Done' ? '<div class="summary-note">Completed. This task and its discussion will be included in the next eligible daily report for this project.</div>' : ''}<div class="task-actions">${detail.can_edit ? `<button class="btn secondary" id="edit-task">Edit task</button>${['To do', 'In progress', 'Done'].map((s) => `<button class="btn ${s === 'Done' ? '' : 'secondary'}" data-task-status="${s}" ${s === t.status ? 'disabled' : ''}>${s === 'Done' ? 'Mark completed' : s === 'In progress' ? 'Start / resume' : 'Set to do'}</button>`).join('')}` : ''}${detail.can_attach ? '<button class="btn secondary" id="attach-task-report">Attach to pending report</button><button class="btn" id="task-create-report">Create daily report</button>' : ''}</div></div></details><div class="task-discussion-heading"><h2>Discussion</h2><button class="linkbutton" id="refresh-task">Refresh task</button></div><p class="accounts-note" id="task-update-hint">Messages refresh while you are active in this task. Enter sends; Shift + Enter adds a line.</p><div class="task-thread" id="task-thread" data-task-id="${id}" role="log" aria-live="polite">${messagesHtml(detail.messages, user.id)}</div>${detail.can_comment ? `<form id="task-message-form" class="task-composer"><label class="field">Message<textarea name="body" rows="3" maxlength="2000" placeholder="Discuss work, questions, issues, or site instructions…">${e(draft)}</textarea></label><label class="field">Photos or PDF documents<input name="attachments" type="file" multiple accept="image/jpeg,image/png,image/webp,application/pdf"><small>Up to 5 files · 5 MB each · 10 MB total. Files can be sent without a message.</small></label><button class="btn">Send message</button></form>` : '<p class="accounts-note">Discussion is read-only for your account.</p>'}<details class="task-history"><summary>Task history · ${detail.history.length} actions</summary><div>${historyHtml(detail.history)}</div></details></div>`,
    );
    const thread = document.querySelector('#task-thread');
    thread.closest('.modal')?.classList.add('task-discussion-modal');
    thread.scrollTop = thread.scrollHeight;
    document.querySelector('#refresh-task').onclick = () =>
      openTask({
        ...options,
        draft: document.querySelector('#task-message-form textarea')?.value || '',
      });
    document
      .querySelector('#open-task-report')
      ?.addEventListener('click', () => viewReport(detail.linked_report.id));
    document.querySelector('#task-create-report')?.addEventListener('click', () => createReport(t));
    document.querySelector('#edit-task')?.addEventListener('click', () => editTask());
    document.querySelectorAll('.task-panel [data-task-status]').forEach(
      (b) =>
        (b.onclick = async () => {
          b.disabled = true;
          try {
            await api('tasks/' + id, 'PATCH', { status: b.dataset.taskStatus, version: t.version });
            await refresh();
            await openTask(options);
            toast('Task status recorded');
          } catch (err) {
            toast(err.message);
            b.disabled = false;
          }
        }),
    );
    document.querySelector('#attach-task-report')?.addEventListener('click', () => {
      const candidates = reports.filter(
        (r) =>
          r.project_id === t.project_id &&
          r.status === 'Pending' &&
          (r.submitted_by === user.id || ['director', 'project_manager'].includes(user.role)),
      );
      if (!candidates.length)
        return toast('No editable pending report. Create a daily report to include this task.');
      modal(
        `<form id="task-attach-form"><div class="modal-header"><h2>Attach completed task</h2><button data-close type="button" aria-label="Close">×</button></div><div class="form-grid"><label class="field wide">Pending daily report<select name="report_id">${candidates.map((r) => `<option value="${r.id}">${date(r.report_date)} · ${e(r.activity)}</option>`).join('')}</select></label><p class="accounts-note wide">The completed task, discussion and task history are copied into this report. The copy is preserved independently of later chat.</p></div><p id="task-attach-error" class="form-error" role="alert"></p><div class="modal-footer"><button class="btn">Attach task & discussion</button></div></form>`,
      );
      document.querySelector('#task-attach-form').onsubmit = async (ev) => {
        ev.preventDefault();
        ev.submitter.disabled = true;
        const report = candidates.find((r) => r.id === new FormData(ev.target).get('report_id'));
        try {
          await api('daily_reports/' + report.id + '/tasks', 'POST', {
            task_ids: [id],
            version: report.version || 1,
          });
          await refresh();
          await viewReport(report.id);
          toast('Task and discussion attached');
        } catch (err) {
          const error = document.querySelector('#task-attach-error');
          if (error) error.textContent = err.message;
          ev.submitter.disabled = false;
        }
      };
    });
    const composer = document.querySelector('#task-message-form');
    if (composer) {
      let sending = false;
      composer.onsubmit = async (ev) => {
        ev.preventDefault();
        if (sending) return;
        sending = true;
        const input = composer.querySelector('textarea'),
          button = composer.querySelector('button');
        button.disabled = true;
        try {
          const saved = await api('tasks/' + id + '/messages', 'POST', {
            body: input.value,
            attachments: await readTaskUploads(composer),
          });
          input.value = '';
          composer.querySelector('input[type=file]').value = '';
          if (saved.offline_queued) return;
          const updated = await api('tasks/' + id);
          if (thread.isConnected) {
            thread.innerHTML = messagesHtml(updated.messages, user.id);
            thread.scrollTop = thread.scrollHeight;
          }
        } catch (err) {
          toast(err.message);
        } finally {
          sending = false;
          button.disabled = false;
        }
      };
      composer.querySelector('textarea').onkeydown = (ev) => {
        if (ev.key === 'Enter' && !ev.shiftKey) {
          ev.preventDefault();
          composer.requestSubmit();
        }
      };
    }
    const panel = document.querySelector('.task-panel');
    ['pointerdown', 'keydown', 'scroll'].forEach((name) =>
      panel.addEventListener(name, () => (lastInteraction = Date.now()), { passive: true }),
    );
    let lastMessages = JSON.stringify(detail.messages);
    const timer = setInterval(async () => {
      if (!thread.isConnected) {
        clearInterval(timer);
        return;
      }
      if (document.hidden || Date.now() - lastInteraction > 60000) return;
      try {
        const updated = await api('tasks/' + id);
        if (!thread.isConnected) return;
        const json = JSON.stringify(updated.messages);
        if (json !== lastMessages) {
          lastMessages = json;
          thread.innerHTML = messagesHtml(updated.messages, user.id);
          thread.scrollTop = thread.scrollHeight;
        }
        if (updated.task.version !== t.version)
          document.querySelector('#task-update-hint').textContent =
            'Task details changed. Refresh this task to see the latest status and actions.';
      } catch {
        clearInterval(timer);
      }
    }, 10000);
    function editTask() {
      modal(
        `<form id="task-edit-form"><div class="modal-header"><h2>Edit task</h2><button data-close type="button" aria-label="Close">×</button></div><div class="form-grid">${[
          ['title', 'Task title', 'text'],
          ['assignee', 'Assigned to', 'text'],
          ['due_date', 'Due date', 'date'],
        ]
          .map(
            ([key, label, type]) =>
              `<label class="field">${label}<input name="${key}" type="${type}" value="${e(key === 'due_date' ? date(t[key]) : t[key])}" required maxlength="2000"></label>`,
          )
          .join(
            '',
          )}<label class="field">Priority<select name="priority">${['Low', 'Medium', 'High'].map((p) => `<option ${t.priority === p ? 'selected' : ''}>${p}</option>`).join('')}</select></label><label class="field wide">Description<textarea name="description" rows="4" maxlength="5000">${e(t.description)}</textarea></label></div><p class="form-error" id="task-edit-error" role="alert"></p><div class="modal-footer"><button class="btn">Save task revision</button></div></form>`,
      );
      document.querySelector('#task-edit-form').onsubmit = async (ev) => {
        ev.preventDefault();
        ev.submitter.disabled = true;
        try {
          await api('tasks/' + id + '/content', 'PATCH', {
            ...Object.fromEntries(new FormData(ev.target)),
            version: t.version,
          });
          await refresh();
          await openTask(options);
        } catch (err) {
          const target = document.querySelector('#task-edit-error');
          if (target) target.textContent = err.message;
          ev.submitter.disabled = false;
        }
      };
    }
  } catch (err) {
    toast(err.message);
  }
}

async function readTaskUploads(form) {
  const files = [...form.querySelector('input[type=file]').files];
  if (
    files.length > 5 ||
    files.some((f) => f.size > 5 * 1024 * 1024) ||
    files.reduce((n, f) => n + f.size, 0) > 10 * 1024 * 1024
  )
    throw Error('Attach up to 5 files, 5 MB each and 10 MB total');
  return Promise.all(
    files.map(
      (file) =>
        new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onerror = () => reject(Error('Could not read ' + file.name));
          reader.onload = () =>
            resolve({ name: file.name, data: String(reader.result).split(',')[1] });
          reader.readAsDataURL(file);
        }),
    ),
  );
}
