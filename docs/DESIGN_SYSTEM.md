# Scholaris design system

## Deadline reminders

Show the published calendar day with “Time not listed” for date-only deadlines. For legacy midnight entries with unknown precision, show “Confirm time with sponsor”. Display exact cutoffs, including midnight UTC, in the browser's local time with a zone label. Keep reminder text separate from application status. A passed deadline changes the reminder and leaves the application accessible for review. The dashboard highlights the nearest actionable deadline within seven days and links to the tracker for passed dates.

## Orbit frontend redesign

Open [the offline concept preview](design/scholaris-concepts.html) in a browser. Use the top controls to compare the landing page and dashboard. The controls belong to the study only. All student records and reports are examples. The preview makes no network requests. The user selected B · Orbit for all screens. The other options remain for comparison.

| Direction | Landing page | Dashboard | Tradeoff |
| --- | --- | --- | --- |
| A · Campus | An illustrated university, paper plane and a student’s question lead into the checker. | A forest-green review panel anchors a warm paper background. | The distinctive illustration needs a compact treatment on narrow screens. |
| B · Orbit | A book and star chart pair with a dark canvas and bold type. | A low-glare workspace highlights the draft action in peach. | Dark surfaces require careful contrast checks for dense forms and documents. |
| C · Proof | A sample report shows how to interpret evidence before checking a link. | Compact, light surfaces keep labels and actions prominent. | The sample takes space and must never be mistaken for a real assessment. |

**Selected direction** — Orbit. Use the [shared theme](../DESIGN.md) across the product. Reserve the large illustration for public and account entry screens. In the student workspace, prioritize a clear next action and legible document and application content. Keep the public checker available without an account. Preserve the current verdict categories and block application actions for suspicious links.

### Rollout

1. **Shared identity and public checker · Completed locally.** The homepage, sign-in and registration use the book and star artwork. Public and signed-in headers share the new mark and theme choice. The responsive report keeps the public verification controls and evidence visible.
2. **Dashboard and navigation · Completed locally.** See [desktop](design/orbit-dashboard-1360.png) and [mobile](design/orbit-dashboard-390.png) previews with fictional records. Show a link check for first-time applicants. Otherwise prioritize manual steps, failed submissions, missing information, approval, review and drafts in that order. Use the most recently updated item within each group. Exclude suspicious links from draft actions. Percentages describe field matching, never submission progress. Use a horizontal navigation bar on desktop and a keyboard-dismissible menu on smaller screens.
3. **Scholarships and eligibility · Completed locally.** See [desktop](design/orbit-scholarships-1360.png), [light tablet](design/orbit-scholarships-768.png) and [mobile](design/orbit-scholarships-390.png) previews with fictional records. Keep the catalog beside the selected listing on desktop and let students scroll horizontally through listings on smaller screens. Show the source verdict before profile matching. Pair each criterion icon with its text outcome and identify missing profile details. Hide provider links, matching, extraction and draft actions for suspicious listings.
4. **Student profile · Completed locally.** See [desktop](design/orbit-profile-1360.png), [light tablet](design/orbit-profile-768.png) and [mobile](design/orbit-profile-390.png) examples using fictional data. Place section navigation and missing detail shortcuts beside the editor on wide screens and above it on smaller screens. Show saved record counts. Keep unsaved edits when switching sections and place save actions below the fields so they never cover inputs.
5. **Document vault · Completed locally.** See [desktop](design/orbit-documents-1360.png), [light tablet](design/orbit-documents-768.png) and [mobile](design/orbit-documents-390.png) examples with fictional files. Keep upload controls beside the file list on wide screens and above it on narrow screens. Show the selected file and category before sending it. Describe extraction status with text and an icon. Offer retry when extraction fails and confirm deletion by file name.
6. **Application tracking · Completed locally.** See [desktop](design/orbit-applications-1360.png), [light tablet](design/orbit-applications-768.png) and [mobile](design/orbit-applications-390.png) examples with fictional records. Use clickable totals and a searchable list. Keep calendar deadlines, provider verification, field matching and submission status distinct. Give each row a status-specific link. A suspicious listing leads back to scholarship checks.
7. **Application review · Completed locally.** See [desktop](design/orbit-review-1360.png), [light tablet](design/orbit-review-768.png) and [mobile](design/orbit-review-390.png) examples using fictional answers. Prioritize missing information and keep the source beside each saved answer. Label AI drafts and keep generated essays separate until the student chooses what to use. Show saved document names and provide private downloads. Require a loaded preview before signing and a separate action to submit.
8. **Release checks.** Verify keyboard order, focus return, screen reader announcements, text contrast, reduced motion and narrow layouts. Rerun authentication and handoff tests. Keep pilot-only controls out of production.

