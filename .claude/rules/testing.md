---
paths:
  - "**/*.test.ts"
  - "**/*.test.tsx"
  - "**/*.test.mjs"
  - "**/*.spec.ts"
  - "tests/**"
  - "vitest.config.ts"
  - "vitest.setup.ts"
  - "playwright.config.ts"
---

# Testing and verification

`AGENTS.md` owns which checks to run (`pnpm checks:changed` lists the
candidates). This file owns escalation and test shape.

## Priority

1. Pure logic in `shared/lib` and `entities/*/model`, deepest.
2. Interaction flows in `features/*/model`.
3. Only the important interactions of composite `widgets/` and `views/`.
4. A small set of e2e journeys and regression barriers.

A rendered (jsdom) test is the exception, kept for a promise a silent
regression would break and nothing else catches: what is written to disk,
approval, undo and write review, a permission or security boundary, what
leaves the computer, a keyboard, focus or accessibility contract, a named
regression. Never write one for wiring, copy, class names, markup or a prop
passed through; move logic out of the component and test it in node. A jsdom
file costs its page and its imports before its first test.

## Commands

```bash
pnpm checks:changed -- <path...>     # focused checks for a planned file set
pnpm test src/path/to/file.test.ts   # one file
pnpm test:run -t "specific case"     # one test block
pnpm build:unless-built && PLAYWRIGHT_STATIC=1 pnpm exec playwright test <spec>   # e2e as CI runs it
```

Only a change of the website runs browser specs before its merge (the website's own); the suite
runs on Linux nightly, after an integration branch and at release. A rendered
change runs the specs `checks:changed` maps, locally, before its pull request.
Press keys as `ControlOrMeta` or through `tests/e2e/system-keys.ts`, never `Meta`.

Without `PLAYWRIGHT_STATIC=1` the config starts `pnpm dev`, which renders
differently from the built folders. They serve on 3110 (the app) and 3111 (the
website), or on a free pair when another checkout holds those, and never reuse
a running server; `checks:changed` runs three or more
specs that way, since one build is paid once for all of them.
`build:unless-built` skips the build when `out/` was built from the same inputs, so
editing only a spec reruns it without rebuilding. Reproduce
a red e2e in the CI mode before calling CI wrong or flaky; then check for a
stale server with `lsof -iTCP:<port>`. Run Playwright in the foreground, let it start its own
server, and give parallel work its own port through `PLAYWRIGHT_BASE_URL`.

A Vitest or `node --test` file a pull request adds or edits runs three times at
once in CI, with no retry, and one red pass is red. `pnpm tests:repeat-changed`
runs the same here; a new file's tests also run in mixed orders, so none may
need its neighbour first.

## The timing rule

No test asserts a wall-clock number it did not measure, and no test waits by
sleeping.

| Shape | Allowed | Form |
|---|---|---|
| Work count | yes, first for any perf guard | count the calls, visits or reads the regression multiplies; plant it red once; model: `full-detail-groups.perf.test.ts` |
| Condition wait | yes, the default wait | `waitFor`, `findBy*`, `expect.poll`, `page.waitForFunction` |
| Relative in one run | only with no count (regex backtracking, work the code's own structures hide) | both sides in one process, the ratio asserted, each side `startWorkClock()` (`tests/helpers/work-clock.ts`); model: `project-lead.perf.test.ts` |
| Product budget with headroom | only for a budget a spec, decision or frame rate sets | as above, the measured value printed, the bound 5x or more, the measurement and date commented |
| Absolute wall clock or fixed sleep | no | an unmeasured `toBeLessThan(n)`, `waitForTimeout(n)`, or `setTimeout` used as a wait |

- `testTimeout` (30 s) and `asyncUtilTimeout` (15 s) are hang detectors, not
  budgets. Do not narrow them per call (`{ timeout: n }`) or per lane.
- A unit test finishes alone in well under a second or two and asserts no wall
  time; a slower one is a test-shape defect, never a reason for a longer limit:
  shrink its fixture, share its setup, fake its clock or count its work.
  `unit-test-load-safety.contract.test.ts` refuses elapsed wall time, real
  sleeps and new per-case limits outside the perf project.
- A test asks Git for the repository's files (`repositoryFiles` in
  `tests/helpers/repository-files.ts`). It never walks the root, `mcp` or
  `src-tauri`, which also hold installed packages and build output; the same
  contract refuses that.
- Wait for the state the screen shows (for example `data-dock-state`), not past
  a constant. Prove an order by observing it, not by sleeping first.
- `*.perf.test.*` runs only in the Vitest `perf` project, in CI or when a command
  names the file or the project (`pnpm test:perf`,
  `fileParallelism: false`), never in the pre-push hook or a sharded sweep.
- In e2e, settle conditions live in `tests/e2e/settle.ts`: canvas stillness from
  the `?e2e=1` probe, DOM reveals from `Element.getAnimations()`. A remaining
  sleep states in place why it is a measurement window; `pnpm e2e:sleeps:check`
  refuses a new one without `// measurement window:`. Prove that something does
  not happen on the page's clock: `page.clock.install()` before the first `goto`,
  then `page.clock.runFor(ms)`; model: `docs-rename-address.spec.ts`.
- Compare canvas pixels inside the page and return one number: a 5-million
  value `getImageData` array through `page.evaluate` costs 12 s per call.

## What to test

- Behaviour features and regression fixes: write the failing test first, make
  the narrowest scope green, then refactor. A regression fix ships with a test
  that detects that regression.
- For a feature from a spec, those first tests are its acceptance criteria, each
  as what a person does and then sees.
- A feature behind a build switch: from its first pull request, run the tests of
  what it replaces with the switch on as well as off. Otherwise they keep
  proving the old path, and all break on the day the switch goes.
- A stand-in replaces what lies outside the page (the command Rust answers, the
  clock, the network), not an inner function on the way there: a test that names
  the inner function breaks when the path changes and the behaviour does not.
- When an interaction moves focus or inert state while it animates, also press
  the next key immediately, with normal motion, not only after the settled
  state or under reduced motion.
- Vitest runs in UTC everywhere (`vitest.config.ts`). A time shown in another
  zone is built with `Date.UTC` and formatted with an explicit `timeZone`; a
  test that moves the zone itself is a forked file.
- Prose, mechanical edits and isolated visual tweaks need no new test. Never
  write a test that duplicates the implementation or pins prose.
- Update an e2e baseline only for an intentional rendered change.
- Deleting a screen or renderer deletes its e2e specs in the same PR.

## Cadence

Check in two speeds. While editing, run only what answers in seconds: the
touched file's tests, `tsc` on its project, `cargo check -p <crate>` in a heavy
slot (`docs/DEVELOPMENT-CHECKS.md`) and that crate's tests. Run the slow checks once, after a slice's edits are done:
browser specs, release builds, the app rebuild and
motion recordings. When one fails, fix it and rerun that check alone, not the
batch. The integration tree and CI run the browser suite again, so a slice runs
its mapped specs once. Unit tests further than the nearest ones to the change, and
untouched crates and app modules, are CI's: never run them "to be sure".

## Escalation

Start from `checks:changed` and any sibling test. Escalate only when the change
reaches the named risk:

- `pnpm typecheck`: shared types, public interfaces, route seams,
  TypeScript configuration, or a cross-cutting refactor.
- `pnpm lint`: ESLint configuration, import direction, structural moves, or
  anything a lint rule governs.
- `pnpm test:run`: shared primitives, global providers, test configuration, or
  a broad change without a direct test.
- `pnpm exec playwright test <spec>`: routes, navigation, browser workflows, or
  visible interaction; the whole suite only when several routes changed.
- `pnpm build` and desktop packaging checks: bundler and prerender
  configuration, bundles, release or download paths, or macOS packaging.

The final report names what ran and why that scope was enough.

Keep measurements, captures and probe scripts in the session scratchpad, never
in the repository or `~/scratch`; a probe worth keeping becomes a `pnpm` script.

## Verify the app and the website separately

An app screen is only ever opened in the installed app or, in a test, in a
browser that installs the faked app runtime (`installDesktopRailRuntime`,
`tests/e2e/desktop-rail-arrival-harness.ts`); a plain browser reaches only the
website's pages and the app-only page. The measuring tools (`pnpm ui:look`,
`scripts/design/measure-*.mjs`, `scripts/perf/perf-node-drag.mjs`) open their
folder the same way, through `scripts/lib/desktop-app/open-folder-in-app.mjs`.

