# Contributing to FarmFriend

Thank you for your interest in contributing! FarmFriend is a collaborative project, and we welcome contributions of all kinds — bug reports, feature requests, documentation, and code.

## Prerequisites

- **Node.js** >= 20.0.0 per `package.json`; use a current supported LTS for Vite and Vitest (see the [installation notes](README.md#install--run-locally))
- **npm** 10+

## Getting started

For guided setup, including AI-assisted instructions, see [Install & run locally](README.md#install--run-locally).

1. Fork and clone the repository.
2. Install dependencies:
   ```bash
   npm ci
   ```
3. Start the dev server:
   ```bash
   npm run dev
   ```
   Open [http://localhost:5173](http://localhost:5173) in your browser.

## Verification

Before submitting a pull request, ensure:

```bash
npm test               # Vitest unit tests — must pass (use --maxWorkers=4 on busy hosts)
npm run typecheck      # TypeScript strict mode — must pass
npm run build          # Standard production build — must pass
npm run build:beta     # Beta profile build + dist/beta-manifest.json
npm run test:e2e       # Playwright production Pages-path suite (19 specs in 3 files)
npm run check:private  # Checks for accidental secrets/exports
```

**Note:** There is no linter configured yet. Verification includes the Vitest unit tests, typecheck, and build. For a UI smoke check, use the headless screenshot harness:

```bash
node tools/appshot.mjs "http://localhost:5173/#/farms/1/map" out.png 1440x900 --gate --expect "25 cm cells"
```

Use `"25 cm cells"` for the designer: `"Plot Designer"` also appears in the
page title of a Farm-not-found page, so it can pass falsely. See
[AGENTS.md](./AGENTS.md) for full `appshot` usage. `appshot` needs a local
Chrome/Chromium; CI does not run it.

**Changing the sim model?** The golden snapshots in `src/lib/sim/__snapshots__/`
are the contract. Update them only with `npx vitest run -u` and explain the
diff in the PR; an unexplained snapshot change is a bug.

## Code contributions

All changes land via pull requests to `main`. The current [CI workflow](.github/workflows/ci.yml) runs three jobs.

- Typecheck, Vitest and the standard production build, with `dist/` uploaded as a workflow artifact.
- Playwright against the production Pages build under `/ff-land-plan/` (`npm run test:e2e`; 19 specs in 3 files).
- Full-history Gitleaks scan and the private-file guard (`npm run check:private`).

The extra report and fixture checks, demo/server/beta builds and beta manifest check on `ci/beta-05-workflow` do not run automatically in this workflow.

### GitHub Pull Request Artifacts

For visual changes, use the `gh-pr-artifact` GitHub CLI extension (`gh pr-artifact`) to attach a Markdown before/after comparison or an interactive HTML demo to the PR’s **Artifacts** tab. Use the same scene and viewport for both captures, describe the interaction to try and remove private data before uploading. See the [public preview announcement](https://blog.github.com/changelog/2026-12-15-pull-request-artifacts-public-preview/).

### Architecture seams

Two "seams" (pluggable interfaces) serve every page:

**Data seam** — `src/lib/api.ts` exports `apiFetch: Api`. Default is local-first with real Open-Meteo weather. Set `VITE_API_BASE_URL` to swap in a backend without page changes. Keep `Api` interface, `localApi.ts`, `restApi.ts`, and the README endpoint list in sync.

**Mutation seam** — `usePlanEditor.ts` owns ALL plan editing (undo, autosave, tools). Never fork it or write `planRef.current` outside its snapshot paths. All plan mutations go through this hook.

### Determinism rules

- **No `Math.random` in `src/lib/sim/` or `src/creative/`.** Simulations must be deterministic; use the seeded PRNG (`rng.ts`) for any randomness.
- Query parameters must go **before** the `#` hash in URLs (query-first); parameters inside the hash break the Wouter router.

### React version

React `^19.3.1`, TypeScript `^7.1.2`, Vite `^8.4.5`, and Vitest `5.1.2` match `package.json`. Keep `react`, `react-dom`, and `@types/react*` aligned as one unit.

## Documentation

- `DESIGN.md` — warm cream atelier palette, stepped FF monogram and botanical graphic guidance
- `docs/USER-GUIDE.md` — step-by-step farmer & beta-participant guide
- `README.md` — overview, stack, scripts, endpoints, backend swap guide, attribution
- `AGENTS.md` / `HANDOFF.md` — current architecture, traps, checkpoints, and verification notes
- `quality/beta/` — beta qualification contracts, decision records, fixtures, and `05-DELIVERY-PACKET.md`

Start with [AGENTS.md](./AGENTS.md) for repository conventions and architecture.

## Reporting issues

See our [issue templates](.github/ISSUE_TEMPLATE/). If you find a security vulnerability, report it privately via GitHub's [Security tab](https://github.com/0-CYBERDYNE-SYSTEMS-0/ff-land-plan/security) — do not open a public issue.

## Code of Conduct

This project is governed by the [Contributor Covenant](CODE_OF_CONDUCT.md). By participating, you agree to uphold its standards.
