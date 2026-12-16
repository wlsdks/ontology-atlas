---
id: 2713ffe8-8296-4ece-a4db-de9cbea70121
date: 2026-12-16
category: Fixed
---
Edits your coding agent makes through the Atlas MCP server now do what they say: a nested frontmatter value the vault could not read back is refused, an edit touches only top-level keys, a delete or merge hands back the whole removed text, an edit that changes nothing leaves the file untouched, and a relation's reason longer than 300 characters is refused.
