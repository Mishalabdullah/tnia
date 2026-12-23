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

## Structure

- `src/pages/index.astro` — homepage (`/`): hero, Wing product section with live preview, feature rows
- `src/pages/wing.astro` — Wing product page (`/wing`): macOS hero with the Wing mark, shared interactive preview, capabilities, compatibility table, and source setup steps
- `src/layouts/Layout.astro` — shared document head, per-page canonical/OG metadata, first-paint theme script, global styles
- `src/components/SiteHeader.astro` — shared minimal nav (pixel wordmark, Home/Wing links, System / Light / Dark theme switch)
- `src/components/Hero.astro` — pixel wordmark, headline, and studio intro (homepage)
- `src/components/PixelWordmark.astro` — custom SVG pixel “tnia” lettering
- `src/components/ProductSection.astro` — `01 / Product` Wing intro, Explore Wing CTA, live-preview link (homepage)
- `src/components/WingPreview.astro` — shared Wing desktop preview used on both pages: sidebar with four sample chats, each tied to one fixed provider; chat transcripts; inline hosting calculator in the default Codex chat (defaults to 50,000 requests/day); local preview styles and minimal script
- `src/components/FeatureRows.astro` — three Wing feature rows (homepage)
- `src/components/SiteFooter.astro` — shared minimal footer with page-appropriate Home/Wing links
- `src/styles/global.css` — design tokens, reset, shared classes
- `public/fonts/roboto-var.woff2` — Roboto for the Wing preview (OFL, copied from `wing/public/fonts`)

The preview's hosting estimate uses `$0.45 per 1,000 requests` over a 30-day month: at 50,000 requests/day, 1,500,000 monthly requests cost `$675 / month`. Selecting a sample chat in the preview sidebar swaps the full transcript and the fixed provider pill together, matching Wing's rule that a chat's provider does not change after it starts.

Homepage content links to the product page at `/wing` (header Wing, hero “Meet Wing”, product “Explore Wing”, footer Wing), and the product page links back to `/` (brand, nav Home, breadcrumb, footer Home). Page sections use in-page anchors (`#wing-preview`, `#setup`). There are no external, app-download, installer, or public repository links, and the `/wing` setup section explicitly states that no public app download or public repository link is offered there and that running from source requires access to an existing copy of this repository. Wing’s copy also makes clear that there are no models to download or manage; the CLIs own their models and credentials.

## Themes

Both pages share light and dark themes and follow the device setting by default.

- **Default / System**: colours use CSS `light-dark()` with `color-scheme: light dark`, so the device preference applies even without JavaScript. A small inline script in `Layout.astro` reads the saved preference before first paint and sets `data-theme` and `data-theme-pref` on `<html>`; a critical inline style paints the matching background immediately.
- **Header switch**: `SiteHeader.astro` renders an accessible `radiogroup` with **System**, **Light**, and **Dark** (native radios, arrow-key navigation, visible focus ring). Choosing **System** returns to live device settings, including changes while the page is open.
- **Persistence and fallback**: the preference is stored in `localStorage` under `tnia-theme`, with a `tnia-theme` cookie fallback when storage is blocked or throws. If both are unavailable, the choice still applies for the current page view. Cross-tab `storage` changes are applied when storage is available. On `pageshow` (including persisted back-forward cache restores and back/forward navigations), the header script re-reads the stored preference and re-applies theme, `theme-color`, and the selected control.
- **Palette**: light uses warm paper, near-black ink, and electric blue; dark uses warm charcoal, ivory, and a brighter periwinkle blue. Pixel extrusion layers and scatter pixels have separate light/dark tokens (`--px-*`), and `prefers-contrast: more` strengthens hairlines and secondary text. The Wing app window inside the preview intentionally stays dark in both themes; only its mat, dot grid, ring, and caption adapt.
