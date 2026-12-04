import test from 'node:test';
import assert from 'node:assert/strict';
import {
  draftValues,
  draftKind,
  installFieldDrafts,
  newSubmissionId,
} from '../public/field-drafts.js';
function fixture() {
  const handlers = {},
    fields = [
      {
        name: 'project_id',
        value: 'p',
        tagName: 'SELECT',
        type: 'select-one',
        options: [{ value: 'p' }],
      },
      { name: 'activity', value: 'Concrete work', type: 'text' },
      { name: 'report_date', value: '2026-10-29', type: 'date' },
      { name: 'password', value: 'SECRET', type: 'password' },
      { name: 'refill_amount', value: '999', type: 'number' },
      { name: 'site_media', value: 'private.jpg', type: 'file' },
    ];
  for (const f of fields) {
    fields[f.name] = f;
    f.dispatchEvent = () => handlers.change?.({ target: f });
  }
  const form = {
    id: 'record-form',
    elements: fields,
    isConnected: true,
    addEventListener: (name, fn) => (handlers[name] = fn),
    querySelector: () => ({ after: (bar) => (form.bar = bar) }),
    prepend: (bar) => (form.bar = bar),
  };
  const values = new Map(),
    storage = {
      getItem: (k) => values.get(k),
      setItem: (k, v) => values.set(k, v),
      removeItem: (k) => values.delete(k),
    },
    root = { querySelectorAll: () => [form] };
  return { form, values, storage, root, handlers };
}
function dom() {
  globalThis.MutationObserver = class {
    observe() {}
  };
  globalThis.document = {
    createElement: (tag) => ({
      tagName: tag,
      children: [],
      setAttribute() {},
      append(node) {
        this.children.push(node);
      },
      replaceChildren() {
        this.children = [];
      },
      querySelectorAll(tag) {
        return this.children.filter((c) => c.tagName === tag);
      },
      remove() {},
    }),
  };
}
test('draft snapshots only include supported text fields and exclude files, passwords and financial amounts', () => {
  const { form } = fixture();
  assert.equal(draftKind(form), 'daily-report');
  const values = draftValues(form);
  assert.equal(values.activity, 'Concrete work');
  assert(!('password' in values));
  assert(!('site_media' in values));
  assert(!('refill_amount' in values));
  assert.equal(draftKind({ id: 'security-form', elements: {} }), '');
});
test('drafts are account/context scoped, retained on error and cleared only on confirmed matching submission', () => {
  dom();
  const f = fixture();
  let user = { id: 'u' };
  const drafts = installFieldDrafts({ ...f, user: () => user });
  f.handlers.input();
  assert.equal(f.values.size, 1);
  assert.match([...f.values.keys()][0], /u:daily-report:p/);
  f.handlers.submit();
  assert.equal(drafts.capture('expenses', 'POST'), null);
  const capture = drafts.capture('daily_reports', 'POST');
  assert(capture);
  drafts.finish(capture, false);
  assert.equal(f.values.size, 1);
  f.handlers.submit();
  user = { id: 'other' };
  assert.equal(drafts.capture('daily_reports', 'POST'), null);
  user = { id: 'u' };
  drafts.finish(drafts.capture('daily_reports', 'POST'), true);
  assert.equal(f.values.size, 0);
});
test('expired drafts are discarded and restore applies only available form fields', () => {
  dom();
  const f = fixture(),
    key = 'nirman-field-draft:u:daily-report:p::';
  f.storage.setItem(
    key,
    JSON.stringify({
      version: 1,
      saved_at: Date.now(),
      values: { activity: 'Recovered work', password: 'forged' },
    }),
  );
  installFieldDrafts({ ...f, user: () => ({ id: 'u' }) });
  f.form.bar.children.find((c) => c.textContent === 'Restore').onclick();
  assert.equal(f.form.elements.activity.value, 'Recovered work');
  assert.equal(f.form.elements.password.value, 'SECRET');
  const expired = fixture();
  expired.storage.setItem(
    key,
    JSON.stringify({ version: 1, saved_at: Date.now() - 8 * 86400000, values: {} }),
  );
  installFieldDrafts({ ...expired, user: () => ({ id: 'u' }) });
  assert.equal(expired.values.size, 0);
});
test('daily-report retry reference survives input changes and a reopened device draft', () => {
  dom();
  const first = fixture();
  const drafts = installFieldDrafts({ ...first, user: () => ({ id: 'u' }) });
  first.handlers.submit();
  const original = drafts.capture('daily_reports', 'POST');
  drafts.finish(original, false);
  first.form.elements.activity.value = 'Edited notes';
  first.handlers.input();
  const reopened = fixture();
  reopened.storage = first.storage;
  const next = installFieldDrafts({ ...reopened, user: () => ({ id: 'u' }) });
  reopened.handlers.submit();
  const retry = next.capture('daily_reports', 'POST');
  assert.equal(retry.submission_id, original.submission_id);
  next.finish(retry, true);
  reopened.handlers.submit();
  assert.notEqual(next.capture('daily_reports', 'POST').submission_id, original.submission_id);
});

test('submission references work on LAN HTTP without randomUUID', () => {
  assert.match(
    newSubmissionId({
      getRandomValues: (bytes) => {
        bytes.fill(23);
        return bytes;
      },
    }),
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
  );
});
test('machine log submission reference is restored from its equipment-scoped draft', () => {
  dom();
  const f = fixture();
  f.form.id = 'resource-form';
  const equipment = {
      name: 'equipment_id',
      value: 'machine-a',
      type: 'select-one',
      tagName: 'SELECT',
      options: [{ value: 'machine-a' }],
    },
    date = { name: 'log_date', value: '2026-10-29', type: 'date' };
  f.form.elements.push(equipment, date);
  f.form.elements.equipment_id = equipment;
  f.form.elements.log_date = date;
  const d = installFieldDrafts({ ...f, user: () => ({ id: 'u' }) });
  f.handlers.submit();
  const first = d.capture('site-resources/equipment-logs', 'POST');
  assert(first.submission_id);
  d.finish(first, false);
  f.handlers.submit();
  assert.equal(
    d.capture('site-resources/equipment-logs', 'POST').submission_id,
    first.submission_id,
  );
  assert.equal(d.capture('site-resources/equipment', 'POST'), null);
});
