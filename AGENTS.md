# FoE-Info development

Start with the [current work](docs/maintenance.md#current-work) for verified findings,
open questions and next steps. Use the [documentation index](docs/index.md)
to locate the relevant guide. Read [architecture](docs/architecture.md),
[security boundaries](docs/security-architecture.md) and
[repository contracts](docs/repository-contracts.md) before changing runtime code.

- Keep FoE-Info the priority. Reproduce bugs, add regression tests and make
  incremental changes. Run `npm test` for the test suite and `npm run verify`
  before committing or pushing. Follow [Contributing](CONTRIBUTING.md) for verification.
- Treat current client observations as evidence for game behavior. Distinguish
  them from fixtures, source assumptions and historical captures.
- Follow [browser debugging](docs/browser-debugging.md). Preserve profiles,
  sessions, extension storage and historical statistics. Observe passively.
  Never automate gameplay or replay requests against live servers.
- Keep captures outside the checkout. Exclude credentials, tokens, cookies,
  private communications and identifying data before recording or sharing.
- Keep temporary clones, scratch work and verification logs out of the home
  directory. Use a dedicated directory under the OS temp directory (for
  example `mktemp -d "${TMPDIR:-/tmp}/foe-verify.XXXXXXXX"`) and remove it
  when the run finishes, including failed runs.
- Update the relevant guide and maintenance record with significant decisions,
  evidence, limitations, verification results and remaining work. Keep these
  instructions shared across tools and providers.
