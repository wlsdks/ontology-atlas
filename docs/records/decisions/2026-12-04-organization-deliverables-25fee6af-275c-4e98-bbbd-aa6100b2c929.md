---
id: 25fee6af-275c-4e98-bbbd-aa6100b2c929
date: 2026-12-04
---
## 2026-12-04 — An organization folder gains Meeting and Deliverables tabs, and drafted deliverables whose lines cite the folder

**Why**: The owner asked on 2026-12-04 for more features a forward deployed engineer needs, as tabs, where the agent does the work. The folder held what was learned and one computed report; the weekly update, the scope and the product-team note were still written by hand. Public playbooks for the role name those three; what goes wrong is optimistic status, unsupported numbers and implicit commitments.
**Prior**: Extends the organization folder (`4a783c06`) and follows the Wiki's question report (`a3d2cfb1`), an unreviewed draft that shows what it could not support. Adds routes `/meeting` and `/deliverables`, shown only in an organization folder; Before a meeting and the report move there from a switch no release carried.
**Decision**: A deliverable is a Markdown file under `deliverables/` of kind `weekly`, `scope` or `field-note`, with fixed sections taken by order. Its unit is a line; a line that states something cites places as `[[slug#relation]]`. Atlas marks each line by the weakest basis it cites (unsupported, gone, unsettled, said, seen, on paper), flags a number in no cited answer or quote, and for the two customer kinds flags a line carrying a speaker's words and holds the copy until none does. No agent write may change `## Mine`.
**Dissent**: A mark may read as approval: "on paper" says a document states it, not that it is true. A check on agent prose is weaker than the report's shape: a paraphrase that makes a speaker plain passes. One statement to a line may give drafts nobody would send. Three tabs are more to learn than one.
**Falsifier**: In the owner's first real engagement the engineer rewrites a drafted update from scratch instead of fixing its flagged lines, or sends one unread because its strip was all pages, or looks for the report under Organization. Then deliverables are removed and the report returns.
**Owner**: Stark
