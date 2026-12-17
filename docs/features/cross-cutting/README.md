---
title: Cross-cutting UI
doc_type: index
status: current
area: design-system
---

# Cross-cutting UI

## 4. Cross-cutting UI

**feat/rail-rollout** collapsed the old 3-tier nav (`OperationsNav` top tabs +
`OntologySubNav` inline sub-tabs + `BottomTabBar`) into one persistent left
rail. The phone tab bar was later deleted with every app layout below 1024px
(`docs/records/decisions/2026-12-17-no-mobile-app-touch-cuts-11d68159-a1af-45bd-b56a-0cd0fdbbcfc1.md`).
`OperationsNav` and `OntologySubNav` are retired (deleted, not just unmounted).
