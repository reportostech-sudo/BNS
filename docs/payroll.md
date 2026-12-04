# Labour payroll

Open **Labour → Payroll**. Choose the project; a single assigned project is selected automatically.

1. Record individual attendance or a daily muster. Another authorised person verifies it in **Labour → Attendance**. Historical Legacy entries need explicit verification before being batched.
2. Accounts or HR uses **Prepare payroll**, chooses the completed date range and enters a preparation note. All unbatched Verified positive-wage entries in that project/period are captured. Earnings are copied from attendance, retaining each day’s saved wage rate and adjustments. Attendance is reserved so overlapping batches cannot include it twice.
3. A different authorised user opens the batch, checks workers and earnings, and approves or rejects it with a reason. Preparers cannot approve their own batch, including administrators. Rejection releases the attendance reservation. Unpaid batches may be cancelled with a reason.
4. After actual payment, Accounts opens **Record payment** against the approved worker line. Enter the amount, date, method, reference and evidence note; attach a receipt, signed voucher or transfer proof. Confirm previous payments and advances were reconciled. Files can be viewed in the browser by authorised users.
5. Check **Payments**, the worker ledger and payroll history. The payment is recorded once in the existing labour ledger; payroll does not create another wage expense or transfer money.

## Payment limits

Payments cannot exceed either the remaining saved earnings in the approved batch or the worker’s available ledger balance. That balance uses Recorded Verified/Legacy earnings through the payroll period end, less all Recorded payments and advances for that worker enrolment. Future and Pending/Returned earnings do not increase this limit. Partial payments are supported. Voided payment records remain in history and are excluded from balances.

This is a conservative ledger-wide cap, not an automatic allocation of historical advances to particular workdays. Earlier payments, old wage balances and advances must be reconciled before paying. Preparation copies saved earnings without recalculating them and does not add statutory payroll deductions, benefits or tax calculations.

An attendance void, return or changed verification snapshot blocks new payments against that line. Paid batches cannot simply be cancelled. Resolve any incorrect payment through the existing authorised void/correction flow, retaining its reason and evidence; prepare corrected attendance separately as needed. Do not re-enter money that was actually paid as if it were new cash.

New direct **Wage payment** entries are blocked in the old payment API. Wage payments now require an approved payroll batch. The older form records **Advances** only, and historical wage payments are preserved. Advances remain a separate authorised flow and do not require payroll approval.

A repeated identical payment request with the same reference returns the existing Recorded payment. Changed requests, another user’s request or a voided reference require review and a new reference. Payment limits are rechecked under worker locks before each save.

## Access and evidence

Payroll requires Labour and wage visibility. Default Accounts and HR users can prepare; project managers can independently approve; existing labour payment permission controls payment recording. Directors have all these permissions. Existing explicit custom permission arrays must be updated deliberately with `prepare:payroll` and/or `approve:payroll` as appropriate.

Evidence supports up to 5 JPG/PNG/WebP/PDF files, 5 MB each and 8 MB total through the screen. Proof is protected by wage visibility and project access. A signed voucher upload is supporting evidence, not an in-app digital worker acknowledgement. Historic payments without files remain unchanged.

Pending approvals appear in the dashboard attention panel. Payroll events appear in project activity and recent activity within the user’s wage permissions. The Payroll screen has batch/worker/payment tables and dated activity history with shared pagination/search/export.

PostgreSQL migration 040 adds batches, lines, attendance reservations and events, with optional payroll/evidence fields on labour payments. Back up the database and uploaded `data/task-files/` evidence together. Active sessions and existing accounts are unchanged.

SQL DATE fields now remain calendar-day strings. This fixes the timezone conversion that could otherwise shift attendance, reporting or payroll period dates by one day.
