const QUICK_NOTE_TEXTS = ['Reply sent', 'Flow'];
const QUICK_NOTE_GROUP_CLASS = 'isa-quick-notes';
const QUICK_NOTE_BUTTON_CLASS = 'isa-quick-note';
const QUICK_NOTE_STYLE_ID = 'isa-quick-notes-style';
const QUICK_NOTE_OWNER_ATTRIBUTE = 'data-isa-quick-notes-owner';
const QUICK_NOTE_STATE_ATTRIBUTE = 'data-isa-state';
const QUICK_NOTE_TEXT_ATTRIBUTE = 'data-isa-note-text';
const QUICK_NOTE_POLL_MS = 100;
const QUICK_NOTE_SEND_READY_MS = 2000;
const QUICK_NOTE_CONFIRM_MS = 10000;
const QUICK_NOTE_RESULT_MS = 2500;
const QUICK_NOTE_LATE_CLEAR_MS = 1500;
const QUICK_NOTE_EMPTY_HINT = 'Remove the picture or file from your note first';
const QUICK_NOTE_BUSY_HINT = 'Wait for the other note';
const QUICK_NOTE_HINT_ATTRIBUTE = 'data-isa-hint';
const QUICK_NOTE_CSS = `
  .${QUICK_NOTE_GROUP_CLASS} {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    margin-left: 10px;
  }
  .${QUICK_NOTE_BUTTON_CLASS} {
    position: relative;
    padding: 1px 10px;
    border: 1px solid color-mix(in srgb, currentColor 34%, transparent);
    border-radius: 999px;
    background: color-mix(in srgb, currentColor 6%, transparent);
    color: inherit;
    font: inherit;
    font-size: 12px;
    font-weight: 600;
    line-height: 20px;
    white-space: nowrap;
    cursor: pointer;
    transition: background-color 120ms ease, border-color 120ms ease;
  }
  .${QUICK_NOTE_BUTTON_CLASS}:hover:not([aria-disabled="true"]):not([${QUICK_NOTE_STATE_ATTRIBUTE}]) {
    border-color: color-mix(in srgb, currentColor 60%, transparent);
    background: color-mix(in srgb, currentColor 15%, transparent);
  }
  .${QUICK_NOTE_BUTTON_CLASS}:focus-visible {
    outline: 2px solid currentColor;
    outline-offset: 1px;
  }
  .${QUICK_NOTE_BUTTON_CLASS}[aria-disabled="true"] {
    color: color-mix(in srgb, currentColor 45%, transparent);
    cursor: not-allowed;
  }
  .${QUICK_NOTE_BUTTON_CLASS}[${QUICK_NOTE_STATE_ATTRIBUTE}="busy"] {
    opacity: 1;
    cursor: progress;
  }
  .${QUICK_NOTE_BUTTON_CLASS}[${QUICK_NOTE_STATE_ATTRIBUTE}="added"] {
    opacity: 1;
    border-color: #3fa66a;
    background: color-mix(in srgb, #3fa66a 22%, transparent);
  }
  .${QUICK_NOTE_BUTTON_CLASS}[${QUICK_NOTE_STATE_ATTRIBUTE}="failed"] {
    opacity: 1;
    border-color: #e5484d;
    background: color-mix(in srgb, #e5484d 22%, transparent);
  }
  .${QUICK_NOTE_BUTTON_CLASS}[${QUICK_NOTE_HINT_ATTRIBUTE}]::after {
    content: attr(${QUICK_NOTE_HINT_ATTRIBUTE});
    position: absolute;
    top: calc(100% + 6px);
    left: 0;
    z-index: 10;
    width: max-content;
    max-width: 160px;
    padding: 4px 8px;
    border: 1px solid rgba(255, 255, 255, 0.14);
    border-radius: 6px;
    background: #26272b;
    color: #f2f2f3;
    font-size: 12px;
    font-weight: 500;
    line-height: 16px;
    white-space: normal;
    text-align: left;
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.35);
    opacity: 0;
    visibility: hidden;
    pointer-events: none;
    transition: opacity 120ms ease 250ms, visibility 0s linear 370ms;
  }
  .${QUICK_NOTE_BUTTON_CLASS}[${QUICK_NOTE_HINT_ATTRIBUTE}]:hover::after,
  .${QUICK_NOTE_BUTTON_CLASS}[${QUICK_NOTE_HINT_ATTRIBUTE}]:focus-visible::after {
    opacity: 1;
    visibility: visible;
    transition: opacity 120ms ease 250ms, visibility 0s linear 250ms;
  }
  @media (prefers-reduced-motion: reduce) {
    .${QUICK_NOTE_BUTTON_CLASS},
    .${QUICK_NOTE_BUTTON_CLASS}::after { transition: none; }
  }
`;

