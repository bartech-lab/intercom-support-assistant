const NEW_CONVERSATION_ORIGIN_KEY = 'isaNewConversationOrigin';
const NEW_CONVERSATION_ORIGIN_MAX_AGE_MS = 30 * 60 * 1000;
const NEW_CONVERSATION_RETRY_MS = 1500;
const NEW_CONVERSATION_MAX_ATTEMPTS = 2;
const NEW_CONVERSATION_OPTION_WAIT_MS = 1500;
const NEW_CONVERSATION_POLL_MS = 100;
const NEW_CONVERSATION_ROUTE_WAIT_MS = 2500;
const NEW_CONVERSATION_BUTTON_CLASS = 'isa-new-conversation-button';
const NEW_CONVERSATION_STYLE_ID = 'isa-new-conversation-style';
const NEW_CONVERSATION_OWNER_ATTRIBUTE = 'data-isa-new-conversation-owner';
const NEW_CONVERSATION_CSS = `
  .${NEW_CONVERSATION_BUTTON_CLASS} {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 28px;
    margin-right: 4px;
    padding: 0 10px;
    border: 1px solid color-mix(in srgb, currentColor 22%, transparent);
    border-radius: 999px;
    background: transparent;
    color: inherit;
    font: inherit;
    font-size: 13px;
    font-weight: 500;
    white-space: nowrap;
    cursor: pointer;
  }
  .${NEW_CONVERSATION_BUTTON_CLASS}:hover {
    background: color-mix(in srgb, currentColor 9%, transparent);
  }
  .${NEW_CONVERSATION_BUTTON_CLASS}:focus-visible {
    outline: 2px solid currentColor;
    outline-offset: 1px;
  }
  .${NEW_CONVERSATION_BUTTON_CLASS} svg {
    flex: 0 0 auto;
  }
  .${NEW_CONVERSATION_BUTTON_CLASS} span {
    max-width: 180px;
    overflow: hidden;
    text-overflow: ellipsis;
  }
`;
const NEW_CONVERSATION_ICON = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M13.5 9v3.5a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1H7"/><path d="M11.5 2.5l2 2L8 10H6V8z"/></svg>';

let newConversationApply = null;

function senderEmailForInboxLabel(label) {
  const key = inboxKey(label || '');
  if (!key) return null;
  const matches = Object.entries(senderFromEmailToInbox || {}).filter(([, inbox]) => inboxKey(inbox) === key);
  return matches.length === 1 ? matches[0][0].toLowerCase() : null;
}

function conversationOrigin() {
  if (isNewConversationView()) return null;
  const conversationId = getConversationId();
  const context = typeof temporaryNoteContext === 'function' ? temporaryNoteContext() : null;
  if (!conversationId || !context) return null;
  const info = detectInboxType();
  if (!info || info.type !== 'company') return null;
  const urlTeamCompany = teamIdToCompany[getTeamIdFromHref(window.location.href)] || null;
  const senderEmail = senderEmailForInboxLabel(getVisibleTeamInboxName()) || (urlTeamCompany === info.name ? senderEmailForCompany(info.name) : null);
  if (!senderEmail) return null;
  return { workspace: context.workspace, contact: context.contact, conversationId, label: info.name, senderEmail };
}

function senderEmailForCompany(company) {
  const matches = Object.entries(senderFromEmailToInbox || {})
    .filter(([, inbox]) => getCompanyFromInboxName(normalizeInboxText(inbox)) === company);
  return matches.length === 1 ? matches[0][0].toLowerCase() : null;
}

function saveNewConversationOrigin(origin) {
  try {
    sessionStorage.setItem(NEW_CONVERSATION_ORIGIN_KEY, JSON.stringify({ ...origin, savedAt: Date.now() }));
  } catch (error) {}
}

function readNewConversationOrigin() {
  try {
    const origin = JSON.parse(sessionStorage.getItem(NEW_CONVERSATION_ORIGIN_KEY) || 'null');
    if (!origin || typeof origin.contact !== 'string' || typeof origin.senderEmail !== 'string') return null;
    if (!(Date.now() - Number(origin.savedAt) <= NEW_CONVERSATION_ORIGIN_MAX_AGE_MS)) return null;
    return origin;
  } catch (error) {
    return null;
  }
}

function newConversationHeaderHost() {
  const header = queryIntercom('[data-testid="conversation-header"][data-conversation-id]');
  if (!header || header.getAttribute('data-conversation-id') !== getConversationId()) return null;
  return isaAttachmentHeaderHost(header);
}

function ownNewConversationButtons() {
  return queryAllIntercom(`.${NEW_CONVERSATION_BUTTON_CLASS}`)
    .filter(button => !ownedByAnotherInstall(button, NEW_CONVERSATION_OWNER_ATTRIBUTE));
}

