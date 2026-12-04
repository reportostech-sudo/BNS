# Controlled drawing and document submittals

## Operating sequence

1. Upload the drawing, method statement, material data or other controlled file in **Projects → Documents**. Every upload creates an immutable revision with an initially **Unsubmitted** review status.
2. Open **RFIs & submittals → New item**, choose **Submittal**, select the project and select the controlled document. The system freezes the document's exact latest revision on the submittal; later uploads cannot silently replace it.
3. The author checks the draft and submits it. The frozen document revision becomes **Pending review**. Supporting correspondence attachments are supplementary and do not replace the controlled document.
4. A different user with `review:correspondence` records **Approved**, **Approved with comments**, **Revise and resubmit**, or **Rejected**, together with the formal comments and optional internal note. The result, reviewer, time, submittal number and note are written back to that exact document revision.
5. For **Revise and resubmit**, upload a newer revision under the same project document first. The original author can then resubmit the latest revision through the existing submittal. Resubmission is blocked if the document version has not increased. The earlier revision keeps its returned status and history.

## Controls

- A submitter cannot review their own submittal, including an administrator.
- Project access applies to the document, submittal, files and register exports.
- Optimistic record versions reject stale actions. PostgreSQL transaction locking ensures concurrent decisions produce one success and one conflict.
- A submittal must reference a same-project controlled document and positive revision. Readiness checks verify that the frozen revision exists and its status matches the submittal decision.
- Approval is document control only. It does not approve BOQ measurements, payment certificates, invoices, programme progress or the technical adequacy of content outside the recorded review.

Migration 070 adds the frozen `document_revision` reference to correspondence. Existing legacy submittals without a controlled revision remain readable and are reported as readiness warnings; all new submittals require the controlled link.
