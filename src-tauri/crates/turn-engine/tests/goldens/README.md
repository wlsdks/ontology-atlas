# Goldens of the agent protocol

Each `.trace` here is one conversation of the page's protocol client, line by line; those of real
programs are in `programs/`:

| Mark | The line is |
|---|---|
| `> ` | what Atlas sent |
| `< ` | what the agent sent, as it came; `{{x*3}}` stands for `xxx` |
| `= ` | what the page's client made of the agent's lines so far |

`tests/contract/agent-chat/agent-protocol-goldens.contract.test.ts` records them and fails when the
page's client no longer says or reads the same. `wire_tests.rs` of `agent-protocol` holds the Rust
types to them, and `agent-programs/tests/questions.rs` how each program's questions are read. After a
change of the page's client that is meant:

```
ATLAS_WRITE_GOLDENS=1 pnpm exec vitest run tests/contract/agent-chat/agent-protocol-goldens.contract.test.ts
```

## Where the agent's lines come from

Only the lines in `programs/` came from a running agent program.

- `turn-*`: the stand-in agent of the Library's tests (`tests/helpers/library-bridge.ts`).
- `claude-history`: `tests/fixtures/acp-session-load.ts`, printed by the Claude adapter's own replay
  function from a made-up transcript.
- `codex-history`: the same file, written from what the Codex adapter's source builds.
- `permission-names`, `permission-correlated`: the requests of `acp-client.test.ts` and its MCP
  fixtures. `allowed` in a reading is an Allow the page gave without a card.
- `permission-programs`: the plan-exit options are those that
  `acp-permission-option-choice.contract.test.ts` read from the Claude adapter. The Codex calls are
  those of `permission-request.test.ts`; their options are made up, as the repository holds none.
- The others: scripts in the recording test.

The repository holds no source for a picture in a message, so no golden has one.

## Real programs

`programs/<program>-<version>/<case>.trace` holds only `> ` and `< ` lines, and each has its line in
`PROGRAMS` of `agent-protocol/src/test_goldens.rs`. `claude-agent-acp-0.119.2` was recorded on 2026-12-24 and
`codex-acp-2.18.0` on 2026-12-25, by a runner outside the app, in folders made for them. What the cases show is in
`docs/architecture/turn-engine.md`, section 2.6.

They are edited: account, quota and command-list lines, costs, usage limits, all models but two and
the filler that filled a pipe are left out, texts over 700 characters are cut and marked `[cut]`, and
ids, paths and dates are invented. Of a Codex answer told in small pieces, the first three and the last stay. `cancel-glued-to-a-broken-line` holds a line broken on purpose.

A new capture leaves out `auth/status_update`, `_auth/status_update` and `quota/status_update`, which
carry the account, and home folders, names and keys. This repository is public.
