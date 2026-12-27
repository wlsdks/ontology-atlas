//! Read-only discovery of MCP servers registered in Claude, project and Codex
//! configs. Only env and header key names leave, never values, which are tokens.
//! Unclassifiable Codex TOML entries are counted, not guessed, so no list is silently short.
#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]

pub mod codex_registrations;
mod codex_toml;
pub mod runtimes;
pub mod same_name;
pub mod secrets;

use std::collections::BTreeSet;
use std::path::{Path, PathBuf};

use serde::Serialize;
use serde_json::Value;

use codex_toml::collect_codex_servers;

/// Injected so tests judge without a real disk, as `machine_calls::program_search::Disk` does.
pub(crate) struct ConfigFs<'a> {
    pub read_text: &'a dyn Fn(&Path) -> Option<String>,
}

/// A reading of the disk; nothing attaches until the person turns it on.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscoveredConnector {
    /// Matches a `DiscoverySource::id`.
    pub source: String,
    /// Codex silently drops an ACP server whose name a config layer holds, so the
    /// screen warns on collisions.
    pub name: String,
    /// Reported verbatim; the TypeScript side decides what can attach.
    pub transport: String,
    pub command: Option<String>,
    pub args: Vec<String>,
    pub url: Option<String>,
    /// Names only, never values.
    pub env_keys: Vec<String>,
    /// Names only, never values.
    pub header_keys: Vec<String>,
    /// Those of both whose value goes to the keychain.
    pub secret_keys: Vec<String>,
}

/// Present even when empty, so "registered nothing" differs from "did not look".
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscoverySource {
    pub id: String,
    pub path: String,
    /// `read` · `missing` · `malformed`.
    pub status: String,
    pub unreadable: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectorDiscovery {
    pub connectors: Vec<DiscoveredConnector>,
    pub sources: Vec<DiscoverySource>,
}

/// Reported in this order.
const CLAUDE_USER: &str = "claude-user";
const CLAUDE_PROJECT: &str = "claude-project";
const VAULT_MCP_JSON: &str = "vault-mcp-json";
const CODEX_USER: &str = "codex-user";
const CURSOR_USER: &str = "cursor-user";

pub(crate) fn discover_with(
    home: Option<&Path>,
    vault: Option<&Path>,
    vault_mcp_json: Option<&Path>,
    fs: &ConfigFs<'_>,
) -> ConnectorDiscovery {
    let mut connectors: Vec<DiscoveredConnector> = Vec::new();
    let mut sources: Vec<DiscoverySource> = Vec::new();

    if let Some(home) = home {
        let claude_json = home.join(".claude.json");
        match (fs.read_text)(&claude_json) {
            None => sources.push(missing(CLAUDE_USER, &claude_json)),
            Some(text) => match serde_json::from_str::<Value>(&text) {
                Err(_) => sources.push(malformed(CLAUDE_USER, &claude_json)),
                Ok(root) => {
                    let user = collect_json_servers(root.get("mcpServers"), CLAUDE_USER);
                    sources.push(read(CLAUDE_USER, &claude_json, user.unreadable));
                    connectors.extend(user.connectors);

                    // Only the open folder's project block is read, or unrelated workplaces appear.
                    let project = vault
                        .and_then(|vault| project_servers(&root, vault))
                        .map(|node| collect_json_servers(Some(node), CLAUDE_PROJECT));
                    if let Some(project) = project {
                        sources.push(read(CLAUDE_PROJECT, &claude_json, project.unreadable));
                        connectors.extend(project.connectors);
                    }
                }
            },
        }
    }

    if let Some(vault) = vault {
        match vault_mcp_json {
            Some(mcp_json) => {
                read_json_file(mcp_json, VAULT_MCP_JSON, fs, &mut connectors, &mut sources);
            }
            None => sources.push(missing(VAULT_MCP_JSON, &vault.join(".mcp.json"))),
        }
    }

    if let Some(home) = home {
        let codex = home.join(".codex").join("config.toml");
        match (fs.read_text)(&codex) {
            None => sources.push(missing(CODEX_USER, &codex)),
            Some(text) => {
                let found = collect_codex_servers(&text);
                sources.push(read(CODEX_USER, &codex, found.unreadable));
                connectors.extend(found.connectors);
            }
        }

        let cursor = home.join(".cursor").join("mcp.json");
        read_json_file(&cursor, CURSOR_USER, fs, &mut connectors, &mut sources);
    }

    ConnectorDiscovery {
        connectors,
        sources,
    }
}

fn read_json_file(
    path: &Path,
    id: &str,
    fs: &ConfigFs<'_>,
    connectors: &mut Vec<DiscoveredConnector>,
    sources: &mut Vec<DiscoverySource>,
) {
    match (fs.read_text)(path) {
        None => sources.push(missing(id, path)),
        Some(text) => match serde_json::from_str::<Value>(&text) {
            Err(_) => sources.push(malformed(id, path)),
            Ok(root) => {
                let found = collect_json_servers(root.get("mcpServers"), id);
                sources.push(read(id, path, found.unreadable));
                connectors.extend(found.connectors);
            }
        },
    }
}

fn missing(id: &str, path: &Path) -> DiscoverySource {
    source(id, path, "missing", 0)
}

fn malformed(id: &str, path: &Path) -> DiscoverySource {
    source(id, path, "malformed", 0)
}

fn read(id: &str, path: &Path, unreadable: usize) -> DiscoverySource {
    source(id, path, "read", unreadable)
}

fn source(id: &str, path: &Path, status: &str, unreadable: usize) -> DiscoverySource {
    DiscoverySource {
        id: id.to_string(),
        path: path.to_string_lossy().to_string(),
        status: status.to_string(),
        unreadable,
    }
}

struct Found {
    connectors: Vec<DiscoveredConnector>,
    unreadable: usize,
}

/// Trailing separators are tolerated: picker paths and shell-written config differ.
fn project_servers<'a>(root: &'a Value, vault: &Path) -> Option<&'a Value> {
    let wanted = normalize_path(&vault.to_string_lossy());
    let projects = root.get("projects")?.as_object()?;
    projects
        .iter()
        .find(|(key, _)| normalize_path(key) == wanted)
        .and_then(|(_, node)| node.get("mcpServers"))
}

