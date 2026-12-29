# StuTor Diary + Monthly Calculation redesign brief

**Prepared:** 2026-10-16\
**Scope:** Existing StuTor Expo/React Native app with Firebase and Cloudflare preserved in place. This is a product/implementation proposal; it does not publish, change Firebase rules, or write test records.

## 1. Current audit result

### What works in the live Preview

- Tutor login succeeds for the supplied tutor account.
- **Tutor Homework** loads and shows the connected learner, an empty state, search, and the assignment entry point.
- The Student Diary route is correctly role-gated: opening it as a tutor redirects back to Tutor Homework instead of exposing the student view.
- The tutor profile shows the connected learner and the intended hand-off: assignments should appear in the learner's Student Diary.

### Confirmed defect

- **Monthly Calculation fails its Firebase read with `permission-denied`.** The screen falls back to a single cached roster student and shows the user-facing warning that Firebase rejected the tutor account.
- The current source rule for `stutorMonthlyCalculations` requires both `request.auth.uid == resource.data.tutorUid` and `isTutorProfile(resource.data.tutorUniqueId)`. The active deployed rule set should be checked against the canonical rule files and the tutor's `stutorProfiles/{uniqueId}` document. The same role/UID/uniqueId contract must be made consistent before redesign work is considered complete.
- I did not create homework or payment records merely to test the app because this Firebase database is shared by development and production. A true end-to-end diary write/read test should use a disposable test connection or a dedicated test project.

### UX problems observed in Monthly Calculation

- The page is presented as a compact table even though the key task is per-student follow-up.
- The month arrows and a “Last 12 months” hint do not explain what changes when the month changes.
- The amount field shows `0.00` before an amount is entered, while the status simultaneously reads “Awaiting,” which makes the state ambiguous.
- Important actions are hidden under a small chevron: mark paid, save, add a private note, and remove a learner.
- The roster-management area is separate from the payment work area, so the user has to reason about two different lists.
- Carry-forward is technically supported, but it is only visible after expanding details; the user cannot quickly see “what is owed, from when, and what action is available.”
- The existing homework assignment form uses manual `YYYY-MM-DD` text entry, which is error-prone on mobile.

## 2. Research findings

The redesign combines patterns already used by established tutoring, school-portal, and digital-portfolio products:

1. **Teachworks** emphasizes one workflow across scheduling, lesson notes, notifications, invoicing, payments, and progress tracking. Useful pattern: connect the administrative record to the learning record rather than treating billing as a separate spreadsheet.
   - https://www.teachworks.com/tutoring-management-software
2. **Oases Online** emphasizes automated or bulk invoicing, custom rates/packages, payment status, outstanding-balance filters, real-time financial dashboards, and reminders. Useful pattern: make the next financial action obvious and summarize the whole book before showing detail.
   - https://oasesonline.com/features/invoice-for-tutoring-services/
3. **OpenEduCat** groups grades, assignments, attendance, fee balances, due dates, payment history, and messages into one parent-facing view, with trends and real-time updates. Useful pattern: show academic progress and financial obligations in the same student context, with clear status and due dates.
   - https://openeducat.org/feature-parent-portal/
4. **Edutopia's digital-portfolio guidance** frames a diary as evidence of growth, reflection, and family/tutor conversation—not only a list of completed tasks. It also stresses privacy and controlled sharing. Useful pattern: preserve the student's own reflection while exposing only the connected tutor/learner relationship.
   - https://www.edutopia.org/article/tools-creating-digital-student-portfolios/

## 3. Recommended product direction

### Rename the mental model

Keep the route for compatibility, but present it as:

> **Money & Progress** — See what each learner owes, what they completed, and what needs your attention this month.

This avoids making “calculation” sound like a raw accounting sheet and makes the student relationship the primary object.

### New screen structure

1. **Month summary header**
   - Month selector with a readable label such as “October 2026”.
   - One-tap “Today”/current month action.
   - Three summary cards: **Expected**, **Received**, **Outstanding**.
   - A small attention line: “2 learners need follow-up” or “All caught up.”

2. **Action filter row**
   - `All`, `Needs amount`, `Due`, `Paid`.
   - Search learners.
   - Optional “Only learners with diary activity” filter in a later phase.

3. **Learner cards, not table rows**
   Each card should show:
   - Avatar/name and subject.
   - Payment status chip: `Needs amount`, `Due`, `Paid`, or `Partially paid`.
   - Large primary number: **Total outstanding**.
   - Supporting line: “October · 80.00” and, if applicable, “Includes 225.00 from Aug–Sep.”
   - Latest diary signal: `Not started`, `In progress`, `Completed`, or `No note yet`.
   - Primary action: `Record payment` / `Mark paid` / `Add amount`.
   - Secondary action: `Open learner timeline`.

4. **Learner timeline sheet**
   - Month-by-month payment history with original due month preserved.
   - Homework/diary events in the same chronological feed.
   - Private tutor notes clearly marked as private.
   - One-tap actions: mark paid, edit amount, add note, send reminder.
   - Never hide essential actions behind an unlabeled chevron.

