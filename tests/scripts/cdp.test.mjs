import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  CdpError,
  formatSetupHelp,
  getActivePortCandidates,
  getBrowserSpec,
  resolveBrowserWs,
} from '../../scripts/lib/cdp.mjs';

test('getActivePortCandidates resolves Windows, macOS, and Linux Chromium paths', () => {
  const winChrome = getActivePortCandidates('chrome', {
    platform: 'win32',
    home: 'C:\\Users\\dev',
    localAppData: 'C:\\Users\\dev\\AppData\\Local',
  });
  assert.deepEqual(winChrome, [
    'C:\\Users\\dev\\AppData\\Local\\Google\\Chrome\\User Data\\DevToolsActivePort',
  ]);

  const winEdge = getActivePortCandidates('edge', {
    platform: 'win32',
    home: 'C:\\Users\\dev',
    localAppData: '',
  });
  assert.deepEqual(winEdge, [
    'C:\\Users\\dev\\AppData\\Local\\Microsoft\\Edge\\User Data\\DevToolsActivePort',
  ]);

  const macBrave = getActivePortCandidates('brave', {
    platform: 'darwin',
    home: '/Users/dev',
  });
  assert.ok(
    macBrave.includes(
      '/Users/dev/Library/Application Support/BraveSoftware/Brave-Browser/DevToolsActivePort',
    ),
  );

  const linuxChrome = getActivePortCandidates('chrome', {
    platform: 'linux',
    home: '/home/dev',
  });
  assert.deepEqual(linuxChrome, [
    '/home/dev/.config/google-chrome/DevToolsActivePort',
    '/home/dev/.var/app/com.google.Chrome/config/google-chrome/DevToolsActivePort',
  ]);

  const linuxBrave = getActivePortCandidates('brave', {
    platform: 'linux',
    home: '/home/dev',
  });
  assert.ok(
    linuxBrave.includes(
      '/home/dev/.config/BraveSoftware/Brave-Browser/DevToolsActivePort',
    ),
  );
  assert.ok(
    linuxBrave.includes(
      '/home/dev/.var/app/com.brave.Origin/config/BraveSoftware/Brave-Browser-Origin/DevToolsActivePort',
    ),
  );
});

test('getBrowserSpec supports auto and all named Chromium browsers', () => {
  const autoSpec = getBrowserSpec('auto', {
    platform: 'win32',
    home: 'C:\\Users\\dev',
    localAppData: 'C:\\Users\\dev\\AppData\\Local',
  });
  assert.equal(autoSpec.name, 'auto');
  assert.equal(autoSpec.port, 9222);
  assert.ok(autoSpec.activePortFiles.length >= 4);
  assert.throws(() => getBrowserSpec('firefox'), CdpError);
});

test('resolveBrowserWs honors loopback CDP_URL and rejects non-loopback hosts', async () => {
  const directWs = await resolveBrowserWs({
    env: { CDP_URL: 'ws://127.0.0.1:9333/devtools/browser/abc' },
  });
  assert.equal(directWs.url, 'ws://127.0.0.1:9333/devtools/browser/abc');
  assert.equal(directWs.via, 'env');

  const httpDiscovery = await resolveBrowserWs({
    env: { CDP_URL: 'http://localhost:9444' },
    fetchImpl: async (url) => {
      assert.equal(url, 'http://localhost:9444/json/version');
      return {
        ok: true,
        json: async () => ({
          Browser: 'Chrome/136.0.0.0',
          webSocketDebuggerUrl: 'ws://127.0.0.1:9444/devtools/browser/xyz',
        }),
      };
    },
  });
  assert.equal(httpDiscovery.url, 'ws://127.0.0.1:9444/devtools/browser/xyz');
  assert.equal(httpDiscovery.via, 'discovery');
  assert.equal(httpDiscovery.product, 'Chrome/136.0.0.0');

  await assert.rejects(
    () => resolveBrowserWs({ env: { CDP_URL: 'http://192.168.1.10:9222' } }),
    /non-loopback/,
  );
  await assert.rejects(
    () => resolveBrowserWs({ env: { CDP_URL: 'https://127.0.0.1:9222' } }),
    /unsupported CDP URL protocol/,
  );
});

test('resolveBrowserWs reads CRLF DevToolsActivePort files when /json/version returns 404', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'foe-cdp-test-'));
  const portFile = path.join(tmpDir, 'DevToolsActivePort');
  try {
    fs.writeFileSync(
      portFile,
      '9555\r\n/devtools/browser/win-uuid\r\n',
      'utf8',
    );
    const resolved = await resolveBrowserWs({
      env: { CDP_ACTIVE_PORT_FILE: portFile },
      fetchImpl: async () => ({ ok: false, status: 404 }),
    });
    assert.equal(resolved.url, 'ws://127.0.0.1:9555/devtools/browser/win-uuid');
    assert.equal(resolved.via, 'activePortFile');
    assert.equal(resolved.activePortFile, portFile);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('formatSetupHelp tailors guidance per platform', () => {
  assert.match(formatSetupHelp('win32'), /%LOCALAPPDATA%/);
  assert.match(formatSetupHelp('darwin'), /Library\/Application Support/);
  assert.match(formatSetupHelp('linux'), /~\/\.config/);
});
