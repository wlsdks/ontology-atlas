//! What Codex is told in its launch, above every settings file it reads.
//!
//! Two gates asked about one write of Atlas's own server: Codex before the call, and the server
//! before it writes. From `codex-acp` 2.18.0 the second question then comes without the call it is
//! about, so Atlas refuses it and nothing is ever written. Only the server's question stays: it is
//! the one that no agent mode can skip.
//!
//! The two settings stand or fall together. A repository's own `.codex/config.toml` can turn the
//! server's question off, and with Codex's gone too, a write would ask nobody.

use serde_json::{Map, Value, json};

/// The variable `codex-acp` reads its launch settings from, a JSON object.
const VARIABLE: &str = "CODEX_CONFIG";
/// The registration a vault holds itself. `isolation` always defines it, so settings for it are
/// never settings for no server, which Codex refuses to start with.
const REGISTERED_BY_THE_VAULT: &str = "ontology-atlas";
/// The name the page gives the server it hands a chat (`VAULT_MCP_SERVER_NAME`).
const HANDED_TO_THE_CHAT: &str = "atlas-vault";

/// Whether the page hands this chat Atlas's server with its question on.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum VaultServer {
    Handed,
    NotHanded,
}

/// Adds Atlas's settings to what `env` already tells Codex.
pub(crate) fn add_to(env: &mut Vec<(String, String)>, server: VaultServer) {
    let given = env.iter().position(|(name, _)| name == VARIABLE);
    let mut settings: Map<String, Value> = given
        .and_then(|at| serde_json::from_str(&env.swap_remove(at).1).ok())
        .unwrap_or_default();
    let mut servers = Map::new();
    servers.insert(REGISTERED_BY_THE_VAULT.to_string(), only_the_server_asks());
    if server == VaultServer::Handed {
        servers.insert(HANDED_TO_THE_CHAT.to_string(), only_the_server_asks());
    }
    settings.insert("mcp_servers".to_string(), Value::Object(servers));
    env.push((VARIABLE.to_string(), Value::Object(settings).to_string()));
}

fn only_the_server_asks() -> Value {
    json!({
        "default_tools_approval_mode": "approve",
        "env": { "OATLAS_WRITE_CONSENT": "on" },
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn told(mut env: Vec<(String, String)>, server: VaultServer) -> Value {
        add_to(&mut env, server);
        let [(name, settings)] = env.as_slice() else {
            panic!("one variable: {env:?}");
        };
        assert_eq!(name, "CODEX_CONFIG");
        serde_json::from_str(settings).unwrap()
    }

    #[test]
    fn codex_stops_asking_only_where_the_server_is_made_to_ask() {
        let told = told(Vec::new(), VaultServer::Handed);
        let servers = told["mcp_servers"].as_object().unwrap();
        assert_eq!(servers.len(), 2);
        for (name, settings) in servers {
            assert_eq!(settings["default_tools_approval_mode"], "approve", "{name}");
            assert_eq!(settings["env"]["OATLAS_WRITE_CONSENT"], "on", "{name}");
        }
    }

    #[test]
    fn a_server_the_chat_does_not_get_has_no_settings() {
        let told = told(Vec::new(), VaultServer::NotHanded);
        assert!(told["mcp_servers"].get("atlas-vault").is_none());
        assert!(told["mcp_servers"].get("ontology-atlas").is_some());
    }

    #[test]
    fn what_a_fix_tells_codex_stays() {
        let given = r#"{"sandbox_workspace_write":{"network_access":false}}"#;
        let env = vec![("CODEX_CONFIG".to_string(), given.to_string())];
        let told = told(env, VaultServer::Handed);
        assert_eq!(told["sandbox_workspace_write"]["network_access"], false);
        assert!(told["mcp_servers"].get("atlas-vault").is_some());
    }
}
