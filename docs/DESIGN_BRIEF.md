# Scholaris — Complete Product & UI Design Brief

> **Audience:** External UI/UX Design AI Agent or Product Designer
> **Source of Truth:** Derived directly from `PRODUCT.md`, `packages/database/prisma/schema.prisma`, and `apps/api/src/modules/*`.

---

## 1. What Scholaris Is

**Scholaris** (*Intelligent Scholarship Verification & Application Assistant*) is a web platform that helps students:

1. **Verify if any scholarship link is real or a scam immediately without logging in** — paste a URL and get an authenticity verdict, trust score, domain credibility check, and scam red flags.
2. **Maintain one reusable academic & document profile** — personal identity, education history, GPA, language scores, achievements, experiences, and supporting documents (transcripts, CV, passport, letters, certificates).
3. **Evaluate personal eligibility** against extracted scholarship requirements before investing effort.
4. **Match external portal form fields & draft editable motivation essays** with transparent source attribution (`PROFILE`, `DOCUMENT`, `USER_INPUT`, `AI_DRAFT`).
5. **Run human-in-the-loop Playwright browser automation** that extracts portal forms, pre-fills verified answers, pauses cleanly whenever the external portal requires login/2FA/CAPTCHA, and **never clicks Submit without explicit student digital consent**.

---

## 2. Non-Negotiable Product & Security Rules (Must Shape the UX)

1. **No Login to Check Links; Login Only to Apply:**
   - Any visitor on the public Home Page (`/`) MUST be able to easily copy/paste a scholarship URL into a prominent hero input box and verify whether it is legitimate or fraudulent **without creating an account**.
   - Registration or Sign-In is only prompted when the user clicks to save the scholarship, check personal eligibility, or start/apply to an application.
2. **No Fake Social Proof or Unverified Claims:**
   - Do **not** invent fake user counts (e.g., *"10,000+ students"*), fake student testimonials, fake university logos/partnerships, or paid pricing tiers—none of those exist in Scholaris. Build visual trust through real verification data, clear states, and source transparency.
3. **Scam Blocking (`SUSPICIOUS`):**
   - If a scholarship URL is flagged as `SUSPICIOUS` (e.g., upfront fee prompts or suspicious non-official domain heuristics), applying and browser auto-filling MUST be visually and functionally blocked (`canApply: false`).
4. **No AI Hallucination / Full Source Attribution:**
   - Unconfirmed answers are never guessed by AI; they appear in a **Missing Information** queue for explicit student resolution.
   - Every mapped field visually displays where the answer came from (`PROFILE`, `DOCUMENT`, `USER_INPUT`, `AI_DRAFT`) and allows manual editing (`isEditedByUser`).
5. **Mandatory Submission Rule:**
   - Scholaris must **never** submit a scholarship application automatically. A dedicated **Pre-Submission Review + Explicit Consent Signature** gate (`userApprovedAt != null`) with portal screenshot proof is mandatory before final submission can run.
6. **Privacy & External Credential Boundaries:**
   - External scholarship portal passwords and 2FA codes are never stored.
   - Student passport numbers (`passportNumberEncrypted`) are encrypted and excluded from AI prompts, and administrators never have access to private student documents or PII.

---

## 3. Target Users & Roles (`Role` enum: `STUDENT`, `ADMIN`)

- **Anonymous Visitor (Unauthenticated):** Uses `/` to paste/check scholarship links for authenticity before deciding to register.
- **Student (`STUDENT`):** Builds academic profile & document vault, verifies scholarships, inspects eligibility, resolves missing prompts, edits AI essay drafts, handles portal login/CAPTCHA handoffs, signs final submission consent, and tracks submissions.
- **Administrator (`ADMIN`):** Uses a restricted monitoring console to view BullMQ job telemetry, AI provider usage/latency/fallback metrics (Google Gemini primary, OpenRouter fallback), and security audit logs—without access to student documents or sensitive personal fields.

---

## 4. Technical & Component Stack

