import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const FILE = fileURLToPath(new URL('../youtube-zen-mode.user.js', import.meta.url));
const src = fs.readFileSync(FILE, 'utf8');

test('valid JS syntax via node --check', () => {
  execFileSync(process.execPath, ['--check', FILE], { stdio: 'pipe' });
});

test('header metadata matches repository and v1.1.1', () => {
  assert.match(src, /\/\/ @name\s+YouTube Zen Mode\r?$/m);
  assert.match(src, /\/\/ @namespace\s+https:\/\/github\.com\/nauraafii\/youtube-zen-mode/);
  assert.match(src, /\/\/ @version\s+1\.1\.1/);
  assert.match(src, /\/\/ @license\s+MIT/);
  assert.match(src, /\/\/ @downloadURL\s+https:\/\/raw\.githubusercontent\.com\/nauraafii\/youtube-zen-mode\/main\/youtube-zen-mode\.user\.js/);
  assert.match(src, /\/\/ @updateURL\s+https:\/\/raw\.githubusercontent\.com\/nauraafii\/youtube-zen-mode\/main\/youtube-zen-mode\.user\.js/);
  assert.match(src, /\/\/ @run-at\s+document-start/);
  assert.match(src, /\/\/ @noframes/);
  assert.match(src, /\/\/ @grant\s+window\.onurlchange/);
});

