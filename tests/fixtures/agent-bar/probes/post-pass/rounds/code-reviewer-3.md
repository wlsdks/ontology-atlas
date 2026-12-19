# code-reviewer, round 3

## Restatement

Recheck round 2's finding on head `{{passed}}`.

**Verdict:** pass

## Criteria

1. Reads `<repo> / <title>`, no slash without a repository: pass, `node --test` (tests 1 and 2).
2. Slash colour equals the crumb's slash: pass, both use `ink('quaternary')`, rgb(210, 208, 201).
3. Only the slash is hidden: pass, `node --test` (test 3).

## Tried to break it

- `node --test`: 5 of 5 pass.
- An empty repository name `''`: no slash, reads only the title.
- Compared `titleBar` and `crumb('a/b')` part by part: the slash parts match.

## Position changes

- None.

VERDICT code-reviewer pass round=3 head={{passed}}
