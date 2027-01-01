#!/usr/bin/env node

/**
 * Report whether a Chromium-based browser is attachable over CDP.
 *
 * Read-only: opens a WebSocket, sends Browser.getVersion and
 * Target.getTargets, then disconnects. Never navigates, never creates or
 * closes a tab, never takes focus.
 *
 *   npm run browser:check              # auto-detect running Chromium browser
 *   npm run browser:check -- chrome    # Chrome specifically
 *   npm run browser:check -- edge      # Edge specifically
 *   npm run browser:check -- brave     # Brave / Brave Origin specifically
 *   npm run browser:check -- chromium  # Chromium specifically
 *   npm run browser:check -- all       # probe every known browser
 *
 * Environment overrides (any OS / browser):
 *   CDP_URL=http://127.0.0.1:9222 (or ws://127.0.0.1:<port>/devtools/browser/...)
 *   CDP_PORT=9222
 *   CDP_ACTIVE_PORT_FILE=/path/to/DevToolsActivePort
 */
import {
  BROWSER_ORDER,
  CdpError,
  check,
  formatSetupHelp,
  getBrowserSpec,
} from './lib/cdp.mjs';

const requested = process.argv.slice(2).filter((a) => !a.startsWith('-'));
const targets =
  requested[0] === 'all' ? BROWSER_ORDER
  : requested[0] ? [requested[0]]
  : ['auto'];

let failed = false;

for (const name of targets) {
  let spec;
  try {
    spec = getBrowserSpec(name);
  } catch (err) {
    console.error(`  ${err.message}`);
    process.exit(1);
  }
  const label = spec.label.padEnd(16);
  try {
    const result = await check(name);
    const via =
      result.via === 'discovery' ? 'http discovery'
      : result.via === 'env' ? 'CDP_URL'
      : 'DevToolsActivePort';
    const pages = result.pages < 0 ? '?' : result.pages;
    console.log(
      `  PASS  ${label} ${result.product}  port via ${via}, ${pages} page(s)`,
    );
  } catch (err) {
    failed = true;
    const reason =
      err instanceof CdpError ? err.message : String(err?.message || err);
    console.log(`  FAIL  ${label} ${reason}`);
  }
}

if (failed) {
  console.error(`\n  ${formatSetupHelp()}`);
  process.exit(1);
}
