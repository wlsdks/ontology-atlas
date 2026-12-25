# Git workflow

> Auto-loaded.

## Commit messages

- The whole message is English: prefix, subject, and body.
- A conventional prefix with an optional `(scope)`; the prefix list lives in
  `.githooks/commit-msg-language.mjs`, which enforces it and the language.
- The body explains **why**; the diff already says what. Lines stay within 80
  characters.
- A commit that changes a file a map entry cites corrects that entry in the same
  commit, or carries `still true: <slug>` on a line of its own once you have read
  it. `.githooks/commit-msg-map.mjs` stops the commit and names the entries.
- Put no agent session link (`Claude-Session:`) in a commit or pull request.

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
  awaits its CI run and merges green; red, a conflict or a failed shared test
  returns. While `main` is red only its repair merges (`--repairs-main`).
  `pnpm pr:ci <number>` starts that run early. A release never holds it.
- Run `pr:land` and any long job in the background and go on, or end the turn:
  its exit is the signal. Until then do not read its log, `sleep`, or ask
  GitHub about it; each look re-reads the whole conversation.
- `pnpm pr:land` refuses a `feat:` pull request that adds no
  `docs/records/changes/` record (`pnpm record:new -- --kind=change`), unless
  its body has a `No change record: <why no user can notice it>` line.
- Never `gh pr merge` or `gh pr update-branch`; `block-manual-landing.sh`
  refuses them.
- Finished work goes at once: `pr:land` clears the branch it landed and its
  worktree; `pnpm worktrees:clean -- --apply` clears the rest.
- An integration branch's CI run is Checks; rendered slices attach their local
  spec runs.
- Title: a conventional prefix. Body: the template's parts; `Test plan` names the
  checks that passed. Attach dark-mode before/after screenshots of visual
  changes to the PR.

## Do not

- Do not bypass hooks with `--no-verify` or `core.hooksPath`. If a lane is wrong, repair it
  (`docs/DECISIONS.md` (96)).
