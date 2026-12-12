---
id: de24b09f-eb79-44d6-81d3-3a925280f72b
date: 2026-12-12
---
## 2026-12-12 — A work body starts where its title starts: Agents and Git wear the page frame

**Why**: Owner, 2026-12-12, approving the wide-screen review: a screen must neither look bare nor pile into one corner, and lines must line up. At 1920 the title bar sits at x 232 on the `page` gutter while Agents (its own full-width frame) and Git (`--git-page-max` 1960) start their bodies at x 104, 128px left of the title; at 1440 all three meet at 104 only by chance.
**Prior**: Meets the falsifier of af74c097 (2026-10-21), a title apart from its column named wrong, and narrows its "the body keeps its own frame" for work bodies. Overturns the full-width frame of 54365be5 (2026-12-11) and keeps its three tabs. Keeps `PAGE_FRAME_FORM` for text and settings, `PAGE_STAGE_FILL` stages, and "column existence promises content existence" for Git.
**Decision**: A destination whose body is a work area (lists, columns, a list beside a detail) wears `PAGE_FRAME`, the bar's own frame: width min(content area − 80, 1520), so the title, the body's first line and both body edges share one left and one right x. Agents and Git adopt it; `--git-page-max` is retired and Git fits its columns inside that box. Above 1600px spare width becomes equal margins, never a band down one side. An empty work area draws a centred stage with its one way in, not a blank pane.
**Dissent**: At 2400 Agents and Git lose about 300px of width each, and Git's third column may come later than 1900.
**Falsifier**: At 1440, 1920 or 2560 a barred destination's body starts more than 2px from its title's x; or a person on a 2560 display asks for the lost width back.
**Owner**: Lead, under the owner's approval of 2026-12-12.
