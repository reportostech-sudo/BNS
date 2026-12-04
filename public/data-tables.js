const text = (value) =>
  String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim();
const validDate = (value) => {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
};
function rowRange(row) {
  if (row.dataset.dateFrom || row.dataset.dateTo)
    return {
      from: validDate(row.dataset.dateFrom) || validDate(row.dataset.dateTo),
      to: validDate(row.dataset.dateTo) || validDate(row.dataset.dateFrom),
    };
  const value = text(row.textContent),
    dates = [...value.matchAll(/\b(20\d{2}-\d{2}-\d{2})\b/g)].map((x) => x[1]);
  if (!dates.length) {
    const named = [
      ...value.matchAll(
        /\b(\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+20\d{2})\b/gi,
      ),
    ]
      .map((x) => validDate(x[1]))
      .filter(Boolean);
    dates.push(...named);
  }
  return dates.length ? { from: dates[0], to: dates[1] || dates[0] } : null;
}
function titleFor(table, index, page) {
  return (
    text(
      table.closest('.card,.project-section,.security-card')?.querySelector('h2,h3')?.textContent,
    ) || `${page} data ${index + 1}`
  );
}
function exportColumns(table) {
  const heads = [...table.querySelectorAll('thead th')],
    keep = heads
      .map((h, i) => ({ i, label: text(h.textContent) }))
      .filter((x) => x.label && !/^(action|review|actions)$/i.test(x.label));
  return { headers: keep.map((x) => x.label), indexes: keep.map((x) => x.i) };
}
function rowValues(row, indexes) {
  return indexes.map((i) => {
    const cell = row.cells[i];
    if (!cell) return '';
    const clone = cell.cloneNode(true);
    clone.querySelectorAll('button,svg,input,select,textarea').forEach((x) => x.remove());
    return text(clone.textContent);
  });
}
async function download({ format, title, headers, rows, company, from, to, csrf, toast, button }) {
  button.disabled = true;
  const old = button.textContent;
  button.textContent = 'Preparing…';
  try {
    const response = await fetch('/api/export', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
      body: JSON.stringify({ format, title, headers, rows, company, from, to }),
    });
    if (!response.ok) {
      const result = await response.json();
      throw Error(result.error || 'Export failed');
    }
    const blob = await response.blob(),
      disposition = response.headers.get('Content-Disposition') || '',
      filename = /filename="([^"]+)"/.exec(disposition)?.[1] || `report.${format}`,
      url = URL.createObjectURL(blob),
      link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast(`${format === 'xlsx' ? 'Excel' : 'PDF'} exported`);
  } catch (error) {
    toast(error.message);
  } finally {
    button.disabled = false;
    button.textContent = old;
  }
}
export function enhanceDataTables({ root = document, csrf, company, page, toast }) {
  root.querySelectorAll('.table-wrap table').forEach((table, index) => {
    if (table.dataset.enhanced) return;
    if (
      (['Materials', 'Accounts', 'Procurement'].includes(page) ||
        table.closest('.materials-workspace,.material-stat-body')) &&
      !table.closest('.print-bill,.invoice-preview') &&
      !table.classList.contains('equipment-mobile-cards')
    ) {
      const labels = [...table.querySelectorAll('thead th')].map((h) => text(h.textContent));
      table.classList.add('mobile-record-table');
      table.querySelectorAll('tbody tr').forEach((row) => {
        if (row.cells.length === labels.length)
          [...row.cells].forEach((cell, i) => {
            cell.dataset.label = labels[i] || 'Actions';
          });
      });
    }
    const body = table.tBodies[0],
      all = body ? [...body.rows] : [];
    if (!all.length || all.every((r) => r.querySelector('.empty'))) return;
    table.dataset.enhanced = 'true';
    const wrap = table.closest('.table-wrap'),
      title = titleFor(table, index, page),
      hasDates = all.some((row) => rowRange(row)),
      externalDateFilter = Boolean(wrap?.dataset.externalDateFilter),
      tools = document.createElement('details');
    tools.className = 'data-table-controls';
    tools.open = false;
    tools.innerHTML = `<summary class="table-controls-summary"><span>Search, filter & export</span><small data-filter-summary></small></summary><div class="data-table-tools"><label class="table-search-field">Search this table<input type="search" data-table-search placeholder="Name, reference or details…" aria-label="Search this table"></label>${externalDateFilter ? '<div class="undated-table-note">Using the page date filter</div>' : hasDates ? '<div class="data-filter-group"><label>From date<input type="date" data-table-from></label><label>To date<input type="date" data-table-to></label><button class="table-clear" type="button">Clear</button></div>' : '<div class="undated-table-note">Current register · no transaction date available</div>'}<div class="data-export-group"><label>Rows<select data-page-size><option>10</option><option selected>25</option><option>50</option><option>100</option></select></label><button class="table-export" data-format="xlsx" type="button">Excel</button><button class="table-export" data-format="pdf" type="button">PDF</button></div></div>`;
    wrap.before(tools);
    const pager = document.createElement('div');
    pager.className = 'table-pagination';
    wrap.after(pager);
    let current = 1,
      filtered = all;
    const apply = () => {
      const from = tools.querySelector('[data-table-from]')?.value || '',
        to = tools.querySelector('[data-table-to]')?.value || '',
        size = Number(tools.querySelector('[data-page-size]').value),
        query = (tools.querySelector('[data-table-search]')?.value || '').trim().toLowerCase();
      if (from && to && from > to) {
        toast('From date must be before To date.');
        return;
      }
      filtered = all.filter((row) => {
        const range = rowRange(row);
        return (
          (!query || text(row.textContent).toLowerCase().includes(query)) &&
          ((!from && !to) ||
            Boolean(range && (!from || range.to >= from) && (!to || range.from <= to)))
        );
      });
      tools.querySelector('[data-filter-summary]').textContent = [
        query ? 'Search active' : '',
        from || to ? 'Date filter active' : '',
      ]
        .filter(Boolean)
        .join(' · ');
      const pages = Math.max(1, Math.ceil(filtered.length / size));
      current = Math.min(current, pages);
      all.forEach((r) => (r.hidden = true));
      filtered.slice((current - 1) * size, current * size).forEach((r) => (r.hidden = false));
      pager.innerHTML = `<span>${filtered.length ? `${(current - 1) * size + 1}–${Math.min(current * size, filtered.length)} of ${filtered.length}` : 'No matching records'}</span><div><button type="button" data-prev ${current === 1 ? 'disabled' : ''}>Previous</button><b>Page ${current} of ${pages}</b><button type="button" data-next ${current === pages ? 'disabled' : ''}>Next</button></div>`;
      pager.querySelector('[data-prev]').onclick = () => {
        current--;
        apply();
      };
      pager.querySelector('[data-next]').onclick = () => {
        current++;
        apply();
      };
    };
    tools.querySelector('[data-table-search]').addEventListener('input', () => {
      current = 1;
      apply();
    });
    tools.querySelectorAll('input,select').forEach((control) =>
      control.addEventListener('change', () => {
        current = 1;
        apply();
      }),
    );
    tools.querySelector('.table-clear')?.addEventListener('click', () => {
      tools.querySelectorAll('input').forEach((x) => (x.value = ''));
      current = 1;
      apply();
    });
    tools.querySelectorAll('[data-format]').forEach(
      (button) =>
        (button.onclick = () => {
          const { headers, indexes } = exportColumns(table);
          download({
            format: button.dataset.format,
            title,
            headers,
            rows: filtered.map((r) => rowValues(r, indexes)),
            company,
            from: tools.querySelector('[data-table-from]')?.value || '',
            to: tools.querySelector('[data-table-to]')?.value || '',
            csrf,
            toast,
            button,
          });
        }),
    );
    apply();
  });
}
