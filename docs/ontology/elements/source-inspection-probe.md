---
uid: 8fd8d44a-64d6-483d-9fd2-a903db6352f4
slug: elements/source-inspection-probe
kind: element
title: Source inspection probe
display_en: Source inspection probe
display_ko: 소스 점검 프로브
domain: domains/code-evidence
path: src-tauri/crates/project-source/src/source_probe.rs
created_by: "agent:claude-code"
---

Takes the live reading of a bound code folder: what kind of source it is, which revision it sits at, whether it has uncommitted changes, and a fingerprint of its current contents.

## Includes
- Repository identity, revision, dirty flag, and a bounded file inventory.
- The fingerprint every later freshness comparison is made against.

## Excludes
- Judging whether the folder is the right one for a project.
- Changing anything in the folder it reads.

## Uncertainty
- Read from the header of `src-tauri/crates/project-source/src/source_probe.rs` on 2026-11-29: the app and the MCP server run this one probe, a repository answers from its index and its changes, and any other folder from one walk of sizes and times. The fingerprint's exact inputs were not traced, which matters here: measuring this repository twice a minute apart produced two different fingerprints, and what changed between them was not identified.