---
uid: 7ec556ec-768d-40c3-8147-19db4287a338
slug: capabilities/agent-connector-setup
kind: capability
title: Agent connector setup
display_en: Agent connector setup
display_ko: 에이전트 커넥터 설정
domain: domains/agent-access
elements: [elements/vault-connector-registry]
path: src-tauri/crates/vault-agent/src/agent_setup.rs
created_by: "agent:claude-code"
relation_notes: { elements/vault-connector-registry: "You asked for element nodes named by role under the capability that uses them; keeping the folder's connector list is this role.", capabilities/mcp-tool-server: "The configuration setup writes starts this server: `mcp_bundled_server` in src-tauri/crates/vault-agent/src/agent_setup.rs answers the absolute path of the server program inside the app, and the agent host launches it from there. The server is started by another program, so no import witnesses the relation." }
relates: [capabilities/mcp-tool-server]
---

Registers Atlas's MCP server with the agent hosts a person already uses, by writing the client configuration that names the server program inside the app.

## Includes
- The absolute path of the bundled server, and the reason when there is none (`mcp_bundled_server`, `src-tauri/crates/vault-agent/src/agent_setup.rs`).
- Writing the folder's host configuration from that path.

## Excludes
- Proving that the connection answers: the app starts no server to check one; the release scripts do that for the packaged program.
- Running the agent or supplying its model credentials.
- Registration from the website, which cannot know an absolute path.

## Uncertainty
- Read again on 2026-12-24 at `src-tauri/crates/vault-agent/src/agent_setup.rs` and its bridge. No host was configured, and which agent hosts are supported today was not enumerated.