### Orbit release audit

Local Chrome review, 2026-12-29. The public checker, account forms, dashboard, scholarships, profile, vault, tracker and review passed page-width checks at 320, 390, 768 and 1360 CSS pixels. The checker also passed at 1280px. These are emulated widths, not physical touch-device tests.

- **Keyboard bypass (resolved):** Both headers place the shared “Skip to main content” link first in the tab order. It becomes visible on focus. In the workspace, activation dismisses mobile navigation and targets the focusable main landmark. Keep its scroll margin aligned with the 76px header plus its 1px border.
- **Announcements and motion:** Reduced-motion mode disables smooth scrolling. Keep a polite, atomic live region outside the report, which is hidden when empty. Each completed check inserts a new numbered paragraph with the domain, verdict, next step and page evidence. Do not announce the report controls or move focus. Orca 50.3 on Chrome logged all four checks, including an identical repeat and a reload.
- **Contrast:** The lowest calculated contrast among `ink`, `ink-2`, `ink-muted` and `accent-ink` on `bg`, `bg-subtle` and `surface`, plus the primary and accent button pairs, was 5.35:1 in light mode and 7.33:1 in dark mode. This sample excludes overlays and transient states.
- **Visual consistency:** The two source-scan warnings in `tracker.css` and `workspace.css` are intentional selected-state indicators paired with `aria-pressed`. Keep them distinct from decorative borders. The default build reported 113–130 kB first-load JavaScript for student routes; no runtime performance benchmark was run.

## Private portal verification pilot

The application review page keeps the direct portal link available and labels the separate test window explicitly. Opening it authorizes a temporary connection. After verification, the existing dashboard decision controls the one-time form read.

Keep the portal origin, countdown and End session button outside the remote image. The viewer scrolls on narrow screens to keep controls legible. Escape moves focus to End session. Clear the image on disconnect, freeze and page exit. The image is a test surface with a limited keyboard vocabulary. Keep the direct portal option available for assistive technology and unsupported input.

## Session verification

When verification is unavailable, replace dashboard content with a short explanation, a primary Try again button and a separate Sign out action. Announce progress through a status region and disable retry while checking. Keep sign-out available. Retry verifies the account only.

## Session recovery

Cookie-session sign-out hides private content immediately. If the server cannot confirm revocation, the login page distinguishes local sign-out from server sign-out and offers a retry for the original session only.

## Application review and consent

After field matching, use the review status message to distinguish saved-information matches from AI matches. Report AI coverage only for eligible fields, excluding preserved edits and drafts. State when AI was not used or was unavailable, and give a separate remaining-answer count or review instruction. Never imply that a completed request means the student can submit.

For a frozen private session, show the scholarship and trusted portal origin beside two distinct actions: “Read form fields once” and “Close without reading”. Explain the metadata boundary before the choice. Neither button is a submission action. After an uncertain response, refresh status rather than automatically replaying the read.

Show the ten-minute approval window before signing and the local expiry time beside the submit action after signing. When consent expires, announce the change in a status region and request a new checkbox selection and signature. While submission is in progress or complete, show its status without offering another submission.

At expiry, refresh signing eligibility from the server without discarding draft answers. Keep signing unavailable while edits are unsaved or the server cannot confirm the current preview.

## Public scholarship check

When a page cannot be inspected, label it unreadable and say that scam phrases were not assessed. Reserve the verdict for the overall result. Label AI participation as analysis and HTTPS as a connection property so neither reads as a separate endorsement.

## Application form extraction

During preparation, announce progress in a status region and offer a keyboard-accessible refresh button. Check every three seconds for up to one minute. Keep the back link available. If the portal requires manual action, explain what to check. Keep field matching unavailable until fields exist.

## Profile matching

Distinguish checking the portal from matching fields against saved information. Keep the review status and refresh control available during both stages. Present missing required answers before review and disable rematching during approval or submission.

## Private form preview

Explain that previewing does not save or submit the portal form. Disable preview and signing while edits are unsaved. Announce queued and active states, keep failures retryable, and hide outdated screenshots after edits. Keep the preview scrollable on small screens and separate from the signature controls.

## Signing a specific preview

Require the current preview ID when signing. A stale or legacy preview needs a refresh. Keep signing and submission as separate actions. During submission, poll for the result. Replace progress with a clear distinction between stopping before the click and an uncertain outcome that requires checking the portal manually.

### Portal verification on application review

When a portal blocks extraction, direct the student to the provider with a clearly labeled new-tab link. Use the primary button treatment for this manual path. Offer a separate secondary button for a new check of a public form and keep status refresh distinct. Explain that the closed browser cannot reuse a student's login, cookies or codes. Hide unsafe portal links and never request credentials on this screen.
