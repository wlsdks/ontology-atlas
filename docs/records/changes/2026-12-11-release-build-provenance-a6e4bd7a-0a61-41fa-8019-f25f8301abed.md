---
id: a6e4bd7a-0a61-41fa-8019-f25f8301abed
date: 2026-12-11
category: Added
---
Each release's disk image, updater archive, Windows installer and MCP bundle carry a build provenance attestation: `gh attestation verify <file> --repo wlsdks/ontology-atlas` shows the release workflow run and commit that built the file, and fails for a file changed after the build.
