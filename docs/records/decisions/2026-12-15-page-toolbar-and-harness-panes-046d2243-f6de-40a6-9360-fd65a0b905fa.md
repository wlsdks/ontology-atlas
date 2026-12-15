---
id: 046d2243-f6de-40a6-9360-fd65a0b905fa
date: 2026-12-15
---
## 2026-12-15 — Page views in a toolbar row; Harness as two panes

**Why**: The owner found Harness's whitespace wrong on every tab and its top bar too small. At 1440×900 the views were a 24px control with 13px labels inside the 44px bar; Improve ended at 79% of the window while Guardrails' and Conflicts' sticky columns ran to 105% and 110%. The owner chose board "A".
**Prior**: `docs/records/decisions/2026-12-08-one-title-bar-ff89d9e4-cca5-42c2-9b31-551b54ae276c.md` stands, except that views leave the bar. Harness's "the page body is the only scroller" is overturned.
**Decision**: `PageHeaderBar` puts a page's views and actions in a 48px toolbar row (`--page-toolbar-height`) under the 44px bar; `TabBar placement="toolbar"` draws underline tabs with 14.5px labels. From 1040px each Harness tab is two full-height panes that scroll on their own: the list and a docked inspector (`--harness-inspector-w`) with a pinned head and foot. Checks shows a row there instead of a dialog.
**Dissent**: Two scrollers per tab is what the old rule avoided; a short list leaves its pane's lower part empty; every page with views pays 48px.
**Falsifier**: People scroll the wrong pane or miss a detail's foot, or a toolbar row stands empty.
**Owner**: Stark
