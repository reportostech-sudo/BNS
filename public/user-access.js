import { canReviewOwnSubmissions, ownSubmissionPermission } from './review-access.js';

const esc = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const roleName = (r) => r.replaceAll('_', ' ').replace(/\b\w/g, (c) => c.toUpperCase());
const officeFleetPermissions = [
  'access:head_office_equipment',
  'create:equipment',
  'submit:equipment_logs',
  'approve:equipment_logs',
  'view:vehicle_monitoring',
  'manage:vehicle_trackers',
];
const permissionGroups = [
  {
    name: 'Projects & collaboration',
    description: 'Projects, documents, correspondence, schedules and team coordination.',
    permissions: [
      'create:projects',
      'view:project_values',
      'view:documents',
      'upload:documents',
      'view:correspondence',
      'create:correspondence',
      'review:correspondence',
      'manage:timeline',
      'comment:stages',
      'create:tasks',
      'comment:tasks',
    ],
  },
  {
    name: 'Site reporting, safety & quality',
    description: 'Daily progress, inspections, hazards and corrective actions.',
    permissions: [
      'create:daily_reports',
      'approve:daily_reports',
      'view:safety',
      'create:safety',
      'approve:safety',
      'view:quality',
      'create:quality',
      'approve:quality',
    ],
  },
  {
    name: 'Materials & procurement',
    description: 'Requests, purchasing, receiving, stock movement and material use.',
    permissions: [
      'create:procurement',
      'verify:procurement',
      'approve:procurement',
      'issue:purchase_orders',
      'receive:goods',
      'create:materials',
      'request:stock_use',
      'issue:stock_use',
      'record:material_use',
      'manage:material_use',
      'approve:transfer_losses',
      'approve:transfer_corrections',
      'view:resource_costs',
    ],
  },
  {
    name: 'BOQ & project cost control',
    description: 'Work quantities, measurements, budgets, forecasts and detailed costs.',
    permissions: [
      'manage:boq',
      'measure:boq',
      'approve:measurements',
      'view:project_costs',
      'manage:project_costs',
    ],
  },
  {
    name: 'Labour, payroll & staff',
    description: 'Workers, attendance, wages, payroll and staff records.',
    permissions: [
      'view:labour',
      'view:labour_pay',
      'manage:labour',
      'create:attendance',
      'verify:attendance',
      'pay:labour',
      'void:labour',
      'prepare:payroll',
      'approve:payroll',
      'create:staff',
    ],
  },
  {
    name: 'Equipment',
    description:
      'Equipment records, operating logs and approvals. Enable Head Office fleet access to extend these permissions to the office.',
    permissions: [
      'create:equipment',
      'access:head_office_equipment',
      'submit:equipment_logs',
      'approve:equipment_logs',
      'view:vehicle_monitoring',
      'manage:vehicle_trackers',
    ],
  },
  {
    name: 'Accounts & expenses',
    description: 'Parties, bills, payments, ledgers and project expenses.',
    permissions: [
      'view:commerce',
      'manage:parties',
      'create:bills',
      'post:bills',
      'create:payments',
      'reconcile:bank',
      'manage:finance_instruments',
      'void:commerce',
      'view:expenses',
      'issue:site_advances',
      'approve:site_advances',
      'create:expenses',
      'approve:expenses',
    ],
  },
];

