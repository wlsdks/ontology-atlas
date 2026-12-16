---
id: 0a5e00a7-19d9-4a46-bd7c-13ce3c59c174
date: 2026-12-16
category: Fixed
---
A file whose frontmatter lists steps with their own title or kind lines, such as the organization automation templates, now shows its own title in Atlas and your coding agent's reads, not a step's; in a file whose frontmatter keys are all indented, a key after a block of indented values is no longer read as part of that block; and an edit of such a file changes the line Atlas reads. A key line indented under a key that already has its value, such as `  domain:` under `kind: capability`, is no longer read: Atlas reports the line, and moving it to the left margin brings it back.
