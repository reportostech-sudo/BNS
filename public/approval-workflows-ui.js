const escapeHtml = (value) =>
  String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
const roleNames = {
  project_manager: 'Project manager',
  site_supervisor: 'Site supervisor',
  engineer: 'Engineer',
  accountant: 'Accountant',
  storekeeper: 'Storekeeper',
  hr: 'HR',
  director: 'Director',
};
const roles = Object.keys(roleNames);
const roleOptions = (selected = '', optional = false) =>
  (optional ? '<option value="">No additional step</option>' : '') +
  roles
    .map(
      (role) =>
        `<option value="${role}" ${role === selected ? 'selected' : ''}>${roleNames[role]}</option>`,
    )
    .join('');
const localDateTime = (value) => {
  const date = value ? new Date(value) : new Date();
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  return date.toISOString().slice(0, 16);
};

export async function loadApprovalWorkflows({ root, api, modal, close, toast }) {
  if (!root) return;
  root.innerHTML = '<div class="card"><div class="empty">Loading approval workflows…</div></div>';
  let records;
  const reload = async () => {
    records = await api('approval-workflows');
    draw();
  };
  const projectName = (id) =>
    records.projects.find((project) => project.id === id)?.name || 'All projects';
  const userName = (id) => records.users.find((user) => user.id === id)?.name || 'Former user';
  const draw = () => {
    const latest = new Map();
    for (const workflow of records.workflows)
      if (!latest.has(workflow.family_id)) latest.set(workflow.family_id, workflow);
    const workflows = [...latest.values()];
    root.innerHTML = `<section class="card approval-workflow-card"><div class="card-head"><div><h2>Configurable approval workflows</h2><p>Sequential, amount-aware expense approvals with versioned rules</p></div><div class="actions"><button class="btn secondary" id="new-approval-delegation">Delegate role</button><button class="btn" id="new-approval-workflow">+ New workflow</button></div></div><div class="summary-note">Active rules apply only to newly submitted expenses. Existing pending items retain their captured workflow version. When no rule matches, the normal independent expense approval remains available.</div><div class="table-wrap"><table><thead><tr><th>Workflow / scope</th><th>Amount rule</th><th>Approval path</th><th>Version</th><th>Actions</th></tr></thead><tbody>${
      workflows
        .map(
          (workflow) =>
            `<tr><td><strong>${escapeHtml(workflow.name)}</strong><small>${escapeHtml(projectName(workflow.project_id))}</small></td><td>${workflow.min_amount == null ? 'Any' : 'NPR ' + Number(workflow.min_amount).toLocaleString()}${workflow.max_amount == null ? '+' : ' – NPR ' + Number(workflow.max_amount).toLocaleString()}</td><td>${workflow.steps.map((step, index) => `<small>${index + 1}. ${escapeHtml(step.label)} · ${step.deadline_hours}h</small>`).join('')}</td><td><span class="badge ${workflow.active ? 'Approved' : 'Pending'}">v${workflow.version} · ${workflow.active ? 'Active' : 'Inactive'}</span></td><td><button class="linkbutton" data-workflow-revise="${workflow.id}">New version</button> <button class="linkbutton" data-workflow-toggle="${workflow.id}:${workflow.active ? 'deactivate' : 'activate'}">${workflow.active ? 'Deactivate' : 'Activate'}</button></td></tr>`,
        )
        .join('') ||
      '<tr><td colspan="5" class="empty">No custom workflow yet. Existing expense approval continues unchanged.</td></tr>'
    }</tbody></table></div><details class="approval-delegations"><summary>Temporary approval delegations · ${records.delegations.filter((item) => item.active).length} active</summary>${
      records.delegations
        .map(
          (item) =>
            `<div class="pending-item"><strong>${escapeHtml(roleNames[item.role] || item.role)} → ${escapeHtml(userName(item.delegate_user_id))}</strong><p>${escapeHtml(projectName(item.project_id))} · ${new Date(item.starts_at).toLocaleString()} to ${new Date(item.ends_at).toLocaleString()}</p>${item.active ? `<button class="linkbutton danger" data-delegation-revoke="${item.id}">Revoke</button>` : '<span class="badge Rejected">Revoked</span>'}</div>`,
        )
        .join('') || '<div class="empty">No delegations recorded.</div>'
    }</details></section>`;
    root.querySelector('#new-approval-workflow').onclick = () => workflowForm();
    root.querySelector('#new-approval-delegation').onclick = delegationForm;
    root
      .querySelectorAll('[data-workflow-revise]')
      .forEach(
        (button) =>
          (button.onclick = () =>
            workflowForm(
              records.workflows.find((item) => item.id === button.dataset.workflowRevise),
            )),
      );
    root.querySelectorAll('[data-workflow-toggle]').forEach(
      (button) =>
        (button.onclick = async () => {
          const [id, action] = button.dataset.workflowToggle.split(':');
          button.disabled = true;
          try {
            await api('approval-workflows/' + id, 'PATCH', { action });
            await reload();
            toast('Workflow ' + (action === 'activate' ? 'activated' : 'deactivated'));
          } catch (error) {
            toast(error.message);
            button.disabled = false;
          }
        }),
    );
    root.querySelectorAll('[data-delegation-revoke]').forEach(
      (button) =>
        (button.onclick = async () => {
          button.disabled = true;
          try {
            await api(
              'approval-workflows/delegations/' + button.dataset.delegationRevoke,
              'PATCH',
              {
                active: false,
              },
            );
            await reload();
            toast('Delegation revoked');
          } catch (error) {
            toast(error.message);
            button.disabled = false;
          }
        }),
    );
  };
  const workflowForm = (workflow = null) => {
    const steps = workflow?.steps || [
      { role: 'project_manager', label: 'Project manager review', deadline_hours: 24 },
      { role: 'director', label: 'Director approval', deadline_hours: 48 },
    ];
    modal(
      `<form id="approval-workflow-form"><div class="modal-header"><h2>${workflow ? 'Create new workflow version' : 'New expense approval workflow'}</h2><button data-close aria-label="Close">×</button></div><div class="form-grid"><label class="field wide">Workflow name<input name="name" maxlength="200" value="${escapeHtml(workflow?.name || '')}" required></label><label class="field">Project scope<select name="project_id"><option value="">All projects</option>${records.projects.map((project) => `<option value="${project.id}" ${workflow?.project_id === project.id ? 'selected' : ''}>${escapeHtml(project.code + ' · ' + project.name)}</option>`).join('')}</select></label><label class="field">Record type<select name="entity_type"><option value="expenses">Expenses</option></select></label><label class="field">Minimum amount (optional)<input name="min_amount" type="number" min="0" step="0.01" value="${workflow?.min_amount ?? ''}"></label><label class="field">Maximum amount (optional)<input name="max_amount" type="number" min="0" step="0.01" value="${workflow?.max_amount ?? ''}"></label>${[
        0, 1, 2,
      ]
        .map(
          (index) =>
            `<fieldset class="workflow-step wide"><legend>Step ${index + 1}${index ? ' (optional)' : ''}</legend><label class="field">Reviewer role<select name="role_${index}" ${index ? '' : 'required'}>${roleOptions(steps[index]?.role, index > 0)}</select></label><label class="field">Step label<input name="label_${index}" maxlength="120" value="${escapeHtml(steps[index]?.label || '')}"></label><label class="field">Deadline (hours)<input name="deadline_${index}" type="number" min="1" max="2160" value="${steps[index]?.deadline_hours || 24}"></label></fieldset>`,
        )
        .join(
          '',
        )}<label class="check-row wide"><input name="active" type="checkbox" ${workflow?.active ? 'checked' : ''}> Activate this version immediately</label><p class="accounts-note wide">Activating a new version deactivates the previous version in this workflow family. Pending expenses continue using the version captured when submitted.</p></div><p class="form-error" id="approval-workflow-error" role="alert"></p><div class="modal-footer"><button type="button" class="btn secondary" data-close>Cancel</button><button class="btn">${workflow ? 'Create version' : 'Save workflow'}</button></div></form>`,
    );
    document.querySelector('#approval-workflow-form').onsubmit = async (event) => {
      event.preventDefault();
      event.submitter.disabled = true;
      const values = Object.fromEntries(new FormData(event.target));
      const steps = [0, 1, 2]
        .filter((index) => values['role_' + index])
        .map((index) => ({
          role: values['role_' + index],
          label: values['label_' + index],
          deadline_hours: Number(values['deadline_' + index]),
        }));
      try {
        await api(
          'approval-workflows' + (workflow ? '/' + workflow.id : ''),
          workflow ? 'PATCH' : 'POST',
          {
            ...(workflow ? { action: 'revise' } : {}),
            name: values.name,
            entity_type: values.entity_type,
            project_id: values.project_id || null,
            min_amount: values.min_amount,
            max_amount: values.max_amount,
            steps,
            active: values.active === 'on',
          },
        );
        close();
        await reload();
        toast(workflow ? 'New workflow version created' : 'Approval workflow saved');
      } catch (error) {
        document.querySelector('#approval-workflow-error').textContent = error.message;
        event.submitter.disabled = false;
      }
    };
  };
  const delegationForm = () => {
    const end = new Date(Date.now() + 7 * 86400000);
    modal(
      `<form id="approval-delegation-form"><div class="modal-header"><h2>Temporary approval delegation</h2><button data-close aria-label="Close">×</button></div><div class="form-grid"><label class="field">Approval role<select name="role" required>${roleOptions('project_manager').replace('<option value="director" >Director</option>', '')}</select></label><label class="field">Delegate to<select name="delegate_user_id" required><option value="">Choose active user</option>${records.users
        .filter((user) => user.active)
        .map(
          (user) =>
            `<option value="${user.id}">${escapeHtml(user.name)} · ${escapeHtml(roleNames[user.role] || user.role)}</option>`,
        )
        .join(
          '',
        )}</select></label><label class="field wide">Project scope<select name="project_id"><option value="">All projects</option>${records.projects.map((project) => `<option value="${project.id}">${escapeHtml(project.code + ' · ' + project.name)}</option>`).join('')}</select></label><label class="field">Starts<input name="starts_at" type="datetime-local" value="${localDateTime()}" required></label><label class="field">Ends<input name="ends_at" type="datetime-local" value="${localDateTime(end)}" required></label><p class="accounts-note wide">The delegate must already have expense approval permission. Delegation never expands project access.</p></div><p class="form-error" id="approval-delegation-error" role="alert"></p><div class="modal-footer"><button type="button" class="btn secondary" data-close>Cancel</button><button class="btn">Create delegation</button></div></form>`,
    );
    document.querySelector('#approval-delegation-form').onsubmit = async (event) => {
      event.preventDefault();
      event.submitter.disabled = true;
      const values = Object.fromEntries(new FormData(event.target));
      try {
        await api('approval-workflows/delegations', 'POST', {
          ...values,
          project_id: values.project_id || null,
          starts_at: new Date(values.starts_at).toISOString(),
          ends_at: new Date(values.ends_at).toISOString(),
        });
        close();
        await reload();
        toast('Approval delegation created');
      } catch (error) {
        document.querySelector('#approval-delegation-error').textContent = error.message;
        event.submitter.disabled = false;
      }
    };
  };
  try {
    await reload();
  } catch (error) {
    root.innerHTML = `<div class="card"><div class="empty">${escapeHtml(error.message)}</div></div>`;
  }
}
