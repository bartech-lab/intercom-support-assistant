'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadExtension } = require('../support/helpers');
const fx = require('../support/fixtures');

const TEAM = '90005736';
const YOUR_INBOX = 'your-inbox';
const UNWATCHED_URL = 'https://app.intercom.com/a/inbox/demo1234/inbox/team/999/conversation/1';

function makeChrome(initialStore) {
  const store = { ...initialStore };
  const sent = [];
  const listeners = [];
  return {
    __store: store,
    __sent: sent,
    runtime: { id: 'test-ext', sendMessage: msg => { sent.push(msg); } },
    storage: {
      local: {
        get(defaults, cb) {
          const result = {};
          Object.keys(defaults || {}).forEach(k => { result[k] = (k in store) ? store[k] : defaults[k]; });
          cb(result);
        },
        set(items, cb) {
          const changes = {};
          Object.keys(items).forEach(k => { changes[k] = { oldValue: store[k], newValue: items[k] }; store[k] = items[k]; });
          listeners.forEach(fn => fn(changes, 'local'));
          if (typeof cb === 'function') cb();
        }
      },
      onChanged: { addListener: fn => listeners.push(fn) }
    }
  };
}

function loadWithoutSidebar({ yours = false, lastSeen } = {}) {
  const store = { isaAlertEnabled: true, isaAlertEnabledInboxes: yours ? [] : [TEAM], isaAlertYourInbox: yours };
  if (lastSeen !== undefined) store.isaAlertLastSeen = { [yours ? YOUR_INBOX : TEAM]: lastSeen };
  const chrome = makeChrome(store);
  const played = [];
  const window = loadExtension(fx.inboxHtml({ nav: fx.inboxNav([], []) }), {
    url: UNWATCHED_URL,
    beforeScripts(win) {
      win.chrome = chrome;
      win.setInterval = () => 1;
      win.clearInterval = () => {};
      win.setTimeout = () => 1;
      win.clearTimeout = () => {};
      const proto = win.HTMLCanvasElement && win.HTMLCanvasElement.prototype;
      if (proto) {
        proto.getContext = () => ({ clearRect() {}, beginPath() {}, arc() {}, fill() {}, fillText() {} });
        proto.toDataURL = () => 'data:image/png;base64,BADGE';
      }
    }
  });
  if (window.ISA_ALERT_SOUNDS) window.ISA_ALERT_SOUNDS.play = id => { played.push(id); };
  const clock = { now: Date.now() };
  window.alertClock = () => clock.now;
  window.evaluateInboxAlerts();
  const link = yours ? fx.yourInboxNavLink({ count: null }) : fx.inboxNavLink({ teamId: TEAM, label: 'Urgent Northside' });
  const selector = yours ? 'a[href*="/inbox/admin/"]' : `a[href*="/inbox/team/${TEAM}?"]`;
  return { window, chrome, played, clock, link, selector, key: yours ? YOUR_INBOX : TEAM };
}

function sidebarAppears(ctx, count) {
  ctx.window.document.querySelector('[data-isa-test="inbox-nav"]').insertAdjacentHTML('beforeend', ctx.link);
  setCount(ctx, count);
}

function setCount(ctx, count) {
  const link = ctx.window.document.querySelector(ctx.selector);
  let badge = link.querySelector('.count');
  if (!badge) {
    badge = ctx.window.document.createElement('span');
    badge.className = 'count';
    link.appendChild(badge);
  }
  badge.textContent = String(count);
}

function tick(ctx, ms) {
  ctx.clock.now += ms;
  ctx.window.evaluateInboxAlerts();
}

const rings = ctx => ctx.chrome.__sent.filter(m => m && m.type === 'inbox-alert');

test('a team chat that arrived while the page loaded rings once the sidebar draws, after the 1.5 s wait', () => {
  const ctx = loadWithoutSidebar({ lastSeen: 2 });
  tick(ctx, 1000);
  sidebarAppears(ctx, 5);
  tick(ctx, 0);
  tick(ctx, 1400);
  assert.equal(rings(ctx).length, 0);
  tick(ctx, 100);
  assert.equal(rings(ctx).length, 1);
  assert.equal(rings(ctx)[0].count, 5);
  assert.equal(ctx.played.length, 1);
});

test('a Your inbox chat that arrived while the page loaded rings after the 1.5 s wait', () => {
  const ctx = loadWithoutSidebar({ yours: true, lastSeen: 0 });
  tick(ctx, 1000);
  sidebarAppears(ctx, 1);
  tick(ctx, 0);
  tick(ctx, 1500);
  assert.equal(rings(ctx).length, 1);
  assert.equal(rings(ctx)[0].count, 1);
});

test('after a load with a short sidebar gap, an already-seen count stays quiet', () => {
  const ctx = loadWithoutSidebar({ lastSeen: 5 });
  tick(ctx, 1000);
  sidebarAppears(ctx, 5);
  tick(ctx, 0);
  tick(ctx, 20000);
  assert.equal(rings(ctx).length, 0);
  assert.equal(ctx.played.length, 0);
});

test('with no saved count, the first count after a load is a silent starting point', () => {
  const ctx = loadWithoutSidebar({});
  tick(ctx, 1000);
  sidebarAppears(ctx, 3);
  tick(ctx, 0);
  tick(ctx, 20000);
  assert.equal(rings(ctx).length, 0);
  assert.equal(ctx.chrome.__store.isaAlertLastSeen[TEAM], 3);
});
