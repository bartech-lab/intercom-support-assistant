'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadExtension, makeChromeStub } = require('../support/helpers');

const ORIGIN = 'https://app.intercom.com';
const CONVERSATION_URL = `${ORIGIN}/a/inbox/abc/inbox/team/123/conversation/456`;
const OTHER_CONVERSATION_URL = `${ORIGIN}/a/inbox/abc/inbox/team/123/conversation/789`;
const NEW_CONVERSATION_URL = `${ORIGIN}/a/inbox/abc/inbox/new-conversation`;
const WAIT_LIMIT_MS = 30000;
const REPLY_SENT = 'Reply sent';
const FLOW = 'Flow';

function composerMarkup(mode) {
  const sendLabel = mode === 'Note' ? 'Add note' : 'Send';
  return `<div data-testid="composer-orchestrator" data-conversation-reply-composer data-note-surface data-conversation-id="456">
  <div data-recipient-section="true"><div class="flex w-full flex-col"><div class="flex flex-row items-center">
    <div class="flex items-center gap-1" data-testid="composer-header">
      <div class="-ml-1" data-testid="pane-picker"><button type="button" data-testid="dropdown-menu-trigger"><svg></svg><span>${mode}</span><svg></svg></button></div>
      <div class="ml-auto flex items-center"></div>
    </div>
  </div></div></div>
  <div data-testid="composer-editor-area">
    <div contenteditable="true" role="textbox" class="tiptap ProseMirror"><p class="is-empty"><br></p></div>
  </div>
  <div data-testid="composer-actions-bar">
    <div data-testid="send-button-container"><button type="button" disabled data-testid="send-button"><span>${sendLabel}</span></button></div>
  </div>
</div>`;
}

function pageMarkup(existingParts) {
  const parts = existingParts.map(text => `<div data-part-text="true">${text}</div>`).join('');
  return `<!doctype html><html><body><div id="stream">${parts}</div><div id="teammate-app-react"></div></body></html>`;
}

function shadow(win) {
  return win.document.getElementById('teammate-app-react').shadowRoot;
}

function editorOf(win) {
  return shadow(win).querySelector('[contenteditable="true"]');
}

function sendButtonOf(win) {
  return shadow(win).querySelector('[data-testid="send-button"]');
}

function groupOf(win) {
  return shadow(win).querySelector('[role="group"][aria-label="Quick notes"]');
}

function quickButtons(win) {
  const group = groupOf(win);
  return group ? [...group.querySelectorAll('button')] : [];
}

function labels(win) {
  return quickButtons(win).map(button => button.textContent);
}

function buttonLabelled(win, label) {
  return quickButtons(win).find(button => button.textContent === label);
}

function typeInto(win, text) {
  editorOf(win).innerHTML = text ? `<p>${text}</p>` : '<p class="is-empty"><br></p>';
}

function postPart(win, text) {
  const part = win.document.createElement('div');
  part.setAttribute('data-part-text', 'true');
  part.textContent = text;
  win.document.getElementById('stream').appendChild(part);
}

function installClock(win) {
  let now = win.Date.now();
  let nextId = 1;
  const timers = new Map();
  win.Date.now = () => now;
  win.setTimeout = (callback, delayMs = 0, ...args) => {
    const id = nextId++;
    timers.set(id, { at: now + Math.max(0, delayMs), run: () => callback(...args) });
    return id;
  };
  win.clearTimeout = id => timers.delete(id);
  const settle = () => new Promise(resolve => setImmediate(resolve));

  async function runNext(limit) {
    await settle();
    const [id, timer] = [...timers].sort((a, b) => a[1].at - b[1].at)[0] || [];
    if (!timer || timer.at > limit) return false;
    timers.delete(id);
    now = timer.at;
    timer.run();
    await settle();
    return true;
  }

  return {
    async pause(ms) {
      const end = now + ms;
      while (await runNext(end));
      now = end;
    },
    async until(condition) {
      const end = now + WAIT_LIMIT_MS;
      do {
        if (condition()) return;
      } while (await runNext(end));
      assert.fail('condition was not met within the wait limit');
    }
  };
}

