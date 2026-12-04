---
id: 25fee6af-275c-4e98-bbbd-aa6100b2c929
date: 2026-12-04
---
## 2026-12-04 — An organization folder gains a Deliverables tab: drafted documents whose lines cite the folder

**Why**: The owner asked on 2026-12-04 for more tabs a forward deployed engineer needs, where the agent does the work. The folder held what was learned and one computed report; the scope and the note to the product team were still written by hand. Choosing and bounding the use case, and feeding the product, are the two jobs every one of twelve companies' postings for the role names.
**Prior**: Extends the organization folder (`4a783c06`) and follows the Wiki's question report (`a3d2cfb1`), an unreviewed draft that shows what it could not support. Adds the route `/deliverables`, shown only in an organization folder; the report moves there from a switch no release carried. Before a meeting stays a view: no account of the role names it as a job.
**Decision**: A deliverable is a Markdown file under `deliverables/` of kind `scope`, `field-note` or `weekly`, with fixed sections taken by order. Its unit is a line; a line that states something cites places as `[[slug#relation]]`. Atlas marks each line by the weakest basis it cites (unsupported, gone, unknown, unsettled, said, seen, on paper), a place with several standing answers reading as the weakest of them, flags a number found nowhere it cites, and for the two customer kinds flags a line carrying a speaker's words and holds the copy until none does. No agent write may change `## Mine`, carry a `kind` key, or, in a turn this tab starts, touch any path but `deliverables/<date>-<kind>[-<n>].md`; a file under `deliverables/` is never a map document, and the MCP tools refuse that folder in every vault.
**Dissent**: A mark may read as approval: "on paper" says a document states it, not that it is true. A check on agent prose is weaker than the report's shape: a paraphrase that reveals a speaker passes. One statement to a line may read stiffly. The weekly update rests on one company's postings.
**Falsifier**: In the owner's first real engagement the engineer rewrites a draft from scratch instead of fixing its flagged lines, or sends one unread because its strip was all pages, or looks for the report under Organization. Then deliverables go and the report returns.
**Owner**: Stark
