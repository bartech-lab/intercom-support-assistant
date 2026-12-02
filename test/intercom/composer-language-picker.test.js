'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadExtension } = require('../support/helpers');
const fx = require('../support/fixtures');

const CONVERSATION_A = 'https://app.intercom.com/a/inbox/demo1234/inbox/team/900207/conversation/456';
const CONVERSATION_B = CONVERSATION_A.replace('/456', '/457');
const NEW_CONVERSATION_URL = 'https://app.intercom.com/a/inbox/demo1234/inbox/new-conversation?view=List';
const BAR = '<div data-testid="composer-actions-bar"><div class="bar-first"></div><div class="bar-second"></div></div>';

function conversationHtml({ mode = 'email', bar = '', teamInbox = 'Support Orchard Kitchen' } = {}) {
  const composer = fx.composer({ mode }).replace('<button>Send</button>', `${bar}<button>Send</button>`);
  return fx.inboxHtml({
    sidebar: fx.sidebarSection({ teamInbox }),
    conversation: fx.conversationSpace({ customerText: 'Hello' }),
    composer
  });
}

function loadConversation(options = {}, url = CONVERSATION_A) {
  return loadExtension(conversationHtml(options), { url });
}

function picker(win) {
  return win.document.querySelector('.isa-draft-language-picker');
}

const CODES = { EN: 'english', DE: 'german', FR: 'french', IT: 'italian', PT: 'portuguese', ES: 'spanish', NL: 'dutch' };

function select(win) {
  return picker(win).querySelector('select');
}

function shownCode(win) {
  return picker(win).querySelector('.isa-draft-language-label').textContent;
}

function choose(win, code) {
  const control = select(win);
  control.value = CODES[code];
  const event = new win.Event('change', { bubbles: true, cancelable: true });
  control.dispatchEvent(event);
  return event;
}

function openConversation(win, url) {
  win.history.replaceState({}, '', url);
  win.handleConversationChange();
  win.refreshComposerLanguagePicker();
}

const DRAFT_MARKUP = `<div data-testid="new-conversation-view">
  <div data-testid="new-conversation-channel-picker">
    <button type="button" aria-label="Select channel" data-testid="dropdown-menu-trigger"><span><span>Email</span></span></button>
  </div>
  <div data-testid="composer-sender-area">
    <button type="button" data-test-sender-pill="true"><span>Support Kestrel Kids</span><span>help@kestrel-kids.example</span></button>
  </div>
  <div data-testid="recipient-to-input"></div>
  <div data-testid="new-conversation-draft-team-assignee"></div>
  <div data-testid="draft-team-assignee"><button type="button" data-testid="team-assignee-selector"><span><span>Support Kestrel Kids</span></span></button></div>
  <div data-testid="composer-orchestrator">
    <div data-testid="composer-editor-area"><div class="tiptap ProseMirror" contenteditable="true"><p></p></div></div>
    <div data-testid="composer-actions-bar">__BAR_CHILDREN__</div>
  </div>
</div>`;

function loadDraft({ barChildren = '<div class="bar-first"></div><div class="bar-second"></div>', bar = true } = {}) {
  const win = loadExtension(
    '<!doctype html><html><body><div id="teammate-app-react"></div></body></html>',
    {
      url: NEW_CONVERSATION_URL,
      beforeScripts(w) {
        let markup = DRAFT_MARKUP.replace('__BAR_CHILDREN__', barChildren);
        if (!bar) markup = markup.replace(/<div data-testid="composer-actions-bar">[\s\S]*?<\/div>\s*<\/div>\s*<\/div>$/, '</div></div>');
        w.document.getElementById('teammate-app-react').attachShadow({ mode: 'open' }).innerHTML = markup;
      }
    }
  );
  return win;
}

function draftRoot(win) {
  return win.document.getElementById('teammate-app-react').shadowRoot;
}

test('a language pick does not reach change or click listeners on an ancestor', () => {
  const win = loadConversation({ bar: BAR });
  win.refreshComposerLanguagePicker();
  let reached = 0;
  for (const type of ['change', 'click', 'mousedown', 'keydown']) {
    win.document.body.addEventListener(type, () => { reached += 1; });
  }

  choose(win, 'DE');
  for (const type of ['click', 'mousedown', 'keydown']) {
    select(win).dispatchEvent(new win.Event(type, { bubbles: true }));
  }
  assert.equal(reached, 0);
});

test('the button shows the picked language on the first and the second pick', () => {
  const win = loadConversation({ bar: BAR });
  win.refreshComposerLanguagePicker();
  assert.equal(shownCode(win), 'EN ▾');
  assert.equal(select(win).value, 'english');

  choose(win, 'DE');
  assert.equal(shownCode(win), 'DE ▾');

  choose(win, 'NL');
  assert.equal(shownCode(win), 'NL ▾');
  assert.equal(select(win).value, 'dutch');
  assert.equal(picker(win).getAttribute('data-isa-draft-language'), 'dutch');
  assert.equal(select(win).title, 'Signed in Dutch. Pick another language to sign in it.');
});

