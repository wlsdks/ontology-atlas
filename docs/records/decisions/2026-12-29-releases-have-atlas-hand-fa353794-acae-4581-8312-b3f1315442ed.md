---
id: fa353794-acae-4581-8312-b3f1315442ed
date: 2026-12-29
---
## 2026-12-29 — Releases have Atlas Hand, without a provisioning profile

**Why**: the owner installed 2.19.0, asked why the hand is not in it and wants it given at once. Apple let the release's key read but not make the App ID (403, run 52086837301), so the profile that `40771278` requires needs a visit to Apple's site by hand; the owner, told of it and of the risk below, pointed at Orca. Orca's helper on the same Mac works with macOS's permission alone: it holds no profile, and its command and guide name no question for each app.
**Prior**: overturns points 4 and 5 of `40771278-8655-45f3-b560-d02b04eb88f3` for releases (a workflow's build without the entitlement offered no hand) and the release half of its first falsifier; its points 1 to 3 and 6 stand where a profile is named. `965e1e0e`, `44b705f2` and `be40f8a7` stand. Narrows `d8061b8d`: the trial asks Apple for a profile only when told to.
**Decision**: `build-release-files.yml` builds the macOS app with `ATLAS_MAC_HAND=1`. Without a profile the picks lie in the login keychain and Off in its file; with one named both lie in the data protection keychain. The question for each app, the shut list, the check of each app's signature, the turn, Stop, Off and the record are the same in both. Point 7 stands: a release that gets a profile starts without the older picks, and no release goes back from a profile to none, since the old item would count again. The first release with it is published only after one app signed by the trial was used on the owner's Mac.
**Dissent**: an agent's own shell can write itself a pick, or the yes for every app, and can lift Off for the next start; with the permission for the whole Mac, mail and bank apps are then reachable unasked. The lead recommended the profile for this reason.
**Falsifier**: a pick or an Off in a released Atlas is found changed by anything but a press of the person; macOS asks the person for the keychain as Atlas starts; or an Apple profile exists, and releases still go without it.
**Owner**: the repository owner, 2026-12-29
