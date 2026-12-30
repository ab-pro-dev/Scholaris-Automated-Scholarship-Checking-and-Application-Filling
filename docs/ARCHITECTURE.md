# Scholaris — Technical Architecture Document

**System Name:** Scholaris (Intelligent Scholarship Verification & Application Assistant)  
**Architecture Style:** Modular Monorepo (pnpm workspaces)  
**Primary Language:** TypeScript (Node.js & Browser) with optional Python for specialized OCR  
**Version:** 1.0  
**Status:** Approved Technical Design

---

## 1. Technology Stack & Responsibilities

| Tier / Component | Technology | Primary Responsibility |
| :--- | :--- | :--- |
| **Frontend Web App** | Next.js 15+ (App Router), React 19, TypeScript | User dashboard, student profile, scholarship management, review & approval UI, responsive UX |
| **Frontend Styling & UI** | Tailwind CSS v4, shadcn/ui, Lucide Icons | Accessible, high-craft, non-generic UI system adhering to `docs/DESIGN_SYSTEM.md` |
| **Frontend State & Data** | TanStack Query v5, React Hook Form, Zod | Server-state caching, form validation, optimistic updates, real-time polling/SSE |
| **Backend API** | Fastify v5, TypeScript | REST API (`/api/v1`), auth, route plugins, job dispatching, business logic, validation |
| **Database & ORM** | PostgreSQL 16+, Prisma ORM | Relational data persistence, schema migrations, type-safe queries, relational integrity |
| **Job Queue & Cache** | Redis 7+, BullMQ | Background job orchestration (browser automation, AI tasks, document parsing) |
| **Browser Automation** | Playwright (Chromium) | Headless/headed browser sessions, form DOM analysis, automated input filling, manual portal completion |
| **Document Processing** | TypeScript (pdf-parse/pdfjs) + Python worker (PyMuPDF, Tesseract OCR) | Text extraction, OCR for scanned PDFs/images, metadata extraction |
| **File Storage** | S3-Compatible Object Storage (MinIO locally / AWS S3 or Cloudflare R2 in prod) | Encrypted storage for student transcripts, identity documents, and resumes |
| **AI Orchestration** | Custom `packages/ai` service | Google Gemini 2.5/Pro (primary) & OpenRouter (fallback), structured JSON outputs |
| **Package Manager** | pnpm (monorepo workspaces) | Fast, deterministic dependency management, shared packages |

---

## 2. Monorepo Project Structure

