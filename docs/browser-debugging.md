# Browser Debugging and Investigation

This guide owns procedures for attaching to a running browser and investigating live behavior. Follow the passive observation and privacy boundaries in [security architecture](security-architecture.md).

## Passive debugging

When diagnosing behavior in a user's active session:

1. **Get permission for the specific attachment**: Read-only attachment permission does not include navigation, reload, login, tab creation/closure, or gameplay input. Ask separately before using a workflow that changes the game tab.
2. **Attach to the existing targets**: Reuse the user's current browser and game tab. Do not reload to make evidence easier to collect; a reload can lose the state being investigated.
3. **Identify targets** via Chrome DevTools MCP page discovery and CDP
   `Target.getTargets`. Match the intended game tab and verify extension identity
   before attributing panel or worker errors. Two worlds can expose two panels.
   The bundled recorder selects the first matching game and derives an extension
   ID from the first panel. That does not establish a world-to-panel pairing.
4. **Observe a bounded window** with Network, Runtime and Log enabled. Start
   with counts of response types, WebSocket frame directions and errors.
   Use Performance.getMetrics for a point sample. Record duration and missing
   channels. Earlier network traffic may be unavailable.
5. **Minimize collection**. The raw recorder can print private data even without
   saving a file. Avoid it in logged terminals. For protocol work extract only
   allowlisted structural fields in memory before output. Exclude URLs, headers,
   identities, messages, tokens, cookies and raw bodies. Keep any sanitized
   captures outside the checkout.

Enable FoE-Info's verbose debug mode through its panel only when its own logs are needed; it is supplementary and does not replace network, WebSocket or game-console capture. Use tags such as `[FoE-Info:RPC]` for analysis after the full capture is armed.

### Attaching to your running browser

Run `npm run browser:check` first. On the verified Brave Origin Flatpak
(`com.brave.Origin`), the existing flags file is
`~/.var/app/com.brave.Origin/config/brave-flags.conf`. The running instance
served discovery at `http://127.0.0.1:9222/json/version`. For an existing
Chrome DevTools MCP installation use `--browserUrl=http://127.0.0.1:9222`
to target that session. Compare game target counts with direct CDP discovery.
Keep debugging on loopback. Never print the debugger WebSocket URL or widen
origin permissions to troubleshoot. A failed HTTP probe alone is inconclusive.
Use the transport checks in `scripts/lib/cdp.mjs` before changing flags.

### Inspecting retained startup responses

If startup predates CDP attachment, a verified FoE-Info panel may still have
DevTools network history. Within that panel, use `chrome.devtools.network.getHAR()`
in memory. Limit the scan to the game's HTTPS host and exact /game/json path.
Use the retained entry's `getContent` callback and honor its encoding. Return only
allowlisted method names, shape checks, batch positions and aggregate counts.
Never export the HAR, request data, body text, headers or URLs.

For a metadata descriptor, compare the URL in memory against retained requests.
Check all matches against the batch completion time. Older matches can belong
to another startup and their bodies may be unavailable. Report ambiguous timing
or missing bodies explicitly. Never fetch the URL to fill a gap.

### Measuring HTTP overlap

Verify each DEV panel's manifest, inspected tab ID and frame relationship to
its own extension's `devtools.html`. Observe for a bounded interval and remove
listeners in a finally block. Track visibility changes separately from
`panels.onHidden`. They need not be equivalent.

- Count `FOE_INFO_NET_DATA` only for the inspected sender tab. Separately count
  `foe-info-devtools` / `raw-network-entry` window messages by source relationship.
  Count only trusted HTTPS game JSON and CDN metadata bodies. Exclude sockets,
  inventory hints and empty-body fallbacks from body comparisons.
- Match opposite paths one-to-one within a panel using transient URL and
  decoded-body fingerprints. Report the pairing window, unmatched totals and
  delays only for matched pairs. A five-second observation tolerance exceeds
  the one-second dispatcher window. Delivery alone cannot prove a cache hit.
- Independently compare retained DevTools bodies with a copy of the panel's
  dedup keys in memory, including normalized request data. Consume each
  matching key once. Report empty or unavailable bodies separately. Never
  call `isDuplicate` as a probe because it writes to the cache. Keep URLs,
  payloads, keys and fingerprints inside the inspected context.

### Navigation requires separate approval

`browser:attach` uses the running Brave instance and its default profile so
cookies, logins, and extension data stay together. It requires an
existing FoE tab, reuses that same tab, routes it to en0, opens DevTools, and
confirms that the FoE-Info view is attached. Only after confirmation does it
route the same tab to en7 or en16. If DevTools or the panel fails to attach, the
tab remains on en0. It never creates or closes tabs or launches another
profile. Ask the user before running it against their active browser because
the workflow intentionally changes that tab's page.

After setup, game telemetry is observed passively: no clicks, typing, game
requests, or gameplay automation. The setup navigation only loads the selected
world after the DevTools panel is confirmed.