let quickNoteInFlight = null;
const quickNoteKeptDrafts = new Map();

function quickNoteSurface() {
  if (isNewConversationView()) return null;
  const header = queryIntercom('[data-testid="composer-header"]');
  const mode = header?.querySelector('[data-testid="pane-picker"] span')?.textContent.trim().toLowerCase();
  if (mode !== 'note') return null;
  return header.closest('[data-testid="composer-orchestrator"]') ? header : null;
}

function quickNoteComposer(header) {
  const orchestrator = header.closest('[data-testid="composer-orchestrator"]');
  return {
    orchestrator,
    editor: orchestrator.querySelector(SELECTORS.composerEditorMatch),
    sendButton: orchestrator.querySelector(SELECTORS.sendButtonFallback) || orchestrator.querySelector(SELECTORS.noteSendButton)
  };
}

function quickNoteEditorEmpty(editor) {
  return Boolean(editor) && !editor.textContent.trim() && !editor.querySelector('img, [data-attachment]');
}

function quickNoteEditorUsable(editor) {
  return Boolean(editor) && !editor.querySelector('img, [data-attachment]');
}

function quickNoteBoxEmptied() {
  const header = quickNoteSurface();
  return Boolean(header) && !quickNoteComposer(header).editor?.textContent.trim();
}

function putBackQuickNoteDraft() {
  const conversationId = getConversationId();
  const kept = quickNoteKeptDrafts.get(conversationId);
  const header = kept && quickNoteSurface();
  if (!header) return false;
  const { orchestrator, editor } = quickNoteComposer(header);
  const composerConversationId = orchestrator.getAttribute('data-conversation-id');
  if (!editor || (composerConversationId && composerConversationId !== conversationId)) return false;
  if (quickNoteEditorEmpty(editor) || editor.textContent.trim() === kept.text) editor.innerHTML = kept.draft;
  return true;
}

function settleQuickNoteDraft() {
  if (putBackQuickNoteDraft()) quickNoteKeptDrafts.delete(getConversationId());
}

function quickNoteThreadCount(text) {
  return queryAllIntercom('[data-part-text="true"]')
    .filter(part => part.textContent.trim() === text).length;
}

function ownQuickNoteGroups() {
  return queryAllIntercom(`.${QUICK_NOTE_GROUP_CLASS}`)
    .filter(group => !ownedByAnotherInstall(group, QUICK_NOTE_OWNER_ATTRIBUTE));
}

function quickNoteLabel(text, state) {
  if (state === 'busy') return 'Adding…';
  if (state === 'added') return '✓ Added';
  if (state === 'failed') return 'Not added, try again';
  if (state === 'unconfirmed') return 'Check the thread';
  return text;
}

function setQuickNoteButtonState(button, state) {
  const text = button.getAttribute(QUICK_NOTE_TEXT_ATTRIBUTE);
  if (state) button.setAttribute(QUICK_NOTE_STATE_ATTRIBUTE, state === 'unconfirmed' ? 'failed' : state);
  else button.removeAttribute(QUICK_NOTE_STATE_ATTRIBUTE);
  button.textContent = quickNoteLabel(text, state);
}

function quickNoteWait(check, timeoutMs) {
  return new Promise((resolve) => {
    const started = Date.now();
    const poll = () => {
      const value = safeExecute(check, 'quickNoteWait', null);
      if (value) {
        resolve(value);
        return;
      }
      if (Date.now() - started >= timeoutMs) {
        resolve(null);
        return;
      }
      setTimeout(poll, QUICK_NOTE_POLL_MS);
    };
    poll();
  });
}

