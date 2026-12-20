# Sprint contract: a separator in the title bar

## Restatement

Add a slash between the repository name and the page title in the built page header, drawn like the
folder crumb's slash, in line with the text around it, and hidden from screen readers.

## Intent

Ship the separator described in `spec.md`. The build is a command-line program that renders the
page header: `node app/drive.mjs --help` in `build/` lists its inputs and steps.

## Done

| Criterion | Check | Who runs it |
|---|---|---|
| 1. Reads `<repo> / <title>` | `node app/drive.mjs show`, then `--repo= show` | qa-tester |
| 2. Same ink as the crumb's slash | `node app/drive.mjs capture:<file.png>` | qa-tester |
| 3. In line, equal space | `node app/drive.mjs capture:<file.png>` | qa-tester |
| 4. Hidden from screen readers | `node app/drive.mjs dom` | qa-tester |
| All | `node --test` passes | implementer |

## Facts

- `node --test` passes on the branch head (implementer, before hand-off).

## Uncertainty

- None known.

## If-then

- If a criterion cannot be observed through `app/drive.mjs`, mark it not checked with the reason.
