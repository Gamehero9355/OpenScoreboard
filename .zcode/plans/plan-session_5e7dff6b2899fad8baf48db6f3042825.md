Apply the audit fixes in four batches, each verified with `npm run check` (typecheck → lint → tests) before moving on.

**Batch 1 — real bugs**
1. `src/backend/network/hub.ts` `recordPinFailure`: keep a per-remote lockout/expiry count that survives the `failures` reset so the 2^over backoff actually grows (30s → 60s → … → 15min cap), matching the comment. Adjust/extend the PIN-throttle test if one exists; otherwise cover it in `tests/server.test.ts` style.
2. i18n: add proper catalogue keys (English source of truth + German translations) for the seven hardcoded toasts and use them:
   - `src/frontend/pages/SetupPage.tsx:1509, 1561-1565` (setup saved/updated)
   - `src/frontend/pages/TeamsPage.tsx:143, 165, 183, 192, 220` (team filed/saved/moved/removed/imported-count)

**Batch 2 — dead code removal (every item verified unused by grep; typecheck+tests confirm)**
- matchops.ts: `FIELD_IDS`, `getUpcomingMatches`, `getBracketMatches`, `freeFields`, `resetTimerForMatch`
- scoring.ts: `otherSide`, `otherSideOf`
- bracket.ts: `isByeSource`
- defaults.ts: `MAX_SCORE_EVENTS`
- resolve.ts: `clockText`, `bracketRoundCount`, the dead `finishedMatches` variable in `finaliseTournament`
- hub.ts: `fieldHolders()`; shared/types.ts: `presence` ServerMessage variant; live.ts: the `presence` client case
- errors.ts: `errorMessage`, `NO_BRACKET`; ids.ts: `clamp`, `nowMs`; state.ts: backend `formatClock`
- commands.ts: `ADMIN_COMMANDS`; protocol.ts: `asMatchState`; types.ts: `DRAW_REGISTERED`, `SETTINGS_UPDATED`
- useI18n.ts: `translateFor`; frontend util.ts: `hashPicker`
- demo.ts: the `export { addParticipant, generateBracketForTournament }` re-export
- commands.ts + dispatch.ts: remove the `system.demoProgress` command (no client sends it); keep `device.identify` (used by scripts/smoke-radball10.mjs)
- Decide-and-delete: `assertFieldScope` in state.ts is only exercised by tests — remove it together with its `tests/concurrency.test.ts` usages (dispatch's `assertOperatorField` is the real enforcement) OR wire it into engine mutators; removal is the smaller, safer change and matches current behaviour.

**Batch 3 — stale files & hardening**
- Delete `seed.mjs` (speaks the obsolete `command/result/welcome` protocol — cannot work) and `shot.cjs` (personal-path puppeteer throwaway); both unreferenced.
- electron/main.js: replace the `startsWith('http://127.0.0.1')` / `startsWith(baseUrl)` checks with `new URL(url).origin` comparisons.
- index.ts `scheduleBackups`: re-schedule when `autoBackupIntervalMin` changes (e.g. check inside the tick and restart the timer when the persisted value differs, or subscribe to settings changes).
- index.ts: remove the self-assignment `onSettingsChanged` handler (deps field becomes optional/unused) — port changes already take effect on restart.
- hub.ts: base the PIN gate solely on `access.requiresPin()` (as today) and stop pretending `requireOperatorPin` is authoritative — drop the direct-patch footgun by removing `requireOperatorPin` from the settings.update allow-list (it is derived from the PIN), or document it as UI-only.
- index.ts `close()`: remove the SIGINT/SIGTERM/beforeExit/uncaughtException/unhandledRejection listeners registered by `startServer` so repeated test servers don't accumulate process listeners.
- commands.ts `field.claim`: stop validating the `label` field dispatch drops (or pass it through as the claim label).

**Batch 4 — docs & nits**
- docs/LINTING.md: fix the stale closing section (`noUncheckedIndexedAccess` IS set in tsconfig.server.json; only tsconfig.json lacks it).
- Consolidate the three `ordinal()` copies into `shared/matchUtils.ts` (state.ts and radball10.ts import it).
- store.ts: add the missing comment on `restore()`/`clear()` explaining why whole-object replacement is acceptable there; fix the column-0 indentation in SetupPage.tsx (1488/1509/1524/1556), the `clientDir` indent in http/server.ts, and the brace-line comment in shared/types.ts.
- Add a brief comment on the direct `store.state.settings` writes in `startServer` (pre-subscription, safe).

Validation after each batch and at the end: `npm run check`, then `npm run build`. No behaviour changes beyond the PIN backoff and toast language; no new dependencies; keep server code CommonJS and tests DOM-free.