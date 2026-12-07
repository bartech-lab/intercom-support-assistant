'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadExtension } = require('../support/helpers');
const fx = require('../support/fixtures');

const jsdomPath = require.resolve('jsdom');
const { serializeURL } = require(require.resolve('whatwg-url', { paths: [jsdomPath] }));
const LocationImpl = require('jsdom/lib/jsdom/living/window/Location-impl.js').implementation;

const WORKSPACE = 'demo1234';
const CONTACT = '900870fbe0925d348f08ea5b';
const OTHER_CONTACT = '900b7dccbc3d92564a6705f5';
const CONVERSATION_ID = '900844200258230';
const BRIGHTWELL_TEAM = '900202';
const UNKNOWN_TEAM = '123';
const STORAGE_KEY = 'isaNewConversationOrigin';
const MINUTE = 60 * 1000;
const NEW_CONVERSATION_URL = `https://app.intercom.com/a/inbox/${WORKSPACE}/inbox/new-conversation?recipient=${CONTACT}`;
const EXPECTED_NAVIGATION = NEW_CONVERSATION_URL;

const BRIGHTWELL_ORIGIN = {
  label: 'Brightwell',
  senderEmail: 'help@brightwell.example'
};

const SENDER_OPTIONS = [
  ['Support Fernhill', 'help@fernhill.example'],
  ['Support Brightwell', 'support@brightwell.example'],
  ['Support Brightwell Net', 'help@brightwell.example.net'],
  ['Support Brightwell Other', 'ahelp@brightwell.example'],
  ['Support Brightwell', 'help@brightwell.example'],
  ['Support Alderpoint', 'help@alderpoint.example']
];

function conversationUrl(teamId, conversationId = CONVERSATION_ID) {
  return `https://app.intercom.com/a/inbox/${WORKSPACE}/inbox/team/${teamId}/conversation/${conversationId}`;
}

function conversationPage({ teamInbox, brand = null, headerConversationId = CONVERSATION_ID, contact = CONTACT, withProfileLink = true }) {
  const attrs = brand ? [fx.conversationAttrRow('9100', 'Brand', brand)] : [];
  const profileLink = withProfileLink
    ? `<a data-test-user-profile-link="true" href="/a/apps/${WORKSPACE}/users/${contact}">Customer</a>`
    : '';
  return `<!doctype html><html><body>
    <div data-testid="conversation-header" data-conversation-id="${headerConversationId}">
      <div id="cluster">
        <button data-test-priority-button="true"><span></span></button>
        <button data-test-conversation-header-more="true"><svg></svg></button>
        <button data-test-conversation-header-snooze="true"><svg></svg></button>
      </div>
    </div>
    <aside data-test-conversation-details-sidebar="true">
      ${profileLink}
      ${fx.sidebarSection({ teamInbox, conversationAttrs: attrs })}
    </aside>
  </body></html>`;
}

function makeClock(win) {
  const clock = { now: win.Date.now(), timers: [], nextId: 1 };
  win.Date.now = () => clock.now;
  win.setTimeout = (callback, delayMs = 0, ...args) => {
    const id = clock.nextId++;
    clock.timers.push({ id, due: clock.now + delayMs, callback: () => callback(...args) });
    return id;
  };
  win.clearTimeout = id => {
    clock.timers = clock.timers.filter(timer => timer.id !== id);
  };
  clock.advance = ms => {
    const target = clock.now + ms;
    for (;;) {
      const due = clock.timers.filter(timer => timer.due <= target).sort((a, b) => a.due - b.due)[0];
      if (!due) break;
      clock.timers = clock.timers.filter(timer => timer !== due);
      clock.now = Math.max(clock.now, due.due);
      due.callback();
    }
    clock.now = target;
  };
  return clock;
}

function loadConversation(t, { teamId, ...pageOptions }, urlConversationId = CONVERSATION_ID) {
  const win = loadExtension(conversationPage(pageOptions), { url: conversationUrl(teamId, urlConversationId) });
  t.after(() => win.close());
  const clock = makeClock(win);
  return { win, clock };
}

function brandConversation(t, options = {}) {
  return loadConversation(t, { teamId: BRIGHTWELL_TEAM, teamInbox: 'Support Brightwell', ...options });
}

function buttonsOf(win) {
  return [...win.document.querySelectorAll('.isa-new-conversation-button')];
}

function savedOrigin(win) {
  const raw = win.sessionStorage.getItem(STORAGE_KEY);
  return raw === null ? null : JSON.parse(raw);
}

function recordNavigation(t) {
  const visited = [];
  const original = LocationImpl.prototype._locationObjectNavigate;
  LocationImpl.prototype._locationObjectNavigate = function recordedNavigate(url) {
    visited.push(serializeURL(url));
  };
  t.after(() => {
    LocationImpl.prototype._locationObjectNavigate = original;
  });
  return visited;
}

