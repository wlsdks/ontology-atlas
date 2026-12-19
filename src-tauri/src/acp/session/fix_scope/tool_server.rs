//! How Atlas's MCP server learns that its session is a fix's: the app writes the fix's sandbox
//! scope into that server's launch environment (`fix_sandbox::SCOPE_VARIABLE`) as the session
//! line leaves for the agent, and only then does the server list `run_in_fix_worktree`. Every
//! other session's lines lose the variable, so no screen and no other conversation can hand a
//! server a fix it was not started for.

use fix_sandbox::{SCOPE_VARIABLE, Scope};
use serde_json::{Value, json};

/// `VAULT_MCP_SERVER_NAME` in `src/features/acp-session/model/runtime-wiring/vault-mcp-server.ts`:
/// the name Atlas's own server is attached under.
pub(crate) const ATLAS_SERVER_NAME: &str = "atlas-vault";

/// `line` with the fix scope set on Atlas's own server and removed from every other server, for a
/// line that attaches servers (`session/new`, `session/load`). `scope` is asked only for such a
/// line, and answers `None` outside a fix session. Any other line passes unchanged.
pub(crate) fn scoped_line(
    line: String,
    scope: impl FnOnce() -> Result<Option<Scope>, String>,
) -> Result<String, String> {
    if !line.contains("mcpServers") && !line.contains(SCOPE_VARIABLE) {
        return Ok(line);
    }
    let Ok(mut root) = serde_json::from_str::<Value>(&line) else {
        return Ok(line);
    };
    let Some(servers) = root
        .get_mut("params")
        .and_then(|params| params.get_mut("mcpServers"))
        .and_then(Value::as_array_mut)
    else {
        return Ok(line);
    };
    let value = scope()?.map(|scope| scope.to_variable());
    for server in servers.iter_mut() {
        let ours = server.get("name").and_then(Value::as_str) == Some(ATLAS_SERVER_NAME);
        let Some(env) = server.get_mut("env").and_then(Value::as_array_mut) else {
            continue;
        };
        env.retain(|entry| entry.get("name").and_then(Value::as_str) != Some(SCOPE_VARIABLE));
        if let (true, Some(value)) = (ours, &value) {
            env.push(json!({ "name": SCOPE_VARIABLE, "value": value }));
        }
    }
    serde_json::to_string(&root).map_err(|err| format!("acp-line-rewrite-failed:{err}"))
}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;

    use super::*;

    fn scope() -> Scope {
        Scope {
            places: fix_sandbox::Places {
                folders: vec![PathBuf::from("/fixes/repo/leaf")],
                admin_folders: vec![PathBuf::from("/repo/.git/worktrees/leaf")],
                common_folder: PathBuf::from("/repo/.git"),
                branch: "atlas/fix-a".to_string(),
                temp_parent: PathBuf::from("/fixes/repo/.atlas-tmp-leaf"),
            },
            hidden: fix_sandbox::Hidden {
                home: None,
                app_data: PathBuf::from("/app"),
            },
            path: String::new(),
        }
    }

    fn session_new(planted: &str) -> String {
        json!({
            "jsonrpc": "2.0", "id": 2, "method": "session/new",
            "params": { "cwd": "/fixes/repo/leaf", "mcpServers": [
                { "name": ATLAS_SERVER_NAME, "command": "atlas-mcp", "args": [], "env": [
                    { "name": "OATLAS_VAULT", "value": "/v" },
                    { "name": SCOPE_VARIABLE, "value": planted },
                ] },
                { "name": "other", "command": "other", "args": [], "env": [
                    { "name": SCOPE_VARIABLE, "value": planted },
                ] },
            ] },
        })
        .to_string()
    }

    fn scope_values(line: &str) -> Vec<(String, String)> {
        let root: Value = serde_json::from_str(line).unwrap();
        let mut found = Vec::new();
        for server in root["params"]["mcpServers"].as_array().unwrap() {
            for entry in server["env"].as_array().unwrap() {
                if entry["name"] == SCOPE_VARIABLE {
                    let name = server["name"].as_str().unwrap().to_string();
                    found.push((name, entry["value"].as_str().unwrap().to_string()));
                }
            }
        }
        found
    }

    #[test]
    fn only_atlas_own_server_in_a_fix_session_learns_the_fix() {
        let line = scoped_line(session_new("{\"planted\":1}"), || Ok(Some(scope()))).unwrap();
        assert_eq!(
            scope_values(&line),
            vec![(ATLAS_SERVER_NAME.to_string(), scope().to_variable())]
        );
    }

    #[test]
    fn a_session_without_a_fix_loses_any_scope_a_line_carries() {
        let line = scoped_line(session_new(&scope().to_variable()), || Ok(None)).unwrap();
        assert_eq!(scope_values(&line), Vec::new());
    }

    #[test]
    fn a_line_that_attaches_no_server_passes_unchanged_and_asks_nothing() {
        let prompt = json!({ "jsonrpc": "2.0", "id": 3, "method": "session/prompt",
            "params": { "prompt": [{ "type": "text", "text": "mcpServers" }] } })
        .to_string();
        let asked = |_: ()| -> Result<Option<Scope>, String> { Err("asked".to_string()) };
        assert_eq!(scoped_line(prompt.clone(), || asked(())), Ok(prompt));
        assert_eq!(
            scoped_line(session_new(""), || asked(())),
            Err("asked".to_string())
        );
    }
}