function load({ mode = 'Note', url = CONVERSATION_URL, existingParts = [], sendEnabling = 'auto', posting = 'on-send' } = {}) {
  const chrome = makeChromeStub();
  const win = loadExtension(pageMarkup(existingParts), {
    url,
    chromeStub: chrome,
    beforeScripts(w) {
      w.document.getElementById('teammate-app-react').attachShadow({ mode: 'open' }).innerHTML = composerMarkup(mode);
    }
  });
  const clock = installClock(win);

  const sendClicks = [];
  const send = sendButtonOf(win);
  send.addEventListener('click', () => {
    sendClicks.push(editorOf(win).textContent);
    if (posting === 'on-send') postPart(win, editorOf(win).textContent);
  });
  if (sendEnabling === 'auto') {
    new win.MutationObserver(() => {
      if (editorOf(win).textContent.trim()) send.removeAttribute('disabled');
      else send.setAttribute('disabled', '');
    }).observe(editorOf(win), { childList: true, subtree: true, characterData: true });
  }
  win.refreshQuickNoteButtons();
  return { win, sendClicks, send, ...clock };
}

function withWindow(options, body) {
  const ctx = load(options);
  return Promise.resolve().then(() => body(ctx)).finally(() => ctx.win.close());
}

test('in Note mode on a conversation page the Reply sent and Flow buttons appear in that order inside a labelled group right after the pane picker', () => {
  const { win } = load();
  const group = groupOf(win);
  assert.ok(group);
  assert.equal(group.previousElementSibling, shadow(win).querySelector('[data-testid="pane-picker"]'));
  assert.equal(group.parentElement, shadow(win).querySelector('[data-testid="composer-header"]'));
  assert.deepEqual(labels(win), [REPLY_SENT, FLOW]);
  quickButtons(win).forEach(button => {
    assert.equal(button.tagName, 'BUTTON');
    assert.equal(button.getAttribute('type'), 'button');
  });
  win.close();
});

test('repeated refreshes never duplicate the group or its buttons', () => {
  const { win } = load();
  win.refreshQuickNoteButtons();
  win.refreshQuickNoteButtons();
  win.refreshQuickNoteButtons();
  assert.equal(shadow(win).querySelectorAll('[aria-label="Quick notes"]').length, 1);
  assert.equal(quickButtons(win).length, 2);
  win.close();
});

test('in Email mode no quick note buttons are shown', () => {
  const { win } = load({ mode: 'Email' });
  assert.equal(groupOf(win), null);
  win.close();
});

test('on the New Conversation view no quick note buttons are shown even in Note mode', () => {
  const { win } = load({ url: NEW_CONVERSATION_URL });
  assert.equal(groupOf(win), null);
  win.close();
});

test('switching the pane picker from Note to Email removes the buttons and switching back restores them once', () => {
  const { win } = load();
  const label = shadow(win).querySelector('[data-testid="pane-picker"] span');
  label.textContent = 'Email';
  win.refreshQuickNoteButtons();
  assert.equal(groupOf(win), null);
  label.textContent = 'Note';
  win.refreshQuickNoteButtons();
  assert.deepEqual(labels(win), [REPLY_SENT, FLOW]);
  win.close();
});

test('an empty note box leaves both buttons enabled', () => {
  const { win } = load();
  quickButtons(win).forEach(button => assert.equal(button.getAttribute('aria-disabled'), 'false'));
  win.close();
});

const DRAFT_HTML = '<p>line one</p><p><strong>line two</strong></p>';
const EMPTY_HTML = '<p class="is-empty"><br></p>';
const INTERCOM_CLEAR_DELAY_MS = 1000;

function intercomAfterSend(win, send, after) {
  send.addEventListener('click', () => win.setTimeout(() => after(editorOf(win)), INTERCOM_CLEAR_DELAY_MS));
}

function intercomClearsEditor(win, send) {
  intercomAfterSend(win, send, editor => { editor.innerHTML = EMPTY_HTML; });
}

test('a typed draft leaves both buttons enabled with no hint', () => {
  const { win } = load();
  typeInto(win, 'half written thought');
  win.refreshQuickNoteButtons();
  quickButtons(win).forEach(button => {
    assert.equal(button.getAttribute('aria-disabled'), 'false');
    assert.equal(button.getAttribute('data-isa-hint'), null);
  });
  win.close();
});