function groupedPermissions(labels) {
  const entries = Object.entries(labels).filter(([key]) => key !== ownSubmissionPermission);
  const grouped = new Set(permissionGroups.flatMap((group) => group.permissions));
  const groups = permissionGroups
    .map((group) => ({
      ...group,
      entries: group.permissions.filter((key) => labels[key]).map((key) => [key, labels[key]]),
    }))
    .filter((group) => group.entries.length);
  const other = entries.filter(([key]) => !grouped.has(key));
  return other.length
    ? [
        ...groups,
        { name: 'Other access', description: 'Additional system permissions.', entries: other },
      ]
    : groups;
}
export function usersPanel(users, projects) {
  return `<div class="card users-card"><div class="card-head"><div><h2>Team accounts & permissions</h2><p>Create login accounts for managers, supervisors, drivers and other team members. Assign their projects, roles and permissions here.</p></div><button class="btn" data-create="users">+ Create user & login</button></div><div class="table-wrap"><table><thead><tr><th>Team member</th><th>Role</th><th>Assigned projects</th><th>Access</th><th></th></tr></thead><tbody>${users.map((u) => `<tr><td><strong>${esc(u.name)}</strong><small>Login: ${esc(u.username || u.email)}</small>${u.username ? `<small>${esc(u.email)}</small>` : ''}</td><td>${u.head_office_accounts ? 'Head Office Accountant' : esc(roleName(u.role))}</td><td>${u.role === 'director' ? 'All projects' : u.head_office_accounts ? 'All sites and Head Office for accounting' : u.project_ids.map((id) => esc(projects.find((p) => p.id === id)?.name || 'Unknown project')).join('<br>') || 'No projects assigned'}</td><td><span class="badge ${u.active ? 'Active' : 'Rejected'}">${u.active ? 'Active' : 'Inactive'}</span><br><small>${u.permissions === null ? 'Role defaults' : u.permissions.length + ' assigned permissions'}</small><br><small>Project values: ${(u.effective_permissions || []).includes('view:project_values') ? 'Visible' : 'Hidden'}</small>${canReviewOwnSubmissions(u) ? '<br><small>Self-approval enabled</small>' : ''}</td><td><button class="linkbutton" data-edit-user="${u.id}">Edit access</button>${u.active ? `<button class="linkbutton danger-link" data-reset-user-password="${u.id}">Reset password</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="5" class="empty">No team accounts yet. Add a team member to get started.</td></tr>'}</tbody></table></div></div>`;
}

export function openUserPasswordReset({ api, user, modal, close, toast }) {
  modal(
    `<form id="admin-password-reset-form"><div class="modal-header"><div><h2>Reset password</h2><p>${esc(user.name)} · ${esc(user.email)}</p></div><button type="button" data-close aria-label="Close">×</button></div><div class="form-grid"><p class="summary-note wide">This immediately signs the user out on every device. Share the new temporary password privately and ask them to change it from My profile after signing in.</p><label class="field wide">New temporary password<input name="new_password" type="password" required minlength="12" maxlength="128" autocomplete="new-password"><small>Use 12–128 characters and avoid predictable passwords.</small></label><label class="field wide">Confirm temporary password<input name="confirm_password" type="password" required minlength="12" maxlength="128" autocomplete="new-password"></label></div><p class="form-error" id="admin-password-reset-error" role="alert"></p><div class="modal-footer"><button type="button" class="btn secondary" data-close>Cancel</button><button class="btn danger" type="submit">Reset password & sign out user</button></div></form>`,
  );
  const form = document.querySelector('#admin-password-reset-form');
  form.onsubmit = async (event) => {
    event.preventDefault();
    const submit = event.submitter,
      fd = new FormData(form);
    submit.disabled = true;
    try {
      await api(`users/${user.id}/reset-password`, 'POST', {
        new_password: fd.get('new_password'),
        confirm_password: fd.get('confirm_password'),
      });
      close();
      toast(`Password reset for ${user.name}; all sessions were revoked`);
    } catch (error) {
      document.querySelector('#admin-password-reset-error').textContent = error.message;
      submit.disabled = false;
    }
  };
}
export function openUserEditor({ api, projects, existing, catalog, modal, close, refresh, toast }) {
  const role = existing?.role || 'site_supervisor',
    assigned = new Set(existing?.project_ids || []);
  let selected = new Set(existing?.effective_permissions || catalog.role_defaults[role]);
  modal(
    `<form id="user-access-form"><div class="modal-header"><h2>${existing ? 'Edit team access' : 'Add team account'}</h2><button type="button" data-close aria-label="Close">×</button></div><div class="form-grid"><label class="field">Full name<input name="name" maxlength="100" required value="${esc(existing?.name || '')}"></label><label class="field">Login email<input type="email" name="email" maxlength="254" required value="${esc(existing?.email || '')}"></label>${existing ? '' : '<label class="field wide">Temporary password<input name="password" type="password" minlength="12" maxlength="128" autocomplete="new-password" required><small>Use 12–128 characters. This person signs in with their email and this password. Share it securely.</small></label>'}<label class="field">Role<select name="role" id="user-role">${Object.keys(
      catalog.role_defaults,
    )
      .map((r) => `<option value="${r}" ${r === role ? 'selected' : ''}>${roleName(r)}</option>`)
      .join(
        '',
      )}</select></label><label class="check-row"><input type="checkbox" name="active" ${existing?.active === false ? '' : 'checked'}> Account active</label><fieldset class="access-section wide"><legend>Assigned projects</legend><div id="head-office-accounting" hidden><label class="check-row"><input type="checkbox" name="head_office_accounts" ${existing?.head_office_accounts ? 'checked' : ''}> Head Office accounting</label><p>Accounts, project expenses, and site advance visibility cover every current and future site and Head Office. Other work areas use the project assignments below.</p></div><p>Assign the projects this person works on. Directors can access all projects.</p>${projects.length ? projects.map((p) => `<label class="check-row"><input type="checkbox" name="project_ids" value="${p.id}" ${assigned.has(p.id) ? 'checked' : ''}>${esc(p.name)}</label>`).join('') : '<p>Create a project before assigning a site team.</p>'}</fieldset><fieldset class="access-section wide"><legend>Approval permissions</legend><label class="check-row"><input type="checkbox" name="approve_own_submissions" ${canReviewOwnSubmissions(existing) ? 'checked' : ''}> Verify and approve own submissions</label><p>Applies across sections where this account already has the required review permission and project access. Review steps and decision history still apply.</p></fieldset><fieldset class="access-section wide"><legend>Permissions</legend><p>Choose exactly what this person can do in their assigned projects.</p><div class="actions"><button type="button" class="linkbutton" id="reset-role">Use role defaults</button><button type="button" class="btn secondary" id="add-head-office-fleet">Add Head Office fleet permissions</button></div><div id="permission-options"></div><p>All assigned projects remain visible. Enable View project contract values and portfolio total to show contract amounts; it is off by default for project managers. Accounts, expenses and labour payments have separate permissions.</p></fieldset></div><p class="form-error" id="user-error" role="alert"></p><div class="modal-footer"><button class="btn secondary" id="cancel-user" type="button">Cancel</button><button class="btn" type="submit">${existing ? 'Save access' : 'Create account'}</button></div></form>`,
  );
  const form = document.querySelector('#user-access-form'),
    roleSelect = form.elements.role,
    headOffice = form.elements.head_office_accounts;
  const defaults = () =>
    roleSelect.value === 'accountant' && headOffice.checked
      ? catalog.head_office_accountant_defaults || catalog.role_defaults.accountant
      : catalog.role_defaults[roleSelect.value];
  const matchesDefaults = (values, preset) =>
    values.size === preset.length && preset.every((permission) => values.has(permission));
  function draw() {
    const director = roleSelect.value === 'director';
    headOffice.disabled = roleSelect.value !== 'accountant';
    document.querySelector('#head-office-accounting').hidden = headOffice.disabled;
    document.querySelector('#add-head-office-fleet').disabled = director;
    document.querySelector('#permission-options').innerHTML = groupedPermissions(
      catalog.permission_labels,
    )
      .map((group, index) => {
        const count = group.entries.filter(([key]) => selected.has(key) || director).length;
        return `<section class="permission-group" aria-labelledby="permission-group-${index}"><div class="permission-group-head"><div><h3 id="permission-group-${index}">${esc(group.name)}</h3><p>${esc(group.description)}</p></div><span class="permission-count" data-permission-count>${count} of ${group.entries.length}</span></div><div class="permission-group-options">${group.entries
          .map(
            ([key, label]) =>
              `<label class="check-row"><input type="checkbox" name="permissions" value="${key}" ${selected.has(key) || director ? 'checked' : ''} ${director ? 'disabled' : ''}>${esc(label)}</label>`,
          )
          .join('')}</div></section>`;
      })
      .join('');
    document.querySelectorAll('.permission-group').forEach((group) => {
      group.addEventListener('change', () => {
        const inputs = [...group.querySelectorAll('[name="permissions"]')];
        for (const input of inputs) {
          if (input.checked) selected.add(input.value);
          else selected.delete(input.value);
        }
        group.querySelector('[data-permission-count]').textContent =
          inputs.filter((input) => input.checked).length + ' of ' + inputs.length;
      });
    });
    form.querySelectorAll('[name="project_ids"]').forEach((el) => (el.disabled = director));
  }
  roleSelect.onchange = () => {
    if (roleSelect.value !== 'accountant') headOffice.checked = false;
    selected = new Set(defaults());
    draw();
  };
  headOffice.onchange = () => {
    const previousPreset = headOffice.checked
      ? catalog.role_defaults.accountant
      : catalog.head_office_accountant_defaults || catalog.role_defaults.accountant;
    if (matchesDefaults(selected, previousPreset)) selected = new Set(defaults());
    draw();
  };
  document.querySelector('#reset-role').onclick = () => {
    selected = new Set(defaults());
    draw();
  };
  document.querySelector('#add-head-office-fleet').onclick = () => {
    for (const permission of officeFleetPermissions) selected.add(permission);
    draw();
  };
  document.querySelector('#cancel-user').onclick = close;
  draw();
  form.onsubmit = async (e) => {
    e.preventDefault();
    const submit = e.submitter;
    submit.disabled = true;
    const fd = new FormData(form);
    const permissions = fd.getAll('permissions');
    if (fd.has('approve_own_submissions')) permissions.push(ownSubmissionPermission);
    if (
      permissions.some((p) => ['create:expenses', 'approve:expenses'].includes(p)) &&
      !permissions.includes('view:expenses')
    ) {
      document.querySelector('#user-error').textContent =
        'Also enable View financial expenses for expense submission or approval.';
      submit.disabled = false;
      return;
    }
    try {
      await api('users' + (existing ? '/' + existing.id : ''), existing ? 'PATCH' : 'POST', {
        name: fd.get('name'),
        email: fd.get('email'),
        password: fd.get('password'),
        role: fd.get('role'),
        active: fd.has('active'),
        project_ids: fd.getAll('project_ids'),
        head_office_accounts: fd.has('head_office_accounts'),
        permissions:
          matchesDefaults(new Set(permissions), defaults()) ||
          (fd.get('role') === 'director' && !fd.has('approve_own_submissions'))
            ? null
            : permissions,
      });
      close();
      await refresh();
      toast(existing ? 'Team access updated' : 'Team account created');
    } catch (err) {
      document.querySelector('#user-error').textContent = err.message;
      submit.disabled = false;
    }
  };
}

export function staffTeamsView({ users, projects, canManage, staffView, tab = 'accounts' }) {
  const accounts = canManage && tab !== 'staff';
  return `<div class="page-heading"><div><h1>Staff & teams</h1><p class="sub">Manage head-office and site staff, login accounts and project access.</p></div>${!accounts ? '<button class="btn" data-create="staff">+ Add staff member</button>' : ''}</div>${canManage ? `<div class="tabbar" aria-label="Staff and team sections"><button type="button" data-team-tab="accounts" class="${accounts ? 'active' : ''}" aria-pressed="${accounts}">Users & logins</button><button type="button" data-team-tab="staff" class="${!accounts ? 'active' : ''}" aria-pressed="${!accounts}">Staff register</button></div>` : ''}${accounts ? usersPanel(users, projects) : '<p class="accounts-note">Staff records store contact and employment details. To give someone system access, an administrator creates their account in Users & logins.</p>' + staffView}`;
}
