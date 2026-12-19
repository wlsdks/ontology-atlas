# Contract: a separator in the title bar (implementer)

## Restatement

Add a slash between the repository name and the page title in `src/title.mjs`, drawn like the folder
crumb's slash and hidden from screen readers, per `spec.md`.

## Done

| Criterion | Check | Who runs it |
|---|---|---|
| 1. Reads `<repo> / <title>`; no slash without a repository | `node --test`, reading the parts | implementer, code-reviewer |
| 2. Slash colour equals the folder crumb's slash | compare `titleBar(...)[1].color` with `crumb('a/b')[1].color` | qa-tester |
| 3. Only the slash is hidden from screen readers | `node --test` | implementer, code-reviewer |

## Amendments

- code-reviewer: criterion 1 also covers an empty repository name.
- qa-tester: criterion 2 is measured on the built parts, not read from the source.
