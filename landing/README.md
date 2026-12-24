# Tnia landing

Static Astro site for Tnia (`tnia.xyz`) and its first product, Wing: the homepage at `/` and the Wing product page at `/wing`.

Wing’s current positioning is one chat interface for the AI tools you already sign in to through the CLIs installed on your Mac. It does not download or manage models. Keep copy grounded in `wing/README.md`; speculative future integrations are not part of this site.

## Develop

From `landing/`:

```sh
npm install
npm run astro -- dev --background
```

Manage the background dev server with `npm run astro -- dev status`, `npm run astro -- dev logs`, and `npm run astro -- dev stop` (see `AGENTS.md`). The server runs at `http://localhost:4321`.

## Build

```sh
npm run build
npm run preview
```

The static site is written to `dist/`.

## Design

Swiss two-colour system: exactly two colours, `#111111` ink and `#fafafa` chalk, inverted in dark mode. There are no other colour values, opacity shades, gradients, or shadows in the styles or artwork. Hierarchy comes from scale, weight, spacing, 1px outlines, hatching, solid inverse blocks, and native control styling. Body and display type use Helvetica Neue; the Wing app preview keeps Roboto for its native app typography.

- Layout: 1200px max width, 12-column asymmetric grids, left-aligned type, functional hairlines.
- Signature art: the chunky pixel **tnia** wordmark is the homepage opening; its extrusion uses a solid ink layer plus a diagonal hatch layer, and drifting pixels are solid, hollow, or hatched. Wing uses its actual mark, redrawn in the same two colours, on solid ink/chalk panels.
- Wing app preview and sample cards are monochrome too and invert with the page theme.

## Structure

- `src/pages/index.astro` — homepage (`/`): studio identity, Wing introduction/availability, developer workflow, existing tools/credentials, interactive reply example, keyboard-first interaction, local data, product access
- `src/pages/wing.astro` — Wing product page (`/wing`): identity/action, full interactive demo, supported CLIs/auth, interactive charts, chat-only boundaries, projects/search/shortcuts, storage/privacy, setup/prerequisites
- `src/layouts/Layout.astro` — shared head, per-page canonical/OG metadata, first-paint theme script and critical styles
- `src/components/SiteHeader.astro` — shared nav (pixel wordmark, page links, System / Light / Dark switch)
- `src/components/SiteFooter.astro` — shared footer with page-appropriate Home/Wing links
- `src/components/PixelWordmark.astro` — two-colour SVG pixel “tnia” lettering with solid/hatch extrusion and drifting pixels
- `src/components/WingMark.astro` — two-colour version of the Wing mark with default and inverse variants
- `src/components/ProviderIcon.astro` — monochrome CLI icons (Codex, Claude Code, Google Antigravity, OpenCode)
- `src/components/ReplyDemo.astro` — homepage interactive reply example: repositories slider (1–24, default 10) estimating weekly dependency-review time at 25 minutes per repository; default `4 h 10 min / week`
- `src/components/ChartDemo.astro` — Wing interactive chart preview: APAC share slider (10–70%, default 30%) reallocating the remainder 60/40 to US East/EU West, with Bar/Pie views; clearly labeled sample data
- `src/components/WingPreview.astro` — Wing desktop sample on the Wing page: sidebar with four labeled sample chats, each tied to one fixed provider; chat transcripts; inline hosting calculator in the default Codex chat (50,000 requests/day → `$675 / month`, 30-day month at `$0.45` per 1,000); sidebar toggle and keyboard-operable chats/slider
- `src/components/Icon.astro` — shared line icons for the preview
- `src/styles/global.css` — two-colour tokens, reset, shared button/link/code styles
- `public/fonts/roboto-var.woff2` — Roboto for the Wing app preview (OFL, copied from `wing/public/fonts`)

Homepage content links to `/wing` (header Wing, hero “See Wing”, Wing panel “Explore Wing”, access section “Explore Wing”, footer Wing). The product page links back to `/` (brand, nav Home, footer Home) and uses in-page anchors for `#wing-preview` and `#setup`. There are no external, app-download, installer, or public repository links. The `/wing` setup section states that setup requires access to an existing copy of this repository, plus Node.js and Tauri’s macOS build prerequisites.

## Themes

Both pages share light and dark themes and follow the device setting by default.

- **Default / System**: tokens use CSS `light-dark()` with `color-scheme: light dark`, so the device preference applies even without JavaScript. Light is chalk `#fafafa` with ink `#111111`; dark is ink with chalk. A small inline script in `Layout.astro` reads the saved preference before first paint, sets `data-theme` and `data-theme-pref`, and updates `theme-color` (`#fafafa` / `#111111`); critical inline CSS paints the matching background immediately.
- **Header switch**: `SiteHeader.astro` renders an accessible `radiogroup` with **System**, **Light**, and **Dark** (native radios, arrow-key navigation, visible focus ring). Choosing **System** returns to live device settings, including changes while the page is open.
- **Persistence and fallback**: the preference is stored in `localStorage` under `tnia-theme`, with a `tnia-theme` cookie fallback when storage is blocked or throws. If both are unavailable, the choice still applies for the current page view. Cross-tab `storage` events are applied when storage is available. On `pageshow` (including persisted back-forward cache restores), the header script re-reads the stored preference and re-applies theme, `theme-color`, and the selected control.
- **Favicon**: `public/favicon.svg` uses only `#111111` and `#fafafa` and inverts under `prefers-color-scheme: dark`.
