import { formatAmount } from './ui-utils.js';

const date = (value) =>
  (value instanceof Date ? value.toISOString() : String(value || '')).slice(0, 10);
export const orderQuantity = (value) =>
  Number(value).toLocaleString('en-IN', { maximumFractionDigits: 3 });
export const orderMoney = formatAmount;
export const purchaseOrderHeaders = [
  'Item',
  'Description',
  'Quantity',
  'Unit',
  'Unit price',
  'Amount',
];

export function purchaseOrderDetails({ order, request, project, branding = {} }) {
  const subtotal = Math.round(Number(order.quantity) * Number(order.unit_rate) * 100) / 100;
  const taxRate = Number(order.tax_rate || 0);
  const tax = Math.round(subtotal * taxRate) / 100;
  const cancellation =
    Number(order.cancelled_quantity) > 0
      ? [
          'Cancelled undelivered quantity: ' +
            orderQuantity(order.cancelled_quantity) +
            ' ' +
            (request?.unit || ''),
          order.balance_note,
          order.balance_closed_by_name && 'Recorded by ' + order.balance_closed_by_name,
        ]
          .filter(Boolean)
          .join('\n')
      : '';
  return {
    company: branding.company_name || 'Construction workspace',
    letterhead: [branding.tagline, branding.tax_pan && 'PAN / VAT ' + branding.tax_pan]
      .filter(Boolean)
      .join('   |   '),
    reference: order.po_no,
    metadata: [
      ['PO number', order.po_no],
      ['PO date', date(order.po_date)],
      ['Delivery due', date(order.delivery_date)],
      ['Status', order.status],
    ],
    panels: [
      [
        'Vendor',
        [order.supplier_name, order.supplier_pan && 'PAN / VAT ' + order.supplier_pan]
          .filter(Boolean)
          .join('\n'),
      ],
      [
        'Ship to',
        [project?.name, project?.location !== project?.name && project?.location]
          .filter(Boolean)
          .join('\n'),
      ],
    ],
    description: [request?.item_description, request?.specification].filter(Boolean).join('\n'),
    requestNumber: request?.request_no || '',
    quantity: Number(order.quantity),
    unit: request?.unit || '',
    rate: Number(order.unit_rate),
    totals: [
      ['Subtotal', subtotal],
      ['Tax (' + taxRate + '%)', tax],
      ['Total (NPR)', Math.round((subtotal + tax) * 100) / 100],
    ],
    terms: order.terms || 'Not specified',
    cancellation,
    issuer: order.issued_by_name || 'Authorized purchasing team',
    issuedDate: date(order.issued_at),
  };
}
