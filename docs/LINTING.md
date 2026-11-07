# Linting and formatting

## What runs

```bash
npm run lint        # oxlint, read-only
npm run lint:fix    # oxlint with autofix
npm run check       # typecheck + lint + tests  (what CI runs)
```

`oxlint` is used rather than ESLint because it is a single binary, needs no
config file to be useful, and runs in well under a second on this tree. It is
configured in `.oxlintrc.json`.

## The vendored anti-slop plugin

`tools/oxlint/anti-slop/` is a vendored oxlint JS plugin (see its
`UPSTREAM.md` for provenance) wired up through `jsPlugins` in
`.oxlintrc.json`. Its rules reject low-evidence patterns: unsound type casts
without a `// SAFETY: <invariant>` comment, runtime `typeof` narrowing, open
`unknown`-valued dictionaries, conditional empty-object spreads, filter+map
double passes, chained assertions. The boundaries they push code towards are
already part of the architecture:

- everything out of `JSON.parse` is a `JsonValue` (`src/shared/types.ts`) and
  gets decoded by named guards/decoders (`isString`, `asInt`, ...) instead of
  `typeof` probing or casting;
- `no-runtime-typeof` runs with its documented `allowInTypeGuards: true`
  option, so primitive `typeof` lives only inside type predicates (the rule's
  own sanctioned escape) — keep it that way;
- a composite value that a command validator built field by field may be read
  with the one documented `structured<T>` seam in `src/backend/network/dispatch.ts`;
  anything else is a cast that needs a real `SAFETY:` justification.

The plugin directory is lint-exempt (`ignorePatterns`), so on updates run the
changed rules against this tree explicitly rather than trusting the green lint
run. Do not weaken rule severity; a rule that structurally clashes with the
house style goes through the disabled-rules table below, with a reason.

## No formatter, on purpose

**Do not add Prettier (or any whole-file reformatter) to this project.**

Two tests read the *source text* rather than executing it, and both depend on
the current formatting:

- `tests/hooks.test.ts` — scans every `.tsx` in `pages/` and `components/` and
  relies on a component body being indented by two spaces (`/^ {2}\S/`). It
  exists to catch hooks after an early `return`. Reformat the tree and the
  scanner finds nothing, and the test passes **vacuously** instead of failing.
- `tests/routing.test.ts` — asserts on the exact dependency array of a `useMemo`
  in `App.tsx`, guarding a real staleness bug. A reflow breaks it for cosmetic
  reasons.

`.editorconfig` therefore pins the basics (indentation, line endings, trailing
newline) so that editors and Git do not introduce churn, and nothing more.

## Rules switched off, and why

Each of these disagrees with the established house style or the compiler
settings. They are disabled rather than "fixed", because fixing them would mean
changing correct code:

| Rule | Why it is off |
| --- | --- |
| `unicorn/no-array-sort`, `no-array-reverse` | The suggested `toSorted()` is ES2023 and `tsconfig.json` targets `ES2022`, so there is nothing to migrate to. Sorting a local array in place is deliberate throughout the engine. |
| `unicorn/no-useless-spread` | Fires on `[...arr]` used to iterate **while mutating** — see the loops in `tournament/resolve.ts` and `network/dispatch.ts`. Removing those spreads would introduce real bugs. |
| `eslint/no-shadow` | The Radball modules nest callbacks that legitimately reuse a `groupId`/`phaseId` name from the enclosing scope. |
| `unicorn/no-useless-fallback-in-spread` | `...(init?.headers ?? {})` in `frontend/lib/util.ts` needs the `??` to satisfy the type. |
| `consistent-function-scoping`, `prefer-set-has`, `prefer-add-event-listener`, `prefer-array-find`, `oxc/no-map-spread`, `prefer-string-starts-ends-with` | Stylistic; reflowing the code to satisfy them is exactly what the note above warns against. |
| `eslint/no-await-in-loop` | Ordering is load-bearing where it appears (backup rotation, sequential test setup). |
| `no-unused-vars` in `tests/` | Test fixtures legitimately name parameters for readability. |
| `no-console` | The server prints a deliberate startup banner and operator hints to the console. |

## What oxlint actually caught

Worth remembering, because these were real and are now covered by tests:

- `oxc/no-async-endpoint-handlers` on four Express routes. Express 4 does not
  catch a rejected promise from an async handler, so a failure inside one became
  an unhandled rejection instead of an error response. All async routes now go
  through the `asyncRoute` wrapper.
- `eslint/no-unsafe-optional-chaining` in a persistence test.
- `no-unreachable` — dead statements after a `throw`.

## What is still not covered

oxlint is not type-aware. `noUncheckedIndexedAccess` is enabled in
`tsconfig.server.json` (backend + shared), but not in `tsconfig.json`
(frontend + tests) — the frontend indexes records (`state.matches[id]`,
`settings.fieldNames[0]`) just as often, so turning it on there will surface a
real batch of latent `undefined` bugs. Budget the fallout before enabling it.