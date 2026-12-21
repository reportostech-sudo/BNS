/** Shared, side-effect-free formatting helpers for browser UI modules. */
export function escapeHtml(value) {
  return String(value ?? '').replace(
    /[&<>"']/g,
    (character) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character],
  );
}

export function shortDate(value) {
  return String(value || '').slice(0, 10);
}

export function formatNpr(value, maximumFractionDigits = 2) {
  const amount =
    maximumFractionDigits < 2
      ? new Intl.NumberFormat('en-IN', { maximumFractionDigits }).format(Number(value || 0))
      : formatAmount(value, maximumFractionDigits);
  return 'NPR ' + amount;
}

export function formatAmount(value, maximumFractionDigits = 2) {
  return new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits,
    trailingZeroDisplay: 'stripIfInteger',
  }).format(Number(value || 0));
}

export function formatQuantity(value, maximumFractionDigits = 6) {
  if (value == null || value === '' || !Number.isFinite(Number(value))) return '—';
  return new Intl.NumberFormat('en-IN', {
    maximumFractionDigits,
    minimumFractionDigits: 0,
  }).format(Number(value));
}

export function statusBadge(value, normalizeClass = false) {
  const text = String(value ?? '');
  const className = normalizeClass ? text.replaceAll(' ', '-') : text;
  return `<span class="badge ${escapeHtml(className)}">${escapeHtml(text)}</span>`;
}

export function kathmanduToday(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kathmandu',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}
