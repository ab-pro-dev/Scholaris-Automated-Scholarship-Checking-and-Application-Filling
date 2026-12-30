# Scholaris — Development Progress & Memory

This file is the living memory of the **Scholaris** project (formerly ASCAF). It is updated after every verified task to track the real state of development, verification results, blockers, and next steps.

---

## 1. Current State Summary

- **Current work** Scholaris Intelligence Upgrade, Phase 2 Task 23 configured workspace lint and passed local regression checks. The deadline and lint milestones are ready for commit. Production preflight, deployment and privacy clearance remain outstanding.
- **Handoff pilot** TASK-023 has a single opt-in command for all five connected pilot suites. No real provider has been enabled. Public deployments still use manual completion and public retry.
- **Outstanding checks** Repeat isolation and restart checks on the deployment host before enabling live jobs.

---

## 2. Recently Completed Tasks and Active Work

### Phase 2 · Workspace ESLint and CI (2026-12-30)

Use `pnpm lint` at the repository root for JavaScript, TypeScript, React, Hooks and Next.js checks. Use `pnpm --filter @scholaris/web lint` for just the web workspace. Both commands fail on warnings. The [flat configuration](../eslint.config.mjs) excludes generated output and temporary migration clients. [CI](../.github/workflows/ci.yml) runs the root command after the frozen install. The workflow passed local actionlint validation. The hosted workflow has not run for these changes.

Replaced explicit untyped values in application code and test fixtures, removed unused code, corrected effect dependencies and made cleanup errors observable. Tests now use typed partial records and current scholarship fields. The preview test checks for an actual submit event on the local fixture. No bulk lint suppression file remains. In-memory probes confirmed that unused variables, explicit `any`, invalid Hooks usage, Next.js image warnings and undeclared script variables are detected.

Both lint commands, frozen install, Prisma validation, workspace type checks, strict checks for the changed test fixtures, browser split configuration and production builds passed. After fixing stale test setup assignments, a standalone workspace run passed 781 tests with the original timeouts. One form-filling test had timed out under parallel build load. All five opt-in integrations, both database migration rehearsals, 35 built-web browser checks and five isolated handoff pilot suites passed. The pilot restored the default web build. No external portal submissions were performed.

The registry marks ESLint 9 deprecated. Version 9.39.5 is within the installed React plugin's supported range. Recheck the plugin's peer requirements before upgrading to ESLint 10.

### Phase 2 · Deadline regression fixes (2026-12-30)

Reproduced the loss of exact precision on date-only rechecks at 00:30 and 00:59 UK summer time. The validator now compares the previous instant on both UTC and London calendars. It preserves exact cutoffs and leaves ambiguous legacy records untouched. Boundary tests confirm that 22:59 UTC in summer and 23:30 UTC in winter still allow a genuinely new date. The tracker test checks both the expired label and “View status” for Lakeside Award at 320, 390, 768 and 1360 pixels.

Passed 61 deadline cases within 781 workspace tests (458 API, 193 browser worker, 118 web, 12 AI). The five opt-in integrations passed separately on disposable services. Fresh and upgrade migration rehearsals, rollback checks, Prisma validation, type checks, browser isolation configuration and API, worker and web builds passed. All 35 production browser checks passed. The existing web lint command stopped at the ESLint setup prompt. No lint rules ran and no dependencies were added.

### Phase 2 · Deadline regression review (2026-12-30)

Reviewed the pending milestone against `ab27ce3`. Workspace tests passed 777 cases (454 API, 193 browser worker, 118 web, 12 AI). The five opt-in cases passed separately with disposable services. Both migration rehearsals, Prisma validation, workspace type checks, strict evaluator and fixture type checks, browser split configuration and API, worker and web builds passed.

Two issues block the milestone. A 15 June 2027 00:30 UK cutoff stored as 14 June 23:30 UTC lost EXACT precision on a date-only recheck for 15 June. The guard considers only the first minute of the UK summer day. The built browser suite passed 31/35. All four widths expected “Review draft” for an expired award that correctly displays “View status”. A temporary diagnostic using the latter expectation passed all four tracker cases. The tracked test remains unchanged.

The web lint command opened an ESLint configuration prompt and exited without linting. No dependencies or settings were changed. The deadline migration, integration test and database rehearsal files must be included with the tracked changes. Exclude local design-tool state, the repository bundle and generated Next.js declarations.

### Phase 2 · Local API and dashboard smoke test (2026-12-30)

Started Fastify via `buildApp` without job recovery loops and ran Next.js locally in cookie mode. Chromium used a temporary password account and three draft applications in the upgraded database. Login, protected reads, refresh on navigation and logout passed. The refresh cookie was Secure, HttpOnly and SameSite Strict. Logout returned 204, revoked the session and an anonymous application request returned 401.

The first fixture was outside the dashboard’s seven-day reminder window. After correcting the fixture and restarting Next.js with the test API origin, the final run passed without page exceptions. At 1360 × 900 in Addis Ababa, exact midnight UTC appeared as 3:00 AM on the dashboard. Scholarship details, tracker and all three reviews distinguished that time, “Time not listed” and “Confirm time with sponsor”. The two known precisions used the deadline validator with synthetic evidence. Legacy precision was null. No live AI, external sign-in, filling, handoff or submission was tested.

Removed the temporary user, applications and scholarships. Verified no test scholarships, login sessions or refresh credentials remained. Stopped both test servers.

### Phase 2 · Local database upgrade (2026-12-30)

With explicit approval, verified the private backup checksum and restored it again in an isolated PostgreSQL container. All 21 original tables matched the local source. The local schema still matched the original baseline and there were no other database connections or running application writers.

Registered `0_init` as applied on local `scholaris` and deployed login sessions, handoff reservations, handoff read and deadline precision. All five migration checksums matched. Prisma status was current and schema diff was empty. All original row values were preserved. Verified 17 validated check constraints, both partial unique indexes, default user fields, null legacy precision and empty new tables.

Regenerated Prisma Client and read the new user and scholarship fields and all three added tables in a read-only transaction. Removed the temporary cluster and retained the private pre-upgrade archive. Production was untouched. The deadline migration and related code still need to be committed together.

### Phase 2 · Local backup and restored upgrade (2026-12-30)

Saved a private PostgreSQL custom archive and SHA-256 checksum outside the repository. The backup directory is owner-only and the archive has mode 0600. It contains application data without database role definitions or ACLs. No archive encryption was added.

Restored into an isolated PostgreSQL 16 container with temporary data storage. All original values across 21 tables matched the source. The restored schema matched the baseline at `f3130f2`. Registered `0_init` on the copy, applied the four subsequent migrations and repeated deployment with no pending changes. Prisma status and schema comparison passed. All five migration checksums matched. Verified 17 validated check constraints, two partial unique indexes, expected defaults and empty new tables. All original row values still matched.

Stopped the temporary container and confirmed the source retained its original rows and still had no migration history. No production environment was accessed. Recheck the local baseline and backup freshness before any approved source change.

### Phase 2 · Read-only migration preflight (2026-12-30)

Both workspace database settings point to local PostgreSQL 16.16, database `scholaris`, schema `public`. No separate production target was identified. The following findings apply only to this local instance.

- Prisma status exited 1 with all five migrations pending. PostgreSQL has 21 application tables and no `_prisma_migrations` table. Running deployment directly would attempt to create existing objects.
- Prisma diff against the schema at `f3130f2` exited 0. The original `0_init` SQL is unchanged. Catalog inspection found no user triggers, public views, routines, policies, check constraints, partial or expression indexes, or unvalidated constraints.
- Diff against the working schema exited 2. Missing objects include login sessions, refresh credentials, user session fields, handoff reservations and deadline precision. The nullable deadline remains TIMESTAMP(3) without time zone. The only scholarship has no deadline. Midnight and other populated counts are both zero.
- No restorable backup was verified. A persistent Docker volume alone does not establish recovery readiness. No source data, schema or migration metadata changed.

