# Project stock transfers

Open **Materials → Project transfers**. Users need site-stock management permission (`create:materials`) and project assignment. Existing custom permissions are unchanged.

1. The sending store selects its material, destination project, quantity, dispatch date and unique challan reference. Dispatch immediately deducts source stock and opens an in-transit record.
2. Destination staff select **Confirm receipt**, choose an active matching material (same name, unit and specification), and enter the quantity physically received and delivery notes. Register the destination item first if needed.
3. Partial receipts credit only that quantity. The remainder stays in transit. Record delivery problems through **History / note**. The history retains each actor, date and quantity.

A sender with access only to the source cannot confirm receipt at the destination. Users with both project assignments may perform both operations; this is not independent approval. The directory exposes only destination project IDs and names, never their budgets or stock. Receipts are version checked and retry safe. Both dispatch and receipt lock stock rows, coordinating with issues and returns. Existing free-text transfers remain in the old ledger; new manual Transfer in/out entries are blocked.

Quantities do not post financial expenses or inventory valuation. Transfer movements carry zero unit rate and should not be treated as valued inventory postings. Undelivered returns and independently approved quantity losses use the resolution controls described below. Unresolved quantities remain in transit. Dispatch cancellation is not automatic; completed receipt, return and loss corrections use the approval workflow below. Do not use unrelated manual adjustments to disguise missing goods. Historic transfers are not automatically reconciled into this new workflow.

Verification: `node scripts/test-postgres-cost-control.js` uses an isolated temporary database and checks stock conservation, partial receipts, scoped access, retries, concurrent confirmation and over-receipt rejection. `npm test` covers compatibility, access and the materials UI integration.

## Undelivered returns and losses

The sending store can use **Confirm return to source** only after physically receiving undelivered stock back. This credits the original source stock item, preserves the outbound movement and records a return event. It cannot return quantities already received at the destination or reserved for loss review. Already received goods should use a new transfer in the opposite direction.

Either assigned store can **Report loss** against unreserved in-transit stock. Pending loss quantities remain in transit but are reserved: they cannot also be received, returned or requested as another loss. A different user with source-project access, stock management and **Approve in-transit material losses** permission must review it. This permission defaults to project managers and directors; explicit custom permission arrays remain unchanged. A director cannot approve their own loss request. Approval closes the quantity as lost without creating store stock or a financial expense; accounting valuation remains separate. Rejection or requester cancellation releases the reservation.

Loss status, reporter, reviewer, reasons and dates are retained. Transfer versions, database locks and stable submission IDs protect concurrent submissions and retries. Mistaken receipts, returns and approved losses use the correction request workflow below; original history remains intact.


## Correcting mistaken events

Open **Project transfers → Correct a receipt, return or approved loss**. Request a full reversal with the reason, delivery references and physical stock checks. A different user with stock management, affected-project access and **Approve transfer corrections** permission must review it. The permission defaults to directors/project managers; explicit custom permissions stay unchanged. A receipt affects the destination; a return or loss affects the source.

Pending requests leave stock unchanged. Approval appends a reversal event, reopens the full quantity in transit and marks the request Approved. Receipt/return reversals create a compensating Transfer out at the affected store and require enough available stock; loss reversals remove the approved quantity loss without adding stock. Original events and reviewer history remain. Record corrected quantities as a new receipt, return or loss request afterward. Rejection or requester cancellation changes no stock. Rejected/cancelled requests may be resubmitted; an approved event cannot be reversed twice. No financial expense or valuation is posted. This is full-event correction, not partial editing or dispatch cancellation.

Corrections should reflect a mistake in the record, not disguise goods already used at site. If store stock is insufficient, reconcile downstream movements and physical stock first. Pending reviews appear in the dashboard.
