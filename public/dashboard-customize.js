import {
  dashboardWidgets,
  normalizeDashboardLayout,
  moveDashboardWidget,
} from './dashboard-layout.js';

const esc = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (character) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character],
  );
const headings = {
  'Project performance': 'performance',
  'Portfolio health': 'health',
  'Site watch': 'site-watch',
  'Priority watchlist': 'watchlist',
  'Your access': 'access',
  'My assigned machines': 'machines',
  'Additional access': 'extra-access',
  'Recent log activity': 'machine-activity',
};

export function mountPersonalDashboard({ root, layout, api, modal, close, onSaved, toast }) {
  if (!root) return;
  const nodes = new Map();
  const find = (id, selector) => {
    const node = root.querySelector(selector);
    if (node) nodes.set(id, node);
  };
  find('summary', '.stats');
  find('shortcuts', '.resource-stats');
  find('projects', '.project-area');
  find('expenses', '.expense-chart-card');
  find('activity', '.dashboard-activity-card');
  find('attention', '.attention-card');
  const attendance = root.querySelector('#dashboard-mark-attendance')?.closest('.card');
  if (attendance) nodes.set('attendance', attendance);
  for (const card of root.querySelectorAll('.card')) {
    const id = headings[card.querySelector('.card-head h2')?.textContent.trim()];
    if (id) nodes.set(id, card);
  }
  const widgets = normalizeDashboardLayout(layout?.widgets);
  const toolbar = document.createElement('div');
  toolbar.className = 'dashboard-customize-bar';
  toolbar.innerHTML =
    '<span>Your personal dashboard</span><button class="btn secondary" id="dashboard-customize" type="button">Customize dashboard</button>';
  root.prepend(toolbar);
  const grid = document.createElement('div');
  grid.className = 'personal-dashboard-grid';
  for (const widget of widgets) {
    const node = nodes.get(widget.id);
    if (!node) continue;
    const section = document.createElement('section');
    section.className = 'dashboard-widget dashboard-widget-' + widget.width;
    section.dataset.widgetId = widget.id;
    section.hidden = !widget.visible;
    section.setAttribute(
      'aria-label',
      dashboardWidgets.find((item) => item.id === widget.id).label,
    );
    section.append(node);
    grid.append(section);
  }
  root.querySelectorAll('.grid-main').forEach((node) => node.remove());
  root.append(grid);
  if (!widgets.some((widget) => widget.visible && nodes.has(widget.id))) {
    const empty = document.createElement('p');
    empty.className = 'summary-note dashboard-empty';
    empty.textContent =
      'All dashboard sections are hidden. Use Customize dashboard to show them again.';
    grid.append(empty);
  }
  toolbar.querySelector('button').onclick = () => {
    let draft = widgets.map((widget) => ({ ...widget }));
    modal(
      `<form id="dashboard-layout-form"><div class="modal-header"><div><h2>Customize your dashboard</h2><p>Show what you need. Drag sections or use the arrow buttons to change their order.</p></div><button type="button" data-close aria-label="Close dashboard customization">×</button></div><div class="dashboard-layout-body"><p class="accounts-note">Your choices are saved to your account. Half-width sections use the full width on phones. Hidden alerts remain available in Notifications.</p><ol id="dashboard-layout-list" aria-label="Dashboard sections"></ol><p id="dashboard-layout-announcement" role="status" class="accounts-note"></p><p id="dashboard-layout-error" class="form-error" role="alert"></p></div><div class="modal-footer"><button class="btn secondary" id="dashboard-layout-reset" type="button">Restore defaults</button><button class="btn secondary" type="button" data-close>Cancel</button><button class="btn" type="submit">Save layout</button></div></form>`,
    );
    const form = document.querySelector('#dashboard-layout-form');
    const list = form.querySelector('#dashboard-layout-list');
    const announce = (message) => {
      form.querySelector('#dashboard-layout-announcement').textContent = message;
    };
    let dragging = null;
    function move(id, targetId) {
      draft = moveDashboardWidget(draft, id, targetId);
      draw();
      const visible = draft.filter((widget) => nodes.has(widget.id));
      announce(
        dashboardWidgets.find((widget) => widget.id === id).label +
          ' moved to position ' +
          (visible.findIndex((widget) => widget.id === id) + 1) +
          '.',
      );
    }
    function draw() {
      const available = draft.filter((widget) => nodes.has(widget.id));
      list.innerHTML = available
        .map((widget, index) => {
          const label = dashboardWidgets.find((item) => item.id === widget.id).label;
          return `<li data-layout-id="${widget.id}" draggable="true"><span class="dashboard-drag-handle" aria-hidden="true" title="Drag to reorder">⠿</span><label class="dashboard-layout-visible"><input type="checkbox" data-widget-visible="${widget.id}" ${widget.visible ? 'checked' : ''}><span>${esc(label)}</span></label><label class="dashboard-layout-size"><span>Width</span><select data-widget-width="${widget.id}" aria-label="Width for ${esc(label)}"><option value="half" ${widget.width === 'half' ? 'selected' : ''}>Half</option><option value="full" ${widget.width === 'full' ? 'selected' : ''}>Full</option></select></label><div class="dashboard-layout-move"><button class="btn secondary" type="button" data-widget-move="${widget.id}" data-target="${available[index - 1]?.id || ''}" aria-label="Move ${esc(label)} up" ${index === 0 ? 'disabled' : ''}>↑</button><button class="btn secondary" type="button" data-widget-move="${widget.id}" data-target="${available[index + 1]?.id || ''}" aria-label="Move ${esc(label)} down" ${index === available.length - 1 ? 'disabled' : ''}>↓</button></div></li>`;
        })
        .join('');
      list.querySelectorAll('[data-widget-visible]').forEach((input) => {
        input.onchange = () => {
          draft.find((widget) => widget.id === input.dataset.widgetVisible).visible = input.checked;
        };
      });
      list.querySelectorAll('[data-widget-width]').forEach((select) => {
        select.onchange = () => {
          draft.find((widget) => widget.id === select.dataset.widgetWidth).width = select.value;
        };
      });
      list.querySelectorAll('[data-widget-move]').forEach((button) => {
        button.onclick = () => {
          const id = button.dataset.widgetMove,
            label = button.getAttribute('aria-label');
          move(id, button.dataset.target);
          const next = [...list.querySelectorAll('[data-widget-move]')].find(
            (item) => item.getAttribute('aria-label') === label,
          );
          (next?.disabled
            ? next.parentElement.querySelector('button:not(:disabled)')
            : next
          )?.focus();
        };
      });
      list.querySelectorAll('[data-layout-id]').forEach((row) => {
        row.ondragstart = (event) => {
          if (event.target.closest('input,select,button')) {
            event.preventDefault();
            return;
          }
          dragging = row.dataset.layoutId;
          event.dataTransfer.effectAllowed = 'move';
          event.dataTransfer.setData('text/plain', dragging);
          row.classList.add('is-dragging');
        };
        row.ondragover = (event) => {
          if (!dragging) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = 'move';
          row.classList.add('drag-over');
        };
        row.ondragleave = () => row.classList.remove('drag-over');
        row.ondrop = (event) => {
          event.preventDefault();
          if (dragging && nodes.has(dragging)) move(dragging, row.dataset.layoutId);
          dragging = null;
        };
        row.ondragend = () => {
          dragging = null;
          list
            .querySelectorAll('li')
            .forEach((item) => item.classList.remove('is-dragging', 'drag-over'));
        };
      });
    }
    draw();
    form.querySelector('#dashboard-layout-reset').onclick = () => {
      draft = normalizeDashboardLayout();
      draw();
      announce('Default sections, order and widths restored. Save to apply.');
    };
    form.onsubmit = async (event) => {
      event.preventDefault();
      const save = form.querySelector('[type="submit"]');
      save.disabled = true;
      form.querySelector('#dashboard-layout-error').textContent = '';
      try {
        const saved = await api('dashboard/layout', 'PATCH', {
          version: layout?.version || 0,
          widgets: draft,
        });
        close();
        onSaved(saved);
        toast('Dashboard layout saved');
      } catch (error) {
        form.querySelector('#dashboard-layout-error').textContent = error.message;
        save.disabled = false;
      }
    };
  };
}
