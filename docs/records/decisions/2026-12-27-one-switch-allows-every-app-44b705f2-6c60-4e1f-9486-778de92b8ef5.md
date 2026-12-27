---
id: 44b705f2-6c60-4e1f-9486-778de92b8ef5
date: 2026-12-27
---
## 2026-12-27 — One switch lets agents use every app of the Mac that is not shut

**Why**: the owner wants one press that opens System Settings, one registration, and that it holds for every app. The page asked for a first pick before it showed that press, then for each app.
**Prior**: narrows point 2 of `df337e60-218c-472d-8158-bcbb9774c6b2` (only picked apps): that stays the default. Its shut list and the question between two apps (`965e1e0e-4e36-441a-9828-938d30dfc9fd`) stand.
**Decision**: "Allow every app" is off at first; only a person's press sets it, logged as its own act and kept beside the picks. On, an app needs no question. Shut apps and apps with no valid signature stay out; one of an unknown maker, one that can run commands and one replaced during a request are asked about, one at a time. Off again, only the picks stay. An unreadable word is off. The macOS step stands first on the page, with nothing picked.
**Dissent**: with one yes, words read in one app can lead an agent into any other that is not shut, mail and bank apps among them. The question between two apps comes before an act alone, so a look into a second app sends its text to the agent's maker unasked. A shut list never holds every dangerous app.
**Falsifier**: with it on, a shut app is read, or an app of an unknown maker or one that runs commands is used without a yes; anything but a person's press turns it on; or an agent acts in an app the request did not need because of words it read.
**Owner**: the repository owner's wish and the lead's brief, 2026-12-27
