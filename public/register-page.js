const esc = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (character) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character],
  );

export function createRegisterPage() {
  const states = new Map();
  const summaries = new Map();
  const state = (table) => {
    if (!states.has(table))
      states.set(table, {
        project_id: '',
        record_id: '',
        from: '',
        to: '',
        search: '',
        offset: 0,
        limit: 50,
        total: 0,
      });
    return states.get(table);
  };
  return {
    async load(table, api) {
      const current = state(table),
        query = new URLSearchParams(
          Object.entries(current).filter(([key, value]) => key !== 'total' && value !== ''),
        );
      let page = await api('records/' + table + '?' + query);
      if (!page.records.length && current.offset > 0) {
        current.offset = Math.max(0, Math.floor((page.total - 1) / current.limit) * current.limit);
        return this.load(table, api);
      }
      current.total = page.total;
      summaries.set(table, page.funding_totals);
      return page.records;
    },
    fundingTotals(table) {
      return summaries.get(table) || {};
    },
    html(table, projects) {
      const current = state(table),
        active = Boolean(
          current.project_id || current.record_id || current.from || current.to || current.search,
        );
      return `<details class="register-filter-menu">
        <summary class="table-controls-summary"><span>Search, filter & paging</span>${active ? '<small>Filters active</small>' : '<small>Open when needed</small>'}</summary>
        <form id="register-filter-form" class="form-grid" aria-label="Register filters">
        <label class="field">Search all records<input name="search" type="search" value="${esc(current.search)}"></label>
        <label class="field">Project<select name="project_id"><option value="">All assigned projects</option>${projects.map((project) => `<option value="${esc(project.id)}" ${current.project_id === project.id ? 'selected' : ''}>${esc(project.name)}</option>`).join('')}</select></label>
        <label class="field">From date<input name="from" type="date" value="${esc(current.from)}"></label>
        <label class="field">To date<input name="to" type="date" value="${esc(current.to)}"></label>
        <label class="field">Rows<select name="limit">${[25, 50, 100, 200].map((limit) => `<option ${current.limit === limit ? 'selected' : ''}>${limit}</option>`).join('')}</select></label>
        <div class="actions"><button class="btn" type="submit">Apply filters</button><button class="btn secondary" type="button" id="register-clear">Clear</button></div>
        </form>
      </details><div class="table-pagination"><span>${current.total ? `${current.offset + 1}–${Math.min(current.offset + current.limit, current.total)}` : '0'} of ${current.total} matching records · Exports cover this page</span><div>${current.record_id ? '<button type="button" id="register-clear-record">Show all records</button>' : ''}<button type="button" id="register-prev" ${current.offset === 0 ? 'disabled' : ''}>Previous page</button><button type="button" id="register-next" ${current.offset + current.limit >= current.total ? 'disabled' : ''}>Next page</button></div></div>`;
    },
    bind(table, { refresh, toast }) {
      const form = document.querySelector('#register-filter-form');
      if (!form) return;
      const current = state(table);
      async function change(update) {
        Object.assign(current, update);
        form.querySelectorAll('button').forEach((button) => {
          button.disabled = true;
        });
        try {
          await refresh();
        } catch (error) {
          toast(error.message);
        } finally {
          form.querySelectorAll('button').forEach((button) => {
            button.disabled = false;
          });
        }
      }
      form.onsubmit = (event) => {
        event.preventDefault();
        const values = Object.fromEntries(new FormData(form));
        if (values.from && values.to && values.from > values.to)
          return toast('From date must precede To date.');
        change({ ...values, record_id: '', limit: Number(values.limit), offset: 0 });
      };
      document.querySelector('#register-clear').onclick = () =>
        change({ project_id: '', record_id: '', from: '', to: '', search: '', offset: 0 });
      document
        .querySelector('#register-clear-record')
        ?.addEventListener('click', () => change({ record_id: '', offset: 0 }));
      document.querySelector('#register-prev').onclick = () =>
        change({ offset: Math.max(0, current.offset - current.limit) });
      document.querySelector('#register-next').onclick = () =>
        change({ offset: current.offset + current.limit });
    },
    select(table, { project_id = '', record_id = '', search = '' }) {
      Object.assign(state(table), { project_id, record_id, search, from: '', to: '', offset: 0 });
    },
    clear() {
      states.clear();
      summaries.clear();
    },
  };
}
