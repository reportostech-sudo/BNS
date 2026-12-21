# Site material use and returns

Open **Materials → Issues & site use**, then select the project. Store balances continue to come from opening stock plus the stock movement ledger.

## Daily operation

1. Receive goods into the site store through the existing GRN or stock receipt flow.
2. Issue material to a named team or responsible person, using an issue reference. This deducts store stock and opens team custody. Approved material-demand stock issues also open custody.
3. Against that issue, record quantities **Consumed**, **Waste** or **Returned**, with the work location/purpose, date, reference and optional work package. New references are prefilled on the screen. Each item retains its own unit; no incompatible-unit totals are created.
4. New consumption, waste and return entries start Pending and reserve the reported quantity until an authorised reviewer decides. Consumption uses the original issue deduction. Submit returns after the storekeeper physically receives the material. Approval creates one linked Return movement and increases available store stock.
5. Check issue balances, the event table and correction activity. The issue table shows posted and pending quantities for consumption, waste and returns, plus Legacy accounted. Subtract all these quantities from the issue to calculate Unaccounted held. Rejection or cancellation releases the reservation.

An event cannot exceed the issue’s unaccounted held quantity. Concurrent use is serialised under material-row locks. Repeating an identical active use request with its reference recovers the existing event; it does not create another return or stock movement. Changed requests or reversed/rejected/cancelled references require a new reference after checking history.

New unlinked Return entries are blocked in the old movement API and removed from its form. Use the original issue in Site use & returns. Receipts, issues, adjustments and the earlier manual transfer movement flow remain available. A receiving team/person is required for new issues.

## Historical issues

Older issues are marked unreconciled. The system cannot infer which old unlinked returns, losses or consumption belonged to a particular issue.

A manager uses **Reconcile opening**, physically checks the quantity still held by the team, reconciles prior use/returns and records the evidence/reason. The remainder is recorded as **Legacy accounted**, which is deliberately unclassified. It is not reported as known consumption or waste. No store movement or financial entry is created by this opening reconciliation. Do not create a duplicate historical issue to activate tracking.

This manual baseline allows future use/returns only up to the confirmed remaining quantity. Existing historical stock movements remain unchanged.

## Reviews and corrections

A different user with material-review rights approves or rejects each submission with a reason. The submitter can cancel their own Pending entry. Previously posted consumption and return records remain Recorded.

A manager can reverse a Recorded or Approved entry with a reason. Original events and review history remain. Reversing a return creates a compensating Issue movement and requires enough store stock; it cannot make the store negative. That compensating issue does not create a second custody slip. Reverse later active use records before correcting a historical opening baseline.

Notifications and Dashboard attention show consumption, waste and returns awaiting independent review. Open the alert to find the entry under Issues & site use. Recent/project activity includes material use and correction events, according to project access. Shared table controls provide pagination, search and exports.

Default project managers, supervisors, engineers and storekeepers receive `record:material_use`; managers receive `manage:material_use`. Directors retain all permissions. Storekeeper/stock creation access is required to receive a return into the store. Existing explicit custom permission arrays require deliberate updates. Work-package choices contain identifiers and names, not budgets or contract rates.

## Limits

This is quantity/custody control. It does not post expenses, value consumed inventory, determine BOQ material requirements, or change financial costing totals. Purchase bills must not be counted again simply because material is used. Independently approved physical stock counts and two-end inter-project transfer acceptance are now implemented; neither creates another financial expense.

PostgreSQL migration 041 stores use events, review history, custody markers and stock-movement links. New writes require PostgreSQL. Prior data is preserved, and no historical opening quantities are reconciled automatically.

## Physical stock counts

Open **Materials → Physical counts**. A storekeeper or supervisor selects one stock item, records the count date/reference and actual physical quantity, and explains any variance. Submission freezes the current ledger balance without changing stock. Only one Pending count is allowed per material.

A different user with `approve:stock_counts` reviews the count. Approval is rejected if any receipt, issue, return, transfer or adjustment changed the material balance after submission; reject that stale count and perform a fresh count. A valid approval creates exactly one linked `Adjustment +` or `Adjustment -` for the variance. Zero-variance approval creates no movement. Rejection leaves stock unchanged. The count retains submitter, reviewer, notes, decision, timestamps, version and linked adjustment.

Default storekeepers and supervisors receive `record:stock_counts`; project managers receive recording and approval rights. Directors retain both permissions but still cannot approve their own count. Existing custom permission sets remain explicit. Pending independent reviews appear in notifications and open the Physical counts section. Migration 069 stores the count register and its one-to-one adjustment link.

## Material workspace — workflow layout (2026-10-31)

Materials now separates Site stock, Requests & approval, Purchase & delivery, Receive & verify, Issues & site use, Stock ledger and Site transfers into tabs. Existing procurement and custody APIs remain authoritative. The receiving tab offers open purchase orders for inspection and shows GRN history separately. The site-use tab starts a stock issue with Issue selected, then tracks consumption, waste and physical returns against the original issue.

Site supervisors/managers/storekeepers submit requests with `create:procurement`. Assign `approve:procurement` to designated office reviewers in Staff & teams. Purchasing needs both `issue:purchase_orders` and `view:resource_costs`; receiving needs `receive:goods`; issuing/stock maintenance needs `create:materials`. Custom access remains explicit; this layout does not alter existing user permission arrays or project assignments. Reviewers remain recorded, with the existing administrator self-review exception. Purchase orders are not supplier payments; Accounts retains invoice matching, posting and payment.

