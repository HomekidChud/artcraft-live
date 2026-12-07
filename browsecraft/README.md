# BrowseCraft

A browser workspace that runs inside a web page: tabs, an omnibox with search bangs, bookmarks, grouped history, themes, a local profile you can export, and an offline shell. Built directly in this repository, like EditCraft, UnityCraft, RobloxCraft and PlaneCraft — one static page, no build step, no account, no server.

BrowseCraft began as the single-page **SiteLoader** website viewer and was rebuilt for the ArtCraft Live suite: renamed, restructured around a tested core module, and extended with real multi-tab browsing, an omnibox with suggestions, a profile store and honest handling of sites that refuse to be embedded.

## What changed from SiteLoader

| Area | SiteLoader | BrowseCraft |
|---|---|---|
| Tabs | One pretend tab | Real tabs: create, close, switch, session restore, per-tab back/forward |
| Address bar | Navigate or search | Omnibox with ranked suggestions (bookmarks, history, direct address, search), `!bang` engine overrides |
| Search | Google only | Six engines with per-query bangs (`!w`, `!d`, `!gh`, `!yt`, `!b`) and a default chosen in settings. Bing and Wikipedia render results inside the app; Google, DuckDuckGo, YouTube and GitHub refuse framing, so a bang to one of those opens the results in a real browser tab — and a plain query quietly re-runs on Bing instead of dead-ending |
| Bookmarks | Add / remove | Add, rename, delete, filter, copy address, export and import |
| History | Flat list, clear all | Grouped by day, searchable, visit counts, per-row delete, clear all |
| Blocked sites | A static warning on the home page | Detection of known blockers. Searches on a non-embeddable engine are re-run where they work; other blocked pages get a card with Open in a new tab, Copy link and a per-host "hide this warning" |
| Appearance | Dark only | Dark / light / system, persisted, with `prefers-reduced-motion` support |
| Data | Two localStorage keys | Versioned keys, one-time migration from the old SiteLoader keys, JSON profile export/import |
| Keyboard | Ctrl+L, Esc | Ctrl+L/K, Ctrl+T, Ctrl+W, Ctrl+Tab, Alt+←/→, Ctrl+D, Ctrl+H, Ctrl+Shift+O, Ctrl+Shift+B, `?` |
| Layout | Fixed sidebar | Focus mode, collapsible sidebar, and on phones a two-row top bar with the workspace in a slide-in drawer so pages get the full width |
| Offline | None | Service worker caches the app shell cache-first, so repeat visits paint in well under a second; installable manifest |
| Tests | None | Pure core module covered by `node --test browsecraft/tests/*.test.js` |

## Files

| File | Purpose |
|---|---|
| `index.html` | The whole app — layout, styles and UI logic (one page, no build step) |
| `core.mjs` | DOM-free logic: address parsing, bangs, embed heuristics, bookmarks, history, omnibox ranking, profile import/export, legacy migration |
| `tests/core.test.js` | 21 Node tests over `core.mjs` |
| `sw.js` | Service worker: cache-first shell (the app plus the two shared suite scripts) with background refresh |
| `manifest.webmanifest`, `icon.svg` | Installable-app metadata |

## How the browser part actually works

Each tab is a separate `<iframe>`. BrowseCraft therefore cannot read the pages you open — no titles from cross-origin sites (tab titles are hostnames), no DOM access, no ad blocking, no injected reader mode, no cookie or password handling. Tab titles are labelled honestly as hostnames rather than guessed.

Because the frames are ordinary iframes, the browser's own security model applies: sites that send `X-Frame-Options: DENY/SAMEORIGIN` or a `CSP frame-ancestors` rule cannot be displayed, and no amount of page code can override that. This is why Google, DuckDuckGo, YouTube and GitHub search results never appear in an embedded frame.

BrowseCraft handles that instead of apologising for it:

- **Search always lands somewhere that works.** Bing and Wikipedia are marked framable, because their results pages really do render inside a frame. They are the default and the fallback.
- **Queries aimed at a non-framable engine are re-run.** A search on Google, DuckDuckGo or YouTube is read for its query text and issued again on Bing inside the tab, with a status line saying so. The setting "Rescue searches that cannot load here" turns that off if you would rather see the explanation.
- **Everything else gets an explanation.** For a blocked page that is not a search, the card says which rule the site sent and offers **Open in a new tab**, **Copy link** and a per-host **Hide this warning** (the frame will still be blank — that is the browser, not the app).

The heuristic list can be wrong in both directions — a site may block a path that is not listed, and a listed site may allow some pages — which is why the card is an explanation, not a verdict, and why the frame can always be revealed.

## Privacy and data

- Bookmarks, history, pinned links, open tabs and settings live in this browser's `localStorage` under `browsecraft.v1.*`. Clearing site data removes them.
- A one-time migration copies the old `slt-bookmarks` / `slt-history` keys if the new keys are absent, so upgrading from SiteLoader keeps your data.
- Repeat visits are served from the cache first and refreshed in the background, so the app paints before the network answers. Pinned and recently bookmarked origins are preconnected during idle time so the first page you open skips DNS and the TLS handshake.
- Nothing is sent anywhere by BrowseCraft itself. The only network traffic is the pages you choose to open, their own favicon requests, and the service worker fetching this app's files.
- Profile export is a local JSON download; profile import validates the format, accepts only `http:`/`https:` URLs and drops everything else.
- The page loads the shared [inspector](../inspector/inspector.js) and [chat widget](../assistant/widget.js) (`data-craft="browsecraft"`), like every other app in this suite.

## Honesty ledger

| Claim | Status |
|---|---|
| Real tabs | True — one iframe per tab, independent history stacks, session restore |
| Reads page titles | **False** — cross-origin frames are opaque, so tabs show the hostname |
| Blocks ads or trackers | **False** — nothing is filtered; it is a viewer, not an ad blocker |
| Renders any site | **False** — sites that refuse framing show an explanation card instead |
| Search suggestions | Local only — matched against your own bookmarks and history; no autocomplete service is queried |
| Syncs between devices | **False** — export/import a profile file to move data manually |
| Works offline | The app shell does; the pages you open obviously do not |
| Stores passwords | **False** — no credential handling at all |

## Run and test

The app is an ES-module page, so it needs an HTTP origin (`file://` will not work):

```sh
npm run serve            # python -m http.server 8000 --bind 127.0.0.1
# open http://127.0.0.1:8000/browsecraft/
npm run test:browsecraft # node --test browsecraft/tests/*.test.js
```

`Ctrl+Shift+I` opens the shared page inspector; the floating button at the bottom right does the same if your browser reserves that shortcut.