- **Frontend:** Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS, shadcn/ui, TanStack Query, React Hook Form + Zod.
- **Backend:** Fastify v5 REST API (`apps/api`), PostgreSQL + Prisma (`packages/database`), Redis + BullMQ background jobs, Playwright Chromium worker (`apps/browser-worker`), S3-compatible object storage (pre-signed uploads/downloads).
- **Viewports & Accessibility:** Responsive across Desktop (`1440px+`), Tablet, and Mobile (`390px`), full keyboard navigation, readable semantic contrast, and clear status labeling.

---

## 5. Semantic State & Visual Token System Needed

Because Scholaris is a verification and compliance-focused academic tool, the design system needs crisp, unmistakable visual differentiation for these enums:

- **Authenticity Verdicts (`VerificationStatus`):**
  - `VERIFIED` — Official academic/government/recognized organization host; safe to apply.
  - `UNCERTAIN` — Third-party aggregator or unverified host; warn student to double-check before applying.
  - `SUSPICIOUS` — Fee traps or scam heuristics detected; **blocks Apply CTA**.
  - `PENDING` — Verification queued/in progress.
- **Domain Categories (`DomainCredibilityResult.category`):**
  - `ACADEMIC` | `GOVERNMENT` | `OFFICIAL_ORG` | `GENERAL`
- **Funding Types (`FundingType`):**
  - `FULL` | `PARTIAL` | `TUITION_ONLY` | `STIPEND_ONLY` | `OTHER`
- **Eligibility Outcomes (`EligibilityStatus`):**
  - `ELIGIBLE` | `INELIGIBLE` | `INSUFFICIENT_INFO` (paired with numeric `score` `0–100` and per-criterion `criteriaBreakdown`)
- **Field Answer Provenance (`MappingSourceType`):**
  - `PROFILE` (Verified student profile record)
  - `DOCUMENT` (Extracted via document OCR)
  - `USER_INPUT` (Manually provided by student)
  - `AI_DRAFT` (AI-generated draft requiring student review/editing)
- **Application Lifecycle (`ApplicationStatus`):**
  - `DRAFT` -> `PREPARING` -> `WAITING_FOR_INPUT` -> `READY_FOR_REVIEW` -> `AWAITING_APPROVAL` -> `SUBMITTING` -> `SUBMITTED` | `SUBMISSION_FAILED` | `REQUIRES_MANUAL_ACTION`
- **Browser Session States (`BrowserSessionStatus`):**
  - `INITIALIZING` | `RUNNING` | `PAUSED_FOR_USER` (Login / CAPTCHA / 2FA handoff needed) | `COMPLETED` | `ERROR`
- **OCR States (`OCRStatus`):**
  - `PENDING` | `PROCESSING` | `COMPLETED` | `FAILED`
- **Notification Types (`NotificationType`):**
  - `INFO` | `WARNING` | `ACTION_REQUIRED` | `SUCCESS`

---

## 6. Complete Screen & Page Architecture to Design

### A. Public & Authentication Pages

1. **Home / Public URL Verification Page (`/`)**
   - **Hero URL Copy/Paste Checker (Required Focal Point):** Prominent, frictionless URL input box with a clipboard **Paste** button, helpful placeholder text, and **Check Link** submit button calling `POST /api/v1/scholarships/check-public` **without authentication**.
   - **Live Verification Output Panel:** Shows `status` (`VERIFIED` | `UNCERTAIN` | `SUSPICIOUS`), `confidenceScore` (`0–100`), `domain` & `domainCategory`, `scamFlags[]`, technical safety checks (`https`, `ssrfSafe`, `pageFetched`), clear summary text, and an **Apply With Scholaris** button (links to `/register` or `/login` when safe; disabled when `SUSPICIOUS`).
   - **Supporting Landing Sections:** Concise visual walkthrough of the Scholaris workflow (*Verify Link -> One-Time Academic Profile -> Transparent Field Mapping & Explicit Consent Submission*), FAQ accordion, and clean header/footer navigation (`Sign In`, `Get Started`).

2. **Sign In (`/login`)**
   - Email & password authentication (`POST /api/v1/auth/login`), preserving redirect query (`?next=...`) so a visitor who just verified a link lands directly where they intended after login.

