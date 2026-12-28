// ==UserScript==
// @name         YouTube Zen Mode
// @namespace    https://github.com/nauraafii/youtube-zen-mode
// @version      1.1.0
// @description  Distraction-free YouTube desktop interface: suppresses Home feed, Shorts (with player redirect), watch sidebar recommendations, end screens, autoplay, and navigation/search clutter while preserving comments, subscriptions, playlists, and transcripts.
// @author       nauraafii
// @license      MIT
// @homepageURL  https://github.com/nauraafii/youtube-zen-mode
// @supportURL   https://github.com/nauraafii/youtube-zen-mode/issues
// @downloadURL  https://raw.githubusercontent.com/nauraafii/youtube-zen-mode/main/youtube-zen-mode.user.js
// @updateURL    https://raw.githubusercontent.com/nauraafii/youtube-zen-mode/main/youtube-zen-mode.user.js
// @match        https://www.youtube.com/*
// @match        https://youtube.com/*
// @exclude      https://www.youtube.com/embed/*
// @exclude      https://www.youtube.com/live_chat*
// @grant        GM_addStyle
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @grant        GM_unregisterMenuCommand
// @grant        window.onurlchange
// @run-at       document-start
// @noframes
// ==/UserScript==

/*
 * MIT License
 *
 * Architecture Overview:
 * - Injects an attribute-driven stylesheet at `document-start` to avoid FOUC.
 * - Toggles individual modules via `data-yt-zen*` attributes on `<html>`,
 *   avoiding permanent MutationObservers on YouTube's dynamic Polymer DOM.
 * - Uses native DOM APIs (`createElement`, `textContent`) exclusively so every
 *   UI element remains compliant with YouTube's Trusted Types CSP.
 * - Preserves comments, Subscriptions, channel pages, playlists, live chat,
 *   and expanded engagement panels (Transcripts, Chapters).
 */