Accepted GRN quantities add stock once. Issues deduct store stock and open work-team custody. Consumption does not deduct stock a second time; approved returns increase stock once. Transfers retain their separate dispatch/receipt/correction workflow. No company records are created or changed by the layout update.

## Partial PO deliveries (2026-10-31)

Receive & verify shows original PO quantity, already accepted and outstanding before this delivery. Quantity delivered now is editable; accepted defaults to delivered less rejected and can be corrected. The remaining balance is calculated from accepted quantities, not from rejected goods.

For a partial delivery choose Supplier will deliver later (remarks and optional expected delivery date), or Cancel undelivered balance / out of stock (reason required). Each GRN preserves that decision and the recorder. Later deliveries use another GRN against the open PO. Cancelling closes the remaining balance, retains the original ordered quantity/value, and adds no stock or payable for the cancelled quantity. Accepted goods alone create receipt stock movements. Supplier bills still match accepted GRN quantities; cancellation does not post or pay an invoice. PO preview, PDF and Excel show cancelled balances and reasons. Authorized goods receivers can record the balance decision.

Migration 054 adds receipt balance metadata and PO cancellation metadata. Existing records are retained. Pending legacy receipts have no inferred remarks or cancellation. API writes remain serialized with the stock transaction lock; a closed order cannot accept another receipt.

## Storekeeper handover requests (2026-10-31)

Open Materials → Stock requests for work. A project manager or supervisor selects an existing stock item (including its project and office/site/yard location), quantity, required date, work activity and receiving team. SR project-based numbers are automatic. The request does not reserve or deduct stock.

The storekeeper selects Issue to work team, enters actual handed-over quantity, date, issue slip and remarks. Partial handovers are permitted until the requested quantity has been issued. Each handover deducts that store item once, retains requester/issuer identities and creates tracked team custody in Issues & site use. Record actual consumption, waste and returns there. A cancelled or declined request balance does not change quantities already issued. Handover history remains visible.

Default manager/supervisor roles with procurement request access can request; storekeepers with material access can issue. Custom roles can receive Request store material for site work or Issue store material against site work requests through Staff & teams. Non-administrator users cannot issue their own request. Direct unrequested Issue writes by ordinary users are blocked; administrator legacy/manual API entries remain available for compatibility. Legacy approved purchase-request issue endpoints require storekeeper issue authorization; the normal screen uses the separate stock request flow.

Purchase requests, head-office approval, PO, supplier delivery and inspected GRN continue separately. Receiving into an existing stock item preserves its store location; create a new stock item for another office/site store. Office balances are project-owned stock at a named office location, not a new unallocated company warehouse. Inter-project physical movement uses the existing Site transfers dispatch/receipt workflow.

Migration 055 stores requests, links transactions and enforces same-project material/request references. Requests and handovers are included in backups, readiness link checks, recent/project activity and storekeeper attention. This does not create another expense or supplier payment.

## Accounts notification after verified GRNs (2026-10-31)

Accounts → Received POs lists purchase orders with accepted goods, including GRN/challan, accepted/rejected quantities, storekeeper identity, project, expected accepted value and invoice/payment status. Orders with no accepted stock are excluded. The queue is derived from persisted receipts and bills, so old verified receipts appear too and there are no duplicate queue records.

The account overview shows a notice and a link to the queue. The notification/attention system flags received POs awaiting invoice creation or verification, and changed receipts needing review. While Accounts is visible, it checks every twenty seconds, deferring refresh during form entry. Refresh receipts is also available.

Prepare supplier invoice prefills the PO, project, accepted quantity, PO rate/tax and GRN references. The user must enter the actual supplier invoice number/date and verify details. A uniquely matching saved supplier is selected; ambiguous supplier records require deliberate selection. Creating a draft does not post a payable. Verify & post payable uses existing PO/GRN/invoice matching and permissions. Only a posted bill with an outstanding balance offers Record payment. These are accounting records, not bank transfers.

Later accepted deliveries are detected against an existing invoice. Changed received quantities put the order into Receipt changed · review, and further allocation to a mismatching linked invoice is blocked until reviewed. The existing limit of one active invoice per PO remains; later deliveries require reconciliation of that invoice through the existing edit/void workflow. No supplier invoice or payment is generated automatically.

## Refilling equipment from site fuel drums

1. In **Materials → Equipment refills**, select **Add fuel drum**. Choose the project, enter a drum location such as **Drum 1**, and enter the opening litres and minimum stock. The drum also appears in **Site & office stock**. Use **Receive fuel** to record subsequent stock receipts, or select the same drum during the normal goods-receipt workflow.
2. In **Equipment**, open the JCB, crane or other machine and select **Request fuel**. Enter the requested litres and the planned source. The request follows the existing fuel approval workflow.
3. After approval and refilling, open **Materials → Equipment refills** as a storekeeper, or choose **Record refill** in the machine’s fuel history. Select the drum at the same project and enter the actual litres, refill date and internal fuel slip.
4. Confirmation records the refill on the machine and deducts the same litres from the selected drum. The linked Issue appears in the stock ledger. The fuel purchase is recorded through the supplier workflow. A drum refill uses an internal stock slip. A fuel station refill still uses its receipt or invoice.
