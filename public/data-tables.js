const text = (value) =>
  String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim();
const textBoundaries = 'td,th,br,small,strong,p,div,dt,dd,li,.badge';
function tableText(node) {
  if (node.nodeType === 3) return node.textContent;
  if (node.nodeType !== 1) return '';
  const content = Array.from(node.childNodes, tableText).join('');
  return node.matches(textBoundaries) ? ' ' + content + ' ' : content;
}
const documentTable = (table) => table.closest('.print-bill,.invoice-preview,.po-sheet');
const validDate = (value) => {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
};
function rowRange(row, value) {
  if (row.dataset.dateFrom || row.dataset.dateTo)
    return {
      from: validDate(row.dataset.dateFrom) || validDate(row.dataset.dateTo),
      to: validDate(row.dataset.dateTo) || validDate(row.dataset.dateFrom),
    };
  const dates = [...value.matchAll(/\b(20\d{2}-\d{2}-\d{2})\b/g)].map((x) => x[1]);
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
    const lines = [...cell.querySelectorAll('[data-export-line]')];
    if (lines.length)
      return lines
        .map((line) => {
          const value = line.textContent.split(/\r?\n/).map(text).join('\n').trim();
          return line.dataset.exportLine ? line.dataset.exportLine + ': ' + value : value;
        })
        .filter(Boolean)
        .join('\n');
    const clone = cell.cloneNode(true);
    clone.querySelectorAll('button,svg,input,select,textarea').forEach((x) => x.remove());
    return text(tableText(clone));
  });
}
async function download({
  format,
  title,
  headers,
  rows,
  company,
  from,
  to,
  layout,
  csrf,
  toast,
  button,
}) {
  button.disabled = true;
  const old = button.textContent;
  button.textContent = 'Preparing…';
  try {
    const response = await fetch('/api/export', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
      body: JSON.stringify({ format, title, headers, rows, company, from, to, layout }),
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
const revealRows = new WeakMap();

export function revealTableRow(row) {
  revealRows.get(row.closest('table'))?.(row);
}

export function prepareMobileTables(root) {
  root
    .querySelectorAll(
      '.table-wrap > table:not(.mobile-record-table,.accounts-record-table,.equipment-mobile-cards,.project-list-table)',
    )
    .forEach((table) => {
      if (documentTable(table)) return;
      const header = table.tHead;
      if (header?.rows.length !== 1) return;
      const headings = [...header.rows[0].cells];
      if (!headings.length || headings.some((cell) => cell.colSpan !== 1)) return;

      table.classList.add(
        table.closest('#accounts-records') ? 'accounts-record-table' : 'mobile-record-table',
      );
      table.setAttribute('role', 'table');
      header.setAttribute('role', 'rowgroup');
      header.rows[0].setAttribute('role', 'row');
      headings.forEach((cell) => cell.setAttribute('role', 'columnheader'));
      [...table.tBodies].forEach((body) => {
        body.setAttribute('role', 'rowgroup');
        [...body.rows].forEach((row) => {
          row.setAttribute('role', 'row');
          [...row.cells].forEach((cell) => {
            cell.setAttribute('role', cell.tagName === 'TH' ? 'rowheader' : 'cell');
            if (row.cells.length === headings.length && !cell.hasAttribute('data-label')) {
              cell.dataset.label = text(headings[cell.cellIndex].textContent) || 'Actions';
            }
          });
        });
      });
    });
}

export function enhanceDataTables({ root = document, csrf, company, page, toast }) {
  prepareMobileTables(root);
  root.querySelectorAll('.table-wrap table').forEach((table, index) => {
    if (
      table.dataset.enhanced ||
      documentTable(table) ||
      table.closest('[data-no-pagination="true"]')
    )
      return;
    const body = table.tBodies[0],
      all = body ? [...body.rows] : [];
    if (!all.length || all.every((r) => r.querySelector('.empty'))) return;
    table.dataset.enhanced = 'true';
    const wrap = table.closest('.table-wrap'),
      title = titleFor(table, index, page),
      hasDates = all.some((row) => rowRange(row, text(tableText(row)))),
      externalDateFilter = Boolean(wrap?.dataset.externalDateFilter),
      tools = document.createElement('details');
    tools.className = 'data-table-controls';
    tools.open = false;
    tools.innerHTML = `<summary class="table-controls-summary"><span>Search, filter & export</span><small data-filter-summary></small></summary><div class="data-table-tools"><label class="table-search-field">Search this table<input type="search" data-table-search placeholder="Name, reference or details…" aria-label="Search this table"></label>${externalDateFilter ? '<div class="undated-table-note">Using the page date filter</div>' : hasDates ? '<div class="data-filter-group"><label>From date<input type="date" data-table-from></label><label>To date<input type="date" data-table-to></label><button class="table-clear" type="button">Clear</button></div>' : '<div class="undated-table-note">Current register · no transaction date available</div>'}<div class="data-export-group"><label>Rows<select data-page-size><option>10</option><option selected>25</option><option>50</option><option>100</option></select></label><button class="table-export" data-format="xlsx" type="button">Excel</button><button class="table-export" data-format="pdf" type="button">PDF</button></div></div>`;
    if (wrap.dataset.tableControlsLabel)
      tools.querySelector('.table-controls-summary > span').textContent =
        wrap.dataset.tableControlsLabel;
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
        if (!query && !from && !to) return true;
        const value = text(tableText(row));
        if (query && !value.toLowerCase().includes(query)) return false;
        const range = from || to ? rowRange(row, value) : null;
        return (
          (!from && !to) ||
          Boolean(range && (!from || range.to >= from) && (!to || range.from <= to))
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
      pager.innerHTML = `<span>${filtered.length ? `${(current - 1) * size + 1}–${Math.min(current * size, filtered.length)} of ${filtered.length}` : 'No matching records'}</span><div><button type="button" data-prev ${current === 1 ? 'disabled' : ''}>Previous</button><b tabindex="-1">Page ${current} of ${pages}</b><button type="button" data-next ${current === pages ? 'disabled' : ''}>Next</button></div>`;
      const turnPage = (delta, selector) => {
        current += delta;
        apply();
        (pager.querySelector(selector + ':enabled') || pager.querySelector('b')).focus({
          preventScroll: true,
        });
      };
      pager.querySelector('[data-prev]').onclick = () => turnPage(-1, '[data-prev]');
      pager.querySelector('[data-next]').onclick = () => turnPage(1, '[data-next]');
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
            layout: table.dataset.exportLayout,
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
    revealRows.set(table, (row) => {
      const index = filtered.indexOf(row);
      if (index < 0 || !row.hidden) return;
      const size = Number(tools.querySelector('[data-page-size]').value);
      current = Math.floor(index / size) + 1;
      apply();
    });
    apply();
  });
}
