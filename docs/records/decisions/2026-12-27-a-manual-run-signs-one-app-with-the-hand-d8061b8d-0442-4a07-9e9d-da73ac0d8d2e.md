---
id: d8061b8d-0442-4a07-9e9d-da73ac0d8d2e
date: 2026-12-27
---
## 2026-12-27 — A manual run on main signs one app with the hand and may make its profile

**Why**: the Developer ID certificate lies in this repository's secrets alone, so no Mac can sign an Atlas with the hand for the one real trial, and its provisioning profile does not exist yet.
**Prior**: narrows 2026-08-17 (65), whose falsifier reopens it once a workflow other than the release reads the certificate; its scopes stand. Serves `40771278-8655-45f3-b560-d02b04eb88f3`.
**Decision**: `hand-trial.yml` starts by hand on `main` alone and publishes nothing. A job with the App Store Connect key runs one script without an install: it takes, or makes, the App ID and the profile "Atlas Hand", never deletes or changes anything at Apple, and never makes or revokes a certificate. The build holds no secret. The signing job reads the certificate, installs nothing and uses the release's own scripts. The repository is public, so the signed app is uploaded only encrypted, for one day, for a certificate whose private key only the person who starts the run holds; it is checked before anything is made at Apple. The app is not notarized: a download by `gh` carries no quarantine mark, and macOS stops a copy that does. The updater key is not read.
**Dissent**: a second reader of the certificate widens what a bad commit on `main` can reach, and the key could do more at Apple than this script asks of it.
**Falsifier**: the run starts on another branch or by another event, a token or key shows in its log, it changes something at Apple beyond that App ID and profile, or anyone but that person can open its signed app.
**Owner**: the owner allowed Atlas's agents to make the profile, 2026-12-27; the lead's brief
