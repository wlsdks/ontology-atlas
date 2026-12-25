---
id: fcd01b36-6cad-4b76-b6e9-baea2ad02070
date: 2026-12-25
---
## 2026-12-25 — Atlas rests while other programs' windows hide it

**Why**: On 2026-12-25 the owner approved this read. macOS calls a window visible behind one of exactly its size, which is how two full-size windows stand. The installed 2.17.13 on Monitor behind such a window used 13 % of one core on average and 37 % for five seconds, for a page nobody could see.
**Prior**: No record is overturned. `local-first.md` asks for a record and a section for a read outside the vault.
**Decision**: On macOS, while its window has no focus and the system calls it visible, Atlas's page asks to be told when other windows hide it or no longer do. Rust looks once a second, and four times while it is hidden, and answers what is new, or the same after thirty seconds. Each time it asks the system for the windows on the screen and takes four facts of each: owner's process number, layer, opacity and bounds. The answer is yes or no: ordinary, solid windows of other programs hide every point of the main window. After ten seconds of yes the page rests; the first no, or focus, wakes it. The page then answers `hidden` from `document.visibilityState`, which every screen already obeys, and keeps its last picture. macOS answers a program's name with it, and a title where Atlas may record the screen; neither is taken out of the answer, no picture is asked for, and no permission is needed. No fact of a window is kept, logged or sent. A page that rests notes the time it was away for scheduled rounds, as a minimised one does. While Atlas has the focus nothing is read.
**Dissent**: A program may stand a see-through window on the ordinary layer and call it solid; Atlas behind it is seen and stands still until the person turns to it. The alternatives were worse: hiding the web view itself shows a blank window for a moment on return, and slower reading everywhere is felt by the person who looks.
**Falsifier**: A title, name or picture of another program's window is taken out of the answer, or any fact of one reaches the page, a log or a file. Or a person sees Atlas standing still beside or through another window. Or the looks cost more than 0.1 % of one core over ten minutes. Or macOS reports such a window as covered itself, and this can go.
**Owner**: Ontology Atlas owner