test('the menu is one labelled native select whose options name each language', () => {
  const win = loadConversation({ bar: BAR });
  win.refreshComposerLanguagePicker();

  assert.deepEqual([...picker(win).children].map(child => child.tagName), ['SPAN', 'SELECT']);
  assert.equal(picker(win).querySelector('.isa-draft-language-label').getAttribute('aria-hidden'), 'true');
  assert.equal(select(win).getAttribute('aria-label'), 'Signature language');
  assert.deepEqual([...select(win).options].map(option => [option.value, option.textContent]), [
    ['english', 'EN · English'], ['german', 'DE · German'], ['french', 'FR · French'], ['italian', 'IT · Italian'],
    ['portuguese', 'PT · Portuguese'], ['spanish', 'ES · Spanish'], ['dutch', 'NL · Dutch']
  ]);
});

test('a pick made in the second conversation does not change the first one', () => {
  const win = loadConversation({ bar: BAR });
  win.refreshComposerLanguagePicker();
  openConversation(win, CONVERSATION_B);
  choose(win, 'PT');
  assert.equal(shownCode(win), 'PT ▾');

  openConversation(win, CONVERSATION_A);
  assert.equal(shownCode(win), 'EN ▾');
});

test('the picker is removed when the composer switches from email to note', () => {
  const win = loadConversation({ bar: BAR });
  win.refreshComposerLanguagePicker();
  assert.ok(picker(win));

  const icon = win.document.querySelector('.o__standard__email-filled');
  icon.setAttribute('class', 'interface-icon o__standard o__standard__edit');
  icon.parentElement.querySelector('span').textContent = 'Note';
  win.refreshComposerLanguagePicker();

  assert.equal(picker(win), null);
});

test('no picker renders when no conversation is open', () => {
  const win = loadConversation({ bar: BAR }, 'https://app.intercom.com/a/inbox/demo1234/inbox/team/900207');
  win.refreshComposerLanguagePicker();
  assert.equal(picker(win), null);
});

test('leaving the conversation removes an existing picker', () => {
  const win = loadConversation({ bar: BAR });
  win.refreshComposerLanguagePicker();
  assert.ok(picker(win));

  win.history.replaceState({}, '', 'https://app.intercom.com/a/inbox/demo1234/inbox/team/900207');
  win.handleConversationChange();
  win.refreshComposerLanguagePicker();
  assert.equal(picker(win), null);
});

test('the picker sits inside the first child of the actions bar', () => {
  const win = loadConversation({ bar: BAR });
  win.refreshComposerLanguagePicker();

  assert.equal(picker(win).parentElement, win.document.querySelector('.bar-first'));
  assert.equal(win.document.querySelector('.bar-second').querySelector('.isa-draft-language-picker'), null);
});

test('the picker sits in the actions bar itself when the bar has no children', () => {
  const win = loadConversation({ bar: '<div data-testid="composer-actions-bar"></div>' });
  win.refreshComposerLanguagePicker();

  assert.equal(picker(win).parentElement, win.document.querySelector('[data-testid="composer-actions-bar"]'));
});

test('without an actions bar the picker goes into the composer container', () => {
  const win = loadConversation();
  win.refreshComposerLanguagePicker();

  assert.equal(win.document.querySelector('[data-testid="composer-actions-bar"]'), null);
  assert.ok(picker(win));
  assert.equal(picker(win).parentElement, win.document.querySelector('[data-testid="composer-orchestrator"]'));
});

test('the new-conversation view renders no picker without an actions bar', () => {
  const win = loadDraft({ bar: false });
  assert.equal(draftRoot(win).querySelector('[data-testid="composer-actions-bar"]'), null);
  win.refreshComposerLanguagePicker();

  assert.equal(draftRoot(win).querySelector('.isa-draft-language-picker'), null);
  assert.equal(win.document.querySelector('.isa-draft-language-picker'), null);
});

test('the language style element is injected once after repeated refreshes', () => {
  const win = loadConversation({ bar: BAR });
  assert.equal(win.document.querySelectorAll('#isa-draft-language-style').length, 0);

  win.refreshComposerLanguagePicker();
  assert.equal(win.document.querySelectorAll('#isa-draft-language-style').length, 1);
  win.refreshComposerLanguagePicker();
  win.refreshComposerLanguagePicker();
  assert.equal(win.document.querySelectorAll('#isa-draft-language-style').length, 1);
});

test('the language style element stays single across conversation switches', () => {
  const win = loadConversation({ bar: BAR });
  win.refreshComposerLanguagePicker();
  openConversation(win, CONVERSATION_B);
  openConversation(win, CONVERSATION_A);

  assert.equal(win.document.querySelectorAll('#isa-draft-language-style').length, 1);
});

test('a settled language picker is neither rebuilt nor repainted by further passes', () => {
  const win = loadConversation({ bar: BAR });
  win.refreshComposerLanguagePicker();
  const settled = picker(win);
  assert.ok(settled);
  const observer = new win.MutationObserver(() => {});
  observer.observe(win.document.body, { childList: true, subtree: true, attributes: true, characterData: true });
  win.refreshComposerLanguagePicker();
  win.refreshComposerLanguagePicker();
  const records = observer.takeRecords();
  observer.disconnect();
  assert.deepEqual(records.map(record => `${record.type}:${record.attributeName || ''}`), []);
  assert.equal(picker(win), settled);
});

test('a language without a signature text shows as EN, the signature that is inserted', () => {
  const win = loadConversation({ bar: BAR });
  win.refreshComposerLanguagePicker();
  win.paintComposerLanguagePicker(picker(win), 'czech');

  assert.equal(shownCode(win), 'EN ▾');
  assert.equal(select(win).value, 'english');
  assert.equal(picker(win).getAttribute('data-isa-draft-language'), 'english');
});
