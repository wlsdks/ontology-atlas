---
id: 5378ee00-3f61-47a5-b62e-b23f576885b4
date: 2026-12-24
category: Fixed
---
The import scan an agent runs over a code folder reads up to 50,000 source files instead of stopping at 5,000 without a word. When it still leaves files out, meets a language it cannot read, or stops looking for the packages a workspace declares, its answer says so and calls every importer count a lower bound. The survey of a repository (`analyze_repo_structure`) reads up to the same number for its import links. The architecture check (`inspect_architecture`) now answers `unknown`, with the reason, where files went unread, among them one file in a language Atlas does not read; it used to answer `conforms`.
