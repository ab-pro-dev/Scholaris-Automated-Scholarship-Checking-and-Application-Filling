# Scholaris design system

## Private portal verification pilot

The application review page keeps the direct portal link available and labels the separate test window explicitly. Opening it authorizes a temporary connection. After verification, the existing dashboard decision controls the one-time form read.

Keep the portal origin, countdown and End session button outside the remote image. The viewer scrolls on narrow screens to keep controls legible. Escape moves focus to End session. Clear the image on disconnect, freeze and page exit. The image is a test surface with a limited keyboard vocabulary. Keep the direct portal option available for assistive technology and unsupported input.

## Session verification

When verification is unavailable, replace dashboard content with a short explanation, a primary Try again button and a separate Sign out action. Announce progress through a status region and disable retry while checking. Keep sign-out available. Retry verifies the account only.

## Session recovery

Cookie-session sign-out hides private content immediately. If the server cannot confirm revocation, the login page distinguishes local sign-out from server sign-out and offers a retry for the original session only.

## Application review and consent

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
