'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromiumPath } = require('../../tools/chromium-path');

function fakeHome(builds) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'isa-chromium-path-'));
  for (const [build, arch] of builds) {
    const dir = path.join(home, 'Library', 'Caches', 'ms-playwright', build, arch, 'Google Chrome for Testing.app', 'Contents', 'MacOS');
    fs.mkdirSync(dir, { recursive: true });
    if (arch) fs.writeFileSync(path.join(dir, 'Google Chrome for Testing'), '');
  }
  return home;
}

const binary = (home, build, arch) => path.join(home, 'Library', 'Caches', 'ms-playwright', build, arch, 'Google Chrome for Testing.app', 'Contents', 'MacOS', 'Google Chrome for Testing');

test('ISA_CHROMIUM_PATH wins on every platform', () => {
  const home = fakeHome([['chromium-1259', 'chrome-mac-arm64']]);
  assert.equal(chromiumPath({ env: { ISA_CHROMIUM_PATH: '/opt/c' }, platform: 'darwin', home }), '/opt/c');
  assert.equal(chromiumPath({ env: { ISA_CHROMIUM_PATH: '/opt/c' }, platform: 'linux', home }), '/opt/c');
});

test('Linux takes /usr/bin/chromium even when a Playwright cache exists', () => {
  const home = fakeHome([['chromium-1259', 'chrome-mac-arm64']]);
  assert.equal(chromiumPath({ env: {}, platform: 'linux', home }), '/usr/bin/chromium');
});

test('macOS takes the highest build by number, not by name, and skips a build without a binary', () => {
  const home = fakeHome([['chromium-999', 'chrome-mac-arm64'], ['chromium-1255', 'chrome-mac-x64'], ['chromium-1300', ''], ['chromium_headless_shell-1400', 'chrome-mac-arm64']]);
  assert.equal(chromiumPath({ env: {}, platform: 'darwin', home }), binary(home, 'chromium-1255', 'chrome-mac-x64'));
});

test('macOS without a Playwright cache falls back to /usr/bin/chromium', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'isa-chromium-path-'));
  assert.equal(chromiumPath({ env: {}, platform: 'darwin', home }), '/usr/bin/chromium');
});
