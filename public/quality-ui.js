import { canReviewSubmission } from './review-access.js';
import { readFieldFiles } from './field-drafts.js?v=machineretry1';
import { loadLaboratoryTests } from './laboratory-tests-ui.js?v=own-review1';
let qualitySection = 'inspections';
export function selectQualitySection(section) {
  qualitySection = section === 'laboratory' ? 'laboratory' : 'inspections';
}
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
  '<label class="field wide">Photos / PDF test evidence<input name="files" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" multiple><small>Up to 5 files, 5 MB each / 10 MB total per submission.</small></label>';
async function files(form) {
  return readFieldFiles(form, form.elements.files.files, {
    maxFiles: 5,
    maxTotal: 10 * 1024 * 1024,
    maxFile: 5 * 1024 * 1024,
  });
}
export async function loadQuality(ctx) {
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
    const data = await api('quality');
    if (!root.isConnected) return;
    ctx.onUpdate?.(data);
    const sectionNav = () =>
      `<div class="quality-sections" aria-label="Quality register"><button class="btn ${qualitySection === 'inspections' ? '' : 'secondary'}" data-quality-section="inspections">Site inspections</button><button class="btn ${qualitySection === 'laboratory' ? '' : 'secondary'}" data-quality-section="laboratory">Laboratory tests</button></div>`;
    const bindSectionNav = () =>
      root.querySelectorAll('[data-quality-section]').forEach((button) => {
        button.onclick = () => {
          qualitySection = button.dataset.qualitySection;
          loadQuality(ctx);
        };
      });
    if (qualitySection === 'laboratory') {
      root.innerHTML = sectionNav();
      bindSectionNav();
      await loadLaboratoryTests({ ...ctx, reloadQuality: () => loadQuality(ctx) }, data.records);
      return;
    }
    let selected = ctx.projectId || '',
      status = 'Open';
    const form = (title, body, submit) => {
      modal(
        `<form id="quality-form"><div class="modal-header"><h2>${e(title)}</h2><button type="button" data-close>×</button></div><div class="form-grid">${body}${uploadInput}</div><p class="form-error" role="alert"></p><div class="modal-footer"><button type="button" class="btn secondary" data-close>Cancel</button><button class="btn">Save</button></div></form>`,
      );
      const f = document.querySelector('#quality-form');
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
          await loadQuality(ctx);
          toast('Quality record saved');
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
          ['Requested', 'Ready for reinspection'].includes(r.status),
        correct = data.can_submit && r.status === 'Rework required';
      modal(
        `<div class="modal-header"><div><h2>${e(r.title)}</h2><p class="sub">${e(r.type)} · ${e(r.status)}</p></div><button type="button" data-close>×</button></div><div class="detail-body"><p><b>Site:</b> ${e(r.location)}<br><b>Drawing / revision:</b> ${e(r.drawing_reference || 'Not specified')}<br><b>Responsible:</b> ${e(r.responsible_person)} · Due ${day(r.due_date)}</p><p><b>Acceptance criteria / test:</b><br>${e(r.acceptance_criteria)}</p><div class="task-files">${r.attachments.map((a) => `<a href="/api/quality-files/${encodeURIComponent(a.id)}" target="_blank" rel="noopener">${a.type.startsWith('image/') ? `<img src="/api/quality-files/${encodeURIComponent(a.id)}" alt="${e(a.name)}" loading="lazy">` : ''}<span>${e(a.name)} ↗</span></a>`).join('')}</div><h3>Inspection & corrective-action history</h3>${r.history.map((h) => `<article class="report-event"><b>${e(h.action)} · ${e(h.actor_name)}</b><p>${e(h.note)}</p><small>${new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kathmandu', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(h.at))} · ${e(h.actor_role)}</small><p>${h.attachments.length} evidence files</p></article>`).join('')}<p class="accounts-note">Reviews require a different authorized user from the requester/latest corrective-work author. Passing an inspection does not automatically approve BOQ measurements, bills or milestone progress.</p></div><div class="modal-footer">${review ? '<button class="btn secondary" id="quality-review">Record inspection decision</button>' : ''}${correct ? '<button class="btn" id="quality-correct">Submit correction for reinspection</button>' : ''}<button type="button" class="btn secondary" data-close>Close</button></div>`,
      );
      document
        .querySelector('#quality-review')
        ?.addEventListener('click', () =>
          form(
            'Inspection decision',
            '<label class="field wide">Decision<select name="status"><option>Passed</option><option>Rework required</option></select></label><label class="field wide">Findings / test result<textarea name="note" maxlength="2000" required rows="4"></textarea></label>',
            (b) => api('quality/' + r.id, 'PATCH', { ...b, action: 'review', version: r.version }),
          ),
        );
      document
        .querySelector('#quality-correct')
        ?.addEventListener('click', () =>
          form(
            'Corrective work completed',
            '<label class="field wide">Describe corrective work and evidence<textarea name="note" maxlength="2000" required rows="4"></textarea></label>',
            (b) => api('quality/' + r.id, 'PATCH', { ...b, action: 'correct', version: r.version }),
          ),
        );
    };
    const draw = () => {
      const rows = data.records
        .filter(
          (r) =>
            (!selected || r.project_id === selected) &&
            (status === 'All' ||
              (status === 'Passed' ? r.status === 'Passed' : r.status !== 'Passed')),
        )
        .sort((a, b) => String(a.due_date).localeCompare(String(b.due_date)));
      root.innerHTML = `<div class="timeline-heading"><div><h2>Quality & inspections</h2><p class="accounts-note">Request work inspections, keep test evidence, and track rejected work until it passes reinspection. All dates are shown.</p></div>${data.can_submit ? '<button class="btn" id="quality-new">+ Request inspection</button>' : ''}</div>${ctx.projectId ? '' : `<label class="field">Project<select id="quality-project"><option value="">All assigned projects</option>${projects.map((p) => `<option value="${e(p.id)}" ${p.id === selected ? 'selected' : ''}>${e(p.name)}</option>`).join('')}</select></label>`}<div class="tabbar">${['Open', 'Passed', 'All'].map((s) => `<button data-quality-status="${s}" class="${status === s ? 'active' : ''}">${s}</button>`).join('')}</div><div class="table-wrap"><table><thead><tr><th>Inspection / project</th><th>Site / drawing</th><th>Responsible / due</th><th>Status</th><th>Evidence</th></tr></thead><tbody>${rows.map((r) => `<tr><td><button class="report-link" data-quality-id="${r.id}">${e(r.title)}</button><small>${e(projects.find((p) => p.id === r.project_id)?.name)} · ${e(r.type)}</small></td><td>${e(r.location)}<br>${e(r.drawing_reference)}</td><td>${e(r.responsible_person)}<br>${day(r.due_date)}${r.status !== 'Passed' && day(r.due_date) < today() ? '<br><b>Overdue</b>' : ''}</td><td>${e(r.status)}</td><td>${r.attachments.length} files</td></tr>`).join('') || '<tr><td colspan="5" class="empty">No inspections in this view.</td></tr>'}</tbody></table></div>`;
      root.innerHTML = sectionNav() + root.innerHTML;
      bindSectionNav();
      enhanceDataTables({ root, csrf, company, page: 'Quality inspections', toast });
      root.querySelector('#quality-project')?.addEventListener('change', (ev) => {
        selected = ev.target.value;
        draw();
      });
      root.querySelectorAll('[data-quality-status]').forEach(
        (b) =>
          (b.onclick = () => {
            status = b.dataset.qualityStatus;
            draw();
          }),
      );
      root
        .querySelectorAll('[data-quality-id]')
        .forEach(
          (b) => (b.onclick = () => detail(data.records.find((r) => r.id === b.dataset.qualityId))),
        );
      root.querySelector('#quality-new')?.addEventListener('click', () => {
        const f = form(
          'Request site inspection',
          `<label class="field">Project<select name="project_id">${projects
            .filter((p) => !ctx.projectId || p.id === ctx.projectId)
            .map(
              (p) =>
                `<option value="${e(p.id)}" ${p.id === selected ? 'selected' : ''}>${e(p.name)}</option>`,
            )
            .join(
              '',
            )}</select></label><label class="field">Inspection type<select name="type"><option>Work inspection</option><option>Material test</option><option>Site test</option></select></label><label class="field wide">Work package (optional)<select name="cost_code_id"></select></label>${[
            ['title', 'Inspection title'],
            ['location', 'Location / floor / chainage'],
            ['drawing_reference', 'Drawing number and revision'],
            ['responsible_person', 'Person responsible'],
            ['due_date', 'Required inspection / correction date', 'date'],
          ]
            .map(
              ([key, label, type = 'text']) =>
                `<label class="field">${label}<input name="${key}" type="${type}" ${key === 'drawing_reference' ? '' : 'required'} ${type === 'date' ? `value="${today()}"` : ''} maxlength="${key === 'location' || key === 'drawing_reference' ? 300 : 200}"></label>`,
            )
            .join(
              '',
            )}<label class="field wide">Acceptance criteria / required test<textarea name="acceptance_criteria" maxlength="2000" rows="3" required placeholder="e.g. Concrete strength test, pipe pressure test, compaction test, reinforcement check against drawing revision…"></textarea></label>`,
          (b) => api('quality', 'POST', b),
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
