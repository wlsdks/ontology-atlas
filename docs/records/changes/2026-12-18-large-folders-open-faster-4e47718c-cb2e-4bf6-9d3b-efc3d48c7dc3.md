---
id: 4e47718c-cb2e-4bf6-9d3b-efc3d48c7dc3
date: 2026-12-18
category: Changed
---
In the Mac app, large folders open faster and use less memory. Rust now reads the folder and sends the map its notes, so a folder of 20,000 files shows its map in about 1.3 seconds the first time instead of 1.6. Reopening it takes about as long as before. Together, the app and its window hold about 50 MB less once the folder is open, and about 130 MB less at their busiest while it opens. The bundled example now opens from memory: nothing of it is written to your computer.