test('with a typed draft the note is sent as exactly the quick note text, Added is reported, and the draft returns only after Intercom has emptied the editor', () => withWindow({}, async ({ win, send, sendClicks, until, pause }) => {
  const beforeClear = [];
  intercomAfterSend(win, send, editor => {
    beforeClear.push(editor.textContent);
    editor.innerHTML = EMPTY_HTML;
  });
  editorOf(win).innerHTML = DRAFT_HTML;
  win.refreshQuickNoteButtons();
  buttonLabelled(win, REPLY_SENT).click();
  await until(() => quickButtons(win)[0].textContent === '✓ Added');
  await until(() => editorOf(win).innerHTML === DRAFT_HTML);
  await pause(INTERCOM_CLEAR_DELAY_MS * 3);
  assert.equal(editorOf(win).innerHTML, DRAFT_HTML);
  assert.deepEqual(beforeClear, [REPLY_SENT]);
  assert.deepEqual(sendClicks, [REPLY_SENT]);
}));

test('while a note is being added over a typed draft the other button says to wait for the other note', () => withWindow({ sendEnabling: 'manual' }, async ({ win, send, until }) => {
  typeInto(win, 'my draft');
  win.refreshQuickNoteButtons();
  buttonLabelled(win, REPLY_SENT).click();
  await until(() => quickButtons(win)[0].textContent === 'Adding…');
  assert.equal(quickButtons(win)[1].getAttribute('aria-disabled'), 'true');
  assert.equal(quickButtons(win)[1].getAttribute('data-isa-hint'), 'Wait for the other note');
  assert.equal(quickButtons(win)[0].getAttribute('data-isa-hint'), null);
  send.removeAttribute('disabled');
}));

test('if Intercom leaves the quick note text in the editor after adding, the draft is still put back', () => withWindow({}, async ({ win, sendClicks, until }) => {
  typeInto(win, 'my draft');
  win.refreshQuickNoteButtons();
  buttonLabelled(win, FLOW).click();
  await until(() => quickButtons(win)[1].textContent === '✓ Added');
  await until(() => editorOf(win).innerHTML === '<p>my draft</p>');
  assert.deepEqual(sendClicks, [FLOW]);
}));

test('when Intercom empties the editor only after the draft was put back, the draft is put back again', () => withWindow({}, async ({ win, until }) => {
  typeInto(win, 'my draft');
  win.refreshQuickNoteButtons();
  buttonLabelled(win, FLOW).click();
  await until(() => editorOf(win).innerHTML === '<p>my draft</p>');
  editorOf(win).innerHTML = '<p></p>';
  await until(() => editorOf(win).innerHTML === '<p>my draft</p>');
}));

test('text the teammate typed into the editor after the note was added is not overwritten by the draft', () => withWindow({}, async ({ win, send, until, pause }) => {
  intercomAfterSend(win, send, editor => { editor.innerHTML = '<p>typed afterwards</p>'; });
  typeInto(win, 'my draft');
  win.refreshQuickNoteButtons();
  buttonLabelled(win, REPLY_SENT).click();
  await until(() => quickButtons(win)[0].textContent === '✓ Added');
  await until(() => editorOf(win).textContent === 'typed afterwards');
  await pause(INTERCOM_CLEAR_DELAY_MS * 3);
  assert.equal(editorOf(win).innerHTML, '<p>typed afterwards</p>');
}));

function openConversation(win, url) {
  win.history.pushState({}, '', url);
  win.refreshQuickNoteButtons();
  editorOf(win).innerHTML = EMPTY_HTML;
  shadow(win).querySelector('[data-testid="composer-orchestrator"]').setAttribute('data-conversation-id', url.split('/').pop());
  win.refreshQuickNoteButtons();
}

test('a draft is never written into another conversation opened right after the click, and returns with its own conversation', () => withWindow({}, async ({ win, pause }) => {
  typeInto(win, 'my draft');
  win.refreshQuickNoteButtons();
  buttonLabelled(win, REPLY_SENT).click();
  await pause(300);
  openConversation(win, OTHER_CONVERSATION_URL);
  await pause(20000);
  win.refreshQuickNoteButtons();
  assert.equal(editorOf(win).innerHTML, EMPTY_HTML);
  openConversation(win, CONVERSATION_URL);
  assert.equal(editorOf(win).innerHTML, '<p>my draft</p>');
}));