```
scholaris/
├── apps/
│   ├── web/                         # Next.js Frontend Application
│   │   ├── app/                     # Next.js App Router (pages & layouts)
│   │   │   ├── (auth)/              # Login, register, forgot-password
│   │   │   ├── (dashboard)/         # Student dashboard, profile, scholarships, applications
│   │   │   ├── (admin)/             # Admin monitoring and settings
│   │   │   └── api/                 # Next.js edge/proxy routes if needed
│   │   ├── components/              # Reusable UI components (shadcn + custom)
│   │   │   ├── ui/                  # Atomic shadcn primitives (button, dialog, input...)
│   │   │   ├── layout/              # Header, sidebar, shell, footer
│   │   │   └── modules/             # Profile forms, verification cards, review modal
│   │   ├── hooks/                   # Custom React hooks (useAuth, useApplicationProgress)
│   │   ├── lib/                     # Client utilities (api client, formatters)
│   │   └── types/                   # Frontend-specific types
│   │
│   ├── api/                         # Fastify Backend REST API
│   │   ├── src/
│   │   │   ├── config/              # Environment config, constants, security settings
│   │   │   ├── middleware/          # Auth guards, rate limiting, error handlers
│   │   │   ├── plugins/             # Fastify plugins (cors, jwt, swagger, prisma)
│   │   │   ├── modules/             # Domain modules (routes, controllers, services)
│   │   │   │   ├── auth/            # Registration, login, session, password reset
│   │   │   │   ├── users/           # User management
│   │   │   │   ├── profiles/        # Personal, family, language, achievements
│   │   │   │   ├── education/       # High school, university, postgraduate records
│   │   │   │   ├── documents/       # Uploads, metadata, S3 presigned URLs
│   │   │   │   ├── scholarships/    # URL ingestion, listing, detail
│   │   │   │   ├── verification/    # Domain & institution authenticity verification
│   │   │   │   ├── eligibility/     # AI eligibility matching & scoring
│   │   │   │   ├── applications/    # Application preparation, field mapping, review & approval
│   │   │   │   ├── automation/      # Browser job triggers & session coordination
│   │   │   │   ├── ai/              # AI controller & prompt execution
│   │   │   │   ├── notifications/   # In-app alerts and notifications
│   │   │   │   └── admin/           # Platform metrics & audit logs
│   │   │   └── server.ts            # Fastify application entry point
│   │
│   ├── browser-worker/              # Dedicated Playwright Worker Service
│   │   ├── src/
│   │   │   ├── browser/             # Chromium lifecycle, proxy & context management
│   │   │   ├── navigation/          # URL loader, redirect tracer, wait-for-ready
│   │   │   ├── form-detection/      # DOM analyzer, field classification, label matching
│   │   │   ├── field-filling/       # Text typing, dropdown selection, file upload
│   │   │   ├── sessions/            # Login and CAPTCHA challenge handling
│   │   │   └── jobs/                # BullMQ worker handlers (verify-url, fill-form, submit)
│   │   └── index.ts                 # Worker entrypoint
│   │
│   └── document-worker/             # Optional Python OCR & Document Extraction Service
│       ├── src/
│       │   ├── extraction/          # PyMuPDF & docx text extractors
│       │   ├── ocr/                 # Tesseract OCR pipeline for scanned records
│       │   └── worker.py            # Redis queue listener or FastAPI microservice
│       └── requirements.txt
│
├── packages/
│   ├── database/                    # Prisma ORM & Database Client
│   │   ├── prisma/
│   │   │   ├── schema.prisma        # Complete PostgreSQL relational schema
│   │   │   └── migrations/          # Version-controlled migrations
│   │   └── src/index.ts             # Exported PrismaClient instance & helpers
│   │
│   ├── shared/                      # Shared business constants, utility functions
│   │   └── src/index.ts
│   │
│   ├── types/                       # Shared TypeScript interfaces & DTOs
│   │   └── src/index.ts
│   │
│   ├── validation/                  # Shared Zod validation schemas (isomorphic)
│   │   └── src/index.ts
│   │
│   ├── ai/                          # Multi-Provider AI Service
│   │   ├── src/
│   │   │   ├── providers/
│   │   │   │   ├── gemini.ts        # Google Gemini implementation
│   │   │   │   └── openrouter.ts    # OpenRouter implementation
│   │   │   ├── model-selector.ts    # Cost, quota & latency dynamic router
│   │   │   ├── fallback.ts          # Automatic graceful fallback handling
│   │   │   ├── schemas/             # Structured JSON response schemas
│   │   │   └── ai-service.ts        # Unified public interface
│   │
│   └── queue/                       # Shared BullMQ queue definitions & Redis connection
│       └── src/index.ts
│
├── infrastructure/                  # Deployment & Local Dev Config
│   ├── docker/
│   │   ├── Dockerfile.api
│   │   ├── Dockerfile.web
│   │   └── Dockerfile.browser
│   ├── minio/                       # MinIO local storage setup
│   └── scripts/                     # Seed scripts, health checks, backup utils
│
├── docs/                            # Project Documentation
│   ├── ASCAF_spec.md                # Original specification
│   ├── PROJECT.md                   # Requirements specification
│   ├── ARCHITECTURE.md              # Technical architecture
│   ├── TASKS.md                     # Development roadmap
│   ├── PROGRESS.md                  # Development progress log
│   └── DESIGN_SYSTEM.md             # Visual design tokens and UI standards
│
├── docker-compose.yml               # Local stack (Postgres, Redis, MinIO)
├── package.json                     # Monorepo root configuration
├── pnpm-workspace.yaml              # pnpm workspaces definition
└── tsconfig.base.json               # Shared TypeScript compiler configuration
```

---

## 3. Database Architecture & Relationships

PostgreSQL with Prisma ORM handles structured, relational data integrity.

### 3.1 Core Entity Schema Summary

```mermaid
erDiagram
    Users ||--o{ UserProfiles : has
    Users ||--o{ EducationRecords : owns
    Users ||--o{ LanguageSkills : owns
    Users ||--o{ Achievements : owns
    Users ||--o{ Experiences : owns
    Users ||--o{ Documents : owns
    Users ||--o{ Applications : submits
    Users ||--o{ Notifications : receives
    Users ||--o{ AuditLogs : triggers

    Scholarships ||--o{ ScholarshipSources : contains
    Scholarships ||--o{ EligibilityRequirements : defines
    Scholarships ||--o{ Applications : targets

    Applications ||--o{ ApplicationFields : includes
    Applications ||--o{ FieldMappings : maps
    Applications ||--o{ MissingInformation : requires
    Applications ||--o{ ApplicationDocuments : attaches
    Applications ||--o{ AutomationJobs : executes
    Applications ||--o{ EligibilityResults : assesses

    AutomationJobs ||--o{ BrowserSessions : records
    AutomationJobs ||--o{ AIRequests : generates
```

