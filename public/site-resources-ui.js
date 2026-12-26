import { workStageOptions } from './work-stage-selection.js';
import { canReviewSubmission } from './review-access.js';
import { addPartyLookup } from './party-picker.js';
let equipmentRecordOpener = null;
export function openEquipmentRecord(id) {
  return equipmentRecordOpener?.(id);
}
import {
  procurementView,
  bindProcurement,
  storeRequestsView,
  latestRequestUpdate,
} from './procurement-ui.js?v=running-packages1';
import { loadMaterialTransfers } from './material-transfers-ui.js?v=own-review1';
import { loadMaterialUse, selectMaterialUseProject } from './material-use-ui.js?v=own-review1';
import {
  purposeOptions,
  equipmentBillingPanel,
  bindEquipmentBillingPanel,
} from './equipment-work-ui.js?v=office-equipment1';
import { maintenanceHistory, bindMaintenance } from './maintenance-ui.js?v=maintenance-history1';
import { insuranceClaimsPanel, bindInsuranceClaims } from './equipment-insurance-ui.js';
import {
  escapeHtml as e,
  formatNpr,
  formatQuantity,
  kathmanduToday,
  shortDate as d,
  statusBadge,
} from './ui-utils.js';

const siteToday = () => kathmanduToday();
const cash = (value) => formatNpr(value, 2);
const pill = (value) => statusBadge(value, true);
const table = (heads, rows, empty, className = '') =>
  `<div class="table-wrap"><table class="${className}"><thead><tr>${heads.map((x) => `<th>${x}</th>`).join('')}</tr></thead><tbody>${rows.join('') || `<tr><td class="empty" colspan="${heads.length}">${empty}</td></tr>`}</tbody></table></div>`;
const projectOptions = (projects, value = '') =>
  projects
    .map((p) => `<option value="${p.id}" ${p.id === value ? 'selected' : ''}>${e(p.name)}</option>`)
    .join('');
const field = (label, name, type = 'text', value = '', extra = '') =>
  `<label class="field">${label}<input name="${name}" type="${type}" value="${e(value)}" ${extra}></label>`;
const select = (label, name, options, extra = '') =>
  `<label class="field">${label}<select name="${name}" ${extra}>${options.map((x) => `<option value="${e(Array.isArray(x) ? x[0] : x)}">${e(Array.isArray(x) ? x[1] : x)}</option>`).join('')}</select></label>`;

export const equipmentRequestsPanel = ({ records, projects, can, approvalOnly = false }) => {
  const machines = records.equipment || [],
    requests = [...(records.equipment_requests || [])]
      .filter((request) => !approvalOnly || request.can_review)
      .sort((a, b) => String(b.requested_at).localeCompare(String(a.requested_at))),
    rows = requests.map((request) => {
      const machine = machines.find((item) => item.id === request.equipment_id),
        stage = (records.equipment_stages || []).find((item) => item.id === request.milestone_id);
      return `<tr data-record-id="${e(request.id)}"><td data-label="Request / status"><strong>${e(request.request_no)}</strong><small>${pill(request.status)} · ${e(request.priority)}</small></td><td data-label="Machine / work"><strong>${e(request.machine_type)}</strong><small>${e(request.work_description)}</small></td><td data-label="Site / stage"><strong>${e(projects.find((item) => item.id === request.project_id)?.name || 'Project')}</strong><small>${e(request.site_location || 'Location not specified')}${stage ? ' · ' + e(stage.title) : ''}</small></td><td data-label="Required period"><strong>${d(request.required_from)} → ${d(request.required_to)}</strong><small>${request.operator_required ? 'Operator required' : 'Site operator available'}</small></td><td data-label="Allocation">${machine ? `<strong>${e(machine.name)}</strong><small>${e(machine.registration)}</small>` : '<span>Not allocated</span>'}${request.decision_note ? `<small>${e(request.decision_note)}</small>` : ''}</td><td data-label="Audit"><strong>${e(request.requested_by_name)}</strong><small>${d(request.requested_at)}</small>${request.reviewed_by_name ? `<small>${e(request.status)} by ${e(request.reviewed_by_name)}</small>` : ''}${request.can_review ? `<button class="linkbutton" data-equipment-request-review="${e(request.id)}">Review & allocate</button>` : ''}</td></tr>`;
    });
  return `<section class="card equipment-request-panel"><div class="card-head"><div><h2>Site machine requests</h2><p>Plan the work first; a different authorized user independently allocates and transfers the machine.</p></div>${!approvalOnly && can('request:equipment') ? '<button class="btn" id="new-equipment-request">+ Request machine</button>' : ''}</div>${table(['Request / status', 'Machine / work', 'Site / stage', 'Required period', 'Allocation', 'Audit'], rows, approvalOnly ? 'No pending machine requests require your allocation.' : 'No machine requests have been submitted.', 'equipment-request-table')}</section>`;
};

let materialTab = 'stock';
export function selectMaterialSection(section, projectId) {
  materialTab = section;
  if (section === 'use' && projectId) selectMaterialUseProject(projectId);
}
const equipmentLocationName = (projects, id, fallback = '') =>
  id === null ? 'Head Office' : projects.find((project) => project.id === id)?.name || fallback;
