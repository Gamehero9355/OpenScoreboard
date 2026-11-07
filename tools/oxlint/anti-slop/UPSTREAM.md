# Vendored anti-slop Oxlint plugin

Vendored copy of the anti-slop Oxlint JS plugin, installed with the
`install-anti-slop` skill on **2026-11-06**.

## Source identity

- Source repository: **unknown**. The skill bundle records no upstream URL or
  commit, and none is recoverable from it. Do not guess one.
- Pristine snapshot: the skill bundle itself, specifically
  `assets/anti-slop/` inside the `install-anti-slop` skill installed at
  `C:\Users\Philipp\.agents\skills\install-anti-slop\`. That bundle is the
  recoverable base for future updates — re-copying it and diffing against this
  tree reconstructs the exact upstream bytes.
- Installed tree digest at install time: SHA-256 over the sorted
  `sha256sum` listing of all 38 files:
  `6b2fea11c5f0d97919c6c4792659041685d9d858de6b1029ef37bc580ef481d5`

## Installed paths

- Entry point registered in `.oxlintrc.json`: `./tools/oxlint/anti-slop/index.ts`
- Generic rules: `rules/*.ts` (18 rules), helpers in `shared/`
- Effect plugin (`effect/index.ts`): shipped with the bundle but **not
  registered** — this repository has no `effect` dependency, and the skill
  forbids enabling it for transitive lockfile presence only.
- Nested vendored dependency: `vendor/eslint-stylistic/` — see
  `vendor/eslint-stylistic/UPSTREAM.md` for its own provenance (ESLint
  Stylistic, commit `435c3ea0fd26a5fef9042c4b36b6e165fbbf8d08`). Its `LICENSE`
  must travel with every redistributed copy.

## Companion dependency

`@oxlint/plugins` is pinned **exactly** to `1.87.0` in `package.json`
(`--save-exact`, no range) to move together with `oxlint@^1.87.0`. The
plugin entry point imports `eslintCompatPlugin` from it. Bump both packages
in lockstep on future upgrades.

## Deviations from the snapshot

- None. All 38 files are a byte-identical copy of the skill bundle.
- The bundle contains no tests (`*.test.ts` referenced by
  `vendor/eslint-stylistic/UPSTREAM.md` are not part of the skill assets);
  verification therefore relies on running the linter over this repository
  and, on updates, on writing focused RuleTester cases per
  `references/update.md` in the skill.
- `tools/oxlint/anti-slop/**` is listed in `.oxlintrc.json` `ignorePatterns`
  so the linter does not lint its own plugin as application source.

## Updating

Route updates through the skill's update procedure
(`references/update.md`), not a blind re-copy: stage the incoming snapshot,
diff against this tree, and record adopted changes and deviations here.
