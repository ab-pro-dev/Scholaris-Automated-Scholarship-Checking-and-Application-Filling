# Scholaris — Development Roadmap & Tasks

This document defines the actionable, phased development roadmap for **Scholaris** (formerly ASCAF).  
Tasks must be executed sequentially following their defined dependencies.  
**Rule:** Only mark a task `Completed` after its acceptance criteria have been verified with real tests and checks.

---

## Scholaris Intelligence Upgrade · Phase 1

- **Completed locally** — Task 1: [Live AI provider verification](PROGRESS.md#phase-1--live-ai-provider-verification-2026-12-29). Each provider independently returned schema-valid synthetic scholarship data through the shared AI service with explicitly loaded root settings. This does not verify automatic failover or deployed routes.
- **Completed locally** — Task 2: [Shared AI configuration](DEPLOYMENT.md#2-required-production-environment-variables). Verified development settings, provider defaults, overrides, controller wiring and Compose isolation.
- **Completed locally** — Task 3: Report local, complete, partial and unavailable AI matching separately from outstanding required answers. Verified saved counts, preserved edits and review messages at four widths.
- **Verified locally** — Task 4: Simulated Gemini 503 triggered live OpenRouter fallback. The valid response passed schema validation and was recorded as OPENROUTER/FALLBACK. Attribution defects found here were addressed in Task 5.
- **Completed locally** — Task 5: Report the responding model and provider, preserve usage on rejected structured responses, and distinguish audit persistence failures from provider failures.
- **Completed locally** — Task 6: Verified routed pricing and shared per-process quota controls, including concurrent requests and public fallback. See [operational limits](DEPLOYMENT.md#2-required-production-environment-variables).
- **Verified locally** — Task 7: [AI privacy findings](PROGRESS.md#phase-1--ai-privacy-verification-2026-12-29). Intercepted provider requests and exercised error logging with synthetic records.
- **Completed locally** — Task 8: Reduced matching and essay payloads, masked all prompt channels, removed URL secrets and sanitized validation errors. Original synthetic markers were absent on repeat checks. Free-text masking is not a guarantee of anonymity.
## Scholaris Intelligence Upgrade · Phase 2

- **Completed locally** — Task 1: [Scholarship-checker baseline](PROGRESS.md#phase-2--scholarship-checker-baseline-2026-12-29). Both paths initially matched 11 of 16 synthetic labels.
- **Completed locally** — Task 2: [Payment and password checks](PROGRESS.md#phase-2--payment-and-password-checks-2026-12-29). Both paths matched 15 of 16 labels after correcting two missed demands and two false alarms.
- **Completed locally** — Task 3: [Scholarship evidence context](PROGRESS.md#phase-2--scholarship-evidence-context-2026-12-29). Both paths matched all 16 synthetic labels, including the unrelated tuition schedule.
- **Completed locally** — Task 4: [Live checker evaluation](PROGRESS.md#phase-2--live-checker-evaluation-2026-12-29). Four official pages reviewed. Public AI changed neither reviewed verdict. Both signed-in AI responses failed validation.
- **Completed locally** — Task 5: [Signed-in output contract](PROGRESS.md#phase-2--signed-in-output-contract-2026-12-29). Both previously failing listings returned valid signed-in responses across live retries. Malformed replies still fail validation.
- **Completed locally** — Task 6: [Conditional eligibility](PROGRESS.md#phase-2--conditional-eligibility-2026-12-29). Live Gates Cambridge verification returned VERIFIED with rules alone and on both AI paths.
- **Completed locally** — Task 7: [Verification evidence selection](PROGRESS.md#phase-2--verification-evidence-selection-2026-12-29). Both Rhodes prompts included fees and stipend within 3,500 characters. The Gates Cambridge public summary included an unsupported funding claim.
- **Completed locally** — Task 8: [Award-specific funding checks](PROGRESS.md#phase-2--award-specific-funding-checks-2026-12-29). Guarded public summaries, saved verification text and funding updates. Checked Gates Cambridge and Rhodes live.
- **Completed locally** — Task 9: [Deadline validation](PROGRESS.md#phase-2--deadline-validation-2026-12-29). Signed-in verification now requires matching award, application cycle and date evidence before updating a deadline.
- **Completed locally** — Task 10: [Live deadline evaluation](PROGRESS.md#phase-2--live-deadline-evaluation-2026-12-29). Both current dates were extracted but neither was saved. All four controls correctly avoided a write.
- **Completed locally** — Task 11: [Deadline sections and closing times](PROGRESS.md#phase-2--deadline-sections-and-closing-times-2026-12-29). All six live cases matched across retries, including the exact Think Big cutoff.
- **Completed locally** — Task 12: [In-app deadline reminders](PROGRESS.md#phase-2--in-app-deadline-reminders-2026-12-29). Dashboard and tracker reminders now follow the browser calendar and exact cutoff instants.
- **Completed locally** — Task 13: [Proposed deadline precision migration](ARCHITECTURE.md#proposed-deadline-precision-migration). Reproduced the midnight ambiguity and reviewed storage, API, reminder and rollback requirements. No schema changes applied.
- **Completed locally** — Task 14: [Deadline precision rehearsal](PROGRESS.md#phase-2--deadline-precision-rehearsal-2026-12-30). Prepared the migration and tested fresh install, upgrade, rollback and constraints on disposable PostgreSQL only.
- **Completed locally** — Task 15: [Deadline precision readers](PROGRESS.md#phase-2--deadline-precision-readers-2026-12-30). Catalog, tracker, dashboard and review reads tested with exact, date-only and legacy records.
- **Completed locally** — Task 16: [Deadline precision writes](PROGRESS.md#phase-2--deadline-precision-writes-2026-12-30). Verified paired writes, repeat checks and concurrent edits on disposable PostgreSQL.
- **Completed locally** — Task 17: [Live deadline precision evaluation](PROGRESS.md#phase-2--live-deadline-precision-evaluation-2026-12-30). All six public-page decisions matched after one fetch retry. Five reached Gemini.
- **Completed locally** — Task 18: [Read-only migration preflight](PROGRESS.md#phase-2--read-only-migration-preflight-2026-12-30). The configured database matches the original baseline but lacks migration history. Rollout remains blocked. Production is unverified.
- **Completed locally** — Task 19: [Local backup and restored upgrade](PROGRESS.md#phase-2--local-backup-and-restored-upgrade-2026-12-30). Restored a private backup, verified the baseline and applied four migrations on the isolated copy. All original values were preserved.
- **Completed locally** — Task 20: [Local database upgrade](PROGRESS.md#phase-2--local-database-upgrade-2026-12-30). Registered the original baseline and applied all four upgrades. Verified data preservation, schema, checksums, constraints and Prisma reads.
- **Completed locally** — Task 21: [Local API and dashboard smoke test](PROGRESS.md#phase-2--local-api-and-dashboard-smoke-test-2026-12-30). Chromium verified cookie sessions, reminders, scholarship details, tracking and review against the upgraded database.
- **Completed locally** — Task 22: [Deadline regression fixes](PROGRESS.md#phase-2--deadline-regression-fixes-2026-12-30). Preserved exact first-hour UK summer cutoffs and corrected the expired tracker assertion. All 781 workspace tests, five separately enabled integrations and 35 production browser checks passed. Web lint setup followed in Task 23.
- **Completed locally** — Task 23: [Workspace ESLint and CI](PROGRESS.md#phase-2--workspace-eslint-and-ci-2026-12-30). Root and web lint pass with zero warnings. Typed application code and test fixtures, corrected React effects and added CI lint enforcement.
- **Next proposed** — Commit the verified deadline and lint milestones, keeping unrelated local artifacts out of version control.

## Orbit frontend redesign

**In progress.** The user chose B · Orbit from the [concept study](design/scholaris-concepts.html) for the entire frontend. Follow the [rollout](DESIGN_SYSTEM.md#orbit-frontend-redesign).

- **Completed locally** — Shared identity, public checker, responsive header, sign-in and registration shell. Saved light-theme preferences remain available.
- **Completed locally** — Orbit dashboard and responsive workspace navigation. Verified status-based next steps, retry, new-student guidance and mobile access.
- **Completed locally** — Orbit scholarship workspace and eligibility results. Verified source evidence, suspicious-link blocking, missing details and empty criteria at three screen widths.
- **Completed locally** — Orbit student profile. Verified missing field shortcuts, editing, draft preservation, save retry and deletion confirmation.
- **Completed locally** — Orbit document vault. Verified upload review, file search, OCR status refresh and retry, signed downloads and deletion confirmation using intercepted requests.
- **Completed locally** — Orbit application tracking. Verified all nine statuses, missing items, provider search, deadline order and blocked listing behavior.
- **Completed locally** — Orbit application review. Verified independent answer edits, vault selection, AI draft handling, preview failure, manual portal access and expiring approval.
- **Completed locally** — [Cross-tab refresh handoff](CROSS_TAB_AUTH.md#web-lock-handoff-and-storage-delivery-2026-12-29). Verified delayed storage delivery and retained the one-refresh assertion across 60 two-tab runs.
- **Verified locally** — [Orbit release audit](DESIGN_SYSTEM.md#orbit-release-audit). All 35 built-client checks and five local handoff suites passed. Native screen-reader output remains unverified.
- **Completed locally** — Signed-in skip navigation. Verified first Tab, focus below the sticky header and subsequent content navigation at four widths.
- **Completed locally** — [Public result announcements](DESIGN_SYSTEM.md#orbit-release-audit). Orca logged all four checks, including an identical repeat and a check after reload.
- **Next** — Validate public checker keyboard and touch behavior on physical devices.

## Roadmap Overview

| Phase | Description | Status |
| :--- | :--- | :--- |
| **Phase 1** | Project Foundation & Monorepo Setup | Completed |
| **Phase 2** | Authentication & User Profile Management | In Progress |
| **Phase 3** | Document Vault & Text Extraction | Pending |
| **Phase 4** | Centralized Multi-Provider AI Service | Pending |
| **Phase 5** | Scholarship Ingestion & Authenticity Verification | Pending |
| **Phase 6** | AI Eligibility Checker | Pending |
| **Phase 7** | Browser Automation Engine (Playwright) | Completed |
| **Phase 8** | Semantic Field Matching & Form Filling | In Progress |
| **Phase 9** | Review Screen & User-Controlled Submission | Pending |
| **Phase 10** | Student Dashboard, Tracking & Admin Panel | Pending |
| **Phase 11** | End-to-End Integration, Security & Performance | Pending |
| **Phase 12** | Deployment & Infrastructure Readiness | Pending |
| **Phase 13** | Submission safety and database protection | In Progress |
| **Phase 14** | Scholarship verification and eligibility accuracy | In Progress |

---

## Phase 1: Project Foundation & Monorepo Setup

### TASK-000: Initial Project Management & Documentation Setup
- **Description**: Inspect requirements, set up `AGENTS.md`, `docs/PROJECT.md`, `docs/ARCHITECTURE.md`, `docs/TASKS.md`, and `docs/PROGRESS.md`.
- **Dependencies**: None
- **Priority**: High
- **Acceptance Criteria**:
  1. All 5 workflow documentation files created and populated with confirmed project data.
  2. Clear development roadmap and technical boundaries documented.
  3. Git status verified.
- **Status**: Completed

### TASK-001: Git Repository & Workspace Initialization
- **Description**: Initialize the Git repository, configure `.gitignore` (ignoring base specification), install pnpm, and create the root `package.json`, `pnpm-workspace.yaml`, and `.npmrc`.
- **Dependencies**: TASK-000
- **Priority**: High
- **Acceptance Criteria**:
  1. Git repo initialized on the main branch with clean initial state and remote origin configured.
  2. Root `.gitignore` includes `docs/ASCAF_spec.md`, `node_modules/`, `.env*`, `dist/`, `.next/`, `*.log`.
  3. `pnpm-workspace.yaml` configures `apps/*` and `packages/*`.
  4. Root `package.json` contains core workspace scripts (`build`, `lint`, `test`, `dev`, `check-types`).
- **Status**: Completed

### TASK-002: Base TypeScript & Shared Packages Setup
- **Description**: Establish shared packages (`packages/types`, `packages/shared`, `packages/validation`) and root `tsconfig.base.json`.
- **Dependencies**: TASK-001
- **Priority**: High
- **Acceptance Criteria**:
  1. `tsconfig.base.json` configured with strict type-checking and modern ECMAScript target.
  2. `packages/types` exports base DTOs and system enums.
  3. `packages/shared` exports shared constants, formatting utilities, and error definitions.
  4. `packages/validation` exports Zod schemas matching user, profile, and scholarship models.
  5. Type-checking passes cleanly across all workspace packages (`pnpm check-types`).
- **Status**: Completed

### TASK-003: Database Package & Prisma Schema Definition
- **Description**: Setup `packages/database`, initialize Prisma with PostgreSQL provider, and define the complete 21-entity relational schema.
- **Dependencies**: TASK-002
- **Priority**: High
- **Acceptance Criteria**:
  1. `packages/database/prisma/schema.prisma` contains all entities: `Users`, `UserProfiles`, `EducationRecords`, `LanguageSkills`, `Achievements`, `Experiences`, `Documents`, `Scholarships`, `ScholarshipSources`, `EligibilityRequirements`, `EligibilityResults`, `Applications`, `ApplicationFields`, `FieldMappings`, `MissingInformation`, `ApplicationDocuments`, `BrowserSessions`, `AutomationJobs`, `AIRequests`, `Notifications`, `AuditLogs`.
  2. Prisma validation succeeds (`prisma validate`).
  3. Generated Prisma Client exports cleanly for workspace consumption.
  4. Workspace type-check passes with 0 errors.
- **Status**: Completed

### TASK-004: Fastify API Application Skeleton
- **Description**: Scaffold `apps/api` with Fastify, TypeScript, basic plugins (CORS, sensible, rate-limit), health check endpoint, and Prisma integration.
- **Dependencies**: TASK-003
- **Priority**: High
- **Acceptance Criteria**:
  1. Fastify app starts cleanly with typed configuration.
  2. Health check route `GET /health` returns status `200 OK` with system uptime.
  3. Prisma client successfully connects or mocks in test mode.
  4. Automated API test verifies `GET /health`.
- **Status**: Completed

### TASK-005: Next.js Web Application Skeleton & Design System Tokens
- **Description**: Scaffold `apps/web` with Next.js 15 (App Router), Tailwind CSS, Lucide icons, and create `docs/DESIGN_SYSTEM.md`.
- **Dependencies**: TASK-002
- **Priority**: High
- **Acceptance Criteria**:
  1. Next.js app builds cleanly (`pnpm build`).
  2. Tailwind CSS configuration matches the academic-trust color palette and typography rules.
  3. `docs/DESIGN_SYSTEM.md` documents visual identity, colors, typography, and component guidelines.
  4. Landing page renders with verified responsive navigation and theme tokens.
- **Status**: Completed

### TASK-006: Local Infrastructure & Docker Compose Setup
- **Description**: Create `docker-compose.yml` for local development supporting PostgreSQL 16, Redis 7, and MinIO object storage.
- **Dependencies**: TASK-001
- **Priority**: Medium
- **Acceptance Criteria**:
  1. `docker-compose.yml` defines services: `postgres`, `redis`, `minio`.
  2. Environment variable templates (`.env.example`) provided with secure default ports and configuration keys.
  3. Connection scripts verify container connectivity.
- **Status**: Completed

---

## Phase 2: Authentication & User Profile Management

### TASK-007: Backend Authentication Module
- **Description**: Implement user registration, password hashing (argon2/bcrypt), email verification stub, login, JWT token issuance, and refresh token rotation in `apps/api/src/modules/auth`.
- **Dependencies**: TASK-004
- **Priority**: High
- **Acceptance Criteria**:
  1. `POST /api/v1/auth/register` creates user with hashed password and returns credentials.
  2. `POST /api/v1/auth/login` validates credentials and returns access + refresh tokens.
  3. `POST /api/v1/auth/refresh` renews access token.
  4. Authentication middleware properly blocks unauthorized requests to protected routes.
  5. Automated integration tests verify all auth endpoints and error flows (invalid passwords, duplicate emails).
- **Status**: Completed

### TASK-008: Backend Student Profile Management APIs
- **Description**: Implement CRUD endpoints for personal profile, education history, language skills, achievements, and work experience.
- **Dependencies**: TASK-007
- **Priority**: High
- **Acceptance Criteria**:
  1. `GET /api/v1/profile` and `PUT /api/v1/profile` manage personal and contact details.
  2. `GET/POST/PUT/DELETE /api/v1/profile/education` handles multi-tier academic history.
  3. `GET/POST/PUT/DELETE /api/v1/profile/languages` handles language proficiency.
  4. `GET/POST/PUT/DELETE /api/v1/profile/achievements` and `experiences` work with ownership checks.
  5. Automated integration tests verify full profile lifecycle and cross-tenant isolation.
- **Status**: Completed

### TASK-009: Frontend Authentication & Student Profile UI
- **Description**: Build user login, register, and comprehensive multi-tab profile management UI in `apps/web` using shadcn/ui and TanStack Query.
- **Dependencies**: TASK-005, TASK-008
- **Priority**: High
- **Acceptance Criteria**:
  1. Login and registration pages with client-side Zod validation and clean error feedback.
  2. Profile dashboard with tabs: Personal Info, Education, Languages, Achievements, and Work Experience.
  3. Responsive layouts across desktop and mobile.
  4. Real API integration saving and retrieving profile information.
- **Status**: Completed

---

## Phase 3: Document Vault & Text Extraction

### TASK-010: S3/MinIO Object Storage & Presigned Upload Service
- **Description**: Implement document upload service in `apps/api/src/modules/documents` supporting presigned S3 URLs, MIME type validation, and file metadata tracking.
- **Dependencies**: TASK-007, TASK-006
- **Priority**: High
- **Acceptance Criteria**:
  1. `POST /api/v1/documents/presigned-upload` generates secure presigned upload URLs with strict file size/MIME limits.
  2. `POST /api/v1/documents/confirm-upload` records document record in PostgreSQL.
  3. `GET /api/v1/documents/:id/download` provides short-lived presigned download URLs.
  4. Private documents are inaccessible without user JWT.
- **Status**: Completed

### TASK-011: Document Text & Metadata Extraction Worker
- **Description**: Implement asynchronous document parser using BullMQ to extract plain text and structural data from uploaded PDFs and DOCX files.
- **Dependencies**: TASK-010
- **Priority**: Medium
- **Acceptance Criteria**:
  1. BullMQ job triggers on document upload.
  2. Text extracted from PDFs/DOCX and stored in `Documents.extractedText`.
  3. Handles corrupt or password-protected files gracefully without crashing worker.
- **Status**: Completed

### TASK-012: Frontend Document Vault UI
- **Description**: Build document management interface in `apps/web` allowing drag-and-drop upload, categorization, extraction status viewing, and document replacement.
- **Dependencies**: TASK-009, TASK-010
- **Priority**: High
- **Acceptance Criteria**:
  1. Drag-and-drop upload zone with progress indicators.
  2. Document list categorized by type (Transcripts, CV, Certificates, Recommendation Letters).
  3. Document preview modal and secure download action.
- **Status**: Completed

---

## Phase 4: Centralized Multi-Provider AI Service

### TASK-013: AI Provider Package (`packages/ai`)
- **Description**: Build unified AI orchestration client with Google Gemini API (primary) and OpenRouter API (fallback), supporting structured JSON schemas, PII anonymization, and error handling.
- **Dependencies**: TASK-002
- **Priority**: High
- **Acceptance Criteria**:
  1. Gemini provider handles structured output queries using native schema enforcement.
  2. OpenRouter provider serves as automatic fallback on rate limit, timeout, or provider failure.
  3. Anonymization utility masks sensitive PII before prompt submission.
  4. Unit tests with mocked LLM responses verify fallback logic and schema validation.
- **Status**: Completed

### TASK-014: AI Token Usage & Cost Auditing
- **Description**: Implement logging and token usage tracking stored in the `AIRequests` table for administrative review and cost controls.
- **Dependencies**: TASK-013, TASK-003
- **Priority**: Medium
- **Acceptance Criteria**:
  1. Every prompt execution logs model, prompt tokens, completion tokens, latency, and status in `AIRequests`.
  2. Rate limiter protects against accidental LLM billing spikes.
- **Status**: Completed

---

## Phase 5: Scholarship Ingestion & Authenticity Verification

### TASK-015: URL Ingestion & SSRF Protection
- **Description**: Implement scholarship URL submission with rigorous SSRF protection, domain resolution check, and initial DOM content retrieval.
- **Dependencies**: TASK-004
- **Priority**: High
- **Acceptance Criteria**:
  1. `POST /api/v1/scholarships/analyze` validates URL syntax and rejects private/loopback/cloud metadata IP addresses.
  2. Fetches web content with timeout and safe size limits.
  3. Creates `Scholarships` record with status `PENDING`.
- **Status**: Completed

### TASK-016: AI Authenticity Verification Engine
- **Description**: Build verification pipeline analyzing domain credibility, institutional affiliation, and scam indicators, classifying results into `VERIFIED`, `UNCERTAIN`, or `SUSPICIOUS`.
- **Dependencies**: TASK-013, TASK-015
- **Priority**: High
- **Acceptance Criteria**:
  1. Checks domain against known university domains and verified scholarship directories.
  2. AI prompt analyzes page for red flags (upfront fee, phishing, suspicious contact emails).
  3. Generates structured verdict with confidence score and evidence notes in `ScholarshipSources`.
  4. Prevents automatic form-filling on any scholarship marked `SUSPICIOUS`.
- **Status**: Completed

### TASK-017: Frontend Scholarship Verification & Results UI
- **Description**: Implement scholarship submission form and detailed authenticity verification result card in `apps/web`.
- **Dependencies**: TASK-005, TASK-016
- **Priority**: High
- **Acceptance Criteria**:
  1. URL input form with immediate format validation.
  2. Visual status badge (`VERIFIED` green, `UNCERTAIN` yellow, `SUSPICIOUS` red).
  3. Evidence breakdown drawer displaying institutional corroboration and risk warnings.
- **Status**: Completed

---

## Phase 6: AI Eligibility Checker

### TASK-018: Scholarship Requirement Extraction
- **Description**: Extract structured eligibility requirements (nationality, age, GPA, education level, major, language test scores) from verified scholarship content using Gemini.
- **Dependencies**: TASK-016
- **Priority**: High
- **Acceptance Criteria**:
  1. Converts unstructured scholarship text into normalized `EligibilityRequirements` rows.
  2. Accurately identifies whether each criterion is mandatory or preferred.
- **Status**: Completed

### TASK-019: Eligibility Matching & Scoring Service
- **Description**: Compare parsed scholarship requirements against student profile and generate eligibility report (`ELIGIBLE`, `INELIGIBLE`, `INSUFFICIENT_INFO`).
- **Dependencies**: TASK-008, TASK-018
- **Priority**: High
- **Acceptance Criteria**:
  1. Evaluates each requirement against student's education, nationality, age, and language scores.
  2. Generates comprehensive breakdown of satisfied, failed, and unconfirmed criteria in `EligibilityResults`.
  3. Provides clear, human-understandable explanation of results without hallucination.
- **Status**: Completed

### TASK-020: Frontend Eligibility Report UI
- **Description**: Build eligibility summary card in `apps/web` displaying requirement checklist, match score, and missing profile items.
- **Dependencies**: TASK-017, TASK-019
- **Priority**: High
- **Acceptance Criteria**:
  1. Visual requirement checklist showing green checkmarks for met criteria and warnings for missing data.
  2. One-click link to update profile if an eligibility requirement is unfulfilled due to missing info.
- **Status**: Completed

---

## Phase 7: Browser Automation Engine (Playwright)

### TASK-021: Playwright Browser Worker Infrastructure (`apps/browser-worker`)
- **Description**: Set up isolated Chromium worker service executing BullMQ jobs with strict resource limits and error capture.
- **Dependencies**: TASK-006, TASK-002
- **Priority**: High
- **Acceptance Criteria**:
  1. Playwright launches isolated Chromium browser contexts with ephemeral storage.
  2. Sandboxed execution blocks access to internal IP addresses.
  3. Captures screenshots and session state on error.
- **Status**: Completed

### TASK-022: Form Detection & DOM Analysis
- **Description**: Implement Playwright form detector that traverses scholarship pages, classifies input controls (text, select, radio, checkbox, file), and extracts labels and instructions.
- **Dependencies**: TASK-021
- **Priority**: High
- **Acceptance Criteria**:
  1. Detects form inputs across single-page and multi-page forms.
  2. Maps DOM selectors, element types, and human-readable field labels to `ApplicationFields`.
  3. Handles dynamic JavaScript-rendered forms with proper wait-for-selector logic.
- **Status**: Completed

### TASK-023: Interactive User Login & CAPTCHA Handoff Protocol
- **Description**: Implement session pause/resume mechanism allowing students to manually log into external portals or solve CAPTCHA before automation resumes.
- **Dependencies**: TASK-022
- **Priority**: High
- **Acceptance Criteria**:
  1. Worker detects login wall or CAPTCHA and transitions `BrowserSessions` status to `PAUSED_FOR_USER`.
  2. User receives notification with instructions to interact with session.
  3. Automation resumes only after user signals successful authentication.
  4. External account credentials are never logged or stored by Scholaris.
- **Status** In progress. TASK-041 supports manual completion and public retry. The [offline portal pilot](INTERACTIVE_HANDOFF.md) verified confirmed reads, draft handoff, independent shutdown, recovery and [dashboard launch](VIEWER_TRANSPORT.md). The [host controller and supervisor](DEPLOYMENT.md#dedicated-handoff-sandbox-supervision) passed the local production-image smoke test. The synthetic policy is tested. Chevening remains manual-only after public guidance review. The [connected revocation suite](AUTH_CUTOVER.md#test-the-connected-flow) verified local shutdown and release ordering for four interruptions. The local dashboard also passed keyboard retry and manual fallback checks for failed login, wrong or expired codes and an unsupported CAPTCHA screen. The [startup suite](AUTH_CUTOVER.md#test-the-connected-flow) verified blocked popups, cancellation after a socket drop or lost reservation response, isolation across logins, expiry fallback and fresh launch. The two-tab concurrency suite verified exclusive attachment, cancellation isolation and retry after shutdown. All five connected suites passed with [`pnpm test:handoff`](AUTH_CUTOVER.md#test-the-connected-flow), including default build restoration. Provider approval, deployed transport and target-host checks remain pending.

---

## Phase 8: Semantic Field Matching & Form Filling

### TASK-024: AI Semantic Field Matching Engine
- **Description**: Match discovered application fields to student profile data and uploaded documents using AI schema mapping.
- **Dependencies**: TASK-013, TASK-022
- **Priority**: High
- **Acceptance Criteria**:
  1. Maps form fields to profile data with confidence score and explicit source attribution.
  2. Flags unmapped mandatory fields in `MissingInformation`.
  3. Never fabricates personal details; flags missing values for user attention.
- **Status**: Completed

### TASK-025: Missing Information & AI Essay Drafting Assistant
- **Description**: API endpoints and UI flow to prompt the user for missing fields and offer AI-assisted personal statement drafting with required user editing.
- **Dependencies**: TASK-024
- **Priority**: High
- **Acceptance Criteria**:
  1. `GET/PUT /api/v1/applications/:id/missing-info` gathers missing responses.
  2. `POST /api/v1/applications/:id/draft-essay` drafts motivation letter based on user's background.
  3. UI marks AI-generated drafts clearly and requires explicit student review and edit.
- **Status**: Completed

### TASK-026: Automated Form Field Filling & Document Attachment
- **Description**: Browser worker executes automated typing, dropdown selection, radio/checkbox toggling, and file uploading using mapped data.
- **Dependencies**: TASK-021, TASK-024, TASK-010
- **Priority**: High
- **Acceptance Criteria**:
  1. Fills form fields accurately based on verified mappings.
  2. Downloads user documents securely from S3 and uploads them to target file inputs.
  3. Stops short of final submission and saves draft state.
  4. Captures screenshot of filled form for review.
- **Status**: Completed

---

## Phase 9: Review Screen & User-Controlled Submission

### TASK-027: Pre-Submission Application Review Interface
- **Description**: Build full application review screen in `apps/web` displaying all auto-filled values, attached files, AI-generated content, and external form preview screenshots.
- **Dependencies**: TASK-005, TASK-026
- **Priority**: High
- **Acceptance Criteria**:
  1. Complete view of every field value with source origin (Profile vs AI Draft vs User Input).
  2. In-place editable inputs allowing the user to modify any value.
  3. List of selected documents with preview options.
  4. Prominent warning and validation summary if any mandatory item is unresolved.
- **Status**: Completed

### TASK-028: Explicit User Authorization & Submission Execution
- **Description**: Implement mandatory human-in-the-loop authorization gate and browser worker submission trigger with DOM verification of success.
- **Dependencies**: TASK-027, TASK-026
- **Priority**: High
- **Acceptance Criteria**:
  1. `POST /api/v1/applications/:id/approve` records user digital consent with timestamp.
  2. `POST /api/v1/applications/:id/submit` instructs browser worker to click final submit button only after explicit approval is verified.
  3. Worker captures submission confirmation page screenshot and verification evidence.
  4. Application status updates to `SUBMITTED` or `SUBMISSION_FAILED` with real evidence.
- **Status**: Completed

---

## Phase 10: Student Dashboard, Tracking & Admin Panel

### TASK-029: Student Application Tracking Dashboard
- **Description**: Build comprehensive student tracking dashboard in `apps/web` showing active applications, deadlines, verification status badges, and history.
- **Dependencies**: TASK-028
- **Priority**: High
- **Acceptance Criteria**:
  1. Displays metrics: Total Applications, Under Review, Awaiting Approval, Submitted.
  2. Deadline calendar / list with upcoming scholarship due dates.
  3. Filterable application table with quick links to review or status details.
- **Status**: Completed

### TASK-030: Administrative Monitoring & System Metrics
- **Description**: Implement admin dashboard in `apps/web` and `apps/api` for monitoring queue health, browser worker status, AI provider quotas, and audit logs.
- **Dependencies**: TASK-029, TASK-014
- **Priority**: Medium
- **Acceptance Criteria**:
  1. Overview of BullMQ job counts, failed jobs, and active workers.
  2. AI usage metrics (token spend per provider, latency, fallback rate).
  3. Audit log explorer with filtering by user or action.
  4. Admin role guard strictly enforced on all admin endpoints.
- **Status**: Completed

---

## Phase 11: End-to-End Testing & Security Hardening

### TASK-031: Comprehensive Integration & E2E Testing Suite
- **Description**: Implement end-to-end test suite using controlled mock scholarship portals to test the full lifecycle from URL submission to explicit submission.
- **Dependencies**: TASK-028, TASK-029
- **Priority**: High
- **Acceptance Criteria**:
  1. Mock scholarship web portal with multiple input types and file upload.
  2. E2E test runs full flow: URL entry -> verification -> eligibility -> form filling -> approval -> submission.
  3. All tests pass in CI/local headless mode.
- **Status**: Completed

### TASK-032: Security & Privacy Audit
- **Description**: Conduct comprehensive security audit covering SSRF, tenant isolation, S3 bucket privacy, PII masking in AI prompts, and rate limiting.
- **Dependencies**: TASK-031
- **Priority**: High
- **Acceptance Criteria**:
  1. Penetration test attempts for cross-user document access and profile viewing fail with 403 Forbidden.
  2. SSRF payloads against internal subnets blocked.
  3. Prompt audit confirms no unmasked passport numbers or sensitive credentials sent to AI.
- **Status**: Completed

---

## Phase 12: Production Preparation & Deployment

### TASK-033: Production Containerization & CI/CD Setup
- **Description**: Create optimized multi-stage Dockerfiles for `apps/api`, `apps/web`, and `apps/browser-worker`, along with GitHub Actions CI pipeline.
- **Dependencies**: TASK-031
- **Priority**: Medium
- **Acceptance Criteria**:
  1. Lightweight, secure Docker images build successfully.
  2. CI workflow runs type checks, linter, and automated test suite on every commit/PR.
  3. Production environment configuration guidelines documented.
- **Status**: Completed


---

## Phase 13: Submission safety and database protection

### TASK-034: Reliable submission confirmation
- **Depends on** TASK-028
- **Status** Completed locally. Chromium lifecycle, receipt, validation, ambiguity and duplicate-click checks passed with fixtures.
- **Acceptance criteria**
  1. Require a new explicit portal receipt and save its reference, screenshot and submission time while preserving consent notes.
  2. Route validation failures, timeouts and ambiguous post-click outcomes to manual review without reporting success or repeating the same job's click.
  3. Verify success, failure and ambiguity with controlled fixtures only. Run the local Chromium lifecycle test before marking complete.

### TASK-035: Expire submission approval (P02)
- **Status** Completed locally. Chromium verified expiry, draft retention and fresh consent against the built web client. API and worker checks passed.
- **Acceptance criteria**
  1. Require affirmative consent, a signed name and explicit final confirmation.
  2. Reject missing, future, malformed and expired approvals. Use a ten-minute window from the server's signature time.
  3. Check the stored approval at the worker claim and cap the click wait at expiry.
  4. Show expiry and allow fresh consent on the review page. Verify this transition in a browser.

### TASK-036: Separate production startup from database migrations (P03)
- **Status** Completed locally. Both [API images](DEPLOYMENT.md#test-the-api-images-locally) started without schema changes. Repeat migration and schema checks passed on disposable PostgreSQL. Hosted CI has not run.
- **Acceptance criteria**
  1. Both production API commands start the server without changing the database schema.
  2. Provide an offline-generated baseline and document deployment, existing database checks, approval and recovery.
  3. Verify repeat deployment and schema alignment on disposable PostgreSQL in CI.


---

## Phase 14: Scholarship verification and eligibility accuracy

### TASK-037: Require current page evidence for scholarship verification (P04)
- **Status** Completed locally. API checks passed. Reviewed readable and unreadable results in Chrome at 390px and 1280px.
- **Acceptance criteria**
  1. Public and authenticated checks cannot verify a listing from a domain or saved summary alone.
  2. Failed or insufficient inspections return UNCERTAIN unless fraud evidence warrants SUSPICIOUS. URL safety rejections remain blocked.
  3. Explain missing evidence and test failed, blocked, sparse, suspicious and readable pages, redirects and timeouts.


## TASK-038 — Browser isolation (P05)

### TASK-038A: Worker request and document protections
- **Status** Implemented and verified with controlled fixtures. Real Chromium navigation checks passed under TASK-038C.
- Reject unsafe job navigation, disallowed routed requests and DNS answer sets containing restricted addresses. Disable service workers and WebSocket connections in automation contexts.
- Scope application and document lookup to the student, read bounded objects from the configured vault, and fail on attachment errors without using stored download URLs.
- Verify real Playwright request behavior when Chromium can launch.

### TASK-038B: Separate Chromium from the automation controller
- **Status** Completed on the local Docker host. Verified remote fixture upload, failure during preview, saved answer retention, refusal to launch locally and reconnection for the next preview.
- Verify the locked browser runtime, controller startup, recovery from disconnects and remote fixture upload using the deployment checks.
- Keep storage credentials, database and queue access in the controller. Provide a private Playwright connection to a separate browser container.

### TASK-038C: Enforce and verify network isolation
- **Status** Completed on the local Docker host on 2026-12-21. The production Compose smoke test passed with public HTTPS enabled. Repeat on each deployment host.
- Run the browser isolation job and verify supported public navigation on the target host before marking complete.
- Restrict internet egress at connection time and verify browser isolation from internal services, private ranges and metadata while preserving supported scholarship workflows.

## TASK-039 — Application automation (P06)

### TASK-039A: Connect application creation to form extraction
- **Status** Completed. Disposable database, Redis, browser fixture and review-page checks passed locally.
- Reserve one extraction for a student's new or empty draft, preserve existing fields and report queue failures. Save field definitions without filling or submitting anything.
- Verify concurrent starts with disposable PostgreSQL and Redis, then process the queued payload against a Chromium fixture. Check preparing and manual action states on the review page.

### TASK-039B: Match extracted form fields to student data
- **Status** Completed. Automatic matching, manual answers and browser progress checks passed locally.
- Match completed extractions against the owner's profile and document metadata. Keep external AI matching student-initiated. Ask for unresolved required answers and preserve edits during rematching.
- Keep the PostgreSQL, Redis and Chromium fixture in CI and check matching status and prompts in a browser.

### TASK-039C: Preview reviewed answers and track progress
- **Status** Completed for single-page private previews. Local integration, browser checks, builds and type checks passed.
- Queue only owned, ready applications. Enter answers offline, show progress and return the private preview for review. Require another preview after edits.
- The preview session closes without saving or submitting to the remote portal. TASK-039D verifies the reviewed form in the separate submission session.

### TASK-039D: Verify reviewed answers before final submission
- **Status** Completed for supported single-page forms. Verified with local portal fixtures only.
- Bind explicit consent to the latest verified preview. Restore answers and files offline in a new browser context. Compare the resulting controls, file contents, destination and submit action with that preview.
- Recheck consent, job ownership, expiration and live controls before the click. Require a fresh signature on a pre-click failure. Never replay an uncertain click.

### TASK-040: Recover interrupted automation jobs
- **Status** Completed and verified locally with disposable PostgreSQL, Redis, object storage and a controlled browser fixture.
- Restore lost extraction and preview dispatches, allow one replacement after a worker interruption and retire stale browser sessions. Preserve healthy jobs and user pauses.
- Clear prior approval on interrupted submissions. Require manual verification whenever a click cannot be ruled out. Never automatically requeue a submission.

### TASK-041: Recover safely from portal verification challenges
- **Status** Completed for manual completion and fresh public form checks. Continuing inside an authenticated remote browser remains outside this implementation.
- Link students to the application review page and a validated portal destination. Explain the limits of the closed browser.
- Require explicit confirmation and ownership of the latest paused extraction. Retire it once and reserve a new extraction with a distinct job ID. Never replay a preview or submission.
- Verified with concurrent PostgreSQL and Redis requests, endpoint and worker tests, and keyboard checks at mobile and desktop sizes.

### TASK-042: Design interactive portal handoff
- **Status** Design completed. [Proposal](INTERACTIVE_HANDOFF.md) awaiting review. Runtime access remains disabled.
- Defined browser ownership, authorization, credential handling, expiration, cancellation, extraction limits and verification gates. Reviewed against the existing worker, pause endpoint and recovery scanner.

### TASK-042A: Test the proposed handoff lifecycle locally
- **Status** Completed for the test-only model. All 41 lifecycle cases and a strict TypeScript check passed.
- Use in-memory TypeScript adapters and a fake clock to test ownership, single-use access, confirmation, cancellation, expiry and concurrent operations. Keep the test disconnected from public portals and production infrastructure.

### TASK-042B: Verify same-browser continuity on a synthetic portal
- **Status** Completed locally. Five Chromium scenarios passed against an intercepted portal. Live access remains disabled.
- Use a local Playwright fixture and synthetic session markers. Verify the same context reaches a protected form, a fresh context cannot, and a confirmed metadata read ends the session without application writes. No real credentials, public sites, streaming or production routes.

### TASK-042C: Verify handoff privacy and application write restrictions
- **Status** Completed for the offline fixture. Nine additional Chromium cases passed. Production privacy and sandbox teardown remain unverified.
- Add local negative tests for synthetic secret markers, prohibited captures and attempted application writes, including autosave and redirects. Keep all portal traffic intercepted.

### TASK-042D: Verify handoff sandbox destruction and reuse
- **Status** Completed locally with Docker Engine 29.10.2. Graceful shutdown and forced termination both passed the clean replacement check.
- Run a disposable local Docker browser with synthetic session markers. Verify shutdown, forced termination and a clean replacement before allowing slot reuse. Keep the live viewer disabled.

### TASK-042E: Review live viewer transport and access controls
- **Status** [Design review completed](VIEWER_TRANSPORT.md). Runtime implementation remains disabled. Fresh authentication and server-side revocation are prerequisites.
- Specify the viewer connection, grant redemption, revocation, origin checks and privacy tests before implementing any live transport. Keep real portal access disabled.

### TASK-042F: Simulate the viewer protocol locally
- **Status** Completed for the disconnected model. All 43 protocol tests and 41 lifecycle tests passed.
- Use fake channels, synthetic owners and a fake clock. Test socket-bound grant redemption, expiry, freeze, revocation, stale events and the silent partition limit. No listeners, real tokens, credentials or production changes.

### TASK-042G: Design server-side login sessions and revocation
- **Status** [Design completed](LOGIN_SESSIONS.md). No session migration, authentication or viewer changes have been applied.
- Define how Scholaris tracks original sign-in time, refresh, logout and account disablement across devices. Cover viewer revocation, existing sessions and rollout. Design only.

### TASK-042H: Simulate login sessions and revocation
- **Status** [Completed locally](LOGIN_SESSIONS.md). Verified with 27 session tests and 44 viewer protocol tests.
- Use a fake clock and synthetic identities to test independent browser logins, freshness, refresh races, single and global logout, account disablement and viewer revocation. No listeners, real tokens, database migrations or runtime changes.

### TASK-042I: Plan the login session schema and migration
- **Status** [Design completed](LOGIN_SESSION_MIGRATION.md). No migration generated or applied.
- Document additive Prisma records, constraints, retention, rollout, rollback and disposable PostgreSQL verification. Keep the schema, existing data and runtime unchanged.

### TASK-042J: Draft and rehearse the additive session migration
- **Status** [Completed locally](LOGIN_SESSION_MIGRATION.md). Fresh and seeded PostgreSQL 16 rehearsals passed.
- Update the Prisma schema, prepare a new migration and verify fresh installation, seeded upgrade, constraints and rollback on disposable PostgreSQL 16 only. No shared database writes, API changes or authentication cutover.

### TASK-042K: Verify concurrent session transactions
- **Status** [Completed locally](LOGIN_SESSION_MIGRATION.md). All 12 transaction races passed on disposable PostgreSQL 16.16.
- Use independent PostgreSQL clients and synthetic records to race refresh, logout and epoch changes, including expiry during a lock wait. Test-only work on disposable databases. No shared writes or runtime changes.

### TASK-042L: Verify session retention and cleanup
- **Status** [Completed locally](LOGIN_SESSION_MIGRATION.md). Tested 506 sessions and 1,012 credentials on disposable PostgreSQL 16.16.
- Exercise bounded cleanup on disposable PostgreSQL. Check expiry boundaries, locked rows, retry after interruption, cascading deletion and retention of unexpired revoked logins. No scheduled jobs or shared database writes.

### TASK-042M: Verify authentication response compatibility
- **Status** [Completed locally](LOGIN_SESSION_MIGRATION.md). Fastify compatibility passed on fresh and upgraded PostgreSQL 16.16 databases.
- Exercise existing Fastify authentication responses against the migrated disposable database with synthetic users. Verify JSON serialization and ensure internal session fields and refresh verifiers stay out of public account data. No authentication cutover or shared database writes.

### TASK-042N: Run the session migration rehearsal in CI
- **Status** [Completed locally](../.github/workflows/ci.yml). Hosted execution remains unverified.
- Add the existing disposable runner to the CI workflow after Prisma generation. Verify workflow syntax, isolation and failure propagation locally. No shared database writes or authentication changes.

### TASK-042O: Plan the authentication cutover
- **Status** [Design completed](AUTH_CUTOVER.md). No runtime or deployment changes.
- Map API and web credential handling, compatibility gates and recovery steps to the current implementation. Identify decisions needed before enabling session enforcement. Documentation only.

### TASK-042P: Prevent automatic replay of web mutations
- **Status** [Completed locally](../apps/web/test/auth-retry.test.ts). All 15 web retry tests passed.
- Restrict automatic 401 retries in authenticatedFetch to safe reads. Test that approval, submission and other writes are sent at most once and that 403 and 503 responses do not trigger refresh. Keep the current token transport.

### TASK-042Q: Guard against stale web authentication responses
- **Status** [Completed locally](../apps/web/test/auth-retry.test.ts). Verified with 36 web tests and a two-tab browser check.
- Test delayed refresh and profile replies across local sign-out and account changes. Prevent obsolete replies from restoring old credentials, clearing newer sessions or retrying reads as another account. Preserve the existing token transport.

### TASK-042R: Coordinate simultaneous refresh requests within one tab
- **Status** [Completed locally](../apps/web/test/auth-retry.test.ts). Verified with 43 web tests and Chrome dashboard checks.
- Share one in-flight refresh among concurrent requests for the same login. Verify logout, account switching, failure recovery and one-attempt writes. Keep cross-tab locking and credential migration separate.

### TASK-042S: Distinguish refresh outages from invalid credentials
- **Status** [Completed locally](AUTH_CUTOVER.md). API, web and browser recovery checks passed.
- Preserve the current login on temporary refresh failures. Verify that concurrent callers receive a retryable error, invalid credentials still end the session, and writes are never replayed. Keep cross-tab coordination separate.

### TASK-042T: Plan cross-tab authentication coordination
- **Status** [Design completed](CROSS_TAB_AUTH.md). Local Chrome baseline and browser capability checks passed.
- Define how tabs coordinate refresh, sign-in and logout, recover from closed tabs and handle unsupported browsers. Cover both the current transport and the proposed HttpOnly cookie transition. Design only.

### TASK-042U: Simulate cross-tab authentication coordination
- **Status** [Completed locally](CROSS_TAB_AUTH.md). All 36 two-tab scenarios and 50 existing web tests passed.
- Model two tabs with synthetic state and deterministic lock ordering. Test concurrent refresh, logout, account replacement, interrupted operations and unsupported coordination. Test-only work with no browser, transport or server changes.

### TASK-042V: Rehearse coordination in two real browser tabs
- **Status** [Completed locally](CROSS_TAB_AUTH.md). All 11 isolated Chromium cases passed three consecutive runs.
- Use an isolated browser fixture with synthetic credentials and intercepted requests to verify Web Locks, sibling signals, lock-holder closure and stale replies. No production listeners, credential migration or server changes.

### TASK-042W: Coordinate web logout and account changes across tabs
- **Status** [Completed locally](CROSS_TAB_AUTH.md). Verified in two Chrome tabs with and without BroadcastChannel.
- Add non-secret login revisions and sibling notifications to the existing web client. Invalidate stale identity and requests on logout or account replacement. Verify with two tabs. Keep refresh locking, cookies and server changes separate.

### TASK-042X: Coordinate reusable JWT refresh across web tabs
- **Status** [Completed locally](CROSS_TAB_AUTH.md). Verified with 98 web tests and five two-tab Chrome scenarios.
- Use Web Locks when available and recheck login and refresh revisions before renewing. Test simultaneous 401s, timeout, holder closure and unsupported browsers. Preserve single-attempt writes and the current JWT transport.

### TASK-042Y: Automate built-client cross-tab regression checks
- **Status** [Completed locally](CROSS_TAB_AUTH.md). All five built-client scenarios passed twice.
- Add repeatable Playwright checks against the built web app with intercepted authentication calls. Cover simultaneous refresh, holder closure, outages, lock timeout and the unlocked fallback. Use synthetic accounts only.

### TASK-042Z: Run built-client authentication checks in CI
- **Status** [Completed locally](../.github/workflows/ci.yml). Web build, five browser checks and failure propagation verified. Hosted execution remains unverified.
- Build the web application and run the five Playwright scenarios in the existing verification job. Verify workflow syntax, ordering and failure propagation. No deployment changes.
