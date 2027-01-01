---
id: f01d0b7a-9b69-4f4f-ac73-1f15fdf53295
date: 2027-01-01
---
## 2027-01-01 — Code without a map opens on Work, and the map is offered from the Map

**Why**: a developer's first day was walked in v2.23.0. Choosing a repository asked about an `atlas/` folder, and refusing opened a screen whose one press builds a map; Work, what they came for, stood behind both. The owner asked for this change that day.
**Prior**: overturns, for a folder picked to open, `0688d1ee`, which opened nothing until that question was answered; its aim stays, as Atlas's own presses still ask for `<project>/atlas`. Overturns `60ad6716` in one point: on a first run New no longer stands above Open. Keeps `7645e295`, `cd8901ca` and `c0c4c235`: a map under another name is still asked about first.
**Decision**: (1) Code without a map opens as it is, writes nothing, and `/` shows Work; who goes to the Map from there stays on it. (2) Every press that begins a map from the Map asks for `<project>/atlas` first; only where other files hold that name is the map made in the folder itself. (3) On a first run "Open a repository or folder…" leads and says that opening creates nothing. (4) The Code card's question offers to open the folder as it is.
**Dissent**: the map sets Atlas apart, and who lands in Work may never see it; proposing one after a first task is not built. Who asks an agent for a map in the conversation can still have it written among the code, and more folders now open in that state.
**Falsifier**: in the next first-day walk a person looks for where to begin; a map made by Atlas's own press stands among the code; or by 2027-02-01 somebody who used Work for a week did not know a repository can have a map.
**Owner**: Stark
