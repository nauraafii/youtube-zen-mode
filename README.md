# YouTube Zen Mode

Minimal, zero-dependency Tampermonkey userscript that removes algorithmic distractions on desktop YouTube without breaking comments, subscriptions, playlists, or transcripts.

## Preview

| View | Dark Mode | Light Mode |
| --- | :---: | :---: |
| **Home Launcher** | ![Home Launcher (Dark)](docs/screenshots/zen-home-dark.png) | ![Home Launcher (Light)](docs/screenshots/zen-home-light.png) |
| **Settings Menu** | <img src="docs/screenshots/zen-settings-dark.png" alt="Settings Menu (Dark)" width="260" /> | <img src="docs/screenshots/zen-settings-light.png" alt="Settings Menu (Light)" width="260" /> |
| **Watch Page** | ![Watch Page (Dark)](docs/screenshots/zen-watch-dark.png) | ![Watch Page (Light)](docs/screenshots/zen-watch-light.png) |

## Install

1. Install [Tampermonkey](https://www.tampermonkey.net/) (on Brave/Chrome MV3, enable **Developer mode** and **Allow User Scripts** in extension details).
2. Click to install directly:
   **[Install `youtube-zen-mode.user.js`](https://raw.githubusercontent.com/nauraafii/youtube-zen-mode/main/youtube-zen-mode.user.js)**
3. Reload YouTube (`Ctrl + Shift + R`).

## What It Suppresses

| Module | Default | Behavior |
| --- | :---: | --- |
| Home Feed | On | Hides algorithmic home grid on `/` and shows a quick launcher (`Search Videos`, `Subscriptions`, `Watch Later`, `History`). |
| Shorts | On | Hides Shorts shelves/items/tabs and redirects `/shorts/<id>` → `/watch?v=<id>` (`/shorts` → `/`). |
| Watch Recommendations | On | Hides `#related` and centers the player when no Playlist, Live Chat, or Transcript/Chapters panel is open. |
| Autoplay & End Screens | On | Disables the player autoplay toggle and hides end-screen cards, pause overlays, and fullscreen recommendation grids. |
| Navigation & Search Clutter | On | Hides notification bell, promos, Explore/Trending sidebar sections, and algorithmic shelves in search results. |
| Grayscale Thumbnails | Off | Optional monochrome filter on thumbnails to reduce visual clickbait. |

**Preserved by design:** Comments, Subscriptions (`/feed/subscriptions`), channel pages, active playlists, live chat, descriptions, chapters, and transcripts.

## Controls

- **`Alt + Z`** — Toggle Zen Mode on/off (ignored inside text inputs and on key repeat).
- **Bottom-right `Zen: ON/OFF` pill** — Opens per-module toggles (auto-hidden in fullscreen).
- **Tampermonkey menu** — Mirrors all toggles and persists settings via `GM_setValue`.

## Technical Notes

- Runs at `@run-at document-start` with attribute-driven CSS (`html[data-yt-zen="on"]`) to prevent FOUC and avoid permanent `MutationObserver` overhead.
- Compliant with YouTube's Trusted Types CSP (no `innerHTML` or raw HTML sinks).
- Handles YouTube SPA transitions via `yt-navigate-*`, `yt-page-data-updated`, `popstate`, and `window.onurlchange`.

## Testing

Requires Node.js 20+:

```bash
node --test
```

## License

MIT — see [LICENSE](LICENSE).