export function siteResourcesView({
  page,
  records,
  projects,
  can,
  user,
  procurement = {},
  materialSection,
  projectId,
}) {
  const materials = records.materials || [],
    transactions = records.material_transactions || [],
    stockCounts = records.material_stock_counts || [],
    equipment = records.equipment || [],
    logs = records.equipment_logs || [],
    fuelRequests = records.equipment_fuel_requests || [],
    cost = records.can_view_cost;
  if (page === 'Materials') {
    const low = materials.filter((m) => Number(m.stock) < Number(m.minimum));
    const materialNames = new Map(materials.map((material) => [material.id, material.name]));
    const stockRows = materials.map(
      (m) =>
        `<tr data-record-id="${e(m.id)}"><td><strong>${e(m.name)}</strong><small>${e(m.category)}${m.specification ? ' · ' + e(m.specification) : ''}</small></td><td>${e(projects.find((p) => p.id === m.project_id)?.name)}</td><td>${e(m.store_location)}</td><td><strong>${formatQuantity(m.stock)} ${e(m.unit)}</strong><small>Opening ${formatQuantity(m.opening_stock)} · Minimum ${formatQuantity(m.minimum)}</small></td><td>${pill(Number(m.stock) < Number(m.minimum) ? 'Low stock' : 'Available')}</td><td>${can('create:materials') ? `<button class="btn secondary" data-stock-move="${m.id}">Record receipt / adjustment</button>` : ''}</td></tr>`,
    );
    const txRows = [...transactions]
      .sort((a, b) =>
        String(b.created_at || b.transaction_date).localeCompare(
          String(a.created_at || a.transaction_date),
        ),
      )
      .map((t) => {
        const m = materials.find((x) => x.id === t.material_id);
        return `<tr data-record-id="${e(t.id)}"><td>${d(t.transaction_date)}<small>${e(t.reference)}</small></td><td><strong>${e(m?.name)}</strong><small>${e(projects.find((p) => p.id === t.project_id)?.name)}</small></td><td>${pill(t.type)}</td><td>${formatQuantity(t.quantity)} ${e(m?.unit)}</td>${cost ? `<td>${cash(t.unit_rate)}<small>${cash(Number(t.quantity) * Number(t.unit_rate))} total</small></td>` : ''}<td>${e(t.party || t.destination || '—')}<small>${e(t.remarks || '')}</small></td><td>${e(t.created_by_name)}<small>${new Date(t.created_at).toLocaleString('en-GB')}</small></td></tr>`;
      });
    const stockView = (section) => {
      const stock = section === 'stock';
      return `<section class="card"><div class="card-head"><div><h2>${stock ? 'Current stock balances' : 'Stock movement ledger'}</h2>
        <p>${stock ? 'Available quantities by store or yard.' : 'Receipts, issues, physical returns and adjustments. Latest recorded first.'}</p></div>
        ${can('create:materials') ? `<div class="actions"><button class="btn secondary" id="new-stock-movement">Record receipt / adjustment</button>${stock ? '<button class="btn" id="new-material">Add stock item</button>' : ''}</div>` : ''}
        </div>${
          stock
            ? table(
                ['Material', 'Project', 'Store / yard', 'Balance', 'Health', 'Actions'],
                stockRows,
                'No stock items are registered.',
              )
            : table(
                [
                  'Date / reference',
                  'Material / project',
                  'Movement',
                  'Quantity',
                  ...(cost ? ['Rate / value'] : []),
                  'Party / destination',
                  'Recorded by',
                ],
                txRows,
                'No stock movements have been recorded.',
              )
        }
      </section>`;
    };
    const countRows = [...stockCounts]
      .sort((a, b) => String(b.submitted_at).localeCompare(String(a.submitted_at)))
      .map((row) => {
        const material = materials.find((item) => item.id === row.material_id),
          review = row.can_review
            ? `<div class="stock-count-actions"><button class="linkbutton" data-stock-count-review="${row.id}:Approved">Approve</button><button class="linkbutton danger" data-stock-count-review="${row.id}:Rejected">Reject</button></div>`
            : '';
        return `<tr data-record-id="${e(row.id)}"><td data-label="Count / date"><strong>${e(row.count_no)}</strong><small>${d(row.counted_date)}</small></td><td data-label="Material / project"><strong>${e(material?.name || 'Material')}</strong><small>${e(projects.find((p) => p.id === row.project_id)?.name || '')}</small></td><td data-label="Ledger quantity">${formatQuantity(row.system_quantity)} ${e(material?.unit || '')}</td><td data-label="Physical quantity"><strong>${formatQuantity(row.counted_quantity)} ${e(material?.unit || '')}</strong><small>Variance ${Number(row.variance_quantity) > 0 ? '+' : ''}${formatQuantity(row.variance_quantity)}</small></td><td data-label="Status">${pill(row.status)}${review}</td><td data-label="Audit"><strong>${e(row.submitted_by_name)}</strong><small>${e(row.note || 'No variance note')}</small>${row.reviewed_by_name ? `<small>${e(row.status)} by ${e(row.reviewed_by_name)}</small>` : ''}${row.decision_note ? `<small>${e(row.decision_note)}</small>` : ''}</td></tr>`;
      });
    const countsView = `<section class="card stock-count-panel"><div class="card-head"><div><h2>Physical stock counts</h2><p>Count against the frozen ledger balance; a different authorized user must approve any reconciliation.</p></div>${can('record:stock_counts') ? '<button class="btn" id="new-stock-count">+ Record count</button>' : ''}</div>${table(['Count / date', 'Material / project', 'Ledger quantity', 'Physical quantity', 'Status', 'Audit trail'], countRows, 'No physical stock counts have been recorded.', 'stock-count-table')}</section>`;
    const fuelRows = materials
      .filter((m) => m.is_fuel_stock)
      .sort(
        (a, b) =>
          equipmentLocationName(projects, a.project_id).localeCompare(
            equipmentLocationName(projects, b.project_id),
          ) || a.store_location.localeCompare(b.store_location),
      )
      .map(
        (m) =>
          `<tr data-record-id="${e(m.id)}"><td>${e(equipmentLocationName(projects, m.project_id))}</td><td><strong>${e(m.store_location)}</strong><small>${e(m.name)}${m.specification ? ' · ' + e(m.specification) : ''}</small></td><td><strong>${formatQuantity(m.stock)} L</strong></td><td>${formatQuantity(m.minimum)} L ${Number(m.stock) < Number(m.minimum) ? pill('Low stock') : ''}</td><td>${can('create:materials') ? `<button class="linkbutton" data-fuel-receipt="${e(m.id)}">Receive fuel</button>` : ''}</td></tr>`,
      );
    const refillRows = fuelRequests
      .filter((r) => r.can_fulfil && projects.some((project) => project.id === r.project_id))
      .map((r) => {
        const machine = equipment.find((m) => m.id === r.equipment_id);
        const action = r.fuel_stock_options?.length
          ? `<button class="linkbutton" data-drum-refill="${e(r.id)}">Record drum refill</button>`
          : machine?.project_id === r.project_id
            ? `<button class="linkbutton" data-add-site-drum="${e(r.project_id)}">Add drum at this site</button>`
            : 'Equipment has moved site';
        return `<tr data-record-id="${e(r.id)}"><td><strong>${e(machine?.name || 'Equipment')}</strong><small>${e(machine?.registration)}</small></td><td>${e(equipmentLocationName(projects, r.project_id))}</td><td>${formatQuantity(r.approved_quantity)} L</td><td>${e(r.purpose)}<small>${e(r.requested_by_name)}</small></td><td>${action}</td></tr>`;
      });
    const refillView = `<section class="card"><div class="card-head"><div><h2>Site fuel stock</h2><p>Available litres and reorder levels by project and drum.</p></div><button class="btn" id="new-fuel-drum">+ Add fuel drum</button></div>${table(['Project', 'Drum / fuel', 'Available', 'Minimum', 'Action'], fuelRows, 'No fuel drums are registered.')}</section><section class="card"><div class="card-head"><div><h2>Approved equipment refills</h2><p>Record fuel issued from a drum at the same site.</p></div></div>${table(['Equipment', 'Project', 'Approved litres', 'Request', 'Action'], refillRows, 'No approved requests are awaiting refill.')}</section>`;
    const reviewRequests = (procurement.requests || []).filter((request) =>
      ['Pending', 'Pending Verification', 'Head Office Review'].includes(request.status),
    );
    const openOrders = (procurement.purchase_orders || []).filter(
      (order) => order.status === 'Issued',
    );
    const procurementAccess = [
      'create:procurement',
      'verify:procurement',
      'approve:procurement',
      'issue:purchase_orders',
      'receive:goods',
      'manage:sourcing',
      'approve:sourcing',
    ].some(can);
    const workflow = [
      ...(procurementAccess
        ? [
            ['requests', 'Request & approve'],
            ['orders', 'Source & order'],
            ['receipts', 'Receive delivery'],
          ]
        : []),
      ...(procurement.can_request_store ||
      procurement.can_issue_store ||
      ['create:materials', 'record:material_use', 'manage:material_use'].some(can)
        ? [['store', 'Stock issue']]
        : []),
      ...(['create:materials', 'record:material_use', 'manage:material_use'].some(can)
        ? [['use', 'Record use & returns']]
        : []),
    ];
    const tools = [
      ['stock', 'Stock balances'],
      ['ledger', 'Stock ledger'],
      ...(['record:stock_counts', 'approve:stock_counts'].some(can)
        ? [
            [
              'counts',
              `Physical counts${stockCounts.some((row) => row.status === 'Pending') ? ' ' + stockCounts.filter((row) => row.status === 'Pending').length : ''}`,
            ],
          ]
        : []),
      ...(can('create:materials')
        ? [
            ['transfers', 'Site transfers'],
            ['fuel', 'Equipment refills'],
          ]
        : []),
    ];
    const tabs = [...workflow, ...tools];
    const desired = materialSection ?? materialTab;
    const active = tabs.some(([key]) => key === desired) ? desired : 'stock';
    const section = {
      requests: 'Material requests',
      orders: 'Purchase orders',
      receipts: 'Goods receipts',
    }[active];
    const panel =
      active === 'store'
        ? storeRequestsView({ records: procurement, projects, materials, user })
        : section
          ? procurementView({
              records: procurement,
              projects,
              materials,
              user,
              section,
              showSourcingQueue: active === 'orders',
            })
          : active === 'use'
            ? '<section id="material-use-host" tabindex="-1">Loading site use…</section>'
            : active === 'counts'
              ? countsView
              : active === 'transfers'
                ? '<section id="material-transfers-host">Loading transfers…</section>'
                : active === 'fuel'
                  ? refillView
                  : stockView(active);
    const recent = projectId
      ? [
          ...(procurement.requests || []).map((row) => ({
            title: row.item_description,
            detail: row.request_no + ' · ' + row.status,
            time: latestRequestUpdate(row),
            section: 'requests',
            id: row.id,
          })),
          ...(procurement.purchase_orders || []).map((row) => ({
            title: 'Purchase order ' + row.po_no,
            detail: row.supplier_name + ' · ' + row.status,
            time: row.balance_closed_at || row.issued_at || row.po_date,
            section: 'orders',
            id: row.id,
          })),
          ...(procurement.goods_receipts || []).map((row) => ({
            title: 'Goods receipt ' + row.grn_no,
            detail: materialNames.get(row.material_id) || row.store_location,
            time: row.received_at || row.receipt_date,
            section: 'receipts',
            id: row.id,
          })),
          ...(procurement.store_requests || []).map((row) => ({
            title: 'Stock request ' + row.request_no,
            detail: row.status,
            time: row.decided_at || row.created_at || row.request_date,
            section: 'store',
            id: row.id,
          })),
          ...(records.material_use_events || []).map((row) => ({
            title: 'Site use · ' + row.type,
            detail: row.reference + ' · ' + row.status,
            time: row.reviewed_at || row.created_at || row.event_date,
            section: 'use',
            id: row.id,
          })),
          ...stockCounts.map((row) => ({
            title: 'Stock count ' + row.count_no,
            detail: row.status,
            time: row.reviewed_at || row.submitted_at || row.counted_date,
            section: 'counts',
            id: row.id,
          })),
          ...transactions
            .filter((row) => !row.reference?.startsWith('GRN:'))
            .map((row) => ({
              title: row.type + ' · ' + (materialNames.get(row.material_id) || 'Material'),
              detail: row.reference,
              time: row.created_at || row.transaction_date,
              section: 'ledger',
              id: row.id,
            })),
        ]
          .filter((row) => row.time && tabs.some(([key]) => key === row.section))
          .sort((a, b) => String(b.time).localeCompare(String(a.time)))
          .slice(0, 3)
      : [];
    const stat = (key, title, count, detail) =>
      `<button type="button" class="material-stat-link" data-material-details="${key}" aria-label="View ${title.toLowerCase()} details"><span>${title}</span><b>${count}</b><small>${detail}</small></button>`;
    const tabButton = ([key, label]) =>
      `<button type="button" data-material-tab="${key}" aria-pressed="${key === active}">${label}</button>`;
    const options = (items) =>
      items
        .map(
          ([key, label]) =>
            `<option value="${key}" ${key === active ? 'selected' : ''}>${label}</option>`,
        )
        .join('');
    return `<div class="materials-workspace" data-material-section="${active}">
      ${projectId ? '' : '<div class="page-heading"><div><h1>Materials & site store</h1><p class="sub">Site demand, purchasing, delivery and accountable use.</p></div></div>'}
      ${
        recent.length
          ? `<section class="project-material-updates card"><h3>Latest material updates</h3><ul>${recent
              .map(
                (row) =>
                  `<li><button type="button" class="linkbutton" data-material-update="${e(row.section)}" data-material-record="${e(row.id)}">${e(row.title)}</button><span>${e(row.detail)}</span><time datetime="${e(row.time)}">${e(d(row.time))}</time></li>`,
              )
              .join('')}</ul></section>`
          : ''
      }
      <label class="mobile-section-picker">Material section<select id="material-section-picker">
        ${workflow.length ? `<optgroup label="Material workflow">${options(workflow)}</optgroup>` : ''}
        <optgroup label="Stock controls">${options(tools)}</optgroup>
      </select></label>
      <nav class="material-tabs" aria-label="Material workflow and stock controls">
        ${workflow.length ? `<div class="material-tab-group" role="group" aria-label="Material workflow">${workflow.map(tabButton).join('')}</div>` : ''}
        <div class="material-tab-group" role="group" aria-label="Stock controls">${tools.map(tabButton).join('')}</div>
      </nav>
      ${projectId ? '' : `<div class="resource-stats material-stats">${stat('stock', 'Stock items', materials.length, 'Across assigned sites')}${stat('low', 'Below minimum', low.length, 'Purchase or transfer needed')}${procurementAccess ? stat('review', 'Awaiting review', reviewRequests.length, 'Material requests') + stat('delivery', 'Awaiting delivery', openOrders.length, 'Open purchase orders') : ''}</div>`}
      <div id="material-panel">${panel}</div></div>`;
  }
  const approvedLogs = logs.filter((l) => (l.approval_status || 'Approved') === 'Approved'),
    inhouse = equipment.filter((x) => x.ownership === 'In-house').length,
    rented = equipment.filter((x) => x.ownership === 'Rented').length,
    working = equipment.filter((x) => ['Active', 'Working'].includes(x.status)).length,
    totalCost = approvedLogs.reduce(
      (n, l) =>
        n +
        Number(l.fuel_cost || 0) +
        Number(l.rental_charge || 0) +
        Number(l.maintenance_cost || 0),
      0,
    ),
    totalIncome = approvedLogs.reduce((n, l) => n + Number(l.rental_income || 0), 0);
  const eqRows = equipment.map((x) => {
    const assigned = (records.operators || []).find((o) => o.id === x.assigned_user_id);
    return `<tr><td><button class="resource-detail-link" data-equipment-detail="${x.id}"><strong>${e(x.name)}</strong></button><small>${e(x.category)}${x.make_model ? ' · ' + e(x.make_model) : ''}</small></td><td>${e(equipmentLocationName(projects, x.project_id))}</td><td>${pill(x.ownership)}<small>${e(x.project_id === null && x.usage_mode === 'Company project' ? 'Office operations' : x.usage_mode || (x.ownership === 'Rented' ? 'Hired in' : 'Company project'))} · ${e(x.registration)}</small></td><td>${e(x.owner_supplier || 'Company owned')}${x.ownership === 'Rented' && cost ? `<small>${cash(x.rental_rate)} / ${e(x.rental_basis)}</small>` : ''}</td><td>${e(assigned?.name || x.operator_name || 'Unassigned')}<small>${assigned ? e(assigned.role.replaceAll('_', ' ')) : ''}</small></td><td>${pill(x.status)}<small>${e(x.hours)} ${e(x.meter_unit)}</small></td><td class="equipment-actions-cell">${can('create:equipment') || can('submit:equipment_logs') ? `<button class="linkbutton equipment-log-action" data-machine-log="${x.id}">Add daily log</button>` : ''}</td></tr>`;
  });
  const logRows = [...logs]
    .sort(
      (a, b) =>
        d(b.log_date).localeCompare(d(a.log_date)) ||
        String(b.created_at).localeCompare(String(a.created_at)),
    )
    .map((l) => {
      const x = equipment.find((y) => y.id === l.equipment_id),
        review =
          (l.approval_status || 'Approved') === 'Pending' &&
          can('approve:equipment_logs') &&
          canReviewSubmission(user, l.created_by)
            ? `<div class="log-review"><button class="linkbutton" data-log-review="${l.id}:Approved">Approve</button><button class="linkbutton danger" data-log-review="${l.id}:Rejected">Reject</button></div>`
            : '';
      return `<tr><td>${d(l.log_date)}<small>${e(l.reference)}</small></td><td><strong>${e(x?.name || l.equipment_name)}</strong><small>${e(equipmentLocationName(projects, l.project_id))}</small></td><td>${pill(l.status)}<small>${pill(l.approval_status || 'Approved')}</small>${review}</td><td>${e(l.opening_meter)} → ${e(l.closing_meter)} ${e(x?.meter_unit)}<small>${Number(l.closing_meter) - Number(l.opening_meter)} used</small></td><td>${formatQuantity(l.fuel_quantity)} L<small>${e(l.operator_name || 'No operator')}</small></td>${cost ? `<td>${cash(Number(l.fuel_cost) + Number(l.rental_charge) + Number(l.maintenance_cost))}<small>Income ${cash(l.rental_income)} · Fuel ${cash(l.fuel_cost)} · Hire ${cash(l.rental_charge)} · Repair ${cash(l.maintenance_cost)}</small></td>` : ''}<td>${e(l.work_description || '—')}<small>Stage: ${e(l.stage_title || 'Not tagged')}</small><small>Submitted by ${e(l.created_by_name)}</small>${l.reviewed_by_name ? `<small>${e(l.approval_status)} by ${e(l.reviewed_by_name)}</small>` : ''}${l.rejection_reason ? `<small>${e(l.rejection_reason)}</small>` : ''}</td></tr>`;
    });
  return `<div class="page-heading"><div><h1>Equipment & vehicles</h1><p class="sub">Track vehicles and machines, meter readings, fuel, maintenance and hire charges.</p></div><div class="actions">${can('create:equipment') || can('submit:equipment_logs') ? '<button class="btn secondary" id="new-machine-log">Add daily log</button>' : ''}${can('create:equipment') ? '<button class="btn" id="new-equipment">+ Register equipment</button>' : ''}${records.can_manage_office_equipment ? '<button type="button" class="btn secondary" id="new-office-vehicle">Register Head Office vehicle</button>' : ''}</div></div><div class="resource-stats"><article><span>In-house machines</span><b>${inhouse}</b><small>Company assets</small></article><article><span>Rented machines</span><b>${rented}</b><small>Supplier-owned at site</small></article><article><span>Working now</span><b>${working}</b><small>${equipment.length - working} idle, maintenance or stopped</small></article>${cost ? `<article><span>Approved income / expense</span><b>${cash(totalIncome)} / ${cash(totalCost)}</b><small>Approved rental income versus fuel, hire and maintenance</small></article>` : ''}</div><div class="resource-grid"><section class="card"><div class="card-head"><div><h2>Machine register</h2><p>Ownership, deployment, assigned operator and latest approved meter</p></div></div>${table(['Equipment', 'Location', 'Ownership / ID', 'Owner or supplier', 'Assigned driver / operator', 'Status / meter', 'Actions'], eqRows, 'No machines are assigned.', 'equipment-register-table')}</section><section class="card"><div class="card-head"><div><h2>Daily machine logs</h2><p>Submitted site records with supervisor or project manager approval</p></div></div>${table(['Date / log sheet', 'Equipment / location', 'Work / approval', 'Meter usage', 'Fuel / operator', ...(cost ? ['Operating cost'] : []), 'Work details'], logRows, 'No daily equipment logs have been recorded.')}</section></div>`;
}