function draftMarkup() {
  return `<div data-testid="new-conversation-view">
    <div data-testid="new-conversation-channel-picker">
      <button type="button" aria-label="Select channel" data-testid="dropdown-menu-trigger"><span><span>Email</span></span></button>
    </div>
    <div data-testid="composer-sender-area">
      <div><span>From</span>
        <button type="button" data-test-sender-pill="true" role="combobox" aria-expanded="false" aria-label="Sender"><span class="truncate">Support Fernhill</span><span class="truncate text-muted">help@fernhill.example</span></button>
      </div>
    </div>
    <div data-testid="recipient-manager"><div data-testid="recipient-to-row"><div data-testid="recipient-to-input"><div data-testid="recipient-selector"><input role="combobox" type="text" value=""></div></div></div></div>
    <div data-testid="composer-orchestrator">
      <div data-testid="composer-editor-area"><div class="composer-react-wrapper"><div><div class="tiptap ProseMirror" contenteditable="true"><p></p></div></div></div></div>
      <div data-testid="composer-actions-bar"><div data-testid="send-button-container"><button data-testid="send-button">Send</button></div></div>
    </div>
    <div data-testid="draft-team-assignee">
      <span><span>Team Inbox</span></span>
      <button type="button" aria-label="Change team" data-testid="team-assignee-selector"><span><span>General chats</span></span></button>
    </div>
  </div>`;
}

function listMarkup(options) {
  const rows = options.map(([name, email], index) => `<div role="option" data-test-sender-result="${index}"><div><div><span class="truncate">${name}</span></div><span class="block truncate text-caption text-muted">${email}</span></div></div>`);
  return `<div role="dialog" data-sender-list="true" aria-label="Sender"><div role="listbox">${rows.join('')}</div></div>`;
}

function loadDraft(t, { origin = null, url = NEW_CONVERSATION_URL, options = SENDER_OPTIONS, intercomAcceptsPicks = true } = {}) {
  const win = loadExtension('<!doctype html><html><body><div id="teammate-app-react"></div></body></html>', {
    url,
    beforeScripts(w) {
      w.document.getElementById('teammate-app-react').attachShadow({ mode: 'open' }).innerHTML = draftMarkup();
    }
  });
  t.after(() => win.close());
  const clock = makeClock(win);
  const root = win.document.getElementById('teammate-app-react').shadowRoot;
  const pill = root.querySelector('[data-test-sender-pill]');
  const teamLabel = root.querySelector('[data-testid="team-assignee-selector"] span span');
  const state = { acceptsPicks: intercomAcceptsPicks, pillClicks: 0, optionClicks: [] };

  const closeList = () => {
    win.document.querySelectorAll('[data-sender-list="true"]').forEach(node => node.remove());
    pill.setAttribute('aria-expanded', 'false');
  };
  pill.addEventListener('click', () => {
    state.pillClicks += 1;
    if (pill.getAttribute('aria-expanded') === 'true') {
      closeList();
      return;
    }
    pill.setAttribute('aria-expanded', 'true');
    const holder = win.document.createElement('div');
    holder.innerHTML = listMarkup(options);
    win.document.body.appendChild(holder.firstElementChild);
  });
  win.document.addEventListener('click', event => {
    const option = event.target.closest && event.target.closest('[data-test-sender-result]');
    if (!option) return;
    const name = option.querySelector('.truncate').textContent;
    const email = option.querySelector('.text-muted').textContent;
    state.optionClicks.push({ email, at: clock.now });
    if (!state.acceptsPicks) return;
    const spans = pill.querySelectorAll('span');
    spans[0].textContent = name;
    spans[1].textContent = email;
    closeList();
  });
  win.setTeamInboxAttribute = () => {};

  if (origin) {
    win.sessionStorage.setItem(STORAGE_KEY, JSON.stringify({
      workspace: WORKSPACE,
      contact: CONTACT,
      conversationId: CONVERSATION_ID,
      savedAt: clock.now,
      ...origin
    }));
  }

  const pump = (totalMs, stepMs = 100) => {
    for (let elapsed = 0; elapsed < totalMs; elapsed += stepMs) {
      clock.advance(stepMs);
      win.applyNewConversationOrigin();
    }
  };
  const senderEmail = () => pill.querySelectorAll('span')[1].textContent;
  const setSenderByHand = (name, email) => {
    const spans = pill.querySelectorAll('span');
    spans[0].textContent = name;
    spans[1].textContent = email;
  };
  return { win, clock, state, pump, senderEmail, setSenderByHand, teamLabel, root };
}

