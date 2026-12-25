---
id: b429880a-c8ad-41db-9ecb-221aa21f71f2
date: 2026-12-25
category: Changed
---
On Linux, opening a repository that has no map yet no longer makes Atlas watch node_modules, .git and build output, so a build running beside it does not wake the app.