async function postQuickNote(button) {
  const text = button.getAttribute(QUICK_NOTE_TEXT_ATTRIBUTE);
  const header = quickNoteSurface();
  if (!header || quickNoteInFlight || !QUICK_NOTE_TEXTS.includes(text)) return;
  const { editor } = quickNoteComposer(header);
  if (!quickNoteEditorUsable(editor)) return;
  const draft = quickNoteEditorEmpty(editor) ? null : editor.innerHTML;

  const conversationId = getConversationId();
  const before = quickNoteThreadCount(text);
  quickNoteInFlight = { text, button };
  if (draft !== null) quickNoteKeptDrafts.set(conversationId, { draft, text });
  setQuickNoteButtonState(button, 'busy');
  refreshQuickNoteButtons();

  const finish = (state) => {
    setQuickNoteButtonState(button, state);
    setTimeout(() => {
      quickNoteInFlight = null;
      if (button.isConnected) setQuickNoteButtonState(button, null);
      refreshQuickNoteButtons();
    }, QUICK_NOTE_RESULT_MS);
  };

  editor.innerHTML = `<p>${text}</p>`;
  const sendButton = await quickNoteWait(() => {
    if (getConversationId() !== conversationId || !quickNoteSurface()) return null;
    const { sendButton: current } = quickNoteComposer(header);
    return current && !current.disabled && current.getAttribute('aria-disabled') !== 'true' ? current : null;
  }, QUICK_NOTE_SEND_READY_MS);

  if (!sendButton) {
    if (editor.isConnected && editor.textContent.trim() === text) editor.innerHTML = '<p></p>';
    settleQuickNoteDraft();
    finish('failed');
    return;
  }

  sendButton.click();
  const confirmed = await quickNoteWait(() => quickNoteThreadCount(text) > before, QUICK_NOTE_CONFIRM_MS);
  if (draft !== null) {
    await quickNoteWait(quickNoteBoxEmptied, confirmed ? QUICK_NOTE_SEND_READY_MS : 0);
    putBackQuickNoteDraft();
    await quickNoteWait(quickNoteBoxEmptied, QUICK_NOTE_LATE_CLEAR_MS);
    settleQuickNoteDraft();
  }
  finish(confirmed ? 'added' : 'unconfirmed');
}

function buildQuickNoteGroup() {
  const group = createOwnElement('span');
  group.className = QUICK_NOTE_GROUP_CLASS;
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', 'Quick notes');
  claimDecoration(group, QUICK_NOTE_OWNER_ATTRIBUTE);
  QUICK_NOTE_TEXTS.forEach((text) => {
    const button = createOwnElement('button');
    button.type = 'button';
    button.className = QUICK_NOTE_BUTTON_CLASS;
    button.setAttribute(QUICK_NOTE_TEXT_ATTRIBUTE, text);
    button.textContent = text;
    button.addEventListener('mousedown', event => event.preventDefault());
    button.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (button.getAttribute('aria-disabled') === 'true') return;
      safeExecute(() => postQuickNote(button).catch(() => {
        quickNoteInFlight = null;
        refreshQuickNoteButtons();
      }), 'postQuickNote');
    });
    group.appendChild(button);
  });
  return group;
}

function refreshQuickNoteButtons() {
  safeExecute(() => {
    const header = quickNoteSurface();
    const own = ownQuickNoteGroups();
    if (!header) {
      own.forEach(group => group.remove());
      return;
    }
    if (!quickNoteInFlight) settleQuickNoteDraft();
    own.filter(group => group.parentElement !== header).forEach(group => group.remove());
    let group = own.find(group => group.parentElement === header && group.isConnected);
    if (!group) {
      injectStyleOnce(QUICK_NOTE_STYLE_ID, QUICK_NOTE_CSS);
      group = buildQuickNoteGroup();
      const picker = header.querySelector('[data-testid="pane-picker"]');
      if (picker) picker.after(group);
      else header.prepend(group);
    }
    const empty = quickNoteEditorUsable(quickNoteComposer(header).editor);
    group.querySelectorAll(`.${QUICK_NOTE_BUTTON_CLASS}`).forEach((button) => {
      const busy = Boolean(quickNoteInFlight);
      const blocked = busy ? quickNoteInFlight.button !== button : !empty;
      button.setAttribute('aria-disabled', blocked ? 'true' : 'false');
      const hint = !blocked ? null : busy ? QUICK_NOTE_BUSY_HINT : QUICK_NOTE_EMPTY_HINT;
      button.removeAttribute('title');
      if (hint) {
        button.setAttribute(QUICK_NOTE_HINT_ATTRIBUTE, hint);
        button.setAttribute('aria-description', hint);
      } else {
        button.removeAttribute(QUICK_NOTE_HINT_ATTRIBUTE);
        button.removeAttribute('aria-description');
      }
    });
  }, 'refreshQuickNoteButtons');
}