### 3.2 Detailed Entity Definitions

1. **Users**: Core authentication entity (`id: UUID`, `email: String`, `passwordHash: String`, `role: Role [STUDENT, ADMIN]`, `isEmailVerified: Boolean`, `createdAt`, `updatedAt`).
2. **UserProfiles**: Detailed personal information (`id`, `userId`, `firstName`, `middleName`, `lastName`, `fullName`, `dateOfBirth`, `gender`, `nationality`, `residenceCountry`, `city`, `address`, `phone`, `altEmail`, `passportNumberEncrypted`, `familyIncomeTier`, `financialStatement`).
3. **EducationRecords**: Multi-tier education (`id`, `userId`, `level: [HIGH_SCHOOL, UNDERGRADUATE, POSTGRADUATE, DOCTORAL]`, `institution`, `faculty`, `degree`, `fieldOfStudy`, `startDate`, `endDate`, `gpa`, `maxGpa`, `honors`).
4. **LanguageSkills**: Language proficiency records (`id`, `userId`, `language`, `isNative`, `proficiencyLevel`, `testType: [IELTS, TOEFL, DUOLINGO, NONE]`, `testScore`, `testDate`).
5. **Achievements**: Awards, honors, certifications, publications (`id`, `userId`, `title`, `issuer`, `dateReceived`, `description`).
6. **Experiences**: Work, volunteer, and research history (`id`, `userId`, `type: [WORK, VOLUNTEER, RESEARCH]`, `organization`, `roleTitle`, `startDate`, `endDate`, `description`).
7. **Documents**: Secure document repository (`id`, `userId`, `name`, `category: [TRANSCRIPT, CV, PASSPORT, RECOMMENDATION, ESSAY, CERTIFICATE]`, `fileUrl`, `fileKey`, `mimeType`, `sizeBytes`, `extractedText`, `ocrStatus: [PENDING, COMPLETED, FAILED]`, `checksum`).
8. **Scholarships**: Evaluated scholarship opportunities (`id`, `title`, `providerName`, `websiteUrl`, `applicationUrl`, `deadline`, `fundingType: [FULL, PARTIAL, TUITION_ONLY]`, `verificationStatus: [PENDING, VERIFIED, UNCERTAIN, SUSPICIOUS]`, `verificationScore: Float`, `verificationSummary: Text`).
9. **ScholarshipSources**: Independent verification citations (`id`, `scholarshipId`, `sourceUrl`, `sourceDomain`, `institutionMatch: Boolean`, `scamFlagsDetected: Json`, `evidenceNotes: Text`).
10. **EligibilityRequirements**: Parsed requirements (`id`, `scholarshipId`, `category: [NATIONALITY, AGE, GPA, DEGREE_LEVEL, LANGUAGE, FIELD]`, `operator: [EQ, GTE, LTE, IN]`, `requiredValue: String`, `isMandatory: Boolean`).
11. **EligibilityResults**: User-to-scholarship eligibility evaluation (`id`, `userId`, `scholarshipId`, `status: [ELIGIBLE, INELIGIBLE, INSUFFICIENT_INFO]`, `score: Float`, `criteriaBreakdown: Json`).
12. **Applications**: Application workflow instances (`id`, `userId`, `scholarshipId`, `status: [DRAFT, PREPARING, WAITING_FOR_INPUT, READY_FOR_REVIEW, AWAITING_APPROVAL, SUBMITTING, SUBMITTED, FAILED, REQUIRES_MANUAL_ACTION]`, `userApprovedAt: DateTime`, `submittedAt: DateTime`, `submissionProofUrl: String`, `notes: Text`).
13. **ApplicationFields**: Discovered form inputs (`id`, `applicationId`, `fieldKey`, `label`, `fieldType: [TEXT, TEXTAREA, SELECT, RADIO, CHECKBOX, FILE]`, `options: Json`, `isRequired: Boolean`, `pageNumber: Int`).
14. **FieldMappings**: AI mapping from profile to form (`id`, `applicationId`, `fieldId`, `mappedValue: Text`, `sourceType: [PROFILE, DOCUMENT, USER_INPUT, AI_DRAFT]`, `sourcePath: String`, `confidence: Float`, `isEditedByUser: Boolean`).
15. **MissingInformation**: Gaps that require user input (`id`, `applicationId`, `fieldId`, `prompt`, `category: [FIELD_VALUE, DOCUMENT_UPLOAD, ESSAY_RESPONSE]`, `isResolved: Boolean`, `userResponse: Text`).
16. **ApplicationDocuments**: Attached documents for specific applications (`id`, `applicationId`, `documentId`, `targetFieldKey: String`).
17. **BrowserSessions**: Browser automation traces (`id`, `applicationId`, `workerId`, `sessionStatus: [INITIALIZING, RUNNING, PAUSED_FOR_USER, COMPLETED, ERROR]`, `lastScreenshotUrl: String`, `errorMessage: Text`).
18. **AutomationJobs**: Queue task records (`id`, `applicationId`, `type: [VERIFY_URL, EXTRACT_FORM, FILL_FORM, SUBMIT_APPLICATION]`, `bullJobId: String`, `status: [QUEUED, ACTIVE, COMPLETED, FAILED]`, `attempts: Int`, `errorLog: Text`).
19. **AIRequests**: Auditing AI queries & token consumption (`id`, `userId`, `provider: [GEMINI, OPENROUTER]`, `model: String`, `taskType: [VERIFICATION, ELIGIBILITY, MATCHING, ESSAY_DRAFT]`, `promptTokens: Int`, `completionTokens: Int`, `costEstimate: Float`, `latencyMs: Int`, `status: [SUCCESS, FALLBACK, FAILED]`).
20. **Notifications**: In-app user notifications (`id`, `userId`, `title`, `message`, `type: [INFO, WARNING, ACTION_REQUIRED, SUCCESS]`, `isRead: Boolean`, `linkUrl: String`).
21. **AuditLogs**: Immutable security records (`id`, `userId`, `action: String`, `entityType: String`, `entityId: String`, `ipAddress: String`, `userAgent: String`, `timestamp: DateTime`).

