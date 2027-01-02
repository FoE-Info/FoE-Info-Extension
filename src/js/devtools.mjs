/** DevTools panel registration and lifecycle bootstrap. */
import browser from 'webextension-polyfill';
import {
  createHostMessageHandler,
  MESSAGE_TYPES,
  postNetworkEntry,
  postRequestFinished,
  postToWindow,
} from './protocol/devtoolsBridge.js';
// Import from the LEAF intake-policy module, NOT protocol/networkListener.js:
// the devtools page bundle must not statically include the message-dispatcher
// dependency subgraph just to evaluate one URL predicate.
import { evaluateRequestOrigin } from './utils/intakePolicy.js';
import { isInventoryAsset } from './utils/inventorySignal.js';
import { createLogger } from './utils/logger.js';

const devtoolsLogger = createLogger('DevTools');

let panelWindow = null;
let panelReady = false;
// Never retain a backlog. MAIN may already have dispatched the same response.
let generation = 0;
browser.devtools.network.onNavigated?.addListener(() => {
  generation++;
});

function isRelevantRequest(request) {
  if (!request || !request.request || !request.request.url) return false;
  const verdict = evaluateRequestOrigin(request.request.url);
  if (!verdict.accepted) {
    // §2.1: response bodies from unrelated/attacker-controlled inspected
    // origins must never reach the dispatcher-side intake.
    devtoolsLogger.debug('Dropping network entry from untrusted origin', {
      url: request.request.url,
      reason: verdict.reason || 'unknown',
    });
    return false;
  }
  return true;
}

function deliverEntry(entry) {
  if (!panelWindow || typeof panelWindow.postMessage !== 'function') {
    return false;
  }
  if (entry.body || isInventoryAsset(entry.url)) {
    return postNetworkEntry(panelWindow, entry);
  }
  if (entry.request) {
    return postRequestFinished(panelWindow, entry.request, entry.expiresAt);
  }
  return false;
}

let hostMessageHandler = null;
if (typeof window !== 'undefined') {
  hostMessageHandler = createHostMessageHandler({
    getPanelWindow: () => panelWindow,
    onReady: (source) => {
      panelReady = source === panelWindow;
    },
  });
  window.addEventListener('message', hostMessageHandler);
}

let firstRelevantRequestIntercepted = false;

// Create DevTools panel
async function createPanel() {
  try {
    const panel = await browser.devtools.panels.create(
      EXT_NAME,
      null,
      'panel.html',
    );
    panel.onShown.addListener((win) => {
      devtoolsLogger.info(
        `[TIMING:P1] DevTools panel.onShown fired | t = ${performance.now().toFixed(2)}ms`,
      );
      generation++;
      panelWindow = win;
      panelReady = false;
      // Re-handshake on every show: the panel page persists across hide/show, so
      // the single proactive READY may already have fired.
      postToWindow(win, MESSAGE_TYPES.HOST_PING);
    });
    panel.onHidden.addListener(() => {
      generation++;
      panelWindow = null;
      panelReady = false;
    });
  } catch (error) {
    devtoolsLogger.error('Failed to create DevTools panel:', error);
  }
}
void createPanel();

if (typeof window !== 'undefined') {
  window.addEventListener('unload', () => {
    if (hostMessageHandler) {
      window.removeEventListener('message', hostMessageHandler);
      hostMessageHandler = null;
    }
    generation++;
    panelWindow = null;
    panelReady = false;
  });
}

// Pass network entries directly to the panel via the structured channel
browser.devtools.network.onRequestFinished.addListener(async (request) => {
  if (!panelReady || !panelWindow) return;
  // Share a single deadline across the body read and the panel message queue.
  const expiresAt = Date.now() + 1000;
  const inventoryUrl = request?.request?.url;
  if (isInventoryAsset(inventoryUrl)) {
    // Only the URL is needed as an opening hint; never read atlas bodies.
    deliverEntry({
      expiresAt,
      url: inventoryUrl,
      headers: [],
      body: null,
      encoding: '',
    });
    return;
  }
  if (!isRelevantRequest(request)) return;

  if (!firstRelevantRequestIntercepted) {
    firstRelevantRequestIntercepted = true;
    devtoolsLogger.info(
      `[TIMING:P3] DevTools first relevant network entry intercepted | t = ${performance.now().toFixed(2)}ms | url = ${request.request?.url}`,
    );
  }

  const admitted = generation;
  const reqUrl = request.request?.url;
  // Version detection is the only consumer of request headers.
  const headers = (request.request?.headers || []).filter(
    (h) => h?.name?.toLowerCase() === 'client-identification',
  );

  const extractEntryRequest = () => {
    let postText =
      request.request?.postData?.text ||
      (typeof request.request?.postData === 'string' ?
        request.request.postData
      : null);
    if (postText === '{}' || postText === '[]') {
      postText = null;
    }
    const postData = postText ? { text: postText } : null;
    return {
      url: reqUrl,
      method: request.request?.method || 'GET',
      headers,
      postData,
      request: {
        url: reqUrl,
        method: request.request?.method || 'GET',
        headers,
        postData,
      },
    };
  };

  let handled = false;
  const handleContent = (content, encoding) => {
    if (handled) return;
    handled = true;
    // Bound asynchronous body reads to the dispatcher's one-second window.
    if (admitted !== generation || Date.now() >= expiresAt) return;
    deliverEntry({
      expiresAt,
      url: reqUrl,
      headers,
      body: content,
      encoding: encoding || '',
      request: extractEntryRequest(),
    });
  };

  try {
    let res;
    let calledWithCallback = false;
    try {
      // webextension-polyfill enforces zero arguments and returns a Promise.
      res = request.getContent();
    } catch {
      // Native callback-only bindings reject a missing callback synchronously.
      calledWithCallback = true;
      res = request.getContent(handleContent);
    }

    if (!calledWithCallback && !(res && typeof res.then === 'function')) {
      res = request.getContent(handleContent);
    }

    if (res && typeof res.then === 'function') {
      try {
        const result = await res;
        // webextension-polyfill resolves [content, encoding]; native Chromium
        // browser.devtools.network.Request.getContent() resolves { content, encoding }.
        const [content, encoding] =
          Array.isArray(result) ? [result[0], result[1] || '']
          : result && typeof result === 'object' && 'content' in result ?
            [result.content, result.encoding || '']
          : [result, ''];
        handleContent(content, encoding);
      } catch {
        handleContent(null, '');
      }
    }
  } catch {
    handleContent(null, '');
  }
});
