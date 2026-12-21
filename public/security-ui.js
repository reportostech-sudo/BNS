const esc = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const when = (v) =>
  new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kathmandu',
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(v));
const eventNames = {
  login_succeeded: 'Signed in',
  login_failed: 'Unsuccessful sign-in',
  logout: 'Signed out',
  profile_updated: 'Profile updated',
  password_changed_all_sessions_revoked: 'Password changed; all sessions signed out',
  session_revoked: 'Session revoked',
  other_sessions_revoked: 'Other sessions signed out',
  all_sessions_revoked: 'All sessions signed out',
  reauthentication_failed: 'Incorrect current password',
};
export function securityView({ user, sessions, events, policy }) {
  return `<div class="page-heading"><div><h1>My profile & security</h1><p class="sub">Your personal details and account security.</p></div></div><div class="security-grid"><section class="card"><div class="card-head"><div><h2>Personal profile</h2><p>Changes to your login details require your current password.</p></div></div><form id="profile-form"><div class="form-grid"><label class="field">Full name<input name="name" required maxlength="100" value="${esc(user.name)}" autocomplete="name"></label><label class="field">Job title<input name="job_title" maxlength="100" value="${esc(user.job_title)}" autocomplete="organization-title"></label><label class="field">Email<input name="email" type="email" required maxlength="254" value="${esc(user.email)}" autocomplete="email"></label><label class="field">Username<input name="username" maxlength="40" pattern="[a-z0-9][a-z0-9_.\-]{2,39}" value="${esc(user.username)}" autocomplete="username"><small>Optional; 3–40 lowercase letters, numbers, dots, dashes or underscores.</small></label><label class="field">Phone<input name="phone" maxlength="40" value="${esc(user.phone)}" autocomplete="tel"></label><label class="field">Role<input disabled value="${esc(user.head_office_accounts ? 'Head Office Accountant' : user.role.replaceAll('_', ' '))}"></label><label class="field wide">Current password <small>Required only when changing email or username. Other sessions will be signed out.</small><input name="current_password" type="password" autocomplete="current-password"></label></div><p id="profile-message" class="security-message" role="status"></p><div class="modal-footer"><button class="btn">Save profile</button></div></form></section><section class="card"><div class="card-head"><div><h2>Change password</h2><p>All sessions, including this one, will be signed out.</p></div></div><form id="password-form"><div class="form-grid"><label class="field wide">Current password<input name="current_password" type="password" required autocomplete="current-password"></label><label class="field wide">New password<input name="new_password" type="password" required minlength="12" maxlength="128" autocomplete="new-password"><small>Use 12–128 characters. A long, unique passphrase works well.</small></label><label class="field wide">Confirm new password<input name="confirm_password" type="password" required minlength="12" maxlength="128" autocomplete="new-password"></label></div><p id="password-message" class="security-message" role="alert"></p><div class="modal-footer"><button class="btn">Change password & sign out</button></div></form></section></div><section class="card security-card"><div class="card-head"><div><h2>Active sessions</h2><p>${policy.idle_minutes}-minute inactivity timeout · ${policy.absolute_hours}-hour maximum session · Up to 10 simultaneous sessions.</p></div><div class="actions"><button class="btn secondary" data-session-action="logout-others">Log out other sessions</button><button class="btn secondary danger-link" data-session-action="logout-all">Log out everywhere</button></div></div><div class="table-wrap"><table><thead><tr><th>Device / browser</th><th>Address</th><th>Signed in</th><th>Last active</th><th></th></tr></thead><tbody>${sessions.map((s) => `<tr><td><strong>${s.current ? 'This session' : 'Other session'}</strong><small class="session-agent">${esc(s.user_agent)}</small></td><td>${esc(s.ip)}</td><td>${when(s.created_at)}</td><td>${when(s.last_seen)}</td><td><button class="linkbutton danger-link" data-revoke-session="${s.id}">${s.current ? 'Log out' : 'Revoke'}</button></td></tr>`).join('')}</tbody></table></div></section><section class="card security-card"><div class="card-head"><div><h2>Recent security activity</h2><p>Your most recent sign-ins and account security changes. Times shown in Nepal time.</p></div></div><div class="table-wrap"><table><thead><tr><th>Event</th><th>When</th><th>Address</th></tr></thead><tbody>${events.map((e) => `<tr><td>${esc(eventNames[e.action] || e.action)}</td><td>${when(e.created_at)}</td><td>${esc(e.ip)}</td></tr>`).join('') || '<tr><td colspan="3" class="empty">No security activity yet.</td></tr>'}</tbody></table></div></section>`;
}
export function bindSecurity({ api, refresh, toast, modal, close, signOutView }) {
  const profile = document.querySelector('#profile-form');
  if (!profile) return;
  profile.onsubmit = async (e) => {
    e.preventDefault();
    const button = e.submitter;
    button.disabled = true;
    try {
      await api('profile', 'PATCH', Object.fromEntries(new FormData(profile)));
      await refresh();
      toast('Profile updated');
    } catch (err) {
      const message = document.querySelector('#profile-message');
      if (message) message.textContent = err.message;
      button.disabled = false;
    }
  };
  document.querySelector('#password-form').onsubmit = async (e) => {
    e.preventDefault();
    const button = e.submitter;
    button.disabled = true;
    const body = Object.fromEntries(new FormData(e.target));
    try {
      await api('security/password', 'POST', body);
      signOutView();
      toast('Password changed. Sign in with your new password.');
    } catch (err) {
      const message = document.querySelector('#password-message');
      if (message) message.textContent = err.message;
      button.disabled = false;
    }
  };
  function confirm(title, path, body = {}, requiresPassword = false) {
    modal(
      `<form id="session-action-form"><div class="modal-header"><h2>${title}</h2><button data-close type="button" aria-label="Close">×</button></div><div class="form-grid"><p class="wide">${path.endsWith('logout-others') ? 'Your current session will remain signed in.' : 'The selected sessions will lose access immediately.'}</p>${requiresPassword ? '<label class="field wide">Current password<input name="current_password" type="password" autocomplete="current-password" required></label>' : ''}</div><p class="form-error" id="session-error" role="alert"></p><div class="modal-footer"><button class="btn" type="submit">Confirm logout</button></div></form>`,
    );
    document.querySelector('#session-action-form').onsubmit = async (e) => {
      e.preventDefault();
      const button = e.submitter;
      button.disabled = true;
      try {
        const result = await api(path, 'POST', {
          ...body,
          ...Object.fromEntries(new FormData(e.target)),
        });
        close();
        if (result.signed_out) signOutView();
        else await refresh();
        toast('Sessions updated');
      } catch (err) {
        const message = document.querySelector('#session-error');
        if (message) message.textContent = err.message;
        button.disabled = false;
      }
    };
  }
  document
    .querySelectorAll('[data-session-action]')
    .forEach(
      (b) =>
        (b.onclick = () =>
          confirm(
            b.dataset.sessionAction === 'logout-all'
              ? 'Log out everywhere'
              : 'Log out other sessions',
            'security/' + b.dataset.sessionAction,
            {},
            true,
          )),
    );
  document.querySelectorAll('[data-revoke-session]').forEach(
    (b) =>
      (b.onclick = () =>
        confirm('Revoke this session', 'security/sessions/revoke', {
          session_id: b.dataset.revokeSession,
        })),
  );
}
