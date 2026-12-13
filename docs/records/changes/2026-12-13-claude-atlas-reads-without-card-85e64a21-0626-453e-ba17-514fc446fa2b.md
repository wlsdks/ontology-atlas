---
id: 85e64a21-0626-453e-ba17-514fc446fa2b
date: 2026-12-13
category: Fixed
---
With the current Claude connector, every Atlas tool call in an agent conversation stopped at a card saying it wanted to reach outside the folder, reads included, and an automation that uses Claude had its Atlas calls refused. Atlas now reads the tool's own name from the request: its reads pass, its writes follow the folder's write setting with undo, and each step in the conversation reads in words again instead of the server's tool name.
