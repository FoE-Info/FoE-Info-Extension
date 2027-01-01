/**
 * Cross-platform CDP transport for Chromium-based browsers (Chrome, Edge,
 * Brave, Chromium) across Windows, macOS, and Linux (native and Flatpak).
 *
 * Resolution order:
 *   1. Explicit env override (`CDP_URL`, `CDP_ACTIVE_PORT_FILE`, or `CDP_PORT`).
 *   2. Loopback HTTP discovery (`http://127.0.0.1:<port>/json/version`) when
 *      auto-detecting or when a browser's DevToolsActivePort file provides a
 *      port.
 *   3. Platform-aware `DevToolsActivePort` file lookup (required for Chromium
 *      136+ `chrome://inspect` toggle sessions whose `/json/*` routes 404).
 *
 * Loopback-only: refuses non-loopback URLs. Nothing here navigates, reloads,
 * or writes to a page.
 */

import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { posix, win32 } from 'node:path';

const DEFAULT_PORT = 9222;
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);

const BROWSER_LABELS = {
  auto: 'Chromium (auto)',
  chrome: 'Chrome',
  edge: 'Edge',
  brave: 'Brave',
  chromium: 'Chromium',
};

export const BROWSER_ORDER = ['chrome', 'edge', 'brave', 'chromium'];

export class CdpError extends Error {}

function pathJoinFor(platform, ...parts) {
  return platform === 'win32' ? win32.join(...parts) : posix.join(...parts);
}

/**
 * Return ordered `DevToolsActivePort` candidate file paths for a browser on
 * the given OS. Pure and testable across platforms.
 */
export function getActivePortCandidates(
  browser,
  {
    platform = process.platform,
    home = homedir(),
    localAppData = process.env.LOCALAPPDATA,
  } = {},
) {
  const j = (...parts) => pathJoinFor(platform, ...parts);

  if (platform === 'win32') {
    const base = localAppData || j(home, 'AppData', 'Local');
    const byBrowser = {
      chrome: [j(base, 'Google', 'Chrome', 'User Data', 'DevToolsActivePort')],
      edge: [j(base, 'Microsoft', 'Edge', 'User Data', 'DevToolsActivePort')],
      brave: [
        j(
          base,
          'BraveSoftware',
          'Brave-Browser',
          'User Data',
          'DevToolsActivePort',
        ),
        j(
          base,
          'BraveSoftware',
          'Brave-Browser-Origin',
          'User Data',
          'DevToolsActivePort',
        ),
      ],
      chromium: [j(base, 'Chromium', 'User Data', 'DevToolsActivePort')],
    };
    return byBrowser[browser] || [];
  }

  if (platform === 'darwin') {
    const base = j(home, 'Library', 'Application Support');
    const byBrowser = {
      chrome: [j(base, 'Google', 'Chrome', 'DevToolsActivePort')],
      edge: [j(base, 'Microsoft Edge', 'DevToolsActivePort')],
      brave: [
        j(base, 'BraveSoftware', 'Brave-Browser', 'DevToolsActivePort'),
        j(base, 'BraveSoftware', 'Brave-Browser-Origin', 'DevToolsActivePort'),
      ],
      chromium: [j(base, 'Chromium', 'DevToolsActivePort')],
    };
    return byBrowser[browser] || [];
  }

  // Linux / BSD: check native XDG config and common Flatpak sandboxes.
  const byBrowser = {
    chrome: [
      j(home, '.config', 'google-chrome', 'DevToolsActivePort'),
      j(
        home,
        '.var',
        'app',
        'com.google.Chrome',
        'config',
        'google-chrome',
        'DevToolsActivePort',
      ),
    ],
    edge: [
      j(home, '.config', 'microsoft-edge', 'DevToolsActivePort'),
      j(
        home,
        '.var',
        'app',
        'com.microsoft.Edge',
        'config',
        'microsoft-edge',
        'DevToolsActivePort',
      ),
    ],
    brave: [
      j(
        home,
        '.config',
        'BraveSoftware',
        'Brave-Browser',
        'DevToolsActivePort',
      ),
      j(
        home,
        '.var',
        'app',
        'com.brave.Browser',
        'config',
        'BraveSoftware',
        'Brave-Browser',
        'DevToolsActivePort',
      ),
      j(
        home,
        '.var',
        'app',
        'com.brave.Origin',
        'config',
        'BraveSoftware',
        'Brave-Browser-Origin',
        'DevToolsActivePort',
      ),
      j(
        home,
        '.var',
        'app',
        'com.brave.Origin',
        'config',
        'BraveSoftware',
        'Brave-Browser',
        'DevToolsActivePort',
      ),
    ],
    chromium: [
      j(home, '.config', 'chromium', 'DevToolsActivePort'),
      j(
        home,
        '.var',
        'app',
        'org.chromium.Chromium',
        'config',
        'chromium',
        'DevToolsActivePort',
      ),
    ],
  };
  return byBrowser[browser] || [];
}

