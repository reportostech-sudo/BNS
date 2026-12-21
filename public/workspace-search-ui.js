const esc = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (character) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character],
  );

export function openWorkspaceSearch({ api, projects, modal, close, onOpen, toast }) {
  if (document.querySelector('#global-search-form'))
    return document.querySelector('#global-search-query')?.focus();
  if (document.querySelector('#modal-root .modal'))
    return toast('Close the current form before opening search.');
  modal(
    `<form id="global-search-form"><div class="modal-header"><div><h2>Search workspace</h2><p>Find records across your permitted projects.</p></div><button type="button" data-close aria-label="Close workspace search">×</button></div><div class="workspace-search-body"><label class="field">Search records<input id="global-search-query" type="search" maxlength="100" autocomplete="off" placeholder="Project, worker, bill reference, payee or task…" aria-describedby="global-search-status"></label><div class="workspace-search-filters"><label class="field">Category<select id="global-search-type"><option value="all">All categories</option></select></label><label class="field">Project<select id="global-search-project"><option value="">All assigned projects</option>${projects.map((project) => `<option value="${esc(project.id)}">${esc(project.name)}</option>`).join('')}</select></label></div><p id="global-search-status" role="status" class="accounts-note">Type at least 2 characters to search.</p><ul id="global-search-results" aria-label="Search results"></ul></div></form>`,
  );
  const form = document.querySelector('#global-search-form'),
    input = form.querySelector('#global-search-query'),
    status = form.querySelector('#global-search-status'),
    list = form.querySelector('#global-search-results'),
    projectPicker = form.querySelector('#global-search-project');
  let generation = 0,
    timer,
    initialized = false;
  async function search() {
    clearTimeout(timer);
    const request = ++generation;
    if (!form.isConnected) return;
    const query = input.value.trim();
    if (query.length < 2 && initialized) {
      status.textContent = 'Type at least 2 characters to search.';
      list.replaceChildren();
      return;
    }
    status.textContent = query.length >= 2 ? 'Searching…' : 'Type at least 2 characters to search.';
    try {
      const result = await api(
        'search?' +
          new URLSearchParams({
            q: query,
            type: form.querySelector('#global-search-type').value,
            project_id: projectPicker.value,
            ...(!initialized ? { include_filters: '1' } : {}),
          }),
      );
      if (!form.isConnected || request !== generation) return;
      if (!initialized) {
        form.querySelector('#global-search-type').innerHTML =
          '<option value="all">All categories</option>' +
          result.types
            .map((type) => `<option value="${esc(type.id)}">${esc(type.label)}</option>`)
            .join('');
        if (result.projects) {
          const selected = projectPicker.value;
          projectPicker.innerHTML =
            '<option value="">All permitted projects</option>' +
            result.projects
              .map((project) => `<option value="${esc(project.id)}">${esc(project.name)}</option>`)
              .join('');
          if (result.projects.some((project) => project.id === selected))
            projectPicker.value = selected;
        }
        initialized = true;
      }
      list.innerHTML = result.results
        .map(
          (item, index) =>
            `<li><button type="button" data-search-index="${index}"><span class="search-category">${esc(item.category)}</span><strong>${esc(item.title)}</strong><small>${esc(item.project_name)}${item.detail ? ' · ' + esc(item.detail) : ''}</small><span class="search-result-arrow" aria-hidden="true">→</span></button></li>`,
        )
        .join('');
      status.textContent =
        query.length < 2
          ? 'Type at least 2 characters to search.'
          : result.results.length
            ? result.results.length +
              ' results' +
              (result.has_more ? ' · Refine your search or choose a category for more.' : '')
            : 'No matching records in your permitted projects.';
      list.querySelectorAll('button').forEach((button) => {
        button.onclick = async () => {
          const item = result.results[Number(button.dataset.searchIndex)];
          close();
          try {
            await onOpen(item);
          } catch (error) {
            toast(error.message);
          }
        };
        button.onkeydown = (event) => {
          const buttons = [...list.querySelectorAll('button')],
            index = buttons.indexOf(button);
          if (event.key === 'ArrowDown') {
            event.preventDefault();
            buttons[Math.min(index + 1, buttons.length - 1)]?.focus();
          }
          if (event.key === 'ArrowUp') {
            event.preventDefault();
            (buttons[index - 1] || input).focus();
          }
        };
      });
    } catch (error) {
      if (form.isConnected && request === generation) {
        status.textContent = error.message;
        list.replaceChildren();
      }
    }
  }
  input.oninput = () => {
    generation++;
    clearTimeout(timer);
    timer = setTimeout(search, 250);
  };
  input.onkeydown = (event) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      list.querySelector('button')?.focus();
    }
  };
  form.querySelectorAll('select').forEach((select) => {
    select.onchange = search;
  });
  form.onsubmit = async (event) => {
    event.preventDefault();
    await search();
    list.querySelector('button')?.focus();
  };
  form.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      clearTimeout(timer);
      close();
      document.querySelector('#workspace-search')?.focus();
    }
  });
  input.focus();
  search();
}