function chipTexts(win) {
  const host = win.document.getElementById('teammate-app-react');
  win.refreshSignatureStatus();
  return [...host.shadowRoot.querySelectorAll('.isa-signature-status-chip')].map(chip => chip.textContent);
}

test('a brand team inbox conversation shows one New from button with the brand label in front of Intercom own header buttons', t => {
  const { win } = brandConversation(t);
  win.refreshNewConversationButton();
  const buttons = buttonsOf(win);
  assert.equal(buttons.length, 1);
  assert.equal(buttons[0].textContent.trim(), 'New from Brightwell');
  const cluster = win.document.querySelector('[data-test-conversation-header-more="true"]').parentElement;
  assert.equal(buttons[0].parentElement, cluster);
  assert.equal(cluster.firstElementChild, buttons[0]);
});

test('the button title and aria-label name the From address of the brand inbox', t => {
  const { win } = brandConversation(t);
  win.refreshNewConversationButton();
  const [button] = buttonsOf(win);
  assert.ok(button.getAttribute('title').includes('help@brightwell.example'), button.getAttribute('title'));
  assert.ok(button.getAttribute('aria-label').includes('help@brightwell.example'), button.getAttribute('aria-label'));
});

test('a brand team inbox conversation saves an origin with its workspace, contact, conversation, sender address and a fresh timestamp', t => {
  const { win, clock } = brandConversation(t);
  win.refreshNewConversationButton();
  const origin = savedOrigin(win);
  assert.equal(origin.workspace, WORKSPACE);
  assert.equal(origin.contact, CONTACT);
  assert.equal(origin.conversationId, CONVERSATION_ID);
  assert.equal(origin.label, 'Brightwell');
  assert.equal(origin.senderEmail, 'help@brightwell.example');
  assert.ok(Math.abs(origin.savedAt - clock.now) < 5000, `savedAt ${origin.savedAt} vs now ${clock.now}`);
});

test('refreshing the conversation page many times still leaves exactly one button', t => {
  const { win } = brandConversation(t);
  for (let index = 0; index < 5; index += 1) win.refreshNewConversationButton();
  assert.equal(buttonsOf(win).length, 1);
});

test('an inbox outside the brand teams gives no button and no saved origin even when the Brand attribute is set', t => {
  const { win } = loadConversation(t, { teamId: UNKNOWN_TEAM, teamInbox: 'General chats', brand: 'Brightwell' });
  win.refreshNewConversationButton();
  assert.equal(buttonsOf(win).length, 0);
  assert.equal(savedOrigin(win), null);
});

test('a header that belongs to another conversation than the one in the URL gets no button', t => {
  const { win } = brandConversation(t, { headerConversationId: '900933420579420' });
  win.refreshNewConversationButton();
  assert.equal(buttonsOf(win).length, 0);
});

test('a conversation without the sidebar profile link has no contact, so no button and no origin', t => {
  const { win } = brandConversation(t, { withProfileLink: false });
  win.refreshNewConversationButton();
  assert.equal(buttonsOf(win).length, 0);
  assert.equal(savedOrigin(win), null);
});

test('clicking the button routes inside the page to the new conversation for the same contact, keeps the origin, and reloads only when Intercom never draws the draft', t => {
  const visited = recordNavigation(t);
  const { win, clock } = brandConversation(t);
  win.refreshNewConversationButton();
  const before = savedOrigin(win);
  const popstates = [];
  win.addEventListener('popstate', () => popstates.push(win.location.href));
  buttonsOf(win)[0].dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true }));
  assert.deepEqual(popstates, [EXPECTED_NAVIGATION]);
  assert.equal(win.location.href, EXPECTED_NAVIGATION);
  assert.deepEqual(savedOrigin(win), before);
  clock.advance(2000);
  assert.deepEqual(visited, []);
  clock.advance(1000);
  assert.deepEqual(visited, [EXPECTED_NAVIGATION]);
});

test('clicking the button never reloads the page once Intercom draws the new conversation draft', t => {
  const visited = recordNavigation(t);
  const { win, clock } = brandConversation(t);
  win.refreshNewConversationButton();
  win.addEventListener('popstate', () => {
    const area = win.document.createElement('div');
    area.setAttribute('data-testid', 'composer-sender-area');
    win.document.body.appendChild(area);
  });
  buttonsOf(win)[0].dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true }));
  clock.advance(5000);
  assert.deepEqual(visited, []);
});

test('a saved origin makes the new conversation page pick the exact origin sender from a list that also holds near-miss addresses', t => {
  const draft = loadDraft(t, { origin: BRIGHTWELL_ORIGIN });
  draft.pump(3000);
  assert.deepEqual(draft.state.optionClicks.map(click => click.email), ['help@brightwell.example']);
  assert.equal(draft.senderEmail(), 'help@brightwell.example');
  assert.equal(draft.state.pillClicks, 1);
});

