---
id: d2e9d0a7-e082-479f-9611-72dbcdb0dd2e
date: 2026-12-24
category: Fixed
---
When an agent takes a question back, its card closes and says so; before, the card stayed, and pressing Allow recorded a permission the agent never used. When you stop an agent right after allowing a write, the chat says that the file may have been written, and Undo still offers it. "Ask before every write" now also holds the mode of the agent itself: a mode that may write without asking is not offered, and Atlas moves the agent out of one. If the agent does not move within 5 seconds, or leaves the asking mode again, Atlas stops it and says that files may have been written without asking you. With the setting off, the chat says each time the agent changes its mode by itself. A conversation you open again is put back in the mode you last saw or chose before your message goes out; if the agent does not take it, nothing is sent.
