# Controlled laboratory test results

## Operating sequence

1. Create the originating work inspection, material test or site test in **Quality & inspections**.
2. Open **Laboratory tests** and request a test against that inspection. Record the unique sample reference, test/standard, laboratory, sampling location and custodian, sample date and result due date.
3. Enter each measured parameter, its unit and at least one acceptance limit. Attach the signed report or evidence. The system derives Pass/Fail from the numeric limits; users cannot override it.
4. A different user with `approve:quality` verifies the limits and evidence, then selects **Verified** or **Returned** with findings. Returned results can be corrected and resubmitted; prior events remain in history.

## Controls and limits

- Sample references are unique within a project and link to a same-project originating inspection.
- Sampling, due and test dates are chronologically checked. Each submission accepts 1–20 numeric parameters and up to 20 accumulated evidence files.
- Result submission and independent review use optimistic versions. Stale or simultaneous decisions cannot silently overwrite each other.
- Evidence downloads recheck quality permission and project assignment. Internal storage paths are not returned to the browser.
- Pending independent verifications appear in notifications and open the Laboratory tests register.
- Readiness/recovery checks cover links, uniqueness, derived outcomes, reviewer independence and evidence integrity.

Migration 071 adds `laboratory_tests` and immutable `laboratory_test_events`. A verified **Fail** confirms the report and calculation; it does not accept the work. Record the site decision through the inspection/corrective-work process. This register does not yet integrate external laboratories, calibrations, chain-of-custody signatures or specification libraries.