export function getBrowserSpec(name = 'auto', opts = {}) {
  const key = String(name || 'auto').toLowerCase();
  if (!BROWSER_LABELS[key]) {
    throw new CdpError(
      `unknown browser '${name}' (have: auto, ${BROWSER_ORDER.join(', ')})`,
    );
  }
  const activePortFiles =
    key === 'auto' ?
      BROWSER_ORDER.flatMap((browser) => getActivePortCandidates(browser, opts))
    : getActivePortCandidates(key, opts);
  const existing = activePortFiles.find((file) => {
    try {
      return existsSync(file);
    } catch {
      return false;
    }
  });
  return {
    name: key,
    label: BROWSER_LABELS[key],
    port: key === 'auto' ? DEFAULT_PORT : null,
    activePortFile: existing || activePortFiles[0] || null,
    activePortFiles,
  };
}

/**
 * Known Chromium browser instances on the current platform.
 */
export const BROWSERS = Object.fromEntries(
  BROWSER_ORDER.map((name) => [name, getBrowserSpec(name)]),
);

function assertLoopbackUrl(rawUrl, allowedProtocols) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new CdpError(`invalid CDP URL: ${rawUrl}`);
  }
  if (!allowedProtocols.includes(parsed.protocol)) {
    throw new CdpError(`unsupported CDP URL protocol: ${parsed.protocol}`);
  }
  if (!LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())) {
    throw new CdpError(
      `refusing non-loopback CDP host '${parsed.hostname}' (keep CDP on 127.0.0.1/localhost)`,
    );
  }
  return parsed;
}

function readActivePort(file) {
  const lines = readFileSync(file, 'utf8')
    .trim()
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const port = Number(lines[0]);
  const path = lines[1];
  if (!Number.isInteger(port) || port <= 0 || !path?.startsWith('/')) {
    throw new Error(`malformed DevToolsActivePort file`);
  }
  return { port, path };
}

