'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { INTERCOM_LANGUAGE_SCRIPTS, loadExtension } = require('../support/helpers');
const fx = require('../support/fixtures');

const BASE = 'https://app.intercom.com/a/inbox/abc/inbox/team/';

const bare = (url) => loadExtension(fx.inboxHtml({}), { scripts: INTERCOM_LANGUAGE_SCRIPTS, url });

const germanUndCount = (win, text) => {
  const entry = win.scoreLanguages(text).languages.find((item) => item.language === 'german');
  return entry.matched.filter((word) => word === 'und').length;
};

const customerBlock = (body) => `<div data-testid="user-email-content" class="email-html-content--inbound">
  <div class="intercom-interblocks-html">${body}</div></div>`;

const detect = ({ attribute, stream = '', customer = [] }) => {
  const attrs = attribute ? [fx.conversationAttrRow('language', 'Language', attribute)] : [];
  const space = `<div data-intercom-target="conversation-space">${stream}${customer.map(customerBlock).join('')}</div>`;
  const win = loadExtension(fx.inboxHtml({
    sidebar: fx.sidebarSection({ teamInbox: 'Support Brightwell', conversationAttrs: attrs }),
    conversation: space
  }), { scripts: INTERCOM_LANGUAGE_SCRIPTS });
  return win.detectCustomerLanguage();
};

const event = (language) => `Attribute: 'Language' set to ${language}`;

test('L1 a word glued to digits does not count while the spaced word does', () => {
  const win = bare(`${BASE}123`);
  assert.equal(germanUndCount(win, 'hallo und danke'), 1);
  assert.equal(germanUndCount(win, 'hallo und123 danke'), 0);
  assert.equal(germanUndCount(win, 'hallo 123und danke'), 0);
});

test('L2 inbox text normalization keeps text, drops zero-width characters, collapses whitespace', () => {
  const win = bare(`${BASE}123`);
  assert.equal(win.normalizeInboxText('Support Team'), 'Support Team');
  assert.equal(win.normalizeInboxText('Support​Team'), 'SupportTeam');
  assert.equal(win.normalizeInboxText('Support‌Team'), 'SupportTeam');
  assert.equal(win.normalizeInboxText('  Support \n\t  Team  '), 'Support Team');
});

test('L3 team id must be a whole path segment', () => {
  assert.equal(bare(`${BASE}123`).getActiveTeamId(), '123');
  assert.equal(bare(`${BASE}123/conversation/9`).getActiveTeamId(), '123');
  assert.equal(bare(`${BASE}123?x=1`).getActiveTeamId(), '123');
  assert.equal(bare(`${BASE}123abc`).getActiveTeamId(), null);
});

test('L4 the country is the last comma part of the location', () => {
  const win = bare(`${BASE}123`);
  assert.equal(win.extractCountryFromLocation('Berlin, Brandenburg, Germany'), 'Germany');
});

test('L5 well-formed locale codes map, code-like prefixes do not', () => {
  assert.equal(detect({ attribute: 'de-AT', customer: ['Hallo'] }), 'german');
  assert.equal(detect({ attribute: 'pt_BR', customer: ['Ola'] }), 'portuguese');
  assert.notEqual(detect({ attribute: 'Estonian', customer: ['Ok'] }), 'spanish');
  assert.notEqual(detect({ attribute: 'Esperanto', customer: ['Ok'] }), 'spanish');
});

test('L6 native language names map to their language', () => {
  assert.equal(detect({ attribute: 'Français', customer: ['Ok'] }), 'french');
  assert.equal(detect({ attribute: 'Español', customer: ['Ok'] }), 'spanish');
});

test('L7 the last Language change in one message part wins', () => {
  const stream = `<div><p>${event('German')}</p><p>${event('French')}</p></div>`;
  assert.equal(detect({ stream }), 'french');
});

test('L8 a low-confidence note makes the stream defer to the customer message', () => {
  const note = '<div class="conversation__note-part"><div class="intercom-interblocks-html">Intercom could not detect with enough confidence</div></div>';
  const stream = `<div>${event('French')}</div>${note}`;
  const customer = ['Hallo, die Jacke ist mir zu klein, bitte schicken Sie mir eine größere und danke für die schnelle Hilfe.'];
  assert.equal(detect({ stream, customer }), 'german');
});

