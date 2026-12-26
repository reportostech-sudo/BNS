import { formatQuantity } from './ui-utils.js';

export const manpowerRoles = [
  'Authorized Representatives',
  'Site Engineer',
  'Sub-Engineer',
  'Supervisor',
  'Foreman',
  'Surveyor',
];
export const siteManagementRoles = [...manpowerRoles, 'Project Manager'];

export const siteReportSections = [
  {
    key: 'manpower',
    letter: 'A',
    title: 'Manpower at site',
    fields: [
      ['role', 'Designation', 24],
      ['count', 'Nos.', 8, 'count'],
      ['names', 'Names', 43, 'note'],
      ['remarks', 'Remarks', 19, 'note'],
    ],
  },
  {
    key: 'labour',
    letter: 'B',
    title: 'Labour details',
    editorFields: [['unclassified_count', 'Workers without a template category', 0, 'count']],
    fields: [
      ['description', 'Work description', 26],
      ['skilled_male', 'Skilled male', 10, 'count'],
      ['skilled_female', 'Skilled female', 10, 'count'],
      ['unskilled_male', 'Unskilled male', 10, 'count'],
      ['unskilled_female', 'Unskilled female', 10, 'count'],
      ['total', 'Total', 9, 'computed'],
      ['remarks', 'Remarks', 24, 'note'],
    ],
  },
  {
    key: 'equipment',
    letter: 'C',
    title: 'Construction equipment & vehicles',
    fields: [
      ['name', 'Equipment / vehicle', 28],
      ['opening_meter', 'Start meter', 12, 'number'],
      ['closing_meter', 'End meter', 12, 'number'],
      ['working_hours', 'Working hrs.', 12, 'number'],
      ['status', 'Status', 14],
      ['remarks', 'Remarks', 24, 'note'],
    ],
  },
  {
    key: 'materials',
    letter: 'D',
    title: 'Construction materials',
    fields: [
      ['name', 'Material', 21],
      ['unit', 'Unit', 8],
      ['previous', 'Qty. held previous day', 15, 'signed'],
      ['received', 'Qty. received', 13, 'number'],
      ['consumed', 'Qty. consumed / issued', 15, 'number'],
      ['balance', 'Balance held', 13, 'signed'],
      ['remarks', 'Remarks', 19, 'note'],
    ],
  },
  {
    key: 'activity',
    letter: 'E',
    title: 'Description & location of works performed',
    fields: [
      ['boq_item', 'BOQ item', 12],
      ['activity', 'Works', 25],
      ['side', 'Side', 10],
      ['chainage_from', 'Chainage from', 12],
      ['chainage_to', 'Chainage to', 12],
      ['quantity', 'Approx. qty.', 13],
      ['remarks', 'Remarks', 22, 'note'],
    ],
  },
  {
    key: 'inspections',
    letter: 'F',
    title: 'Inspection by engineer',
    fields: [
      ['description', 'Inspection', 38],
      ['comments', 'Comments', 55, 'note'],
    ],
  },
  {
    key: 'visits',
    letter: 'G',
    title: 'Visits by employer or other visitors',
    fields: [
      ['visitor', 'Employer / visitor', 38],
      ['comments', 'Comments', 55, 'note'],
    ],
  },
  {
    key: 'interruptions',
    letter: 'H',
    title: 'Interruption of works and cause',
    fields: [
      ['cause', 'Interruption / cause', 38],
      ['comments', 'Comments', 55, 'note'],
    ],
  },
];

const labourCounts = ['skilled_male', 'skilled_female', 'unskilled_male', 'unskilled_female'];
const sumEntered = (values) =>
  values.some((value) => value != null)
    ? values.reduce((total, value) => total + Number(value || 0), 0)
    : null;

export function equipmentFormatRows(snapshot) {
  return (snapshot.equipment || []).map((row) => ({
    name: row.name,
    opening_meter: row.opening_meter,
    closing_meter: row.closing_meter,
    working_hours:
      row.work_hours ??
      (row.status === 'Working' &&
      row.meter_unit === 'Hours' &&
      row.opening_meter != null &&
      row.closing_meter != null
        ? Math.max(0, Number(row.closing_meter) - Number(row.opening_meter))
        : null),
    status: row.status,
    remarks: [
      row.meter_unit === 'Kilometres' ? 'Meter in km' : '',
      row.work_description,
      row.approval_status !== 'Approved' ? row.approval_status : '',
    ]
      .filter(Boolean)
      .join(' · '),
  }));
}

export function siteFormatRows(report) {
  const snapshot = report.snapshot;
  const format = report.site_format || {};
  return {
    manpower: (format.manpower || []).filter((row) => Number(row.count) > 0),
    labour: format.labour ?? [],
    equipment: format.equipment ?? equipmentFormatRows(snapshot),
    materials:
      format.materials ??
      snapshot.materials.map((row) => ({
        name: row.material_name,
        unit: row.unit,
        remarks: [row.type, formatQuantity(row.quantity), row.reference]
          .filter(Boolean)
          .join(' · '),
      })),
    inspections:
      format.inspections ??
      snapshot.quality.map((row) => ({
        description: row.title,
        comments: [row.status, row.responsible_person].filter(Boolean).join(' · '),
      })),
    visits: format.visits ?? [],
    interruptions: format.interruptions ?? [],
  };
}

export function siteReportTables(report) {
  const data = siteFormatRows(report);
  return siteReportSections.map((section) => {
    let rows = data[section.key];
    if (section.key === 'activity')
      rows =
        report.day_status === 'No work'
          ? [
              {
                activity: 'No work performed',
                remarks: report.no_work_reason,
              },
            ]
          : (report.activity_lines ?? report.snapshot.progress).map((line) => {
              const quantity = line.achieved_quantity ?? line.quantity;
              return {
                ...line,
                boq_item: line.boq_item || line.work_package,
                chainage_from: line.chainage_from || line.location,
                quantity:
                  quantity == null
                    ? ''
                    : [formatQuantity(quantity), line.unit].filter(Boolean).join(' '),
                remarks: line.remarks ?? line.notes,
              };
            });
    if (section.key === 'labour' && rows.length) {
      rows = rows.map((row) => ({
        ...row,
        total: sumEntered([...labourCounts, 'unclassified_count'].map((key) => row[key])),
        remarks: [
          row.remarks,
          row.unclassified_count && row.unclassified_count + ' without a template category',
        ]
          .filter(Boolean)
          .join(' · '),
      }));
      const total = { description: 'Total' };
      for (const key of [...labourCounts, 'total'])
        total[key] = sumEntered(rows.map((row) => row[key]));
      rows.push(total);
    }
    if (section.key === 'interruptions')
      rows = [
        ...rows,
        ...(report.delays || []).map((row) => ({
          cause: [row.category, row.description].filter(Boolean).join(' · '),
          comments: [
            row.affected_activity,
            row.lost_hours != null && row.lost_hours + ' lost hrs.',
            row.corrective_action,
          ]
            .filter(Boolean)
            .join(' · '),
        })),
        ...(report.delay_notes
          ? [{ cause: 'Additional interruption notes', comments: report.delay_notes }]
          : []),
      ];
    return {
      ...section,
      numbered: section.key !== 'activity',
      rows: rows.map((row) => section.fields.map(([key]) => row[key] ?? '')),
    };
  });
}
