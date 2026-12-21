import { formatQuantity } from './ui-utils.js';
import { readFieldFiles } from './field-drafts.js?v=machineretry1';
import { taskSnapshotsHtml } from './tasks-ui.js?v=fielddrafts1';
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
        second: '2-digit',
      }).format(new Date(v))
    : 'Not recorded';
const labels = {
  report_date: 'Report date',
  activity: 'Work completed',
  quantity: 'Quantity',
  unit: 'Unit',
  workers: 'Workers',
  weather: 'Weather',
  notes: 'Site notes',
};
export async function openReport({ id, api, modal, close, refresh, toast, projectName }) {
  try {
    const detail = await api('daily_reports/' + id),
      r = detail.report;
    modal(
      `<div class="modal-header"><div><h2>Daily progress report</h2><p class="sub">${e(projectName(r.project_id))} · ${date(r.report_date)}</p></div><button data-close aria-label="Close">×</button></div><div class="report-content"><div class="report-title"><h2>${e(r.activity)}</h2><span class="badge ${e(r.status)}">${e(r.status)}</span></div><h3>Work details and site notes</h3><p class="report-notes">${e(r.notes) || 'No notes provided.'}</p>${reportMediaHtml(r.attachments || [])}${taskSnapshotsHtml(r.task_snapshots || [])}<div class="report-facts"><div><small>Completed quantity</small><b>${r.quantity == null ? 'Not recorded' : formatQuantity(r.quantity) + ' ' + e(r.unit)}</b></div><div><small>Workers on site</small><b>${e(r.workers)}</b></div><div><small>Weather</small><b>${e(r.weather)}</b></div><div><small>Revision</small><b>${r.version}</b></div></div><h2>Submission & review</h2><dl class="report-people"><div><dt>Submitted by</dt><dd>${e(r.submitted_by_name)}</dd><small>${time(r.created_at)}</small></div><div><dt>Last updated by</dt><dd>${e(r.updated_by_name)}</dd><small>${time(r.updated_at || r.created_at)}</small></div><div><dt>${r.status === 'Approved' ? 'Approved by' : r.status === 'Rejected' ? 'Rejected by' : 'Reviewer'}</dt><dd>${e(r.reviewed_by_name)}</dd><small>${r.status === 'Pending' ? 'Awaiting review' : time(r.reviewed_at)}</small></div></dl><h2>Report history</h2><p class="accounts-note">Names and roles below are preserved at the time of each action. Times are shown in Nepal time.</p><div class="report-timeline">${
        detail.history
          .map(
            (h) =>
              `<div class="report-event"><div class="report-event-head"><b>${e(h.action)}</b><span>Revision ${h.report_version}</span></div><p>${e(h.actor_name)} <small>· ${e(h.actor_role.replaceAll('_', ' '))}</small></p><small>${time(h.created_at)}</small>${
                Object.keys(h.changes || {}).length
                  ? `<dl class="report-changes">${Object.entries(h.changes)
                      .map(
                        ([key, v]) =>
                          `<div><dt>${e(labels[key] || key)}</dt><dd><span>${e(v.before) || '(empty)'}</span> → <b>${e(v.after) || '(empty)'}</b></dd></div>`,
                      )
                      .join('')}</dl>`
                  : ''
              }</div>`,
          )
          .join('') ||
        '<p class="summary-note">Earlier history was not recorded for this legacy/sample report. New updates and reviews will be tracked.</p>'
      }</div></div><div class="modal-footer">${detail.can_edit ? '<button class="btn secondary" id="edit-report">Edit pending report</button>' : ''}${detail.can_review ? '<button class="btn secondary" data-report-decision="Rejected">Reject report</button><button class="btn" data-report-decision="Approved">Approve report</button>' : ''}</div>`,
    );
    document.querySelector('#edit-report')?.addEventListener('click', () => edit(r));
    document.querySelectorAll('[data-report-decision]').forEach(
      (b) =>
        (b.onclick = async () => {
          b.disabled = true;
          try {
            await api('daily_reports/' + id, 'PATCH', {
              status: b.dataset.reportDecision,
              version: r.version,
            });
            await refresh();
            await openReport({ id, api, modal, close, refresh, toast, projectName });
            toast('Report review recorded');
          } catch (err) {
            toast(err.message);
            b.disabled = false;
          }
        }),
    );
    function edit(r) {
      modal(
        `<form id="edit-report-form"><div class="modal-header"><h2>Edit pending report</h2><button type="button" data-close aria-label="Close">×</button></div><div class="form-grid">${[
          ['report_date', 'Report date', 'date'],
          ['activity', 'Work completed', 'text'],
          ['quantity', 'Quantity', 'number'],
          ['unit', 'Unit', 'text'],
          ['workers', 'Workers', 'number'],
          ['weather', 'Weather', 'text'],
        ]
          .map(
            ([key, label, type]) =>
              `<label class="field">${label}<input name="${key}" type="${type}" value="${e(key === 'report_date' ? date(r[key]) : r[key])}" ${type === 'number' ? `min="0" step="${key === 'workers' ? 1 : 'any'}"` : ''} maxlength="2000" ${['quantity', 'unit'].includes(key) ? '' : 'required'}></label>`,
          )
          .join(
            '',
          )}<label class="field wide">Site notes<textarea name="notes" maxlength="2000" rows="4">${e(r.notes)}</textarea></label>${reportMediaInput()}<p class="accounts-note wide">This creates a new revision with your name and the changed fields. Reviewed reports are locked. You cannot approve your own submission or latest update.</p></div><p class="form-error" id="report-edit-error" role="alert"></p><div class="modal-footer"><button class="btn">Save report revision</button></div></form>`,
      );
      document.querySelector('#edit-report-form').onsubmit = async (ev) => {
        ev.preventDefault();
        const button = ev.submitter;
        button.disabled = true;
        try {
          await api('daily_reports/' + id + '/content', 'PATCH', {
            ...Object.fromEntries(new FormData(ev.target)),
            version: r.version,
          });
          await refresh();
          await openReport({ id, api, modal, close, refresh, toast, projectName });
          toast('Report revision saved');
        } catch (err) {
          const error = document.querySelector('#report-edit-error');
          if (error) error.textContent = err.message;
          button.disabled = false;
        }
      };
    }
  } catch (err) {
    toast(err.message);
  }
}

export function reportMediaInput() {
  return '<label class="field wide">Site photos & videos (optional)<input type="file" name="site_media" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm" multiple><small>Up to 6 files per submission, 20 MB total. JPG, PNG, WebP, MP4 or WebM. Attachments stay with this report and its review history.</small></label>';
}
export async function readReportFiles(form) {
  return readFieldFiles(form, form.elements.site_media?.files || []);
}
function reportMediaHtml(files) {
  if (!files.length) return '';
  return `<section class="report-visuals"><h2>Site photos & videos</h2><div class="report-media-grid">${files.map((f) => `<figure>${f.type.startsWith('image/') ? `<a href="/api/report-media/${e(f.id)}" target="_blank" rel="noopener"><img src="/api/report-media/${e(f.id)}" alt="${e(f.name)}" loading="lazy"></a>` : `<video src="/api/report-media/${e(f.id)}" controls playsinline preload="metadata" aria-label="${e(f.name)}"></video>`}<figcaption>${e(f.name)}<small>${(f.size / 1024 / 1024).toFixed(2)} MB · ${time(f.created_at)}</small></figcaption></figure>`).join('')}</div></section>`;
}