const detectAt = (location, customer = [], attribute) => {
  const attrs = attribute ? [fx.conversationAttrRow('language', 'Language', attribute)] : [];
  const space = `<div data-intercom-target="conversation-space">${customer.map(customerBlock).join('')}</div>`;
  const win = loadExtension(fx.inboxHtml({
    sidebar: fx.sidebarSection({ teamInbox: 'Support Brightwell', conversationAttrs: attrs }),
    userDetails: fx.userDetailsSection([fx.userDetailRow('Location', `<span class="truncate">${location}</span>`)]),
    conversation: space
  }), { scripts: INTERCOM_LANGUAGE_SCRIPTS });
  return win.detectCustomerLanguage();
};

test('L9 Austria and Switzerland locations point to German when nothing else does', () => {
  assert.equal(detectAt('Vienna, Austria'), 'german');
  assert.equal(detectAt('Zurich, Switzerland'), 'german');
  assert.equal(detectAt('Lyon, France'), 'french');
});

test('L10 two Language changes in one sentence-separated text element: the later one wins', () => {
  assert.equal(detect({ stream: `<div>${event('German')}. ${event('French')}.</div>` }), 'french');
});

test('L11 when two languages both qualify, the higher score wins', () => {
  const customer = ['hola, quiero mi paquete ahora, tengo prisa. grazie molto, vorrei'];
  assert.equal(detect({ customer }), 'spanish');
});

const GERMAN_SHOP_MAIL = 'Sehr geehrter Kunde, wir möchten Ihnen bei Ihrer Bestellung helfen. Bitte schicken Sie uns die Fehlermeldung, die Sie erhalten haben. Ihre Lieferung ist leider noch nicht unterwegs, aber wir haben schon nachgefragt und melden uns heute oder morgen wieder. Vielen Dank, dass Sie bei uns eingekauft haben. Mit freundlichen Grüßen';
const quoteHeader = (verb) => `<div dir="ltr">Mon, 21 Sep 2026, 15:11 Shop Support &lt;<a href="mailto:help@shop.example">help@shop.example</a>&gt; ${verb}:<br></div>`;

test('L12 a shop email quoted in a blockquote under the reply is not read as the customer writing', () => {
  const reply = `<div>Please cancel my order, I do not need it any more.</div>${quoteHeader('wrote')}<blockquote>${GERMAN_SHOP_MAIL}</blockquote>`;
  assert.equal(detect({ customer: [reply] }), 'english');
});

test('L13 a quoted email after a quote header or a hidden preview run is cut even without a blockquote', () => {
  const reply = `<div>Hello, where is my parcel? I ordered it last week.</div>${quoteHeader('napisał')}<div>${'⠀'.repeat(40)} ${GERMAN_SHOP_MAIL}</div>`;
  assert.equal(detect({ customer: [reply] }), 'english');
  const preview = `<div>Hello, where is my parcel? I ordered it last week. ${'⠀'.repeat(40)} ${GERMAN_SHOP_MAIL}</div>`;
  assert.equal(detect({ customer: [preview] }), 'english');
});

test('L14 an address inside the customer\'s own words cuts nothing', () => {
  const inline = 'Bitte stornieren Sie meine Bestellung sofort, ich möchte sie nicht mehr haben. Antworten Sie bitte an <a href="mailto:me@example.com">me@example.com</a>:';
  assert.equal(detect({ customer: [inline] }), 'german');
});

test('L15 when the customer\'s own words are too few to judge, the email they quoted decides', () => {
  const reply = `<div>Ok</div>${quoteHeader('schrieb')}<blockquote>${GERMAN_SHOP_MAIL}</blockquote>`;
  assert.equal(detect({ customer: [reply] }), 'german');
});

test('L16 a tie between the attribute language and another language keeps the attribute instead of falling back to English', () => {
  const tied = 'Bonjour et merci. Buongiorno e grazie, il pacco?';
  assert.equal(detect({ attribute: 'Italian', customer: [tied] }), 'italian');
  assert.equal(detect({ attribute: 'French', customer: [tied] }), 'french');
});

