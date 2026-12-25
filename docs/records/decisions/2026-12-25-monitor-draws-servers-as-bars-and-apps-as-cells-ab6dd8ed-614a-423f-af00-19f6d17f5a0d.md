---
id: ab6dd8ed-614a-423f-af00-19f6d17f5a0d
date: 2026-12-25
---
## 2026-12-25 — Monitor draws servers as bars and joins an app's ports in one cell, without large colour

**Why**: The owner found the list of ports disappointing: seventeen ports read as ten equal rows, each with a drawing of a socket, and the servers a person looks for stood among Notion and AirPlay. Shown bars in each session's colour, the owner said they do not care for many colours and asked whether colour separates anything here.
**Prior**: Overturns, in `05d8f261`, that a row is one process with all its ports, for apps and macOS only; a server's row still is one, or the group `f3b4bb8a` joins. Drops the count of programs that `f3b4bb8a` put on such a group. The read, its limits, the offer of a stop, its checks and its log stand.
**Decision**: A server, which is every port a session or an agent holds and what `isServer` in `port-lines.ts` says of the rest, is a bar of fixed height with its ports on a grey plate. Every other program is a small cell under "Apps and macOS": one cell for each name and holder, with all its ports and the oldest time. A cell never has a Stop, so joining processes changes nothing a yes signals. Colour stands on a session's numbered tile alone: size and place already tell a server from an app, and the tile is how the session looks on every tab. The bars form one body cut by thin lines, and the cells another, as the memory bar above them does: the owner found separate rounded cards at even gaps to look generated. The rows no longer shrink to end the list on the page; a longer list scrolls.
**Dissent**: Two processes of one app can no longer be told apart, nor how old the newer one is. With many servers the page scrolls sooner than before.
**Falsifier**: A person looks for a server among the cells or a Stop on one; two apps of one name turn out to be different programs that mattered; or the owner cannot tell whose a bar is without the colour.
**Owner**: Ontology Atlas owner for the look and the use of colour; the split between bar and cell is the lead's
