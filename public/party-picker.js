import { escapeHtml as e } from './ui-utils.js';

const partyTypes = [
  ['Supplier', 'Supplier'],
  ['Client', 'Customer'],
  ['Subcontractor', 'Subcontractor'],
  ['Other', 'Other'],
];

export function partyPicker({
  name,
  label,
  parties,
  value = '',
  placeholder = 'Choose ' + label.toLowerCase(),
  required = true,
  canAdd = false,
  addType = '',
  wide = false,
}) {
  const addLabel = partyTypes.find(([type]) => type === addType)?.[1].toLowerCase() || 'party';
  return `<div class="party-picker field${wide ? ' wide' : ''}" data-party-picker data-add-type="${e(addType)}">
    <label class="field">Search ${e(label.toLowerCase())}
      <input type="search" data-party-search placeholder="Name or PAN / VAT" autocomplete="off">
    </label>
    <label class="field">${e(label)}
      <select ${name ? `name="${e(name)}"` : ''} ${required ? 'required' : ''}>
        <option value="">${e(placeholder)}</option>
        ${parties.map((party) => `<option value="${e(party.id)}" data-pan="${e(party.pan)}" ${party.id === value ? 'selected' : ''}>${e(party.name)}${party.pan ? ' · ' + e(party.pan) : ''}</option>`).join('')}
      </select>
    </label>
    ${canAdd ? `<button class="linkbutton" type="button" data-add-party>Add ${e(addLabel)}</button>` : ''}
  </div>`;
}

export function bindPartyPickers(
  root,
  { api, parties, defaults = () => ({}), shareNewParties = false },
) {
  root.querySelectorAll('[data-party-picker]').forEach((picker) => {
    const search = picker.querySelector('[data-party-search]');
    const select = picker.querySelector('select');
    const placeholder = select.options[0].textContent;
    const add = picker.querySelector('[data-add-party]');
    const matches = () => {
      const query = search.value.trim().toLowerCase();
      return [...select.options]
        .slice(1)
        .filter(
          (option) =>
            option.textContent.toLowerCase().includes(query) ||
            (option.dataset.pan &&
              option.dataset.pan
                .toLowerCase()
                .replace(/\s/g, '')
                .includes(query.replace(/\s/g, ''))),
        );
    };
    const filter = () => {
      const results = new Set(matches());
      for (const option of [...select.options].slice(1)) {
        option.hidden = option.value !== select.value && !results.has(option);
      }
      select.options[0].textContent = results.size ? placeholder : 'No matching parties';
    };
    filter();
    search.addEventListener('input', filter);
    search.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      const results = matches();
      if (results.length === 1) {
        select.value = results[0].value;
        select.dispatchEvent(new Event('change', { bubbles: true }));
      }
      select.focus();
    });
    select.addEventListener('change', () => {
      search.value = '';
      filter();
    });
    const form = picker.closest('form');
    const addOption = (party) => {
      const option = new Option(party.pan ? party.name + ' · ' + party.pan : party.name, party.id);
      option.dataset.pan = party.pan;
      select.add(option);
      filter();
    };
    if (shareNewParties) form.addEventListener('party-created', ({ detail }) => addOption(detail));
    add?.addEventListener('click', () => {
      const query = search.value.trim();
      openPartyEditor(form, {
        api,
        title: add.textContent,
        type: picker.dataset.addType,
        defaults: query ? { name: query } : defaults(),
        onSave: (party) => {
          parties.push(party);
          if (shareNewParties)
            form.dispatchEvent(new CustomEvent('party-created', { detail: party }));
          else addOption(party);
          select.value = party.id;
          select.focus();
          select.dispatchEvent(new Event('change', { bubbles: true }));
        },
      });
    });
  });
}

