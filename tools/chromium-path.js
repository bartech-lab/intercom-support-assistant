'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const LINUX_CHROMIUM = '/usr/bin/chromium';

function playwrightChromium(home) {
  const cache = path.join(home, 'Library', 'Caches', 'ms-playwright');
  let names;
  try {
    names = fs.readdirSync(cache);
  } catch {
    return null;
  }
  const builds = names
    .map(name => /^chromium-(\d+)$/.exec(name))
    .filter(Boolean)
    .sort((a, b) => Number(b[1]) - Number(a[1]));
  for (const [name] of builds) {
    for (const arch of ['chrome-mac-arm64', 'chrome-mac-x64', 'chrome-mac']) {
      const binary = path.join(cache, name, arch, 'Google Chrome for Testing.app', 'Contents', 'MacOS', 'Google Chrome for Testing');
      if (fs.existsSync(binary)) return binary;
    }
  }
  return null;
}

function chromiumPath({ env = process.env, platform = process.platform, home = os.homedir() } = {}) {
  if (env.ISA_CHROMIUM_PATH) return env.ISA_CHROMIUM_PATH;
  if (platform === 'darwin') return playwrightChromium(home) || LINUX_CHROMIUM;
  return LINUX_CHROMIUM;
}

module.exports = { chromiumPath };
