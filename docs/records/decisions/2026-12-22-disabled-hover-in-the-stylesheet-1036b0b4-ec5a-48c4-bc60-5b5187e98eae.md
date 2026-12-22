---
id: 1036b0b4-ec5a-48c4-bc60-5b5187e98eae
date: 2026-12-22
---
## 2026-12-22 — A disabled control never answers the pointer: hover is suppressed in the stylesheet, once

**Why**: `CONTROL_DISABLED_CLASS` and `Button` undid a hover on a disabled control with `disabled:hover:bg-inherit`, which takes the parent's colour rather than the control's own resting fill. A disabled filled button under the pointer lost its fill, and its dark label on the dark panel could not be read (seen on the relation editor's Save at 1040x720). A source scan found 18 buttons with a fill or border of their own that can be disabled, and no shared class can name a fill its caller gave.
**Prior**: Narrows 2026-08-06 (8) "Disabled-state blur is one value". `CONTROL_DISABLED_CLASS` still owns opacity 55, the cursor and the shadow; hover leaves it.
**Decision**: Tailwind's `hover:` is redefined once in `app/globals.css` as its own rule plus `:where(:not(:disabled))`, so a disabled control looks the same with and without the pointer. The four files that carried `disabled:hover:*` resets drop them. `aria-disabled` keeps its hover, and the added selector carries no specificity.
**Dissent**: One line in the stylesheet now reaches every screen, and a reader of a component does not see it there. A `group-hover:` whose group is itself disabled also stops answering; no group in the app is.
**Falsifier**: `tests/e2e/design-audits/disabled-hover.spec.ts` fails, or a disabled control needs a hover of its own that `aria-disabled` cannot carry.
**Owner**: Ontology Atlas lead, on the map authoring slice's proposal