export function addPartyLookup(input, { api, canAdd, type = 'Supplier' }) {
  const label = input.closest('label');
  const wrapper = document.createElement('div');
  wrapper.className = label.className;
  const details = document.createElement('details');
  const kind = partyTypes.find(([value]) => value === type)?.[1].toLowerCase() || 'party';
  const title = 'Use saved ' + kind;
  details.innerHTML = `<summary class="linkbutton">${e(title)}</summary><div role="status"></div>`;
  label.before(wrapper);
  wrapper.append(label, details);
  const validateLength = () => {
    input.setCustomValidity(
      input.maxLength >= 0 && input.value.length > input.maxLength
        ? `Enter a name with at most ${input.maxLength} characters.`
        : '',
    );
  };
  input.addEventListener('input', validateLength);
  const status = details.lastElementChild;
  let busy = false;
  details.addEventListener('toggle', async () => {
    if (!details.open || busy) return;
    busy = true;
    status.textContent = 'Loading parties…';
    try {
      const directory = await api('commerce/parties');
      if (!details.isConnected) return;
      const parties = directory.filter((party) => !type || party.type === type);
      status.outerHTML = partyPicker({
        label: 'Saved ' + kind,
        placeholder: 'Choose ' + kind,
        parties,
        required: false,
        canAdd,
        addType: type,
      });
      bindPartyPickers(details, { api, parties, defaults: () => ({ name: input.value }) });
      details.querySelector('select').addEventListener('change', (event) => {
        const party = parties.find((row) => row.id === event.target.value);
        if (!party) return;
        input.value = party.name;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        details.open = false;
        input.focus();
        input.reportValidity();
      });
    } catch (error) {
      status.textContent = error.message;
      busy = false;
    }
  });
}

function openPartyEditor(parentForm, { api, title, type, defaults, onSave }) {
  const dialog = document.createElement('dialog');
  dialog.className = 'modal party-editor';
  dialog.setAttribute('aria-labelledby', 'party-editor-title');
  dialog.innerHTML = `<form>
    <div class="modal-header"><h2 id="party-editor-title">${e(title)}</h2></div>
    <div class="form-grid">
      <label class="field wide">Name<input name="name" required maxlength="200" value="${e(defaults.name)}" autofocus></label>
      ${type ? `<input name="type" type="hidden" value="${e(type)}">` : `<label class="field">Party type<select name="type">${partyTypes.map(([value, label]) => `<option value="${value}">${label}</option>`).join('')}</select></label>`}
      <label class="field">PAN / VAT<input name="pan" maxlength="30" value="${e(defaults.pan)}"></label>
      <label class="field">Phone<input name="phone" maxlength="40"></label>
      <label class="field">Email<input name="email" type="email" maxlength="150"></label>
      <label class="field wide">Address<input name="address" maxlength="500"></label>
    </div>
    <p class="form-error" role="alert"></p>
    <div class="modal-footer"><button type="button" class="btn secondary" data-cancel-party>Cancel</button><button type="submit" class="btn">Save ${e(title.slice(4).toLowerCase())}</button></div>
  </form>`;
  const form = dialog.querySelector('form');
  const cancel = form.querySelector('[data-cancel-party]');
  dialog.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') event.stopPropagation();
  });
  dialog.addEventListener('cancel', (event) => {
    if (cancel.disabled) event.preventDefault();
  });
  dialog.addEventListener('close', () => dialog.remove());
  cancel.onclick = () => dialog.close();
  form.onsubmit = async (event) => {
    event.preventDefault();
    const submit = event.submitter;
    const body = Object.fromEntries(new FormData(form));
    body.name = body.name.trim();
    body.pan = body.pan.trim();
    submit.disabled = cancel.disabled = true;
    try {
      const { id } = await api('commerce/parties', 'POST', body);
      dialog.close();
      onSave({ id, ...body });
    } catch (error) {
      form.querySelector('.form-error').textContent = error.message;
      submit.disabled = cancel.disabled = false;
    }
  };
  parentForm.after(dialog);
  dialog.showModal();
}