3. **Create Student Account (`/register`)**
   - Student account registration (`POST /api/v1/auth/register`), guiding new users either into profile setup or back to a previously checked scholarship URL.

---

### B. Authenticated Student Workspace (`/dashboard/*`)

4. **Student Dashboard Overview (`/dashboard`)**
   - Profile readiness indicator, active applications grouped/filtered by `ApplicationStatus`, upcoming scholarship deadlines, quick "Verify Scholarship Link" shortcut, and unread `Notification` inbox (`INFO`, `WARNING`, `ACTION_REQUIRED`, `SUCCESS`).

5. **Academic Profile & Identity Vault (`/dashboard/profile`)**
   - **Personal & Identity:** First/middle/last/full name, date of birth, gender (`MALE`, `FEMALE`, `OTHER`, `PREFER_NOT_TO_SAY`), nationality, residence country, city, address, phone, alt email, encrypted passport status (`passportNumberEncrypted`), family income tier, financial statement.
   - **Education History:** Multiple records (`HIGH_SCHOOL`, `UNDERGRADUATE`, `POSTGRADUATE`, `DOCTORAL`), institution, faculty, degree, field of study, start/end/current, `gpa` / `maxGpa`, honors.
   - **Language Skills:** Language, native toggle, proficiency level, test (`IELTS`, `TOEFL`, `DUOLINGO`, `NONE`, `OTHER`), score, test date.
   - **Achievements & Experiences:** Awards/honors plus categorized experiences (`WORK`, `VOLUNTEER`, `RESEARCH`, `LEADERSHIP`).

6. **Document Vault & OCR Inspector (`/dashboard/documents`)**
   - Upload dropzone using S3 pre-signed upload flow (`POST /api/v1/documents/presigned-upload` -> PUT file -> `POST /api/v1/documents/confirm-upload`).
   - Categorized list (`TRANSCRIPT`, `CV`, `PASSPORT`, `RECOMMENDATION`, `MOTIVATION_LETTER`, `CERTIFICATE`, `OTHER`) showing MIME/size, `OCRStatus` badge, extracted OCR text viewer, **Reprocess OCR**, **Download**, and **Delete** controls.

7. **Scholarship Library & Detail Inspector (`/dashboard/scholarships` & `/dashboard/scholarships/[id]`)**
   - Saved/analyzed scholarships list with `VerificationStatus`, `FundingType`, provider name, and deadline.
   - Detail view displaying:
     - **Authenticity Report:** `verificationScore`, `ScholarshipSource` evidence notes, `institutionMatch`, and `scamFlagsDetected`.
     - **Eligibility Matcher:** Extracted `EligibilityRequirement` rules (`NATIONALITY`, `AGE`, `GPA`, `DEGREE_LEVEL`, `LANGUAGE`, `FIELD`, `FINANCIAL`, `OTHER` with operators `EQ`, `GTE`, `LTE`, `IN`, mandatory vs optional) side-by-side with student's `EligibilityResult` (`ELIGIBLE` | `INELIGIBLE` | `INSUFFICIENT_INFO` + `criteriaBreakdown`), plus option to add/remove manual requirements.
     - **Start Application** button (disabled/blocked if `SUSPICIOUS`).

8. **Application Workspace (`/dashboard/applications/[id]`)**
   - Multi-section workspace for preparing the external portal submission:
     - **Field Mappings (`FieldMapping`):** Portal inputs extracted by Playwright (`TEXT`, `TEXTAREA`, `SELECT`, `RADIO`, `CHECKBOX`, `FILE`, `DATE` ordered by `pageNumber`), pre-filled values, confidence meter, visible `sourceType` badge (`PROFILE`, `DOCUMENT`, `USER_INPUT`, `AI_DRAFT`), `sourcePath`, and inline edit state (`isEditedByUser`).
     - **Missing Information Queue (`MissingInformation`):** Actionable prompts (`FIELD_VALUE`, `DOCUMENT_UPLOAD`, `ESSAY_RESPONSE`) preventing blank or fabricated portal answers.
     - **AI Essay Drafter:** Prompt-specific draft generator (`POST /api/v1/applications/:id/draft-essay`) clearly marked `AI_DRAFT` with full student editing and save.
     - **Document Attachments (`ApplicationDocument`):** Links vault files to external `FILE` target keys (`targetFieldKey`).