5. **Focused payment sheet**
   - Learner name and selected month at the top.
   - Amount input with currency/locale-aware numeric keyboard.
   - Payment state as explicit segmented choices: `Unpaid`, `Partially paid`, `Paid`.
   - Carry-forward breakdown before the save action.
   - Optional private note.
   - Sticky bottom action: `Save payment record` with a clear success state and last-saved timestamp.

6. **Diary connection strip**
   - A compact progress block on each learner card: `0/3 open`, `1 completed`, or `No homework yet`.
   - Tap opens the existing Student Diary/Tutor Homework flow; do not duplicate the homework data model.
   - Keep the diary note and homework completion separate from payment status, but visible in the same learner context.

## 4. Diary workflow improvements

### Tutor side

- Replace the current empty-state-only emphasis with three quick filters: `Open`, `Due soon`, `Completed`.
- Use a date picker or platform date input instead of manual `YYYY-MM-DD` typing.
- Add a clear confirmation summary before assignment: learner, title, due date, and reminder behavior.
- Show an assignment card with a visible status progression: `Assigned → Opened → Completed`.
- Keep the current diary note field, but label it as **Learner reflection** on the student side and **Learner note** on the tutor side.
- Show a timestamp for the latest completion/note update.

### Student side

- The first view should be “Today / Next up / Completed,” not a flat chronological dump.
- Each homework card should have one obvious completion control and one obvious reflection action.
- Completion should be reversible with a clear confirmation affordance.
- Reflection should support short text first; attachments/audio can remain a later phase.
- Surface tutor feedback and the learner's own note distinctly.

### Privacy and access

- Preserve the existing connection-based Firebase access model.
- Tutor can see only connected learners' assignments and diary notes.
- Student can see only assignments addressed to their Firebase UID.
- Keep private tutor finance notes out of the student diary collection and UI.
- Before any broader sharing/export feature, add explicit consent and sharing scope.

## 5. Technical approach in the existing project

### Preserve

- `app/monthly-calculation.tsx` route and Expo Router navigation.
- `app/tutor-homework.tsx` and `app/student-diary.tsx` routes.
- `lib/homework-and-finance.ts` as the domain boundary, extending types only where needed.
- Existing Firebase collections and Cloudflare integrations; do not introduce a replacement backend.
- Current carry-forward semantics and monthly record ID format unless a migration is explicitly approved.

### Fix first: Firebase authorization contract

1. Inspect the live `stutorProfiles/{tutorUniqueId}` document for the signed-in tutor.
2. Compare the deployed Firebase rules with `firestore.rules`, `firestore.rules.publish`, `firestore.rules.firebase-publish`, and `firebase-firestore-rules-updated.rules`.
3. Ensure the monthly query is provably allowed by the deployed rules and that the document fields use the same UID/uniqueId/role values used by the client.
4. Add a rules test for the exact tutor read query and for student/tutor write boundaries.
5. Only then change the UI. A beautiful ledger that cannot read its source data is not a finished feature.

### Suggested domain additions

- Derive a view model per learner: `currentAmount`, `carryoverAmount`, `totalOutstanding`, `paymentState`, `latestPaymentMonth`, `latestDiaryState`, `latestDiaryUpdatedAt`.
- Add pure functions for payment-state classification and summary totals; keep them unit-tested.
- Keep `stutorMonthlyCalculations` as the source of truth for payments and `stutorHomeworkAssignments` as the source of truth for diary work.
- Join the two streams client-side by connected student UID/unique ID; do not duplicate homework records into payment documents.
- Replace automatic local-only reminder scheduling with an explicit, idempotent reminder state only if the product later needs cross-device reminders. For now, preserve existing notification behavior while making the UI truthful about local versus synced reminders.

## 6. Delivery sequence

### Phase 0 — correctness gate

- Resolve the Firebase permission-denied issue.
- Add rules/unit coverage for tutor monthly reads, roster reads, tutor homework reads, and student homework reads.
- Validate with a disposable test record or emulator/test project, not the shared production database.

### Phase 1 — usable Monthly Calculation

- Implement month summary, filters, learner cards, explicit payment sheet, and visible carry-forward breakdown.
- Preserve the current collections and save behavior.
- Add tests for `Needs amount`, `Due`, `Partially paid`, `Paid`, and multi-month carry-forward totals.

### Phase 2 — diary loop

- Add clear tutor filters and date picker.
- Improve student diary grouping into Today/Next up/Completed.
- Add timestamps and explicit learner-reflection states.
- Validate tutor → student read → student completion/reflection → tutor update using a disposable fixture.

### Phase 3 — polish and automation

- Add actionable follow-up queue, reminder history, and optional export only after the core read/write contract is stable.
- Consider calendar/reminder integrations only after deciding whether reminders must work across devices or only locally.

## 7. Acceptance bar

- A tutor can open the monthly screen and immediately understand expected, received, and outstanding amounts for the selected month.
- A learner's carry-forward is visible without opening a hidden details control.
- Payment status and diary status are distinct but visible in the same learner context.
- All payment actions have explicit labels, save feedback, and retryable error states.
- A tutor can assign homework without manual date-format guesswork.
- A student can find open work, mark it complete, and add a reflection; the tutor sees the update after Firebase sync.
- Firebase rules prevent cross-account reads/writes while allowing the intended tutor/student connection flows.
- No production test records are created or removed during validation.
