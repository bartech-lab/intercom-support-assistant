'use strict';

async function installHandled(context) {
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  await worker.evaluate(() => new Promise(resolve => {
    if (typeof reloadNoticeUntil !== 'undefined' && reloadNoticeUntil > 0) resolve();
    else chrome.runtime.onInstalled.addListener(() => resolve());
  }));
  await worker.evaluate(() => chrome.tabs.query({}));
}

async function fastForward(page, ms) {
  const session = await page.context().newCDPSession(page);
  const passed = new Promise(resolve => session.once('Emulation.virtualTimeBudgetExpired', resolve));
  await session.send('Emulation.setVirtualTimePolicy', { policy: 'advance', budget: ms });
  await passed;
}

module.exports = { installHandled, fastForward };