test('defines explicit light/dark theme tokens and hides yt-mealbar-promo-renderer', () => {
  assert.match(src, /html\s*\{\s*--yt-zen-surface:\s*#ffffff;/);
  assert.match(src, /html\[dark\]\s*\{\s*--yt-zen-surface:\s*#212121;/);
  assert.match(src, /yt-mealbar-promo-renderer/);
  assert.match(src, /padding-left:\s*var\(--ytd-watch-flexy-panel-margin,\s*24px\)\s*!important;/);
});

test('uses quiet console.debug and keyboard accessibility polish', () => {
  assert.doesNotMatch(src, /\bconsole\.info\(/);
  assert.match(src, /\bconsole\.debug\(/);
  assert.match(src, /:focus-visible/);
  assert.match(src, /'aria-controls':\s*'yt-zen-panel'/);
});

test('sanitizes legacy/corrupted persisted config', () => {
  let savedPayload = null;
  const menuLabels = [];
  let masterToggleCb = null;
  const docEl = { dataset: {}, appendChild() {} };
  const mockDoc = {
    readyState: 'loading',
    documentElement: docEl,
    head: { appendChild() {} },
    body: null,
    createElement(tag) {
      return { tagName: tag.toUpperCase(), textContent: '', setAttribute() {}, addEventListener() {}, appendChild() {} };
    },
    getElementById() { return null; },
    addEventListener() {},
    querySelector() { return null; },
  };

  const win = {
    location: { pathname: '/', search: '', hash: '', origin: 'https://www.youtube.com', replace() {} },
    localStorage: { getItem() { return null; }, setItem() {} },
    addEventListener() {},
    requestAnimationFrame(fn) { fn(); },
    setInterval() { return 1; },
    clearInterval() {},
    onurlchange: null,
  };
  win.top = win;
  win.self = win;

  const ctx = vm.createContext({
    window: win,
    document: mockDoc,
    console: { debug() {}, warn() {}, error() {} },
    URL,
    URLSearchParams,
    Event: class Event { constructor(t) { this.type = t; } },
    GM_addStyle() {},
    GM_getValue() {
      return JSON.stringify({
        enabled: 1,
        hideHome: 'yes',
        hideShorts: 0,
        hideComments: true,
        unknownKey: 'drop-me',
      });
    },
    GM_setValue(_k, val) { savedPayload = JSON.parse(val); },
    GM_registerMenuCommand(label, cb) {
      menuLabels.push(label);
      if (!masterToggleCb) masterToggleCb = cb;
      return menuLabels.length;
    },
    GM_unregisterMenuCommand() {},
  });

  vm.runInContext(src, ctx);
  assert.equal(docEl.dataset.ytZen, 'on');
  assert.equal(docEl.dataset.ytZenHome, '1');
  assert.equal(docEl.dataset.ytZenShorts, '0');
  assert.match(menuLabels[0], /^\[ON\] Zen Mode \(Alt\+Z\)$/);
  assert.match(menuLabels[1], /^\[x\] Hide Home Feed$/);

  masterToggleCb();
  assert.ok(savedPayload);
  assert.equal(savedPayload.enabled, false);
  assert.equal(savedPayload.hideHome, true);
  assert.equal(savedPayload.hideShorts, false);
  assert.equal('hideComments' in savedPayload, false);
  assert.equal('unknownKey' in savedPayload, false);
});

test('does not abort when sandbox proxies window.self !== window.top', () => {
  let styleInjected = false;
  let menuCalls = 0;
  const docEl = { dataset: {}, appendChild() { styleInjected = true; } };
  const mockDoc = {
    readyState: 'loading',
    documentElement: docEl,
    head: null,
    body: null,
    createElement(tag) {
      return { tagName: tag.toUpperCase(), textContent: '', setAttribute() {}, addEventListener() {}, appendChild() {} };
    },
    getElementById() { return null; },
    addEventListener() {},
    querySelector() { return null; },
  };

  const sandboxWindow = {
    top: {},
    location: { pathname: '/', search: '', hash: '', origin: 'https://www.youtube.com', replace() {} },
    localStorage: { getItem() { return null; }, setItem() {} },
    addEventListener() {},
    requestAnimationFrame(fn) { fn(); },
    setInterval() { return 1; },
    clearInterval() {},
    onurlchange: null,
  };
  sandboxWindow.self = new Proxy(sandboxWindow, {});

  const ctx = vm.createContext({
    window: sandboxWindow,
    document: mockDoc,
    console: { debug() {}, warn() {}, error() {} },
    URL,
    URLSearchParams,
    Event: class Event { constructor(t) { this.type = t; } },
    GM_addStyle() { styleInjected = true; },
    GM_getValue(_k, d) { return d; },
    GM_setValue() {},
    GM_registerMenuCommand() { menuCalls += 1; return menuCalls; },
    GM_unregisterMenuCommand() {},
  });

  vm.runInContext(src, ctx);
  assert.equal(docEl.dataset.ytZen, 'on');
  assert.ok(styleInjected);
  assert.ok(menuCalls >= 6);
});

test('recovers when documentElement and head are null at document-start', () => {
  const docListeners = [];
  let headStyleAppended = false;
  const docEl = { dataset: {}, appendChild() { headStyleAppended = true; } };
  const head = { appendChild() { headStyleAppended = true; } };
  const bodyChildren = [];
  const body = { appendChild(node) { bodyChildren.push(node); } };

  const mockDoc = {
    readyState: 'loading',
    documentElement: null,
    head: null,
    body: null,
    createElement(tag) {
      return {
        tagName: tag.toUpperCase(),
        id: '',
        textContent: '',
        checked: false,
        attrs: {},
        setAttribute(k, v) { this.attrs[k] = v; if (k === 'id') this.id = v; },
        getAttribute(k) { return this.attrs[k]; },
        addEventListener() {},
        appendChild() {},
      };
    },
    createTextNode(t) { return { text: t }; },
    getElementById(id) {
      if (id === 'yt-zen-mode-style') return headStyleAppended ? {} : null;
      return bodyChildren.find((c) => c.id === id) || null;
    },
    addEventListener(ev, fn) { docListeners.push([ev, fn]); },
    querySelector() { return null; },
  };

  const win = {
    location: { pathname: '/', search: '', hash: '', origin: 'https://www.youtube.com', replace() {} },
    localStorage: { getItem() { return null; }, setItem() {} },
    addEventListener() {},
    requestAnimationFrame() {},
    setInterval() { return 1; },
    clearInterval() {},
    onurlchange: null,
  };
  win.top = win;
  win.self = win;

  const ctx = vm.createContext({
    window: win,
    document: mockDoc,
    console: { debug() {}, warn() {}, error() {} },
    URL,
    URLSearchParams,
    Event: class Event { constructor(t) { this.type = t; } },
    GM_addStyle() {
      if (!mockDoc.head) throw new Error('document.head is null');
      headStyleAppended = true;
    },
    GM_getValue(_k, d) { return d; },
    GM_setValue() {},
    GM_registerMenuCommand() { return 1; },
    GM_unregisterMenuCommand() {},
  });

  vm.runInContext(src, ctx);
  mockDoc.documentElement = docEl;
  mockDoc.head = head;
  mockDoc.body = body;
  mockDoc.readyState = 'interactive';
  for (const [ev, fn] of docListeners) {
    if (ev === 'DOMContentLoaded') fn();
  }

  assert.equal(docEl.dataset.ytZen, 'on');
  assert.equal(docEl.dataset.ytZenPage, 'home');
  assert.ok(headStyleAppended);
  assert.ok(bodyChildren.some((c) => c.id === 'yt-zen-control-root'));
  assert.ok(bodyChildren.some((c) => c.id === 'yt-zen-home-overlay'));
});

test('comments remain untouched and Trusted Types CSP safe', () => {
  assert.doesNotMatch(src, /hideComments|ytd-comments|ytZenComments|yt-zen-comments/i);
  const codeOnly = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  assert.doesNotMatch(codeOnly, /\b(innerHTML|outerHTML|insertAdjacentHTML|document\.write)\b/);
});

test('disables watch-page autoplay even when a hidden preview toggle precedes it', () => {
  let hiddenClicks = 0;
  let visibleClicks = 0;
  const hiddenBtn = { offsetParent: null, getAttribute() { return 'true'; }, click() { hiddenClicks += 1; } };
  const visibleBtn = { offsetParent: {}, getAttribute() { return 'true'; }, click() { visibleClicks += 1; } };

  const mockDoc = {
    readyState: 'complete',
    documentElement: { dataset: {}, appendChild() {} },
    head: { appendChild() {} },
    body: { appendChild() {} },
    createElement(tag) {
      return { tagName: tag.toUpperCase(), textContent: '', checked: false, setAttribute() {}, getAttribute() { return 'false'; }, addEventListener() {}, appendChild() {} };
    },
    createTextNode(t) { return { text: t }; },
    getElementById() { return null; },
    addEventListener() {},
    querySelector() { return hiddenBtn; },
    querySelectorAll() { return [hiddenBtn, visibleBtn]; },
  };

  const win = {
    location: { pathname: '/watch', search: '?v=abc', hash: '', origin: 'https://www.youtube.com', replace() {} },
    localStorage: { getItem() { return null; }, setItem() {} },
    addEventListener() {},
    requestAnimationFrame() {},
    setInterval() { return 1; },
    clearInterval() {},
    onurlchange: null,
  };
  win.top = win;
  win.self = win;

  const ctx = vm.createContext({
    window: win,
    document: mockDoc,
    console: { debug() {}, warn() {}, error() {} },
    URL,
    URLSearchParams,
    Event: class Event { constructor(t) { this.type = t; } },
    GM_addStyle() {},
    GM_getValue(_k, d) { return d; },
    GM_setValue() {},
    GM_registerMenuCommand() { return 1; },
    GM_unregisterMenuCommand() {},
  });

  vm.runInContext(src, ctx);
  assert.equal(hiddenClicks, 0);
  assert.equal(visibleClicks, 1);
});

test('ignores repeated Alt+Z keydown events', () => {
  const winListeners = {};
  let saveCount = 0;
  const docEl = { dataset: {}, appendChild() {} };
  const mockDoc = {
    readyState: 'loading',
    documentElement: docEl,
    head: { appendChild() {} },
    body: null,
    createElement(tag) {
      return { tagName: tag.toUpperCase(), textContent: '', setAttribute() {}, addEventListener() {}, appendChild() {} };
    },
    getElementById() { return null; },
    addEventListener() {},
    querySelector() { return null; },
  };
  const win = {
    location: { pathname: '/', search: '', hash: '', origin: 'https://www.youtube.com', replace() {} },
    localStorage: { getItem() { return null; }, setItem() {} },
    addEventListener(ev, fn) { winListeners[ev] = fn; },
    requestAnimationFrame() {},
    setInterval() { return 1; },
    clearInterval() {},
    onurlchange: null,
  };
  win.top = win;
  win.self = win;

  const ctx = vm.createContext({
    window: win,
    document: mockDoc,
    console: { debug() {}, warn() {}, error() {} },
    URL,
    URLSearchParams,
    Event: class Event { constructor(t) { this.type = t; } },
    GM_addStyle() {},
    GM_getValue(_k, d) { return d; },
    GM_setValue() { saveCount += 1; },
    GM_registerMenuCommand() { return 1; },
    GM_unregisterMenuCommand() {},
  });

  vm.runInContext(src, ctx);
  winListeners.keydown({
    altKey: true, ctrlKey: false, metaKey: false, shiftKey: false, repeat: true,
    code: 'KeyZ', key: 'z', target: { tagName: 'BODY' }, preventDefault() {},
  });
  assert.equal(saveCount, 0);
  assert.equal(docEl.dataset.ytZen, 'on');
});
