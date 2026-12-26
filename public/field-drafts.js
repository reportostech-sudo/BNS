const prefix = 'nirman-field-draft:',
  expiry = 7 * 24 * 60 * 60 * 1000;
export function newSubmissionId(random = globalThis.crypto) {
  if (random.randomUUID) return random.randomUUID();
  // getRandomValues also works on trusted-LAN HTTP pages where randomUUID may be unavailable.
  const bytes = random.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = [...bytes].map((value) => value.toString(16).padStart(2, '0')).join('');
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join('-');
}
const fields = new Set([
  'refill_source',
  'fulfilled_quantity',
  'fulfilled_date',
  'receipt_reference',
  'requested_quantity',
  'request_date',
  'destination',
  'purpose',
  'completed_date',
  'workshop',
  'work_done',
  'next_service_date',
  'next_service_meter',
  'maintenance_type',
  'urgency',
  'issue',
  'incident_type',
  'incident_date',
  'incident_location',
  'filing_deadline',
  'project_id',
  'equipment_id',
  'worker_id',
  'report_date',
  'log_date',
  'work_date',
  'occurred_on',
  'due_date',
  'activity',
  'quantity',
  'unit',
  'workers',
  'weather',
  'notes',
  'work_description',
  'status',
  'opening_meter',
  'closing_meter',
  'fuel_quantity',
  'operator_name',
  'reference',
  'attendance_status',
  'work_status',
  'hours',
  'overtime_hours',
  'title',
  'type',
  'location',
  'drawing_reference',
  'acceptance_criteria',
  'control_plan',
  'responsible_person',
  'milestone_id',
  'cost_code_id',
  'likelihood',
  'impact',
]);
export function draftValues(form) {
  const result = {};
  for (const field of form.elements)
    if (
      field.name &&
      fields.has(field.name) &&
      !field.disabled &&
      !['file', 'password', 'hidden'].includes(field.type)
    ) {
      result[field.name] =
        field.tagName === 'SELECT' && field.multiple
          ? [...field.selectedOptions].map((o) => o.value)
          : field.value;
    }
  return result;
}
export function draftKind(form) {
  if (form.id === 'fuel-request-form') return 'fuel-request';
  if (form.id === 'fuel-fulfil-form' && form.dataset?.draftRecord) return 'fuel-refill';
  if (form.id === 'maintenance-form' && form.dataset?.draftRecord) return 'maintenance';
  if (form.id === 'record-form' && form.elements.report_date && form.elements.activity)
    return 'daily-report';
  if (form.id === 'resource-form' && form.elements.log_date && form.elements.equipment_id)
    return 'machine-log';
  if (form.id === 'labour-form' && form.elements.work_date && form.elements.worker_id)
    return 'attendance';
  if (
    ['quality-form', 'safety-form'].includes(form.id) &&
    form.elements.title &&
    form.elements.project_id
  )
    return form.id;
  return '';
}
const endpoint = {
  'fuel-request': /^site-resources\/equipment-fuel-requests$/,
  'fuel-refill': /^site-resources\/equipment-fuel-requests\/[^/]+$/,
  maintenance: /^site-resources\/equipment-maintenance-requests(?:\/[^/]+)?$/,
  'daily-report': /^daily_reports$/,
  'machine-log': /^site-resources\/equipment-logs$/,
  attendance: /^labour\/attendance$/,
  'quality-form': /^quality$/,
  'safety-form': /^safety$/,
};
export function installFieldDrafts({ root, user, storage = localStorage }) {
  const attached = new WeakMap();
  const keyFor = (form, kind) =>
    prefix +
    (user()?.id || 'signed-out') +
    ':' +
    kind +
    ':' +
    ['project_id', 'equipment_id', 'worker_id']
      .map((k) => form.elements[k]?.value || '')
      .join(':') +
    (form.dataset?.draftRecord ? ':' + form.dataset.draftRecord : '');
  const read = (key) => {
    try {
      const value = JSON.parse(storage.getItem(key) || 'null');
      if (value && value.version === 1 && Date.now() - value.saved_at < expiry) return value;
      storage.removeItem(key);
    } catch {}
    return null;
  };
  function attach(form) {
    const kind = draftKind(form);
    if (!kind || attached.has(form) || !user()?.id) return;
    const account = user().id;
    try {
      for (let index = storage.length - 1; index >= 0; index--) {
        const key = storage.key(index);
        if (key?.startsWith(prefix + account + ':')) read(key);
      }
    } catch {}
    const bar = document.createElement('div');
    bar.className = 'field-draft-bar';
    bar.setAttribute('role', 'status');
    const heading = form.querySelector('.modal-header');
    if (heading) heading.after(bar);
    else form.prepend(bar);
    const state = { kind, account, submitting: false, bar, references: new Map() };
    attached.set(form, state);
    const display = () => {
      const saved = read(keyFor(form, kind));
      bar.replaceChildren();
      const message = document.createElement('small');
      message.textContent = saved
        ? 'An unfinished draft is available on this device. Files and financial amounts must be entered again.'
        : 'Text drafts save on this device for 7 days. Files and financial amounts are not saved.';
      bar.append(message);
      if (saved) {
        for (const action of ['Restore', 'Discard']) {
          const button = document.createElement('button');
          button.type = 'button';
          button.className = 'linkbutton';
          button.textContent = action;
          bar.append(button);
          button.onclick = () => {
            if (user()?.id !== account) return;
            const key = keyFor(form, kind);
            if (action === 'Discard') {
              storage.removeItem(key);
              state.references.delete(key);
              display();
              return;
            }
            const snapshot = read(key);
            if (!snapshot) return;
            state.restoring = true;
            for (const [name, value] of Object.entries(snapshot.values || {})) {
              if (!fields.has(name)) continue;
              const field = form.elements[name];
              if (!field || field.disabled || ['file', 'password', 'hidden'].includes(field.type))
                continue;
              if (field.tagName === 'SELECT') {
                const values = Array.isArray(value) ? value : [value];
                if (values.some((v) => ![...field.options].some((o) => o.value === v))) continue;
                for (const option of field.options) option.selected = values.includes(option.value);
              } else field.value = String(value);
              field.dispatchEvent(new Event('change', { bubbles: true }));
            }
            state.restoring = false;
            message.textContent =
              'Draft restored. Check dates, meter readings and attendance before submitting. Select files and re-enter financial amounts.';
            for (const b of bar.querySelectorAll('button')) b.remove();
          };
        }
      }
    };
    const save = () => {
      if (state.restoring || user()?.id !== account || !form.isConnected) return;
      try {
        const key = keyFor(form, kind),
          reference = read(key)?.submission_id || state.references.get(key);
        const value = {
          version: 1,
          saved_at: Date.now(),
          values: draftValues(form),
          ...(reference ? { submission_id: reference } : {}),
        };
        if (JSON.stringify(value).length > 50000) return;
        storage.setItem(keyFor(form, kind), JSON.stringify(value));
        bar.replaceChildren();
        const msg = document.createElement('small');
        msg.textContent =
          'Text draft saved on this device · Files and financial amounts are not saved';
        bar.append(msg);
      } catch {
        bar.textContent =
          'Device draft storage is unavailable. Keep this form open until submitted.';
      }
    };
    form.addEventListener('input', save);
    form.addEventListener('change', (event) => {
      if (state.restoring) return;
      if (['project_id', 'equipment_id', 'worker_id'].includes(event.target.name)) display();
      else save();
    });
    form.addEventListener(
      'submit',
      () => {
        save();
        state.submitting = true;
        bar.textContent = 'Preparing submission. Waiting for server confirmation…';
      },
      true,
    );
    display();
  }
  const scan = () => root.querySelectorAll('form').forEach((form) => attach(form));
  new MutationObserver(() => setTimeout(scan, 0)).observe(root, { childList: true, subtree: true });
  scan();
  return {
    capture(path, method) {
      if (!['POST', 'PATCH'].includes(method)) return null;
      for (const form of root.querySelectorAll('form')) {
        const state = attached.get(form);
        if (state?.submitting && state.account === user()?.id && endpoint[state.kind].test(path)) {
          const key = keyFor(form, state.kind);
          let submission_id;
          if (
            ['daily-report', 'machine-log'].includes(state.kind) ||
            (state.kind === 'maintenance' &&
              method === 'POST' &&
              ['Accident', 'Damage'].includes(form.elements.incident_type?.value))
          ) {
            submission_id =
              read(key)?.submission_id || state.references.get(key) || newSubmissionId();
            state.references.set(key, submission_id);
            try {
              storage.setItem(
                key,
                JSON.stringify({
                  version: 1,
                  saved_at: Date.now(),
                  values: draftValues(form),
                  submission_id,
                }),
              );
            } catch {}
          }
          state.bar.textContent = 'Submitting… Waiting for server confirmation.';
          return { form, state, key, submission_id };
        }
      }
      return null;
    },
    finish(capture, success) {
      if (!capture) return;
      capture.state.submitting = false;
      capture.state.bar.textContent = success
        ? 'Saved. The server confirmed this submission.'
        : 'Submission not confirmed. Your text draft is kept on this device. Check saved records before retrying.';
      if (success)
        try {
          storage.removeItem(capture.key);
          capture.state.references.delete(capture.key);
        } catch {}
    },
  };
}
export function readFieldFiles(
  form,
  files,
  { maxFiles = 6, maxTotal = 20 * 1024 * 1024, maxFile = maxTotal } = {},
) {
  files = [...files];
  if (
    files.length > maxFiles ||
    files.some((f) => f.size > maxFile) ||
    files.reduce((n, f) => n + f.size, 0) > maxTotal
  )
    return Promise.reject(Error('Selected files exceed the attachment limits'));
  let hint = form.querySelector('.field-upload-status');
  if (!hint) {
    hint = document.createElement('p');
    hint.className = 'accounts-note field-upload-status';
    hint.setAttribute('role', 'status');
    (form.querySelector('.form-grid') || form).append(hint);
  }
  let finished = 0;
  return Promise.all(
    files.map(
      (file) =>
        new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onprogress = (event) => {
            hint.textContent =
              'Reading ' +
              file.name +
              (event.lengthComputable
                ? ' · ' + Math.round((event.loaded / event.total) * 100) + '%'
                : '');
          };
          reader.onerror = () => {
            hint.textContent = 'Could not read ' + file.name + '. Select the file again.';
            reject(Error(hint.textContent));
          };
          reader.onload = () => {
            finished++;
            hint.textContent =
              finished +
              ' / ' +
              files.length +
              ' files ready. Sending when file reading completes…';
            resolve({ name: file.name, data: String(reader.result).split(',')[1] });
          };
          reader.readAsDataURL(file);
        }),
    ),
  );
}