(() => {
  'use strict';

  // Guard embed and live_chat paths explicitly instead of comparing
  // `window.top !== window.self`, which can misreport inside sandboxed proxies.
  if (
    window.location.pathname.startsWith('/embed/') ||
    window.location.pathname.startsWith('/live_chat')
  ) {
    return;
  }

  // =========================================================================
  // Constants & Configuration Schema
  // =========================================================================

  const VERSION = '1.1.0';
  const STORAGE_KEY = 'yt_zen_mode_config_v1';
  const STYLE_ELEMENT_ID = 'yt-zen-mode-style';
  const AUTOPLAY_POLL_INTERVAL_MS = 500;
  const AUTOPLAY_MAX_ATTEMPTS = 12;
  const EARLY_DOM_MAX_RETRIES = 20;

  /**
   * @typedef {{
   *   enabled: boolean,
   *   hideHome: boolean,
   *   hideShorts: boolean,
   *   hideSidebar: boolean,
   *   hideEndscreen: boolean,
   *   hideClutter: boolean,
   *   grayscaleThumbs: boolean
   * }} ZenConfig
   */

  /** @type {Readonly<ZenConfig>} */
  const DEFAULT_CONFIG = Object.freeze({
    enabled: true,
    hideHome: true,
    hideShorts: true,
    hideSidebar: true,
    hideEndscreen: true,
    hideClutter: true,
    grayscaleThumbs: false,
  });

  /** @type {ReadonlyArray<readonly [keyof ZenConfig, string]>} */
  const MODULE_DEFINITIONS = Object.freeze([
    ['hideHome', 'Hide Home Feed'],
    ['hideShorts', 'Block Shorts & Redirect'],
    ['hideSidebar', 'Hide Watch Recommendations'],
    ['hideEndscreen', 'Disable Autoplay & End Screens'],
    ['hideClutter', 'Hide Notifications, Explore & Promos'],
    ['grayscaleThumbs', 'Grayscale Thumbnails'],
  ]);

  // =========================================================================
  // Persistence (Strict Schema Sanitization)
  // =========================================================================

  /**
   * Whitelists known configuration keys and coerces values to strict booleans,
   * stripping obsolete or malformed fields from older versions.
   *
   * @param {unknown} raw
   * @returns {ZenConfig}
   */
  function sanitizeConfig(raw) {
    /** @type {ZenConfig} */
    const clean = { ...DEFAULT_CONFIG };
    if (!raw || typeof raw !== 'object') return clean;

    for (const key of Object.keys(DEFAULT_CONFIG)) {
      if (Object.prototype.hasOwnProperty.call(raw, key)) {
        clean[key] = Boolean(raw[key]);
      }
    }
    return clean;
  }

  /** @returns {ZenConfig} */
  function loadConfig() {
    try {
      const raw =
        typeof GM_getValue === 'function'
          ? GM_getValue(STORAGE_KEY, null)
          : window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return { ...DEFAULT_CONFIG };
      const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
      return sanitizeConfig(parsed);
    } catch {
      return { ...DEFAULT_CONFIG };
    }
  }

  /** @param {ZenConfig} cfg */
  function saveConfig(cfg) {
    try {
      const serialized = JSON.stringify(sanitizeConfig(cfg));
      if (typeof GM_setValue === 'function') {
        GM_setValue(STORAGE_KEY, serialized);
      } else {
        window.localStorage.setItem(STORAGE_KEY, serialized);
      }
    } catch {
      // Ignore storage quota or restricted-context errors
    }
  }

  const config = loadConfig();

  // =========================================================================
  // Stylesheet
  // =========================================================================

  const ZEN_CSS = `
/* ==========================================================================
   YouTube Zen Mode Stylesheet
   Controlled via data-yt-zen* attributes on <html>
   ========================================================================== */

/* 1. Home Feed (strictly scoped to "/" so Subscriptions & Channels remain intact) */
html[data-yt-zen="on"][data-yt-zen-home="1"][data-yt-zen-page="home"] ytd-browse,
html[data-yt-zen="on"][data-yt-zen-home="1"] ytd-browse[page-subtype="home"] ytd-rich-grid-renderer,
html[data-yt-zen="on"][data-yt-zen-home="1"] ytd-browse[page-subtype="home"] ytd-feed-filter-chip-bar-renderer,
html[data-yt-zen="on"][data-yt-zen-home="1"] ytd-browse[page-subtype="home"] #primary,
html[data-yt-zen="on"][data-yt-zen-home="1"] ytd-browse[page-subtype="home"] #header,
html[data-yt-zen="on"][data-yt-zen-home="1"] ytd-browse[page-subtype="home"] ytd-two-column-browse-results-renderer {
  display: none !important;
}

/* 2. YouTube Shorts (shelves, feed items, search hits, navigation links, channel tabs) */
html[data-yt-zen="on"][data-yt-zen-shorts="1"] ytd-reel-shelf-renderer,
html[data-yt-zen="on"][data-yt-zen-shorts="1"] ytd-rich-shelf-renderer[is-shorts],
html[data-yt-zen="on"][data-yt-zen-shorts="1"] ytd-rich-section-renderer:has(ytd-rich-shelf-renderer[is-shorts]),
html[data-yt-zen="on"][data-yt-zen-shorts="1"] ytd-rich-section-renderer:has(ytm-shorts-lockup-view-model),
html[data-yt-zen="on"][data-yt-zen-shorts="1"] ytd-rich-section-renderer:has(ytm-shorts-lockup-view-model-v2),
html[data-yt-zen="on"][data-yt-zen-shorts="1"] grid-shelf-view-model:has(ytm-shorts-lockup-view-model),
html[data-yt-zen="on"][data-yt-zen-shorts="1"] grid-shelf-view-model:has(ytm-shorts-lockup-view-model-v2),
html[data-yt-zen="on"][data-yt-zen-shorts="1"] grid-shelf-view-model:has(a[href^="/shorts/"]),
html[data-yt-zen="on"][data-yt-zen-shorts="1"] ytm-shorts-lockup-view-model,
html[data-yt-zen="on"][data-yt-zen-shorts="1"] ytm-shorts-lockup-view-model-v2,
html[data-yt-zen="on"][data-yt-zen-shorts="1"] ytd-video-renderer:has(a[href^="/shorts/"]),
html[data-yt-zen="on"][data-yt-zen-shorts="1"] ytd-rich-item-renderer:has(a[href^="/shorts/"]),
html[data-yt-zen="on"][data-yt-zen-shorts="1"] ytd-rich-item-renderer:has(ytm-shorts-lockup-view-model),
html[data-yt-zen="on"][data-yt-zen-shorts="1"] ytd-grid-video-renderer:has(a[href^="/shorts/"]),
html[data-yt-zen="on"][data-yt-zen-shorts="1"] ytd-compact-video-renderer:has(a[href^="/shorts/"]),
html[data-yt-zen="on"][data-yt-zen-shorts="1"] yt-lockup-view-model:has(a[href^="/shorts/"]),
html[data-yt-zen="on"][data-yt-zen-shorts="1"] ytd-guide-entry-renderer:has(a[title="Shorts"]),
html[data-yt-zen="on"][data-yt-zen-shorts="1"] ytd-guide-entry-renderer:has(a[href^="/shorts"]),
html[data-yt-zen="on"][data-yt-zen-shorts="1"] ytd-mini-guide-entry-renderer[aria-label="Shorts"],
html[data-yt-zen="on"][data-yt-zen-shorts="1"] ytd-mini-guide-entry-renderer:has(a[href^="/shorts"]),
html[data-yt-zen="on"][data-yt-zen-shorts="1"] yt-tab-shape[tab-title="Shorts"],
html[data-yt-zen="on"][data-yt-zen-shorts="1"] ytd-shorts {
  display: none !important;
}

/* 3. Watch Page Sidebar Recommendations (preserves active Playlist, Live Chat, Transcripts/Chapters) */
html[data-yt-zen="on"][data-yt-zen-sidebar="1"] ytd-watch-flexy #related,
html[data-yt-zen="on"][data-yt-zen-sidebar="1"] ytd-watch-next-secondary-results-renderer,
html[data-yt-zen="on"][data-yt-zen-sidebar="1"] ytd-watch-flexy #secondary #merch-shelf {
  display: none !important;
}

html[data-yt-zen="on"][data-yt-zen-sidebar="1"] ytd-watch-flexy:not([fullscreen]) #secondary:not(:has(
  ytd-playlist-panel-renderer:not([hidden]),
  ytd-live-chat-frame:not([collapsed]):not([hidden]),
  ytd-engagement-panel-section-list-renderer[visibility="ENGAGEMENT_PANEL_VISIBILITY_EXPANDED"]
)) {
  display: none !important;
}

html[data-yt-zen="on"][data-yt-zen-sidebar="1"] ytd-watch-flexy:not([fullscreen]):not(:has(
  #secondary ytd-playlist-panel-renderer:not([hidden]),
  #secondary ytd-live-chat-frame:not([collapsed]):not([hidden]),
  #secondary ytd-engagement-panel-section-list-renderer[visibility="ENGAGEMENT_PANEL_VISIBILITY_EXPANDED"]
)) #columns {
  justify-content: center !important;
}

html[data-yt-zen="on"][data-yt-zen-sidebar="1"] ytd-watch-flexy:not([fullscreen]):not(:has(
  #secondary ytd-playlist-panel-renderer:not([hidden]),
  #secondary ytd-live-chat-frame:not([collapsed]):not([hidden]),
  #secondary ytd-engagement-panel-section-list-renderer[visibility="ENGAGEMENT_PANEL_VISIBILITY_EXPANDED"]
)) #primary {
  margin-left: auto !important;
  margin-right: auto !important;
  padding-right: var(--ytd-watch-flexy-panel-margin, 24px) !important;
}

/* 4. End Screens, Pause Overlays, Fullscreen Recommendation Grid, Cards & Autoplay Countdown */
html[data-yt-zen="on"][data-yt-zen-endscreen="1"] .ytp-endscreen-content,
html[data-yt-zen="on"][data-yt-zen-endscreen="1"] .html5-endscreen,
html[data-yt-zen="on"][data-yt-zen-endscreen="1"] .ytp-ce-element,
html[data-yt-zen="on"][data-yt-zen-endscreen="1"] .ytp-cards-teaser,
html[data-yt-zen="on"][data-yt-zen-endscreen="1"] .ytp-pause-overlay,
html[data-yt-zen="on"][data-yt-zen-endscreen="1"] .ytp-pause-overlay-container,
html[data-yt-zen="on"][data-yt-zen-endscreen="1"] .ytp-fullscreen-grid,
html[data-yt-zen="on"][data-yt-zen-endscreen="1"] .ytp-fullscreen-grid-stills-container,
html[data-yt-zen="on"][data-yt-zen-endscreen="1"] .ytp-modern-videowall-still,
html[data-yt-zen="on"][data-yt-zen-endscreen="1"] .ytp-fullscreen-grid-expand-button,
html[data-yt-zen="on"][data-yt-zen-endscreen="1"] .ytp-autonav-endscreen-countdown-overlay {
  display: none !important;
}

/* 5. Header Notifications, Explore / More from YouTube, Promos & Search Algorithmic Shelves */
html[data-yt-zen="on"][data-yt-zen-clutter="1"] ytd-notification-topbar-button-renderer,
html[data-yt-zen="on"][data-yt-zen-clutter="1"] ytd-mealbar-promo-renderer,
html[data-yt-zen="on"][data-yt-zen-clutter="1"] ytd-banner-promo-renderer,
html[data-yt-zen="on"][data-yt-zen-clutter="1"] ytd-statement-banner-renderer,
html[data-yt-zen="on"][data-yt-zen-clutter="1"] ytd-primetime-promo-renderer,
html[data-yt-zen="on"][data-yt-zen-clutter="1"] ytd-brand-video-shelf-renderer,
html[data-yt-zen="on"][data-yt-zen-clutter="1"] ytd-merch-shelf-renderer,
html[data-yt-zen="on"][data-yt-zen-clutter="1"] ytd-ticket-shelf-renderer,
html[data-yt-zen="on"][data-yt-zen-clutter="1"] ytd-search ytd-shelf-renderer,
html[data-yt-zen="on"][data-yt-zen-clutter="1"] ytd-search ytd-horizontal-card-list-renderer,
html[data-yt-zen="on"][data-yt-zen-clutter="1"] ytd-guide-section-renderer:has(a[href="/feed/trending"]),
html[data-yt-zen="on"][data-yt-zen-clutter="1"] ytd-guide-section-renderer:has(a[href="/gaming"]),
html[data-yt-zen="on"][data-yt-zen-clutter="1"] ytd-guide-section-renderer:has(a[href*="music.youtube.com"]),
html[data-yt-zen="on"][data-yt-zen-clutter="1"] ytd-guide-entry-renderer:has(a[href="/feed/trending"]),
html[data-yt-zen="on"][data-yt-zen-clutter="1"] ytd-guide-entry-renderer:has(a[href="/feed/explore"]),
html[data-yt-zen="on"][data-yt-zen-clutter="1"] ytd-guide-entry-renderer:has(a[href="/playables"]) {
  display: none !important;
}

/* 6. Optional Grayscale Thumbnails */
html[data-yt-zen="on"][data-yt-zen-grayscale="1"] ytd-thumbnail img,
html[data-yt-zen="on"][data-yt-zen-grayscale="1"] yt-thumbnail-view-model img {
  filter: grayscale(100%) contrast(0.92) !important;
  transition: filter 0.2s ease !important;
}

html[data-yt-zen="on"][data-yt-zen-grayscale="1"] ytd-thumbnail:hover img,
html[data-yt-zen="on"][data-yt-zen-grayscale="1"] yt-thumbnail-view-model:hover img {
  filter: grayscale(35%) !important;
}

/* ==========================================================================
   Zen Home Launcher (visible only on "/" when Home Feed is hidden)
   ========================================================================== */
#yt-zen-home-overlay {
  display: none;
  position: fixed;
  top: 56px;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 10;
  align-items: center;
  justify-content: center;
  padding: 24px;
  pointer-events: none;
  box-sizing: border-box;
  font-family: "Roboto", "Arial", sans-serif;
}

html[data-yt-zen="on"][data-yt-zen-home="1"][data-yt-zen-page="home"] #yt-zen-home-overlay {
  display: flex;
}

.yt-zen-home-card {
  pointer-events: auto;
  width: 100%;
  max-width: 520px;
  padding: 32px 28px;
  border-radius: 16px;
  text-align: center;
  background: var(--yt-spec-raised-background, #212121);
  color: var(--yt-spec-text-primary, #f1f1f1);
  border: 1px solid var(--yt-spec-10-percent-layer, rgba(255, 255, 255, 0.12));
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.22);
}

.yt-zen-home-badge {
  display: inline-block;
  padding: 4px 10px;
  margin-bottom: 14px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  background: var(--yt-spec-badge-chip-background, rgba(255, 255, 255, 0.1));
  color: var(--yt-spec-text-secondary, #aaaaaa);
}

.yt-zen-home-title {
  margin: 0 0 10px 0;
  font-size: 22px;
  font-weight: 600;
  line-height: 1.3;
  color: var(--yt-spec-text-primary, #f1f1f1);
}

.yt-zen-home-desc {
  margin: 0 0 22px 0;
  font-size: 14px;
  line-height: 1.55;
  color: var(--yt-spec-text-secondary, #aaaaaa);
}

.yt-zen-home-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  justify-content: center;
  margin-bottom: 18px;
}

.yt-zen-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 9px 16px;
  border-radius: 999px;
  font-size: 13px;
  font-weight: 500;
  text-decoration: none;
  cursor: pointer;
  border: 1px solid var(--yt-spec-10-percent-layer, rgba(255, 255, 255, 0.14));
  background: var(--yt-spec-badge-chip-background, rgba(255, 255, 255, 0.08));
  color: var(--yt-spec-text-primary, #f1f1f1);
  transition: background 0.15s ease, opacity 0.15s ease;
}

.yt-zen-btn:hover {
  background: var(--yt-spec-button-chip-background-hover, rgba(255, 255, 255, 0.18));
}

.yt-zen-btn:focus-visible,
#yt-zen-pill:focus-visible,
.yt-zen-row input[type="checkbox"]:focus-visible {
  outline: 2px solid var(--yt-spec-call-to-action, #3ea6ff);
  outline-offset: 2px;
}

.yt-zen-btn-primary {
  background: var(--yt-spec-text-primary, #f1f1f1);
  color: var(--yt-spec-base-background, #0f0f0f);
  border-color: transparent;
}

.yt-zen-btn-primary:hover {
  opacity: 0.9;
  background: var(--yt-spec-text-primary, #f1f1f1);
}

.yt-zen-home-hint {
  margin: 0;
  font-size: 12px;
  color: var(--yt-spec-text-secondary, #aaaaaa);
}

/* ==========================================================================
   Floating Zen Control Pill & Settings Popover
   ========================================================================== */
#yt-zen-control-root {
  position: fixed;
  right: 16px;
  bottom: 16px;
  z-index: 2100;
  font-family: "Roboto", "Arial", sans-serif;
}

:fullscreen #yt-zen-control-root,
body:has(ytd-watch-flexy[fullscreen]) #yt-zen-control-root {
  display: none !important;
}

#yt-zen-pill {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 7px 12px;
  border-radius: 999px;
  border: 1px solid var(--yt-spec-10-percent-layer, rgba(255, 255, 255, 0.16));
  background: var(--yt-spec-raised-background, #212121);
  color: var(--yt-spec-text-primary, #f1f1f1);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  opacity: 0.45;
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.25);
  transition: opacity 0.18s ease;
}

#yt-zen-pill:hover,
#yt-zen-control-root[data-open="true"] #yt-zen-pill {
  opacity: 1;
}

.yt-zen-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #888888;
}

html[data-yt-zen="on"] .yt-zen-dot {
  background: #2ecc71;
}

#yt-zen-panel {
  display: none;
  position: absolute;
  right: 0;
  bottom: 42px;
  width: 288px;
  padding: 14px;
  border-radius: 12px;
  background: var(--yt-spec-raised-background, #212121);
  color: var(--yt-spec-text-primary, #f1f1f1);
  border: 1px solid var(--yt-spec-10-percent-layer, rgba(255, 255, 255, 0.16));
  box-shadow: 0 12px 28px rgba(0, 0, 0, 0.35);
  box-sizing: border-box;
}

#yt-zen-control-root[data-open="true"] #yt-zen-panel {
  display: block;
}

.yt-zen-panel-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-bottom: 10px;
  margin-bottom: 10px;
  border-bottom: 1px solid var(--yt-spec-10-percent-layer, rgba(255, 255, 255, 0.12));
  font-size: 13px;
  font-weight: 600;
}

.yt-zen-panel-version {
  font-size: 11px;
  font-weight: 400;
  color: var(--yt-spec-text-secondary, #aaaaaa);
}

.yt-zen-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 6px 2px;
  font-size: 12.5px;
  color: var(--yt-spec-text-primary, #f1f1f1);
  cursor: pointer;
  user-select: none;
}

.yt-zen-row-master {
  font-weight: 600;
  padding-bottom: 8px;
  margin-bottom: 4px;
  border-bottom: 1px solid var(--yt-spec-10-percent-layer, rgba(255, 255, 255, 0.08));
}

.yt-zen-row input[type="checkbox"] {
  width: 15px;
  height: 15px;
  accent-color: #2ecc71;
  cursor: pointer;
  flex-shrink: 0;
}

.yt-zen-panel-footer {
  margin-top: 10px;
  padding-top: 8px;
  border-top: 1px solid var(--yt-spec-10-percent-layer, rgba(255, 255, 255, 0.08));
  font-size: 11px;
  color: var(--yt-spec-text-secondary, #aaaaaa);
  text-align: center;
}
`;

  // =========================================================================
  // Style & Attribute Synchronization
  // =========================================================================

  let styleInjectedViaGM = false;

  /** @returns {boolean} */
  function ensureStyles() {
    if (document.getElementById(STYLE_ELEMENT_ID) || styleInjectedViaGM) return true;
    const target = document.head || document.documentElement;
    if (target) {
      try {
        const style = document.createElement('style');
        style.id = STYLE_ELEMENT_ID;
        style.textContent = ZEN_CSS;
        target.appendChild(style);
        return true;
      } catch {
        // Fall through to GM_addStyle
      }
    }
    if (typeof GM_addStyle === 'function') {
      try {
        GM_addStyle(ZEN_CSS);
        styleInjectedViaGM = true;
        return true;
      } catch {
        // Defer injection until DOMContentLoaded when head/documentElement exists
      }
    }
    return false;
  }

  /**
   * @param {string} pathname
   * @returns {'home' | 'watch' | 'shorts' | 'other'}
   */
  function classifyPage(pathname) {
    if (pathname === '/' || pathname === '') return 'home';
    if (pathname === '/watch') return 'watch';
    if (pathname === '/shorts' || pathname.startsWith('/shorts/')) return 'shorts';
    return 'other';
  }

  /** @param {string} [pathname] */
  function applyAttributes(pathname = window.location.pathname) {
    const root = document.documentElement;
    if (!root) return;
    root.dataset.ytZen = config.enabled ? 'on' : 'off';
    root.dataset.ytZenHome = config.hideHome ? '1' : '0';
    root.dataset.ytZenShorts = config.hideShorts ? '1' : '0';
    root.dataset.ytZenSidebar = config.hideSidebar ? '1' : '0';
    root.dataset.ytZenEndscreen = config.hideEndscreen ? '1' : '0';
    root.dataset.ytZenClutter = config.hideClutter ? '1' : '0';
    root.dataset.ytZenGrayscale = config.grayscaleThumbs ? '1' : '0';
    root.dataset.ytZenPage = classifyPage(pathname);
  }

  function triggerPlayerRelayout() {
    if (classifyPage(window.location.pathname) === 'watch') {
      window.requestAnimationFrame(() => {
        window.dispatchEvent(new Event('resize'));
      });
    }
  }

  // =========================================================================
  // Route Classification & Shorts Redirect
  // =========================================================================

  /**
   * Extracts the target URL from a YouTube SPA navigation event when accessible,
   * falling back safely to `window.location` under cross-compartment wrappers.
   *
   * @param {Event | undefined} event
   * @returns {URL | Location}
   */
  function resolveEventUrl(event) {
    try {
      const detail = event && event.detail;
      const rawUrl =
        (detail && detail.url) ||
        (detail &&
          detail.endpoint &&
          detail.endpoint.commandMetadata &&
          detail.endpoint.commandMetadata.webCommandMetadata &&
          detail.endpoint.commandMetadata.webCommandMetadata.url);
      if (typeof rawUrl === 'string' && rawUrl.length > 0) {
        return new URL(rawUrl, window.location.origin);
      }
    } catch {
      // Ignore cross-compartment access errors on CustomEvent.detail
    }
    return window.location;
  }

  /**
   * @param {URL | Location} loc
   * @returns {string | null}
   */
  function buildShortsRedirectUrl(loc) {
    const match = loc.pathname.match(/^\/shorts\/([A-Za-z0-9_-]+)/);
    if (match) {
      const params = new URLSearchParams(loc.search);
      params.set('v', match[1]);
      return `/watch?${params.toString()}${loc.hash || ''}`;
    }
    if (loc.pathname === '/shorts' || loc.pathname === '/shorts/') {
      return '/';
    }
    return null;
  }

  /**
   * @param {URL | Location} [loc]
   * @returns {boolean}
   */
  function maybeRedirectShorts(loc = window.location) {
    if (!config.enabled || !config.hideShorts) return false;
    const target = buildShortsRedirectUrl(loc);
    if (!target) return false;
    window.location.replace(target);
    return true;
  }

  // =========================================================================
  // Autoplay Control (Bounded Polling, Zero Persistent Observer Cost)
  // =========================================================================

  /** @type {number | null} */
  let autoplayTimerId = null;

  function stopAutoplayCheck() {
    if (autoplayTimerId !== null) {
      window.clearInterval(autoplayTimerId);
      autoplayTimerId = null;
    }
  }

  /** @returns {boolean} */
  function disableAutoplayOnce() {
    if (!config.enabled || !config.hideEndscreen) return true;
    const candidates = document.querySelectorAll(
      'ytd-watch-flexy .ytp-autonav-toggle-button, #movie_player .ytp-autonav-toggle-button, .ytp-autonav-toggle-button'
    );
    let toggleBtn = null;
    for (const candidate of candidates) {
      if (candidate.offsetParent !== null) {
        toggleBtn = candidate;
        break;
      }
    }
    if (!toggleBtn) return false;
    if (toggleBtn.getAttribute('aria-checked') === 'true') {
      toggleBtn.click();
    }
    return true;
  }

  function scheduleAutoplayDisable() {
    stopAutoplayCheck();
    if (!config.enabled || !config.hideEndscreen) return;
    if (classifyPage(window.location.pathname) !== 'watch') return;

    if (disableAutoplayOnce()) return;

    let attempts = 0;
    autoplayTimerId = window.setInterval(() => {
      attempts += 1;
      if (disableAutoplayOnce() || attempts >= AUTOPLAY_MAX_ATTEMPTS) {
        stopAutoplayCheck();
      }
    }, AUTOPLAY_POLL_INTERVAL_MS);
  }

  // =========================================================================
  // Tampermonkey Menu Integration
  // =========================================================================

  /** @type {number[]} */
  const registeredMenuIds = [];

  function refreshMenuCommands() {
    if (typeof GM_registerMenuCommand !== 'function') return;

    if (typeof GM_unregisterMenuCommand === 'function') {
      while (registeredMenuIds.length > 0) {
        try {
          GM_unregisterMenuCommand(registeredMenuIds.pop());
        } catch {
          break;
        }
      }
    } else if (registeredMenuIds.length > 0) {
      return;
    }

    const masterLabel = `[${config.enabled ? 'ON' : 'OFF'}] Zen Mode (Alt+Z)`;
    registeredMenuIds.push(
      GM_registerMenuCommand(masterLabel, () => {
        setConfigValue('enabled', !config.enabled);
      })
    );

    for (const [key, label] of MODULE_DEFINITIONS) {
      const marker = config[key] ? '[x]' : '[ ]';
      registeredMenuIds.push(
        GM_registerMenuCommand(`${marker} ${label}`, () => {
          setConfigValue(key, !config[key]);
        })
      );
    }
  }

  // =========================================================================
  // Safe DOM Construction & UI Components (Trusted Types CSP Compliant)
  // =========================================================================

  /**
   * Creates a DOM element using native APIs without raw HTML parsing sinks.
   *
   * @param {string} tag
   * @param {Record<string, unknown>} [attrs]
   * @param {Array<Node | string | null | undefined>} [children]
   * @returns {HTMLElement}
   */
  function createElement(tag, attrs = {}, children = []) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs)) {
      if (key === 'className') {
        node.className = String(value);
      } else if (key === 'textContent') {
        node.textContent = String(value);
      } else if (key.startsWith('on') && typeof value === 'function') {
        node.addEventListener(key.slice(2).toLowerCase(), value);
      } else {
        node.setAttribute(key, String(value));
      }
    }
    for (const child of children) {
      if (typeof child === 'string') {
        node.appendChild(document.createTextNode(child));
      } else if (child) {
        node.appendChild(child);
      }
    }
    return node;
  }

  function focusYouTubeSearch() {
    const input = document.querySelector(
      'input.yt-searchbox-input, input[name="search_query"], input#search'
    );
    if (input) {
      input.focus();
      input.select();
    }
  }

  /** @type {Map<keyof ZenConfig, HTMLInputElement>} */
  const checkboxRefs = new Map();
  /** @type {HTMLElement | null} */
  let pillLabelEl = null;

  function syncUiState() {
    for (const [key, input] of checkboxRefs.entries()) {
      input.checked = Boolean(config[key]);
    }
    if (pillLabelEl) {
      pillLabelEl.textContent = config.enabled ? 'Zen: ON' : 'Zen: OFF';
    }
  }

  function mountZenHomeOverlay() {
    if (!document.body || document.getElementById('yt-zen-home-overlay')) return;

    const searchBtn = createElement('button', {
      type: 'button',
      className: 'yt-zen-btn yt-zen-btn-primary',
      textContent: 'Search Videos',
      onClick: focusYouTubeSearch,
    });

    const subsLink = createElement('a', {
      href: '/feed/subscriptions',
      className: 'yt-zen-btn',
      textContent: 'Subscriptions',
    });

    const watchLaterLink = createElement('a', {
      href: '/playlist?list=WL',
      className: 'yt-zen-btn',
      textContent: 'Watch Later',
    });

    const historyLink = createElement('a', {
      href: '/feed/history',
      className: 'yt-zen-btn',
      textContent: 'History',
    });

    const card = createElement('div', { className: 'yt-zen-home-card' }, [
      createElement('div', { className: 'yt-zen-home-badge', textContent: 'YouTube Zen Mode' }),
      createElement('h1', { className: 'yt-zen-home-title', textContent: 'Focused Viewing' }),
      createElement('p', {
        className: 'yt-zen-home-desc',
        textContent:
          'Algorithmic home feeds are hidden to eliminate passive browsing. Search directly or open a curated feed below.',
      }),
      createElement('div', { className: 'yt-zen-home-actions' }, [
        searchBtn,
        subsLink,
        watchLaterLink,
        historyLink,
      ]),
      createElement('p', {
        className: 'yt-zen-home-hint',
        textContent: 'Press Alt + Z anytime to toggle Zen Mode.',
      }),
    ]);

    const overlay = createElement(
      'div',
      { id: 'yt-zen-home-overlay', role: 'region', 'aria-label': 'YouTube Zen Mode' },
      [card]
    );
    document.body.appendChild(overlay);
  }

  /**
   * @param {keyof ZenConfig} key
   * @param {string} labelText
   * @param {boolean} [isMaster]
   * @returns {HTMLElement}
   */
  function createToggleRow(key, labelText, isMaster = false) {
    const checkbox = /** @type {HTMLInputElement} */ (
      createElement('input', {
        type: 'checkbox',
        'aria-label': labelText,
      })
    );
    checkbox.checked = Boolean(config[key]);
    checkbox.addEventListener('change', () => {
      setConfigValue(key, checkbox.checked);
    });
    checkboxRefs.set(key, checkbox);

    return createElement(
      'label',
      { className: isMaster ? 'yt-zen-row yt-zen-row-master' : 'yt-zen-row' },
      [createElement('span', { textContent: labelText }), checkbox]
    );
  }

  function mountControlWidget() {
    if (!document.body || document.getElementById('yt-zen-control-root')) return;

    const rows = [createToggleRow('enabled', 'Enable Zen Mode', true)];
    for (const [key, label] of MODULE_DEFINITIONS) {
      rows.push(createToggleRow(key, label, false));
    }

    const panel = createElement(
      'div',
      { id: 'yt-zen-panel', role: 'dialog', 'aria-label': 'YouTube Zen Mode settings' },
      [
        createElement('div', { className: 'yt-zen-panel-header' }, [
          createElement('span', { textContent: 'YouTube Zen Mode' }),
          createElement('span', { className: 'yt-zen-panel-version', textContent: `v${VERSION}` }),
        ]),
        ...rows,
        createElement('div', {
          className: 'yt-zen-panel-footer',
          textContent: 'Shortcut: Alt + Z',
        }),
      ]
    );

    pillLabelEl = createElement('span', { textContent: config.enabled ? 'Zen: ON' : 'Zen: OFF' });

    const root = createElement('div', { id: 'yt-zen-control-root', 'data-open': 'false' }, [panel]);

    const pill = createElement(
      'button',
      {
        id: 'yt-zen-pill',
        type: 'button',
        title: 'YouTube Zen Mode settings (Alt+Z to toggle)',
        'aria-expanded': 'false',
        'aria-controls': 'yt-zen-panel',
        onClick: (e) => {
          e.stopPropagation();
          const nextOpen = root.getAttribute('data-open') !== 'true';
          root.setAttribute('data-open', String(nextOpen));
          pill.setAttribute('aria-expanded', String(nextOpen));
        },
      },
      [createElement('span', { className: 'yt-zen-dot', 'aria-hidden': 'true' }), pillLabelEl]
    );

    root.appendChild(pill);
    document.body.appendChild(root);

    document.addEventListener('click', (e) => {
      if (root.getAttribute('data-open') === 'true' && !root.contains(e.target)) {
        root.setAttribute('data-open', 'false');
        pill.setAttribute('aria-expanded', 'false');
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && root.getAttribute('data-open') === 'true') {
        root.setAttribute('data-open', 'false');
        pill.setAttribute('aria-expanded', 'false');
      }
    });
  }

  /**
   * @param {keyof ZenConfig} key
   * @param {boolean} value
   */
  function setConfigValue(key, value) {
    config[key] = Boolean(value);
    saveConfig(config);
    applyAttributes();
    syncUiState();
    refreshMenuCommands();

    if (key === 'enabled' || key === 'hideShorts') {
      maybeRedirectShorts();
    }
    if (key === 'enabled' || key === 'hideSidebar') {
      triggerPlayerRelayout();
    }
    if (key === 'enabled' || key === 'hideEndscreen') {
      scheduleAutoplayDisable();
    }
  }

  // =========================================================================
  // Event Handlers & SPA Lifecycle
  // =========================================================================

  /**
   * @param {EventTarget | null} target
   * @returns {boolean}
   */
  function isEditableTarget(target) {
    if (!target || typeof target !== 'object') return false;
    const tag = target.tagName;
    return (
      tag === 'INPUT' ||
      tag === 'TEXTAREA' ||
      tag === 'SELECT' ||
      target.isContentEditable === true
    );
  }

  /** @param {KeyboardEvent} e */
  function handleKeydown(e) {
    if (e.repeat || !e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (typeof e.getModifierState === 'function' && e.getModifierState('AltGraph')) return;

    let activeTarget = e.target;
    try {
      if (typeof e.composedPath === 'function') {
        activeTarget = e.composedPath()[0] || e.target;
      }
    } catch {
      // Fall back to e.target under cross-compartment wrappers
    }
    if (isEditableTarget(activeTarget)) return;

    if (e.code === 'KeyZ' || (e.key && e.key.toLowerCase() === 'z')) {
      e.preventDefault();
      setConfigValue('enabled', !config.enabled);
    }
  }

  /** @returns {boolean} */
  function ensureEarlyDomReady() {
    const stylesOk = ensureStyles();
    applyAttributes();
    return stylesOk && Boolean(document.documentElement);
  }

  /** @param {Event} [event] */
  function handleRouteChange(event) {
    const loc = resolveEventUrl(event);
    ensureStyles();
    applyAttributes(loc.pathname);
    if (maybeRedirectShorts(loc)) return;
    mountZenHomeOverlay();
    mountControlWidget();
    scheduleAutoplayDisable();
    triggerPlayerRelayout();
  }

  function onDomReady() {
    ensureStyles();
    applyAttributes();
    mountZenHomeOverlay();
    mountControlWidget();
    syncUiState();
    scheduleAutoplayDisable();
  }

  // =========================================================================
  // Bootstrap (document-start)
  // =========================================================================

  if (maybeRedirectShorts()) return;

  if (!ensureEarlyDomReady()) {
    let earlyTries = 0;
    const retryEarly = () => {
      earlyTries += 1;
      if (!ensureEarlyDomReady() && earlyTries < EARLY_DOM_MAX_RETRIES) {
        window.requestAnimationFrame(retryEarly);
      }
    };
    window.requestAnimationFrame(retryEarly);
  }

  refreshMenuCommands();

  window.addEventListener('keydown', handleKeydown, true);
  document.addEventListener('yt-navigate-start', handleRouteChange);
  document.addEventListener('yt-navigate-finish', handleRouteChange);
  document.addEventListener('yt-page-data-updated', handleRouteChange);
  window.addEventListener('popstate', handleRouteChange);
  if (window.onurlchange === null) {
    window.addEventListener('urlchange', () => handleRouteChange());
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', onDomReady, { once: true });
  } else {
    onDomReady();
  }

  try {
    console.debug(`[YouTube Zen Mode] v${VERSION} initialized`, {
      enabled: config.enabled,
      page: classifyPage(window.location.pathname),
    });
  } catch {
    // Ignore restricted console contexts
  }
})();
