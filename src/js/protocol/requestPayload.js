/**
 * requestPayload.js
 *
 * Pure extraction of the InnoGames request payload from a raw network request
 * descriptor (DevTools / WebRequest postData shape). The payload is attached to
 * responses and used to differentiate otherwise-identical duplicate requests.
 * Never throws: unknown or unparseable shapes resolve to null.
 */

let logger = null;
try {
  const { createLogger } = require('../utils/logger.js');
  logger = createLogger('RequestPayload');
} catch {}

/**
 * @param {*} request Raw request descriptor (array, JSON string, or object).
 * @returns {*} Parsed request payload, or null when none can be resolved.
 */
function extractRequestPayload(request) {
  if (Array.isArray(request)) return request;

  if (typeof request === 'string') {
    try {
      return JSON.parse(request);
    } catch {
      return null;
    }
  }

  if (!request || typeof request !== 'object') return null;

  let requestPayload = null;
  try {
    const rawPost = request.request?.postData ?? request.postData;
    const postText =
      request.request?.postData?.text ??
      request.postData?.text ??
      (typeof rawPost === 'string' ? rawPost : null);

    if (typeof postText === 'string') {
      try {
        requestPayload = JSON.parse(postText);
        if (
          requestPayload &&
          typeof requestPayload === 'object' &&
          !Array.isArray(requestPayload) &&
          Object.keys(requestPayload).length === 0
        ) {
          requestPayload = null;
        }
      } catch {
        requestPayload = null;
      }
    } else if (typeof postText === 'object' && postText !== null) {
      requestPayload =
        Object.keys(postText).length > 0 || Array.isArray(postText) ?
          postText
        : null;
    }

    if (!requestPayload) {
      const emptyTextWrapper =
        rawPost &&
        typeof rawPost === 'object' &&
        !Array.isArray(rawPost) &&
        'text' in rawPost &&
        Object.keys(rawPost).length === 1 &&
        (rawPost.text == null || rawPost.text === '');
      if (Array.isArray(rawPost)) {
        requestPayload = rawPost;
      } else if (rawPost && typeof rawPost === 'object' && !emptyTextWrapper) {
        requestPayload = rawPost;
      } else if (Array.isArray(request.requestPayload)) {
        requestPayload = request.requestPayload;
      }
    }
  } catch {
    logger?.debug('Ignoring unparseable request payload descriptor');
  }

  return requestPayload;
}

module.exports = { extractRequestPayload };