export function bindSiteResources({
  page,
  records,
  projects,
  can,
  user,
  api,
  modal,
  close,
  refresh,
  toast,
  enhanceDataTables,
  csrf,
  company,
  procurement = {},
  openWorkBill,
  projectId,
  transferProjects = projects,
  onMaterialSection,
}) {
  const materialSection =
    document.querySelector('[data-material-section]')?.dataset.materialSection;
  if (page === 'Materials')
    document.querySelectorAll('[data-material-details]').forEach((card) => {
      const open = () => {
        const kind = card.dataset.materialDetails,
          items = records.materials || [],
          name = (id) => projects.find((p) => p.id === id)?.name || 'Assigned project';
        let title, heads, rows;
        if (kind === 'stock' || kind === 'low') {
          const selected =
            kind === 'low' ? items.filter((m) => Number(m.stock) < Number(m.minimum)) : items;
          title = kind === 'low' ? 'Materials below minimum' : 'Stock items across assigned sites';
          heads = [
            'Material / specification',
            'Project',
            'Store / yard',
            'Available',
            'Minimum',
            'Stock health',
          ];
          rows = selected.map(
            (m) =>
              `<tr><td><strong>${e(m.name)}</strong><small>${e(m.category)} · ${e(m.specification || '')}</small></td><td>${e(name(m.project_id))}</td><td>${e(m.store_location || '—')}</td><td>${formatQuantity(m.stock)} ${e(m.unit)}</td><td>${formatQuantity(m.minimum)} ${e(m.unit)}</td><td>${pill(Number(m.stock) < Number(m.minimum) ? 'Low stock' : 'Available')}</td></tr>`,
          );
        } else if (kind === 'review') {
          const selected = (procurement.requests || []).filter((r) =>
            ['Pending', 'Pending Verification', 'Head Office Review'].includes(r.status),
          );
          title = 'Material requests awaiting review';
          heads = [
            'Request / date',
            'Project',
            'Material',
            'Quantity',
            'Required by',
            'Requested by',
          ];
          rows = selected.map(
            (r) =>
              `<tr><td>${e(r.request_no)}<small>${d(r.request_date)}</small></td><td>${e(name(r.project_id))}</td><td>${e(r.item_description)}<small>${e(r.specification || '')}</small></td><td>${formatQuantity(r.quantity)} ${e(r.unit)}</td><td>${d(r.required_date)}</td><td>${e(r.submitted_by_name)}</td></tr>`,
          );
        } else {
          const selected = (procurement.purchase_orders || []).filter((o) => o.status === 'Issued');
          title = 'Purchase orders awaiting delivery';
          heads = [
            'Purchase order',
            'Project',
            'Supplier / material',
            'Ordered',
            'Accepted / remaining',
            'Delivery date',
          ];
          rows = selected.map((o) => {
            const r = (procurement.requests || []).find((r) => r.id === o.request_id),
              accepted = (procurement.goods_receipts || [])
                .filter((g) => g.purchase_order_id === o.id)
                .reduce((n, g) => n + Number(g.accepted_quantity), 0);
            return `<tr><td>${e(o.po_no)}</td><td>${e(name(o.project_id))}</td><td>${e(o.supplier_name)}<small>${e(r?.item_description || '')}</small></td><td>${formatQuantity(o.quantity)} ${e(r?.unit || '')}</td><td>${e(accepted)} accepted<small>${e(Math.max(0, Number(o.quantity) - accepted))} remaining</small></td><td>${d(o.delivery_date)}</td></tr>`;
          });
        }
        modal(
          `<div class="modal-header"><div><h2>${title}</h2><p>${rows.length} record${rows.length === 1 ? '' : 's'} · Your assigned sites</p></div><button type="button" data-close aria-label="Close details">×</button></div><div class="detail-body material-stat-body">${table(heads, rows, 'No matching records at the moment.')}</div><div class="modal-footer"><button type="button" class="btn secondary" data-close>Close</button></div>`,
        );
        document.querySelector('.modal')?.classList.add('material-stock-modal');
        enhanceDataTables?.({
          root: document.querySelector('.modal'),
          csrf,
          company,
          page: title,
          toast,
        });
      };
      card.onclick = open;
    });
  const changeMaterialSection = (section) => {
    if (onMaterialSection) return onMaterialSection(section);
    materialTab = section;
    return refresh();
  };
  document.querySelector('#material-section-picker')?.addEventListener('change', async (event) => {
    await changeMaterialSection(event.target.value);
    document.querySelector('#material-section-picker')?.focus({ preventScroll: true });
  });
  document.querySelectorAll('[data-material-tab]').forEach(
    (button) =>
      (button.onclick = async () => {
        await changeMaterialSection(button.dataset.materialTab);
        document
          .querySelector('[data-material-tab][aria-pressed="true"]')
          ?.focus({ preventScroll: true });
      }),
  );
  if (page === 'Materials') {
    if (['requests', 'orders', 'receipts', 'store'].includes(materialSection))
      bindProcurement({
        records: procurement,
        projects,
        materials: records.materials || [],
        user,
        can,
        branding: { company_name: company },
        api,
        modal,
        close,
        refresh,
        toast,
      });
  }
  let pageReady;
  if (page === 'Materials' && materialSection === 'transfers' && can('create:materials'))
    pageReady = loadMaterialTransfers({
      root: document.querySelector('#material-transfers-host'),
      projects: transferProjects,
      projectId,
      api,
      modal,
      close,
      refresh,
      toast,
      enhanceDataTables,
      csrf,
      company,
    });

  if (page === 'Materials' && materialSection === 'use')
    pageReady = loadMaterialUse({
      root: document.querySelector('#material-use-host'),
      projects,
      projectId,
      api,
      modal,
      close,
      refresh,
      toast,
      enhanceDataTables,
      csrf,
      company,
    });
  const fuelRequests = records.equipment_fuel_requests || [];
  if (page === 'Equipment') {
    const grid = document.querySelector('.resource-grid');
    if (typeof grid?.insertAdjacentHTML === 'function') {
      grid.insertAdjacentHTML('beforebegin', insuranceClaimsPanel({ records, projects, table }));
      grid.insertAdjacentHTML('beforebegin', equipmentRequestsPanel({ records, projects, can }));
    }
    const insurance = document.querySelector('[data-insurance-claims]');
    bindInsuranceClaims({
      root: insurance,
      records,
      api,
      modal,
      close,
      refresh,
      toast,
    });
    document.querySelectorAll('.resource-grid').forEach(labelEquipmentTables);
    for (const [root, title] of [
      [insurance, 'Insurance claims'],
      [
        document.querySelector('.equipment-request-panel:not([data-insurance-claims])'),
        'Site machine requests',
      ],
    ]) {
      if (root) enhanceDataTables?.({ root, csrf, company, page: title, toast });
    }
  }
  const submit = (form, path, message, method = 'POST') => {
    form.onsubmit = async (ev) => {
      ev.preventDefault();
      ev.submitter.disabled = true;
      try {
        const saved = await api(path, method, Object.fromEntries(new FormData(form)));
        close();
        if (saved.offline_queued) return;
        await refresh();
        toast(saved.replayed ? 'Machine log already saved; existing record recovered' : message);
      } catch (err) {
        form.querySelector('.form-error').textContent = err.message;
        ev.submitter.disabled = false;
      }
    };
  };
  const equipmentRequestForm = () => {
    const stamp = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kathmandu',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    })
      .format(new Date())
      .replace(/\D/g, '');
    modal(
      `<form id="equipment-request-form"><div class="modal-header"><div><h2>Request a machine for site work</h2><p>Describe the planned work and required period. Another authorized user must allocate the machine.</p></div><button type="button" data-close>×</button></div><div class="form-grid"><label class="field">Project / site<select name="project_id" required><option value="">Select project</option>${projectOptions(projects)}</select></label>${field('Request reference', 'request_no', 'text', 'ER-' + stamp, 'required maxlength="100"')}${field('Machine type / capacity', 'machine_type', 'text', '', 'required maxlength="200" placeholder="e.g. 20-ton excavator"')}${field('Work location at site', 'site_location', 'text', '', 'required maxlength="300" placeholder="e.g. Block B foundation"')}<label class="field">Project stage<select name="milestone_id" id="equipment-request-stage"><option value="">Select project first</option></select></label>${field('Required from', 'required_from', 'date', siteToday(), 'required')}${field('Required until', 'required_to', 'date', siteToday(), 'required')}<label class="field">Priority<select name="priority"><option>Normal</option><option>Urgent</option><option>Critical</option></select></label><label class="field checkbox-field"><input type="checkbox" name="operator_required" value="true" checked> Machine operator is required</label><label class="field wide">Planned work / purpose<textarea name="work_description" rows="4" required maxlength="1000" placeholder="State the activity, expected output and any access or safety requirements"></textarea></label></div><p class="form-error"></p><div class="modal-footer"><button type="button" class="btn secondary" data-close>Cancel</button><button class="btn">Send request</button></div></form>`,
    );
    const form = document.querySelector('#equipment-request-form'),
      project = form.elements.project_id,
      stage = form.elements.milestone_id,
      drawStages = () => {
        const { stages, preferred } = workStageOptions(
          (records.equipment_stages || []).filter((item) => item.project_id === project.value),
          siteToday(),
        );
        stage.innerHTML =
          '<option value="">Not tied to a stage</option>' +
          stages.map((item) => `<option value="${e(item.id)}">${e(item.title)}</option>`).join('');
        stage.value = preferred.length === 1 ? preferred[0].id : '';
      };
    project.onchange = drawStages;
    drawStages();
    submit(form, 'site-resources/equipment-requests', 'Machine request submitted');
  };
  const equipmentRequestReview = (request) => {
    const available = (records.equipment || []).filter(
      (item) => !['Breakdown', 'Maintenance'].includes(item.status),
    );
    modal(
      `<form id="equipment-request-review-form"><div class="modal-header"><div><h2>Review and allocate machine</h2><p>${e(request.request_no)} · ${e(request.machine_type)} · ${e(projects.find((item) => item.id === request.project_id)?.name || 'Project')}</p></div><button type="button" data-close>×</button></div><div class="approval-summary"><strong>${d(request.required_from)} → ${d(request.required_to)}</strong><span>${e(request.site_location || 'Site location not specified')}</span><p>${e(request.work_description)}</p></div><div class="form-grid"><label class="field">Decision<select name="status" id="equipment-request-decision"><option value="Approved">Approve and allocate</option><option value="Rejected">Reject request</option></select></label><label class="field">Machine to allocate<select name="equipment_id" id="equipment-request-machine" required><option value="">Select available machine</option>${available.map((item) => `<option value="${e(item.id)}" data-meter="${e(item.hours)}">${e(item.name)} · ${e(item.registration)} · ${e(projects.find((project) => project.id === item.project_id)?.name || 'Site')} · ${e(item.status)}</option>`).join('')}</select></label>${field('Transfer / allocation date', 'transfer_date', 'date', siteToday(), 'required')}${field('Meter at handover', 'meter_reading', 'number', '', 'required min="0" step="0.01"')}<label class="field wide">Decision and handover note<textarea name="decision_note" rows="4" required maxlength="1000" placeholder="Record the allocation basis, availability or rejection reason"></textarea></label><input type="hidden" name="version" value="${e(request.version)}"></div><p class="form-error"></p><div class="modal-footer"><button type="button" class="btn secondary" data-close>Cancel</button><button class="btn">Confirm decision</button></div></form>`,
    );
    const form = document.querySelector('#equipment-request-review-form'),
      decision = form.elements.status,
      machine = form.elements.equipment_id,
      meter = form.elements.meter_reading,
      transferDate = form.elements.transfer_date,
      setDecisionRules = () => {
        const approved = decision.value === 'Approved';
        machine.required = approved;
        meter.required = approved;
        transferDate.required = approved;
        machine.closest('.field').hidden = !approved;
        meter.closest('.field').hidden = !approved;
        transferDate.closest('.field').hidden = !approved;
      };
    machine.onchange = () => {
      meter.value = machine.selectedOptions[0]?.dataset.meter || '';
    };
    decision.onchange = setDecisionRules;
    setDecisionRules();
    submit(
      form,
      'site-resources/equipment-requests/' + request.id,
      'Machine request decision recorded',
      'PATCH',
    );
  };
  const addOperatorAssignment = (form, selected = '') => {
    const label = document.createElement('label');
    label.className = 'field';
    label.textContent = 'Assigned driver / operator account';
    const selectEl = document.createElement('select');
    selectEl.name = 'assigned_user_id';
    const help = document.createElement('small'),
      projectSelect = form.elements.project_id,
      draw = () => {
        const projectId = projectSelect?.value;
        selectEl.innerHTML =
          '<option value="">Unassigned</option>' +
          [
            ...new Map(
              (records.operators || [])
                .filter(
                  (o) =>
                    projectId === 'head-office' ||
                    !o.project_id ||
                    !projectId ||
                    o.project_id === projectId,
                )
                .map((o) => [o.id, o]),
            ).values(),
          ]
            .sort((a, b) => a.name.localeCompare(b.name))
            .map(
              (o) =>
                `<option value="${e(o.id)}" ${o.id === selected ? 'selected' : ''} >${e(o.name)} · ${e(o.role.replaceAll('_', ' '))} · ${o.project_id ? e(projects.find((p) => p.id === o.project_id)?.name) : 'equipment-only access'}</option>`,
            )
            .join('');
        help.textContent = (records.operators || []).some((o) => !o.project_id)
          ? 'Accounts marked “equipment-only access” can use the assigned machine without seeing the full project.'
          : '';
      };
    label.append(selectEl, help);
    form.querySelector('.form-grid').append(label);
    projectSelect?.addEventListener('change', draw);
    draw();
  };
  const materialForm = ({ fuel = false, projectId = '' } = {}) => {
    modal(
      `<form id="resource-form"><div class="modal-header"><div><h2>${fuel ? 'Add site fuel drum' : 'Add site stock item'}</h2><p>${fuel ? 'Enter the litres already in this drum at the selected project.' : 'Set the opening balance and reorder level for one store or yard.'}</p></div><button type="button" data-close>×</button></div><div class="form-grid"><label class="field">Project<select name="project_id" required><option value="">Select project</option>${projectOptions(projects, projectId)}</select></label>${field(fuel ? 'Fuel name' : 'Material name', 'name', 'text', '', 'required maxlength="200"' + (fuel ? ' placeholder="e.g. Diesel"' : ''))}${fuel ? '<input type="hidden" name="category" value="Fuel"><input type="hidden" name="unit" value="L">' : select('Category', 'category', ['Steel', 'Cement', 'Aggregate', 'Sand', 'Bricks / blocks', 'Timber', 'Plumbing', 'Electrical', 'Finishing', 'Fuel', 'Safety', 'Other'], 'required')}${field('Grade / specification', 'specification', '', '', 'maxlength="300"')}${fuel ? '' : field('Unit', 'unit', '', '', 'required placeholder="kg, bag, m³, piece, L for fuel"')}${field(fuel ? 'Drum or storage location' : 'Office / site store / yard location', 'store_location', 'text', '', fuel ? 'required placeholder="e.g. Drum 1"' : 'required')}${field(fuel ? 'Opening litres' : 'Opening stock', 'opening_stock', 'number', '0', 'required min="0" step="0.001"')}${field(fuel ? 'Minimum litres' : 'Minimum stock alert', 'minimum', 'number', '0', 'required min="0" step="0.001"')}</div><p class="form-error"></p><div class="modal-footer"><button type="button" class="btn secondary" data-close>Cancel</button><button class="btn">${fuel ? 'Add fuel drum' : 'Add stock item'}</button></div></form>`,
    );
    submit(
      document.querySelector('#resource-form'),
      'site-resources/materials',
      fuel ? 'Fuel drum added to site stock' : 'Stock item added',
    );
  };
  const stockCountForm = () => {
    modal(
      `<form id="resource-form"><div class="modal-header"><div><h2>Record physical stock count</h2><p>The ledger balance is captured when you submit. Stop movements while counting this item.</p></div><button type="button" data-close aria-label="Close">×</button></div><div class="form-grid"><label class="field wide">Material<select name="material_id" required><option value="">Select material</option>${(records.materials || []).map((m) => `<option value="${m.id}">${e(m.name)} · ${formatQuantity(m.stock)} ${e(m.unit)} · ${e(projects.find((p) => p.id === m.project_id)?.name || '')}</option>`).join('')}</select><small>Current ledger quantity is shown for comparison.</small></label>${field('Count reference', 'count_no', '', '', 'required maxlength="100" placeholder="e.g. PC-2026-001"')}${field('Count date', 'counted_date', 'date', siteToday(), 'required')}${field('Physical quantity', 'counted_quantity', 'number', '', 'required min="0" step="0.001"')}<label class="field wide">Count notes / variance explanation<textarea name="note" rows="4" maxlength="1000" placeholder="Explain damage, shortage, surplus or counting method"></textarea><small>A note is required when physical and ledger quantities differ.</small></label></div><p class="accounts-note">Submission does not change stock. An independent authorized reviewer must approve it, and approval is blocked if another stock movement occurs first.</p><p class="form-error"></p><div class="modal-footer"><button type="button" class="btn secondary" data-close>Cancel</button><button class="btn">Submit count</button></div></form>`,
    );
    submit(
      document.querySelector('#resource-form'),
      'site-resources/stock-counts',
      'Physical count submitted for review',
    );
  };
  const reviewStockCount = (row, status) => {
    const material = (records.materials || []).find((m) => m.id === row.material_id);
    modal(
      `<form id="resource-form"><div class="modal-header"><div><h2>${status} stock count</h2><p>${e(row.count_no)} · ${e(material?.name || 'Material')}</p></div><button type="button" data-close aria-label="Close">×</button></div><div class="stock-count-summary"><span>Ledger <b>${formatQuantity(row.system_quantity)} ${e(material?.unit || '')}</b></span><span>Physical <b>${formatQuantity(row.counted_quantity)} ${e(material?.unit || '')}</b></span><span>Variance <b>${Number(row.variance_quantity) > 0 ? '+' : ''}${formatQuantity(row.variance_quantity)} ${e(material?.unit || '')}</b></span></div><input type="hidden" name="status" value="${status}"><input type="hidden" name="version" value="${e(row.version)}"><label class="field">Decision note<textarea name="decision_note" rows="4" maxlength="1000" ${status === 'Rejected' ? 'required' : ''} placeholder="${status === 'Rejected' ? 'Rejection reason is required' : 'Record how the count was checked'}"></textarea></label><p class="accounts-note">${status === 'Approved' ? 'Approval posts one linked adjustment for the variance. It will fail safely if stock moved after the count.' : 'Rejection leaves the stock ledger unchanged.'}</p><p class="form-error"></p><div class="modal-footer"><button type="button" class="btn secondary" data-close>Cancel</button><button class="btn ${status === 'Rejected' ? 'danger' : ''}">${status}</button></div></form>`,
    );
    submit(
      document.querySelector('#resource-form'),
      'site-resources/stock-counts/' + row.id,
      `Stock count ${status.toLowerCase()}`,
      'PATCH',
    );
  };
  const movementForm = (id, fuelReceipt = false) => {
    const available = records.materials.filter((m) => !id || m.id === id);
    modal(
      `<form id="resource-form"><div class="modal-header"><div><h2>${fuelReceipt ? 'Receive fuel into drum' : 'Record stock movement'}</h2><p>${fuelReceipt ? 'Use the delivery or receipt reference.' : 'Use a unique challan, issue slip or adjustment reference.'}</p></div><button type="button" data-close>×</button></div><div class="form-grid"><label class="field">Material<select name="material_id" required><option value="">Select item</option>${available.map((m) => `<option value="${m.id}" ${m.id === id ? 'selected' : ''}>${e(m.name)} · ${formatQuantity(m.stock)} ${e(m.unit)} · ${e(projects.find((p) => p.id === m.project_id)?.name)}</option>`).join('')}</select></label>${fuelReceipt ? '<input type="hidden" name="type" value="Receipt">' : select('Movement type', 'type', ['Receipt', 'Adjustment +', 'Adjustment -'], 'required')}${field('Movement date', 'transaction_date', 'date', siteToday(), 'required')}${field(fuelReceipt ? 'Litres received' : 'Quantity', 'quantity', 'number', '', 'required min="0.001" step="0.001"')}${field('Reference / slip no.', 'reference', '', '', 'required maxlength="100"')}${field('Supplier / responsible team', 'party', '', '', 'maxlength="200"')}${fuelReceipt ? '' : `<p class="accounts-note wide">Issues require the receiving team or responsible person. Record physical returns in Site use & returns against their original issue.</p>${field('Transfer source / destination', 'destination', '', '', 'maxlength="200"')}`}${records.can_view_cost ? field('Unit rate (NPR)', 'unit_rate', 'number', '0', 'min="0" step="0.01"') : ''}<label class="field wide">Remarks<textarea name="remarks" rows="3" maxlength="1000"></textarea></label></div><p class="form-error"></p><div class="modal-footer"><button type="button" class="btn secondary" data-close>Cancel</button><button class="btn">Save movement</button></div></form>`,
    );
    addPartyLookup(document.querySelector('#resource-form').elements.party, {
      api,
      canAdd: can('view:commerce') && can('manage:parties'),
    });
    if (materialSection === 'use') {
      const form = document.querySelector('#resource-form');
      form.elements.type.value = 'Issue';
      form.elements.party.required = true;
    }
    submit(
      document.querySelector('#resource-form'),
      'site-resources/material-transactions',
      fuelReceipt ? 'Fuel received into site stock' : 'Stock movement recorded',
    );
  };
  const addStageAssignment = (form, machine) => {
    form
      .querySelector('.form-grid')
      .insertAdjacentHTML(
        'beforeend',
        '<label class="field wide">Assigned timeline stage<select name="assigned_milestone_id"></select><small>Used as the default stage on daily logs. One running stage can be selected automatically.</small></label>',
      );
    const update = () => {
      const chosen =
        machine?.project_id === form.elements.project_id.value ? machine.assigned_milestone_id : '';
      const { stages: options } = workStageOptions(
        (records.equipment_stages || []).filter(
          (stage) => stage.project_id === form.elements.project_id.value,
        ),
        siteToday(),
        { selected: chosen },
      );
      form.elements.assigned_milestone_id.innerHTML =
        '<option value="">Automatic / choose when logging</option>' +
        options
          .map(
            (m) =>
              '<option value="' +
              e(m.id) +
              '" ' +
              (m.id === chosen ? 'selected' : '') +
              '>' +
              e(m.title) +
              '</option>',
          )
          .join('');
    };
    form.elements.project_id.addEventListener('change', update);
    update();
  };
  const equipmentLocations = records.can_manage_office_equipment
    ? [{ id: 'head-office', name: 'Head Office' }, ...projects]
    : projects;
  const equipmentForm = (headOffice = false) => {
    modal(
      `<form id="resource-form"><div class="modal-header"><div><h2>Register equipment or vehicle</h2><p>Select where the equipment is based.</p></div><button type="button" data-close>×</button></div><div class="form-grid"><label class="field">Location<select name="project_id" required><option value="">Select location</option>${projectOptions(equipmentLocations)}</select></label>${field('Equipment / vehicle name', 'name', '', '', 'required')}${select('Category', 'category', ['Excavator', 'Backhoe loader', 'Crane', 'Concrete mixer', 'Vibrator', 'Compactor / roller', 'Tipper / truck', 'Car', 'Motorcycle / bike', 'Generator', 'Pump', 'Scaffolding', 'Survey equipment', 'Other'], 'required')}${field('Make and model', 'make_model')}${field('Asset / registration no.', 'registration', '', '', 'required')}${select('Ownership', 'ownership', ['In-house', 'Rented'], 'required id="ownership"')}${field('Owner / rental supplier', 'owner_supplier', '', '', 'id="owner-supplier"')}${select('Rental basis', 'rental_basis', ['Hourly', 'Daily', 'Monthly'], 'id="rental-basis"')}${records.can_view_cost ? field('Rental rate (NPR)', 'rental_rate', 'number', '0', 'min="0" step="0.01" id="rental-rate"') : ''}${field('Default operator', 'operator_name')}${field('Deployed date', 'deployed_date', 'date', siteToday())}${select('Meter unit', 'meter_unit', ['Hours', 'Kilometres'], 'required')}${field('Opening meter', 'opening_meter', 'number', '0', 'required min="0" step="0.01"')}</div><p class="form-error"></p><div class="modal-footer"><button type="button" class="btn secondary" data-close>Cancel</button><button class="btn">Register equipment</button></div></form>`,
    );
    const equipmentFormEl = document.querySelector('#resource-form');
    addPartyLookup(equipmentFormEl.elements.owner_supplier, {
      api,
      canAdd: can('view:commerce') && can('manage:parties'),
    });
    if (headOffice) {
      equipmentFormEl.elements.project_id.value = 'head-office';
      equipmentFormEl.elements.meter_unit.value = 'Kilometres';
      equipmentFormEl.elements.category.add(new Option('Select vehicle category', ''), 0);
      equipmentFormEl.elements.category.value = '';
    }

    equipmentFormEl.elements.category.addEventListener('change', () => {
      if (['Car', 'Motorcycle / bike'].includes(equipmentFormEl.elements.category.value))
        equipmentFormEl.elements.meter_unit.value = 'Kilometres';
    });
    addOperatorAssignment(equipmentFormEl);
    addStageAssignment(equipmentFormEl);
    const ownership = document.querySelector('#ownership'),
      toggle = () => {
        const rented = ownership.value === 'Rented';
        document.querySelector('#owner-supplier').required = rented;
        document.querySelector('#rental-basis').disabled = !rented;
        if (document.querySelector('#rental-rate'))
          document.querySelector('#rental-rate').disabled = !rented;
      };
    ownership.onchange = toggle;
    toggle();
    submit(
      document.querySelector('#resource-form'),
      'site-resources/equipment',
      'Machine registered',
    );
  };
  const logForm = (id) => {
    const available = records.equipment.filter((x) => !id || x.id === id);
    modal(
      `<form id="resource-form"><div class="modal-header"><div><h2>Add daily machine log</h2><p>Capture meter usage, site status, fuel and daily work details.</p></div><button type="button" data-close>×</button></div><div class="form-grid"><label class="field">Machine<select name="equipment_id" id="log-equipment" required><option value="">Select machine</option>${available.map((x) => `<option value="${x.id}" data-meter="${e(x.hours)}" ${x.id === id ? 'selected' : ''}>${e(x.name)} · ${e(x.registration)} · ${e(equipmentLocationName(projects, x.project_id))}</option>`).join('')}</select></label><label class="field wide">Project stage<select name="milestone_id" id="log-stage"></select><small>Logs remain attached to their stage after equipment moves or work finishes.</small></label>${field('Log date', 'log_date', 'date', siteToday(), 'required')}${select('Working status', 'status', ['Working', 'Idle', 'Breakdown', 'Maintenance', 'Mobilized', 'Demobilized'], 'required')}${field('Opening meter', 'opening_meter', 'number', '', 'required min="0" step="0.01"')}${field('Closing meter', 'closing_meter', 'number', '', 'required min="0" step="0.01"')}${select('Work purpose', 'work_purpose', purposeOptions, 'required')}<label class="field" data-work-hours hidden>Billable on-site work hours<input name="work_hours" type="number" min="0.001" step="0.001"><small>Enter time spent working for the customer or supplier. Exclude travel and idle time.</small></label>${field('Fuel refilled / issued (litres)', 'fuel_quantity', 'number', '0', 'min="0" step="0.01"')}${records.can_view_cost ? field('Fuel cost (NPR)', 'fuel_cost', 'number', '0', 'min="0" step="0.01"') + field('Hired-in charge / expense', 'rental_charge', 'number', '0', 'min="0" step="0.01"') + field('Rental income received', 'rental_income', 'number', '0', 'min="0" step="0.01"') + field('Maintenance cost', 'maintenance_cost', 'number', '0', 'min="0" step="0.01"') + field('Maintenance / repair details', 'maintenance_details') + field('Next service date', 'next_service_date', 'date') + field('Next service meter', 'next_service_meter', 'number', '', 'min="0" step="0.01"') : ''}${field('Operator', 'operator_name')}${field('Log sheet / reference', 'reference', '', '', 'required')}<label class="field wide">Work performed / issue details<textarea name="work_description" rows="3" maxlength="1000"></textarea></label></div><p class="form-error"></p><div class="modal-footer"><button type="button" class="btn secondary" data-close>Cancel</button><button class="btn">Save daily log</button></div></form>`,
    );
    const equipmentSelect = document.querySelector('#log-equipment'),
      setMeter = () => {
        const meter = equipmentSelect.selectedOptions[0]?.dataset.meter;
        if (meter != null) {
          document.querySelector('[name="opening_meter"]').value = meter;
          document.querySelector('[name="closing_meter"]').value = meter;
        }
      };
    const logStage = document.querySelector('#log-stage'),
      updateStage = () => {
        const machine = records.equipment.find((x) => x.id === equipmentSelect.value),
          day = document.querySelector('[name="log_date"]').value,
          { stages, preferred } = workStageOptions(
            (records.equipment_stages || []).filter(
              (stage) => stage.project_id === machine?.project_id,
            ),
            day,
            { historical: day < siteToday() },
          ),
          selected =
            preferred.length === 1
              ? preferred[0].id
              : stages.some((stage) => stage.id === machine?.assigned_milestone_id)
                ? machine.assigned_milestone_id
                : '';
        logStage.innerHTML =
          '<option value="">' +
          (stages.length ? 'Choose project stage' : 'No timeline stages set') +
          '</option>' +
          stages
            .map(
              (m) =>
                '<option value="' +
                e(m.id) +
                '" ' +
                (m.id === selected ? 'selected' : '') +
                '>' +
                e(m.title) +
                '</option>',
            )
            .join('');
        logStage.required = stages.length > 0;
        logStage.disabled = machine?.project_id === null;
        if (logStage.disabled) logStage.options[0].textContent = 'Head Office operations';
      };
    document.querySelector('[name="log_date"]').addEventListener('change', updateStage);
    const purpose = document.querySelector('[name="work_purpose"]');
    const hours = document.querySelector('[name="work_hours"]');
    const updateWorkHours = () => {
      const office =
        available.find((machine) => machine.id === equipmentSelect.value)?.project_id === null;
      for (const option of purpose.options) {
        if (['Client work', 'Supplier work'].includes(option.value)) option.disabled = office;
      }
      if (office && (purpose.selectedOptions[0]?.disabled || purpose.value === 'Unclassified'))
        purpose.value = 'Company work';
      const billable = ['Client work', 'Supplier work'].includes(purpose.value);
      hours.closest('[data-work-hours]').hidden = !billable;
      hours.required = billable;
      if (!billable) hours.value = '';
    };
    equipmentSelect.onchange = () => {
      setMeter();
      updateStage();
      updateWorkHours();
    };
    purpose.onchange = updateWorkHours;
    setMeter();
    updateStage();
    updateWorkHours();
    submit(
      document.querySelector('#resource-form'),
      'site-resources/equipment-logs',
      'Machine log recorded',
    );
  };
  const fuelRequestForm = (x) => {
    modal(
      `<form id="fuel-request-form"><div class="modal-header"><div><h2>Request fuel approval</h2><p>${e(x.name)} · approval is required before refill.</p></div><button type="button" data-close>×</button></div><div class="form-grid">${field('Request date', 'request_date', 'date', siteToday(), 'required')}${field('Requested litres', 'requested_quantity', 'number', '', 'required min="0.01" step="0.01"')}${field('Planned fuel source', 'destination', 'text', '', 'maxlength="300" placeholder="e.g. Site drum or fuel station"')}<label class="field wide">Purpose / planned work<textarea name="purpose" rows="3" required maxlength="500"></textarea></label><input type="hidden" name="equipment_id" value="${e(x.id)}"></div><p class="form-error"></p><div class="modal-footer"><button type="button" class="btn secondary" data-close>Cancel</button><button class="btn">Send for approval</button></div></form>`,
    );
    submit(
      document.querySelector('#fuel-request-form'),
      'site-resources/equipment-fuel-requests',
      'Fuel request submitted',
    );
  };
  const fuelFulfilForm = (r, stockOnly = false) => {
    const stocks = r.fuel_stock_options || [];
    const station = !stockOnly && r.can_fulfil_station !== false;
    const options = [
      ...(station ? [['station', 'Fuel station']] : []),
      ...stocks.map((stock) => [
        stock.id,
        `Site drum · ${stock.label} · ${formatQuantity(stock.stock)} L available`,
      ]),
    ];
    if (!options.length) return;
    if (options.length > 1) options.unshift(['', 'Select source']);
    modal(
      `<form id="fuel-fulfil-form"><div class="modal-header"><div><h2>Record approved refill</h2><p>Approved up to ${formatQuantity(r.approved_quantity)} litres.</p></div><button type="button" data-close>×</button></div><div class="form-grid">${select('Refill source', 'refill_source', options, 'required')}${field('Actual litres refilled', 'fulfilled_quantity', 'number', r.approved_quantity, 'required min="0.01" max="' + e(r.approved_quantity) + '" step="0.01"')}${field('Refill date', 'fulfilled_date', 'date', siteToday(), 'required')}${field('Receipt / site fuel slip reference', 'receipt_reference', 'text', '', 'required maxlength="100"')}${field('Total invoice amount (NPR)', 'refill_amount', 'number', '', 'min="0" step="0.01"')}<label class="field wide">Fuel bill or payment receipt<input name="invoice_photo" type="file" accept="image/jpeg,image/png,image/webp"><small>For fuel station refills. Upload a JPG, PNG or WebP up to 3 MB.</small></label><p class="accounts-note wide" data-drum-help hidden>The actual litres will be deducted from the selected drum. Enter the internal fuel slip reference.</p></div><p class="form-error"></p><div class="modal-footer"><button type="button" class="btn secondary" data-close>Cancel</button><button class="btn">Confirm refill</button></div></form>`,
    );
    const form = document.querySelector('#fuel-fulfil-form');
    form.dataset.draftRecord = r.id;
    const { refill_source, refill_amount, invoice_photo, fulfilled_quantity } = form.elements;
    const updateSource = () => {
      const stock = stocks.find((item) => item.id === refill_source.value);
      for (const field of [refill_amount, invoice_photo]) {
        field.required = refill_source.value === 'station';
        field.disabled = !field.required;
        field.closest('label').hidden = !field.required;
      }
      fulfilled_quantity.max = stock
        ? Math.min(r.approved_quantity, stock.stock)
        : r.approved_quantity;
      form.querySelector('[data-drum-help]').hidden = !stock;
    };
    refill_source.onchange = updateSource;
    updateSource();
    form.onsubmit = async (ev) => {
      ev.preventDefault();
      ev.submitter.disabled = true;
      try {
        const body = Object.fromEntries(new FormData(form));
        delete body.refill_source;
        if (refill_source.value === 'station') {
          const photo = invoice_photo.files[0];
          if (!photo?.size) throw Error('Upload a fuel bill or payment receipt.');
          if (photo.size > 3 * 1024 * 1024) throw Error('The image must be 3 MB or smaller.');
          const data = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result).split(',')[1]);
            reader.onerror = () => reject(Error('Could not read the receipt image.'));
            reader.readAsDataURL(photo);
          });
          body.invoice_photo = { name: photo.name, data };
        } else {
          if (!refill_source.value) throw Error('Select the refill source.');
          body.fuel_stock_id = refill_source.value;
        }
        await api('site-resources/equipment-fuel-requests/' + r.id, 'PATCH', {
          ...body,
          status: 'Fulfilled',
        });
        close();
        await refresh();
        toast('Fuel refill recorded');
      } catch (err) {
        form.querySelector('.form-error').textContent = err.message;
        ev.submitter.disabled = false;
      }
    };
  };
  document.querySelectorAll('[data-drum-refill]').forEach((button) => {
    button.onclick = () =>
      fuelFulfilForm(
        fuelRequests.find((r) => r.id === button.dataset.drumRefill),
        true,
      );
  });
  const transferForm = (x) => {
    const destinations = equipmentLocations.filter((p) => p.id !== (x.project_id ?? 'head-office'));
    modal(
      `<form id="equipment-transfer-form"><input type="hidden" name="equipment_id" value="${e(x.id)}"><div class="modal-header"><div><h2>Transfer equipment</h2><p>${e(x.name)} · currently at ${e(equipmentLocationName(projects, x.project_id))}</p></div><button type="button" data-close>×</button></div><div class="form-grid"><label class="field">Destination location<select name="to_project_id" required><option value="">Select destination</option>${projectOptions(destinations)}</select></label><label class="field">New driver / operator<select name="to_assigned_user_id"><option value="">Unassigned</option></select><small id="transfer-operator-help"></small></label>${field('Transfer date', 'transfer_date', 'date', siteToday(), 'required')}${field('Meter at handover', 'meter_reading', 'number', x.hours, 'required min="0" step="any"')}${field('Transfer reference', 'reference', 'text', '', 'required maxlength="100" placeholder="e.g. ET-2083-001"')}<label class="field wide">Reason / handover notes<textarea name="reason" rows="3" maxlength="1000"></textarea></label></div><p class="form-error"></p><div class="modal-footer"><button type="button" class="btn secondary" data-close>Cancel</button><button class="btn">Complete transfer</button></div></form>`,
    );
    const transfer = document.querySelector('#equipment-transfer-form'),
      projectSelect = transfer.elements.to_project_id,
      operatorSelect = transfer.elements.to_assigned_user_id,
      draw = () => {
        const projectId = projectSelect.value,
          candidates = [
            ...new Map(
              (records.operators || [])
                .filter(
                  (o) => projectId === 'head-office' || o.project_id === projectId || !o.project_id,
                )
                .map((o) => [o.id, o]),
            ).values(),
          ];
        operatorSelect.innerHTML =
          '<option value="">Unassigned</option>' +
          candidates
            .map(
              (o) =>
                `<option value="${e(o.id)}">${e(o.name)} · ${e(o.role.replaceAll('_', ' '))}</option>`,
            )
            .join('');
        document.querySelector('#transfer-operator-help').textContent =
          projectId && !candidates.length
            ? 'No active driver/operator account is available. Create one in Settings & access, or transfer the machine unassigned.'
            : '';
      };
    projectSelect.onchange = draw;
    draw();
    submit(transfer, 'site-resources/equipment-transfers', 'Equipment transferred');
  };
  const equipmentDetailsForm = (x) => {
    const usage = x.usage_mode || (x.ownership === 'Rented' ? 'Hired in' : 'Company project'),
      option = (value, label = value) =>
        `<option value="${e(value)}" ${usage === value ? 'selected' : ''}>${e(label)}</option>`;
    modal(
      `<form id="equipment-details-form"><div class="modal-header"><div><h2>Update equipment details</h2><p>${e(x.name)} · ${e(x.registration)}</p></div><button type="button" data-close>×</button></div><div class="form-grid"><label class="field">Location<select name="project_id" required>${projectOptions(equipmentLocations, x.project_id ?? 'head-office')}</select></label>${field('Machine name', 'name', 'text', x.name, 'required')}${field('Category', 'category', 'text', x.category || 'Machine', 'required')}${field('Make and model', 'make_model', 'text', x.make_model)}${field('Asset / registration no.', 'registration', 'text', x.registration, 'required')}<label class="field">Ownership<select name="ownership" required><option ${x.ownership === 'In-house' ? 'selected' : ''}>In-house</option><option ${x.ownership === 'Rented' ? 'selected' : ''}>Rented</option></select></label><label class="field">Current use<select name="usage_mode" id="equipment-usage" required>${option('Company project', 'Company operations')}${option('Rented out')}${option('Hired in')}</select></label>${field('Owner / rental supplier', 'owner_supplier', 'text', x.owner_supplier)}${field('Rented out to', 'renter_name', 'text', x.renter_name)}<label class="field">Rental basis<select name="rental_basis"><option value="">Not applicable</option>${['Hourly', 'Daily', 'Monthly'].map((v) => `<option ${x.rental_basis === v ? 'selected' : ''}>${v}</option>`).join('')}</select></label>${records.can_view_cost ? field('Rental rate (NPR)', 'rental_rate', 'number', x.rental_rate || 0, 'min="0" step="0.01"') : ''}${field('Default operator', 'operator_name', 'text', x.operator_name)}${field('Deployment date', 'deployed_date', 'date', d(x.deployed_date))}${field('Purchase date', 'purchase_date', 'date', d(x.purchase_date))}${field('Engine number', 'engine_no', 'text', x.engine_no)}${field('Chassis number', 'chassis_no', 'text', x.chassis_no)}${field('Insurer', 'insurer', 'text', x.insurer)}${field('Insurance policy number', 'insurance_policy', 'text', x.insurance_policy)}${field('Insurance renewal', 'insurance_expiry', 'date', d(x.insurance_expiry))}${field('Road tax renewal', 'tax_expiry', 'date', d(x.tax_expiry))}${field('Fitness / inspection renewal', 'fitness_expiry', 'date', d(x.fitness_expiry))}<label class="field">Meter unit<select name="meter_unit"><option ${x.meter_unit === 'Hours' ? 'selected' : ''}>Hours</option><option ${x.meter_unit === 'Kilometres' ? 'selected' : ''}>Kilometres</option></select></label><label class="field wide">Notes<textarea name="notes" rows="3">${e(x.notes)}</textarea></label></div><p class="form-error"></p><div class="modal-footer"><button type="button" class="btn secondary" data-close>Cancel</button><button class="btn">Save equipment details</button></div></form>`,
    );
    const form = document.querySelector('#equipment-details-form');
    const canAddParty = can('view:commerce') && can('manage:parties');
    addPartyLookup(form.elements.owner_supplier, { api, canAdd: canAddParty });
    addPartyLookup(form.elements.renter_name, { api, canAdd: canAddParty, type: 'Client' });
    addOperatorAssignment(document.querySelector('#equipment-details-form'), x.assigned_user_id);
    addStageAssignment(document.querySelector('#equipment-details-form'), x);
    submit(
      document.querySelector('#equipment-details-form'),
      'site-resources/equipment/' + x.id,
      'Equipment details updated',
      'PATCH',
    );
  };
  const equipmentDetail = (id) => {
    const x = records.equipment.find((v) => v.id === id);
    if (!x) return;
    const machineFuel = fuelRequests
        .filter((r) => r.equipment_id === id)
        .sort((a, b) => d(b.request_date).localeCompare(d(a.request_date))),
      machineTransfers = (records.equipment_transfers || [])
        .filter((t) => t.equipment_id === id)
        .sort((a, b) => d(b.transfer_date).localeCompare(d(a.transfer_date))),
      machineLogs = records.equipment_logs
        .filter((l) => l.equipment_id === id)
        .sort((a, b) => d(b.log_date).localeCompare(d(a.log_date))),
      usage = machineLogs.reduce(
        (n, l) => n + Math.max(0, Number(l.closing_meter) - Number(l.opening_meter)),
        0,
      ),
      fuel = machineFuel
        .filter((r) => r.status === 'Fulfilled')
        .reduce((n, r) => n + Number(r.fulfilled_quantity || 0), 0),
      cost = machineLogs.reduce(
        (n, l) =>
          n +
          Number(l.fuel_cost || 0) +
          Number(l.rental_charge || 0) +
          Number(l.maintenance_cost || 0),
        0,
      ),
      income = machineLogs.reduce((n, l) => n + Number(l.rental_income || 0), 0),
      renewal = (label, value) =>
        `<div class="renewal-card ${value && value <= siteToday() ? 'expired' : ''}"><span>${label}</span><strong>${value ? d(value) : 'Not recorded'}</strong></div>`;
    modal(
      `<div class="equipment-workspace"><div class="modal-header"><div><h2>${e(x.name)}</h2><p>${e(x.registration)} · ${e(x.make_model || x.category)}</p></div><button data-close>×</button></div><div class="equipment-detail-actions">${pill(x.status)} ${pill(x.ownership)} ${pill(x.usage_mode || (x.ownership === 'Rented' ? 'Hired in' : 'Company project'))}<span>${e(equipmentLocationName(projects, x.project_id))}</span>${can('create:equipment') ? '<button class="btn secondary" id="transfer-equipment">Transfer</button><button class="btn secondary" id="edit-equipment-details">Edit details</button>' : ''}${can('create:equipment') || can('submit:equipment_logs') ? '<button class="btn secondary" id="request-maintenance">Request maintenance</button><button class="btn secondary" id="request-equipment-fuel">Request fuel</button><button class="btn" id="detail-machine-log">+ Daily log</button>' : ''}</div><div class="equipment-detail-body"><div class="project-metrics"><div class="project-metric"><small>Current meter</small><strong>${e(x.hours)} ${e(x.meter_unit)}</strong><span>${machineLogs.length} daily logs</span></div><div class="project-metric"><small>Recorded usage</small><strong>${usage.toLocaleString()} ${e(x.meter_unit)}</strong><span>From daily opening and closing readings</span></div><div class="project-metric"><small>Fuel issued / refilled</small><strong>${fuel.toLocaleString()} L</strong><span>Confirmed fuel refill records</span></div>${records.can_view_cost ? `<div class="project-metric"><small>Rental income</small><strong>${cash(income)}</strong><span>Outside hire income</span></div><div class="project-metric"><small>Operating expense</small><strong>${cash(cost + machineFuel.filter((r) => r.status === 'Fulfilled').reduce((n, r) => n + Number(r.refill_amount || 0), 0) + (records.equipment_maintenance_requests || []).filter((r) => r.equipment_id === id && r.status === 'Completed').reduce((n, r) => n + Number(r.actual_cost || 0), 0))}</strong><span>Fuel, hire and maintenance</span></div><div class="project-metric"><small>Net machine result</small><strong>${cash(income - cost)}</strong><span>Income less recorded expenses</span></div>` : ''}</div><section class="equipment-detail-section"><h3>Asset and deployment</h3><dl class="equipment-facts">${[
        ['Location', equipmentLocationName(projects, x.project_id)],
        ['Operator', x.operator_name || 'Unassigned'],
        ['Owner / supplier', x.owner_supplier || 'Company owned'],
        ['Rented out to', x.renter_name || '—'],
        ['Deployed', d(x.deployed_date) || '—'],
        ['Purchased', d(x.purchase_date) || '—'],
        ['Engine no.', x.engine_no || '—'],
        ['Chassis no.', x.chassis_no || '—'],
        ['Insurance policy', x.insurance_policy || '—'],
        ['Insurer', x.insurer || '—'],
      ]
        .map(([k, v]) => `<div><dt>${k}</dt><dd>${e(v)}</dd></div>`)
        .join(
          '',
        )}</dl></section>${maintenanceHistory(records, id, x.meter_unit)}<section class="equipment-detail-section"><h3>Fuel approvals and refills</h3>${table(
        ['Request', 'Quantity', 'Purpose / station', 'Decision', 'Refill'],
        machineFuel.map(
          (r) =>
            `<tr><td>${d(r.request_date)}<small>${e(r.requested_by_name)}</small></td><td>Requested ${formatQuantity(r.requested_quantity)} L<small>${r.approved_quantity ? 'Approved ' + formatQuantity(r.approved_quantity) + ' L' : ''}</small></td><td>${e(r.purpose)}<small>${e(r.destination || 'Source not specified')}</small></td><td>${pill(r.status)}<small>${r.reviewed_by_name ? 'By ' + e(r.reviewed_by_name) : 'Awaiting review'}</small></td><td>${r.can_fulfil && (r.can_fulfil_station || r.fuel_stock_options?.length) ? `<button class="linkbutton" data-fuel-fulfil="${r.id}">Record refill</button>` : r.status === 'Fulfilled' ? `${formatQuantity(r.fulfilled_quantity)} L<small>${d(r.fulfilled_date)} · ${e(r.receipt_reference)}</small>${r.stock_source ? `<small>${e(r.stock_source)}</small>` : ''}${r.refill_amount != null ? `<small>${cash(r.refill_amount)}</small>` : ''}${r.invoice_photo ? `<small>Click photo to view</small><img tabindex="0" role="button" title="Click to view invoice" alt="Fuel invoice" style="display:block;max-width:180px;max-height:160px;object-fit:contain" src="data:${e(r.invoice_photo.type)};base64,${e(r.invoice_photo.data)}">` : ''}` : '—'}</td></tr>`,
        ),
        'No fuel requests recorded.',
      )}</section><section class="equipment-detail-section"><h3>Transfer history</h3>${table(
        [
          'Date / reference',
          'From location',
          'To location',
          'Driver / operator handover',
          'Meter / reason',
        ],
        machineTransfers.map((t) => {
          const from = (records.operators || []).find((o) => o.id === t.from_assigned_user_id),
            to = (records.operators || []).find((o) => o.id === t.to_assigned_user_id);
          return `<tr><td>${d(t.transfer_date)}<small>${e(t.reference)}</small></td><td>${e(equipmentLocationName(projects, t.from_project_id, 'Previous project'))}</td><td>${e(equipmentLocationName(projects, t.to_project_id, 'Current project'))}</td><td>${e(from?.name || 'Unassigned')} → ${e(to?.name || 'Unassigned')}<small>Transferred by ${e(t.created_by_name)}</small></td><td>${e(t.meter_reading)} ${e(x.meter_unit)}<small>${e(t.reason || 'No handover note')}</small></td></tr>`;
        }),
        'No project transfers recorded.',
      )}</section><section class="equipment-detail-section"><h3>Renewals and compliance</h3><div class="renewal-grid">${renewal('Insurance', x.insurance_expiry)}${renewal('Road tax', x.tax_expiry)}${renewal('Fitness / inspection', x.fitness_expiry)}</div></section><section class="equipment-detail-section"><h3>Daily work, fuel and cost history</h3>${table(
        [
          'Date / reference',
          'Status',
          'Meter / usage',
          'Fuel',
          ...(records.can_view_cost ? ['Costs'] : []),
          'Operator / work',
        ],
        machineLogs.map(
          (l) =>
            `<tr><td>${d(l.log_date)}<small>${e(l.reference)}</small></td><td>${pill(l.status)}</td><td>${e(l.opening_meter)} → ${e(l.closing_meter)}<small>${Number(l.closing_meter) - Number(l.opening_meter)} ${e(x.meter_unit)}</small></td><td>${formatQuantity(l.fuel_quantity)} L</td>${records.can_view_cost ? `<td>${cash(Number(l.fuel_cost) + Number(l.rental_charge) + Number(l.maintenance_cost))}<small>Income ${cash(l.rental_income)} · Fuel ${cash(l.fuel_cost)} · Hire ${cash(l.rental_charge)} · Repair ${cash(l.maintenance_cost)}</small></td>` : ''}<td>${e(l.operator_name || 'No operator')}<small>${e(l.work_description || 'No work note')}</small><small>Stage: ${e(l.stage_title || 'Not tagged')}</small>${l.maintenance_details ? `<small>Maintenance: ${e(l.maintenance_details)}</small>` : ''}${l.next_service_date || l.next_service_meter != null ? `<small>Next service: ${e(d(l.next_service_date) || 'date not set')}${l.next_service_meter != null ? ' · meter ' + e(l.next_service_meter) : ''}</small>` : ''}</td></tr>`,
        ),
        'No daily logs have been recorded.',
      )}</section>${equipmentBillingPanel({
        logs: machineLogs,
        projects,
        canLog: can('create:equipment') || can('submit:equipment_logs'),
        canDraft: Boolean(openWorkBill && can('create:bills')),
      })}${x.notes ? `<section class="equipment-detail-section"><h3>Notes</h3><p>${e(x.notes)}</p></section>` : ''}</div></div>`,
    );
    document
      .querySelector('.equipment-detail-body')
      ?.insertAdjacentHTML(
        'beforeend',
        insuranceClaimsPanel({ records, projects, machine: x, table }),
      );
    organizeEquipmentWorkspace();
    bindInsuranceClaims({
      root: document.querySelector('.equipment-workspace'),
      records,
      api,
      modal,
      close,
      refresh,
      toast,
    });
    bindEquipmentBillingPanel(document.querySelector('[data-equipment-work]'), {
      logs: machineLogs,
      vehicle: x,
      onLog: () => logForm(id),
      onDraft: openWorkBill,
    });
    bindMaintenance({ machine: x, records, modal, api, can, close, refresh, toast });
    document.querySelector('.modal')?.classList.add('project-wide-modal');
    document
      .querySelector('#request-equipment-fuel')
      ?.addEventListener('click', () => fuelRequestForm(x));
    document
      .querySelectorAll('[data-fuel-fulfil]')
      .forEach(
        (b) =>
          (b.onclick = () =>
            fuelFulfilForm(machineFuel.find((r) => r.id === b.dataset.fuelFulfil))),
      );
    document.querySelector('#transfer-equipment')?.addEventListener('click', () => transferForm(x));
    document
      .querySelector('#edit-equipment-details')
      ?.addEventListener('click', () => equipmentDetailsForm(x));
    document.querySelector('#detail-machine-log')?.addEventListener('click', () => logForm(id));
  };
  equipmentRecordOpener = equipmentDetail;
  document.querySelector('#new-material')?.addEventListener('click', () => materialForm());
  document
    .querySelector('#new-fuel-drum')
    ?.addEventListener('click', () =>
      materialForm({ fuel: true, projectId: projects.length === 1 ? projects[0].id : '' }),
    );
  document.querySelectorAll('[data-add-site-drum]').forEach((button) => {
    button.onclick = () => materialForm({ fuel: true, projectId: button.dataset.addSiteDrum });
  });
  document.querySelectorAll('[data-fuel-receipt]').forEach((button) => {
    button.onclick = () => movementForm(button.dataset.fuelReceipt, true);
  });
  document.querySelector('#new-stock-count')?.addEventListener('click', stockCountForm);
  document.querySelectorAll('[data-stock-count-review]').forEach((button) => {
    button.onclick = () => {
      const [id, status] = button.dataset.stockCountReview.split(':'),
        row = (records.material_stock_counts || []).find((item) => item.id === id);
      if (row) reviewStockCount(row, status);
    };
  });
  document.querySelector('#new-stock-movement')?.addEventListener('click', () => movementForm());
  document
    .querySelectorAll('[data-stock-move]')
    .forEach((b) => (b.onclick = () => movementForm(b.dataset.stockMove)));
  document.querySelector('#new-equipment-request')?.addEventListener('click', equipmentRequestForm);
  document.querySelectorAll('[data-equipment-request-review]').forEach((button) => {
    button.onclick = () => {
      const request = (records.equipment_requests || []).find(
        (item) => item.id === button.dataset.equipmentRequestReview,
      );
      if (request) equipmentRequestReview(request);
    };
  });
  document.querySelector('#new-equipment')?.addEventListener('click', () => equipmentForm());
  document
    .querySelector('#new-office-vehicle')
    ?.addEventListener('click', () => equipmentForm(true));
  document.querySelector('#new-machine-log')?.addEventListener('click', () => logForm());
  document
    .querySelectorAll('[data-machine-log]')
    .forEach((b) => (b.onclick = () => logForm(b.dataset.machineLog)));
  document
    .querySelectorAll('[data-equipment-detail]')
    .forEach((b) => (b.onclick = () => equipmentDetail(b.dataset.equipmentDetail)));
  document.querySelectorAll('[data-log-review]').forEach(
    (b) =>
      (b.onclick = async () => {
        const [id, status] = b.dataset.logReview.split(':');
        let rejection_reason = '';
        if (status === 'Rejected') {
          rejection_reason = prompt('Reason for rejecting this equipment log:') || '';
          if (!rejection_reason) return;
        }
        b.disabled = true;
        try {
          await api('site-resources/equipment-logs/' + id, 'PATCH', {
            approval_status: status,
            rejection_reason,
          });
          await refresh();
          toast('Equipment log ' + status.toLowerCase());
        } catch (err) {
          toast(err.message);
          b.disabled = false;
        }
      }),
  );
  return pageReady;
}

