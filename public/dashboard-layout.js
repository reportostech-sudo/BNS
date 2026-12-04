export const dashboardWidgets = [
  { id: 'summary', label: 'Summary cards', width: 'full' },
  { id: 'performance', label: 'Project performance', width: 'half' },
  { id: 'watchlist', label: 'Priority watchlist', width: 'full' },
  { id: 'shortcuts', label: 'Work area shortcuts', width: 'full' },
  { id: 'health', label: 'Portfolio health', width: 'half' },
  { id: 'projects', label: 'Project portfolio', width: 'full' },
  { id: 'expenses', label: 'Expenses by category', width: 'half' },
  { id: 'pending', label: 'Reports awaiting review (combined with attention)', width: 'half' },
  { id: 'activity', label: 'Recent activity', width: 'half' },
  { id: 'site-watch', label: 'Site watch', width: 'half' },
  { id: 'attendance', label: "Today's worker attendance", width: 'full' },
  { id: 'attention', label: 'Attention required', width: 'full' },
  { id: 'machines', label: 'My assigned machines', width: 'half' },
  { id: 'extra-access', label: 'Additional access', width: 'half' },
  { id: 'machine-activity', label: 'Recent equipment logs', width: 'half' },
  { id: 'access', label: 'Your access', width: 'half' },
];

export function normalizeDashboardLayout(widgets = []) {
  if (!Array.isArray(widgets) || widgets.length > dashboardWidgets.length)
    throw Error('Choose a valid dashboard layout.');
  const ids = new Set();
  const result = widgets.map((widget) => {
    if (
      !widget ||
      !dashboardWidgets.some((item) => item.id === widget.id) ||
      ids.has(widget.id) ||
      typeof widget.visible !== 'boolean' ||
      !['full', 'half'].includes(widget.width)
    )
      throw Error('Choose valid, unique dashboard sections and sizes.');
    ids.add(widget.id);
    return { id: widget.id, visible: widget.visible, width: widget.width };
  });
  for (const widget of dashboardWidgets)
    if (!ids.has(widget.id)) result.push({ id: widget.id, visible: true, width: widget.width });
  return result;
}

export function moveDashboardWidget(widgets, id, targetId) {
  const result = widgets.map((widget) => ({ ...widget }));
  const from = result.findIndex((widget) => widget.id === id),
    to = result.findIndex((widget) => widget.id === targetId);
  if (from < 0 || to < 0 || from === to) return result;
  result.splice(to, 0, result.splice(from, 1)[0]);
  return result;
}