9. **Live Browser Handoff & Screenshot Monitor (within `/dashboard/applications/[id]`)**
   - Real-time `BrowserSession` monitor showing `sessionStatus` (`INITIALIZING`, `RUNNING`, `PAUSED_FOR_USER`, `COMPLETED`, `ERROR`), latest portal screenshot (`lastScreenshotUrl`), pause alert when external login/2FA/CAPTCHA needs the student, and **Resume** / **Abort** actions.

10. **Pre-Submission Review & Consent Signature Gate (`/dashboard/applications/[id]/review`)**
    - Final read-only review screen (`GET /api/v1/applications/:id/review`) displaying:
      - Verified target scholarship & non-suspicious confirmation.
      - Complete summary of all mapped fields, resolved prompts, AI essay edits, and attached documents.
      - Latest pre-submission portal screenshot preview.
      - **Explicit Digital Consent Signature** (`POST /api/v1/applications/:id/approve` sets `userApprovedAt`) unlocking **Submit Application** (`POST /api/v1/applications/:id/submit`), followed by confirmation tracking (`submittedAt` and `submissionProofUrl`).

---

### C. Admin Monitoring Console (`/admin`, `ADMIN` role only)

11. **Admin System & Audit Dashboard (`/admin`)**
    - Role-guarded console displaying:
      - Background queue & `AutomationJob` telemetry (`VERIFY_URL`, `EXTRACT_FORM`, `FILL_FORM`, `SUBMIT_APPLICATION`).
      - AI telemetry (`AIProviderType`: `GEMINI` primary vs `OPENROUTER` fallback, `AITaskType` breakdown, token counts, cost estimates, latency).
      - Filterable security `AuditLog` feed (`action`, `entityType`, `entityId`, `ipAddress`, `timestamp`) with zero exposure of private student documents or personal data.

---

## 7. Backend REST API Reference (Live Routes)

- **Health:** `GET /health`, `GET /api/v1/health`
- **Public Verification:** `POST /api/v1/scholarships/check-public` *(No auth, rate-limited)*
- **Auth:** `POST /api/v1/auth/register`, `POST /api/v1/auth/login`, `POST /api/v1/auth/refresh`, `GET /api/v1/auth/me`
- **Profile:** `GET/PATCH /api/v1/profile`, CRUD for `/api/v1/profile/education`, `/languages`, `/achievements`, `/experiences`
- **Documents:** `POST /api/v1/documents/presigned-upload`, `POST /api/v1/documents/confirm-upload`, `GET /api/v1/documents`, `GET /api/v1/documents/:id/download`, `POST /api/v1/documents/:id/reprocess`, `DELETE /api/v1/documents/:id`
- **Scholarships & Eligibility:** `POST /api/v1/scholarships/analyze`, `POST /api/v1/scholarships/:id/verify`, `GET /api/v1/scholarships`, `GET /api/v1/scholarships/:id`, requirements (`POST/GET /requirements/extract`, `POST /requirements`, `DELETE /requirements/:requirementId`), eligibility (`POST/GET /eligibility/check`, `/eligibility`)
- **Applications & Submission Consent:** `POST/GET /api/v1/applications`, `GET /api/v1/applications/:id`, `POST/GET/PATCH /field-mappings`, `POST /match-fields`, `GET/PUT /missing-info`, `POST /missing-info/resolve`, `POST /draft-essay`, `GET /review`, `POST /approve`, `POST /submit`, `GET /submission-status`
- **Browser Automation & Notifications:** `GET /api/v1/automation/sessions/:id`, `POST /sessions/:id/resume`, `POST /sessions/:id/abort`, `GET /api/v1/automation/notifications`, `PATCH /notifications/:id/read`
- **AI Telemetry & Admin:** `GET /api/v1/ai/usage`, `GET /api/v1/ai/audit`, `GET /api/v1/admin/metrics`, `GET /api/v1/admin/audit-logs`
