'use strict';

const assert = require('node:assert/strict');

const WAIT_LIMIT_MS = 30000;
const MUTATION_THROTTLE_MS = 100;

function installPageClock(win) {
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
    async advance(ms) {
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

function loadWithPageClock(load) {
  let clock;
  const win = load(target => { clock = installPageClock(target); });
  return { win, ...clock };
}

module.exports = { MUTATION_THROTTLE_MS, installPageClock, loadWithPageClock };
