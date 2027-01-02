/**
 * panelResize.js
 *
 * Manages resizing, collapse transitions, and size persistence for collapsible
 * resizable panels (e.g. Army, Goods, Treasury, Expedition).
 *
 * Invariants:
 * 1. Restores the panel to its default or custom size on expand, preventing
 *    expansion to full content height.
 * 2. Ignores collapse and expand transitions in ResizeObserver to prevent
 *    intermediate or max-content heights from corrupting stored settings.
 * 3. Smoothly animates expansion to the target size rather than the full scroll height.
 * 4. Automatically detects and persists genuine user resizing.
 */

const { createLogger } = require('../utils/logger.js');
const logger = createLogger('PanelResize');
const { bindPanelResizeHandle } = require('./panelResizeHandle.js');

function bindResizableCollapse({
  element,
  initialSize = 185,
  minSize = 50,
  maxSize,
  autoSize = false,
  onResize,
  ResizeObserverClass,
} = {}) {
  if (!element) return null;

  const hasCap = typeof maxSize === 'number' && maxSize >= minSize;
  let currentSize =
    typeof initialSize === 'number' && initialSize >= minSize ?
      Math.round(initialSize)
    : minSize;
  if (hasCap && currentSize > maxSize) currentSize = Math.round(maxSize);
  // Content-hugging mode follows genuine content growth up to the cap and
  // only hands height control to the user once they drag/keyboard-resize
  // (which persists a fixed size through onResize).
  let hugsContent = autoSize === true && hasCap;
  let isTransitioning = false;
  let transitionTimer = null;

  if (element.classList && element.classList.contains('show')) {
    element.style.height = `${currentSize}px`;
  }

  if (typeof element.addEventListener === 'function') {
    element.addEventListener('show.bs.collapse', () => {
      isTransitioning = true;
      if (transitionTimer) {
        clearTimeout(transitionTimer);
        transitionTimer = null;
      }
      element.style.maxHeight = `${currentSize}px`;
      if (typeof requestAnimationFrame !== 'undefined') {
        requestAnimationFrame(() => {
          element.style.height = `${currentSize}px`;
        });
      }
      logger.debug('show.bs.collapse', { currentSize });
    });

    element.addEventListener('shown.bs.collapse', () => {
      element.style.height = `${currentSize}px`;
      element.style.maxHeight = '';
      if (transitionTimer) clearTimeout(transitionTimer);
      transitionTimer = setTimeout(() => {
        isTransitioning = false;
        transitionTimer = null;
      }, 60);
      logger.debug('shown.bs.collapse restored height', { currentSize });
    });

    element.addEventListener('hide.bs.collapse', () => {
      isTransitioning = true;
      if (transitionTimer) {
        clearTimeout(transitionTimer);
        transitionTimer = null;
      }
      element.style.maxHeight = '';
      logger.debug('hide.bs.collapse');
    });

    element.addEventListener('hidden.bs.collapse', () => {
      isTransitioning = false;
      logger.debug('hidden.bs.collapse');
    });
  }

  const RO =
    ResizeObserverClass ||
    (typeof ResizeObserver !== 'undefined' ? ResizeObserver : null);

  let resizeObserver = null;
  if (RO) {
    try {
      resizeObserver = new RO((entries) => {
        if (isTransitioning) return;
        if (
          element.classList?.contains('collapsing') ||
          (element.classList && !element.classList.contains('show'))
        ) {
          return;
        }
        for (const entry of entries) {
          const height = entry.contentRect?.height;
          if (hugsContent) {
            // Content-sized mode: follow real content growth/shrink within
            // the cap rather than pinning a stale height. A constrained box
            // reports full content height through scrollHeight.
            const natural = Math.max(
              Number(element.scrollHeight) || 0,
              typeof height === 'number' ? height : 0,
            );
            const hugged = Math.min(Math.max(natural, minSize), maxSize);
            if (Math.abs(hugged - currentSize) >= 2) {
              currentSize = Math.round(hugged);
              element.style.height = `${currentSize}px`;
            }
            continue;
          }
          if (typeof height === 'number' && height >= minSize) {
            const rounded = Math.round(height);
            if (Math.abs(rounded - currentSize) >= 2) {
              // Layout/content changes are not user resizing. Only the shared
              // drag/keyboard handle below persists a chosen height.
              element.style.height = `${currentSize}px`;
            }
          }
        }
      });
      resizeObserver.observe(element);
    } catch (err) {
      logger.warn('Failed to observe element resize', err);
    }
  }

  const handleBinding = bindPanelResizeHandle(element, {
    minSize,
    getSize: () => currentSize,
    setSize: (height) => {
      const size = Math.round(height);
      if (size === currentSize) return;
      currentSize = size;
      // A deliberate resize opts the panel out of content-hugging: from now
      // on the observer behaves as the classic fixed-size lock until the next
      // bind (renderers re-resolve the saved mode each render).
      hugsContent = false;
      element.style.height = `${size}px`;
      onResize?.(size);
    },
  });

  return {
    resizeObserver,
    getCurrentSize: () => currentSize,
    setCurrentSize: (size) => {
      if (typeof size === 'number' && size >= minSize) {
        currentSize = Math.round(size);
        if (element.classList && element.classList.contains('show')) {
          element.style.height = `${currentSize}px`;
        }
      }
    },
    disconnect: () => {
      handleBinding?.disconnect();
      if (resizeObserver && typeof resizeObserver.disconnect === 'function') {
        resizeObserver.disconnect();
      }
      if (transitionTimer) {
        clearTimeout(transitionTimer);
        transitionTimer = null;
      }
    },
  };
}

module.exports = {
  bindResizableCollapse,
};
module.exports.default = module.exports;
