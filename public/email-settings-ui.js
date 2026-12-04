const esc = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );

export async function loadEmailSettings({ root, api }) {
  if (!root) return;
  root.innerHTML =
    '<div class="card"><h2>Email / SMTP</h2><p role="status">Loading email settings…</p></div>';
  let settings;
  try {
    settings = await api('email/settings');
  } catch (error) {
    root.innerHTML = `<div class="card"><h2>Email / SMTP</h2><p role="alert">${esc(error.message)}</p><button class="btn secondary" data-email-retry>Retry</button></div>`;
    root.querySelector('[data-email-retry]').onclick = () => loadEmailSettings({ root, api });
    return;
  }
  if (!root.isConnected) return;
  root.innerHTML = `<div class="card"><div class="card-head"><div><h2>Email / SMTP</h2><p>Configure outgoing email and test your connection.</p></div></div><form id="email-settings-form" autocomplete="off"><div class="form-grid">
    <label class="check-row wide"><input name="enabled" type="checkbox" ${settings.enabled ? 'checked' : ''}> Enable outgoing email</label>
    <label class="field">Delivery mode<select name="transport"><option value="smtp" ${settings.transport === 'smtp' ? 'selected' : ''}>SMTP server</option>${settings.preview_available ? `<option value="preview" ${settings.transport === 'preview' ? 'selected' : ''}>Development preview (no delivery)</option>` : ''}</select></label>
    <label class="field">Sender email<input name="from" type="email" maxlength="254" value="${esc(settings.from)}" placeholder="notifications@yourcompany.com"></label>
    <label class="field">SMTP server<input name="host" maxlength="253" value="${esc(settings.host)}" placeholder="smtp.yourprovider.com" autocapitalize="none" spellcheck="false"></label>
    <label class="field">SMTP port<input name="port" type="number" min="1" max="65535" required value="${esc(settings.port)}"><small>587: STARTTLS · 465: TLS</small></label>
    <label class="field">SMTP username<input name="username" maxlength="320" value="${esc(settings.username)}" autocomplete="off" autocapitalize="none" spellcheck="false"></label>
    <label class="field">SMTP password<input name="password" type="password" maxlength="4096" autocomplete="new-password" placeholder="${settings.password_configured ? 'Password saved — leave blank to keep it' : 'Enter provider SMTP password'}"><small>Saved passwords are never displayed. Re-enter when changing the server or username.</small></label>
    <label class="check-row wide"><input name="clear_password" type="checkbox"> Remove saved SMTP password</label>
    <p class="accounts-note wide">Save before testing. Preview mode saves messages locally without sending. Automatic reminders, invitations, password resets and document delivery are not connected yet.</p>
    </div><p data-email-status role="status" aria-live="polite"></p><div class="ai-settings-actions"><button class="btn" type="submit">Save email settings</button><button class="btn secondary" type="button" data-email-test>Test connection</button><button class="btn secondary" type="button" data-email-send>Send test to my email</button></div></form></div>`;
  const form = root.querySelector('form'),
    status = root.querySelector('[data-email-status]');
  let busy = false,
    dirty = false;
  form.addEventListener('input', () => {
    dirty = true;
  });
  const run = async (action) => {
    if (busy) return;
    busy = true;
    form.querySelectorAll('button').forEach((button) => {
      button.disabled = true;
    });
    try {
      await action();
    } catch (error) {
      status.textContent = error.message;
    } finally {
      busy = false;
      form.querySelectorAll('button').forEach((button) => {
        button.disabled = false;
      });
    }
  };
  form.onsubmit = (event) => {
    event.preventDefault();
    run(async () => {
      const data = new FormData(form);
      settings = await api('email/settings', 'PATCH', {
        enabled: data.has('enabled'),
        transport: data.get('transport'),
        from: data.get('from'),
        host: data.get('host'),
        port: Number(data.get('port')),
        username: data.get('username'),
        password: data.get('password'),
        clear_password: data.has('clear_password'),
      });
      form.elements.password.value = '';
      form.elements.password.placeholder = settings.password_configured
        ? 'Password saved — leave blank to keep it'
        : 'Enter provider SMTP password';
      form.elements.clear_password.checked = false;
      dirty = false;
      status.textContent = 'Email settings saved.';
    });
  };
  for (const [selector, endpoint] of [
    ['[data-email-test]', 'email/test'],
    ['[data-email-send]', 'email/test-message'],
  ]) {
    root.querySelector(selector).onclick = () =>
      run(async () => {
        if (dirty) {
          status.textContent = 'Save your changes before testing.';
          return;
        }
        status.textContent = 'Testing saved email settings…';
        const result = await api(endpoint, 'POST', {});
        status.textContent = result.message;
      });
  }
}