async function discoverHttpPort(
  port,
  { host = '127.0.0.1', timeoutMs = 4000, fetchImpl = fetch } = {},
) {
  const origin = `http://${host}:${port}`;
  const res = await fetchImpl(`${origin}/json/version`, {
    headers: { Origin: origin },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    throw new Error(`/json/version -> ${res.status}`);
  }
  const body = await res.json();
  if (!body.webSocketDebuggerUrl) {
    throw new Error('/json/version had no webSocketDebuggerUrl');
  }
  assertLoopbackUrl(body.webSocketDebuggerUrl, ['ws:']);
  return {
    url: body.webSocketDebuggerUrl,
    via: 'discovery',
    product: body.Browser || null,
  };
}

/**
 * Resolve the browser-level WebSocket URL.
 *
 * Honors `CDP_URL`, `CDP_ACTIVE_PORT_FILE`, and `CDP_PORT` first so any
 * Chromium browser on Windows, macOS, or Linux works without hardcoded paths.
 * Falls back to `/json/version` discovery and platform `DevToolsActivePort`
 * files.
 */
export async function resolveBrowserWs({
  port,
  activePortFile,
  activePortFiles,
  timeoutMs = 4000,
  env = process.env,
  fetchImpl = fetch,
  allowDefaultPortFallback = false,
} = {}) {
  const attempts = [];

  if (env?.CDP_URL) {
    const parsed = assertLoopbackUrl(env.CDP_URL.trim(), ['ws:', 'http:']);
    if (parsed.protocol === 'ws:') {
      return { url: parsed.toString(), via: 'env', product: null };
    }
    const targetPort = Number(parsed.port || 80);
    return discoverHttpPort(targetPort, {
      host: parsed.hostname,
      timeoutMs,
      fetchImpl,
    });
  }

  if (env?.CDP_ACTIVE_PORT_FILE) {
    try {
      const { port: p, path } = readActivePort(env.CDP_ACTIVE_PORT_FILE);
      try {
        return await discoverHttpPort(p, { timeoutMs, fetchImpl });
      } catch {
        return {
          url: `ws://127.0.0.1:${p}${path}`,
          via: 'activePortFile',
          product: null,
          activePortFile: env.CDP_ACTIVE_PORT_FILE,
        };
      }
    } catch (err) {
      throw new CdpError(
        `CDP_ACTIVE_PORT_FILE (${env.CDP_ACTIVE_PORT_FILE}): ${err.message}`,
      );
    }
  }

  const envPort = env?.CDP_PORT ? Number(env.CDP_PORT) : null;
  if (env?.CDP_PORT && (!Number.isInteger(envPort) || envPort <= 0)) {
    throw new CdpError(`invalid CDP_PORT '${env.CDP_PORT}'`);
  }

  const explicitPort = envPort || port;
  if (explicitPort) {
    try {
      return await discoverHttpPort(explicitPort, { timeoutMs, fetchImpl });
    } catch (err) {
      attempts.push(`port ${explicitPort}: ${err.message}`);
    }
  }

  const files = [
    ...(activePortFile ? [activePortFile] : []),
    ...(Array.isArray(activePortFiles) ? activePortFiles : []),
  ].filter((file, idx, arr) => file && arr.indexOf(file) === idx);

  for (const file of files) {
    try {
      const { port: p, path } = readActivePort(file);
      try {
        return await discoverHttpPort(p, { timeoutMs, fetchImpl });
      } catch {
        return {
          url: `ws://127.0.0.1:${p}${path}`,
          via: 'activePortFile',
          product: null,
          activePortFile: file,
        };
      }
    } catch (err) {
      attempts.push(`${shortenHome(file)}: ${err.message}`);
    }
  }

  if (allowDefaultPortFallback && !explicitPort) {
    try {
      return await discoverHttpPort(DEFAULT_PORT, { timeoutMs, fetchImpl });
    } catch (err) {
      attempts.push(`port ${DEFAULT_PORT}: ${err.message}`);
    }
  }

  throw new CdpError(
    `no CDP endpoint found (${attempts.join('; ') || 'nothing to try'})`,
  );
}

/** Send one command over a browser-level CDP WebSocket and close it. */
export function send(wsUrl, method, params = {}, timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    const ws = new globalThis.WebSocket(wsUrl);
    const timer = setTimeout(() => {
      try {
        ws.close();
      } catch {
        /* already gone */
      }
      reject(new CdpError(`'${method}' timed out after ${timeoutMs}ms`));
    }, timeoutMs);

    ws.onopen = () => ws.send(JSON.stringify({ id: 1, method, params }));
    ws.onmessage = (event) => {
      let data;
      try {
        data = JSON.parse(event.data.toString());
      } catch {
        return;
      }
      if (data.id !== 1) return;
      clearTimeout(timer);
      try {
        ws.close();
      } catch {
        /* already gone */
      }
      if (data.error) reject(new CdpError(data.error.message ?? 'CDP error'));
      else resolve(data.result);
    };
    ws.onerror = () => {
      clearTimeout(timer);
      reject(new CdpError(`websocket error connecting to ${wsUrl}`));
    };
  });
}

/** Attach to a browser (or `'auto'`) and hand the endpoint to `fn`. */
export async function withBrowser(name = 'auto', fn) {
  const spec = getBrowserSpec(name);
  const endpoint = await resolveBrowserWs({
    ...spec,
    allowDefaultPortFallback: spec.name !== 'auto',
  });
  return fn(endpoint);
}