---

### Proposed deadline precision migration

**Phase 2 Tasks 13–20, 2026-12-30. Applied and verified locally.** The [migration](../packages/database/prisma/migrations/20261230000000_deadline_precision/migration.sql) preserves the existing `Scholarship.deadline` column as PostgreSQL `TIMESTAMP(3)` and adds nullable `deadlinePrecision` with values `DATE_ONLY` and `EXACT`, without a default. Readers and paired verification writes are implemented. Writes compare the previously read timestamp and precision to prevent concurrent overwrites. Production deployment remains pending. Generate the workspace API client with `pnpm --dir packages/database db:generate` before running `bash packages/database/test/deadline-migration.sh` from the repository root. The test also generates an isolated constraint-test client and removes its disposable Docker cluster on exit.

| Deadline | Precision | Interpretation |
| --- | --- | --- |
| Null | Null | No deadline. Hide reminders. |
| Midnight UTC | DATE_ONLY | Preserve the published calendar day. Show “Time not listed” and move to passed at the next local midnight. |
| Any timestamp, including midnight UTC | EXACT | Use the UTC instant. Display local time and zone. Expire at or after that instant. |
| Existing timestamp | Null or field absent | Legacy precision unknown. Keep the current display convention until evidence establishes precision. For ambiguous midnight show that time is unconfirmed and direct students to the sponsor. |

**Evidence and writes.** In `verification-deadline.ts`, return the date and precision together from the validated source, before converting the cutoff to a Date. An explicit, unambiguous clock and zone yield EXACT. A complete calendar date without a time yields DATE_ONLY. Unsupported or ambiguous times must still fail validation. Pass both values through `guardDeadlineText` and `recordVerification`. Preserve 00:00 UTC in exact explanations. Update both fields atomically, clear both together and leave both untouched on inconclusive evidence. Preserve a known precise cutoff when a later check supplies only the same calendar date. Do not relabel an ambiguous historical midnight based solely on its timestamp.

**Read path.** Expose optional nullable precision beside `deadline` in `ScholarshipDTO`, `ApplicationDashboardItemDTO`, the application review DTO and the web dashboard client. Check the catalog response and update both the list projection and review serializer in `application.service.ts`. Pass precision into the web deadline helpers, reminder clock, sorting, dashboard, tracker, detail and review components. Use the old midnight heuristic only for legacy responses. Submission status and authorization stay independent of reminder state.