function organizeEquipmentWorkspace() {
  const workspace = document.querySelector('.equipment-workspace'),
    body = workspace?.querySelector?.('.equipment-detail-body');
  if (!body) return;
  const groups = [
    ['overview', 'Overview'],
    ['timeline', 'Timeline'],
    ['fuel', 'Fuel'],
    ['billing', 'Work billing'],
    ['maintenance', 'Maintenance'],
    ['documents', 'Documents & renewals'],
  ];
  if (body.querySelector('[data-insurance-claims]')) groups.push(['insurance', 'Insurance claims']);
  const nav = document.createElement('div');
  nav.className = 'equipment-workspace-tabs';
  nav.setAttribute('role', 'tablist');
  nav.setAttribute('aria-label', 'Equipment records');
  const panels = new Map();
  for (const [key, label] of groups) {
    const panel = document.createElement('div');
    panel.className = 'equipment-tab-panel';
    panel.id = 'equipment-panel-' + key;
    panel.setAttribute('role', 'tabpanel');
    panel.setAttribute('aria-labelledby', 'equipment-tab-' + key);
    panels.set(key, panel);
    const button = document.createElement('button');
    button.type = 'button';
    button.id = 'equipment-tab-' + key;
    button.textContent = label;
    button.setAttribute('role', 'tab');
    button.setAttribute('aria-controls', panel.id);
    button.dataset.equipmentTab = key;
    nav.append(button);
  }
  for (const child of [...body.children]) {
    const title = child.querySelector('h3')?.textContent || '';
    const key = child.hasAttribute('data-insurance-claims')
      ? 'insurance'
      : child.hasAttribute('data-equipment-work')
        ? 'billing'
        : title.includes('Maintenance')
          ? 'maintenance'
          : title.includes('Fuel approvals')
            ? 'fuel'
            : title.includes('Transfer') || title.includes('Daily work')
              ? 'timeline'
              : title.includes('Renewals')
                ? 'documents'
                : 'overview';
    panels.get(key).append(child);
  }
  body.replaceChildren(...panels.values());
  body.before(nav);
  const activate = (key) => {
    for (const button of nav.children) {
      const selected = button.dataset.equipmentTab === key;
      button.classList.toggle('active', selected);
      button.setAttribute('aria-selected', String(selected));
      button.tabIndex = selected ? 0 : -1;
    }
    for (const [name, panel] of panels) panel.hidden = name !== key;
  };
  nav.addEventListener('click', (event) => {
    const button = event.target.closest('[data-equipment-tab]');
    if (button) activate(button.dataset.equipmentTab);
  });
  nav.addEventListener('keydown', (event) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const buttons = [...nav.children],
      current = buttons.findIndex((button) => button.getAttribute('aria-selected') === 'true'),
      next =
        event.key === 'Home'
          ? 0
          : event.key === 'End'
            ? buttons.length - 1
            : (current + (event.key === 'ArrowRight' ? 1 : -1) + buttons.length) % buttons.length;
    activate(buttons[next].dataset.equipmentTab);
    buttons[next].focus();
  });
  for (const [selector, key] of [
    ['#request-equipment-fuel', 'fuel'],
    ['#request-maintenance', 'maintenance'],
    ['#detail-machine-log', 'timeline'],
  ]) {
    const action = workspace.querySelector(selector);
    if (action) {
      const toolbar = document.createElement('div');
      toolbar.className = 'equipment-tab-actions';
      toolbar.append(action);
      panels.get(key).prepend(toolbar);
    }
  }
  const timeline = panels.get('timeline'),
    intro = document.createElement('div');
  intro.className = 'equipment-tab-intro';
  intro.innerHTML =
    '<h3>Work and movement timeline</h3><p>Daily machine activity and project transfer history.</p>';
  timeline.prepend(intro);
  labelEquipmentTables(workspace);
  activate('overview');
}

function labelEquipmentTables(root) {
  for (const table of root.querySelectorAll('table')) {
    table.classList.add('equipment-mobile-cards');
    const headers = [...table.querySelectorAll('thead th')].map((th) => th.textContent.trim());
    for (const row of table.querySelectorAll('tbody tr'))
      [...row.children].forEach((cell, index) => {
        if (!cell.hasAttribute('colspan')) cell.dataset.label = headers[index] || '';
      });
  }
}
