# BETA-03 — Recoverable Workspace Backup & Restore Decision Record

Status: **Implemented; unit fault tests `B-01`..`B-10` and production-browser Playwright round trip pass locally; independently validated (`PASS`); exact-head PR CI pending.**
Date: `2026-12-17`
Spec: `quality/beta/SPEC-03-BACKUP-RESTORE.md`

## Format & schema compatibility

- **Format ID:** `farmfriend-workspace` (version `2`; `BACKUP_FORMAT_VERSION = 2` in `src/lib/betaProfile.ts`).
- **Minimum compatible reader:** this build (reads v2 `farmfriend-workspace`, legacy v1 `farmfriend-workspace-backup`, and raw `ff-pro:v1` recovery snapshots). Older v1 readers will reject v2 rather than silently dropping `ensembles`, keys, or pending work.
- **IndexedDB schema:** `ff-pro-data` bumped from v3 to v4 (`DB_SCHEMA_VERSION = 4`), adding the transient `restoreJournal` store (never exported as user workspace data).
- **Authoritative stores enumerated in `authoritativeStoresManifest`:** `runs`, `seasons`, `ensembles`, `observations`, `calibrations`. Each store serializes explicit `{ key, value }` entries (never assuming the IDB key equals `value.id`). Unknown required stores or versions fail closed before any mutation.
- **Excluded intentionally:** weather/provider caches, theme/recent-palette preferences, browser credentials, unrelated origin keys, `restoreJournal`, and local `ff-pro-media` blobs (underlays, voice notes, photos — disclosed via `mediaExcludedNote`). `localStorage.clear()` is never called.
- **Supported bounds:** `MAX_BACKUP_BYTES = 25 MiB`, `MAX_RECORDS_PER_STORE = 50,000`.
- **Raw recovery bundle (`farmfriend-raw-recovery`):** distinctly labeled fallback exported on demand when legacy `simRuns` and IndexedDB `runs` disagree or during interrupted-restore recovery; rejected by normal restore so unverified files are never silently imported.
- **Pending work:** captures both BETA-01 (`getPendingPlanWorkSnapshot()`) and BETA-02C (`capturePendingSimWorkSnapshot()`), sets `containsUnsavedChanges`, and never labels `hasIncompleteAsyncRun` as a completed run.

## Deterministic restore journal & ordering table

`localStorage` and IndexedDB do not share an atomic transaction. All 5 authoritative IDB stores plus `restoreJournal['active']` update in **one** `readwrite` transaction (`replaceAuthoritativeStoresAtomic`), paired with a lightweight synchronous boot marker `ff-pro:restore-journal:v1` in `localStorage`.

| Phase | IDB `restoreJournal['active']` | `localStorage` marker | Authoritative IDB stores | `localStorage['ff-pro:v1']` | Policy on reopen (`recoverInterruptedRestore`) |
|---|---|---|---|---|---|
| `staging` | `{ id, state: 'staging', incoming, previous, incomingDigest }` | `'staging'` | Old (untouched) | Old (untouched) | **Roll back:** ensure `previous` local snapshot + authority marker are intact, clear journal + marker, resume old workspace. |
| `idb-committed` | Updated to `'idb-committed'` inside the **same** tx replacing all 5 stores | `'staging'` | New (complete) | Old (not yet written) | **Roll forward:** write `incoming.serializedLocal` + `RUN_MIGRATION_KEY`, advance journal to `'local-committed'`, verify digest, clear journal + marker. (During live restore, a synchronous `localStorage` quota failure first attempts immediate atomic rollback of IDB to `previous.stores`.) |
| `local-committed` | `'local-committed'` | `'local-committed'` | New (complete) | New (complete) | **Verify & finish:** recompute canonical digest over `localStorage` + authority marker + all 5 IDB stores; clear journal + marker only on exact match. |
| _(absent)_ | Absent | Absent | Complete | Complete | Normal app boot. |

While any journal or marker is present, `store.ts` skips `needsInitializationPersist` (preventing silent reseeding over user work) and `AppShell.tsx` blocks normal editing/autosave with the recovery screen (`interrupted-restore-screen`).

## Concurrency & stale-write cancellation

- Export reads `localStorage['ff-pro:v1']` before/after pausing store & sim mutations and executing a single `readonly` IDB transaction; if another tab mutated storage mid-export, export aborts rather than producing a mixed-time file.
- Restore blocks if `getStoreConflict()` is set or another tab holds an unexpired `ff-pro:restore-lock:v1` lease (`60 s` TTL).
- Before staging, restore calls `simWorkerGeneration.invalidateAll()`, `cancelPendingStorePersist()`, and `cancelPendingPlanSaves()` (bumping `queueGeneration` so any in-flight autosave ignores its completion after restore). After verified commit, `AppShell` clears TanStack Query (`queryClient.clear()`) and reloads so editor history and hooks reinitialize cleanly.

## Acceptance matrix (synthetic/fault tests only — not scientific accuracy evidence)

| ID | Check | Status | Evidence |
|---|---|---|---|
| B-01 | Personal garden + custom crop + edited sample round trip & semantic equality | PASS (unit + Playwright; PR CI pending) | `src/lib/workspaceBackup.test.ts`, `tests/beta-qualification.spec.ts` |
| B-02 | Nine worlds, all 5 IDB stores, non-`id` keys, provenance, unknown required store fail-closed | PASS (unit) | `src/lib/workspaceBackup.test.ts` |
| B-03 | Failed persistence + pending BETA-01 plan & BETA-02C sim snapshot + incomplete async run | PASS (unit) | `src/lib/workspaceBackup.test.ts` |
| B-04 | Invalid JSON, missing refs, duplicates, NaN-equivalent, future version, over-limit | PASS (unit + Playwright; PR CI pending) | `src/lib/workspaceBackup.test.ts`, `tests/beta-qualification.spec.ts` |
| B-05 | Cancel preview leaves memory/storage/pending save untouched | PASS (unit + Playwright; PR CI pending) | `previewWorkspaceBackup` zero-mutation test + `WorkspaceRestoreDialog` + `tests/beta-qualification.spec.ts` |
| B-06 | Pre-stage denial, IDB tx abort, `localStorage` commit failure rollback | PASS (unit) | `src/lib/workspaceBackup.test.ts` |
| B-07 | Reopen recovery at `staging`, `idb-committed`, and `local-committed` boundaries | PASS (unit) | `src/lib/workspaceBackup.test.ts` |
| B-08 | Legacy-local runs, IDB runs, identical overlap, conflicting copies + raw recovery | PASS (unit) | `src/lib/workspaceBackup.test.ts` |
| B-09 | Other-tab conflict & active foreign restore lock block restore while export remains available | PASS (unit) | `src/lib/workspaceBackup.test.ts` |
| B-10 | Stale autosave timer, in-flight `planSaveQueue`, and stale `simWorkerGeneration` cannot resurrect old state | PASS (unit) | `src/lib/workspaceBackup.test.ts` |