**Rollout after approval**

1. Inventory missing, midnight and other deadlines using aggregate counts on the target database. Take a restorable backup. Rehearse on disposable PostgreSQL with synthetic legacy rows including both kinds of midnight. Verify row IDs, timestamps and counts are unchanged.
2. Add the nullable column and enum via a reviewed Prisma migration. Enforce that non-null precision requires a deadline and DATE_ONLY requires a midnight value. Allow existing rows to retain null precision. Do not convert timestamp types or bulk-classify midnight values.
3. Ship compatible readers first. Drain older deadline writers before enabling paired writes so a timestamp cannot change under a stale precision flag. Regenerate Prisma clients and verify API responses against the migrated schema. Reverify legacy records only with reliable sponsor evidence. Leave unresolved ones unknown.
4. Verify exact midnight, date-only and unknown records side by side in UTC, Los Angeles, Addis Ababa and Tokyo. Test a daylight-saving transition, equal timestamps with different precision, prior exact times, rejected evidence, cleared values and old API payloads. Confirm all six live deadline cases retain their expected outcomes.
5. If rollback is needed, pause deadline writes, revert to compatible readers and retain the added column and data. Resume writes only with paired updates or a compatibility writer that clears precision when changing a deadline. Avoid dropping recorded precision.

## 4. API Architecture & Communication

All backend endpoints are scoped under `/api/v1` and organized into Fastify route plugins.

### 4.1 Authentication & Profile Endpoints
- `POST /api/v1/auth/register` — Create user account
- `POST /api/v1/auth/login` — Authenticate and issue session tokens
- `POST /api/v1/auth/logout` — In [cookie mode](AUTH_CUTOVER.md), revoke the login matching the refresh cookie and expected session ID, then expire the cookie. Legacy mode signs out locally.
- `POST /api/v1/auth/refresh` — Cookie mode rotates a one-use credential without extending the original session. Legacy mode accepts the reusable refresh JWT in JSON.
- `POST /api/v1/auth/forgot-password` / `POST /api/v1/auth/reset-password`
- `GET /api/v1/profile` & `PUT /api/v1/profile` — Profile CRUD
- `GET/POST/PUT/DELETE /api/v1/profile/education` — Education records
- `GET/POST/PUT/DELETE /api/v1/profile/languages` — Language records
- `GET/POST/PUT/DELETE /api/v1/profile/achievements` & `experiences`

### 4.2 Documents Endpoints
- `GET /api/v1/documents` — List user documents
- `POST /api/v1/documents/presigned-upload` — Obtain S3 presigned upload URL
- `POST /api/v1/documents/confirm-upload` — Confirm upload and queue extraction
- `GET /api/v1/documents/:id/download` — Presigned secure download URL
- `DELETE /api/v1/documents/:id` — Delete document

### 4.3 Scholarships & Verification Endpoints
- `POST /api/v1/scholarships/analyze` — Submit URL for inspection and queue verification job
- `GET /api/v1/scholarships` & `GET /api/v1/scholarships/:id` — Details & authenticity report
- `POST /api/v1/scholarships/:id/check-eligibility` — Trigger AI eligibility evaluation

### 4.4 Applications & Automation Endpoints

Application creation reserves the application and an EXTRACT_FORM job in a serializable transaction. The API publishes the job after commit and returns an unclaimed application to DRAFT on dispatch failure. The worker claims only queued work for the owning student and checks the scholarship destination again. Successful extraction saves field definitions, marks the job complete and returns the application to DRAFT in one write. Challenges and unreadable forms require manual action. Extraction grants no permission to fill or submit.

The API checks up to ten extracted drafts on startup and five seconds after each pass. A completed EXTRACT_FORM job, saved fields and a non-suspicious scholarship are required. Local rules match profile data and document metadata. The review endpoint exposes `matchingPending`. A serializable transaction checks ownership and application state again, preserves edited values and resolved answers, and sets WAITING_FOR_INPUT or READY_FOR_REVIEW. External AI matching remains a separate student action. Neither path initiates filling or submission.