test('a draft is never written into the reply box when the teammate leaves Note mode right after the click, and returns in Note mode', () => withWindow({}, async ({ win, pause }) => {
  typeInto(win, 'my draft');
  win.refreshQuickNoteButtons();
  buttonLabelled(win, REPLY_SENT).click();
  await pause(300);
  const mode = shadow(win).querySelector('[data-testid="pane-picker"] span');
  mode.textContent = 'Email';
  editorOf(win).innerHTML = EMPTY_HTML;
  await pause(20000);
  win.refreshQuickNoteButtons();
  assert.equal(editorOf(win).innerHTML, EMPTY_HTML);
  mode.textContent = 'Note';
  win.refreshQuickNoteButtons();
  assert.equal(editorOf(win).innerHTML, '<p>my draft</p>');
}));

for (const [label, found] of [['newer words', '<p>newer words</p>'], ['a picture', '<p><img src="https://example.test/a.png"></p>']]) test(`a draft that finds ${label} on return is dropped, not put back once the box is empty`, () => withWindow({}, async ({ win, pause }) => {
  typeInto(win, 'my draft');
  win.refreshQuickNoteButtons();
  buttonLabelled(win, REPLY_SENT).click();
  await pause(300);
  openConversation(win, OTHER_CONVERSATION_URL);
  await pause(20000);
  editorOf(win).innerHTML = found;
  win.history.pushState({}, '', CONVERSATION_URL);
  shadow(win).querySelector('[data-testid="composer-orchestrator"]').setAttribute('data-conversation-id', '456');
  win.refreshQuickNoteButtons();
  assert.equal(editorOf(win).innerHTML, found);
  editorOf(win).innerHTML = EMPTY_HTML;
  win.refreshQuickNoteButtons();
  assert.equal(editorOf(win).innerHTML, EMPTY_HTML);
}));

test('if the send button never becomes enabled the typed draft is put back, nothing is clicked, and the button reads Not added, try again', () => withWindow({ sendEnabling: 'manual' }, async ({ win, sendClicks, until }) => {
  editorOf(win).innerHTML = DRAFT_HTML;
  win.refreshQuickNoteButtons();
  buttonLabelled(win, REPLY_SENT).click();
  await until(() => quickButtons(win)[0].textContent === 'Not added, try again');
  await until(() => editorOf(win).innerHTML === DRAFT_HTML);
  assert.equal(sendClicks.length, 0);
}));

test('when the note never shows in the thread the typed draft is still put back', () => withWindow({ posting: 'never' }, async ({ win, send, sendClicks, until }) => {
  intercomClearsEditor(win, send);
  editorOf(win).innerHTML = DRAFT_HTML;
  win.refreshQuickNoteButtons();
  buttonLabelled(win, FLOW).click();
  await until(() => quickButtons(win)[1].textContent === 'Check the thread');
  await until(() => editorOf(win).innerHTML === DRAFT_HTML);
  assert.equal(sendClicks.length, 1);
}));

test('with an empty note box nothing is put back after sending', () => withWindow({}, async ({ win, send, until, pause }) => {
  intercomClearsEditor(win, send);
  buttonLabelled(win, REPLY_SENT).click();
  await until(() => quickButtons(win)[0].textContent === '✓ Added');
  await until(() => editorOf(win).innerHTML === EMPTY_HTML);
  await pause(INTERCOM_CLEAR_DELAY_MS * 3);
  assert.equal(editorOf(win).innerHTML, EMPTY_HTML);
}));

const ATTACHMENT_CASES = [
  ['an image', '<p>text</p><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=">'],
  ['an attachment element', '<p>text</p><div data-attachment="file-1"></div>']
];

