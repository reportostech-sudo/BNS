import { reminderAge } from './approval-reminders-ui.js';
const esc = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
export function notificationKey(item) {
  let n = 2166136261;
  const parts = [item.target, item.kind, item.id, item.title, item.detail];
  if (item.review_required) parts.push(item.reminder_stage, item.reminder_cycle);
  for (const ch of parts.join('|')) n = Math.imul(n ^ ch.charCodeAt(0), 16777619);
  return 'n' + (n >>> 0).toString(36);
}
export function readNotifications(userId) {
  try {
    return new Set(
      JSON.parse(localStorage.getItem('nirman-notifications-read:' + userId) || '[]')
        .filter((v) => typeof v === 'string')
        .slice(-500),
    );
  } catch {
    return new Set();
  }
}
export function insuranceDeadlineMarkup(item) {
  if (!item.deadline_label) return '';
  return `<small><b${item.overdue ? ' class="insurance-overdue-badge"' : ''}>${item.overdue ? '<span aria-hidden="true">!</span>' : ''}${esc(item.deadline_label)}</b> · Expiry <time datetime="${esc(item.due_date)}">${esc(item.due_date)}</time></small>`;
}
export function notificationPanel(items, read) {
  const unread = items.filter((i) => !read.has(notificationKey(i))).length;
  return `<details class="notification-menu"><summary class="iconbutton" aria-label="Notifications, ${unread} unread" title="Notifications"><svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></svg>${unread ? `<span class="notification-count">${unread > 99 ? '99+' : unread}</span>` : ''}</summary><section class="notification-popover" aria-label="Notification list"><header class="notification-heading"><div><strong>Notifications</strong><small>${unread} unread · ${items.length} need attention</small></div><button type="button" class="linkbutton" id="notification-mark-all" ${unread ? '' : 'disabled'}>Mark all read</button></header><div class="notification-scroll">${items.map((i, index) => `<button type="button" class="notification-item ${read.has(notificationKey(i)) ? '' : 'unread'}" data-notification-index="${index}"><span class="notification-status" aria-hidden="true"></span><span><strong>${esc(i.title)}</strong><small>${esc(i.detail)}</small>${insuranceDeadlineMarkup(i)}<em>${esc(i.target)}</em>${i.review_required ? `<span class="reminder-stage ${esc(i.reminder_stage)}">${esc(i.reminder_label)} · ${esc(reminderAge(i))}</span>` : ''}</span><span aria-hidden="true">›</span></button>`).join('') || '<div class="notification-empty">You’re up to date.<small>No items need attention in these checks.</small></div>'}</div><footer class="notification-footer"><button type="button" class="linkbutton" id="notification-refresh">Refresh notifications</button></footer></section></details>`;
}
export function bindNotifications({ items, userId, onOpen, onRefresh }) {
  const menu = document.querySelector('.notification-menu');
  if (!menu) return;
  let read = readNotifications(userId);
  const save = () => {
    try {
      localStorage.setItem(
        'nirman-notifications-read:' + userId,
        JSON.stringify([...read].slice(-500)),
      );
    } catch {}
  };
  const update = () => {
    const unread = items.filter((i) => !read.has(notificationKey(i))).length,
      badge = menu.querySelector('.notification-count');
    if (badge) {
      if (unread) badge.textContent = unread > 99 ? '99+' : unread;
      else badge.remove();
    }
    menu
      .querySelector('summary')
      .setAttribute('aria-label', 'Notifications, ' + unread + ' unread');
    menu.querySelector('.notification-heading small').textContent =
      unread + ' unread · ' + items.length + ' need attention';
    menu.querySelector('#notification-mark-all').disabled = !unread;
  };
  menu.addEventListener('toggle', () => {
    if (menu.open)
      document.querySelectorAll('.account-menu[open]').forEach((m) => (m.open = false));
  });
  menu.querySelectorAll('[data-notification-index]').forEach(
    (button) =>
      (button.onclick = () => {
        const item = items[Number(button.dataset.notificationIndex)];
        if (!item) return;
        read.add(notificationKey(item));
        save();
        button.classList.remove('unread');
        menu.open = false;
        update();
        onOpen(item);
      }),
  );
  menu.querySelector('#notification-mark-all').onclick = () => {
    items.forEach((i) => read.add(notificationKey(i)));
    save();
    menu.querySelectorAll('.notification-item').forEach((b) => b.classList.remove('unread'));
    update();
  };
  menu.querySelector('#notification-refresh').onclick = async (event) => {
    event.target.disabled = true;
    try {
      await onRefresh();
      const refreshed = document.querySelector('.notification-menu');
      if (refreshed) refreshed.open = true;
    } finally {
      event.target.disabled = false;
    }
  };
}
