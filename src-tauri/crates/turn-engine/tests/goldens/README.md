# Goldens of the agent protocol

Each `.trace` is one conversation of the page's protocol client, line by line:

| Mark | The line is |
|---|---|
| `> ` | what Atlas sent |
| `< ` | what the agent sent, as it came; `{{x*3}}` stands for `xxx` |
| `= ` | what the page's client made of the agent's lines so far |

`tests/contract/agent-chat/agent-protocol-goldens.contract.test.ts` records them and fails when the
page's client no longer says or reads the same. `src/protocol/wire_tests.rs` holds the Rust types to
them. After a change of the page's client that is meant:

```
ATLAS_WRITE_GOLDENS=1 pnpm exec vitest run tests/contract/agent-chat/agent-protocol-goldens.contract.test.ts
```

## Where the agent's lines come from

No line here was captured from a running agent program; the repository holds no such capture.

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

The repository holds no source for a picture in a message or a `config_option_update`, so no golden
has one.

A capture of a real program goes in `programs/<program>-<version>.trace`, with only `> ` and `< `
lines and with home folders, names and keys taken out, and gets its line in the list of
`wire_tests.rs`.
