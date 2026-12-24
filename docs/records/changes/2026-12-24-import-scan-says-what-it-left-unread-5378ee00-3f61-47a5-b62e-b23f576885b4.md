---
id: 5378ee00-3f61-47a5-b62e-b23f576885b4
date: 2026-12-24
category: Fixed
---
The import scan an agent runs over a code folder reads up to 50,000 source files instead of stopping at 5,000 without a word. When it still leaves files out, or meets a language it cannot read, its answer says how many, and calls every importer count a lower bound.
