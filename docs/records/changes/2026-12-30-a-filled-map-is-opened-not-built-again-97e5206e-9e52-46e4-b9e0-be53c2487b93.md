---
id: 97e5206e-9e52-46e4-b9e0-be53c2487b93
date: 2026-12-30
category: Fixed
---
Making a new map from a code project that already keeps one in `atlas` or `docs/ontology` opens that map as it is. It used to send the agent the whole request for a first map, which could write the same concepts again.
