import { workStageOptions } from './work-stage-selection.js';
import { canReviewSubmission } from './review-access.js';
import { formatQuantity, kathmanduToday } from './ui-utils.js';
import { siteReportTables } from './daily-site-report-format.js';
import { openSiteReportEditor } from './site-report-editor.js';
const esc = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (character) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character],
  );
const day = (value) => String(value || '').slice(0, 10);
const badge = (status) => `<span class="badge ${esc(status)}">${esc(status)}</span>`;

export async function loadSiteReportBuilder({
  root,
  api,
  modal,
  close,
  toast,
  projects,
  user,
  enhanceDataTables,
  csrf,
  company,
  entry,
  canViewHistory = false,
  openHistory,
  approvalOnly = false,
}) {
  if (!root) return;
  let result;
  const entryContext = entry?.stage || entry?.task;
  const defaultProject = projects.some((project) => project.id === entry?.projectId)
    ? entry.projectId
    : projects.length === 1
      ? projects[0].id
      : '';
  let selectedProject = defaultProject;
  let selectedDate = kathmanduToday();
  const canEdit = (report) =>
    report.status === 'Draft' &&
    (result.can_verify || (result.can_create && report.created_by === user.id));
  const projectName = (id) => projects.find((project) => project.id === id)?.name || 'Project';
  const reload = async () => {
    result = await api('site-report-builder');
    draw();
  };
  const draw = () => {
    root.innerHTML = `<div class="page-heading"><div><h1>Daily Site Report</h1><p class="sub">Generate, verify and approve the report for a project and date.</p></div>${canViewHistory ? '<button type="button" class="btn secondary" id="site-report-history">Daily progress history</button>' : ''}</div><section class="card report-builder-create"><div class="card-head"><div><h2>Generate daily report</h2><p>Attendance, timeline activity, store records and equipment logs fill the draft for the selected day.</p></div></div><form id="site-report-generate"><label class="field">Project<select name="project_id" required><option value="">Choose project</option>${projects.map((project) => `<option value="${project.id}">${esc(project.code + ' · ' + project.name)}</option>`).join('')}</select></label><label class="field">Report date<input name="report_date" type="date" max="${kathmanduToday()}" required></label>${!entryContext && result.work_stages?.length ? '<label class="field report-package-field" hidden>Work package<select name="milestone_id" aria-label="Work package"></select></label>' : ''}${entryContext && defaultProject ? `<p class="accounts-note wide">From ${entry.stage ? 'stage' : 'task'} <strong>${esc(entryContext.title)}</strong></p>` : ''}<button class="btn" ${result.can_create ? '' : 'disabled'}>Generate draft</button></form></section><section class="card"><div class="card-head"><div><h2>Generated site reports</h2><p>Draft, review, approval and downloadable document history</p></div></div><div class="table-wrap"><table><thead><tr><th>Project / date</th><th>Version</th><th>Captured records</th><th>Prepared by</th><th>Status</th><th></th></tr></thead><tbody>${
      (approvalOnly
        ? result.records.filter(
            (report) =>
              report.status === 'Pending' &&
              canReviewSubmission(user, report.created_by, report.verified_by),
          )
        : result.records
      )
        .map(
          (report) =>
            `<tr><td><strong>${esc(projectName(report.project_id))}</strong><small>${day(report.report_date)}</small></td><td>v${report.version}<small>Edit revision ${report.revision}</small></td><td>${(report.activity_lines || report.snapshot.works || report.snapshot.progress).length} work lines · ${report.snapshot.labour.summary.workers} workers · ${report.snapshot.equipment.length} equipment · ${report.snapshot.materials.length} material movements</td><td>${esc(report.created_by_name)}<small>${day(report.created_at)}</small></td><td>${badge(report.status)}</td><td><button class="linkbutton" data-site-report="${report.id}">Open report</button></td></tr>`,
        )
        .join('') || '<tr><td colspan="6" class="empty">No generated site reports yet.</td></tr>'
    }</tbody></table></div></section>`;
    const form = root.querySelector('#site-report-generate');
    if (approvalOnly) {
      root.querySelector('.page-heading')?.remove();
      root.querySelector('.report-builder-create')?.remove();
    }
    if (approvalOnly) return bindReports();
    form.elements.report_date.value = selectedDate;
    form.elements.project_id.value = selectedProject;
    form.elements.project_id.disabled = Boolean(entryContext && defaultProject);
    const packagePicker = form.elements.milestone_id;
    if (packagePicker) {
      const drawPackages = () => {
        const permitted = result.work_stages.filter(
          (stage) => stage.is_work_package && stage.project_id === form.elements.project_id.value,
        );
        const { stages, preferred } = workStageOptions(permitted, form.elements.report_date.value, {
          historical: form.elements.report_date.value < kathmanduToday(),
        });
        const previous = packagePicker.value;
        packagePicker.closest('label').hidden = !stages.length;
        packagePicker.innerHTML =
          '<option value="">Whole project</option>' +
          stages
            .map((stage) => `<option value="${esc(stage.id)}">${esc(stage.title)}</option>`)
            .join('');
        packagePicker.value = stages.some((stage) => stage.id === previous)
          ? previous
          : preferred.length === 1
            ? preferred[0].id
            : '';
      };
      form.elements.project_id.addEventListener('change', drawPackages);
      form.elements.report_date.addEventListener('change', drawPackages);
      drawPackages();
    }
    root.querySelector('#site-report-history')?.addEventListener('click', openHistory);
    form.onsubmit = async (event) => {
      event.preventDefault();
      event.submitter.disabled = true;
      try {
        selectedProject = form.elements.project_id.value;
        selectedDate = form.elements.report_date.value;
        const report = await api('site-report-builder', 'POST', {
          project_id: selectedProject,
          report_date: selectedDate,
          resume: true,
          ...(entry?.stage || packagePicker?.value
            ? { milestone_id: entry?.stage?.id || packagePicker.value }
            : {}),
          ...(entry?.task ? { task_id: entry.task.id } : {}),
        });
        await reload();
        if (!root.isConnected) return;
        if (entryContext && canEdit(report) && report.day_status !== 'No work') {
          edit(report, 'activity');
          toast('Daily Site Report draft opened');
        } else {
          open(report.id);
          toast(report.status === 'Draft' ? 'Site report draft opened' : 'Existing report opened');
        }
      } catch (error) {
        toast(error.message);
        event.submitter.disabled = false;
      }
    };
    bindReports();
  };
  const bindReports = () => {
    root
      .querySelectorAll('[data-site-report]')
      .forEach((button) => (button.onclick = () => open(button.dataset.siteReport)));
    enhanceDataTables?.({ root, csrf, company, page: 'Generated site reports', toast });
  };
  const section = (title, body) =>
    `<section class="site-report-section"><h3>${esc(title)}</h3>${body}</section>`;
  const quantity = (value, unit = '') =>
    value == null || value === '' ? 'Not set' : `${formatQuantity(value)} ${esc(unit)}`.trim();
  const structuredRows = (rows, format, empty) =>
    (rows || []).map((row) => `<article>${format(row)}</article>`).join('') || `<p>${empty}</p>`;
  const open = (id) => {
    const report = result.records.find((item) => item.id === id);
    if (!report) return;
    const snapshot = report.snapshot;
    const editable = canEdit(report);
    const verifiable = report.status === 'Draft' && result.can_verify;
    const noWork = report.day_status === 'No work';
    const reviewable =
      report.status === 'Pending' &&
      result.can_review &&
      canReviewSubmission(user, report.created_by, report.verified_by);
    const formatPreview = siteReportTables(report)
      .map((table) => {
        const headers = table.fields.map((field) => field[1]);
        if (table.numbered) headers.unshift('S.N.');
        const rows = table.rows.map((row, index) => {
          const cells = table.numbered
            ? [table.key === 'labour' && index === table.rows.length - 1 ? '' : index + 1, ...row]
            : row;
          return `<tr>${cells.map((value) => `<td>${esc(value)}</td>`).join('')}</tr>`;
        });
        return section(
          table.letter + ' · ' + table.title,
          `<div class="table-wrap"><table class="daily-site-format-table"><thead><tr>${headers.map((label) => `<th scope="col">${esc(label)}</th>`).join('')}</tr></thead><tbody>${rows.join('') || `<tr><td colspan="${headers.length}">None recorded.</td></tr>`}</tbody></table></div>`,
        );
      })
      .join('');
    modal(
      `<div class="site-report-preview"><div class="modal-header"><div><h2 id="site-report-preview-title">Daily Site Report</h2><p>${esc(snapshot.project.name)} · ${day(report.report_date)} · Version ${report.version}</p></div><button data-close aria-label="Close">×</button></div><div class="detail-body"><div class="report-title"><h2>${esc(snapshot.project.code)} · ${esc(snapshot.project.location || '')}</h2>${badge(report.status)}</div><p>Client: ${esc(snapshot.project.client || '—')} · Contract No: ${esc(snapshot.project.code)}</p><div class="report-facts"><div><small>Prepared by</small><b>${esc(report.created_by_name)}</b></div><div><small>Verified and submitted by</small><b>${esc(report.verified_by_name || '—')}</b></div><div><small>${report.status === 'Rejected' ? 'Reviewed by' : 'Approved by'}</small><b>${esc(report.reviewed_by_name || '—')}</b></div></div>${report.status === 'Draft' && result.can_mark_no_work ? `<button type="button" class="btn secondary" id="site-report-day-status">${noWork ? 'Restore work section' : 'Mark no work'}</button>` : ''}${formatPreview}${noWork ? '' : section('Site summary', `<p class="report-notes">${esc(report.executive_summary)}</p>`)}${section('Safety & quality', [...snapshot.safety, ...snapshot.quality].map((row) => `<article><strong>${esc(row.kind)} · ${esc(row.title)}</strong><small>${esc(row.status)} · ${esc(row.responsible_person)}</small></article>`).join('') || '<p>No safety or quality activity captured.</p>')}${section(
        'Site instructions',
        structuredRows(
          report.site_instructions,
          (row) =>
            `<strong>${esc(row.reference || 'Instruction')} · ${esc(row.instruction)}</strong><small>${esc(row.status)} · issued by ${esc(row.issued_by || 'Not recorded')} · responsible: ${esc(row.responsible_person || 'Not assigned')}</small>`,
          'None entered.',
        ),
      )}${section(
        'Next-day plan',
        structuredRows(
          report.tomorrow_plan,
          (row) =>
            `<strong>${esc(row.activity)}${row.location ? ` · ${esc(row.location)}` : ''}</strong><small>${quantity(row.planned_quantity, row.unit)} · ${quantity(row.planned_workers, 'workers')} · responsible: ${esc(row.responsible_person || 'Not assigned')}</small><p>${esc(row.materials_equipment)}</p>`,
          esc(report.lookahead) || 'None entered.',
        ),
      )}${section(
        'Photo evidence',
        `<div class="site-report-photos">${
          snapshot.photos
            .map((photo) => {
              const path =
                '/api/report-media/' +
                esc(photo.id) +
                (photo.report_id === report.id ? '?site_report_id=' + esc(report.id) : '');
              const label = esc(photo.caption || photo.name);
              const media = photo.type.startsWith('image/')
                ? `<img src="${path}" alt="${label}" loading="lazy">`
                : `<video src="${path}" controls playsinline preload="metadata" aria-label="${label}"></video>`;
              return `<figure>${media}<figcaption>${label}</figcaption></figure>`;
            })
            .join('') || '<p>No photos or videos attached.</p>'
        }</div>`,
      )}${report.verification_note ? section('Verification note', `<p>${esc(report.verification_note)}</p>`) : ''}${report.review_note ? section('Review note', `<p>${esc(report.review_note)}</p><small>${esc(report.reviewed_by_name)} · ${day(report.reviewed_at)}</small>`) : ''}</div><div class="modal-footer site-report-actions">${report.status === 'Approved' ? `<a class="btn" href="/api/site-report-builder/${report.id}/file?format=pdf" download>Download approved PDF</a>` : ''}<a class="btn secondary" href="/api/site-report-builder/${report.id}/file?format=xlsx" download>Download Excel</a>${editable ? '<button class="btn secondary" id="site-report-edit">Edit report</button><button class="btn secondary" id="site-report-refresh-sources">Refresh from registers</button>' : ''}${verifiable ? '<button class="btn" id="site-report-submit">Verify &amp; submit for approval</button>' : ''}${reviewable ? '<button class="btn secondary danger" id="site-report-reject">Reject</button><button class="btn" id="site-report-approve">Approve</button>' : ''}</div></div>`,
    );
    const dialog = document.querySelector('.site-report-preview').closest('.modal');
    dialog.classList.add('daily-report-preview');
    dialog.removeAttribute('aria-label');
    dialog.setAttribute('aria-labelledby', 'site-report-preview-title');
    document.querySelector('#site-report-edit')?.addEventListener('click', () => edit(report));
    document
      .querySelector('#site-report-refresh-sources')
      ?.addEventListener('click', async (event) => {
        if (
          !confirm(
            'Refresh attendance, equipment, materials, work and inspections from the registers? This replaces edits in those sections.',
          )
        )
          return;
        const button = event.currentTarget;
        button.disabled = true;
        try {
          await api('site-report-builder/' + report.id, 'PATCH', {
            action: 'refresh_sources',
            revision: report.revision,
          });
          close();
          await reload();
          open(report.id);
          toast('Draft refreshed from site records');
        } catch (error) {
          toast(error.message);
          button.disabled = false;
        }
      });
    document
      .querySelector('#site-report-day-status')
      ?.addEventListener('click', () => setDayStatus(report));
    document
      .querySelector('#site-report-submit')
      ?.addEventListener('click', () => act(report, 'submit'));
    document
      .querySelector('#site-report-approve')
      ?.addEventListener('click', () => act(report, 'approve'));
    document
      .querySelector('#site-report-reject')
      ?.addEventListener('click', () => act(report, 'reject'));
  };
  const edit = (report, initialSection) =>
    openSiteReportEditor({
      report,
      initialSection,
      modal,
      api,
      onBack: () => open(report.id),
      onSaved: (saved) => {
        result.records = result.records.map((row) => (row.id === saved.id ? saved : row));
        draw();
        open(saved.id);
        toast('Daily report saved');
      },
    });
  const act = async (report, action) => {
    const note = prompt(
      {
        submit: 'Verify and submit this report for approval. Add a verification note if needed.',
        approve: 'Approve this report and release its PDF. Add an approval note if needed.',
        reject: 'Enter the rejection reason.',
      }[action],
      '',
    );
    if (note === null || (action === 'reject' && !note.trim())) return;
    try {
      await api('site-report-builder/' + report.id, 'PATCH', {
        action,
        revision: report.revision,
        review_note: note,
        verification_note: note,
      });
      close();
      await reload();
      open(report.id);
      toast(`Report ${{ submit: 'submitted', approve: 'approved', reject: 'rejected' }[action]}`);
    } catch (error) {
      toast(error.message);
    }
  };
  const setDayStatus = async (report) => {
    const noWork = report.day_status === 'No work';
    let reason = '';
    if (noWork) {
      if (!confirm('Restore the work section from the saved report?')) return;
    } else {
      reason = prompt(
        'Why was no work performed? Attendance, stock and equipment will still appear in the report.',
        '',
      );
      if (reason === null || !reason.trim()) return;
    }
    try {
      await api('site-report-builder/' + report.id, 'PATCH', {
        action: 'day_status',
        revision: report.revision,
        day_status: noWork ? 'Normal' : 'No work',
        no_work_reason: reason,
      });
      close();
      await reload();
      open(report.id);
      toast(noWork ? 'Work section restored' : 'Day marked as no work');
    } catch (error) {
      toast(error.message);
    }
  };
  try {
    await reload();
    if (root.isConnected && entry?.reportId) open(entry.reportId);
  } catch (error) {
    root.innerHTML = `<p class="form-error">${esc(error.message)}</p>`;
  }
}