fn normalize_path(raw: &str) -> String {
    let unverbatim = raw
        .trim()
        .strip_prefix(r"\\?\UNC\")
        .map(|rest| format!(r"\\{rest}"))
        .or_else(|| raw.trim().strip_prefix(r"\\?\").map(str::to_string))
        .unwrap_or_else(|| raw.trim().to_string());
    let trimmed = unverbatim.trim_end_matches(['/', '\\']);
    if trimmed.is_empty() {
        unverbatim
    } else {
        trimmed.to_string()
    }
}

/// The shape Claude Code, Cursor and `.mcp.json` share.
fn collect_json_servers(node: Option<&Value>, source_id: &str) -> Found {
    let mut connectors = Vec::new();
    let mut unreadable = 0usize;
    let Some(map) = node.and_then(Value::as_object) else {
        return Found {
            connectors,
            unreadable,
        };
    };
    for (name, entry) in map {
        let Some(entry) = entry.as_object() else {
            unreadable += 1;
            continue;
        };
        let command = entry.get("command").and_then(Value::as_str);
        let url = entry.get("url").and_then(Value::as_str);
        let declared = entry.get("type").and_then(Value::as_str);
        let transport = match (declared, command, url) {
            // A declared `sse` stays `sse` so the screen can say why it cannot attach.
            (Some("sse"), _, _) => "sse",
            (Some("http" | "streamable-http"), _, _) => "http",
            (Some("stdio"), _, _) | (_, Some(_), _) => "stdio",
            (_, None, Some(_)) => "http",
            _ => {
                unreadable += 1;
                continue;
            }
        };
        let env_keys = object_keys(entry.get("env"));
        let header_keys = object_keys(entry.get("headers"));
        connectors.push(DiscoveredConnector {
            source: source_id.to_string(),
            name: name.clone(),
            transport: transport.to_string(),
            command: command.map(str::to_string),
            args: entry
                .get("args")
                .and_then(Value::as_array)
                .map_or_default(|items| {
                    items
                        .iter()
                        .filter_map(Value::as_str)
                        .map(str::to_string)
                        .collect()
                }),
            url: url.map(str::to_string),
            secret_keys: secret_keys(&env_keys, &header_keys),
            env_keys,
            header_keys,
        });
    }
    // Sorted so the screen is stable across hand edits.
    connectors.sort_by(|a, b| a.name.cmp(&b.name));
    Found {
        connectors,
        unreadable,
    }
}

fn secret_keys(env_keys: &[String], header_keys: &[String]) -> Vec<String> {
    let is_secret = |name: &&String| secret_text::is_secret_variable(name);
    env_keys
        .iter()
        .chain(header_keys)
        .filter(is_secret)
        .cloned()
        .collect()
}

/// Names only: the values are API tokens.
fn object_keys(node: Option<&Value>) -> Vec<String> {
    node.and_then(Value::as_object)
        .map(|map| map.keys().cloned().collect::<BTreeSet<_>>())
        .map_or_default(|set| set.into_iter().collect())
}

fn discovery_vault_root<Folder>(
    vault_path: Option<&str>,
    resolve: impl Fn(&str) -> Result<Folder, String>,
) -> Result<Option<Folder>, String> {
    match vault_path.map(str::trim).filter(|path| !path.is_empty()) {
        Some(path) => resolve(path).map(Some),
        None => Ok(None),
    }
}

/// Reads only; `None` reads only user-level files.
#[tauri::command(async)]
pub fn discover_mcp_connectors(vault_path: Option<String>) -> Result<ConnectorDiscovery, String> {
    actor_kit::blocking::in_place(|| {
        let home = home_dir();
        let vault =
            discovery_vault_root(vault_path.as_deref(), granted_vault::GrantedVault::named)?;
        let vault_mcp_json = vault
            .as_ref()
            .and_then(|vault| vault.existing(".mcp.json").ok());
        let fs = ConfigFs {
            read_text: &|path: &Path| match &vault {
                Some(vault) if vault_mcp_json.as_deref() == Some(path) => vault
                    .open_file(".mcp.json")
                    .ok()
                    .and_then(|file| std::io::read_to_string(file).ok()),
                _ => std::fs::read_to_string(path).ok(),
            },
        };
        Ok(discover_with(
            home.as_deref(),
            vault.as_deref(),
            vault_mcp_json.as_deref(),
            &fs,
        ))
    })
}

fn home_dir() -> Option<PathBuf> {
    machine_calls::home::home_folder()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;

    fn probe(files: &HashMap<PathBuf, String>) -> impl Fn(&Path) -> Option<String> + '_ {
        move |path: &Path| files.get(path).cloned()
    }

    fn files(entries: &[(&str, &str)]) -> HashMap<PathBuf, String> {
        entries
            .iter()
            .map(|(path, body)| (PathBuf::from(path), (*body).to_string()))
            .collect()
    }

    fn discover(entries: &[(&str, &str)], vault: Option<&str>) -> ConnectorDiscovery {
        let map = files(entries);
        let read_text = probe(&map);
        let fs = ConfigFs {
            read_text: &read_text,
        };
        let vault = vault.map(Path::new);
        let vault_mcp_json = vault.map(|root| root.join(".mcp.json"));
        discover_with(
            Some(Path::new("/home/me")),
            vault,
            vault_mcp_json.as_deref(),
            &fs,
        )
    }

    const CLAUDE_JSON: &str = r#"{
      "mcpServers": {
        "notion": {
          "command": "/opt/homebrew/bin/npx",
          "args": ["-y", "@notionhq/notion-mcp-server"],
          "env": { "NOTION_TOKEN": "ntn_secret_value" }
        },
        "linear": {
          "type": "http",
          "url": "https://mcp.linear.app/mcp",
          "headers": { "Authorization": "Bearer super_secret" }
        }
      },
      "projects": {
        "/work/atlas": {
          "mcpServers": {
            "repo-tools": { "command": "/usr/bin/python3", "args": ["tools.py"] }
          }
        },
        "/work/other": {
          "mcpServers": { "unrelated": { "command": "/bin/false" } }
        }
      }
    }"#;

    #[test]
    fn a_stdio_server_registered_with_claude_is_found_whole() {
        let found = discover(&[("/home/me/.claude.json", CLAUDE_JSON)], None);
        let notion = found
            .connectors
            .iter()
            .find(|c| c.name == "notion")
            .expect("notion");
        assert_eq!(notion.transport, "stdio");
        assert_eq!(notion.command.as_deref(), Some("/opt/homebrew/bin/npx"));
        assert_eq!(notion.args, ["-y", "@notionhq/notion-mcp-server"]);
        assert_eq!(notion.env_keys, ["NOTION_TOKEN"]);
        assert_eq!(notion.source, "claude-user");
    }

    #[test]
    fn an_http_server_reports_its_url_and_header_names() {
        let found = discover(&[("/home/me/.claude.json", CLAUDE_JSON)], None);
        let linear = found
            .connectors
            .iter()
            .find(|c| c.name == "linear")
            .expect("linear");
        assert_eq!(linear.transport, "http");
        assert_eq!(linear.url.as_deref(), Some("https://mcp.linear.app/mcp"));
        assert_eq!(linear.header_keys, ["Authorization"]);
        assert!(linear.command.is_none());
    }

    #[test]
    fn no_env_value_survives_serialization() {
        // Pinned against the serialized payload, not the struct, so a new field is covered.
        let found = discover(
            &[
                ("/home/me/.claude.json", CLAUDE_JSON),
                (
                    "/home/me/.codex/config.toml",
                    "[mcp_servers.gh]\ncommand = \"gh\"\n\n[mcp_servers.gh.env]\nGITHUB_TOKEN = \"ghp_secret_value\"\n",
                ),
            ],
            Some("/work/atlas"),
        );
        let payload = serde_json::to_string(&found).unwrap();
        for secret in [
            "ntn_secret_value",
            "super_secret",
            "ghp_secret_value",
            "Bearer",
        ] {
            assert!(
                !payload.contains(secret),
                "a secret value reached the WebView: {secret}"
            );
        }
        assert!(payload.contains("NOTION_TOKEN"));
        assert!(payload.contains("GITHUB_TOKEN"));
        assert!(payload.contains("Authorization"));
    }

    #[test]
    fn only_the_open_folders_project_block_is_read() {
        let found = discover(
            &[("/home/me/.claude.json", CLAUDE_JSON)],
            Some("/work/atlas/"),
        );
        let names: Vec<&str> = found.connectors.iter().map(|c| c.name.as_str()).collect();
        assert!(names.contains(&"repo-tools"));
        assert!(!names.contains(&"unrelated"));
        assert_eq!(
            found
                .connectors
                .iter()
                .find(|c| c.name == "repo-tools")
                .map(|c| c.source.as_str()),
            Some("claude-project")
        );
    }

    #[test]
    fn a_vault_mcp_json_is_read_from_the_open_folder() {
        let found = discover(
            &[(
                "/work/atlas/.mcp.json",
                r#"{"mcpServers":{"local":{"command":"/bin/echo","args":["hi"]}}}"#,
            )],
            Some("/work/atlas"),
        );
        assert_eq!(found.connectors.len(), 1);
        assert_eq!(found.connectors[0].source, "vault-mcp-json");
        assert_eq!(found.connectors[0].command.as_deref(), Some("/bin/echo"));
    }

    #[test]
    fn the_codex_config_yields_command_args_and_env_names() {
        let found = discover(
            &[(
                "/home/me/.codex/config.toml",
                r#"
# a comment line
model = "gpt-5"

[mcp_servers.notion]
command = "npx"          # trailing comment
args = ["-y", "@notionhq/notion-mcp-server"]

[mcp_servers.notion.env]
NOTION_TOKEN = "ntn_secret_value"
OTHER = "x"

[mcp_servers.remote]
url = "https://example.test/mcp"
"#,
            )],
            None,
        );
        let notion = found
            .connectors
            .iter()
            .find(|c| c.name == "notion")
            .expect("notion");
        assert_eq!(notion.transport, "stdio");
        assert_eq!(notion.command.as_deref(), Some("npx"));
        assert_eq!(notion.args, ["-y", "@notionhq/notion-mcp-server"]);
        assert_eq!(notion.env_keys, ["NOTION_TOKEN", "OTHER"]);
        let remote = found
            .connectors
            .iter()
            .find(|c| c.name == "remote")
            .expect("remote");
        assert_eq!(remote.transport, "http");
        assert_eq!(remote.url.as_deref(), Some("https://example.test/mcp"));
    }

    #[test]
    fn a_codex_table_we_cannot_classify_is_counted_rather_than_dropped() {
        let found = discover(
            &[(
                "/home/me/.codex/config.toml",
                "[mcp_servers.mystery]\nstartup_timeout_sec = 10\n",
            )],
            None,
        );
        assert!(found.connectors.is_empty());
        let source = found
            .sources
            .iter()
            .find(|s| s.id == "codex-user")
            .expect("codex source");
        assert_eq!(source.status, "read");
        assert_eq!(source.unreadable, 1);
    }

    #[test]
    fn a_deprecated_sse_entry_is_reported_as_sse_not_as_http() {
        let found = discover(
            &[(
                "/home/me/.cursor/mcp.json",
                r#"{"mcpServers":{"old":{"type":"sse","url":"https://example.test/sse"}}}"#,
            )],
            None,
        );
        assert_eq!(found.connectors[0].transport, "sse");
        assert_eq!(found.connectors[0].source, "cursor-user");
    }

    #[test]
    fn a_missing_file_is_a_state_not_an_error() {
        let found = discover(&[], None);
        assert!(found.connectors.is_empty());
        assert!(
            found
                .sources
                .iter()
                .all(|source| source.status == "missing")
        );
        let ids: Vec<&str> = found.sources.iter().map(|s| s.id.as_str()).collect();
        assert!(ids.contains(&"claude-user"));
        assert!(ids.contains(&"codex-user"));
        assert!(ids.contains(&"cursor-user"));
    }

    #[test]
    fn a_malformed_file_says_so_instead_of_looking_empty() {
        let found = discover(&[("/home/me/.claude.json", "{ not json")], None);
        let source = found
            .sources
            .iter()
            .find(|s| s.id == "claude-user")
            .expect("claude source");
        assert_eq!(source.status, "malformed");
    }

    #[test]
    fn discovery_never_writes_anything() {
        // The injected filesystem has no writer, so a write here would not compile.
        let sources = [
            include_str!("connectors.rs"),
            include_str!("connectors/codex_toml.rs"),
            include_str!("connectors/runtimes.rs"),
        ];
        for source in sources {
            let body = source.split("#[cfg(test)]").next().unwrap();
            for writer in ["fs::write", "create_dir", "OpenOptions", "File::create"] {
                assert!(
                    !body.contains(writer),
                    "discovery must not write: found {writer}"
                );
            }
            // It says where a program is and never starts one.
            for runner in ["Command::new", "process::Command", "spawn("] {
                assert!(
                    !body.contains(runner),
                    "discovery must not execute anything: found {runner}"
                );
            }
        }
    }

    #[test]
    fn a_windows_verbatim_prefix_normalizes_to_the_plain_project_key() {
        assert_eq!(normalize_path(r"\\?\C:\work\atlas"), r"C:\work\atlas");
        assert_eq!(
            normalize_path(r"\\?\UNC\server\share\atlas"),
            r"\\server\share\atlas"
        );
        assert_eq!(normalize_path("/work/atlas/"), "/work/atlas");
    }

    #[test]
    fn the_vault_gate_delegates_to_the_resolver_and_refuses_the_rest() {
        let resolve = |path: &str| {
            if path == "/granted" {
                Ok(PathBuf::from("/granted"))
            } else {
                Err("vault-root-not-granted".to_string())
            }
        };
        assert_eq!(discovery_vault_root(None, resolve), Ok(None));
        assert_eq!(discovery_vault_root(Some("   "), resolve), Ok(None));
        assert_eq!(
            discovery_vault_root(Some("/granted"), resolve).unwrap(),
            Some(PathBuf::from("/granted"))
        );
        assert!(discovery_vault_root(Some("/forged"), resolve).is_err());
    }

    #[test]
    fn a_vault_mcp_json_that_did_not_resolve_is_reported_missing_not_read() {
        let map = files(&[(
            "/work/atlas/.mcp.json",
            r#"{"mcpServers":{"local":{"command":"/bin/echo"}}}"#,
        )]);
        let read_text = probe(&map);
        let fs = ConfigFs {
            read_text: &read_text,
        };
        let found = discover_with(
            Some(Path::new("/home/me")),
            Some(Path::new("/work/atlas")),
            None,
            &fs,
        );
        assert!(found.connectors.is_empty());
        let vault_source = found
            .sources
            .iter()
            .find(|source| source.id == VAULT_MCP_JSON)
            .expect("vault mcp source");
        assert_eq!(vault_source.status, "missing");
    }
}
