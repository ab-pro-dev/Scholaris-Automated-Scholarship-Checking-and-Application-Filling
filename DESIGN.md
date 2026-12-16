# DESIGN.md — Scholaris Active Frontend Design System

**Source:** UI/UX Pro Max (`Academic Journal / Scholarly Publishing` palette + `Minimalism & Swiss Style` + `Academic/Research` typography + `Micro-Credentials/Verification` authority patterns), persisted in [design-system/scholaris/MASTER.md](file:///home/abpro/Documents/Scholaris/design-system/scholaris/MASTER.md).

## 1. Typography
- **Editorial Headings:** `Crimson Pro` (`--font-serif`)
- **Accessible UI & Body:** `Atkinson Hyperlegible` (`--font-sans`)
- **Technical Monospace:** `JetBrains Mono` (`--font-mono`) for URL hosts, domain tiers (`ACADEMIC`, `GOVERNMENT`, `OFFICIAL_ORG`, `GENERAL`), and safety gate labels

## 2. Theme Tokens (Light First + Dark Archive Toggle)
- **Light Mode (Default):** Canvas `#F8FAFC`, Subtle `#F1F5F9`, Surface `#FFFFFF`, Hairline Borders `#CBD5E1`, Deep Ink `#0F172A`, Scholarly Navy Primary `#1E3A5F` (`#FFFFFF`), Citation Gold Accent `#B45309` (`#FFFFFF`).
- **Dark Mode (`html.dark`):** Canvas `#0B121E`, Subtle `#111A2B`, Surface `#152136`, Hairline Borders `rgba(148, 163, 184, 0.25)`, Ink `#F8FAFC`, Gold Primary `#F59E0B` (`#090F1A`).
- **Verdict Semantics:** `VERIFIED` (`#047857`), `UNCERTAIN` (`#B45309`), `SUSPICIOUS` (`#B91C1C` — blocks applying).

## 3. Public Hero Checker Architecture
- Clean centered **Scholarship Portal URL** input (`#hero-scholarship-url`) + clipboard **Paste** + **Verify Link** calling `POST /api/v1/scholarships/check-public` without requiring sign-in, with zero fake showcase preset clutter.