/** List targets, shaped like a `/json` entry (webSocketDebuggerUrl rebuilt). */
export async function listTargets(name = 'auto') {
  const spec = getBrowserSpec(name);
  const { url, via } = await resolveBrowserWs({
    ...spec,
    allowDefaultPortFallback: spec.name !== 'auto',
  });
  const port = Number(new URL(url).port);
  const { targetInfos } = await send(url, 'Target.getTargets');
  return targetInfos.map((t) => ({
    id: t.targetId,
    targetId: t.targetId,
    type: t.type,
    title: t.title,
    url: t.url,
    webSocketDebuggerUrl: `ws://127.0.0.1:${port}/devtools/page/${t.targetId}`,
    _via: via,
  }));
}

/** Page targets only — the useful subset. */
export async function listPages(name = 'auto') {
  return (await listTargets(name)).filter((t) => t.type === 'page');
}

// Target.* equivalents of the /json/* endpoints, which Chromium 136+ toggle sessions do not serve.

export async function closeTarget(name, targetId) {
  return withBrowser(name, async ({ url }) =>
    send(url, 'Target.closeTarget', { targetId }),
  );
}

export async function activateTarget(name, targetId) {
  return withBrowser(name, async ({ url }) =>
    send(url, 'Target.activateTarget', { targetId }),
  );
}

export async function createTarget(name, targetUrl) {
  return withBrowser(name, async ({ url }) =>
    send(url, 'Target.createTarget', { url: targetUrl }),
  );
}

/**
 * Readiness probe. A DevToolsActivePort file can outlive the browser, so
 * resolving an endpoint is not proof it is up; connect and report which.
 */
export async function check(name = 'auto') {
  const spec = getBrowserSpec(name);
  const { url, via, activePortFile } = await resolveBrowserWs({
    ...spec,
    allowDefaultPortFallback: spec.name !== 'auto',
  });

  let version;
  try {
    version = await send(url, 'Browser.getVersion');
  } catch (err) {
    if (via === 'activePortFile') {
      throw new CdpError(
        `stale DevToolsActivePort (${shortenHome(activePortFile || spec.activePortFile)}) — browser not running, ` +
          'or its remote-debugging toggle is off',
      );
    }
    throw new CdpError(`CDP handshake failed (${url}): ${err.message}`);
  }

  let pages;
  try {
    pages = (await listPages(name)).length;
  } catch {
    pages = -1; // browser-level call worked; enumeration did not
  }
  return {
    name: spec.name,
    label: spec.label,
    product: version.product,
    via,
    pages,
  };
}

export function formatSetupHelp(platform = process.platform) {
  const lines = [
    'A Chromium browser may not be running, or remote debugging is off.',
    'Enable remote debugging via chrome://inspect, edge://inspect, or brave://inspect',
    '(Chromium 136+ ignores --remote-debugging-port on the default profile unless the inspect toggle is on).',
    'Or set an explicit loopback endpoint: CDP_URL=http://127.0.0.1:9222, CDP_PORT=9222, or CDP_ACTIVE_PORT_FILE=<path>.',
  ];
  if (platform === 'win32') {
    lines.push(
      'Windows default profile paths: %LOCALAPPDATA%\\Google\\Chrome\\User Data, %LOCALAPPDATA%\\Microsoft\\Edge\\User Data, %LOCALAPPDATA%\\BraveSoftware\\Brave-Browser\\User Data.',
    );
  } else if (platform === 'darwin') {
    lines.push(
      'macOS default profile paths: ~/Library/Application Support/Google/Chrome, Microsoft Edge, or BraveSoftware/Brave-Browser.',
    );
  } else {
    lines.push(
      'Linux default profile paths: ~/.config/<browser> (native) or ~/.var/app/<app-id>/config/ (Flatpak).',
    );
  }
  return lines.join('\n  ');
}

function shortenHome(file) {
  if (!file) return '';
  const home = homedir();
  return file.startsWith(home) ? file.replace(home, '~') : file;
}
