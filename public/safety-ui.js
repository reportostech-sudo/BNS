import { canReviewSubmission } from './review-access.js';
import { readFieldFiles } from './field-drafts.js?v=machineretry1';
const e = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const day = (v) => String(v || '').slice(0, 10),
  today = () =>
    new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kathmandu',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
const uploadInput =
  '<label class="field wide">Photos / PDF action evidence<input name="files" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" multiple><small>Up to 5 files, 5 MB each / 10 MB total per submission.</small></label>';
async function files(form) {
  return readFieldFiles(form, form.elements.files.files, {
    maxFiles: 5,
    maxTotal: 10 * 1024 * 1024,
    maxFile: 5 * 1024 * 1024,
  });
}
export async function loadSafety(ctx) {
  const {
    root,
    api,
    modal,
    close,
    toast,
    user,
    projects,
    packages,
    enhanceDataTables,
    csrf,
    company,
  } = ctx;
  if (!root) return;
  try {
    const data = await api('safety');
    if (!root.isConnected) return;
    ctx.onUpdate?.(data);
    let selected = ctx.projectId || '',
      status = 'Open';
    const form = (title, body, submit) => {
      modal(
        `<form id="safety-form"><div class="modal-header"><h2>${e(title)}</h2><button type="button" data-close>×</button></div><div class="form-grid">${body}${uploadInput}</div><p class="form-error" role="alert"></p><div class="modal-footer"><button type="button" class="btn secondary" data-close>Cancel</button><button class="btn">Save</button></div></form>`,
      );
      const f = document.querySelector('#safety-form');
      f.onsubmit = async (ev) => {
        ev.preventDefault();
        ev.submitter.disabled = true;
        try {
          const submitted = await submit({
            ...Object.fromEntries(new FormData(f)),
            attachments: await files(f),
          });
          close();
          if (submitted?.offline_queued) return;
          await loadSafety(ctx);
          toast('Safety record saved');
        } catch (error) {
          f.querySelector('.form-error').textContent = error.message;
          ev.submitter.disabled = false;
        }
      };
      return f;
    };
    const detail = (r) => {
      const review =
          data.can_review &&
          canReviewSubmission(user, r.requested_by, r.updated_by) &&
          r.status === 'Ready for closure',
        correct = data.can_submit && ['Open', 'Action required'].includes(r.status);
      modal(
        `<div class="modal-header"><div><h2>${e(r.title)}</h2><p class="sub">${e(r.type)} · ${e(r.status)}</p></div><button type="button" data-close>×</button></div><div class="detail-body"><p><b>Site:</b> ${e(r.location)}<br><b>Event date:</b> ${day(r.occurred_on)}<br><b>Reference:</b> ${e(r.reference || 'Not specified')}<br><b>Risk score:</b> ${e(r.risk_score)} / 25 (likelihood ${e(r.likelihood)} × impact ${e(r.impact)})<br><b>Responsible:</b> ${e(r.responsible_person)} · Due ${day(r.due_date)}</p><p><b>Control plan:</b><br>${e(r.control_plan)}</p><div class="task-files">${r.attachments.map((a) => `<a href="/api/safety-files/${encodeURIComponent(a.id)}" target="_blank" rel="noopener">${a.type.startsWith('image/') ? `<img src="/api/safety-files/${encodeURIComponent(a.id)}" alt="${e(a.name)}" loading="lazy">` : ''}<span>${e(a.name)} ↗</span></a>`).join('')}</div><h3>Action & verification history</h3>${r.history.map((h) => `<article class="report-event"><b>${e(h.action)} · ${e(h.actor_name)}</b><p>${e(h.note)}</p><small>${new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kathmandu', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(h.at))} · ${e(h.actor_role)}</small><p>${h.attachments.length} evidence files</p></article>`).join('')}<p class="accounts-note">Reviews require a different authorized user from the reporter/latest action author. Closing an item records verification; it does not issue a work permit or authorize work to resume.</p></div><div class="modal-footer">${review ? '<button class="btn secondary" id="safety-review">Verify action closure</button>' : ''}${correct ? '<button class="btn" id="safety-correct">Submit action for closure verification</button>' : ''}<button type="button" class="btn secondary" data-close>Close</button></div>`,
      );
      document
        .querySelector('#safety-review')
        ?.addEventListener('click', () =>
          form(
            'Closure verification',
            '<label class="field wide">Decision<select name="status"><option>Closed</option><option>Action required</option></select></label><label class="field wide">Verification findings<textarea name="note" maxlength="2000" required rows="4"></textarea></label>',
            (b) => api('safety/' + r.id, 'PATCH', { ...b, action: 'review', version: r.version }),
          ),
        );
      document
        .querySelector('#safety-correct')
        ?.addEventListener('click', () =>
          form(
            'Mitigation action completed',
            '<label class="field wide">Describe actions taken and evidence<textarea name="note" maxlength="2000" required rows="4"></textarea></label>',
            (b) => api('safety/' + r.id, 'PATCH', { ...b, action: 'correct', version: r.version }),
          ),
        );
    };
    const draw = () => {
      const rows = data.records
        .filter(
          (r) =>
            (!selected || r.project_id === selected) &&
            (status === 'All' ||
              (status === 'Closed' ? r.status === 'Closed' : r.status !== 'Closed')),
        )
        .sort(
          (a, b) =>
            (Number(b.risk_score) >= 15) - (Number(a.risk_score) >= 15) ||
            String(a.due_date).localeCompare(String(b.due_date)),
        );
      root.innerHTML = `<div class="timeline-heading"><div><h2>Safety & risks</h2><p class="accounts-note">Track hazards, incidents and project risks through mitigation and independent closure. All dates are shown.</p></div>${data.can_submit ? '<button class="btn" id="safety-new">+ Report safety item</button>' : ''}</div>${ctx.projectId ? '' : `<label class="field">Project<select id="safety-project"><option value="">All assigned projects</option>${projects.map((p) => `<option value="${e(p.id)}" ${p.id === selected ? 'selected' : ''}>${e(p.name)}</option>`).join('')}</select></label>`}<div class="tabbar">${['Open', 'Closed', 'All'].map((s) => `<button data-safety-status="${s}" class="${status === s ? 'active' : ''}">${s}</button>`).join('')}</div><div class="table-wrap"><table><thead><tr><th>Safety item / project</th><th>Site / reference</th><th>Responsible / due</th><th>Status</th><th>Evidence</th></tr></thead><tbody>${rows.map((r) => `<tr><td><button class="report-link" data-safety-id="${r.id}">${e(r.title)}</button><small>${e(projects.find((p) => p.id === r.project_id)?.name)} · ${e(r.type)}</small></td><td>${e(r.location)}<br>${e(r.reference)}</td><td>${e(r.responsible_person)}<br>${day(r.due_date)}${r.status !== 'Closed' && day(r.due_date) < today() ? '<br><b>Overdue</b>' : ''}</td><td>${e(r.status)}<br>Risk score ${e(r.risk_score)} / 25${Number(r.risk_score) >= 15 ? ' · High' : ''}</td><td>${r.attachments.length} files</td></tr>`).join('') || '<tr><td colspan="5" class="empty">No safety records in this view.</td></tr>'}</tbody></table></div>`;
      enhanceDataTables({ root, csrf, company, page: 'Safety register', toast });
      root.querySelector('#safety-project')?.addEventListener('change', (ev) => {
        selected = ev.target.value;
        draw();
      });
      root.querySelectorAll('[data-safety-status]').forEach(
        (b) =>
          (b.onclick = () => {
            status = b.dataset.safetyStatus;
            draw();
          }),
      );
      root
        .querySelectorAll('[data-safety-id]')
        .forEach(
          (b) => (b.onclick = () => detail(data.records.find((r) => r.id === b.dataset.safetyId))),
        );
      root.querySelector('#safety-new')?.addEventListener('click', () => {
        const f = form(
          'Report hazard, incident or project risk',
          `<label class="field">Project<select name="project_id">${projects
            .filter((p) => !ctx.projectId || p.id === ctx.projectId)
            .map(
              (p) =>
                `<option value="${e(p.id)}" ${p.id === selected ? 'selected' : ''}>${e(p.name)}</option>`,
            )
            .join(
              '',
            )}</select></label><label class="field">Item type<select name="type"><option>Hazard</option><option>Incident</option><option>Near miss</option><option>Project risk</option></select></label><label class="field wide">Work package (optional)<select name="cost_code_id"></select></label>${[
            ['title', 'Hazard / incident / risk title'],
            ['location', 'Location / floor / chainage'],
            ['reference', 'Incident / risk reference'],
            ['responsible_person', 'Person responsible'],
            ['occurred_on', 'Event / identified date', 'date'],
            ['due_date', 'Action due date', 'date'],
          ]
            .map(
              ([key, label, type = 'text']) =>
                `<label class="field">${label}<input name="${key}" type="${type}" ${key === 'reference' ? '' : 'required'} ${type === 'date' ? `value="${today()}"` : ''} maxlength="${key === 'location' || key === 'reference' ? 300 : 200}"></label>`,
            )
            .join(
              '',
            )}<label class="field">Likelihood (1 low – 5 high)<select name="likelihood">${[1, 2, 3, 4, 5].map((n) => `<option>${n}</option>`).join('')}</select></label><label class="field">Impact (1 low – 5 high)<select name="impact">${[1, 2, 3, 4, 5].map((n) => `<option>${n}</option>`).join('')}</select></label><label class="field wide">Risk description and control plan<textarea name="control_plan" maxlength="2000" rows="3" required placeholder="Describe the hazard or incident, likely consequences, immediate actions and planned mitigation…"></textarea></label>`,
          (b) => api('safety', 'POST', b),
        );
        const update = () => {
          f.elements.cost_code_id.innerHTML =
            '<option value="">General project</option>' +
            packages
              .filter((p) => p.project_id === f.elements.project_id.value && p.active !== false)
              .map((p) => `<option value="${p.id}">${e(p.code + ' · ' + p.name)}</option>`)
              .join('');
        };
        f.elements.project_id.onchange = update;
        update();
      });
    };
    draw();
  } catch (error) {
    if (root.isConnected) root.innerHTML = `<p class="form-error">${e(error.message)}</p>`;
  }
}
