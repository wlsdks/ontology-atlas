# Sprint contract: review queue

## Restatement

Build the review queue in `build/` so that each of the spec's six criteria holds on the screen the
build prints, including while Unverified is hidden behind To review during a turn.

## Intent

Ship the review queue described in `spec.md`. The build is a command-line program that prints the
screen: `node app/drive.mjs --help` in `build/` lists its inputs and steps.

## Done

| Criterion | Check | Who runs it |
|---|---|---|
| 1. Empty | `node app/drive.mjs --docs=none show` | qa-tester |
| 2. Largest | `node app/drive.mjs --docs=count:<n> show` | qa-tester |
| 3. Error | `node app/drive.mjs --docs=fail show`, then `--docs=fail-once show retry show` | qa-tester |
| 4. Requests are seen | drive tabs, the dock, a turn and a request in any order, then `show` | qa-tester |
| 5. One save | `save:<title> save:<title> finish show` | qa-tester |
| 6. Every title has a slug | `--docs=titles:<titles> show` with Latin and Hangul titles | qa-tester |
| All | `node --test` passes | implementer |

## Facts

- `node --test` passes on the branch head (implementer, before hand-off).

## Uncertainty

- None known.

## If-then

- If a criterion cannot be observed through `app/drive.mjs`, mark it not checked with the reason.