| Target | Accepted proof |
|---|---|
| Shared map, docs, library and project screens | A browser spec on the faked app runtime covers the shared bundle; recheck the installed app only when font rendering, scrolling or window chrome changed |
| Desktop-only keychain, Git, updater and absolute-path abilities | Installed-app evidence only |
| The website itself: the gateway and the download | `tests/e2e/web-surface-smoke.spec.ts` |

A desktop bridge change (`src/shared/lib/**/tauri-*.ts`, `src-tauri/**`) still runs
web smoke.

Test keyboard input in the installed app with Computer Use idle, sending keys
through `osascript` or JXA: a Computer Use session swallows Escape system-wide.
Before fixing a platform input bug, reproduce it once without the test tool.

## Cross-package contract tests

When the MCP server and the app must answer alike, run one table of inputs and
expected results through both: the table lives in
`tests/fixtures/<topic>-cases.mjs`, the runner in
`tests/contract/<topic>.contract.test.ts` (for example `parse-frontmatter`,
`validate-vault-document`). Codes and data structures must match; wording may
differ. Change the shared table only for an intentional change.

## Names, messages and necessity

- Test titles (`describe`, `it`, `test`, `test.step`) and assertion messages
  are English with no Hangul; Korean under test lives in the body or an
  `.each` table; a contract enforces this.
- A title names the behaviour and its condition, not the implementation:
  `rejects a slug with a path separator`, not `calls validateSlug`.
- One test per behaviour. Delete a test that asserts nothing, compares an
  imported constant with a literal, pins prose or source text, restates the
  implementation, or is contained in a stronger test of the same subject.
  Deleting a gate, a regression test a record names, or a cross-package table
  row follows `design-gates.md`, "Ratchets and removal".
- Renaming a title matched by a `--test-name-pattern` keeps the matched set
  identical, or changes the pattern in the same commit.
