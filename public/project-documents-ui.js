import { workStageOptions } from './work-stage-selection.js';
import { kathmanduToday } from './ui-utils.js';
import { newSubmissionId } from './field-drafts.js?v=machineretry1';
const e = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const stamp = (v) =>
  new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kathmandu',
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(v));
const fileUrl = (v) => '/api/project-document-files/' + encodeURIComponent(v.id);
const readFile = (file) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({ name: file.name, data: String(reader.result).split(',')[1] });
    reader.onerror = () => reject(Error('Could not read this file. Try again.'));
    reader.readAsDataURL(file);
  });
export async function loadProjectDocuments(ctx) {
  const { root, projectId, stages, api, modal, close, toast, enhanceDataTables, csrf, company } =
    ctx;
  if (!root) return;
  root.innerHTML = '<p class="accounts-note">Loading project documents…</p>';
  try {
    const data = await api('project-documents?project_id=' + encodeURIComponent(projectId));
    if (!root.isConnected) return;
    let category = '',
      query = '',
      page = 1;
    const size = 10;
    const upload = (record = null) => {
      const { stages: available, preferred } = workStageOptions(
        stages.filter((stage) => stage.project_id === projectId),
        kathmanduToday(),
      );
      const submission_id = newSubmissionId();
      modal(
        `<form id="project-document-form"><div class="modal-header"><h2>${record ? 'New revision · ' + e(record.title) : 'Upload project document'}</h2><button type="button" data-close aria-label="Close">×</button></div><div class="form-grid">${
          record
            ? ''
            : `<label class="field wide">Document title<input name="title" maxlength="200" required></label><label class="field">Category<select name="category">${data.categories.map((c) => '<option>' + e(c) + '</option>').join('')}</select></label><label class="field">Document / drawing reference<input name="reference" maxlength="200" placeholder="e.g. Structural drawing S-01"></label><label class="field wide">Related timeline stage (optional)<select name="milestone_id"><option value="">Whole project / general document</option>${available
                .map(
                  (s) =>
                    `<option value="${e(s.id)}" ${preferred.length === 1 && preferred[0].id === s.id ? 'selected' : ''}>${e(s.title)}</option>`,
                )
                .join(
                  '',
                )}</select></label><label class="field wide">Description / location<textarea name="description" maxlength="2000" rows="3"></textarea></label>`
        }<label class="field wide">Revision label<input name="revision_label" value="${record ? '' : 'Initial'}" placeholder="e.g. Rev B, revised permit, site photo 30 Oct" required maxlength="80"></label><label class="field wide">PDF document or photo<input name="file" type="file" accept="application/pdf,image/jpeg,image/png,image/webp" required><small>One file per document/revision · maximum 5 MB. Export CAD drawings and office documents as PDF before uploading. Photos can be selected from your phone.</small></label>${record ? '<p class="accounts-note wide">The previous revision stays available in history. Upload the same document with a new, unique revision label.</p>' : ''}</div><p class="form-error" id="project-document-error" role="alert"></p><div class="modal-footer"><button type="button" class="btn secondary" data-close>Cancel</button><button class="btn">${record ? 'Save new revision' : 'Upload document'}</button></div></form>`,
      );
      const form = document.querySelector('#project-document-form');
      form.onsubmit = async (event) => {
        event.preventDefault();
        const file = form.elements.file.files[0];
        if (!file || file.size > 5 * 1024 * 1024 || file.size === 0) {
          document.querySelector('#project-document-error').textContent =
            'Choose a file up to 5 MB.';
          return;
        }
        event.submitter.disabled = true;
        event.submitter.textContent = 'Uploading…';
        try {
          const files = [await readFile(file)],
            fields = Object.fromEntries(new FormData(form));
          delete fields.file;
          await api(
            'project-documents' + (record ? '/' + record.id : ''),
            record ? 'PATCH' : 'POST',
            { ...fields, project_id: projectId, version: record?.version, files, submission_id },
          );
          close();
          toast(record ? 'Document revision saved' : 'Project document uploaded');
          await loadProjectDocuments(ctx);
        } catch (error) {
          document.querySelector('#project-document-error').textContent = error.message;
          event.submitter.disabled = false;
          event.submitter.textContent = 'Retry upload';
        }
      };
    };
    const view = (record, version = record.versions.at(-1)) => {
      const url = fileUrl(version),
        latest = version.version === record.version;
      modal(
        `<div class="modal-header"><div><h2>${e(record.title)}</h2><p>${e(record.category)} · ${e(version.revision_label)} · ${latest ? 'Latest revision' : 'Previous revision'}</p></div><button type="button" data-close aria-label="Close">×</button></div><div class="detail-body" style="display:block;padding:18px;overflow:auto"><p><span class="badge ${e(version.approval_status)}">${e(version.approval_status)}</span></p><p>Reference: ${e(record.reference || 'Not recorded')}<br>Stage: ${e(stages.find((s) => s.id === record.milestone_id)?.title || 'Whole project')}<br>Uploaded by ${e(version.uploaded_by_name)} · ${e(stamp(version.uploaded_at))}${version.reviewed_by_name ? `<br>Reviewed by ${e(version.reviewed_by_name)} · ${e(stamp(version.reviewed_at))}` : ''}</p>${version.review_note ? `<p class="accounts-note">Review: ${e(version.review_note)}</p>` : ''}<p style="white-space:pre-wrap">${e(record.description)}</p>${version.type.startsWith('image/') ? `<img src="${url}" alt="${e(record.title)}" style="display:block;max-width:100%;max-height:55vh;object-fit:contain;margin:auto">` : `<p><a class="btn secondary" href="${url}" target="_blank" rel="noopener">Open PDF / print</a></p><iframe src="${url}" title="${e(record.title)}" style="width:100%;height:50vh;border:1px solid #ddd;border-radius:8px"></iframe>`}<details><summary>Revision history · ${record.versions.length}</summary>${[
          ...record.versions,
        ]
          .reverse()
          .map(
            (v) =>
              `<p><button type="button" class="report-link" data-document-version="${e(v.id)}">${e(v.revision_label)}</button> · ${v.version === record.version ? 'Latest' : 'Previous'} · ${e(v.approval_status)}<br><small>${e(v.uploaded_by_name)} · ${e(stamp(v.uploaded_at))} · ${e(v.name)}</small></p>`,
          )
          .join(
            '',
          )}</details></div><div class="modal-footer">${data.can_upload ? '<button type="button" class="btn secondary" id="document-revise">Upload new revision</button>' : ''}<a class="btn" href="${url}?download=1">Download file</a><button type="button" class="btn secondary" data-close>Close</button></div>`,
      );
      document.querySelector('#document-revise')?.addEventListener('click', () => upload(record));
      document.querySelectorAll('[data-document-version]').forEach(
        (b) =>
          (b.onclick = () =>
            view(
              record,
              record.versions.find((v) => v.id === b.dataset.documentVersion),
            )),
      );
    };
    const draw = () => {
      if (!root.isConnected) return;
      const matching = data.records
        .filter(
          (r) =>
            (!category || r.category === category) &&
            (!query ||
              [
                r.title,
                r.reference,
                r.description,
                r.category,
                stages.find((s) => s.id === r.milestone_id)?.title,
              ]
                .join(' ')
                .toLowerCase()
                .includes(query.toLowerCase())),
        )
        .sort(
          (a, b) =>
            new Date(b.versions.at(-1).uploaded_at) - new Date(a.versions.at(-1).uploaded_at),
        );
      const pages = Math.max(1, Math.ceil(matching.length / size));
      page = Math.min(page, pages);
      root.innerHTML = `<div class="timeline-heading"><div><h2>Project documents</h2><p class="accounts-note">Drawings, government documents and site photos · latest revision shown. All dates.</p></div>${data.can_upload ? '<button class="btn" id="project-document-new">+ Upload document</button>' : ''}</div><div class="form-grid"><label class="field">Category<select id="project-document-category"><option value="">All categories</option>${data.categories.map((c) => '<option ' + (c === category ? 'selected' : '') + '>' + e(c) + '</option>').join('')}</select></label><label class="field">Search title, reference or stage<input id="project-document-search" value="${e(query)}" type="search"></label></div><div class="table-wrap" data-no-pagination="true"><table><thead><tr><th>Document</th><th>Category / stage</th><th>Latest revision</th><th>Uploaded by</th><th>Action</th></tr></thead><tbody>${
        matching
          .slice((page - 1) * size, page * size)
          .map((r) => {
            const v = r.versions.at(-1);
            return `<tr><td><button type="button" class="report-link" data-document="${e(r.id)}">${e(r.title)}</button><small>${e(r.reference)}</small></td><td>${e(r.category)}<small>${e(stages.find((s) => s.id === r.milestone_id)?.title || 'Whole project')}</small></td><td>${e(v.revision_label)}<small>${r.versions.length} revision(s) · ${(v.size / 1024 / 1024).toFixed(2)} MB</small><small>${e(v.approval_status)}</small></td><td>${e(v.uploaded_by_name)}<small>${e(stamp(v.uploaded_at))}</small></td><td><button type="button" class="linkbutton" data-document="${e(r.id)}">View</button><a class="linkbutton" href="${fileUrl(v)}?download=1">Download</a></td></tr>`;
          })
          .join('') ||
        '<tr><td colspan="5" class="empty">No documents found. Upload a drawing, permit or site photo for this project.</td></tr>'
      }</tbody></table></div><div class="actions" style="margin-top:14px"><button class="btn secondary" id="document-prev" ${page === 1 ? 'disabled' : ''}>Previous</button><span>Page ${page} of ${pages} · ${matching.length} documents</span><button class="btn secondary" id="document-next" ${page === pages ? 'disabled' : ''}>Next</button></div>`;
      root.querySelector('#project-document-new')?.addEventListener('click', () => upload());
      root.querySelector('#project-document-category').onchange = (event) => {
        category = event.target.value;
        page = 1;
        draw();
      };
      root.querySelector('#project-document-search').oninput = (event) => {
        query = event.target.value;
        page = 1;
        const pos = event.target.selectionStart;
        draw();
        const input = root.querySelector('#project-document-search');
        input.focus();
        input.setSelectionRange(pos, pos);
      };
      root
        .querySelectorAll('[data-document]')
        .forEach(
          (b) => (b.onclick = () => view(data.records.find((r) => r.id === b.dataset.document))),
        );
      root.querySelector('#document-prev').onclick = () => {
        page--;
        draw();
      };
      root.querySelector('#document-next').onclick = () => {
        page++;
        draw();
      };
    };
    draw();
    if (ctx.openId) {
      const record = data.records.find((record) => record.id === ctx.openId);
      const version = ctx.openVersionId
        ? record?.versions.find((version) => version.id === ctx.openVersionId)
        : record?.versions.at(-1);
      if (record && version) view(record, version);
      else toast('Document is unavailable. Refresh and try again.');
      ctx.openId = null;
      ctx.openVersionId = null;
      ctx.onOpened?.();
    }
  } catch (error) {
    if (root.isConnected) root.innerHTML = '<p class="form-error">' + e(error.message) + '</p>';
  }
}
