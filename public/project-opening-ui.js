import { escapeHtml as e, kathmanduToday, shortDate } from './ui-utils.js';

function openingFields(opening, scope, required = false) {
  return `<div class="form-grid">
    <label class="field">Opening progress (%)<input name="opening_percent" type="number" min="0" max="100" step="0.01" value="${e(opening?.percent)}" ${required ? 'required' : ''}></label>
    <label class="field">Progress as of<input name="opening_date" type="date" max="${kathmanduToday()}" value="${e(opening?.as_of)}" ${required ? 'required' : ''}></label>
    <label class="field wide">Schedule covers<select name="opening_scope">
      <option value="remaining" ${scope === 'remaining' ? 'selected' : ''}>Only work remaining after this date</option>
      <option value="full" ${scope === 'full' ? 'selected' : ''}>Full project, including work already done</option>
    </select><small>Choose full project if your stages or packages already include completed work.</small></label>
    <label class="field wide">Work already completed<textarea name="opening_work" rows="3" maxlength="4000" placeholder="List finished sections, quantities, and any measurement book or progress report references.">${e(opening?.completed_work)}</textarea></label>
  </div>`;
}

export function projectOpeningSetup() {
  return `<details class="wide project-opening-setup"><summary>Project already underway?</summary>
    <p>Enter progress achieved before tracking this project in the app.</p>${openingFields(null, 'remaining')}</details>`;
}

export function projectOpeningSummary(project, canEdit) {
  const opening = project.opening_progress;
  if (!opening && !canEdit) return '';
  return `<section class="project-section project-opening-summary">
    <div class="section-toolbar"><h3>Opening progress</h3>
    ${canEdit ? `<button type="button" class="btn secondary" data-edit-opening-progress>${opening ? 'Edit opening progress' : 'Set opening progress'}</button>` : ''}</div>
    ${
      opening
        ? `<p><strong>${e(opening.percent)}% complete as of ${e(opening.as_of)}</strong> · ${opening.scope === 'remaining' ? 'Schedule covers remaining work' : 'Schedule covers full project'}</p>
      ${opening.completed_work ? `<h4>Work already completed</h4><p class="project-opening-work">${e(opening.completed_work)}</p>` : ''}
      <small>Recorded by ${e(opening.recorded_by_name)} · ${e(shortDate(opening.recorded_at))}</small>`
        : '<p>Record work completed before tracking started for this project.</p>'
    }
  </section>`;
}

export function editProjectOpening({ project, api, modal, close, refresh, toast }) {
  const opening = project.opening_progress;
  modal(`<form id="project-opening-form">
    <div class="modal-header"><div><h2>${opening ? 'Edit' : 'Set'} opening progress</h2><p>${e(project.name)}</p></div><button type="button" data-close aria-label="Close">×</button></div>
    ${openingFields(opening, opening?.scope || 'full', true)}
    <p class="form-error" role="alert"></p>
    <div class="modal-footer"><button type="button" class="btn secondary" data-close>Cancel</button><button class="btn">Save opening progress</button></div>
  </form>`);
  const form = document.querySelector('#project-opening-form');
  form.elements.opening_date.min = shortDate(project.start_date);
  form.onsubmit = async (event) => {
    event.preventDefault();
    event.submitter.disabled = true;
    try {
      await api(
        'projects/' + project.id + '/opening-progress',
        'PATCH',
        Object.fromEntries(new FormData(form)),
      );
    } catch (error) {
      form.querySelector('.form-error').textContent = error.message;
      event.submitter.disabled = false;
      return;
    }
    close();
    toast('Opening progress saved');
    await refresh();
  };
}
