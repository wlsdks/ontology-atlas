# Git workflow

> Auto-loaded.

## Commit messages

- The whole message is English: prefix, subject, and body.
- A conventional prefix with an optional `(scope)`; the prefix list lives in
  `.githooks/commit-msg-language.mjs`, which enforces it and the language.
- The body explains **why**; the diff already says what. Lines stay within 80
  characters.

## Branches

- Use `feat/...`, `fix/...`, `docs/...`, `chore/...`, or `refactor/...`.
- Never push directly to `main`; use a pull request.

## Commit scope

- Commit small, coherent units. Do not mix unrelated work, and separate a
  recurring-bug fix from a structural cleanup.
- Documentation merges first or in the same commit when a schema, route, or
  operating workflow changes:

| Code change | Documentation that must change with it |
|---|---|
| Add or remove a route | `docs/ARCHITECTURE.md` (canonical route list), its `docs/features/` file, and a `docs/records/decisions/` fragment (`decisions:check` enforces this) |
| Add a command or script | The command table in `docs/DEVELOPMENT-CHECKS.md` |
| Restructure architecture | `docs/ARCHITECTURE.md` and `AGENTS.md` |
| Add a design token | `docs/DESIGN-SYSTEM.md`, its `app/styles/` part (`@theme`: `tokens.css`), `cn.ts` |
| Add or rename an MCP tool | `mcp/README.md`, `docs/ontology/capabilities/mcp-tool-server.md`, and the vault README |
| Improve speed, memory, reliability or a way of working | Its file in `docs/improvements/` |
| Add a capability, domain, or element | `docs/ontology/<kind>s/<slug>.md` |

## Merging a pull request

- Open every pull request as a draft (`gh pr create --draft`); drafts run no CI.
- `pnpm pr:land <number>` is the only way to `main`: it marks a draft ready,
  awaits its CI run and merges green; red returns. A head behind `main` still
  merges directly when it shares no file with `main` and, on the trial merge,
  every contract and the tests reaching both sides pass; else it takes the train.
  `pnpm pr:ci <number>` starts that run early; `--plan <n...>` previews.
  Preserve original commits with merge commits; never squash or rebase during
  landing. It merges nothing while a release runs, and waits by itself.
- `pnpm pr:land` refuses a `feat:` pull request that adds no
  `docs/records/changes/` record (`pnpm record:new -- --kind=change`), unless
  its body has a `No change record: <why no user can notice it>` line.
- Never `gh pr merge` or `gh pr update-branch`; `block-manual-landing.sh`
  refuses them.
- Several branches merge through one integration branch (`/integrate`), each
  by `git merge --no-ff`; never squash, rebase or cherry-pick a component.
  Its CI run is Checks; rendered slices attach their local spec runs.
- Title: a conventional prefix. Body: the template's parts; `Test plan` names the
  checks that passed. Attach dark-mode before/after screenshots of visual
  changes to the PR; never commit them.

## Do not

- Do not bypass hooks with `--no-verify`. If a lane is wrong, repair the lane
  (`docs/DECISIONS.md` (96)).
- Run `git reset --hard` or `git push --force` only when the user asks, and
  never on `main`.
