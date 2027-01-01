/**
 * Structured postMessage channel between the DevTools page and the panel iframe.
 * Replaces the direct `panelWindow.handleRawNetworkEntry` global attachment with
 * an explicit, versioned message envelope plus a readiness handshake.
 */
const { createLogger } = require('../utils/logger.js');

const logger = createLogger('DevtoolsBridge');

const CHANNEL = 'foe-info-devtools';
const MESSAGE_TYPES = {
  HOST_PING: 'host-ping',
  READY: 'panel-ready',
  RAW_NETWORK_ENTRY: 'raw-network-entry',
  REQUEST_FINISHED: 'request-finished',
};

/**
 * Resolve the one origin both ends of this channel live on.
 *
 * The DevTools page and the panel iframe are both extension pages, so
 * `chrome.runtime.getURL('')` names the origin that is correct for every
 * message on this channel. A `'*'` targetOrigin is not a safe default here:
 * it hands intercepted game traffic to whatever origin the receiving window
 * is on, which is exactly the unknown-window case the handshake refuses.
 *
 * @returns {string|null} the extension origin, or null when unavailable —
 *   callers must fail closed rather than guess.
 */
function extensionOrigin() {
  try {
    const base = globalThis.chrome?.runtime?.getURL?.('');
    if (typeof base === 'string' && base.startsWith('chrome-extension://')) {
      return base.replace(/\/+$/, '');
    }
  } catch (err) {
    logger.warn('could not resolve the extension origin', err);
  }
  return null;
}

function postToWindow(targetWindow, type, payload = {}, expiresAt) {
  if (!targetWindow || typeof targetWindow.postMessage !== 'function') {
    return false;
  }
  const targetOrigin = extensionOrigin();
  if (!targetOrigin) {
    logger.warn('dropping bridge message: extension origin unresolved', {
      type,
    });
    return false;
  }
  try {
    targetWindow.postMessage(
      { source: CHANNEL, type, payload, expiresAt },
      targetOrigin,
    );
    return true;
  } catch (err) {
    logger.warn('postMessage failed', err);
    return false;
  }
}

function postNetworkEntry(targetWindow, entry = {}) {
  return postToWindow(
    targetWindow,
    MESSAGE_TYPES.RAW_NETWORK_ENTRY,
    {
      url: entry.url,
      headers: entry.headers,
      body: entry.body,
      encoding: entry.encoding,
      request: entry.request,
    },
    entry.expiresAt,
  );
}

function postRequestFinished(targetWindow, request, expiresAt) {
  return postToWindow(
    targetWindow,
    MESSAGE_TYPES.REQUEST_FINISHED,
    {
      request,
    },
    expiresAt,
  );
}

/**
 * Host (DevTools page) side handshake. Returns a `message` event handler that
 * invokes `onReady(source)` once the panel announces itself.
 *
 * Fails CLOSED: the panel window is only ever learned from
 * `browser.devtools.panels.onShown`, so a READY is trustworthy only when it
 * comes from that exact window. Adopting an unknown sender would hand the
 * intercepted game traffic to whichever window asked first. `onShown`
 * re-pings on every show, so a dropped unsolicited READY is recovered.
 */
function createHostMessageHandler({ getPanelWindow, onReady } = {}) {
  return (event) => {
    const data = event?.data;
    if (!data || data.source !== CHANNEL) return;
    if (data.type !== MESSAGE_TYPES.READY) return;
    const origin = extensionOrigin();
    if (!origin || event.origin !== origin) return;
    const panelWindow =
      typeof getPanelWindow === 'function' ? getPanelWindow() : null;
    if (!panelWindow || event.source !== panelWindow) {
      logger.warn('ignoring READY from an unknown window', {
        known: Boolean(panelWindow),
        matches: Boolean(panelWindow) && event.source === panelWindow,
      });
      return;
    }
    logger.debug('panel bridge ready');
    if (typeof onReady === 'function') onReady(event.source);
  };
}

// Chromium DevTools embeds the host and panel as siblings under devtools://.
// Reading location can throw for the parent and unrelated extension frames.
function isHost(panel, source, origin) {
  try {
    const tab = panel.chrome?.devtools?.inspectedWindow?.tabId;
    return Boolean(
      origin &&
      source &&
      source !== panel &&
      panel.parent &&
      (source === panel.parent || source.parent === panel.parent) &&
      source.location.href === origin + '/devtools.html' &&
      Number.isInteger(tab) &&
      tab === source.chrome.devtools.inspectedWindow.tabId,
    );
  } catch {
    return false;
  }
}

function installPanelBridge(targetWindow, handlers = {}) {
  if (!targetWindow || typeof targetWindow.addEventListener !== 'function') {
    return () => {};
  }

  const origin = extensionOrigin();
  let host = null;
  const announceReady = (source) => {
    if ((host && source !== host) || !isHost(targetWindow, source, origin))
      return;
    host = source;
    postToWindow(host, MESSAGE_TYPES.READY);
  };

  const onMessage = (event) => {
    const data = event?.data;
    if (event.origin !== origin || data?.source !== CHANNEL) return;
    if (data.type === MESSAGE_TYPES.HOST_PING) {
      announceReady(event.source);
      return;
    }
    if (event.source !== host || !isHost(targetWindow, host, origin)) return;
    // postMessage can wait behind panel work even after a timely body read.
    if (!Number.isFinite(data.expiresAt) || Date.now() >= data.expiresAt)
      return;
    const payload = data.payload || {};
    if (data.type === MESSAGE_TYPES.RAW_NETWORK_ENTRY) {
      if (typeof handlers.handleRawNetworkEntry === 'function') {
        handlers.handleRawNetworkEntry(
          payload.url,
          payload.headers,
          payload.body,
          payload.encoding,
          payload.request,
        );
      }
    } else if (data.type === MESSAGE_TYPES.REQUEST_FINISHED) {
      if (typeof handlers.handleRequestFinished === 'function') {
        handlers.handleRequestFinished(payload.request);
      }
    }
  };

  targetWindow.addEventListener('message', onMessage);
  // onShown can ping before the bundle installs this listener.
  const parent = targetWindow.parent;
  announceReady(parent);
  const frames = parent?.frames;
  for (let i = 0; !host && i < frames?.length; i++) {
    announceReady(frames[i]);
  }

  return () => targetWindow.removeEventListener('message', onMessage);
}

module.exports = {
  CHANNEL,
  MESSAGE_TYPES,
  extensionOrigin,
  postToWindow,
  postNetworkEntry,
  postRequestFinished,
  createHostMessageHandler,
  installPanelBridge,
};
module.exports.default = module.exports;
