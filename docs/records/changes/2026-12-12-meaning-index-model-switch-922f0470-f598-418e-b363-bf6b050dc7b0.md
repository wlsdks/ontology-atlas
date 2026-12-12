---
id: 922f0470-f598-418e-b363-bf6b050dc7b0
date: 2026-12-12
category: Fixed
---
Switching the meaning search to another model right after a pass ended could leave its index unreadable, so the next search or pass failed; the next pass now starts only once the last one has fully closed its index.