test('L17 an Italian email without an attribute is Italian, even when French shares its articles', () => {
  assert.equal(detect({ customer: ['Voglio chiudere il mio account, avete già i miei documenti?'] }), 'italian');
  assert.equal(detect({ customer: ['Non capisco: la promozione era valida ma il premio è sparito, avete sbagliato'] }), 'italian');
});

test('L18 a German email without an attribute is German, while a German device footer or sign-off still decides nothing alone', () => {
  assert.equal(detect({ customer: ['Warum bin ich ausgesperrt? Ich möchte mehr bestellen'] }), 'german');
  assert.equal(detect({ customer: ['Von meinem/meiner Galaxy gesendet'] }), 'english');
  assert.equal(detect({ customer: ['Please close my account today. Mit freundlichen Grüßen'] }), 'english');
});

test('L19 a short Spanish request without an attribute is Spanish', () => {
  assert.equal(detect({ customer: ['Quiero cerrar todo ya, sin más correos por favor'] }), 'spanish');
});

test('L20 a Portuguese email without an attribute is Portuguese', () => {
  assert.equal(detect({ customer: ['Boa noite, peço o encerramento, só isso. Cumprimentos'] }), 'portuguese');
});

test('L21 Croatian text is not French through je, sa and tu, while a short French request is French', () => {
  assert.equal(detect({ customer: ['Pozdrav, opet čekam sa uplatom, to je sporo, tu je kraj'] }), 'english');
  assert.equal(detect({ customer: ['Je veux fermer, merci'] }), 'french');
});

const headerOfLength = (length) => {
  const tail = ' <a href="mailto:help@shop.example">help@shop.example</a> wrote:';
  const visibleTail = ' help@shop.example wrote:';
  return `<div>${'x'.repeat(length - visibleTail.length)}${tail}</div>`;
};

const OWN_ENGLISH = 'Please close my account, I do not want to order anything any more.';

test('L22 a quote header of 300 characters cuts the quoted mail, one of 301 does not', () => {
  const own = `<div>${OWN_ENGLISH}</div>`;
  assert.equal(detect({ customer: [`${own}${headerOfLength(300)}<div>${GERMAN_SHOP_MAIL}</div>`] }), 'english');
  assert.equal(detect({ customer: [`${own}${headerOfLength(301)}<div>${GERMAN_SHOP_MAIL}</div>`] }), 'german');
});

test('L23 five hidden preview characters cut the quoted mail, four do not', () => {
  assert.equal(detect({ customer: [`<div>${OWN_ENGLISH} ${'\u2800'.repeat(5)} ${GERMAN_SHOP_MAIL}</div>`] }), 'english');
  assert.equal(detect({ customer: [`<div>${OWN_ENGLISH} ${'\u2800'.repeat(4)} ${GERMAN_SHOP_MAIL}</div>`] }), 'german');
});

test('L24 a block with an address but no trailing colon cuts nothing from the customer\'s own words', () => {
  const reply = '<div>Hello, I am writing to you about my order.</div><div>meine E-Mail ist <a href="mailto:help@shop.example">help@shop.example</a></div><div>Bitte stornieren Sie meine Bestellung sofort, ich möchte nichts mehr kaufen und nichts mehr bekommen.</div>';
  assert.equal(detect({ customer: [reply] }), 'german');
});

test('L25 a blockquote is quoted text even without a quote header before it', () => {
  const reply = `<div>${OWN_ENGLISH}</div><blockquote>${GERMAN_SHOP_MAIL}</blockquote>`;
  assert.equal(detect({ customer: [reply] }), 'english');
});

test('L26 with no customer messages the location language beats a different attribute language', () => {
  assert.equal(detectAt('Rome, Italy', [], 'French'), 'italian');
});

test('L27 an attribute language that ties the best score without two matched words does not win the tie', () => {
  const text = 'bonjour et merci und äöüß';
  const win = bare(`${BASE}123`);
  const scores = Object.fromEntries(win.scoreLanguages(text).languages.map((item) => [item.language, item]));
  assert.equal(scores.german.score, scores.french.score);
  assert.equal(scores.german.words, 1);
  assert.equal(detect({ attribute: 'German', customer: [text] }), 'english');
});
