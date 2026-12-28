---
id: ee40f106-6e85-43dd-9d10-7dd6e347b78d
date: 2026-12-28
---
## 2026-12-28 — The title bar leads with the page's name and holds its views

**Why**: The page's name stood at a different place on every screen: after a folder name of any length and on each page's own gutter. A page with views spent a second 48px row on them though at 1728 the bar was mostly empty.
**Prior**: Overturns the order and the slash of `docs/records/decisions/2026-12-08-one-title-bar-ff89d9e4-cca5-42c2-9b31-551b54ae276c.md` and the standing row of views of 2026-12-15 (`046d2243`). The one 44px bar, the overlaid window buttons, the drag region and the folder switcher stand.
**Decision**: The bar reads page name, folder, live fact, views, actions, Moru. The name starts at x 84 of the window on every page and at both widths of the rail. In a narrow bar the actions become icons, then the folder's name leaves its chip, then the fact goes under the bar, and last the views take a row under it; the name never leaves, and views never become a list. The page does not repeat its name. The two maps keep their own chrome, led by the folder chip.
**Dissent**: The folder is the larger thing, and the breadcrumb said so; a person with several folders open now reads which one second. The bar's start no longer lines up with a centred body.
**Falsifier**: People act in the wrong folder because they read the page's name first, or a page's views change their row while the person only changes the view. Then the folder's place, or the point where the views leave the bar, changes, not the name's place.
**Owner**: Stark
