# Savi Gaming — Website

Official showcase website for the **Savi Gaming** YouTube channel
(https://www.youtube.com/@savigaming06). It lists the channel's videos via the
YouTube Data API, can search them, and embeds a custom watch page built on the
YouTube IFrame Player API.

Hosted as **Cloudflare Pages static assets** (everything in `public/`) with a
**Cloudflare Worker** (`workers/`) that proxies the YouTube API so the API key
is never exposed to browsers.

> Fan-made, unofficial, and unaffiliated. Not endorsed by Savi Gaming unless
> authorised.

---

## Structure

```
public/                 Cloudflare Pages static assets (the site)
  index.html            Home page
  watch.html            Watch page (player shell; content rendered by JS)
  404.html              Custom 404 page
  robots.txt            Search-crawler rules (API blocked)
  sitemap.xml           Home + watch pages
  _headers              CSP + cache-control rules for assets
  assets/               favicon, resized logo PNGs
  css/                  style.css (shared), watch.css (watch page)
  js/                   app.js, util.js, videos.js, search.js,
                        player.js, watch.js, storage.js
workers/
  api.js                Worker: video/channel/comments API + bot SSR for /watch
  wrangler.toml         Workers configuration
tools/
  resize_logo.py        Pure-stdlib PNG resizer for the logo variants
tests/
  run.mjs               48 unit checks (no dependencies)
  check-syntax.js       node --check across all JS files
```

## Architecture notes

- The Worker is the entry point for every request (Pages `run_worker_first` for
  `/api/*`, plus the site root routes through the Worker). Static assets are
  fetched through `env.ASSETS.fetch`; missing assets return `public/404.html`.
- The YouTube API key must be stored as a Worker secret `YOUTUBE_API_KEY`
  (never in the repo). Without it the site still serves static assets, but all
  `/api/*` endpoints fail cleanly.
- `/watch?v=<id>` is server-rendered for crawlers/social scrapers (Open Graph,
  Twitter Cards, JSON-LD) and answers `vary: user-agent`; real users get the
  client-rendered page.
- The watch page disables YouTube's native controls (controls=0) and provides
  an original "rainbow trail + animated cat" timeline and control bar below the
  player. In-page keyboard shortcuts: `Space`/`K` play/pause, `M` mute, `F`
  fullscreen, arrows seek/volume.

## Setup

Requirements: Node 18+ (for the local tests) and `npx wrangler` 4.x.

```sh
# 1. Install (no runtime deps; wrangler is fetched on demand)
npm install        # optional; there are no dependencies

# 2. Create the API binding (store the key in Workers, not in git)
npx wrangler secret put YOUTUBE_API_KEY

# 3. Point the API key secret at the deployed worker
npx wrangler deploy
```

The Pages project must be configured so `workers/wrangler.toml` is deployed
(the worker script) and `public/` is the static asset directory. Both must use
the same project name (see `wrangler.toml`).

## Local development

The Worker preview requires the `YOUTUBE_API_KEY` secret, which does not exist
in local dev. Options:

```sh
# Simulate by setting a temporary local key after copying your secret:
npx wrangler dev --var YOUTUBE_API_KEY:$(grep -o ... yourself)
```

For static-only work, open `public/index.html` directly in a browser; the
video grids will show an error state when the API can't be reached.

## Validation

```sh
npm run check     # unit tests + syntax checks across all JS files
```

Checks cover video-ID validation, ISO-8601 duration parsing/formatting, chapter
parsing, formatting helpers, and localStorage watch-later/history behaviour
(including corrupt-data safety).

## Adding the logo variants

`public/assets/images/Logo.png` was removed after conversion; regenerate the
optimised squares from the source if it is ever updated:

```sh
python3 tools/resize_logo.py path/to/Logo.png public/assets/images/logo-nav.png public/assets/images/logo-hero.png
```

The tool only depends on the Python standard library.