- `POST /api/v1/applications` — Reserve an empty draft and queue form extraction, or return the existing application
- `GET /api/v1/applications/:id` — Fetch complete application status & field mappings
- `GET /api/v1/applications/:id/review` — Read preparation status and saved field definitions
- `POST /api/v1/applications/:id/fill` — Queue a private single-page preview for the owner. Accept no answer overrides. The worker loads saved answers after disconnecting the browser from the network. The review endpoint reports queued, active, completed, failed or stale previews and returns the current JPEG to the owner. The browser closes after capture. Submission uses a separate session.
- `POST /api/v1/applications/:id/match-fields` — Match extracted fields to profile data
- `GET /api/v1/applications/:id/missing-info` — Retrieve missing questions
- `PUT /api/v1/applications/:id/missing-info` — Submit missing answers / select documents
- `PUT /api/v1/applications/:id/fields` — Edit pre-filled field mappings before submission
- `POST /api/v1/applications/:id/draft-essay` — Request AI draft for a personal statement
- **`POST /api/v1/applications/:id/approve`** — Require explicit confirmation, a signature and the current `previewJobId` returned by review. Record the preview ID alongside the timestamped signature.
- `POST /api/v1/applications/:id/submit` — Dispatch a separately confirmed submission with a stable queue ID. The worker restores the signed form offline in a new session. A matching preview digest, unchanged live controls, a single same-origin submit action and fresh approval are required before the final click. A missing receipt after a possible click requires manual verification.
- `GET /api/v1/automation/sessions/:id` — Read an owned session record. A paused record represents a closed browser.
- `POST /api/v1/automation/sessions/:id/resume` — Require `{ "userConfirmed": true }` for a new public extraction. Return the new job ID and whether dispatch was acknowledged. Task recovery can republish an unacknowledged job. No authenticated browser state transfers.
- `POST /api/v1/automation/sessions/:id/abort` — Close a paused extraction and return the application to draft. Live interactive browser access is unavailable.

---

## 5. Security & Isolation Architecture

1. **User Data Isolation**:
   - Every database query strictly scopes rows by `userId` derived from the verified JWT.
   - Cross-tenant data leakage is prevented at both the service layer and Prisma middleware.
2. **SSRF (Server-Side Request Forgery) Defense**:
   - Scholarship URLs are parsed and resolved before fetching.
   - Private IP ranges (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `127.0.0.0/8`, link-local, cloud metadata `169.254.169.254`) are blocked.
   - Only `http:` and `https:` protocols are accepted.
3. **Browser Automation Sandbox**:
   - Each job uses a fresh nonpersistent Playwright browser context.
   - Ephemeral browser sessions are purged after task termination.
   - Job navigation requires HTTP or HTTPS. The worker checks all resolved addresses, blocks service workers and WebSockets, and retrieves owned documents directly from the configured S3 bucket.
   - Production Compose runs the BullMQ controller and sandboxed Chromium in separate containers. Only the controller receives datastore credentials. Both use the same locked Playwright version. The controller connects to the browser over the internal browser-control network before consuming jobs. It never falls back to a local production browser.
   - The control endpoint relies on private network membership for access. Do not publish its port. Chromium has only internal networks with isolated gateways. The controller uses its own outbound bridge for DNS and managed services.
   - The credential-free Node proxy connects the internal browser-egress network to proxy-outbound. It validates every HTTP destination or HTTPS tunnel, rejects any restricted DNS answer and uses a numeric address for the outbound socket. It leaves portal TLS intact and returns redirects to the browser for a new policy check. The deployment checks must pass before enabling production automation.
4. **AI Privacy & Anonymization**:
   - Prompts sent to Gemini or OpenRouter sanitize government ID numbers, passwords, and sensitive financial accounts.
   - Only relevant fields required by the scholarship questions are packaged in the prompt payload.
5. **Strict Human Approval Gate**:
   - The API accepts a signed approval for ten minutes from server time. The worker checks that the same approval is still stored for the submitting student and checks its age again before clicking. Expired approvals require a new signature.

---

## 6. UI/UX Design System Guidelines

- **Design Philosophy**: High-craft, purposeful, academic-trust aesthetic.
- **Color Identity**: Deep Navy / Slate primary tones, crisp neutral surfaces, restrained emerald for `VERIFIED`, amber for `UNCERTAIN` / `WAITING`, and crimson for `SUSPICIOUS` / `FAILED`.
- **Typography**: Clean modern sans-serif (Inter or Geist) with high-legibility tabular numerals for dates and GPAs.
- **Component Consistency**: Reusable atomic primitives constructed with shadcn/ui and Tailwind CSS.
- **Design Tokens**: Standardized spacing, radii, elevations, and animations recorded in `docs/DESIGN_SYSTEM.md`.