test('the origin saved by a brand conversation is applied by the new conversation page end to end', t => {
  const conversation = brandConversation(t);
  conversation.win.refreshNewConversationButton();
  const draft = loadDraft(t);
  draft.win.sessionStorage.setItem(STORAGE_KEY, conversation.win.sessionStorage.getItem(STORAGE_KEY));
  draft.pump(3000);
  assert.equal(draft.senderEmail(), 'help@brightwell.example');
});

test('a sender list holding only near-miss addresses never gets an option clicked and the chip says From not set', t => {
  const nearMisses = SENDER_OPTIONS.filter(([, email]) => email !== 'help@brightwell.example');
  const draft = loadDraft(t, { origin: BRIGHTWELL_ORIGIN, options: nearMisses });
  draft.pump(10000);
  assert.deepEqual(draft.state.optionClicks, []);
  assert.equal(draft.senderEmail(), 'help@fernhill.example');
  assert.deepEqual(chipTexts(draft.win), ['From not set']);
});

test('when Intercom ignores the pick the extension clicks the option at most twice, 1.5 seconds apart, then shows From not set', t => {
  const draft = loadDraft(t, { origin: BRIGHTWELL_ORIGIN, intercomAcceptsPicks: false });
  draft.pump(15000);
  const clicks = draft.state.optionClicks;
  assert.ok(clicks.length >= 1 && clicks.length <= 2, `option clicks: ${clicks.length}`);
  assert.ok(clicks.every(click => click.email === 'help@brightwell.example'));
  if (clicks.length === 2) assert.ok(clicks[1].at - clicks[0].at >= 1500, `gap ${clicks[1].at - clicks[0].at} ms`);
  assert.deepEqual(chipTexts(draft.win), ['From not set']);
});

test('a sender that is already the origin sender is left alone', t => {
  const draft = loadDraft(t, { origin: { label: 'Fernhill', senderEmail: 'help@fernhill.example' } });
  draft.pump(3000);
  assert.equal(draft.state.pillClicks, 0);
  assert.deepEqual(draft.state.optionClicks, []);
  assert.deepEqual(chipTexts(draft.win), []);
});

test('a different recipient than the origin contact clicks nothing', t => {
  const url = NEW_CONVERSATION_URL.replace(CONTACT, OTHER_CONTACT);
  const draft = loadDraft(t, { origin: BRIGHTWELL_ORIGIN, url });
  draft.pump(5000);
  assert.equal(draft.state.pillClicks, 0);
  assert.deepEqual(draft.state.optionClicks, []);
  assert.equal(draft.senderEmail(), 'help@fernhill.example');
});

test('a new conversation page without a recipient clicks nothing', t => {
  const url = `https://app.intercom.com/a/inbox/${WORKSPACE}/inbox/new-conversation?view=List`;
  const draft = loadDraft(t, { origin: BRIGHTWELL_ORIGIN, url });
  draft.pump(5000);
  assert.equal(draft.state.pillClicks, 0);
  assert.deepEqual(draft.state.optionClicks, []);
});

test('an origin older than 30 minutes clicks nothing', t => {
  const draft = loadDraft(t, { origin: BRIGHTWELL_ORIGIN });
  draft.clock.advance(31 * MINUTE);
  draft.pump(5000);
  assert.equal(draft.state.pillClicks, 0);
  assert.deepEqual(draft.state.optionClicks, []);
});

test('an origin saved 29 minutes ago is still applied', t => {
  const draft = loadDraft(t, { origin: BRIGHTWELL_ORIGIN });
  draft.clock.advance(29 * MINUTE);
  draft.pump(3000);
  assert.equal(draft.senderEmail(), 'help@brightwell.example');
});

test('without any saved origin nothing is clicked', t => {
  const draft = loadDraft(t);
  draft.pump(5000);
  assert.equal(draft.state.pillClicks, 0);
  assert.deepEqual(draft.state.optionClicks, []);
});

test('after the From address was set once, a sender the teammate later picks by hand is not changed back', t => {
  const draft = loadDraft(t, { origin: BRIGHTWELL_ORIGIN });
  draft.pump(3000);
  assert.equal(draft.senderEmail(), 'help@brightwell.example');
  const clicksBefore = draft.state.optionClicks.length;
  draft.setSenderByHand('Support Brightwell', 'support@brightwell.example');
  draft.pump(10000);
  assert.equal(draft.state.optionClicks.length, clicksBefore);
  assert.equal(draft.senderEmail(), 'support@brightwell.example');
});

