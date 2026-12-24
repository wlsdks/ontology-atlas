---
id: a717668a-6415-4c2c-a6bf-ca599964ea2d
date: 2026-12-25
category: Fixed
---
An automation that asks an agent no longer runs a second time because Atlas was closed, reloaded or moved to another folder in the middle of it. The run history says Atlas closed before the run finished, and **Run now** starts it again. An automation that came due while Atlas was closed waits for the sign-in check instead of ending with "No agent ready" and losing its day.
