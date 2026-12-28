# Scholaris · Orbit

The selected frontend direction is **B · Orbit**. See the [design system and rollout](docs/DESIGN_SYSTEM.md) for the status of individual screens. The offline concepts use fictional student records.

## Identity and typography

Use the [shared wordmark and open-book illustration](apps/web/components/orbit.tsx). The wordmark uses Georgia with a serif fallback. Interface copy and headings use Helvetica Neue, Arial and system sans-serif fallbacks. Reserve system monospace for hostnames, identifiers and technical details. The web build needs no external font downloads.

## Theme

Use [the shared tokens](apps/web/app/globals.css). Orbit defaults to deep navy (#12243E), with lighter navy surfaces (#1B3354), warm white text (#FFF8EF) and peach actions (#FFB47E) with navy text. In light mode use dark accent text (#A03F12). Honor the saved light or dark selection on every route.

## Public checker

Keep the public link field, Paste and Verify Link controls together. The illustration sits alongside the checker on desktop and below it on mobile. Replace the illustration with the report when a result arrives. Preserve anonymous access through POST /api/v1/scholarships/check-public and the input identifier hero-scholarship-url.

Label verified, uncertain and suspicious outcomes with text and icons. Preserve application blocking for suspicious links. Do not imply that a domain check guarantees an award or that a draft authorizes submission.
