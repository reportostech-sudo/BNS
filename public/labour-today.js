const esc = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
export function labourTodaySnapshot({
  attendance = [],
  workers = [],
  groups = [],
  projects = [],
  day,
}) {
  const names = new Map(workers.map((w) => [w.id, w])),
    sites = new Map(projects.map((p) => [p.id, p.name]));
  const recorded = attendance.filter(
    (a) => String(a.work_date || '').slice(0, 10) === day && a.status === 'Recorded',
  );
  const present = recorded
    .filter((a) => ['Present', 'Half day'].includes(a.attendance_status))
    .map((a) => ({
      ...a,
      worker_name: names.get(a.worker_id)?.name || 'Worker name unavailable',
      trade: names.get(a.worker_id)?.trade || '',
      code: names.get(a.worker_id)?.code || '',
      site_name: sites.get(a.project_id) || 'Assigned site',
    }));
  return {
    present,
    recordedCount: recorded.length,
    workerCount: new Set(present.map((a) => a.worker_id)).size,
    groups: groups
      .filter((a) => String(a.work_date || '').slice(0, 10) === day)
      .map((a) => ({ ...a, site_name: sites.get(a.project_id) || 'Assigned site' })),
  };
}
export function openLabourToday({ records, groups, projects, day, modal }) {
  const snapshot = labourTodaySnapshot({ ...records, groups, projects, day });
  let projectId = '',
    query = '';
  const draw = () => {
    const rows = snapshot.present.filter(
        (a) =>
          (!projectId || a.project_id === projectId) &&
          (!query ||
            [a.worker_name, a.trade, a.code, a.site_name, a.work_description]
              .join(' ')
              .toLowerCase()
              .includes(query.toLowerCase())),
      ),
      groupRows = snapshot.groups.filter((a) => !projectId || a.project_id === projectId);
    modal(
      `<div class="modal-header"><div><h2>Labour on site today</h2><p>${esc(day)} · Nepal · ${new Set(rows.map((a) => a.worker_id)).size} named workers</p></div><button data-close aria-label="Close">×</button></div><div class="detail-body labour-today-body" style="display:block;overflow:auto;padding:20px"><div class="filter-row"><input id="today-labour-search" aria-label="Search today's workers" placeholder="Search name, trade or work…" value="${esc(query)}"><select id="today-labour-project" aria-label="Filter workers by site"><option value="">All assigned sites</option>${projects.map((p) => `<option value="${esc(p.id)}" ${p.id === projectId ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></div><p class="accounts-note">Present and half-day attendance recorded for today. Work details come from attendance entries; they are not live GPS or clock-in tracking.</p><div class="table-wrap"><table><thead><tr><th>Worker / trade</th><th>Working site</th><th>Attendance</th><th>Work status / activity</th><th>Hours / overtime</th></tr></thead><tbody>${rows.map((a) => `<tr><td data-label="Worker / trade"><strong>${esc(a.worker_name)}</strong><small>${esc(a.code)} · ${esc(a.trade)}</small></td><td data-label="Working site">${esc(a.site_name)}</td><td data-label="Attendance">${esc(a.attendance_status)}</td><td data-label="Work status / activity"><strong>${esc(a.work_status || 'Not specified')}</strong><small>${esc(a.work_description || 'Work details not recorded')}</small></td><td data-label="Hours / overtime">${esc(a.hours || 0)} h · ${esc(a.overtime_hours || 0)} OT</td></tr>`).join('') || '<tr><td colspan="5" class="empty">No named workers marked present for today at this site.</td></tr>'}</tbody></table></div>${groupRows.length ? `<h3 style="margin-top:24px">Group attendance — names not recorded</h3><p class="accounts-note">Group estimates are shown separately and are not added to the named worker count, because they may overlap.</p>${groupRows.map((g) => `<div class="pending-item"><strong>${esc(g.trade)}</strong><p>${esc(g.site_name)} · ${esc(g.workers)} workers · ${esc(g.hours || 0)} hours per worker</p></div>`).join('')}` : ''}</div>`,
    );
    const input = document.querySelector('#today-labour-search');
    input.oninput = (event) => {
      const position = event.target.selectionStart;
      query = event.target.value;
      draw();
      const replacement = document.querySelector('#today-labour-search');
      replacement.focus();
      replacement.setSelectionRange(position, position);
    };
    document.querySelector('#today-labour-project').onchange = (event) => {
      projectId = event.target.value;
      draw();
    };
    document.querySelector('.modal')?.classList.add('project-wide-modal');
    document.querySelector('.labour-today-body table')?.classList.add('equipment-mobile-cards');
  };
  draw();
}