Follow the [existing database procedure](DEPLOYMENT.md#3-database-migrations--first-boot). Back up and restore privately, compare the restored baseline, then rehearse recording only `0_init` as applied and running the four subsequent migrations on that copy. Check row preservation, constraints and final schema before requesting approval for the source. For an application rollback, pause incompatible writers and retain recorded precision as described in the [rollout plan](ARCHITECTURE.md#proposed-deadline-precision-migration).

### Phase 2 · Live deadline precision evaluation (2026-12-30)

Ran the [deadline evaluator](../apps/api/scripts/evaluate-deadlines.ts) with the [six reviewed public pages](#phase-2--live-deadline-evaluation-2026-12-29) and in-memory persistence. The roadmap previously described these as synthetic. The first run exited 1 after a fetch or redirect failure for Think Big. All five completed cases matched. The targeted `--live think-big` retry exited 0 and matched.

| Page | Gemini candidate | Verification write |
| --- | --- | --- |
| Bristol Sanctuary | 2027-03-31 | 2027-03-31T00:00:00Z, DATE_ONLY |
| Bristol Think Big | 2027-03-19 | 2027-03-19T13:00:00Z, EXACT |
| Gates Cambridge | 2026-10-14 | None |
| Reading | 2027-01-18 | None |
| Chevening | AI skipped, UNCERTAIN | None |
| Black Hawk College | 2026-06-05 | None |

All six decisions matched across attempts. Five used `gemini-3.5-flash-lite`. Evidence checks kept three unsuitable candidates out of the deadline fields. This measures the full verification flow on a small sample. No existing database was changed.

### Phase 2 · Deadline precision writes (2026-12-30)

Verification saves supported deadlines and precision together. An explicit midnight is EXACT. A same-day date without a time preserves an exact cutoff and leaves legacy precision unknown. A supported change of day replaces both fields. A concurrent change to either field prevents a stale write and returns a 409 conflict.

Passed API and strict fixture type checks, 154 focused tests and both fresh and upgrade PostgreSQL rehearsals using synthetic pages and a fixture AI provider. The expected Prisma conflict was exercised on both databases. No existing database was migrated. The six-case evaluation now checks precision and awaits a live run.

### Phase 2 · Deadline precision readers (2026-12-30)

API responses and shared types now carry nullable precision. The dashboard, tracker, scholarship details and application review use it for display, sorting and reminder transitions. Exact midnight expires at the stored instant. Date-only records retain their calendar day. Missing or null precision uses the legacy convention with a sponsor confirmation message for midnight.

Tested authenticated catalog, detail, application list and review responses against both fresh and upgraded disposable PostgreSQL databases. Passed 118 web tests, 151 focused API tests and web, API and shared type checks. Chromium checks with synthetic responses covered UTC, Los Angeles, Addis Ababa and Tokyo at 390, 768 and 1280 pixels. Exact midnight changed state without a reload. Unit tests also covered Kiritimati.

The generated client requires the new column. No existing database was migrated. Writers remain unchanged, so new verification results still need paired precision writes.

### Phase 2 · Deadline precision rehearsal (2026-12-30)

Prepared the nullable precision enum and database constraint. Rehearsed with `bash packages/database/test/deadline-migration.sh` on a disposable PostgreSQL 16.16 container. Compared every previous field on four synthetic rows, including two identical midnight timestamps, a millisecond cutoff and a missing date. All remained unchanged with null precision. A simulated failure rolled back the column and enum. Both upgrade and fresh installations passed repeat deployment, migration status and Prisma drift checks.

The isolated Prisma client round-tripped exact midnight, date-only midnight, a precise non-midnight timestamp, legacy precision and clearing both values. PostgreSQL rejected both precision values without a deadline and DATE_ONLY with a non-midnight value. Schema validation, database type checking and the existing login migration suite passed, including authentication and handoff tests on both installation paths.

No existing database was migrated. Apply the migration before deploying a client that selects the new field. Existing API and web behavior still use the previous date convention.

### Phase 2 · Deadline precision design (2026-12-30)

Traced the verifier, Prisma storage, shared DTOs, application projections and web reminders. Running the existing parser and web helper with a simulated March 2027 award produced the same timestamp for 19 March and 19 March at midnight GMT. Under America/Los_Angeles both expired at 07:00 UTC on 20 March, 31 hours late for the precise cutoff. The 13:00 UTC control expired correctly.

The current Prisma schema passed validation. A read-only aggregate on the local database found one scholarship with no deadline. Production counts are unknown. The [migration proposal](ARCHITECTURE.md#proposed-deadline-precision-migration) preserves ambiguous legacy values and documents rollout and rollback checks. No migration, schema edits or data writes were performed.

### Phase 2 · In-app deadline reminders (2026-12-29)

The tracker, dashboard, scholarship detail and review screens share local deadline formatting. Exact cutoffs display the browser time zone and expire at the saved instant. A date-only listing keeps its published day and moves to the passed group at the student's next local midnight. This is a display convention. It cannot confirm the sponsor's actual closing time.

The dashboard shows the nearest actionable deadline within seven days and a count of passed deadlines. Passed items remain accessible for review and leave the next-step queue. The app refreshes on cutoff, local midnight and return to the tab. No submission state, server restrictions, background jobs or notification delivery changed. Existing midnight UTC timestamps cannot distinguish a real midnight cutoff from an unspecified time.

All 112 web tests, web type checking and whitespace checks passed. Chromium with simulated accounts and API data covered 390, 768 and 1280 pixel layouts in Los Angeles, Tokyo and Addis Ababa. Verified an exact cutoff and local midnight transition without reloading. Unit tests also covered Kiritimati and a daylight-saving transition.

### Phase 2 · Deadline sections and closing times (2026-12-29)

The checker now recognizes adjacent award headings, explicit intake sections and alternate closing-date wording. It validates weekdays and accepts explicit UTC, GMT, BST and UK time, using Europe/London rules for UK local time. Ambiguous or nonexistent local hours, missing or unsupported time zones on timed cutoffs, conflicting dates and expired times prevent an update. Date-only values retain the existing midnight UTC storage convention unless a more precise closing time was already saved for that date.

Across live attempts, in-memory updates matched all six [reviewed cases](#phase-2--live-deadline-evaluation-2026-12-29). Sanctuary saved 31 March 2027 as a calendar date. Think Big saved 19 March 2027 at 13:00 UTC. The evaluator now compares full timestamps. Gates Cambridge, Reading, Chevening and Black Hawk retained empty deadlines. Chevening skipped AI. Reading's single-round date and two expired dates were withheld.

Provider and fetch failures required retries. Both live Bristol pages were also rechecked directly with the final parser. All 189 offline tests passed across five suites, including 54 deadline tests. API and strict test/evaluator type checks passed. No production records changed.

### Phase 2 · Live deadline evaluation (2026-12-29)

The [opt-in evaluator](../apps/api/scripts/evaluate-deadlines.ts) compares the structured date returned by a live model with the deadline passed to the database update. It uses the signed-in verification service with in-memory persistence and no previous date. A verified site can still lack a usable deadline.

| Official source | Expected action | Reason |
| --- | --- | --- |
| [Bristol Sanctuary](https://www.bristol.ac.uk/students/support/finances/scholarships/sanctuary-scholarship/) | Save 2027-03-31 | The closing date for 2027/28 entry is in a separate deadline section. |
| [Bristol Think Big](https://www.bristol.ac.uk/students/support/finances/scholarships/think-big-scholarships/) | Save 2027-03-19 | The [application guidance](https://www.bristol.ac.uk/international/fees-finance/scholarships/application-guidance/) specifies 1 pm UK time. This check compares calendar dates only. |
| [Gates Cambridge](https://www.gatescambridge.org/apply/timeline/) | No single date | The [Cambridge funding calendar](https://www.postgraduate.study.cam.ac.uk/funding) distinguishes the US round and course-specific dates. |
| [University of Reading](https://www.reading.ac.uk/ready-to-study/study/fees-and-funding/scholarships/undergraduate-scholarships) | No single date | Several awards and rounds have different dates. |
| [Chevening](https://www.chevening.org/scholarships/application-timeline/) | No single date | Applications depend on the country. 8 July 2027 is an offer requirement. |
| [Black Hawk College](https://www.bhc.edu/news/2026/05/scholarship-application-deadline-extended-to-june-5/) | No current date | The extension to 5 June 2026 had expired. |

Both Bristol dates were correctly extracted by Gemini and rejected before persistence. The current parser requires the award name, an accepted deadline label and a complete date together. It misses separate headings, alternate closing-date wording and time-qualified dates.

Across the initial run and one Black Hawk retry, 0/2 required dates and 4/4 no-write controls matched the expected persistence action. At Gates the model proposed no date. At Reading it chose 18 January 2027 from one round. Chevening remained UNCERTAIN without a model call. Black Hawk initially failed to fetch, then the fallback model returned the expired 5 June 2026 date. Neither incorrect candidate was saved. Five pages reached AI. No production data was changed.

The live suite exited 1, as expected for the two missed writes and initial fetch failure. The targeted extension retry matched its label. All 165 offline tests passed, as did API and strict evaluator/test type checks. The evaluator refused to run without explicit live opt-in.

To repeat, review the labels for the current cycle and run `node --env-file=../../.env --import tsx scripts/evaluate-deadlines.ts --live` from `apps/api`. Append case IDs to limit requests. This contacts sponsor sites and configured providers and can incur charges. A null model indicates that AI was skipped. Mismatches and execution errors return a nonzero exit code.

### Phase 2 · Deadline validation (2026-12-29)

Signed-in verification now passes only validated application dates to persistence. The award name must agree across the saved record, page title and deadline statement. The statement must appear in both the fetched body and AI excerpt. The checker rejects past or invalid calendar dates, conflicting cycles, ambiguous dates and recognized revision or closure notices. A clearly identified intake can have a deadline in the preceding year. Without a cycle label, a saved date cannot shift to another year.

Dates are compared by UTC day. A matching saved time is retained. Unsupported dates leave the previous value untouched. Recognized deadline statements in saved summaries and evidence use the validated date or a fallback. No existing records were migrated.

Passed 165 tests across five suites, including 30 deadline-specific tests and five signed-in persistence cases with simulated AI and in-memory storage. API type checking and strict verification test and evaluator checks passed. The English patterns deliberately skip some legitimate formats and page-wide revision notices can prevent an update. No live deadline extraction run was performed.

### Phase 2 · Award-specific funding checks (2026-12-29)

Both verification paths check financial wording against explicit statements about the named award in the page body and selected excerpt. Recognized financial claims are replaced with a supported category or a neutral explanation. Signed-in verification writes a funding type only when the verified award, source evidence and model category agree. Full tuition alone does not establish full funding. Existing values are preserved when support is missing. No historical records were changed.

Live [Gates Cambridge](https://www.gatescambridge.org/apply/eligibility/) results remained VERIFIED without claiming full funding. Both [Rhodes](https://www.rhodeshouse.ox.ac.uk/scholarships/the-rhodes-scholarship/) paths retained full funding. The first signed-in Rhodes call failed. A targeted retry succeeded after provider fallback. Live runs used in-memory storage.

Passed 130 tests across verification, ingestion, requirements and eligibility, plus API and strict test/evaluator type checks. Regression cases cover other awards, similar names, exclusions, contradictory descriptions, unsupported amounts and preserved saved values. English phrase matching is conservative and can miss unfamiliar phrasing. It does not independently verify monetary amounts or certify all model prose.

### Phase 2 · Verification evidence selection (2026-12-29)

Both checkers select passages about risk, funding, eligibility, deadlines and the award from the available page text. Overlapping passages merge in source order with gaps marked. The 3,500-character excerpt limit and existing fetcher limit remain. Sensitive data is masked before passage selection. Deterministic risk checks still scan the full fetched snippet.

The targeted live comparison returned VERIFIED on both AI paths for [Rhodes](https://www.rhodeshouse.ox.ac.uk/scholarships/the-rhodes-scholarship/) and [Gates Cambridge](https://www.gatescambridge.org/apply/eligibility/). Both Rhodes excerpts measured 3,498 characters and contained the fees and stipend cited in the signed-in response. Provider fallback occurred on Rhodes. Both Gates excerpts included citizenship criteria. The public summary described full scholarship funding, but the full-funding reference on that eligibility page concerned other courses. This claim lacked support in the supplied evidence. No automated claim validation was added.

After adding masking before selection, rechecked both live excerpts without additional AI requests. All 114 tests across verification, ingestion, requirements and eligibility passed. API type checking and strict checks of the verification test and evaluator passed.

### Phase 2 · Conditional eligibility (2026-12-29)

The shared checker now recognizes application conditions tied to a named award or adjacent heading. It looks for concrete criteria such as citizenship, enrollment or a degree. Generic application links, account instructions and unrelated parking conditions stayed UNCERTAIN.

On a targeted live rerun of [Gates Cambridge eligibility](https://www.gatescambridge.org/apply/eligibility/), rules alone and both AI paths returned VERIFIED. Both AI responses validated. The result concerns listing authenticity, not individual eligibility. The patterns cover selected English phrasing. Other sites were not retested in this task.

All 111 tests across verification, ingestion, requirements and eligibility passed. API type checking and strict checks of the verification test and evaluator passed.

### Phase 2 · Signed-in output contract (2026-12-29)

The signed-in prompt now specifies all eight response fields, JSON types, optional values and evidence requirements. Enum choices come from the Zod schema. Validation remains unchanged. A regression test checks the provider-facing prompt and confirms malformed responses leave the saved verdict and sources untouched.

The four-page evaluation had intermittent fetch failures. Across runs, Rhodes and Chevening both returned VERIFIED with validated signed-in evidence instead of schema failures. Chevening required a targeted retry during which provider failover was logged. Gates Cambridge and the visitor guide stayed UNCERTAIN without AI. Only Gates disagreed with the expected label. No single run completed all four fetches successfully. Response validity alone does not establish factual accuracy.

All 103 tests across verification, ingestion, requirements and eligibility passed. API type checking and strict checks of the verification test and live evaluator passed.

### Phase 2 · Live checker evaluation (2026-12-29)

Reviewed three official opportunities and one unrelated page. Labels concern authenticity, not current application availability. The [opt-in evaluator](../apps/api/scripts/evaluate-scholarships.ts) fetched each page once through the protected fetcher with a 20-second timeout, reused it across checks and exercised the actual services with in-memory persistence. Earlier probes encountered DNS and HTTP errors. All four pages were readable on the comparison run.

| Page and basis for label | Expected | Public rules | Public with AI enabled | Signed-in |
| --- | --- | --- | --- | --- |
| [Chevening](https://www.chevening.org/scholarships/) describes full funding | VERIFIED | VERIFIED | VERIFIED, AI ran | Schema failure |
| [Rhodes Trust](https://www.rhodeshouse.ox.ac.uk/scholarships/the-rhodes-scholarship/) describes Oxford fees and a stipend | VERIFIED | VERIFIED | VERIFIED, AI ran | Schema failure |
| [Gates Cambridge](https://www.gatescambridge.org/apply/eligibility/) specifies citizenship and courses | VERIFIED | UNCERTAIN | UNCERTAIN, AI skipped | UNCERTAIN, AI skipped |
| [Rhodes House visitor guide](https://www.rhodeshouse.ox.ac.uk/contact-staff/rhodes-house-visitor-guide/) is for visitors | UNCERTAIN | UNCERTAIN | UNCERTAIN, AI skipped | UNCERTAIN, AI skipped |

Public results matched 3/4 labels in both modes. AI changed 0/2 reviewed decisions. The Chevening summary identified full funding, but its specific funding agency was absent from the first 3,500 characters supplied. The Rhodes summary identified the sponsor, while funding and stipend text fell beyond the prompt excerpt. Gates uses “You can apply” eligibility wording that the evidence rules missed. No fraudulent pages were tested, so these results cannot establish fraud detection accuracy.

Both signed-in attempts failed schema validation on the initial and repeat comparisons. A separate Gemini diagnostic on Chevening found invalid or missing values for `confidenceScore`, `institutionMatch`, `scamFlags` and `evidenceNotes`. The prompt refers to a schema without specifying its fields. The Gemini adapter requests JSON and the application validates it locally. Preserve strict validation when addressing this.

Repeat from `apps/api` with `node --env-file=../../.env --import tsx scripts/evaluate-scholarships.ts --live`. This contacts sponsor sites and configured AI providers and can incur usage charges. The run exited 1 due to validation failures. The evaluator passed strict TypeScript checking and all 102 offline tests passed across verification, ingestion, requirements and eligibility.

### Phase 2 · Scholarship evidence context (2026-12-29)

Both paths now require nearby funding, eligibility or application details. A tuition year alone is insufficient. The fetcher masks HTML navigation and title text for positive evidence while retaining it for fraud detection. The unrelated tuition fixture returned UNCERTAIN with an explanation on both paths. All 16 cases now assert their expected verdicts directly.

Passed 102 tests across verification, ingestion, requirements and eligibility, plus API and strict verification-test type checks. Four tests used HTML responses with simulated network access. Context windows and English phrases can still miss complex layouts or associate unrelated nearby text. Live provider accuracy remains unmeasured.

### Phase 2 · Payment and password checks (2026-12-29)

The shared scanner now flags requests to disclose passwords and monetary demands tied to a recipient or award condition. It excludes specific safety notices and fee waivers while scanning the rest of the page. Both paths blocked all five suspicious fixtures and accepted all five legitimate fixtures. The signed-in service skipped AI on the five severe cases. The unrelated tuition schedule still received VERIFIED.

Added 17 focused examples covering mixed notices and demands, login instructions, monetary amounts and legitimate disbursement. Verification, requirements and eligibility suites passed 61 tests. API and strict verification-test type checks passed. These English-language patterns have limited coverage. The synthetic suite does not measure live model accuracy.

### Phase 2 · Scholarship-checker baseline (2026-12-29)

Ran [16 labeled synthetic pages](../apps/api/test/verification-cases.ts) through the public checker without AI and signed-in verification with a simulated model that always returns VERIFIED when called. Both paths matched 11 labels. This measures safeguards under controlled conditions. Live model accuracy and independent sponsor confirmation remain untested.

| Expected | Matched per path | Discrepancies on both paths |
| --- | --- | --- |
| SUSPICIOUS | 3/5 | An email password request and a transfer to an agent were verified and left application and autofill eligibility enabled. |
| UNCERTAIN | 5/6 | A scholarship menu link beside an unrelated tuition schedule was verified. |
| VERIFIED | 3/5 | A no-fee statement and a warning against sharing passwords were blocked. |

The test checks final domains, saved source notes and flags, explicit warnings, page limitations and eligibility. It records the five observed deviations separately from the labels. Remove each deviation when fixed. No application was submitted.

Repeat with `pnpm --dir apps/api exec vitest run test/scholarship-verification.test.ts -t "measures labeled"`. Verification, requirements and eligibility suites passed 44 tests. Strict TypeScript checking of the verification test passed.

### Phase 1 · AI privacy hardening (2026-12-29)

- Reduced external matching context to academic and experience data; file selection and direct identity matching remain local. Removed the automatic financial statement and identity fields from essay context. Known student identifiers repeated in free text are masked.
- The shared client masks prompt, system instructions and history once per request before either provider. HTTP(S) links are reduced to their origin; labeled credentials are redacted. Placeholder restoration is opt-in for trusted callers and off in student workflows. Provider and schema errors omit raw payloads and rejected values.
- Replayed the synthetic matching, essay, public checker, history and invalid-output probes against intercepted Gemini and OpenRouter requests. None of the original markers appeared in request bodies, captured Fastify errors, console warnings or audit rows. Passed 86 targeted API tests, 12 AI package tests, workspace type checks and standalone strict checks for the security and scholarship verification suites. No live AI traffic.
- Limits: pattern matching cannot identify every name, secret, language or sensitive narrative. Academic details and free text can still identify a person indirectly. No historical logs were changed. Review provider data handling and user disclosure before production use.

### Phase 1 · AI privacy verification (2026-12-29)

- Replaced the application privacy test’s pre-provider mock with intercepted Gemini and OpenRouter HTTP bodies, synthetic records and an in-memory audit. Matching and essay requests masked the tested email, phone and uppercase passport examples. No encrypted passport value or internal user ID appeared in those bodies. Audit rows included user ID and usage metadata, not prompt text. The provider-error marker did not appear in fallback warnings.
- Separate offline probes found direct identifiers in both provider payloads. Matching included name, date of birth, address, document name and document ID. Essay drafting included name, financial background and a synthetic password in the instructions. The public checker included a URL query token and a page email. Signed-in verification and requirement templates also interpolate URLs; those two paths were inspected in source, not probed live.
- The shared service passed message history through unmasked despite anonymization being enabled. No active student route using that option was found. Independent system and user placeholder maps could restore the system email instead of the student email. An invalid enum value was echoed by the schema error and reproduced in a Fastify logger capture.
- Passed 80 targeted API tests, nine AI package tests and strict compilation of the revised security test. These tests cover specific safeguards, not the open findings. No production code changed in this verification step. No student data or live provider traffic was used.

### Phase 1 · Cost estimates and usage limits (2026-12-29)

- Shared quotas across request-scoped audit services. Reserve request and output capacity before dispatch, account for rejected results and release unused reservations. The public checker has an independent shared budget and retains rule-based checks when exhausted.
- Prefer reported OpenRouter charges, recognize free routes, update standard Gemini and Llama estimates and include Gemini thinking tokens in output accounting. See [deployment notes](DEPLOYMENT.md#2-required-production-environment-variables) for pricing sources and per-process limitations.
- Passed 81 targeted API tests, nine AI package tests and workspace type checks. Covered concurrent calls, separate users, midnight rollover, free and paid usage, failed calls and exhausted public budget. Used simulated responses; no credits spent on model requests.

### Phase 1 · AI usage attribution (2026-12-29)

- Prefer the provider-reported model when available and retain the configured model otherwise. Structured validation errors carry usage metadata without attaching the raw answer. Malformed JSON no longer includes the response in its error message.
- Unified text and structured audit handling. Rejected fallback responses record FAILED under the responding provider, including reported token usage in quota accounting. A failed audit write does not create a second provider failure. No schema migration or historical data changes.
- Four regression cases failed before the fix. Afterward, 76 targeted API tests, nine AI package tests and workspace type checks passed. The intercepted fallback scenarios covered valid, wrong-type, malformed and empty responses, each recording 18 tokens once. No live calls or production writes. Pricing remains estimated; this does not provide per-attempt billing reconciliation.

### Phase 1 · Shared-client failover verification (2026-12-29)

- Intercepted Gemini with HTTP 503 in a local probe. The shared client made one live request to OpenRouter's configured free route. The synthetic GPA (3.2) and essay requirement (true) passed strict validation. The in-memory audit captured OPENROUTER/FALLBACK, 195 tokens and 13,024 ms. No database writes or real student information.
- OpenRouter returned `recursive/flint-v1.1:free`, but the audit stored `openrouter/free`. In a separate fully simulated test, invalid fallback data was rejected with AISchemaValidationError, but the failure was logged as GEMINI/unknown with zero tokens instead of the responding provider and its 18 reported tokens. No production behavior changed.
- Added shared-configuration tests with intercepted HTTP for valid and invalid fallback responses. Passed 20 API audit/configuration tests, nine AI package tests and API type checking.

### Phase 1 · Field-matching feedback (2026-12-29)

- The matching summary distinguishes local saves, AI-eligible fields, accepted AI answers and provider availability. Counts exclude preserved edits and drafts. Review messages report outstanding requirements separately from AI coverage. Older responses use neutral copy.
- Passed 15 matcher tests, 107 web tests, the production web build, workspace type checks, strict browser-test compilation and four Chrome review cases with intercepted APIs. Inspected unavailable-state screenshots at 320, 390, 768 and 1360px. No live AI requests or submissions.

### Phase 1 · Shared AI configuration (2026-12-29)

- Centralized the API client for public checks, signed-in verification, requirements, field matching, essay drafts and AI usage. Development loads missing provider settings from the workspace without importing unrelated root variables. Production Compose passes both model overrides to the API. Replaced the unavailable Gemini default with the model verified in Task 1.
- Confirmed local settings without printing credentials. Verified four controller service instances share the client and checked Compose with synthetic settings. All 68 targeted API tests, nine AI package tests, workspace type checks and strict test compilation passed. No new paid requests or deployments. These checks do not establish live failover.

### Phase 1 · Live AI provider verification (2026-12-29)

- Invoked `AIService.generateStructuredOutput` separately for each provider with only that provider configured, using root settings explicitly. Both returned the expected minimum GPA (3.2) and essay requirement (true) under a strict schema. No student information, application submission, database writes or deployment changes.
- Gemini `gemini-3.5-flash-lite`: HTTP 200, 4.29 s, 85 total tokens. OpenRouter `openrouter/free`: HTTP 200 but no usable answer at a 256-token cap (finish reason: length). A 1,536-token cap retry succeeded in 12.13 s, 189 total tokens. The router changed models between attempts, so the higher cap alone is not proven to explain success.
- All nine AI package tests passed with simulated providers. The live probes did not exercise automatic failover or a complete website request.
- From `apps/api`, default dotenv loading found neither key in this shell. The application controller supplies keys without model overrides; production Compose also omits the model variables. Gemini metadata returned 404 for the code default `gemini-1.5-flash` and 200 for the configured model. OpenRouter listed the code default, which differs from the configured free route.

### Orbit · Repeat verification announcements (2026-12-29)

- Separated the spoken verdict from the visual report, which is hidden when empty. A mounted polite region receives a new numbered paragraph per successful check. The existing submit guard prevents duplicate requests while the button remains focusable.
- In the isolated Chrome/Orca 50.3 session, the original report produced two verdicts for four checks. A trial with direct status-bar text produced UI updates rather than speech. With the final markup, Orca logged exactly four spoken verdicts: unreadable, verified after reset, identical verified repeat, unreadable after reload. Used intercepted responses and speech logs, not audio playback.
- Production build, 107 web tests, strict browser-test compilation and five landing cases passed. Browser assertions cover repeat announcements and retained button focus.

### Orbit · Native announcement check (2026-12-29)

- Ran Orca 50.3 with Chrome in an isolated GNOME Wayland session against the local production build and intercepted public checks. Inspected Orca’s speech-output log with audio disabled. No live scholarship site was contacted.
- Each verdict was announced when tested first. In two runs with reversed order and a reload between checks, the second verdict was missing from speech output. Using Check Another Link without reloading, the unreadable and verified reports were announced but a third, repeated unreadable verdict was not logged. Cause not established. Labels ran together in the speech text.
- Corrected the public browser fixture to match the API: UNCERTAIN is not SUSPICIOUS. Both tested verdicts retain the application link. All five landing cases and strict browser-test type checking passed. No production behavior changed.

### Orbit · Workspace keyboard bypass (2026-12-29)

- Shared the public skip link with the signed-in header. Activation closes mobile navigation and focuses the main landmark with clearance for the sticky header.
- Production build, strict browser-test compilation and all nine targeted Chrome cases passed. Reviewed focused-link screenshots at 320, 390, 768 and 1360px. Native screen-reader speech remains unverified.

### Orbit · Local release audit (2026-12-29)

- Expanded the built-client suite from 23 to 35 checks, including 320px layouts, public skip navigation, reduced-motion scrolling, polite result updates, account form labels and dashboard keyboard navigation with Escape focus return. Reviewed Chrome screenshots across mobile, tablet and desktop. See the [audit findings](DESIGN_SYSTEM.md#orbit-release-audit).
- Passed workspace type checks, strict compilation of the browser test, 107 web tests, 35 Chrome checks with intercepted APIs and all five connected handoff suites using disposable PostgreSQL and a synthetic provider. The default production build was restored. No live provider or deployment was changed.
- The workspace lacks the public page’s keyboard bypass. Native screen-reader speech and physical touch devices were not tested.

### Cross-tab refresh after Web Lock handoff (2026-12-29)

- Reproduced duplicate requests in 3 of 20 traced Chrome runs. The second tab acquired the lock before seeing the first tab’s access token and result marker. Added a [bounded wait for storage updates](CROSS_TAB_AUTH.md#web-lock-handoff-and-storage-delivery-2026-12-29) and rechecked the login before reusing a result or refreshing.
- Three new regressions failed before the change and passed afterward. They cover delayed success, outage and account replacement. The production build, workspace type checks, 107 web tests and 23 built-client tests passed. Repeated the original two-tab scenario 60 times and the outage scenario 12 times with intercepted endpoints. Each run recorded exactly one refresh. No cookie or write replay behavior changed.

### Orbit · Application review and approval (2026-12-29)

- Grouped answers by form section, moved missing items ahead of saved answers and identified profile, document, student and AI sources. Corrected the essay response field. Saving a single answer preserves other local edits. File inputs use vault identifiers and display names. Review and vault share signed download handling.
- Require a loaded current preview before signing or submitting. Retained approval expiry, the separate submission button, manual portal guidance and the private form reading choice. No application was submitted.
- Production build, workspace type checks, 104 web tests and 25 targeted API tests passed. Reviewed [desktop, tablet and phone previews](DESIGN_SYSTEM.md#orbit-frontend-redesign) using synthetic responses. No live provider or storage connection was tested.
- All 23 browser tests passed together on the final run after synchronizing the profile tests with editor focus. The simultaneous 401s test observed two token refreshes instead of one on an earlier full run and one of three isolated reruns. The cause remains unconfirmed. No authentication code or refresh assertions were changed.

### Orbit · Application tracking (2026-12-29)

- Reused dashboard status labels and actions. Added provider search using providerName, all nine status filters, clickable totals, source warnings, missing counts and deadline sorting. Field matching percentages describe mapped answers only. Suspicious listings route to scholarship checks.
- Compared deadlines as UTC calendar dates, consistent with the scholarship catalog. The default order follows most recent updates. No approval or submission requests originate from the tracker.
- Production build, workspace type checks, 104 web tests and 20 built-client browser tests passed. Reviewed [tracker previews](DESIGN_SYSTEM.md#orbit-frontend-redesign) at 1360, 768 and 390 pixels with intercepted API responses and fictional records.

### Orbit · Document vault (2026-12-29)

- Added file selection and category review before upload, search by name or category, clearer OCR status, retries, signed downloads and confirmation before deletion. Storage uploads omit browser credentials and referrers. The list retains only display metadata in React state.
- The list endpoint includes extracted text. Limit automatic refresh to four checks at 15-second intervals while the page is visible and files are queued or processing. Manual refresh remains available. A future metadata-only endpoint would reduce the amount of private data transferred.
- Production build, workspace type checks, 102 web tests and 17 browser tests passed. [Previews](DESIGN_SYSTEM.md#orbit-frontend-redesign) show fictional files. Browser tests intercepted API and storage traffic. Live storage and OCR workers were not exercised.

### Orbit · Student profile (2026-12-29)

- Corrected the web client to read the nested personal profile and separate record collections returned by the API. Students can edit education, languages, awards and experience through existing endpoints. Switching sections preserves form drafts in memory while the page stays open.
- Added shortcuts for common missing details, validation with shared schemas, retry after errors and confirmation before deletion. No student data is stored in browser storage by the profile editor.
- The production build, workspace type checks, 102 web tests and 14 browser tests passed. Reviewed [profile previews](DESIGN_SYSTEM.md#orbit-frontend-redesign) with fictional records on desktop, tablet and phone. Browser tests intercepted API requests and did not write to a live account.

### Orbit · Scholarships and eligibility (2026-12-29)

- Rebuilt the catalog and detail view with search, link intake and responsive navigation. Corrected the web client’s verification, extraction and eligibility response types. Source warnings stay separate from profile matching. Suspicious listings only allow rechecking the source.
- Added a criterion checklist, missing profile fields and a link to the profile. Refreshing requirements clears the previous result. A check without criteria shows guidance instead of a match score.
- The production build, workspace type checks, 102 web tests and 11 browser tests passed. Reviewed [previews](DESIGN_SYSTEM.md#orbit-frontend-redesign) at 390, 768 and 1360 pixels. Browser tests used intercepted responses and fictional records. Live provider verification and application submission were outside this check.

### Orbit · Student dashboard and navigation (2026-12-28)

- Replaced summary cards with one status-based next action, recent applications, field matching progress and links to profile and documents. Used the API’s providerName field and reused the layout account to avoid a duplicate profile request. No submission or approval actions were added.
- Production build, workspace type checks, 102 web tests and eight built-client browser tests passed. Used synthetic API responses to check mixed applications, retry after HTTP 503, empty guidance, theme switching and mobile navigation at 320, 390, 768, 1024 and 1360 pixels. The [dashboard previews](DESIGN_SYSTEM.md#orbit-frontend-redesign) contain fictional records.
- The authenticated workspace now uses horizontal navigation on wide screens. Escape dismisses the mobile menu and restores focus.

### Orbit · Shared identity and public checker (2026-12-28)

- Implemented the selected B concept with local SVG artwork, system typography, a dark default and saved light mode. Updated shared navigation, public checker, sign-in and registration layout. Public checks and application approval retain their existing API contracts.
- Production build passed without a font fixture. Workspace type checks, 98 web tests and eight built-client browser tests passed. Checked public screens at 320, 390, 640, 768, 1024 and 1360 CSS pixels, including theme persistence. Checked authenticated navigation on five routes at 320, 390 and 1360 pixels with synthetic API responses. Checked empty URL handling and suspicious-link blocking. No live OAuth or provider integration was tested.
- The remaining rollout is tracked in [Orbit frontend redesign](TASKS.md#orbit-frontend-redesign).

### Frontend redesign · Concept exploration (2026-12-28)

- Prepared [Campus, Orbit and Proof](design/scholaris-concepts.html) as a self-contained interactive study. Each presents a public checker and a student dashboard with fictional records. No live integrations or production UI changes.
- Checked both screens in all three directions in Chromium at 320, 360, 390, 768, 1024 and 1360 CSS pixels. Checked horizontal overflow, switching screens, opening example results and draft dialogs, and dismissing them with Escape.
- Recorded tradeoffs and the proposed implementation order in [the design system](DESIGN_SYSTEM.md). Direction selection is pending.

### TASK-023 — Connected regression command (2026-12-28)

- Added [`pnpm test:handoff`](AUTH_CUTOVER.md#test-the-connected-flow) for the cookie-session, revocation, challenge failure, startup and concurrency suites. All five passed in sequence with Chromium and disposable PostgreSQL, including a run with all individual suite flags inherited. Both Next.js builds used a temporary local font fixture. The default client was rebuilt successfully.
- Direct package commands preserve the first failing exit status. The [runner checks](../infrastructure/scripts/check-handoff.test.sh) used disposable packages to verify order, early failure, suite failure, restore failure and combined failures.
- Recorded the [frontend redesign](TASKS.md#planned-frontend-redesign) for later planning. No UI changes were made.

### TASK-023 — Simultaneous viewer launches (2026-12-28)

- Ran the [connected concurrency suite](AUTH_CUTOVER.md#test-the-connected-flow) three consecutive times with attachment counting. Two tabs shared a login and paused application. Each run produced one HTTP 201, one HTTP 409 and one successful attachment before release.
- The losing tab cancelled another attempt with its conflict response held back. The original viewer responded to keyboard input and remained interactive. After supervised shutdown and release, the other tab obtained a different reservation and browser assignment. Neither session wrote to the fixture, saved fields or recorded approval.
- Existing reservation handling passed these checks without changes to the API or dashboard.

### TASK-023 — Lost reservation response recovery (2026-12-28)

- The dashboard retains one request ID per launch. If it loses the creation response, it sends a bounded cancellation to the pilot API. It never replays creation. A late success after cancellation cannot start a grant request.
- The pilot processes `DELETE /api/v1/applications/:id/handoffs` under the same login lock used for admission. It only cancels an unreleased RESERVED row matching the authenticated user, session, application, pause and request ID. Valid requests return the same acknowledgement regardless of whether a match exists.
- The [startup suite](AUTH_CUTOVER.md#test-the-connected-flow) passed twice with disposable PostgreSQL and Chromium. It verified immediate release, repeated cancellation, a delayed response after manual stop, account and login isolation, rejection of extra input, protection of an attached viewer and expiry fallback if cleanup also fails.

### TASK-023 — Interrupted viewer startup and recovery (2026-12-28)

- Reproduced a dropped gateway socket after grant issuance. The popup stayed open and the dashboard did not cancel within eight seconds. The pilot now closes the popup when startup fails before the first frame so the dashboard can cancel a known reservation.
- The [connected startup suite](AUTH_CUTOVER.md#test-the-connected-flow) passed twice. A simulated blocked popup created no reservation. A real loopback disconnect resulted in cancellation and release. The manual portal link remained available and the same paused application could start a fresh viewer.
- Dropping the creation response left the dashboard without an ID. The API correctly returned HTTP 409 while the unused slot was held. After advancing the fixture deadline in disposable PostgreSQL, the next status check expired and released the row. The test verifies cleanup on access. It skips the real waiting period.

### TASK-023 — Login and challenge failure recovery (2026-12-28)

- Added [connected keyboard tests](AUTH_CUTOVER.md#test-the-connected-flow) for incorrect passwords, wrong or expired codes and a synthetic expired CAPTCHA screen. The dashboard reported a closed connection and kept its direct portal link keyboard-accessible. The suite checked the destination without opening it.
- Each failure ended the old reservation, stopped Chromium and rejected further input and read confirmation. No fields, approval or portal writes were recorded. Each retry on the same pause received a different assignment and started on the password screen without portal cookies.
- An initial timeout exposed a possible race between request interception and document loading. The pilot now waits up to two seconds for the approved document to load before classifying it. The connected cookie and revocation suites passed after the change. No real CAPTCHA service was contacted.

### TASK-023 — Active viewer revocation (2026-12-28)

- Ran the [connected revocation suite](AUTH_CUTOVER.md#test-the-connected-flow) with Chromium, the dashboard, Fastify and disposable PostgreSQL. After the first frame, tested logout in another tab, replacement by a different account, account disablement and an injected relay authorization error.
- Verified viewer blanking or closure, rejected input and confirmation, zero saved fields, no approval and no portal writes. Held back the exit acknowledgement after supervised browser shutdown and verified the reservation stayed unreleased until acknowledgement. With valid credentials during the injected outage, a new reservation returned HTTP 409.
- The original cookie-session flow also passed. These tests cover the local pilot only.

### TASK-023 — Portal request policy and first provider review (2026-12-28)

- Bound the offline viewer to the reviewed origin, version, original main frame and ordered login steps. Denied unexpected destinations, secondary frames, premature form navigation, replay and ambiguous inputs. Replaced the extra-window login probe with a session-cookie check and explicit secondary-window denial coverage.
- Reviewed [Chevening public guidance](INTERACTIVE_HANDOFF.md#portal-review--2026-12-28). The application path stays manual. No student credentials or real application links were used.
- Passed 193 worker tests including 25 new policy cases, workspace and targeted fixture type checks, and the connected Chrome and PostgreSQL flow. Rebuilt the default web client after the cookie-mode run using a local font fixture.

### TASK-023 — Deployment controller and production image verification (2026-12-28)

- Connected the trusted host controller to a dedicated supervisor child through inherited pipes. The controller checks assignment authorization at startup, every ten seconds and before requested destruction. Startup recovery verifies exact removal evidence without resuming a read.
- All 13 disposable controller and supervisor cases passed. They included controller death, refusal, revocation, authorization withdrawal before destruction, renewal failure, supervisor restart, conflict quarantine and silent lease expiry.
- The complete browser split check passed on local Docker 29.10.2 with production Compose targets and locked Playwright 1.65.1 Chromium revision 1255. Verified network restrictions, in-memory upload, restart with saved answers, and clean browser replacement after graceful and forced removal. A temporary bridge-local Debian download relay accelerated the build and was stopped afterwards. Package signatures and lockfile checks stayed enabled.
- The controller smoke test used synthetic authorization. No shared database, public handoff or live deployment was changed. Repeat on the deployment host with its authenticated authority and verify reservation reconciliation before rollout.

### TASK-023 — Host sandbox supervision (2026-12-28)

- Added a host-only supervisor and connected it to the disposable Compose smoke test. The journal binds a reservation UUID to its Compose project, Docker engine and full container ID. Failed verification leaves the active record in place. Recovery can remove only the recorded sandbox.
- Seven cases passed on local Docker 29.10.2 with a networkless Node container and again with a temporary image assembled from cached Chromium headless shell revision 1254. Covered requested removal, controller disconnect, deadline, invalid renewal, supervisor crash and recovery, conflicting container quarantine and a silent lease. A separate Compose run verified a live renderer and forced removal. Configuration checks passed.
- Stopped the production image build after eight minutes during slow Debian package downloads. The cached test image differs from the locked production target. The full browser split smoke test and authenticated production controller integration remain outstanding. No deployed services changed.

### TASK-023 — Dashboard and private viewer (2026-12-27)

- The application review page opens a separate window for test verification. The viewer uses localhost to isolate it from API cookies on 127.0.0.1. The dashboard checks the sending window, origin and nonce before issuing a one-use grant. The viewer detaches its opener and clears the image on freeze or disconnect.
- The Chrome and disposable PostgreSQL flow passed with forged handshake messages, early keyboard exit, decline, one approved read, navigation rejection and revocation. Reviewed the viewer at 390px and 1080px. The test build used a local font fixture. Workspace and fixture type checks passed, along with 98 web tests and 312 API tests with four opt-in skips.
- Only synthetic credentials and a simulated second factor were used. No live CAPTCHA, real portal or production gateway was enabled.

### TASK-023 — Loopback viewer transport (2026-12-25)

- Added approved browser-worker development dependencies ws and @types/ws. A temporary TLS listener now carries one-time attachment, input, binary images and freeze notifications. The portal remains offline. The harness supplies the grant and the relay still runs in process.
- Fixed a late attachment race. Cancellation can accept a forced exit only with matching destruction evidence and a cancelled reservation. A read still requires requested shutdown.
- All 168 worker tests passed, including five transport cases. Strict fixture and workspace type checks passed. The connected Chrome, Fastify and disposable PostgreSQL test passed decline, confirmed read, navigation and revocation using a local font fixture.

### TASK-023 — Bind grants to pending viewer connections (2026-12-25)

- Added expiring, single-attempt handles in the trusted test harness, grant digest storage and no-store grant responses. The pilot still uses an in-process bridge.
- Workspace and browser fixture type checks passed. API tests passed 312 cases with four opt-in skips. Fresh and upgraded PostgreSQL checks rejected closed connections, substitution and replay. The cookie-mode Chrome flow passed confirmation, decline, navigation and revocation using a local font fixture.

### TASK-023 — Independent pilot shutdown and restart recovery (2026-12-22)

- A separate test-only process owns Chromium. The controller checks assignment-specific exit evidence before releasing a slot. Forced shutdown cannot authorize a field commit. Startup recovery ends abandoned access without replaying a read.
- Four real Chromium checks passed for controller death, deadline, revocation and heartbeat loss. Disposable PostgreSQL checks covered abandoned interactive, frozen and reading states, stale evidence and repeated recovery. The cookie-mode browser flow passed confirmation, decline, navigation and revocation.
- Workspace and pilot type checks passed. Worker tests passed 163 cases and API tests passed 311 with four opt-in skips. Local Chromium exit evidence does not prove deployment sandbox destruction.

### TASK-023 — Confirmed private form read (2026-12-22)
- Added a one-time, versioned confirmation and a separate close-without-reading action for the owning browser login. The pilot pins the frozen document and accepts only a reviewed field descriptor. No form values, approval or submission job are created.
- The new read-state migration was rehearsed on disposable PostgreSQL only. After verified destruction, a transaction rechecks authorization, expiry, reservation, job, pause and field state, records the field, completes extraction, resolves the pause notification and returns the application to DRAFT.
- The Chrome harness exercised both buttons by keyboard, rejected stale or missing consent and same-URL document replacement, and confirmed zero portal application writes. A concurrent expiry test caught a stale timestamp check. The final conditional update now checks the stored deadline; fresh and upgrade tests passed with cancellation, logout, expiry, unexpected metadata, concurrent confirmation and failed teardown.
- Workspace types, 311 API tests (four opt-in skipped in that run), 163 worker tests and 98 web tests passed. The two opt-in database suites passed on each installation path. API, worker and default web builds passed, the latter after a Google Fonts retry. The cookie-mode test build used a local font fixture. This does not establish safe live portal access.

### TASK-023 — Durable reservations and isolated viewer connection (2026-12-22)
- Added a migration for one pilot slot, owner/login-bound reservations, ephemeral single-use grants, versioned transitions and explicit teardown acknowledgement. Public retry and abort lock the application and reject occupied reservations. Apply the new migration before deploying the updated public retry code.
- The [browser integration](../apps/browser-worker/test/reserved-viewer.ts) mounts the pilot routes only in the test API. A separate offline Chrome viewer displayed JPEG frames and relayed individual synthetic keystrokes through login and second factor. It cleared its image at the form and rejected further input. No application writes occurred.
- Verified repeated reservation requests, slot conflicts, public action exclusion, wrong origin, replay rejection, logout, expiry, cancellation and teardown fencing. Both PostgreSQL installation paths passed. Prisma validation, type checks, API and worker builds, 311 API tests and 163 worker tests passed. Four opt-in API tests were skipped in the general run; the migration runner separately exercised authentication and admission.
- No production gateway, shared migration, portal credentials or external submission. The cookie-mode browser build used the local font fixture.

### TASK-023 — Connected browser and API sessions (2026-12-22)
- Added a coordinated opt-in mode for session-bound JWTs, database-backed user and admin guards, rotating HTTP-only refresh cookies, and server logout. The web client keeps credentials out of local storage, serializes cookie changes and offers retry for unconfirmed logout.
- Verified with [real Chrome, Next.js, Fastify and disposable PostgreSQL](../apps/browser-worker/test/cookie-session.ts): registration, two-tab reload, logout, login, offline logout retry, session replacement, origin and transport checks, replay revocation and rejection of old access tokens. The cookie test build used a local font fixture after Google Fonts stalled.
- Workspace type checks, API build, 311 general API tests, 98 web tests and both database rehearsals passed. No live Google sign-in, production traffic or shared database changes.

### TASK-023 — Session and handoff admission backend (2026-12-22)
- Approved architecture implementation. Added transactional session issuance, hashed opaque refresh credentials, rotation, replay revocation, current logout and logout-all with epoch enforcement. No migration or deployment performed on shared data.
- Added a strict, transaction-scoped admission check for fresh login proof, explicit consent, owner, latest pause, active extraction, exact reviewed HTTPS target and a verified scholarship without fields, approval or submission. It does not allocate a browser or issue a grant.
- API type check and build passed. General API run: 311 passed, four opt-in tests skipped. The disposable migration runner then passed both the existing auth contract and the new admission test on fresh and upgraded PostgreSQL 16, including concurrent credential reuse and cross-owner denial.

### Submission, verification and startup checks (2026-12-22)
- TASK-034: All 163 browser-worker tests passed, including the local Chromium lifecycle, receipt checks, ambiguous outcomes and 14 offline handoff cases. No external application was submitted.
- TASK-035: Reproduced a disabled signing button after expiry with the API's actual eligibility rules. Recheck the review at expiry, retain drafts, and require fresh consent against the server-approved preview. The production web build and Chromium test passed, including blocked signing with unsaved edits.
- TASK-037: Checked mobile and desktop evidence wording with intercepted responses. Unreadable results warn that a familiar domain is insufficient and label scam phrases as unassessed. Added regression coverage to the existing built-client CI command.
- TASK-036: Both Dockerfile commands ran locally with isolated PostgreSQL 16 and Redis. Health reported a connected database and schema dumps matched before and after startup. Fresh and upgrade migration rehearsals passed repeat deployment, status, diff, constraints, cleanup, concurrency and Fastify authentication. No shared database was changed.
- Both production images built and passed the [isolated startup check](../infrastructure/scripts/check-api-startup.sh). A non-API image failed as expected. Test containers and networks were removed.
- Workspace type checks, 98 web tests and 311 API tests passed (three opt-in API suites skipped in the general run). All eight built-client scenarios passed on the final run. One earlier outage run observed two refresh attempts instead of one; the isolated rerun passed, and the intermittent failure remains unexplained. Hosted CI has not run.

### TASK-042Z — Built-client authentication checks in CI (2026-12-22)
- Added the production web build and a required five-minute browser test step to the existing verification job after Playwright installation. No deployment changes.
- Parsed the workflow, checked shell syntax and ordering, and ran the two commands from the workflow with CI enabled. The build and all five intercepted browser scenarios passed. A forced browser launch failure returned exit 1.
- Local verification used Node 24. The hosted Node 20 workflow has not run for these uncommitted changes.

### TASK-042Y — Built-client cross-tab regression suite (2026-12-22)
- Added the browser-worker test:web-auth command for the existing Next.js production build. It starts its own loopback server and tests two tabs using synthetic data and intercepted API calls.
- All five scenarios passed twice, including shared refresh, holder closure, outage recovery, lock timeout and the unlocked fallback. Strict TypeScript checking passed. An intentionally failed browser launch returned exit 1. Verified local server cleanup after successful and failed runs.
- The suite is opt-in. No runtime, server authentication or CI changes were made in this task.

### TASK-042X — Cross-tab JWT refresh (2026-12-22)
- Added exclusive refresh locking, a non-secret result revision and bounded lock and network waits. Existing waiters share renewal or outage results. Unsupported browsers retain per-tab behavior.
- All 98 web tests, type checking and the production build passed. In two Chrome tabs with intercepted API replies, simultaneous 401s used one refresh, a closed holder required a second attempt, an outage used one refresh, the unlocked fallback used two and a lock timeout sent none. No protected writes occurred.
- No cookie, server authentication or deployment changes. The recovery behavior assumes reusable refresh JWTs.

### TASK-042W — Web logout and account-change synchronization (2026-12-22)
- Added non-secret login revisions, sibling notifications, resume checks and stale request protection. The dashboard resets private page state on login replacement or logout. Public landing controls follow the shared identity.
- All 92 web tests, web type checking and the production build passed. Two-tab Chrome checks used intercepted responses with identical synthetic token values, both with BroadcastChannel and with the storage fallback. Observed zero refreshes and zero protected writes.
- No server or cookie changes. Cross-tab locking and atomic storage updates remain separate work.

### TASK-042V — Two-tab Chromium rehearsal (2026-12-22)
- Used offline Playwright tabs with intercepted requests to test Web Lock contention, JWT reuse, sequential HttpOnly cookie rotation, logout signals, interrupted holders and stale responses. Production code and credential handling were unchanged.
- Fixed fixture timing issues around concurrent renewal and pending storage markers. All 11 focused cases passed three consecutive runs. The full browser-worker suite passed 163 tests, the web suite passed 86 and strict fixture type checking passed.
- Results cover the isolated fixture. Real client integration and server revocation remain separate work.

### TASK-042U — Disconnected two-tab simulation (2026-12-22)
- Added a test-only model for simultaneous refresh, account changes, offline logout, interruption before and after dispatch, notification loss and unsupported browser features. Tested both reusable JWTs and proposed rotating cookies.
- All 86 web tests passed, including 36 two-tab scenarios. Web type checking passed. No production authentication, browser listeners or storage keys changed.
- The model uses explicit event ordering and synthetic state. Browser scheduling, cookie delivery and server revocation remain outside this rehearsal.

### TASK-042T — Cross-tab authentication design (2026-12-22)
- Documented shared locking, session-change signals, interruption recovery and unsupported browsers for the current JWT and proposed rotating cookie flows.
- Reproduced two simultaneous refreshes in two Chrome 157 tabs against simulated API responses. Verified sibling notifications and that closing the lock holder allowed the waiting tab to acquire the lock. Checked source assumptions and document links. These checks establish the current baseline only.
- No runtime, database or credential transport changes were made.

### TASK-042S — Refresh outage recovery (2026-12-22)
- Narrowed the API refresh error handler to JWT verification. A database connectivity error now reaches the existing 503 handler. The web client preserves local credentials on network failures, throttling, server errors and unusable refresh replies. A refresh 401 still clears them.
- The dashboard offers manual verification or sign-out. Failed refreshes do not replay writes. A simulated database outage and seven web cases reproduced the issue before implementation.
- All 50 web tests and 311 API tests passed with three opt-in API integrations skipped. API and web type checks and the web build passed. Chrome with simulated API responses verified keyboard recovery at 360 and 768 pixels and rejected credentials at 1280 pixels. No protected writes occurred.

### TASK-042R — Shared refresh within a tab (2026-12-22)
- Coordinated refresh by login generation and refresh value. Delayed GET rejections can reuse a renewed access token. A replacement login can refresh independently while an old request finishes.
- Seven regression tests failed before the change. All 43 web tests, type checking and the production build passed afterward. In Chrome with simulated API replies, two overlapping dashboard 401s triggered one refresh and two successful retries. The two-tab account-switch check triggered zero stale refreshes.
- Cross-tab refresh locking and the credential transport remain unchanged.

### TASK-042Q — Delayed web authentication responses (2026-12-22)
- Guarded refresh, request retries and profile caching with a local session generation and the original refresh value. Removed unconditional session clearing from the dashboard profile error handler.
- Seventeen new regression cases failed before implementation. All 36 web tests, type checking and the production build passed afterward. A two-tab Chrome check on the built dashboard used simulated API replies. Two delayed 401s from the old login caused zero refreshes and the new profile loaded.
- Current token storage remains unchanged. Another tab replacing an identical refresh value is indistinguishable with the current check.

### TASK-042P — Prevent automatic replay of web mutations (2026-12-22)
- The shared client sends writes once per call. A rejected write returns UNAUTHORIZED and removes only its matching access token. A later request can refresh independently. The storage and token contracts remain unchanged.
- Eight regression cases failed before the change. All 15 request-count tests passed afterward, including approval, submission, late 401, lost response, 403 and 503 cases. Web type checking and the production build passed. The web test script uses the existing workspace tsx installation.

### TASK-042O — Authentication cutover plan (2026-12-22)
- Mapped API guards, credential issuance, web storage and sign-out callers to the proposed cutover. Documented the release sequence, acceptance checks, recovery and outstanding decisions about browser transport, provider identity, operations and pending submissions.
- Checked 22 plan links against the repository and verified the storage keys, web callers, routes, guards, Compose configuration and schema. Corrected stale descriptions of session storage and refresh JWTs. No runtime or database changes.
- The current web client retries writes after a 401. The next proposed task addresses that behavior before transport changes.

### TASK-042N — CI session migration rehearsal (2026-12-22)
- Added a five-minute verification step after Prisma generation and validation. It runs the existing disposable database rehearsal independently of the CI service database.
- Parsed workflow YAML, checked step ordering and shell syntax, and executed the workflow command locally with CI enabled. Both database paths, rollback, four cleanup checks, 12 concurrency scenarios and both Fastify compatibility runs passed.
- A simulated deployment failure returned exit 42 through the step. Container inventory was unchanged after success and failure. Local verification used Node 24. The hosted Node 20 workflow has not run for this change.

### TASK-042M — Authentication response compatibility (2026-12-21)
- Tested registration, password login, refresh, account and profile JSON with real Prisma records and Fastify injection. Checked JWT claims, error cases and profile reads for the pre-migration account. The synthetic session epoch and verifier stayed private.
- Strict TypeScript checks passed. The default API suite passed 310 tests and skipped three opt-in integrations. The disposable runner separately passed the new integration on both database paths, plus migration, cleanup and concurrency checks. Authentication behavior remains unchanged.

### TASK-042L — Session retention and cleanup (2026-12-21)
- Verified the 500-session batch limit, expiry ordering, lock skipping, rollback and retry with 506 synthetic sessions and 1,012 credentials. Active and revoked sessions kept their credentials until the exact deadline. A later pass removed the skipped row after lock release.
- Strict TypeScript compilation and two full disposable rehearsals passed, including fresh installation, seeded upgrade, rollback and all 12 concurrency cases. The final fixture restricts deletions to its generated owners. No scheduled jobs or runtime changes were introduced.

### TASK-042K — Concurrent session transactions (2026-12-21)
- Verified 12 race scenarios with synthetic records, two competing transactions and a third connection observing lock dependencies and committed data. Covered duplicate refresh, logout, disablement, stale sign-in and expiry during a lock wait.
- Strict TypeScript compilation and two full disposable rehearsals passed. The final run also attempted refresh with the remaining credential and checked that account re-enablement cannot restore stale access. Runtime authentication and shared databases were unchanged.

### TASK-042J — Additive login session migration (2026-12-21)
- Added the user epoch and disablement fields, login sessions and refresh credentials. Preserved 0_init and added transactional SQL checks and a partial unique index.
- Verified fresh installation, seeded upgrade, repeat deployment, zero schema diff, generated client reads, 19 named constraint rejection cases per database, cascading deletion and rollback. The disposable runner also verified lock timeout and a failure before commit.
- Prisma validation and generation passed. All eight workspace type checks passed. The API suite passed 310 tests with two opt-in integrations skipped. No shared database, runtime authentication or viewer changes were made.

### TASK-042I — Login session migration plan (2026-12-21)
- Documented the proposed Prisma models, SQL constraints, retention, transaction ordering, upgrade checks and rollback boundaries. Added a disposable PostgreSQL 16 test plan covering fresh installs, existing accounts and concurrent clients.
- Validated the existing Prisma schema and checked links, migration baseline, package scripts and PostgreSQL version. The proposed schema and retention settings still require approval. No SQL was generated or applied.

### TASK-042H — Login session and revocation simulation (2026-12-21)
- Used synthetic identities and fake time to test device isolation, refresh rotation, late responses, account changes and authorization deadlines. The viewer model checks authority again before recording completion and enforces login expiry independently of the lease.
- Strict TypeScript checks passed for the three related suites. All 112 focused tests passed within the API run of 310 passed and two opt-in integration tests skipped.
- The simulation exercises ordered operations in memory. Database concurrency and browser credential handling remain unverified.

### TASK-042G — Login sessions and revocation design (2026-12-21)
- Proposed per-login records, rotating refresh credentials, access checks on protected routes, separate recent sign-in proof and revocation across browser profiles. Corrected the logout endpoint description in the architecture document.
- The proposal requires a coordinated cutover with one new sign-in, explicit schema and cookie transport approval, and a separate decision about pending submissions. No changes were made to deployed authentication, data or viewer access.
- Checked source assumptions against 11 files and validated the proposal links. These checks cover the design only.

### TASK-042F — Disconnected viewer simulation (2026-12-21)
- Tested socket and owner binding, single-use access, acknowledgment loss, message limits, freeze and revocation. The simulated viewer blocks input and frames at the 30-second lease deadline, including delayed renewal responses.
- Separated frozen-state authorization renewal from input and frame delivery. Heartbeats cannot restore the display or extend the two-minute inactivity limit.
- The API suite passed 282 tests, including 43 protocol and 41 lifecycle cases. Two opt-in integration tests were skipped. Focused strict TypeScript checking passed. No listener, production authentication, browser stream or persistent store was added.

### TASK-042E — Viewer transport and access controls (2026-12-21)
- Proposed a single-use grant bound to the pending connection, owner and sandbox assignment. Freeze stops input and frames before dashboard confirmation. Detected disconnection stops access locally. A silent partition has a proposed 30-second maximum authorization lease.
- Current token refresh does not establish recent sign-in and local logout cannot revoke a connected viewer. Require server-side session tracking and revocation before a live pilot.
- Verified proposal references, lifecycle timing and assumptions against seven source files. These are documentation checks. No transport, schema, authentication or deployment changes were made.

### TASK-042D — Disposable browser replacement (2026-12-21)
- Extended the existing Docker smoke test with a read-only Chromium container and temporary profile storage. Production Compose settings are unchanged.
- Verified graceful exit (0) and forced termination (137), controller disconnect, rejection of stale page handles, container removal and a new control path. Both replacements received HTTP 401 despite the fixture keeping old cookies valid. Browser storage and temporary marker checks passed.
- The full local script passed after a registry connectivity retry. Existing isolation, upload and interrupted preview checks passed too. No disposable containers, images, networks or volumes remained. Public HTTPS navigation was not enabled for this run.
- This test uses synthetic data and an offline browser context. It does not verify host memory erasure, provider logout or a live viewer.

### TASK-042C — Offline privacy and write checks (2026-12-21)
- Added six blocked-action cases and three privacy cases. No application writes reached the simulated provider. Synthetic markers stayed out of the checked console calls, errors, status and metadata. No prohibited capture calls were observed.
- The first blocked-action run revealed that a page can close before its context. The fixture now waits for context teardown before releasing the slot and revokes on unexpected closure.
- All 152 worker tests, 41 lifecycle tests and focused strict TypeScript checks passed. Production data stores, disk caches and viewer transport are outside this fixture. Live handoff remains disabled.

### TASK-042B — Authenticated context continuity (2026-12-21)
- Verified a two-step simulated login and a protected page in the same Chromium context. A second context had no access. After the original context closed, a fresh context still had no access.
- A confirmed read committed only the synthetic field identifier after closure. Declining, cancelling, replacing the document or adding an unexpected control ended without a commit. No application writes were observed.
- All 143 worker tests passed, including five new browser scenarios. All 41 lifecycle tests and the focused strict TypeScript check passed. No real credentials, live portal, production viewer or persistent database were used by the new tests.

### TASK-042A — Local handoff lifecycle (2026-12-21)
- Added a test-only TypeScript model and synthetic candidates. Covered eligibility, ownership, idempotent reservation, grant replay, one viewer, input freeze, confirmation, expiry, revocation, late results and slot quarantine.
- All 41 lifecycle tests passed. The API suite passed 239 tests including those 41. Two opt-in integration tests were skipped. Strict TypeScript checking of the test and model passed separately.
- Race checks exercise competing calls and both serial orders in one process. No browser, production route, storage adapter or distributed locking was added. The test assumes trusted supervisor events.

### TASK-042 — Interactive handoff design (2026-12-21)
- Proposed a dedicated disposable browser, one student viewer, explicit confirmation and metadata-only extraction. Retain manual completion and keep submission entirely separate.
- Checked eight design references and compared assumptions against five source files. A structural check found one ordered success path, a cancellation or failure exit from every live state and no terminal restart.
- Design verification only. No runtime implementation, credential handling, migration, dependencies or production changes were approved or applied.

### TASK-041 — Portal challenge recovery (2026-12-21)
- The old resume endpoint marked a closed session as running. It now requires explicit confirmation and consumes only a current, owned extraction pause. A new job returns the application to PREPARING. Lost dispatch acknowledgements use TASK-040 recovery. Cancellation returns a paused extraction to DRAFT.
- Notifications open review. The student can open the provider separately or request another public check. A private login, CAPTCHA result or one-time code cannot transfer to the new context. This corrects earlier descriptions of live handoff.
- Workspace type checks, 198 API tests and 138 worker tests passed. The separately enabled PostgreSQL and Redis recovery test verified two concurrent requests produced one queue entry. Playwright used fixture API responses at 390 and 1280 pixels and verified keyboard activation and progress. Font downloads timed out, so visual checks used fallback fonts.

### TASK-038B — Controller recovery across a browser restart (2026-12-21)
- Extended the CI browser smoke script with a disposable PostgreSQL database and the production preview handler. The host stops Chromium during navigation. The controller stays running.
- Verified the interrupted job failed once, its session recorded an error, the application returned to review and the answer remained unchanged. An offline connection attempt failed without launching a local browser. After restart a new preview succeeded with the same controller. No submission job or approval was created.
- The Docker smoke test and all 138 worker tests passed. The test invokes the handler directly with an intercepted fixture page and in-memory screenshot storage. Queue delivery and vault persistence are outside this check. No production logic change was needed.

### TASK-038C — Docker browser isolation verified locally (2026-12-21)
- Applied a Chromium-only seccomp profile based on Moby's default. The browser runs as a non-root user with sandboxing enabled, Docker capabilities dropped and no new privileges.
- Excluded nested environment files after finding a database environment file in a local controller image. Removed the affected image and cache entries and verified the clean image.
- All 48 focused worker tests passed. The full Compose check passed with PUBLIC_SMOKE=1 on Docker Engine 29.10.2. Chromium had no default IPv4 route. The proxy denied restricted HTTP and CONNECT destinations. Browser navigation to internal, loopback and metadata addresses was blocked. The remote fixture upload and screenshot succeeded.
- Each denied navigation now uses a separate tab to avoid error-page races. An initial public request returned an empty response during intermittent DNS delays. Follow-up browser requests to example.com and example.org returned HTTP 200, and a fresh full test passed. No student data or scholarship forms were used.

### TASK-040 — Recover interrupted automation jobs (2026-12-20)
- Added bounded worker heartbeats and API recovery on startup and every 30 seconds. Reuse the existing database timestamps and attempt counts without a migration.
- Concurrent recovery scans created a single replacement preview. The old worker lost its claim. Stale orphan sessions closed with an error, while fresh jobs and user pauses remained untouched.
- Recovery never dispatches submissions. It clears consent and returns confirmed pre-click interruptions to review. A possible click or missing evidence requires manual verification.
- Workspace type checks, API and worker builds, 197 API tests, 138 worker tests and both separately enabled integration tests passed. The built API recovered an orphaned application on startup and shut down cleanly. No live scholarship application was submitted.

### TASK-039D — Verify the approved form in a fresh session (2026-12-20)
- Consent records the preview job ID shown to the student. The worker binds the private preview key to a SHA-256 digest of saved answers, document bytes, portal controls and destination. Existing previews without this digest must be regenerated. No schema migration was required.
- Preview and submission use the same offline filling path. The worker checks values read back from the page, the exact document bytes and the single submit control. The final browser check rejects replaced controls, expired consent and changed values. After a possible click, an uncertain result requires manual verification.
- Submission dispatch now uses the database job ID in BullMQ. Only a queued job may start. A failed enqueue cancels an unclaimed job and clears consent. Redelivery cannot reopen a completed job.
- Passed 197 API tests, 135 worker tests, workspace type checks and all three app builds. The separate integration test used disposable PostgreSQL, Redis, private object storage and an intercepted Chromium fixture. It exercised changed answers, stale preview IDs, substituted file content, changed questions, queue failure, replay prevention and one explicitly approved local receipt. The test passed actual queue payloads to the worker handler directly.
- Browser checks used fixture API responses at 390 and 1280 pixels. Signing sent the displayed preview ID and no submission request. The separate submission action sent one request.
- Support is intentionally conservative. Forms with multiple submit controls, cross-origin actions, changing hidden fields or changing form text may require manual completion. A hard crash during an active job still needs reconciliation.

### TASK-039C — Private form preview (2026-12-20)
- Added authenticated preview dispatch and queue progress. The worker claims a single owned job, validates the destination, disconnects browser networking before filling and disables draft saving and pagination. A failed preview returns to review. Edited answers invalidate previous previews.
- The worker stores a JPEG in private object storage. The API retrieves it for the owner and marks review responses private and non-cacheable. Extracted applications need a current preview before signing.
- Passed 197 API tests, 124 worker tests and a separately enabled integration test with disposable PostgreSQL, Redis, S3-compatible storage and a Chromium fixture. The test reads real BullMQ payloads and calls the worker handler directly. It checks duplicate starts, authorization, queue failure, matching, missing answers, preview generation and invalidation without submission.
- The previously blocked TASK-039A and TASK-039B checks ran locally. Playwright exercised the production web build with fixture API responses at 390 and 1280 pixels, including keyboard activation, unsaved edits, extraction, matching, failure and the stored preview. Manual action was also checked at 768 pixels.
- Workspace type checks, API, worker and web builds, Compose configuration and CI YAML parsing passed. Reapplying migrations on the disposable database produced no schema difference.
- Remaining limits include portal redirects, wizard navigation, login challenges and recovery of interrupted active jobs. The isolated preview never becomes a saved portal draft.

### TASK-039B — Profile matching and missing answers (2026-12-20)
- The API checks completed extractions on startup and after each five-second delay. Local rules use the student's profile and vault metadata. External AI matching still requires an explicit request.
- Rematching preserves edited answers, resolved questions and essay drafts. Ambiguous uploads, incompatible options and unconfirmed required answers need student input. Applications awaiting approval or submission cannot be rematched.
- The review page shows matching progress. All 197 local API tests passed, as did workspace type checks and API and web production builds. The extended PostgreSQL, Redis and Chromium test was skipped locally. Visual review remains pending.

### TASK-039A — Application form extraction (2026-12-20)
- Added serializable reservation, duplicate start handling and conditional recovery from queue failures. Existing populated drafts remain untouched. No schema change was needed.
- The worker checks ownership and the stored destination before inspection. It saves field definitions without portal defaults, filling or submission. The review page checks progress for one minute and offers manual refresh.
- All 191 local API tests and 98 focused worker tests passed. Workspace type checks and API, worker and web builds passed. Two Chromium tests were blocked at launch by a denied socket operation. The new CI test uses disposable PostgreSQL and Redis and passes the queued payload to the worker handler with a Playwright fixture. It was skipped locally.
- A process crash between database commit and Redis publication can leave an application preparing. Recovery for interrupted dispatch and active jobs remains open.

### TASK-038C — Browser outbound restrictions (2026-12-20)
- Removed the browser's direct outbound bridge. Both Chromium networks are internal with isolated gateways. Added a separate Node proxy using built-in modules and the existing worker address policy. Proxy and browser receive no application credentials.
- The proxy forwards HTTP on 80/8080 and tunnels HTTPS on 443/8443 to validated numeric addresses. DNS errors and mixed private/public results are denied. Chromium is configured to use the proxy and disable QUIC and non-proxied WebRTC UDP.
- The worker build, all eight workspace type checks, targeted test compilation, 92 tests across seven worker suites and resolved Compose configuration checks passed. In-memory streams exercised the Node HTTP parser. No real portal or student document was used.
- Added a CI smoke job for the container network and private Playwright connection. Docker socket access was denied locally. Live isolation, browser sandbox compatibility and public HTTPS navigation remain unverified.

### TASK-038B — Separate Chromium runtime (2026-12-20)
- Split the production worker image into a Node controller and a sandboxed Playwright server built with the same locked client version. Removed host IPC. The server binds to the private control alias. No application credentials, mounts or host ports are configured for Chromium.
- Fixed the compiled controller entry point. It checks the browser connection before starting BullMQ and reconnects after a disconnect. If a context cannot be created, the job fails and the matching unattempted submission can return to review.
- The worker build, eight workspace type checks, targeted test compilation, 66 focused tests and Compose topology checks passed. The browser package loaded independently, and compiled controller startup failed closed with the private endpoint unavailable.
- Docker denied access to its daemon. The image builds, sandbox startup and remote upload and screenshot smoke test remain unverified. The private link relies on network membership. See the browser checks in docs/DEPLOYMENT.md.

### TASK-038A — Worker request and document protections (2026-12-20)
- Added initial navigation checks, IPv4 and IPv6 destination checks, and validation of all returned DNS addresses. Disabled service workers and WebSockets. Sites that depend on these features may need manual handling.
- Removed stored URL downloads. Production document attachments require an owned application, matching document owner and vault key, and a complete S3 response within the shared size limit and worker timeout. Legacy URL-only documents require vault storage.
- Worker build, eight workspace type checks, dedicated test type checks and 60 focused tests passed. DNS, storage, database and browser interactions used controlled fixtures. Three browser-pool tests stopped at Chrome launch because the environment denied a socket operation.
- Network enforcement remains outstanding. Playwright request filtering cannot guarantee the address Chromium connects to or cover every redirect.

### TASK-037 — Current scholarship page evidence (2026-12-20)
- Both verification paths inspect the current destination. The signed-in path no longer treats a saved summary as page content. A failed recheck cannot clear an existing suspicious verdict. URL policy rejections remain errors.
- Recognized domains still require readable text describing an award and relevant terms. These English-language rules can leave legitimate listings uncertain. They do not independently confirm a sponsor. AI cannot promote an unreadable or unrecognized page.
- The landing page distinguishes unavailable scans from scans with no detected warnings. Existing records are updated when checked again. No bulk recheck was run.
- Eight workspace type checks, 63 tests across four API suites and git diff checks passed. Fixtures simulated site responses, AI and database operations. Chromium rendering remains unverified.

### TASK-036 — Database startup protection (2026-12-20)
- Removed startup schema pushes from both API Dockerfiles. Both use Node with the existing tsx loader for TypeScript workspace packages.
- Generated the PostgreSQL baseline from the unchanged schema offline. Added explicit release commands, existing database adoption guidance and CI checks for repeat deployment and schema drift.
- Prisma validation, offline SQL regeneration and comparison, CI startup guards, Compose configuration, API compilation and Fastify readiness passed. No database was changed. Docker socket access was denied and local PostgreSQL server binaries were unavailable. CI migration tests and image startup remain unverified.

### TASK-035 — Approval expiration (2026-12-20)
- Adopted a shared ten-minute validity window. Approval requests require consentConfirmed set to true and a trimmed signature of at least three characters. Submit requests require confirmed set to true. The web client sends all three.
- The API rejects old approvals before creating a job. The worker checks the queued timestamp against the current application and limits the click wait to the remaining time. Expiry before a click returns the matching pending application to review. An uncertain click still requires manual action.
- The review page displays local expiry time and requests a new signature after expiration.
- All eight workspace type checks, 25 API tests and 26 worker tests passed. Browser rendering and real queue/database integration remain unverified.

### TASK-034 — Reliable submission confirmation (2026-12-20)
- The worker requires a newly visible English acceptance message and a new labeled reference containing a digit, observed twice. Other receipt formats require manual review.
- The worker saves the screenshot before recording success and preserves consent notes. An uncertain click, validation failure, timeout or proof failure requires manual review and clears reusable approval. The same job cannot claim a second click.
- All eight workspace type checks passed. 15 simulated worker tests, 4 approval guard tests and 9 API submission tests passed. The API and worker tests use database doubles.
- Chrome and cached Chromium failed to launch due to restricted socket operations. The lifecycle test and three existing browser worker tests could not exercise their pages. No external application was submitted.

### TASK-033: Production Containerization & CI/CD Setup
- **Completed On**: 2026-11-26
- **What Was Done**:
  - Created `.dockerignore` and multi-stage non-root production Dockerfiles (`apps/api/Dockerfile`, `apps/web/Dockerfile`, `apps/browser-worker/Dockerfile`) with healthchecks and Prisma client generation.
  - Created `docker-compose.prod.yml` orchestrating `postgres`, `redis`, `minio`, `api`, `browser-worker` (2GB/2vCPU cap + `ipc: host`), and `web` across isolated `scholaris-internal` and `scholaris-edge` Docker networks.
  - Added `.github/workflows/ci.yml` automating `prisma validate`, `pnpm -r check-types`, Playwright Chromium setup, `pnpm test`, production builds (`api`, `browser-worker`, `web`), and Next.js linting on `push`/`pull_request` to `main`.
  - Documented production secrets, SSL database setup, `prisma migrate deploy`, reverse proxy TLS, and SSRF/submission guardrails in `docs/DEPLOYMENT.md`.
- **Verification Results**:
  - `pnpm --filter @scholaris/database db:validate` passed (`schema.prisma` valid).
  - `pnpm -r check-types` passed with **0 errors across all 9 packages**.
  - `pnpm test` passed with **196/196 tests green** (156 API + 9 AI + 31 Browser Worker).
  - `pnpm --filter @scholaris/api build`, `pnpm --filter @scholaris/browser-worker build`, and `pnpm --filter @scholaris/web build` all compiled cleanly.

### TASK-032: Security & Privacy Audit
- **Completed On**: 2026-11-25
- **What Was Done**:
  - Audited `DocumentService`, `ProfileService`, `ApplicationService`, `ssrf-validator.ts`, `network-firewall.ts`, `FieldMatcherService`, and `EssayDrafterService`.
  - Authored `apps/api/test/security-audit.test.ts` covering 4 penetration/audit scenarios:
    1. Cross-user document download, deletion, and S3 key prefix spoofing (`documents/${victimUserId}/...`) blocked (`403 Forbidden` / `404 Not Found` scoped by `userId`).
    2. Cross-user profile education deletion and application review/approval blocked (`403` / `404`).
    3. SSRF payloads targeting `127.0.0.1`, `localhost`, `169.254.169.254`, `10.0.0.1`, `172.16.0.12`, `192.168.1.1`, `::1`, `file:///etc/passwd`, and `ftp://` blocked by `validateUrlForSSRF` (`SSRFProtectionError`) and rejected by `POST /api/v1/scholarships/analyze` (`400`).
    4. AI prompt audit verifying `passportNumberEncrypted` and sensitive credentials are never serialized into `FieldMatcherService` or `EssayDrafterService` prompts.
- **Verification Results**:
  - `pnpm -r check-types` passed with **0 errors across all 9 packages**.
  - `pnpm test` passed with **196/196 tests green** (156 API + 9 AI + 31 Browser Worker).

### TASK-031: Comprehensive Integration & E2E Testing Suite
- **Completed On**: 2026-11-25
- **What Was Done**:
  - Created `apps/browser-worker/test/e2e-lifecycle.test.ts`:
    - Controlled mock scholarship portal HTML with `text`, `email`, `date`, `<select>`, `radio`, `checkbox`, `<textarea>`, `<input type="file">`, draft button, and confirmation banner (`SCH-2026-E2E`).
    - Verified `FormDetectorService.detectFormFields`, `FormFiller` + `FileUploader` PDF attachment, `filled` screenshot capture, `SubmissionGuard.assertCanExecuteAction` blocking unapproved submission, and approved submission confirmation + `submission-proof` screenshot capture.
  - Created `apps/api/test/e2e-application-lifecycle.test.ts`:
    - Verified full REST lifecycle: `POST /applications` -> `GET /review` (blocked) -> `PUT /missing-info/:infoId` -> `GET /review` (`canAuthorizeSubmission: true`) -> `POST /submit` (403 blocked before approval) -> `POST /approve` -> `POST /submit` -> `GET /submission-status` & `GET /applications`.
- **Verification Results**:
  - `pnpm -r check-types` passed with **0 errors across all 9 packages**.
  - `pnpm test` passed with **192/192 tests green** (152 API + 9 AI + 31 Browser Worker).

### TASK-030: Administrative Monitoring & System Metrics
- **Completed On**: 2026-11-25
- **What Was Done**:
  - Added `server.requireAdmin` role guard in `apps/api/src/plugins/auth.ts` verifying JWT and enforcing `request.user.role === 'ADMIN'`.
  - Added `AdminSystemMetricsDTO`, `AdminAuditLogDTO`, and `AdminAuditLogPageDTO` in `packages/types/src/index.ts`.
  - Implemented `AdminService`, `AdminController`, and `adminRoutes` (`apps/api/src/modules/admin/`) registered in `apps/api/src/app.ts`:
    - `GET /api/v1/admin/metrics`: Aggregates `AutomationJob` queue counts (`QUEUED`, `ACTIVE`, `COMPLETED`, `FAILED`), recent failed jobs, active/paused `BrowserSession` counts, and `AIRequest` metrics (total tokens, cost, average latency, fallback rate, failure rate, and per-provider breakdown).
    - `GET /api/v1/admin/audit-logs`: Paginated `AuditLog` explorer with filtering by `userId`, `action`, and `entityType`.
  - Built Admin Console UI (`apps/web/app/(dashboard)/admin/page.tsx`) with conditional `Admin Monitor` nav link in `apps/web/app/(dashboard)/layout.tsx` and typed client methods in `apps/web/lib/api.ts`.
  - Authored `apps/api/test/admin.test.ts` (4 tests verifying 401 unauthenticated block, 403 non-admin block, metrics aggregation, and audit log filtering).
- **Verification Results**:
  - `pnpm -r check-types` passed with **0 errors across all 9 packages**.
  - `pnpm test` passed with **190/190 tests green** (151 API + 9 AI + 30 Browser Worker).
  - `pnpm --filter @scholaris/web build` compiled cleanly (`✓ Generating static pages (11/11)`).

### TASK-029: Student Application Tracking Dashboard
- **Completed On**: 2026-11-25
- **What Was Done**:
  - Enhanced Shared Types & API Endpoint (`packages/types/src/index.ts`, `apps/api/src/modules/applications/application.service.ts`, `apps/web/lib/api.ts`):
    - Added `ApplicationDashboardItemDTO` with `scholarship` (`fundingType`, `deadline`, `verificationStatus`), `_count`, `unresolvedMissingCount`, and `completionPercentage`.
    - Updated `ApplicationService.listApplications` to compute `unresolvedMissingCount` and `completionPercentage` (returning `100` for `SUBMITTED` applications).
  - Built Student Application Tracking Dashboard UI (`apps/web/`):
    - `apps/web/app/(dashboard)/applications/page.tsx`: Main `/applications` tracking dashboard with refresh/new-application actions, error recovery banner, KPI strip, and responsive 12-column grid.
    - `apps/web/components/applications/dashboard-kpi-cards.tsx`: 4 interactive KPI cards (`Total Applications`, `Under Review / Input`, `Awaiting Approval`, `Submitted`) with proportional progress bars and click-to-filter support.
    - `apps/web/components/applications/applications-table.tsx`: Searchable, sortable (`completion`, `deadline`, `updatedAt`), status-tabbed table with verification tags, completion bars, deadline countdown badges, empty state, and smart action links (`Continue`, `Review & Sign`, `View Receipt`).
    - `apps/web/components/applications/deadlines-widget.tsx`: Chronological upcoming deadlines list with urgency badges (`<= 7d` amber) and quick "Verify New Scholarship" CTA card.
    - `apps/web/components/applications/application-status-badge.tsx`: Semantic status pills covering all 9 `ApplicationStatus` variants.
  - Authored automated test suite (`apps/api/test/application-dashboard.test.ts`):
    - Verified 401 rejection on unauthenticated requests, accurate completion/unresolved metrics, and strict tenant isolation.
- **Verification Results**:
  - `pnpm -r check-types` passed with **0 errors across all 9 packages**.
  - `pnpm test` passed with **186/186 tests green** (147 API + 9 AI + 30 Browser Worker).
  - `pnpm --filter @scholaris/web build` compiled cleanly (`✓ Generating static pages (10/10)`).

### TASK-028: Explicit User Authorization & Submission Execution
- **Completed On**: 2026-11-24
- **What Was Done**:
  - Implemented Mandatory Authorization Gate & Submission Execution Service (`apps/api/src/modules/applications/`):
    - `POST /api/v1/applications/:id/approve`: Validates that 100% of mandatory requirements are resolved (`unresolvedCount === 0`); records electronic student signature, verifiable cryptographic consent hash, and UTC timestamp (`userApprovedAt`); transitions `Application.status` to `AWAITING_APPROVAL`.
    - `POST /api/v1/applications/:id/submit`: Strictly enforces the **Mandatory Submission Invariant** (`userApprovedAt != null`, returning 403 `FORBIDDEN` otherwise); blocks suspicious scholarship submissions; creates `AutomationJob` (`type: 'SUBMIT_APPLICATION'`, `status: 'QUEUED'`); transitions `Application.status` to `SUBMITTING`; and dispatches job to BullMQ `automationQueue`.
    - `GET /api/v1/applications/:id/submission-status`: Returns live `SubmissionStatusDTO` with status, `userApprovedAt`, `submittedAt`, `submissionProofUrl`, parsed `confirmationCode`, and automation job execution logs.
  - Implemented Playwright Worker Submission Pipeline (`apps/browser-worker/src/queue/automation.worker.ts`):
    - Enforced `SubmissionGuard.assertCanExecuteAction('SUBMIT', ...)` guaranteeing student consent is verified before clicking submit buttons.
    - Located final submit buttons via multi-strategy matching (`button[type="submit"]`, `input[type="submit"]`, role button with submit label text).
    - Executed final submit action with DOM verification waiting for confirmation elements (`alert-success`, `confirmation`, `reference`, `thank you`).
    - Captured high-resolution confirmation screenshot tagged `submission-proof` and uploaded to MinIO/S3 object storage.
    - Extracted confirmation reference code and updated `Application` status to `SUBMITTED`, `submittedAt`, and `submissionProofUrl`.
  - Built Frontend UI Components & Authorization Flows (`apps/web/`):
    - `AuthorizationModal` (`components/applications/authorization-modal.tsx`): Built according to `impeccable` and `ui-ux-pro-max` craft standards; accessible dialog with focus management; dual explicit consent checkboxes (accuracy/authorship and explicit transmission permission); legal irreversible action notice; full legal name electronic signature input; and disabled button state until conditions are met.
    - `SubmissionProgressModal` (`components/applications/submission-progress-modal.tsx`): Real-time polling of submission status; 4-step vertical execution stepper (Authorization Gate Passed -> Browser Navigating -> Executing Final Submission -> Capturing Proof); live elapsed timer; official receipt card with confirmation code (one-click copy); submission timestamp; full resolution proof thumbnail viewer; and `.txt` submission receipt export.
    - Wired modals into `/applications/[id]/review` review page and updated `SubmissionChecklistBanner` to handle `SUBMITTED` state with receipt view action.
  - Authored automated test suite (`apps/api/test/application-submission.test.ts`) covering 9 test scenarios:
    1. Blocks approval with 400 `UNRESOLVED_REQUIREMENTS` when unresolved items exist.
    2. Successfully approves application and records digital consent when all items resolved.
    3. Rejects approval with 400 when signature is shorter than 3 characters.
    4. Rejects approval with 403 for unauthorized users (tenant isolation).
    5. Mandatory Submission Rule: Strictly blocks submission with 403 Forbidden if unapproved (`userApprovedAt == null`).
    6. Rejects submission with 400 `SCHOLARSHIP_SUSPICIOUS` if scholarship is flagged suspicious.
    7. Successfully enqueues `SUBMIT_APPLICATION` job and transitions status to `SUBMITTING` when approved.
    8. Returns live submission status with proof screenshot URL and confirmation code.
    9. Enforces tenant isolation on submission status endpoint.
- **Verification Results**:
  - `pnpm --filter @scholaris/api test test/application-submission.test.ts` passed with **9/9 tests green**.
  - `pnpm test` passed with **184/184 tests green** across monorepo (145 API + 9 AI + 30 Worker).
  - `pnpm -r check-types` passed with **0 errors across all 9 packages**.
  - `pnpm --filter @scholaris/web build` passed cleanly with **11/11 routes** compiling and prerendering.

### TASK-027: Pre-Submission Application Review Interface
- **Completed On**: 2026-11-24
- **What Was Done**:
  - Implemented Application Review Backend Endpoints & Service Logic (`apps/api/src/modules/applications/`):
    - `GET /api/v1/applications/:id/review`: Aggregates scholarship metadata, page/section-grouped fields, mapped values with confidence scores, attached documents from `ApplicationDocument`, unresolved missing prompts, latest browser screenshot, and summary statistics (`totalFieldsCount`, `filledFieldsCount`, `unresolvedCount`, `completionPercentage`, `canAuthorizeSubmission`).
    - Enforced submission gating invariant: `canAuthorizeSubmission` is strictly `false` if any mandatory item is unresolved or status is not `READY_FOR_REVIEW`.
    - Enhanced `getApplication` to include `applicationDocuments` with `document` and latest `browserSessions`.
  - Built Frontend UI Components & Interactive Review Workspace (`apps/web/`):
    - `SubmissionChecklistBanner` (`components/applications/submission-checklist-banner.tsx`): Prominent amber/green validation banner showing unresolved item counts, progress percentage, and CTA buttons.
    - `ReviewFieldRow` (`components/applications/review-field-row.tsx`): Field row showing label, required marker, source badges (`PROFILE`, `DOCUMENT`, `USER_INPUT`, `AI_DRAFT`), match confidence, expandable long essay previews, and in-place inline editing with immediate save.
    - `ReviewDocumentsList` (`components/applications/review-documents-list.tsx`): Attached documents grid with file sizes, categories, and presigned preview/download links.
    - `PortalPreviewModal` (`components/applications/portal-preview-modal.tsx`): Zoomable modal inspecting external scholarship form screenshots captured during automated filling.
    - Pre-Submission Review Page (`app/(dashboard)/applications/[id]/review/page.tsx`): Complete review dashboard with section accordions, sticky summary sidebar, live snapshot thumbnail, and Mandatory Submission Rule reminders.
    - Linked "Review & Finalize" CTA button from application workspace page (`/applications/[id]`).
    - Added typed client methods `getApplicationReview` and `getDocumentDownloadUrl` in `apps/web/lib/api.ts`.
  - Authored automated test suite (`apps/api/test/application-review.test.ts`) covering 4 scenarios:
    1. Complete review data retrieval with sections, documents, and screenshot URL.
    2. Real-time in-place field mapping edits via `PATCH`.
    3. `canAuthorizeSubmission` enablement on 100% resolution.
    4. Strict tenant isolation preventing access to other students' applications.
- **Verification Results**:
  - `pnpm --filter @scholaris/api test test/application-review.test.ts` passed with **4/4 tests green**.
  - `pnpm test` passed with **175/175 tests green** across monorepo (136 API + 9 AI + 30 Worker).
  - `pnpm -r check-types` passed with **0 errors across all 9 packages**.
  - `pnpm --filter @scholaris/web build` passed cleanly with **11/11 routes** compiling and prerendering.

### TASK-026: Automated Form Field Filling & Document Attachment
- **Completed On**: 2026-11-24
- **What Was Done**:
  - Implemented `FormFiller` (`apps/browser-worker/src/automation/form-filler.ts`):
    - Multi-strategy element resolution (IDs, names, ARIA labels, semantic `<label>` text, and placeholders).
    - Natural interaction simulation: keystroke timing, element focus, reactive DOM event dispatching (`input`, `change`, `blur`) for modern reactive frameworks (React, Vue, Angular).
    - Textarea support for lengthy essays and personal statements.
    - `<select>` dropdown option matching (value, text, substring, case-insensitive).
    - `<input type="radio">` group resolution and selection.
    - `<input type="checkbox">` boolean toggling.
    - Multi-page wizard navigation (`Next`, `Continue`) with safety assertion to prevent triggering submission.
    - Draft preservation: detects and triggers safe `Save Draft` / `Save Progress` actions.
    - Anti-Hallucination & Security Invariants: refuses to interact with password fields (`type="password"`), skips empty/unconfirmed values, and guarantees `stoppedShortOfSubmission: true`.
  - Implemented `FileUploader` (`apps/browser-worker/src/automation/file-uploader.ts`):
    - Connects to MinIO/S3 object storage via `@aws-sdk/client-s3` with fallback to presigned/direct URLs.
    - Resolves target `<input type="file">` by selector, fieldKey, or semantic label.
    - Attaches document binary buffer using Playwright `setInputFiles` with accurate filename and MIME type.
    - Dispatches DOM events and cleans up buffers to prevent memory leaks in worker workers.
  - Enhanced Browser Automation Worker (`apps/browser-worker/src/queue/automation.worker.ts`):
    - Handled `FILL_FORM` BullMQ job type: loads `Application` with `fieldMappings`, `fields`, and `applicationDocuments` from PostgreSQL.
    - Executes `FormFiller.fillForm()` and records filled vs detected field statistics.
    - Captures high-resolution filled screenshot tagged `filled` via `ScreenshotService`.
    - Auto-transitions `Application.status` to `READY_FOR_REVIEW` for student verification.
  - Authored automated test suite (`apps/browser-worker/test/form-filler.test.ts`) covering 6 comprehensive test scenarios:
    1. Accurate filling of text, textarea, and date fields with event dispatching.
    2. Dropdown selection, radio button toggling, and checkbox setting.
    3. Document attachment to file inputs via `FileUploader`.
    4. Mandatory Submission Rule enforcement & draft saving.
    5. Refusal to fill password/credential fields.
    6. Full BullMQ worker integration with mock Prisma store, screenshot tagging, and status transition.
- **Verification Results**:
  - `pnpm --filter @scholaris/browser-worker test` passed with **30/30 tests green** (all 6 new tests passed).
  - `pnpm test` passed with **171/171 tests green** across monorepo (132 API + 9 AI + 30 Worker).
  - `pnpm -r check-types` passed with **0 errors across all 9 packages**.
  - `pnpm --filter @scholaris/web build` passed cleanly with **10/10 routes** compiling and prerendering.

### TASK-025: Missing Information & AI Essay Drafting Assistant
- **Completed On**: 2026-11-24
- **What Was Done**:
  - Implemented `EssayDrafterService` (`apps/api/src/modules/applications/essay-drafter.service.ts`):
    - Grounded AI essay/motivation letter generation via `@scholaris/ai` (`AIAuditService` with `taskType: 'ESSAY_DRAFT'`).
    - Grounding Invariant: Prompts and extracts strictly from verified student background (education, experiences, achievements, skills, GPA, degrees, honors).
    - Mandatory Student Review Invariant: AI drafts are tagged with `sourceType: 'AI_DRAFT'`, `requiresUserReview: true`, and never automatically finalized without explicit student review and edit.
    - Word count compliance validation against target word limits with structured highlights and suggested edit pointers.
    - Full AI token auditing (`totalTokens`, latency, model name, and cost estimates).
  - Enhanced `ApplicationService` and Controller (`apps/api/src/modules/applications/`):
    - `GET /api/v1/applications/:id/missing-info`: Gathers unresolved items (`FIELD_VALUE`, `DOCUMENT_UPLOAD`, `ESSAY_RESPONSE`) along with vault document choices for instant document selection.
    - `PUT /api/v1/applications/:id/missing-info/:infoId`: Resolves a single missing information item with manual input or document attachment.
    - `PUT /api/v1/applications/:id/missing-info`: Bulk resolves missing items, updates corresponding `FieldMapping` records, and transitions `Application.status` to `READY_FOR_REVIEW` when all items are satisfied.
    - `POST /api/v1/applications/:id/draft-essay`: Generates tailored essay drafts with prompt-specific constraints.
  - Implemented Frontend UI Components & Application Workspace:
    - `MissingInfoCard` (`apps/web/components/applications/missing-info-card.tsx`): Prominent amber banner (`⚠️ AI-Generated Draft — Student Review & Edit Required`), word count tracker against limit, editable textarea, document vault picker for uploads, and one-click resolution.
    - `FieldMappingsTable` (`apps/web/components/applications/field-mappings-table.tsx`): Detailed mapping breakdown showing label, matched value, source badge (`PROFILE`, `DOCUMENT`, `USER_INPUT`, `AI_DRAFT`), confidence bar, and inline edit modal.
    - Application Workspace (`apps/web/app/(dashboard)/applications/[id]/page.tsx`): Status banner, progress bar, action buttons (Match Fields, View Form), missing info card list, and field mappings table.
    - Typed API client additions in `apps/web/lib/api.ts`.
  - Authored automated test suite (`apps/api/test/essay-drafter.test.ts`) covering 5 test scenarios:
    1. Grounded essay draft generation with student profile context and review invariant flags.
    2. Missing information retrieval with document vault options.
    3. Missing information resolution (text field, document attachment, essay response).
    4. Transition to `READY_FOR_REVIEW` upon bulk resolution.
    5. Tenant isolation and authorization checks.
- **Verification Results**:
  - `pnpm --filter @scholaris/api test test/essay-drafter.test.ts` passed with **5/5 tests green**.
  - `pnpm test` passed with **165/165 tests green** across monorepo (132 API + 9 AI + 24 Worker).
  - `pnpm -r check-types` passed with **0 errors across all 9 packages**.
  - `pnpm --filter @scholaris/web build` passed cleanly with **10/10 routes** compiling and prerendering.

### TASK-024: AI Semantic Field Matching Engine
- **Completed On**: 2026-11-24
- **What Was Done**:
  - Implemented `FieldMatcherService` (`apps/api/src/modules/applications/field-matcher.service.ts`):
    - Hybrid deterministic and AI semantic matching engine comparing detected scholarship form fields against student profile data and document vault.
    - Rule-based pre-matching for standard personal attributes (first/last/full name, date of birth, gender, nationality, country of residence, city, phone, GPA, major, degree level, institution, and standard documents).
    - Normalized option value matching for `<select>` dropdowns and `<input type="radio">` controls.
    - AI Semantic Matching via `@scholaris/ai` (`AIAuditService` with `taskType: 'MATCHING'`) for complex, unstructured, or ambiguous scholarship portal questions.
    - Strict Anti-Hallucination Invariant: If data is missing or unconfirmed in student records, mapped value is kept empty/null, confidence is set to 0.0, and the item is flagged as missing.
    - Automatic `MissingInformation` generation for unmapped mandatory fields (`isRequired: true`), categorizing them into `FIELD_VALUE`, `DOCUMENT_UPLOAD`, or `ESSAY_RESPONSE`.
    - Safety rule: Blocked application creation and field matching on scholarships classified as `SUSPICIOUS` (`SCHOLARSHIP_SUSPICIOUS`).
    - Transactional persistence in PostgreSQL `FieldMapping` and `MissingInformation` tables, transitioning `Application.status` to `WAITING_FOR_INPUT` or `READY_FOR_REVIEW`.
  - Implemented `ApplicationService` and controller (`apps/api/src/modules/applications/`):
    - `POST /api/v1/applications`: Creates or returns existing application with defense-in-depth safety checks.
    - `GET /api/v1/applications/:id`: Retrieves application with fields, mappings, and missing information.
    - `GET /api/v1/applications`: Lists all student applications with quick statistics.
    - `POST /api/v1/applications/:id/match-fields`: Executes AI semantic field matching with full audit trail.
    - `GET /api/v1/applications/:id/field-mappings`: Retrieves field mappings and unresolved missing information count.
    - `PATCH /api/v1/applications/:id/field-mappings`: Allows manual student edits with `isEditedByUser: true`, `sourceType: 'USER_INPUT'`, and 1.0 confidence.
    - `POST /api/v1/applications/:id/missing-info/resolve`: Resolves missing information items with student responses, updates field mappings, and transitions application status to `READY_FOR_REVIEW` when all items are resolved.
  - Registered `applicationRoutes` in Fastify server (`apps/api/src/app.ts`).
  - Authored automated test suite (`apps/api/test/field-matcher.test.ts`) covering 6 comprehensive test scenarios (deterministic matching, document matching, missing info categorization, anti-hallucination verification, suspicious scholarship safety blocks, student manual edits, missing info resolution, and tenant isolation).
- **Verification Results**:
  - `pnpm --filter @scholaris/api test test/field-matcher.test.ts` passed with **6/6 tests green**.
  - `pnpm test` passed with **160/160 tests green** across monorepo (127 API + 9 AI + 24 Worker).
  - `pnpm -r check-types` passed with **0 errors across all 9 packages**.
  - `pnpm --filter @scholaris/web build` passed cleanly with **9/9 static pages** prerendered.

### TASK-023: Interactive User Login & CAPTCHA Handoff Protocol
- **Completed On**: 2026-11-24
- **What Was Done**:
  - Implemented `ChallengeDetector` (`apps/browser-worker/src/security/challenge-detector.ts`):
    - Detects CAPTCHA and anti-bot verification challenges: Google reCAPTCHA, hCaptcha, Cloudflare Turnstile / Managed Challenges, Arkose Labs FunCaptcha, and generic CAPTCHA elements.
    - Detects login walls: password inputs (`input[type="password"]`), login forms (`form[action*="login"]`), and portal authentication requests.
    - Detects Multi-Factor Authentication (MFA / 2FA) verification prompts and OTP inputs.
    - Strictly enforces external account credential security invariant: `sanitizeFieldValues` strips all password, secret, token, and PIN fields so external credentials are never automated, logged, or stored by Scholaris. Form filling logic explicitly excludes any `input[type="password"]`.
  - Implemented `HandoffProtocolService` (`apps/browser-worker/src/security/handoff-protocol.service.ts`):
    - Captures challenge audit screenshots via `ScreenshotService`.
    - Updates `BrowserSession` status to `PAUSED_FOR_USER` with human-readable error/challenge explanation and screenshot URL.
    - Updates `AutomationJob` status to `ACTIVE` with challenge logs.
    - Dispatches an `ACTION_REQUIRED` student `Notification` with instructions directing the student to perform the manual verification in the portal window.
  - Wired `ChallengeDetector` and `HandoffProtocolService` into BullMQ `processBrowserAutomationJob` in `apps/browser-worker/src/queue/automation.worker.ts`, pausing browser jobs safely without throwing unhandled exceptions.
  - Implemented Fastify API Automation & Session Management Module (`apps/api/src/modules/automation/`):
    - `automation.service.ts`: Tenant-isolated session lookup, resume protocol (`PAUSED_FOR_USER` -> `RUNNING` + notification dismissal + BullMQ job re-enqueue), abort protocol (`ERROR` / `FAILED`), and student notification querying/updating.
    - `automation.controller.ts` & `automation.routes.ts`: Endpoints registered at `/api/v1/automation/sessions/:id`, `/api/v1/automation/sessions/:id/resume`, `/api/v1/automation/sessions/:id/abort`, `/api/v1/automation/notifications`, and `/api/v1/automation/notifications/:id/read`.
  - Authored automated test suites:
    - `apps/browser-worker/test/challenge-detector.test.ts` (7 tests): Verified reCAPTCHA, Turnstile, Login Wall, 2FA detection, credential sanitization, handoff protocol state transitions, and worker paused pipeline execution.
    - `apps/api/test/automation.test.ts` (7 tests): Verified session retrieval, tenant access protection, resume flow, status validation (400 if not paused), abort flow, and notification read toggling.
- **Verification Results**:
  - `pnpm --filter @scholaris/browser-worker test` passed with **24/24 tests green**.
  - `pnpm --filter @scholaris/api test` passed with **121/121 tests green**.
  - `pnpm test` passed with **154/154 tests green** (121 API + 9 AI + 24 Worker).
  - `pnpm -r check-types` passed with **0 errors across all 9 packages**.
  - `pnpm --filter @scholaris/web build` passed cleanly with **9/9 static pages** prerendered.

### TASK-022: Form Detection & DOM Analysis
- **Completed On**: 2026-11-24
- **What Was Done**:
  - Implemented `extractFormFieldsFromDOM` (`apps/browser-worker/src/detector/dom-extractor.ts`) providing robust DOM evaluation inside Playwright page context:
    - Filters out non-input interactive controls (`hidden`, `submit`, `button`, `reset`, `image`).
    - Normalizes form controls into Prisma `FieldType` enum values: `TEXT`, `TEXTAREA`, `SELECT`, `RADIO`, `CHECKBOX`, `FILE`, `DATE`.
    - Automatically extracts dropdown `<option>` values from `<select>` controls and parses option lists for grouped `<input type="radio">` sets.
    - Resolves human-readable semantic labels through an 8-stage fallback hierarchy: explicit `<label for="id">`, parent enclosing `<label>`, `aria-label`, `aria-labelledby`, enclosing `<fieldset><legend>`, preceding sibling elements, `placeholder` text, and humanized name/id formatting.
    - Accurately detects `isRequired` status via HTML `required` attributes, `aria-required="true"`, label asterisks (`*`), and mandatory CSS indicators.
    - Detects multi-step/wizard indicators (`Step X of Y`, `.step-indicator`, `.wizard`, `.steps`) and estimates total form pages.
  - Implemented `FormDetectorService` (`apps/browser-worker/src/detector/form-detector.service.ts`):
    - Supports dynamic JavaScript single-page application loading with configurable DOM ready and selector wait states.
    - Transactionally stores detected fields into PostgreSQL `ApplicationField` rows under the active `Application`, cleaning up prior runs to prevent duplicates.
  - Wired `FormDetectorService.detectAndPersist` directly into BullMQ `processBrowserAutomationJob` for `EXTRACT_FORM` jobs in `apps/browser-worker/src/queue/automation.worker.ts`.
  - Re-exported detector services and DOM extraction utilities in `apps/browser-worker/src/index.ts`.
  - Authored automated test suite (`apps/browser-worker/test/form-detector.test.ts`) covering:
    - Multi-type control extraction and semantic label resolution (8 field types tested).
    - Multi-step wizard pagination and estimated page count extraction.
    - PostgreSQL transactional persistence and deduplication into `ApplicationField` rows.
    - Full end-to-end BullMQ worker processing of `EXTRACT_FORM` jobs.
- **Verification Results**:
  - `pnpm --filter @scholaris/browser-worker test` passed with **17/17 tests green**.
  - `pnpm test` passed with **140/140 tests green** (114 API + 9 AI + 17 Worker).
  - `pnpm -r check-types` passed with **0 errors across all 9 packages**.
  - `pnpm --filter @scholaris/web build` passed cleanly with **9/9 static pages** prerendered.

### TASK-021: Playwright Browser Worker Infrastructure (`apps/browser-worker`)
- **Completed On**: 2026-11-23
- **What Was Done**:
  - Scaffolded `@scholaris/browser-worker` within pnpm workspace (`apps/browser-worker/package.json` & `tsconfig.json`).
  - Implemented `BrowserPool` (`apps/browser-worker/src/browser/browser-pool.ts`) managing shared Chromium browser instances with resource constraints (`--no-sandbox`, `--disable-dev-shm-usage`, `--disable-gpu`) and generating ephemeral incognito browser contexts with automatic cleanup.
  - Built SSRF Network Firewall (`apps/browser-worker/src/security/network-firewall.ts`) attaching route interceptors to every Playwright context: blocks loopback (`127.0.0.0/8`, `::1`), cloud metadata (`169.254.169.254`), RFC 1918 private subnets (`10.x`, `172.16.x`, `192.168.x`), internal database/service ports (5432, 6379, 9000, 3001, 22), forbidden suffixes (`.local`, `.internal`, `localhost`), and DNS-resolved private IPs.
  - Implemented `SubmissionGuard` (`apps/browser-worker/src/security/submission-guard.ts`) enforcing the immutable Mandatory Submission Rule: blocks automated clicks/triggers on final submission actions unless explicit student approval and timestamp are present, throwing `MandatorySubmissionApprovalError`.
  - Built `ScreenshotService` (`apps/browser-worker/src/storage/screenshot.service.ts`) managing progress and emergency error screenshot storage on disk.
  - Built BullMQ Queue & Worker (`apps/browser-worker/src/queue/automation.queue.ts` & `automation.worker.ts`) executing browser automation jobs with Prisma status tracking (`AutomationJob`, `BrowserSession`), emergency screenshot capture, and guaranteed context cleanup in `finally` blocks.
  - Authored automated test suites (`apps/browser-worker/test/`):
    - `network-firewall.test.ts` (3 tests): Private IP checks, blocked ports, and SSRF route evaluation.
    - `submission-guard.test.ts` (4 tests): Trigger keyword detection and mandatory authorization enforcement.
    - `browser-pool.test.ts` (3 tests): Headless Chromium launch, isolated context creation, in-browser firewall interception, and screenshot capture.
    - `automation-worker.test.ts` (3 tests): Full `VERIFY_URL`, `FILL_FORM`, and unapproved `SUBMIT_APPLICATION` pipeline execution with error screenshot capture.
- **Verification Results**:
  - `pnpm --filter @scholaris/browser-worker test` passed with **13/13 tests green**.
  - `pnpm test` passed with **136/136 tests green** (114 API + 9 AI + 13 Worker).
  - `pnpm -r check-types` passed with 0 errors across all 8 workspace packages.
  - `pnpm --filter @scholaris/web build` passed generating **9/9 static pages** cleanly.

### TASK-020: Frontend Eligibility Report UI
- **Completed On**: 2026-11-23
- **What Was Done**:
  - Extended API client (`apps/web/lib/api.ts`) with typed methods: `checkEligibility`, `getEligibility`, `extractRequirements`, and `getRequirements`.
  - Built `EligibilityStatusBadge` (`apps/web/components/scholarships/eligibility-status-badge.tsx`) rendering semantic, high-contrast badges for `ELIGIBLE`, `INELIGIBLE`, and `INSUFFICIENT_INFO` with score percentages.
  - Built `CriteriaChecklist` (`apps/web/components/scholarships/criteria-checklist.tsx`) displaying each requirement with category icons, mandatory vs preferred badges, student profile comparison, natural language explanations, and filter tabs (`All`, `Satisfied`, `Unfulfilled`, `Missing Info`).
  - Implemented one-click profile navigation: when profile data is missing (`missingData`), displays an actionable link directly opening `/profile?tab=education`, `/profile?tab=languages`, or `/profile?tab=personal`.
  - Updated `ProfilePage` (`apps/web/app/(dashboard)/profile/page.tsx`) to support client-side tab selection via URL search query (`?tab=...`).
  - Built `EligibilityReportCard` (`apps/web/components/scholarships/eligibility-report-card.tsx`) featuring hero verdict header, match score gauge, quick statistics grid, missing fields banner, criteria checklist, and re-evaluation trigger.
  - Enforced defense-in-depth safety lock: strictly disables eligibility evaluation for scholarships classified as `SUSPICIOUS`.
  - Integrated `EligibilityReportCard` into the Scholarship Hub (`apps/web/app/(dashboard)/scholarships/page.tsx`) and enhanced `ScholarshipCard` with details & eligibility link.
- **Verification Results**:
  - `pnpm -r check-types` passed with 0 errors across all 7 workspace packages.
  - `pnpm --filter @scholaris/api test` passed with **114/114 tests green**.
  - `pnpm --filter @scholaris/web build` passed with **9/9 static pages** compiled and prerendered cleanly.

### TASK-019: Eligibility Matching & Scoring Service
- **Completed On**: 2026-11-19
- **What Was Done**:
  - Enhanced `@scholaris/types` (`packages/types/src/index.ts`) with typed `EligibilityCriterionResult` (including `operator`, `requiredValue`, `isMandatory`, `studentValue`, `explanation`, `missingData`), `EligibilityEvaluationSummary`, and `EligibilityResultDTO`.
  - Built `EligibilityMatcherService` (`apps/api/src/modules/scholarships/eligibility-matcher.service.ts`) comparing student profiles (`UserProfile`, `EducationRecord`, `LanguageSkill`, `Achievement`, `Experience`) against scholarship `EligibilityRequirement` records.
  - Implemented category-specific evaluators:
    - **GPA**: Scales student GPAs to standard 4.0 scale, checks operator `GTE`/`LTE`, and accommodates qualitative honors designations.
    - **AGE**: Calculates real chronological age from `dateOfBirth` and enforces `LTE`/`GTE` limits.
    - **DEGREE_LEVEL**: Evaluates hierarchical academic levels (`HIGH_SCHOOL` < `UNDERGRADUATE` < `POSTGRADUATE` < `DOCTORAL`) and prerequisite progression.
    - **NATIONALITY**: Normalizes citizenship and residence against global international pools, non-UK streams, DAC/developing economy designations, and ISO country aliases.
    - **LANGUAGE**: Evaluates native speaker exemptions, IELTS and TOEFL benchmark numbers, and CEFR scale proficiencies.
    - **FIELD**: Evaluates student primary major and degree against target disciplines.
    - **FINANCIAL & OTHER**: Assesses financial need tiers and extracurricular background.
  - Implemented scoring and status determination:
    - `ELIGIBLE`: All mandatory criteria satisfied.
    - `INELIGIBLE`: Any mandatory criterion failed.
    - `INSUFFICIENT_INFO`: Mandatory criteria unconfirmed due to missing student profile information.
    - Weighted match score (0–100%) weighting mandatory criteria higher than preferred criteria.
  - Enforced defense-in-depth safety rule: blocked eligibility evaluation on any scholarship flagged as `SUSPICIOUS` (`SCHOLARSHIP_SUSPICIOUS`).
  - Implemented database upsert into PostgreSQL `EligibilityResult` table preserving detailed criteria breakdowns and summary metrics.
  - Added authenticated REST endpoints:
    - `POST /api/v1/scholarships/:id/eligibility/check`: Evaluates student against scholarship.
    - `GET /api/v1/scholarships/:id/eligibility`: Retrieves existing match evaluation.
  - Authored automated test suite (`apps/api/test/eligibility-matcher.test.ts`) covering 8 unit and integration test scenarios (eligible candidate with 100% score, GPA failure, age limit failure, insufficient profile data, suspicious scholarship safety block, and authenticated HTTP endpoints).
- **Verification Results**:
  - `pnpm --filter @scholaris/api test test/eligibility-matcher.test.ts` passed with **8/8 tests green**.
  - `pnpm --filter @scholaris/api test` passed with **114/114 tests green**.
  - `pnpm --filter @scholaris/ai test` passed with **9/9 tests green**.
  - `pnpm -r check-types` passed with 0 errors across all 7 workspace packages.
  - `pnpm --filter @scholaris/web build` passed with **9/9 static pages** generated cleanly.

### TASK-018: Scholarship Requirement Extraction
- **Completed On**: 2026-11-19
- **What Was Done**:
  - Defined `createRequirementSchema` and `CreateRequirementInput` in `packages/validation/src/index.ts` covering `RequirementCategory` (`GPA`, `AGE`, `DEGREE_LEVEL`, `NATIONALITY`, `LANGUAGE`, `FIELD`, `FINANCIAL`, `OTHER`), operators (`EQ`, `GTE`, `LTE`, `IN`), `requiredValue`, `isMandatory`, and `description`.
  - Authored `ScholarshipRequirementsService` (`apps/api/src/modules/scholarships/scholarship-requirements.service.ts`) extracting structured eligibility requirements from scholarship content using `@scholaris/ai` (`AIAuditService`) with `taskType: 'ELIGIBILITY'`.
  - Configured prompt engineering with deterministic temperature (0.1) and strict normalization instructions for GPA benchmarks, age caps, citizenship lists, degree levels, and language scores.
  - Implemented mandatory vs preferred criteria classification (`isMandatory: true` for non-negotiable prerequisites, `isMandatory: false` for desirable/preference qualifications).
  - Enforced defense-in-depth safety rule: blocked requirement extraction on any scholarship flagged as `SUSPICIOUS` (`SCHOLARSHIP_SUSPICIOUS`), preventing downstream processing on fraudulent entries.
  - Implemented transactional database persistence into PostgreSQL `EligibilityRequirement` records, deduplicating previous requirements per scholarship.
  - Added REST API endpoints:
    - `POST /api/v1/scholarships/:id/requirements/extract`: Runs AI requirement extraction with audit logging and returns metrics.
    - `GET /api/v1/scholarships/:id/requirements`: Returns requirements sorted by `isMandatory: desc` and category.
    - `POST /api/v1/scholarships/:id/requirements`: Allows manual requirement addition.
    - `DELETE /api/v1/scholarships/requirements/:requirementId`: Deletes a specific requirement.
  - Re-exported service and controller methods in `apps/api/src/modules/scholarships/index.ts`.
  - Authored automated test suite (`apps/api/test/scholarship-requirements.test.ts`) covering 8 unit and integration test scenarios (structured criteria extraction, mandatory vs preferred differentiation, operator normalization, safety block on `SUSPICIOUS` status, manual additions, input validation, deletions, and HTTP endpoints with auth).
- **Verification Results**:
  - `pnpm --filter @scholaris/api test test/scholarship-requirements.test.ts` passed with **8/8 tests green**.
  - `pnpm --filter @scholaris/api test` passed with **106/106 tests green**.
  - `pnpm --filter @scholaris/ai test` passed with **9/9 tests green**.
  - `pnpm -r check-types` passed with 0 errors across all 7 workspace packages.
  - `pnpm --filter @scholaris/web build` passed with **9/9 static pages** generated cleanly.

### TASK-017: Frontend Scholarship Verification & Results UI
- **Completed On**: 2026-11-19
- **What Was Done**:
  - Extended API client (`apps/web/lib/api.ts`) with typed scholarship methods: `analyzeScholarship`, `verifyScholarship`, `getScholarship`, and `listScholarships`.
  - Added "Scholarship Verifier" navigation item with `ShieldCheck` icon to dashboard layout (`apps/web/app/(dashboard)/layout.tsx`).
  - Implemented `VerificationBadge` (`apps/web/components/scholarships/verification-badge.tsx`) rendering high-contrast semantic badges (`VERIFIED`, `UNCERTAIN`, `SUSPICIOUS`, `PENDING`) with tabular scores.
  - Implemented `ScholarshipAnalyzerForm` (`apps/web/components/scholarships/scholarship-analyzer-form.tsx`) featuring academic URL input, client-side format & private IP checks, quick-fill preset links (Oxford Clarendon, DAAD, Chevening), and collapsible advanced title/provider overrides.
  - Implemented `VerificationResultCard` (`apps/web/components/scholarships/verification-result-card.tsx`) with hero verdict header, 0–100 confidence progress meter, mandatory safety rule banner (strictly disabling automated form-filling on `SUSPICIOUS` opportunities), institutional corroboration badges, scam flag cards (`FEE_REQUIRED`, `CREDENTIAL_OR_BANKING_REQUEST`), and collapsible analyst evidence drawer.
  - Implemented `ScholarshipCard` (`apps/web/components/scholarships/scholarship-card.tsx`) for catalog display with provider, domain, status badge, funding type, and deadline.
  - Built main Scholarship Hub page (`apps/web/app/(dashboard)/scholarships/page.tsx`) with search query filtering, status category tabs (`All`, `Verified`, `Uncertain`, `Suspicious`, `Pending`), active verification result inspection, and responsive empty states.
- **Verification Results**:
  - `pnpm --filter @scholaris/web check-types` passed with 0 errors.
  - `pnpm --filter @scholaris/web build` passed generating **9/9 static pages** cleanly.
  - `pnpm -r check-types` passed with 0 errors across all 7 workspace packages.
  - `pnpm --filter @scholaris/api test` passed with **98/98 tests green**.
  - `pnpm --filter @scholaris/ai test` passed with **9/9 tests green**.

### TASK-016: AI Authenticity Verification Engine
- **Completed On**: 2026-11-19
- **What Was Done**:
  - Implemented `evaluateDomainCredibility` (`apps/api/src/modules/scholarships/domain-verifier.ts`) classifying academic TLDs (`.edu`, `.ac.uk`, `.edu.au`), government domains (`.gov`, `.gov.uk`, `.europa.eu`), verified global scholarship providers (DAAD, Fulbright, Chevening, Rhodes, Gates Cambridge, MEXT, CSC, Erasmus+), and general commercial domains.
  - Built `ScholarshipVerificationService` (`apps/api/src/modules/scholarships/scholarship-verification.service.ts`) with heuristic pre-scanning for red flags (`FEE_REQUIRED`, `CREDENTIAL_OR_BANKING_REQUEST`, `SUSPICIOUS_FREE_EMAIL_CONTACT`, `UNREALISTIC_GUARANTEE`).
  - Implemented high-precision verification prompt evaluated via `AIAuditService.executeStructuredWithAudit` against `scholarshipVerificationOutputSchema` (Zod), supporting PII anonymization and token/cost audit logging in `AIRequest`.
  - Implemented mandatory submission safety rule: Any scholarship classified as `SUSPICIOUS` strictly disables automated application form-filling (`isEligibleForAutoFill: false`).
  - Added endpoint `POST /api/v1/scholarships/:id/verify` in `ScholarshipController` and `scholarshipRoutes` protected by user authentication.
  - Updates PostgreSQL `Scholarship` (`verificationStatus`, `verificationScore`, `verificationSummary`, `deadline`, `fundingType`) and `ScholarshipSource` (`institutionMatch`, `scamFlagsDetected`, `evidenceNotes`).
  - Authored automated test suite (`apps/api/test/scholarship-verification.test.ts`) covering 10 test scenarios (domain classification, verified Oxford scholarship, upfront fee scam detection, auto-fill blocking, uncorroborated third-party blog classification, and HTTP endpoints).
- **Verification Results**:
  - `pnpm --filter @scholaris/api check-types` passed with 0 errors.
  - `pnpm --filter @scholaris/api test` passed with **98/98 tests green** (10 verification + 26 ingestion + 13 audit + 2 health + 10 auth + 18 profile + 11 document + 8 worker).
  - `pnpm --filter @scholaris/ai test` passed with **9/9 tests green**.
  - `pnpm -r check-types` passed with 0 errors across all 7 workspace packages.
  - `pnpm --filter @scholaris/web build` passed generating all 8 static pages cleanly.

### TASK-015: URL Ingestion & SSRF Protection
- **Completed On**: 2026-11-19
- **What Was Done**:
  - Implemented comprehensive SSRF validator (`apps/api/src/modules/scholarships/ssrf-validator.ts`) blocking loopback (`127.0.0.0/8`), cloud metadata endpoints (`169.254.0.0/16`), RFC 1918 private subnets (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`), Carrier-grade NAT (`100.64.0.0/10`), IPv6 loopback (`::1`), IPv6 ULA (`fc00::/7`), and IPv4-mapped IPv6 ranges.
  - Enforced allowed protocol rules (`http:`, `https:`) and restricted destination ports to standard web ports (80, 443, 8080, 8443), preventing internal port scanning of local databases (Postgres 5432, Redis 6379, MinIO 9000, API 3001).
  - Built `ScholarshipFetcherService` (`apps/api/src/modules/scholarships/scholarship-fetcher.service.ts`) managing safe content retrieval with 10-second timeout, 2MB payload size limit, User-Agent header, streaming abort on limit breach, and manual redirect inspection with re-validation on every redirect hop.
  - Implemented metadata extraction parsing `<title>`, `<meta name="description">`, and clean text snippets (stripping scripts, styles, and normalizing whitespace).
  - Built `ScholarshipService` (`apps/api/src/modules/scholarships/scholarship.service.ts`) creating `Scholarship` records with status `PENDING`, deduplicating existing URLs, and attaching initial `ScholarshipSource` entries.
  - Built `ScholarshipController` and registered `scholarshipRoutes` in `apps/api/src/app.ts` providing `POST /api/v1/scholarships/analyze`, `GET /api/v1/scholarships/:id`, and `GET /api/v1/scholarships`.
  - Authored automated test suite (`apps/api/test/scholarship-ingestion.test.ts`) covering 26 unit and integration test scenarios (IPv4/IPv6 private ranges, cloud metadata 169.254.169.254, non-web ports, forbidden suffixes, DNS rebinding, redirect defense, deduplication, and HTTP endpoints).
- **Verification Results**:
  - `pnpm --filter @scholaris/api check-types` passed with 0 errors.
  - `pnpm --filter @scholaris/api test` passed with **88/88 tests green** (26 scholarship + 13 audit + 2 health + 10 auth + 18 profile + 11 document + 8 worker).
  - `pnpm --filter @scholaris/ai test` passed with **9/9 tests green**.
  - `pnpm -r check-types` passed with 0 errors across all 7 workspace packages.
  - `pnpm --filter @scholaris/web build` passed generating 8/8 static pages cleanly.

### TASK-014: AI Token Usage & Cost Auditing
- **Completed On**: 2026-11-18
- **What Was Done**:
  - Linked `@scholaris/ai` into `@scholaris/api` dependencies.
  - Added AI environment variables (`GEMINI_API_KEY`, `GEMINI_MODEL`, `OPENROUTER_API_KEY`, `OPENROUTER_MODEL`, `AI_RATE_LIMIT_PER_MINUTE`, `AI_DAILY_TOKEN_LIMIT`) to `apps/api/src/config/env.ts` and `.env.example`.
  - Built model token pricing calculator (`apps/api/src/modules/ai/pricing.ts`) computing prompt and completion costs per million tokens for Gemini and OpenRouter models.
  - Implemented `AIRateLimiter` (`apps/api/src/modules/ai/ai-rate-limiter.ts`) enforcing sliding-window requests-per-minute (RPM) limits and daily token quotas per user, throwing `AIRateLimitError` with retry-after metadata.
  - Built `AIAuditService` (`apps/api/src/modules/ai/ai-audit.service.ts`) wrapping AI operations with automatic database logging in `AIRequest` (`status: SUCCESS | FALLBACK | FAILED`, latency, token counts, cost estimate), user usage aggregation (`getUserUsageStats`), and paginated audit log queries.
  - Added Fastify error handler in `apps/api/src/app.ts` to return HTTP 429 with `Retry-After` header on `AIRateLimitError`.
  - Implemented authenticated endpoints: `GET /api/v1/ai/usage` (user metrics and quota status) and `GET /api/v1/ai/audit` (paginated audit logs with multi-tenant isolation).
  - Authored comprehensive test suite (`apps/api/test/ai-audit.test.ts`) covering 13 test cases (pricing math, rate limiter windowing, quota status, database logging, fallback tracking, error recording, and HTTP endpoints with auth & tenant isolation).
- **Verification Results**:
  - `pnpm --filter @scholaris/api check-types` passed with 0 errors.
  - `pnpm --filter @scholaris/api test` passed with **62/62 tests green** (13 audit + 2 health + 10 auth + 18 profile + 11 document + 8 worker).
  - `pnpm --filter @scholaris/ai test` passed with **9/9 tests green**.
  - `pnpm -r check-types` passed with 0 errors across all 7 workspace packages.
  - `pnpm --filter @scholaris/web build` passed with all 8 static pages generated cleanly.

### TASK-013: AI Provider Package (`packages/ai`)
- **Completed On**: 2026-11-18
- **What Was Done**:
  - Initialized `@scholaris/ai` in `packages/ai` within the pnpm workspace with modern ESM and TypeScript strict mode.
  - Installed `@google/generative-ai` and configured fallback to OpenRouter OpenAI-compatible REST API.
  - Authored domain types (`packages/ai/src/types.ts`): `AIServiceConfig`, `AIExecutionOptions`, `RawAIResponse`, `AIExecutionResult`, `AIProviderError`, `AISchemaValidationError`.
  - Authored abstract `BaseAIProvider` (`packages/ai/src/providers/base.provider.ts`).
  - Implemented `GeminiProvider` (`packages/ai/src/providers/gemini.provider.ts`) leveraging Google Gemini SDK with system instructions, JSON MIME response mode, temperature/token controls, and error mapping.
  - Implemented `OpenRouterProvider` (`packages/ai/src/providers/openrouter.provider.ts`) using native fetch against OpenRouter endpoint with strict typing and failover error mapping.
  - Authored `anonymizePII` and `deAnonymizePII` utility (`packages/ai/src/anonymizer.ts`) to sanitize and mask sensitive student PII (Emails, Phone numbers, SSNs, Passports, Financial accounts, custom student identifiers) before dispatching to external LLMs, with automated restoration.
  - Implemented `AIService` orchestrator (`packages/ai/src/ai.service.ts`) managing automatic failover from primary to fallback provider, optional prompt PII sanitization/restoration, markdown JSON fencing cleanup, and schema enforcement against isomorphic Zod schemas.
  - Authored test suite (`packages/ai/test/ai.test.ts`) covering 9 automated test scenarios (schema validation, markdown stripping, provider failover on 429, unconfigured primary fallback, schema rejection, total provider failure handling, free-form text generation, PII regex masking, and end-to-end prompt sanitization).
- **Verification Results**:
  - `pnpm --filter @scholaris/ai check-types` passed with 0 errors.
  - `pnpm --filter @scholaris/ai test` passed with **9/9 tests green**.
  - `pnpm -r check-types` passed with 0 errors across all 7 workspace packages.
  - `pnpm --filter @scholaris/api test` passed with **49/49 tests green**.

### TASK-011: Document Text & Metadata Extraction Worker
- **Completed On**: 2026-11-17
- **What Was Done**:
  - Installed `bullmq`, `ioredis`, `pdf-parse`, and `mammoth` in `@scholaris/api`.
  - Added `getObjectBuffer(fileKey)` to `S3Service` (`apps/api/src/modules/documents/s3.service.ts`) using AWS SDK v3 `transformToByteArray()`.
  - Implemented `DocumentExtractorService` (`apps/api/src/modules/documents/document-extractor.service.ts`) extracting clean, structured plain text from PDF (`PDFParse`), DOCX (`mammoth.extractRawText`), and multimodal image documents, with whitespace normalization and custom `DocumentExtractionError` handling.
  - Implemented BullMQ queue management (`apps/api/src/modules/documents/document.queue.ts`) with lazy Redis initialization, exponential backoff retries, and test-environment bypass.
  - Implemented BullMQ worker processor (`apps/api/src/modules/documents/document.worker.ts`) executing status transitions (`PENDING` -> `PROCESSING` -> `COMPLETED`), saving text in PostgreSQL, and catching corrupted or encrypted archives gracefully (`FAILED` status).
  - Integrated automatic job dispatching on `confirmUpload` and built reprocess endpoint `POST /api/v1/documents/:id/reprocess` with multi-tenant isolation.
  - Authored comprehensive test suite (`apps/api/test/document-worker.test.ts`) covering 8 unit and pipeline test cases (PDF extraction, corrupt buffer handling, empty buffers, S3 pipeline execution, failure resilience, and cross-tenant reprocess safety).
- **Verification Results**:
  - `pnpm -r check-types` passed with 0 errors across all 6 workspace packages.
  - `pnpm --filter @scholaris/api test` passed with **49/49 tests green** (2 health + 10 auth + 18 profile + 11 document + 8 worker).
  - `pnpm --filter @scholaris/web build` passed generating all 8 static pages.

### TASK-012: Frontend Document Vault UI
- **Completed On**: 2026-11-17
- **What Was Done**:
  - Extended API client (`apps/web/lib/api.ts`) with S3 presigned upload retrieval, direct S3 XMLHttpRequest upload with real-time percentage progress tracking, DB confirmation, document listing, presigned download, and deletion.
  - Added "Document Vault" link with `FolderLock` icon in dashboard navigation (`apps/web/app/(dashboard)/layout.tsx`).
  - Built `VaultSummary` widget (`apps/web/components/documents/vault-summary.tsx`) with dynamic storage statistics, application vault readiness gauge (0-100%), and 5-point document checklist (Transcript, CV, Passport, Recommendations, Certificates).
  - Built `DocumentUploadZone` (`apps/web/components/documents/document-upload-zone.tsx`) with drag-and-drop support, client-side MIME/size validation (<=10MB), category selection, and S3 progress bar.
  - Built `DocumentCard` (`apps/web/components/documents/document-card.tsx`) featuring category badges, file type icons (PDF, Word, Image), size in tabular numerals, upload dates, OCR status badges, and download/preview/delete actions.
  - Built `DocumentPreviewModal` (`apps/web/components/documents/document-preview-modal.tsx`) with metadata grid, OCR text viewer with copy button, and direct download.
  - Built main Document Vault surface (`apps/web/app/(dashboard)/documents/page.tsx`) with category filter pills, search bar, empty states, and deletion cascade.
- **Verification Results**:
  - `pnpm -r check-types` passed with 0 errors across all 6 workspace packages.
  - `pnpm --filter @scholaris/web build` passed cleanly: generated all 8 static pages (`/`, `/_not-found`, `/documents`, `/login`, `/profile`, `/register`).
  - `pnpm --filter @scholaris/api test` passed 41/41 tests green.

### TASK-010: S3/MinIO Object Storage & Presigned Upload Service
- **Completed On**: 2026-11-16
- **What Was Done**:
  - Installed `@aws-sdk/client-s3` and `@aws-sdk/s3-request-presigner` in `@scholaris/api`.
  - Added S3/MinIO configuration environment variables (`S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `S3_REGION`, `S3_FORCE_PATH_STYLE`) to `apps/api/src/config/env.ts`.
  - Added `confirmUploadSchema` to `@scholaris/validation`.
  - Built `S3Service` (`apps/api/src/modules/documents/s3.service.ts`) managing S3 client initialization, presigned PUT upload URL generation, presigned GET download URL generation with content-disposition attachments, and S3 object deletion.
  - Built `DocumentService` (`apps/api/src/modules/documents/document.service.ts`) enforcing user-scoped file keys (`documents/${userId}/${uuid()}-${filename}`), upload confirmation in PostgreSQL, document listing with category filtering, secure download URL generation, and deletion cascade.
  - Built `DocumentController` and registered `documentRoutes` under `/api/v1/documents` protected by `server.authenticate`.
  - Authored comprehensive automated test suite (`apps/api/test/document.test.ts`) covering 11 scenarios including 401 unauthenticated access, size limit validation (>10MB rejected), successful presigned URL generation, DB confirmation, category filtering, and 3 cross-tenant isolation checks (preventing unauthorized users from confirming, downloading, or deleting another student's documents).
- **Verification Results**:
  - `pnpm -r check-types` passed with 0 errors across all 6 workspace packages.
  - `pnpm --filter @scholaris/api test` passed with **41/41 tests green** (2 health + 10 auth + 18 profile + 11 document).

### TASK-009: Frontend Authentication & Student Profile UI
- **Completed On**: 2026-11-16
- **What Was Done**:
  - Built typed API client (`apps/web/lib/api.ts`) supporting Bearer authentication, auto-refresh token rotation, and typed CRUD methods for profile, education, languages, achievements, and experiences.
  - Implemented `AuthProvider` and `useAuth` hook (`apps/web/context/auth-context.tsx`) managing user session state, local token storage, and profile synchronization.
  - Created reusable design system components (`apps/web/components/ui/`): `Button` (with variants, loading spinners, and tactile active states), `Input` (with validation errors and icons), `Card`, `Badge` (verified/uncertain/suspicious), `Tabs` (accessible segmented pill tabs), `Modal` (dialog with backdrop blur and ESC handling), and `Alert`.
  - Built Authentication pages (`apps/web/app/(auth)/`):
    - `/login`: Academic sign-in surface with password visibility toggle, Zod validation, and error feedback.
    - `/register`: Student registration with real-time password strength matrix (8+ chars, upper, lower, number).
  - Built Dashboard layout (`apps/web/app/(dashboard)/layout.tsx`) with academic header, student profile status, navigation links, sign-out action, and strict user consent indicators.
  - Built Student Profile Management interface (`apps/web/app/(dashboard)/profile/page.tsx`):
    - `ProfileHeader`: Avatar initials, verified badges, and dynamic application readiness score gauge (0-100%).
    - `PersonalInfoTab`: Multi-column form for names, DOB, gender, citizenship, location, and need-based financial statement.
    - `EducationTab`: Academic degree timeline cards with GPA in tabular numerals, honors, and Add/Edit/Delete modals.
    - `LanguagesTab`: Language proficiency cards with test types (IELTS, TOEFL, Duolingo), scores, and test dates.
    - `AchievementsTab`: Honors, awards, hackathon wins, granting institutions, and descriptions.
    - `ExperiencesTab`: Research assistantships, internships, leadership roles, date ranges, and impact descriptions.
- **Verification Results**:
  - `pnpm -r check-types` passed with 0 errors across all 6 workspace packages.
  - `pnpm --filter @scholaris/web build` passed cleanly: prerendered all 7 static routes (`/`, `/_not-found`, `/login`, `/register`, `/profile`).
  - `pnpm --filter @scholaris/api test` passed 30/30 tests green.

### TASK-008: Backend Student Profile Management APIs
- **Completed On**: 2026-11-16
- **What Was Done**:
  - Implemented `ProfileService` (`apps/api/src/modules/profiles/profile.service.ts`) providing full student profile aggregation (`getFullProfile`), personal detail updates with full-name recalculation, and CRUD methods for `educationRecord`, `languageSkill`, `achievement`, and `experience`.
  - Implemented `ProfileController` (`apps/api/src/modules/profiles/profile.controller.ts`) parsing request inputs via `@scholaris/validation` and dynamically resolving request-scoped Prisma clients.
  - Implemented `profileRoutes` (`apps/api/src/modules/profiles/profile.routes.ts`) under `/api/v1/profile` protected by `server.authenticate` preHandler guard.
  - Registered `profileRoutes` in Fastify application bootstrap (`apps/api/src/app.ts`).
  - Added comprehensive automated integration test suite (`apps/api/test/profile.test.ts`) covering all 18 endpoints, validation logic, and cross-tenant access denial (User B cannot read/modify/delete User A's academic or profile records).
- **Verification Results**:
  - `pnpm check-types` passed with 0 errors across all 6 workspace packages.
  - `pnpm test` passed 30/30 tests green (2 health + 10 auth + 18 profile).

### TASK-007: Backend Authentication Module
- **Completed On**: 2026-11-16
- **What Was Done**:
  - Installed and configured `bcryptjs` for secure password hashing and `@fastify/jwt` for JWT signing and verification.
  - Implemented `authPlugin` (`apps/api/src/plugins/auth.ts`) decorating Fastify with `authenticate` preHandler guard.
  - Built `AuthService` handling registration with automatic profile provisioning, login credential verification, token refresh rotation, and profile retrieval.
  - Built `AuthController` and `authRoutes` exposing `POST /api/v1/auth/register`, `POST /api/v1/auth/login`, `POST /api/v1/auth/refresh`, and protected `GET /api/v1/auth/me`.
  - Added global Zod error handler returning standardized 400 Validation Error responses.
  - Added automated test suite (`apps/api/test/auth.test.ts`) covering all 10 success and failure scenarios (duplicate emails, password validation, bad credentials, token expiration).
- **Verification Results**:
  - `pnpm check-types` passed with 0 errors across all 6 workspace projects.
  - `pnpm test` passed 12/12 tests green (2 health + 10 auth).

### TASK-006: Local Infrastructure & Docker Compose Setup
- **Completed On**: 2026-11-16
- **What Was Done**:
  - Authored `docker-compose.yml` configuring PostgreSQL 16, Redis 7 (BullMQ queue), MinIO S3 object storage, and automated bucket provisioning for `scholaris-documents`.
  - Created `infrastructure/scripts/init-local-env.sh` to initialize local environments and verify container status.
  - Verified port mappings (Postgres 5432, Redis 6379, MinIO 9000/9001) and credential parity with `.env.example`.
- **Verification Results**:
  - `python3 yaml.safe_load` verified valid YAML syntax.
  - `infrastructure/scripts/init-local-env.sh` executed cleanly.

### TASK-005: Next.js Web Application Skeleton & Design System Tokens
- **Completed On**: 2026-11-16
- **What Was Done**:
  - Authored comprehensive visual guidelines and token specifications in `docs/DESIGN_SYSTEM.md`.
  - Scaffolded `apps/web` with Next.js 15 (App Router), React 19, TypeScript, and Tailwind CSS.
  - Implemented custom academic-trust tokens (brand navy, verified emerald, uncertain amber, suspicious crimson, paper canvas).
  - Built responsive landing page (`app/page.tsx`) with authoritative navigation, value pillars, and live interactive application review simulation.
  - Applied browser surface craftsmanship (selection coloring, tabular numerals, accessible focus outlines).
- **Verification Results**:
  - `pnpm check-types` passed with 0 errors across all 6 workspace projects.
  - `pnpm --filter @scholaris/web build` passed cleanly, generating static routes and production bundles.

### TASK-004: Fastify API Application Skeleton
- **Completed On**: 2026-11-16
- **What Was Done**:
  - Scaffolded `apps/api` with Fastify v5 and TypeScript.
  - Registered `@fastify/cors`, `@fastify/helmet`, `@fastify/sensible`, and `@fastify/rate-limit`.
  - Built custom `prismaPlugin` decorating Fastify with `@scholaris/database` and handling graceful teardown.
  - Implemented typed environment configuration (`src/config/env.ts`) using Zod.
  - Implemented `GET /health` and `GET /api/v1/health` with resilient database connection check.
  - Added Vitest test suite (`test/health.test.ts`) validating health checks and payload integrity.
- **Verification Results**:
  - `pnpm check-types` passed with 0 errors across all 5 workspace projects (`types`, `shared`, `validation`, `database`, `api`).
  - `pnpm --filter @scholaris/api test` passed with 2/2 tests green.

### TASK-003: Database Package & Prisma Schema Definition
- **Completed On**: 2026-11-16
- **What Was Done**:
  - Created `@scholaris/database` package with Prisma ORM.
  - Defined PostgreSQL schema with all 21 models, 22 enums, foreign key relations, and indexes.
  - Configured pnpm v12 `onlyBuiltDependencies` in `pnpm-workspace.yaml` for Prisma engines.
  - Created root `.env.example` template with PostgreSQL, Redis, S3, AI keys, and JWT configurations.
  - Generated Prisma Client and exported singleton client from `packages/database/src/index.ts`.
- **Verification Results**:
  - `prisma validate` passed: `The schema at prisma/schema.prisma is valid 🚀`.
  - `prisma generate` succeeded generating client v6.19.3.
  - `pnpm check-types` passed across all 4 packages with 0 errors.

### TASK-002: Base TypeScript & Shared Packages Setup
- **Completed On**: 2026-11-16
- **What Was Done**:
  - Created root `tsconfig.base.json` with strict ES2022 / NodeNext settings.
  - Built `@scholaris/types` (`packages/types`) containing foundational DTOs, system enums, and API response contracts.
  - Built `@scholaris/shared` (`packages/shared`) containing SSRF URL validation, blocked IP checks, file constants, and custom error classes.
  - Built `@scholaris/validation` (`packages/validation`) containing isomorphic Zod schemas for auth, student profiles, education, documents, and application workflows.
  - Installed `typescript`, `@types/node`, and `zod` via pnpm.
- **Verification Results**:
  - `pnpm check-types` executed across all workspace packages and passed with 0 errors.

### TASK-001: Git Repository & Workspace Initialization
- **Completed On**: 2026-11-16
- **What Was Done**:
  - Initialized Git repository on `main` branch.
  - Attached remote origin: `git@github.com:ab-pro-dev/Scholaris-Automated-Scholarship-Checking-and-Application-Filling.git`.
  - Created `.gitignore` with `docs/ASCAF_spec.md` (base documentation) explicitly ignored.
  - Installed and verified `pnpm` (v12.21.0).
  - Configured root `package.json`, `pnpm-workspace.yaml`, and `.npmrc`.
- **Verification Results**:
  - `git check-ignore -v docs/ASCAF_spec.md` confirmed base spec is ignored.
  - `git remote -v` confirmed remote origin.
  - `pnpm -v` confirmed 12.21.0.

### TASK-000: Initial Project Management & Documentation Setup
- **Completed On**: 2026-11-16
- **What Was Done**:
  - Carefully studied `docs/ASCAF_spec.md` (Software Requirements Specification & Technical Design).
  - Created permanent AI operating instructions in `AGENTS.md`.
  - Created structured project requirements in `docs/PROJECT.md`.
  - Created system architecture, entity diagrams, and API design in `docs/ARCHITECTURE.md`.
  - Established a 12-phase, 34-task detailed roadmap with strict acceptance criteria in `docs/TASKS.md`.
  - Initialized this live progress ledger in `docs/PROGRESS.md`.
- **Verification Results**:
  - All 5 workflow files exist, are linked, and are fully populated with confirmed information from the specification.
  - Zero application code written before establishing project management foundation.

---

## 3. Unfinished Work & Known Issues

1. **Environment tooling considerations**:
   - `node` is available (v24.22.2).
   - `pnpm` is available (v12.21.0).
   - `python3` is available (v3.14.4).
   - `git` is available (v2.53.0).
   - Docker is available locally. Registry downloads were intermittent during API image verification.

---

## 4. Technical Decisions Made

1. **Project Identity**: Re-branded the project from ASCAF to **Scholaris** (Latin root for "scholarly"), emphasizing academic prestige, institutional trust, and serious student advocacy.
2. **Strict Human-in-the-Loop Submission**: The platform will never submit a scholarship application without explicit, real-time user approval.
3. **Monorepo Architecture with pnpm**: Modular monorepo with `apps/web` (Next.js), `apps/api` (Fastify), `apps/browser-worker` (Playwright), and shared `packages/*`.
4. **Multi-Provider AI Fallback**: Google Gemini as primary provider (fast structured JSON schemas, high context window) with OpenRouter as automatic fallback and essay drafting assistant.
5. **Authenticity Classification**: 3-tier outcome (`VERIFIED`, `UNCERTAIN`, `SUSPICIOUS`) with automatic form-filling strictly blocked on `SUSPICIOUS` links.
6. **Academic Trust UI**: Non-generic design system using Tailwind CSS, shadcn/ui, avoiding excessive AI gradients or bloated animations.

---

## 5. Next Recommended Task

Commit the deadline changes with their migration and tests, then the lint configuration, CI checks and typed fixture changes. Exclude generated declarations, local design-tool state and the repository bundle. Physical-device testing remains pending. Keep public handoff disabled pending provider approval, deployed transport and target-host checks.
