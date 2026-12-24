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

Swiss editorial layouts with a restrained Klein blue accent. Light mode uses white surfaces on `#f7f7f8` paper, `#111214` ink, readable secondary neutrals, soft hairlines, and `#002fa7` Klein blue for key actions, pixel-art detail, focus rings, and active controls. Dark mode adapts every surface and raises the blue to `#7c9cff` for contrast. Emphasis panels (Wing introduction, product access, and chat-only boundaries) invert in both themes. There are no decorative gradients, drop shadows, or glow effects; the only blended gradients are the authentic Wing mark and Google Antigravity provider icon, and slider tracks use flat hard-stop fills. Body and display type use Helvetica Neue; the Wing app preview keeps Roboto for its native app typography.

- Layout: 1200px max width, asymmetric grids, left-aligned type, soft functional hairlines.
- Signature art: the chunky pixel **tnia** wordmark is the homepage opening; its near extrusion is Klein blue and its far extrusion is blue diagonal hatching, with drifting ink, blue, muted, and hollow pixels. The Wing mark uses its authentic gradient artwork on dark and light panels; provider icons restore Claude’s reduced secondary strokes and Google Antigravity’s gradient and accent colours.
- Wing app preview: the stage is a light surface with corner pixel accents, while the macOS app window stays dark in both themes with traffic-light chrome, the authentic Wing mark, provider-coloured controls, chat switching, the hosting calculator, and a keyboard-operable sidebar toggle.
- Project demo: the Wing page includes an interactive sample project tree with subprojects, search by title/project/provider (⌘K/Ctrl K focuses it, Escape clears), collapsible projects, and a live selected-chat detail pane.

## Structure

Each page has eight substantive sections.

- `src/pages/index.astro` — homepage (`/`): studio identity, Wing introduction/availability (“Wing is in development.”), developer workflow with a dependency-upgrade planning example distinct from credentials, existing tools/credentials, interactive reply example, keyboard-first interaction, local data (“Chat history, stored locally.” with local SQLite vs. CLI provider communication), product access with plain source requirements
- `src/pages/wing.astro` — Wing product page (`/wing`): identity/action with the mark integrated into the title row and the demo brought higher, full interactive demo, “Supported CLIs” table, interactive charts, “Plan without changing files.” boundaries, project tree/search demo, storage/privacy clarification, setup/prerequisites
- `src/layouts/Layout.astro` — shared head, per-page canonical/OG metadata, first-paint theme script and critical styles
- `src/components/SiteHeader.astro` — shared nav (pixel wordmark, page links, System / Light / Dark switch)
- `src/components/SiteFooter.astro` — shared footer with page-appropriate Home/Wing links
- `src/components/PixelWordmark.astro` — SVG pixel “tnia” lettering with blue near extrusion, blue hatch far extrusion, and drifting pixels
- `src/components/WingMark.astro` — authentic Wing mark with dark tile, pale wing, and blue-violet gradient
- `src/components/ProviderIcon.astro` — provider icons for Codex, Claude Code, Google Antigravity (authentic multi-colour gradient), and OpenCode
- `src/components/ReplyDemo.astro` — homepage interactive reply example: repositories slider (1–24, default 10) estimating weekly dependency-review time at 25 minutes per repository; default `4 h 10 min / week`
- `src/components/ChartDemo.astro` — Wing interactive chart preview: APAC share slider (10–70%, default 30%) reallocating the remainder 60/40 to US East/EU West, with Bar/Pie views and blue active controls; clearly labeled sample data
- `src/components/ProjectDemo.astro` — Wing interactive project tree/search demo: six sample chats across projects and a nested Docs subproject with provider icons, search filtering, collapsible projects, and selected-chat details
- `src/components/WingPreview.astro` — Wing desktop sample on the Wing page: sidebar with four labeled sample chats, each tied to one fixed provider; chat transcripts; inline hosting calculator in the default Codex chat (50,000 requests/day → `$675 / month`, 30-day month at `$0.45` per 1,000); sidebar toggle and keyboard-operable chats/slider
- `src/components/Icon.astro` — shared line icons for the previews
- `src/styles/global.css` — light/dark tokens, reset, shared button/link/code styles
- `src/styles/wing-preview.css` — dark Wing app preview and stage styles
- `public/fonts/roboto-var.woff2` — Roboto for the Wing app preview (OFL, copied from `wing/public/fonts`)

Homepage content links to `/wing` (header Wing, opening “See Wing”, Wing panel “Explore Wing”, access section “Explore Wing”, footer Wing). The product page links back to `/` (brand, nav Home, footer Home) and uses in-page anchors for `#wing-preview` and `#setup`. There are no external, app-download, installer, or public repository links. The `/wing` setup section and the homepage access section state plainly that there is no public download and that running Wing from source requires access to an existing copy of this repository, plus Node.js and Tauri’s macOS build prerequisites.

## Themes

Both pages share light and dark themes and follow the device setting by default.

- **Default / System**: tokens use CSS `light-dark()` with `color-scheme: light dark`, so the device preference applies even without JavaScript. Light is `#f7f7f8` paper with white surfaces and `#111214` ink; dark is `#0f1012` paper with `#15161a` surfaces and `#f5f5f6` ink. Blue is `#002fa7` in light and `#7c9cff` in dark. A small inline script in `Layout.astro` reads the saved preference before first paint, sets `data-theme` and `data-theme-pref`, and updates `theme-color` (`#f7f7f8` / `#0f1012`); critical inline CSS paints the matching background immediately.
- **Header switch**: `SiteHeader.astro` renders an accessible `radiogroup` with **System**, **Light**, and **Dark** (native radios, arrow-key navigation, visible blue focus ring, blue active state). Choosing **System** returns to live device settings, including changes while the page is open.
- **Persistence and fallback**: the preference is stored in `localStorage` under `tnia-theme`, with a `tnia-theme` cookie fallback when storage is blocked or throws. If both are unavailable, the choice still applies for the current page view. Cross-tab `storage` events are applied when storage is available. On `pageshow` (including persisted back-forward cache restores), the header script re-reads the stored preference and re-applies theme, `theme-color`, and the selected control.
- **Favicon**: `public/favicon.svg` is a Klein blue pixel tile in light mode and a brighter blue tile in dark mode, switching under `prefers-color-scheme: dark`.