ATTACHMENT_CASES.forEach(([name, html]) => {
  test(`a note box holding ${name} blocks both buttons with the remove-attachment hint and clicking does nothing`, () => {
    const { win, sendClicks } = load();
    editorOf(win).innerHTML = html;
    win.refreshQuickNoteButtons();
    quickButtons(win).forEach(button => {
      assert.equal(button.getAttribute('aria-disabled'), 'true');
      assert.equal(button.getAttribute('data-isa-hint'), 'Remove the picture or file from your note first');
      button.click();
    });
    assert.equal(editorOf(win).innerHTML, html);
    assert.equal(sendClicks.length, 0);
    win.close();
  });
});

test('clearing the draft re-enables the buttons after a refresh', () => {
  const { win } = load();
  typeInto(win, 'draft');
  win.refreshQuickNoteButtons();
  typeInto(win, '');
  win.refreshQuickNoteButtons();
  quickButtons(win).forEach(button => {
    assert.equal(button.getAttribute('aria-disabled'), 'false');
    assert.equal(button.getAttribute('data-isa-hint'), null);
  });
  win.close();
});

test('clicking Reply sent puts exactly that text in the editor, clicks send once Intercom enables it, and reports Added', () => withWindow({}, async ({ win, sendClicks, until }) => {
  buttonLabelled(win, REPLY_SENT).click();
  await until(() => quickButtons(win)[0].textContent === '✓ Added');
  assert.deepEqual(sendClicks, [REPLY_SENT]);
}));

test('clicking Flow sends exactly the text Flow and shows Added on that button only', () => withWindow({}, async ({ win, sendClicks, until }) => {
  buttonLabelled(win, FLOW).click();
  await until(() => quickButtons(win).some(b => b.textContent === '✓ Added'));
  assert.deepEqual(sendClicks, [FLOW]);
  assert.equal(quickButtons(win)[1].textContent, '✓ Added');
  assert.equal(quickButtons(win)[0].textContent, REPLY_SENT);
}));

test('while waiting for Intercom to enable send the clicked button reads Adding and the other button is disabled', () => withWindow({ sendEnabling: 'manual' }, async ({ win, send, until }) => {
  buttonLabelled(win, REPLY_SENT).click();
  await until(() => quickButtons(win)[0].textContent === 'Adding…');
  assert.equal(quickButtons(win)[1].getAttribute('aria-disabled'), 'true');
  assert.equal(quickButtons(win)[1].getAttribute('data-isa-hint'), 'Wait for the other note');
  assert.equal(quickButtons(win)[0].getAttribute('data-isa-hint'), null);
  assert.equal(editorOf(win).textContent, REPLY_SENT);
  send.removeAttribute('disabled');
}));

test('a send button that is only marked aria-disabled is not clicked either', () => withWindow({ sendEnabling: 'manual' }, async ({ win, sendClicks, send, until, pause }) => {
  send.removeAttribute('disabled');
  send.setAttribute('aria-disabled', 'true');
  buttonLabelled(win, FLOW).click();
  await pause(1900);
  assert.equal(sendClicks.length, 0);
  send.removeAttribute('aria-disabled');
  await until(() => sendClicks.length === 1);
}));

test('clicking the same button again while its note is being added sends the note once', () => withWindow({ sendEnabling: 'manual' }, async ({ win, sendClicks, send, until, pause }) => {
  const button = buttonLabelled(win, FLOW);
  button.click();
  await pause(500);
  button.click();
  send.removeAttribute('disabled');
  await until(() => button.textContent === '✓ Added');
  await pause(3000);
  assert.deepEqual(sendClicks, [FLOW]);
}));

test('the send button is not clicked before Intercom enables it', () => withWindow({ sendEnabling: 'manual' }, async ({ win, sendClicks, send, until, pause }) => {
  buttonLabelled(win, FLOW).click();
  await pause(1900);
  assert.equal(sendClicks.length, 0);
  assert.equal(quickButtons(win)[1].textContent, 'Adding…');
  send.removeAttribute('disabled');
  await until(() => sendClicks.length === 1);
  assert.deepEqual(sendClicks, [FLOW]);
}));

test('an identical note already in the thread before the click does not count as success when no new note appears', () => withWindow({ existingParts: [REPLY_SENT], posting: 'never' }, async ({ win, sendClicks, until, pause }) => {
  buttonLabelled(win, REPLY_SENT).click();
  await until(() => sendClicks.length === 1);
  await pause(6000);
  assert.equal(quickButtons(win).some(b => b.textContent === '✓ Added'), false);
  await until(() => quickButtons(win)[0].textContent === 'Check the thread');
}));

