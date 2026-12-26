import { escapeHtml as esc, shortDate } from './ui-utils.js';
import { reportMediaInput, readReportFiles } from './reports-ui.js';
import { siteFormatRows, siteReportSections } from './daily-site-report-format.js';

export function openSiteReportEditor({
  report,
  modal,
  api,
  onBack,
  onSaved,
  initialSection = 'overview',
}) {
  const input = (name, label, value, attributes = '') =>
    `<label class="field">${esc(label)}<input name="${name}" value="${esc(value)}" ${attributes}></label>`;
  const textArea = (name, label, value, { max = 1000, rows = 2, required = false } = {}) =>
    `<label class="field wide">${esc(label)}<textarea name="${name}" rows="${rows}" maxlength="${max}" ${required ? 'required' : ''}>${esc(value)}</textarea></label>`;
  const select = (name, label, options, selected) =>
    `<label class="field">${label}<select name="${name}">${options
      .map((value) => `<option ${value === selected ? 'selected' : ''}>${esc(value)}</option>`)
      .join('')}</select></label>`;
  const hidden = (name, value) => `<input type="hidden" name="${name}" value="${esc(value)}">`;
  const quantity = 'type="number" min="0" step="any"';
  const rowMarkup = (kind, fields, label) =>
    `<div class="dpr-row" data-kind="${kind}">${fields.join('')}<button type="button" class="linkbutton danger" data-remove-row>Remove ${label}</button></div>`;
  const templates = {
    activity: (row = {}) =>
      rowMarkup(
        'activity',
        [
          input('activity', 'Activity', row.activity, 'maxlength="300" required'),
          input('boq_item', 'BOQ item', row.boq_item || row.work_package, 'maxlength="100"'),
          input('side', 'Side', row.side, 'maxlength="60"'),
          input(
            'chainage_from',
            'Location / chainage from',
            row.chainage_from || row.location,
            'maxlength="200"',
          ),
          input('chainage_to', 'Chainage to', row.chainage_to, 'maxlength="200"'),
          input('unit', 'Unit', row.unit, 'maxlength="40"'),
          input('planned_quantity', 'Planned quantity', row.planned_quantity, quantity),
          input('achieved_quantity', 'Approximate quantity', row.achieved_quantity, quantity),
          input(
            'responsible_person',
            'Responsible person',
            row.responsible_person,
            'maxlength="160"',
          ),
          textArea('remarks', 'Remarks', row.remarks),
          hidden('work_package', row.work_package),
          hidden('location', row.location),
          hidden('source_report_id', row.source_report_id),
          hidden('milestone_id', row.milestone_id),
          hidden('task_id', row.task_id),
          hidden('report_context', row.report_context),
        ],
        'activity',
      ),
    delay: (row = {}) =>
      rowMarkup(
        'delay',
        [
          select(
            'category',
            'Category',
            [
              'Material',
              'Labour',
              'Equipment',
              'Drawing',
              'Weather',
              'Client',
              'Subcontractor',
              'Other',
            ],
            row.category,
          ),
          input('affected_activity', 'Affected activity', row.affected_activity),
          input('lost_hours', 'Lost hours', row.lost_hours, quantity),
          textArea('description', 'Description', row.description, { required: true }),
          input('owner', 'Owner', row.owner),
          input('target_date', 'Target date', row.target_date, 'type="date"'),
          select('status', 'Status', ['Open', 'Resolved'], row.status),
          textArea('corrective_action', 'Corrective action', row.corrective_action),
        ],
        'delay',
      ),
    instruction: (row = {}) =>
      rowMarkup(
        'instruction',
        [
          input('reference', 'Reference', row.reference),
          input('issued_by', 'Issued by', row.issued_by),
          input('responsible_person', 'Responsible person', row.responsible_person),
          textArea('instruction', 'Instruction / decision', row.instruction, { required: true }),
          input('action_due', 'Action due', row.action_due, 'type="date"'),
          select('status', 'Status', ['Open', 'Closed'], row.status),
        ],
        'instruction',
      ),
    plan: (row = {}) =>
      rowMarkup(
        'plan',
        [
          input('activity', 'Activity', row.activity, 'required'),
          input('location', 'Location', row.location),
          input('planned_quantity', 'Planned quantity', row.planned_quantity, quantity),
          input('unit', 'Unit', row.unit),
          input(
            'planned_workers',
            'Planned workers',
            row.planned_workers,
            'type="number" min="0" step="1"',
          ),
          input('responsible_person', 'Responsible person', row.responsible_person),
          textArea(
            'materials_equipment',
            'Required materials / equipment',
            row.materials_equipment,
          ),
        ],
        'plan',
      ),
  };
  const format = siteFormatRows(report);
  const tableSections = siteReportSections.slice(1);
  const editableKeys = tableSections.filter(({ key }) => key !== 'activity').map(({ key }) => key);
  const note = (name, label, value, required = false) =>
    textArea(name, label, value, { max: 4000, rows: 4, required });
  const rowGroup = (kind, rows, addLabel, heading = '') => `
    <div class="dpr-row-group">
      <div class="dpr-row-tools">
        ${heading ? `<h3>${heading}</h3>` : ''}
        <button type="button" class="btn secondary" data-add="${kind}">${addLabel}</button>
      </div>
      <p class="dpr-rows-empty" ${rows.length ? 'hidden' : ''}>No entries yet.</p>
      <div data-rows="${kind}">${rows.map(templates[kind]).join('')}</div>
    </div>`;
  const labels = {
    labour: ['Labour', 'Add labour row'],
    equipment: ['Equipment & vehicles', 'Add equipment'],
    materials: ['Materials', 'Add material'],
    inspections: ['Inspections', 'Add inspection'],
    visits: ['Visitors', 'Add visitor'],
    interruptions: ['Interruptions', 'Add interruption'],
  };
  const sections = [
    {
      id: 'overview',
      label: 'Overview',
      title: 'Site summary',
      content:
        note('executive_summary', 'Executive summary', report.executive_summary, true) +
        reportMediaInput() +
        '<p class="accounts-note">Update manpower names and counts in individual attendance, then refresh the saved draft from the registers.</p>',
    },
  ];
  for (const { key, title, fields, editorFields = [] } of tableSections) {
    if (key === 'activity') {
      sections.push({
        id: key,
        label: 'Work performed',
        title,
        content: rowGroup(key, report.activity_lines || [], 'Add activity'),
      });
      continue;
    }
    templates[key] = (row = {}) =>
      rowMarkup(
        key,
        [...fields, ...editorFields]
          .filter((field) => field[3] !== 'computed')
          .map(([name, label, , type], index) => {
            if (type === 'note') return textArea(name, label, row[name]);
            const attributes =
              {
                number: quantity,
                count: 'type="number" min="0" step="1"',
                signed: 'type="number" step="any"',
              }[type] || 'maxlength="200"';
            return input(name, label, row[name], attributes + (index === 0 ? ' required' : ''));
          }),
        'row',
      );
    const [label, addLabel] = labels[key];
    sections.push({
      id: key,
      label,
      title,
      content:
        rowGroup(key, format[key], addLabel) +
        (key === 'interruptions'
          ? rowGroup('delay', report.delays || [], 'Add delay', 'Delays and blockers') +
            note('delay_notes', 'Additional delay notes', report.delay_notes)
          : ''),
    });
  }
  sections.push(
    {
      id: 'instruction',
      label: 'Site instructions',
      title: 'Site instructions and decisions',
      content: rowGroup('instruction', report.site_instructions || [], 'Add instruction'),
    },
    {
      id: 'plan',
      label: 'Next-day plan',
      title: 'Next-day plan',
      content:
        rowGroup('plan', report.tomorrow_plan || [], 'Add planned activity') +
        note('lookahead', 'Look-ahead notes', report.lookahead),
    },
  );

  modal(`<form id="site-report-edit-form" novalidate>
    <header class="modal-header dpr-workspace-header">
      <div><h2 id="site-report-editor-title">Edit daily site report</h2><p>${esc(report.snapshot.project.name)} · ${esc(shortDate(report.report_date))} · Version ${esc(report.version)}</p></div>
      <button type="button" class="dpr-editor-close" data-editor-back aria-label="Back to report">×</button>
    </header>
    <div class="dpr-workspace">
      <nav class="dpr-section-nav" aria-label="Report sections">
        ${sections.map(({ id, label }) => `<button type="button" data-editor-section="${id}" aria-controls="dpr-panel-${id}">${esc(label)}</button>`).join('')}
      </nav>
      <label class="field dpr-section-picker">Report section
        <select>${sections.map(({ id, label }) => `<option value="${id}">${esc(label)}</option>`).join('')}</select>
      </label>
      <div class="dpr-workspace-content">
        ${sections
          .map(
            ({ id, title, content }) => `
          <section id="dpr-panel-${id}" data-editor-panel="${id}" aria-labelledby="dpr-title-${id}" hidden>
            <h2 id="dpr-title-${id}" tabindex="-1">${esc(title)}</h2>
            ${content}
          </section>`,
          )
          .join('')}
      </div>
    </div>
    <footer class="modal-footer dpr-workspace-footer">
      <p class="form-error" role="alert"></p>
      <div class="dpr-workspace-actions">
        <button type="button" class="btn secondary" data-editor-back>Cancel</button>
        <button type="submit" class="btn">Save detailed report</button>
      </div>
    </footer>
  </form>`);
  const form = document.querySelector('#site-report-edit-form');
  const dialog = form.closest('.modal');
  dialog.classList.add('daily-report-editor');
  dialog.removeAttribute('aria-label');
  dialog.setAttribute('aria-labelledby', 'site-report-editor-title');
  const picker = form.querySelector('.dpr-section-picker select');
  const content = form.querySelector('.dpr-workspace-content');
  const errorBox = form.querySelector('.form-error');
  const panels = [...form.querySelectorAll('[data-editor-panel]')];
  const sectionsNav = [...form.querySelectorAll('[data-editor-section]')];
  let dirty = false;
  let saving = false;

  function showSection(id, focusHeading = false) {
    for (const panel of panels) panel.hidden = panel.dataset.editorPanel !== id;
    for (const button of sectionsNav) {
      if (button.dataset.editorSection === id) button.setAttribute('aria-current', 'true');
      else button.removeAttribute('aria-current');
    }
    picker.value = id;
    content.scrollTop = 0;
    if (focusHeading) form.querySelector('#dpr-title-' + id)?.focus({ preventScroll: true });
  }
  function goBack() {
    if (!saving && (!dirty || confirm('Discard your unsaved report edits?'))) onBack();
  }
  function updateEmptyState(group) {
    group.querySelector('.dpr-rows-empty').hidden = !!group.querySelector('.dpr-row');
  }
  form.oninput = (event) => {
    if (!event.target.name) return;
    dirty = true;
    errorBox.textContent = '';
  };
  picker.onchange = () => showSection(picker.value);
  form.onclick = (event) => {
    const navButton = event.target.closest('[data-editor-section]');
    const addButton = event.target.closest('[data-add]');
    const removeButton = event.target.closest('[data-remove-row]');
    if (navButton) showSection(navButton.dataset.editorSection, true);
    else if (event.target.closest('[data-editor-back]')) goBack();
    else if (addButton) {
      const kind = addButton.dataset.add;
      const rows = form.querySelector(`[data-rows="${kind}"]`);
      rows.insertAdjacentHTML('beforeend', templates[kind]());
      updateEmptyState(rows.closest('.dpr-row-group'));
      rows.lastElementChild.querySelector('input:not([type="hidden"]), textarea, select')?.focus();
      dirty = true;
    } else if (removeButton) {
      const group = removeButton.closest('.dpr-row-group');
      removeButton.closest('.dpr-row').remove();
      updateEmptyState(group);
      group.querySelector('[data-add]').focus();
      dirty = true;
    }
  };
  form.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    event.preventDefault();
    goBack();
  });
  dialog.parentElement.addEventListener(
    'click',
    (event) => {
      if (event.target !== dialog.parentElement) return;
      event.stopImmediatePropagation();
      goBack();
    },
    true,
  );

  const collect = (kind) =>
    [...form.querySelectorAll(`[data-kind="${kind}"]`)].map((row) =>
      Object.fromEntries(
        [...row.querySelectorAll('[name]')].map((input) => [input.name, input.value]),
      ),
    );
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (saving) return;
    const invalid = [...form.elements].find((field) => field.willValidate && !field.validity.valid);
    if (invalid) {
      showSection(invalid.closest('[data-editor-panel]').dataset.editorPanel);
      errorBox.textContent =
        invalid.closest('label').firstChild.textContent.trim() + '. ' + invalid.validationMessage;
      invalid.reportValidity();
      return;
    }
    saving = true;
    event.submitter.disabled = true;
    content.inert = true;
    errorBox.textContent = '';
    let saved;
    try {
      saved = await api('site-report-builder/' + report.id, 'PATCH', {
        action: 'save',
        attachments: await readReportFiles(form),
        revision: report.revision,
        executive_summary: form.elements.executive_summary.value,
        delay_notes: form.elements.delay_notes.value,
        lookahead: form.elements.lookahead.value,
        activity_lines: collect('activity'),
        delays: collect('delay'),
        site_instructions: collect('instruction'),
        tomorrow_plan: collect('plan'),
        site_format: Object.fromEntries(editableKeys.map((key) => [key, collect(key)])),
      });
    } catch (error) {
      saving = false;
      content.inert = false;
      event.submitter.disabled = false;
      errorBox.textContent = error.message;
      return;
    }
    onSaved(saved);
  };
  showSection(initialSection, true);
}
