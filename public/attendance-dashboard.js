import { workStageOptions } from './work-stage-selection.js';
const agreedHours = (worker, day) => {
  const rates = (worker.rate_history || [])
    .filter((r) => r.effective_date <= day)
    .sort((a, b) => b.effective_date.localeCompare(a.effective_date));
  return rates[0]?.standard_hours || worker.standard_hours || 8;
};
const e = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
export function attendanceDashboard({ records, projects, can, day }) {
  if (!can('view:labour') || !can('create:attendance')) return '';
  const active = records.workers.filter((w) => w.active),
    marked = records.attendance.filter(
      (a) => a.status === 'Recorded' && String(a.work_date).slice(0, 10) === day,
    ),
    ids = new Set(marked.map((a) => a.worker_id));
  return `<section class="card" style="margin-top:22px"><div class="card-head"><div><h2>Today's worker attendance</h2><p>${e(day)} · ${active.filter((w) => !ids.has(w.id)).length} workers unmarked · ${marked.filter((a) => ['Present', 'Half day'].includes(a.attendance_status)).length} present</p></div><button class="btn" id="dashboard-mark-attendance">Mark attendance</button></div><details style="padding:0 20px 18px"><summary>View today's records (${marked.length})</summary><div style="max-height:260px;overflow:auto">${marked.map((a) => `<p><strong>${e(records.workers.find((w) => w.id === a.worker_id)?.name)}</strong> · ${e(a.attendance_status)}<br><small>${e(projects.find((p) => p.id === a.project_id)?.name)} · ${e(a.stage_title || 'Stage not recorded')} · ${e(a.hours)} hours</small>${a.work_description ? `<small class="attendance-work-note">Work: ${e(a.work_description)}</small>` : ''}</p>`).join('') || '<p>No attendance recorded today.</p>'}</div></details></section>`;
}
export function openDashboardAttendance({
  records,
  projects,
  can,
  day,
  modal,
  close,
  api,
  refresh,
  toast,
  stageId,
  onSaved,
}) {
  if (!can('view:labour') || !can('create:attendance')) return;
  modal(
    `<form id="dashboard-attendance-form"><div class="modal-header"><h2>Today's worker attendance</h2><button type="button" data-close aria-label="Close">×</button></div><div class="form-grid"><label class="field">Project<select name="project_id">${projects.map((p) => `<option value="${e(p.id)}">${e(p.name)}</option>`).join('')}</select></label><label class="field">Date<input value="${e(day)}" disabled></label><label class="field wide">Work stage<select name="milestone_id"></select><small>The running work package is selected when there is one. Choose a different running stage for this group when needed.</small></label><details class="wide attendance-common-work"><summary>Common work for all selected workers (optional)</summary><label class="field">Work / location<textarea name="work_description" maxlength="1000" rows="2" placeholder="Used when an individual work description is blank"></textarea><small>Individual worker descriptions take priority.</small></label></details><div class="wide attendance-workers-section"><div class="attendance-workers-heading"><h3>Workers</h3><span>Select workers, confirm hours and enter their activity.</span></div><div id="dashboard-muster-rows"></div></div><p class="accounts-note wide">Select workers who attended and confirm their actual regular hours. Use Labour → Daily muster for half days, absences and overtime. Wage rates and verification follow the existing rules.</p></div><p id="dashboard-attendance-error" class="form-error" role="alert"></p><div class="modal-footer"><button type="button" class="btn secondary" data-close>Cancel</button><button class="btn">Save selected as present</button></div></form>`,
  );
  const form = document.querySelector('#dashboard-attendance-form'),
    draw = () => {
      const project = form.elements.project_id.value,
        { stages, preferred } = workStageOptions(
          (records.attendance_stages || []).filter((stage) => stage.project_id === project),
          day,
          { runningOnly: true },
        );
      const stagePicker = form.elements.milestone_id;
      stagePicker.innerHTML =
        '<option value="">' +
        (stages.length ? 'Select work stage' : 'No running stage') +
        '</option>' +
        stages.map((m) => '<option value="' + e(m.id) + '">' + e(m.title) + '</option>').join('');
      stagePicker.value = preferred.length === 1 ? preferred[0].id : '';
      stagePicker.required = stages.length > 0;
      if (stageId) {
        const linked = (records.attendance_stages || []).find((s) => s.id === stageId);
        form.elements.milestone_id.innerHTML =
          '<option value="' +
          e(stageId) +
          '">' +
          e(linked?.title || 'Selected stage') +
          '</option>';
        form.elements.milestone_id.disabled = true;
        form.elements.milestone_id.required = false;
      }
      const workers = records.workers.filter(
        (w) =>
          w.active &&
          w.project_id === project &&
          !records.attendance.some(
            (a) =>
              a.worker_id === w.id &&
              a.status === 'Recorded' &&
              String(a.work_date).slice(0, 10) === day,
          ),
      );
      document.querySelector('#dashboard-muster-rows').innerHTML =
        workers
          .map(
            (w) =>
              `<div class="muster-row dashboard-muster-row" data-worker="${e(w.id)}"><label class="check-row"><input type="checkbox" data-include><span>${e(w.name)}<small>${e(w.trade)} · ${e(w.code)}</small></span></label><label>Regular hours<input data-hours type="number" min="0.01" max="12" step="0.01" value="${e(agreedHours(w, day))}"></label><label class="worker-work-field">Work done / activity<textarea data-worker-work maxlength="1000" rows="2" aria-label="Work done by ${e(w.name)}" placeholder="e.g. Foundation rebar fixing, brickwork, site clearance"></textarea></label></div>`,
          )
          .join('') ||
        '<p>All active workers are marked, or no workers are registered for this site.</p>';
    };
  form.elements.project_id.onchange = draw;
  draw();
  form.onsubmit = async (event) => {
    event.preventDefault();
    const entries = [...form.querySelectorAll('[data-worker]')]
      .filter((row) => row.querySelector('[data-include]').checked)
      .map((row) => ({
        worker_id: row.dataset.worker,
        attendance_status: 'Present',
        work_status: 'Working',
        hours: row.querySelector('[data-hours]').value,
        overtime_hours: 0,
        milestone_id: stageId || form.elements.milestone_id.value,
        work_description:
          row.querySelector('[data-worker-work]').value.trim() ||
          form.elements.work_description.value.trim(),
      }));
    if (!entries.length || entries.length > 100) {
      document.querySelector('#dashboard-attendance-error').textContent = 'Select 1–100 workers.';
      return;
    }
    event.submitter.disabled = true;
    try {
      const submitted = await api('labour/muster', 'POST', { work_date: day, entries });
      close();
      if (submitted?.offline_queued) return;
      await refresh();
      toast('Attendance recorded for ' + entries.length + ' workers');
      if (onSaved) await onSaved();
    } catch (error) {
      document.querySelector('#dashboard-attendance-error').textContent = error.message;
      event.submitter.disabled = false;
    }
  };
}
