const esc = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
export function aiSettingsCard(settings, events, isDirector) {
  const status = settings.enabled ? 'Enabled' : 'Disabled';
  return `<div class="card ai-settings-card"><div class="card-head"><div><h2>In-house AI assistant</h2><p>Connect a private OpenAI-compatible server such as llama.cpp or vLLM.</p></div><span class="badge ${settings.enabled ? 'Approved' : 'Pending'}">${status}</span></div>${isDirector ? `<form id="ai-settings-form"><div class="form-grid"><label class="field wide">Local AI server URL<input name="base_url" value="${esc(settings.base_url)}" placeholder="http://127.0.0.1:8080/v1" required></label><label class="field">Model name<input name="model" value="${esc(settings.model)}" required maxlength="120"></label><label class="field">Response language<input name="language" value="${esc(settings.language)}" maxlength="120"></label><label class="field">Request timeout (seconds)<input name="timeout_seconds" type="number" min="10" max="120" value="${esc(settings.timeout_seconds)}" required></label><label class="check-row"><input name="enabled" type="checkbox" ${settings.enabled ? 'checked' : ''}> Enable report drafting</label><p class="accounts-note wide">Only localhost and private office-network IP addresses are accepted. The AI creates drafts; staff must review and save them.</p></div><p id="ai-settings-message" class="form-error" role="status"></p><div class="ai-settings-actions"><button class="btn" type="submit">Save AI settings</button><button class="btn secondary" type="button" id="ai-test-connection">Test connection</button></div></form>` : `<p class="accounts-note">A director controls the AI server configuration. Your role can use report drafting only when daily-report creation is permitted.</p>`}${
    isDirector
      ? `<details class="ai-audit"><summary>AI audit trail · ${events.length} recent events</summary>${
          events
            .slice(0, 10)
            .map(
              (x) =>
                `<p><b>${esc(x.action.replaceAll('_', ' '))}</b> · ${esc(x.user_name || 'Former user')}<br><small>${new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kathmandu', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(x.created_at))} · ${esc(x.details?.model || '')}</small></p>`,
            )
            .join('') || '<p>No AI activity yet.</p>'
        }</details>`
      : ''
  }</div>`;
}
export function bindAiSettings({ api, settingsChanged, toast }) {
  const form = document.querySelector('#ai-settings-form');
  if (!form) return;
  const message = document.querySelector('#ai-settings-message');
  form.onsubmit = async (e) => {
    e.preventDefault();
    const button = e.submitter;
    button.disabled = true;
    try {
      const fd = new FormData(form);
      const settings = await api('ai/settings', 'PATCH', {
        ...Object.fromEntries(fd),
        enabled: fd.has('enabled'),
      });
      message.textContent = '';
      await settingsChanged(settings);
      toast('AI settings saved');
    } catch (err) {
      message.textContent = err.message;
      button.disabled = false;
    }
  };
  document.querySelector('#ai-test-connection').onclick = async (e) => {
    e.target.disabled = true;
    message.textContent = 'Testing the local model…';
    try {
      const result = await api('ai/health', 'POST', {});
      message.textContent = `Connected to ${result.model} in ${result.latency_ms} ms.`;
      toast('Local AI connection successful');
    } catch (err) {
      message.textContent = err.message;
    } finally {
      e.target.disabled = false;
    }
  };
}
export function addAiReportDrafting(form, { api, settings }) {
  if (!settings.enabled) return;
  const box = document.createElement('section');
  box.className = 'ai-draft-box wide';
  box.innerHTML =
    '<div><b>AI report draft</b><p>Describe today’s work, problems and follow-up in your own words. The local AI will prepare editable fields.</p></div><label class="field wide">Site update for AI<textarea id="ai-site-notes" rows="4" maxlength="4000" placeholder="Example: 12 workers completed shuttering on the first floor. Rain stopped work after 3 PM. Cement delivery is delayed."></textarea></label><button class="btn secondary" type="button" id="generate-ai-draft">Generate draft</button><p id="ai-draft-status" class="accounts-note" role="status">Draft only · nothing is saved until you review and submit.</p>';
  form.querySelector('.form-grid').prepend(box);
  document.querySelector('#generate-ai-draft').onclick = async (e) => {
    const status = document.querySelector('#ai-draft-status'),
      notes = document.querySelector('#ai-site-notes').value.trim();
    if (!notes) {
      status.textContent = 'Enter a site update first.';
      return;
    }
    e.target.disabled = true;
    status.textContent = 'Preparing a role-scoped draft on the local AI server…';
    try {
      const result = await api('ai/daily-report-draft', 'POST', {
          project_id: form.elements.project_id.value,
          report_date: form.elements.report_date.value,
          site_notes: notes,
        }),
        d = result.draft;
      for (const key of ['activity', 'workers', 'weather', 'notes'])
        form.elements[key].value = d[key] ?? '';
      form.elements.quantity.value = d.quantity ?? '';
      form.elements.unit.value = d.unit ?? '';
      status.innerHTML = `Draft generated with <b>${esc(result.provenance.model)}</b>. Review every field before saving.${d.warnings.length ? '<br><b>Check:</b> ' + d.warnings.map(esc).join(' · ') : ''}`;
    } catch (err) {
      status.textContent = err.message;
    } finally {
      e.target.disabled = false;
    }
  };
}