function openNewConversationFrom(origin) {
  saveNewConversationOrigin(origin);
  const target = `/a/inbox/${origin.workspace}/inbox/new-conversation?recipient=${encodeURIComponent(origin.contact)}`;
  try {
    window.history.pushState(window.history.state, '', target);
    window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }));
  } catch (error) {
    window.location.assign(target);
    return;
  }
  const started = Date.now();
  const confirm = () => {
    if (queryIntercom(SELECTORS.draftSenderArea)) return;
    if (Date.now() - started < NEW_CONVERSATION_ROUTE_WAIT_MS) {
      setTimeout(confirm, NEW_CONVERSATION_POLL_MS * 2);
      return;
    }
    window.location.assign(target);
  };
  setTimeout(confirm, NEW_CONVERSATION_POLL_MS * 2);
}

function buildNewConversationButton() {
  const button = createOwnElement('button');
  button.type = 'button';
  button.className = NEW_CONVERSATION_BUTTON_CLASS;
  claimDecoration(button, NEW_CONVERSATION_OWNER_ATTRIBUTE);
  button.innerHTML = NEW_CONVERSATION_ICON;
  button.appendChild(document.createElement('span'));
  button.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    const origin = conversationOrigin();
    if (origin) openNewConversationFrom(origin);
  });
  return button;
}

function refreshNewConversationButton() {
  safeExecute(() => {
    const origin = conversationOrigin();
    const host = origin ? newConversationHeaderHost() : null;
    const own = ownNewConversationButtons();
    if (!origin || !host) {
      own.forEach(button => button.remove());
      return;
    }
    saveNewConversationOrigin(origin);
    own.filter(button => button.parentElement !== host).forEach(button => button.remove());
    let button = own.find(candidate => candidate.parentElement === host);
    if (!button) {
      injectStyleOnce(NEW_CONVERSATION_STYLE_ID, NEW_CONVERSATION_CSS);
      button = buildNewConversationButton();
      const anchor = [...host.children].find(child => !child.hasAttribute(OWN_NODE_ATTRIBUTE));
      host.insertBefore(button, anchor || null);
    }
    const text = `New from ${origin.label}`;
    if (button.lastElementChild.textContent !== text) button.lastElementChild.textContent = text;
    button.title = `New conversation with this customer, from ${origin.senderEmail}`;
    button.setAttribute('aria-label', button.title);
  }, 'refreshNewConversationButton');
}

function findSenderOption(email) {
  return queryAllIntercom('[role="option"][data-test-sender-result]')
    .find(option => emailFromSenderPill(option) === email) || null;
}

function chooseDraftSender(email) {
  const pill = queryIntercom(SELECTORS.draftSenderPill);
  if (!pill) return;
  if (pill.getAttribute('aria-expanded') !== 'true') simulateClick(pill);
  const started = Date.now();
  const pick = () => {
    const option = findSenderOption(email);
    if (option) {
      simulateClick(option);
      return;
    }
    if (Date.now() - started < NEW_CONVERSATION_OPTION_WAIT_MS) {
      setTimeout(pick, NEW_CONVERSATION_POLL_MS);
      return;
    }
    const open = queryIntercom(SELECTORS.draftSenderPill);
    if (open && open.getAttribute('aria-expanded') === 'true') simulateClick(open);
  };
  setTimeout(pick, NEW_CONVERSATION_POLL_MS);
}

function applyNewConversationOrigin() {
  safeExecute(() => {
    if (!isNewConversationView()) {
      newConversationApply = null;
      return;
    }
    const origin = readNewConversationOrigin();
    const recipient = new URLSearchParams(window.location.search).get('recipient');
    if (!origin || !recipient || recipient !== origin.contact) return;

    const key = `${recipient}:${origin.savedAt}`;
    if (!newConversationApply || newConversationApply.key !== key) {
      newConversationApply = { key, senderAttempts: 0, lastAt: 0, finished: null };
    }
    const state = newConversationApply;
    if (state.finished || Date.now() - state.lastAt < NEW_CONVERSATION_RETRY_MS) return;

    const current = getSelectedSenderEmail();
    if (!current) return;
    if (current === origin.senderEmail) {
      state.finished = 'selected';
      return;
    }
    if (state.senderAttempts >= NEW_CONVERSATION_MAX_ATTEMPTS) {
      state.finished = 'failed';
      return;
    }
    state.senderAttempts += 1;
    state.lastAt = Date.now();
    chooseDraftSender(origin.senderEmail);
  }, 'applyNewConversationOrigin');
}

function newConversationOriginStatus() {
  const state = newConversationApply;
  const origin = readNewConversationOrigin();
  if (!state || state.finished !== 'failed' || !origin || !isNewConversationView()) return null;
  if (getSelectedSenderEmail() === origin.senderEmail) return null;
  return {
    reason: 'origin-not-set',
    key: `origin-not-set:${origin.senderEmail}`,
    label: 'From not set',
    heading: 'From not set',
    detail: `The extension could not pick From ${origin.senderEmail} for this new conversation. Pick it by hand.`,
    link: false
  };
}