test('an identical note already in the thread does not stop a second new note from being confirmed', () => withWindow({ existingParts: [REPLY_SENT] }, async ({ win, until }) => {
  buttonLabelled(win, REPLY_SENT).click();
  await until(() => quickButtons(win)[0].textContent === '✓ Added');
}));

test('a new note with different text does not confirm the clicked button', () => withWindow({ posting: 'never' }, async ({ win, sendClicks, until, pause }) => {
  buttonLabelled(win, REPLY_SENT).click();
  await until(() => sendClicks.length === 1);
  postPart(win, 'Reply sent later');
  await pause(6000);
  assert.equal(quickButtons(win).some(b => b.textContent === '✓ Added'), false);
  await until(() => quickButtons(win)[0].textContent === 'Check the thread');
}));

test('after the confirmation delay the Added label returns to the original label and another note can be added', () => withWindow({}, async ({ win, until }) => {
  buttonLabelled(win, FLOW).click();
  await until(() => quickButtons(win)[1].textContent === '✓ Added');
  await until(() => quickButtons(win)[1].textContent === FLOW);
  assert.deepEqual(labels(win), [REPLY_SENT, FLOW]);
  assert.equal(quickButtons(win)[0].getAttribute('aria-disabled'), 'false');
  buttonLabelled(win, REPLY_SENT).click();
  await until(() => quickButtons(win)[0].textContent === '✓ Added');
}));

test('if the send button never becomes enabled it is not clicked, the editor is emptied, and the button reads Not added, try again', () => withWindow({ sendEnabling: 'manual' }, async ({ win, sendClicks, until }) => {
  buttonLabelled(win, REPLY_SENT).click();
  await until(() => quickButtons(win)[0].textContent === 'Not added, try again');
  assert.equal(sendClicks.length, 0);
  assert.equal(editorOf(win).textContent, '');
}));

test('after a failed add the button returns to its label', () => withWindow({ sendEnabling: 'manual' }, async ({ win, until }) => {
  buttonLabelled(win, REPLY_SENT).click();
  await until(() => quickButtons(win)[0].textContent === 'Not added, try again');
  await until(() => quickButtons(win)[0].textContent === REPLY_SENT);
}));

test('a failed add does not empty a draft the teammate typed over the quick note while waiting', () => withWindow({ sendEnabling: 'manual' }, async ({ win, sendClicks, until }) => {
  buttonLabelled(win, REPLY_SENT).click();
  await until(() => editorOf(win).textContent === REPLY_SENT);
  typeInto(win, 'my own words');
  await until(() => quickButtons(win).some(b => b.textContent === 'Not added, try again'));
  assert.equal(editorOf(win).textContent, 'my own words');
  assert.equal(sendClicks.length, 0);
}));

test('when the send is clicked but no matching note appears the button reads Check the thread and never Added', () => withWindow({ posting: 'never' }, async ({ win, sendClicks, until }) => {
  buttonLabelled(win, FLOW).click();
  await until(() => quickButtons(win)[1].textContent === 'Check the thread');
  assert.equal(sendClicks.length, 1);
}));

test('a conversation change while waiting for the send button means the send button is never clicked', () => withWindow({ sendEnabling: 'manual' }, async ({ win, sendClicks, send, until, pause }) => {
  buttonLabelled(win, REPLY_SENT).click();
  await until(() => editorOf(win).textContent === REPLY_SENT);
  win.history.pushState({}, '', OTHER_CONVERSATION_URL);
  send.removeAttribute('disabled');
  await pause(6000);
  assert.equal(sendClicks.length, 0);
}));

test('switching the composer to Email while waiting for the send button means the quick note is never sent as a reply', () => withWindow({ sendEnabling: 'manual' }, async ({ win, sendClicks, send, until, pause }) => {
  buttonLabelled(win, REPLY_SENT).click();
  await until(() => editorOf(win).textContent === REPLY_SENT);
  shadow(win).querySelector('[data-testid="pane-picker"] span').textContent = 'Email';
  send.removeAttribute('disabled');
  await pause(6000);
  assert.equal(sendClicks.length, 0);
}));
