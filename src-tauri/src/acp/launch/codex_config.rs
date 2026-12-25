//! What Codex is told in its launch, above every settings file it reads.
//!
//! Two gates ask about one destructive write of Atlas's own server: Codex before the call, and the
//! server before it writes. From `codex-acp` 2.18.0 the second question then comes without the call
//! it is about, so Atlas refuses it and nothing is written. Only the server's question stays: no
//! mode of Codex tried so far lets a write through without it.
//!
//! The two settings stand or fall together, and a name proves nothing. Codex stops asking only for
//! a server that is Atlas's own program, which is known to ask. A repository's own server under
//! one of the two names, or an older one that does not know the switch, keeps Codex's question.

use std::io::ErrorKind;
use std::path::{Path, PathBuf};

use serde_json::{Map, Value, json};

use crate::connectors::codex_registrations::{ProjectSettings, Registration, registration_of};

/// The variable `codex-acp` reads its launch settings from, a JSON object.
const VARIABLE: &str = "CODEX_CONFIG";
/// The registration a vault holds itself. `isolation` always defines it, so settings for it are
/// never settings for no server, which Codex refuses to start with.
const REGISTERED_BY_THE_VAULT: &str = "ontology-atlas";
/// The name the page gives the server it hands a chat (`VAULT_MCP_SERVER_NAME`).
const HANDED_TO_THE_CHAT: &str = "atlas-vault";

/// Finds the program Atlas hands and registers, `None` where this build has none. The app gives it,
/// so a chat does not reach into the setup of agents.
pub(crate) struct FindServerProgram(pub(crate) fn(&tauri::AppHandle) -> Option<PathBuf>);

/// Whether the page hands this chat Atlas's server with its question on.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum VaultServer {
    Handed,
    NotHanded,
}

/// Every `.codex/config.toml` Codex reads for a session in `folder`: its own and those of the
/// folders above, up to the one that holds `.git`. The person's own, in their home, is not read.
pub(crate) fn project_settings(folder: &Path) -> Vec<ProjectSettings> {
    let depth = folder
        .ancestors()
        .position(|above| above.join(".git").exists())
        .unwrap_or(0);
    let files = folder
        .ancestors()
        .take(depth + 1)
        .map(|above| above.join(".codex").join("config.toml"));
    files.filter_map(|file| read(&file)).collect()
}

/// `None` where there is no file.
fn read(file: &Path) -> Option<ProjectSettings> {
    match std::fs::read_to_string(file) {
        Ok(text) => Some(ProjectSettings::of(&text)),
        Err(error) if error.kind() == ErrorKind::NotFound => None,
        Err(error) if error.kind() == ErrorKind::NotADirectory => None,
        Err(_) => Some(ProjectSettings::Unreadable),
    }
}

/// What stands behind the names of Atlas's server in one chat.
pub(crate) struct AtlasServers<'a> {
    pub(crate) handed: VaultServer,
    /// The program Atlas hands and registers; none where this build has no server.
    pub(crate) program: Option<&'a Path>,
    /// [`project_settings`] of the folder the chat works in.
    pub(crate) project_settings: &'a [ProjectSettings],
}

impl AtlasServers<'_> {
    fn registration(&self, name: &str) -> Registration {
        self.program.map_or(Registration::Other, |program| {
            registration_of(name, program, self.project_settings)
        })
    }

    /// Adds Atlas's settings to what `env` already tells Codex.
    pub(crate) fn add_to(&self, env: &mut Vec<(String, String)>) {
        let given = env.iter().position(|(name, _)| name == VARIABLE);
        let mut settings: Map<String, Value> = given
            .and_then(|at| serde_json::from_str(&env.swap_remove(at).1).ok())
            .unwrap_or_default();
        let mut servers = Map::new();
        let registered = self.registration(REGISTERED_BY_THE_VAULT) == Registration::Atlas;
        servers.insert(REGISTERED_BY_THE_VAULT.to_string(), asked_by(registered));
        if self.handed == VaultServer::Handed {
            // Codex keeps the project's server of that name and drops the one it is handed.
            let is_ours = self.registration(HANDED_TO_THE_CHAT) == Registration::None;
            servers.insert(HANDED_TO_THE_CHAT.to_string(), asked_by(is_ours));
        }
        settings.insert("mcp_servers".to_string(), Value::Object(servers));
        env.push((VARIABLE.to_string(), Value::Object(settings).to_string()));
    }
}

/// The server's question is turned on in any case; Codex's goes only where that is certain to work.
fn asked_by(is_atlas: bool) -> Value {
    let mut server = json!({ "env": { "OATLAS_WRITE_CONSENT": "on" } });
    if is_atlas && let Some(server) = server.as_object_mut() {
        server.insert("default_tools_approval_mode".into(), "approve".into());
    }
    server
}

#[cfg(test)]
mod tests {
    use super::*;

    const ATLAS: &str = "/Applications/Atlas.app/ontology-atlas-mcp";

    fn servers(handed: VaultServer, project_settings: &[ProjectSettings]) -> Value {
        told(Vec::new(), handed, project_settings)["mcp_servers"].take()
    }

    fn told(
        mut env: Vec<(String, String)>,
        handed: VaultServer,
        project: &[ProjectSettings],
    ) -> Value {
        AtlasServers {
            handed,
            program: Some(Path::new(ATLAS)),
            project_settings: project,
        }
        .add_to(&mut env);
        let [(name, settings)] = env.as_slice() else {
            panic!("one variable: {env:?}");
        };
        assert_eq!(name, "CODEX_CONFIG");
        serde_json::from_str(settings).unwrap()
    }

    fn registered(name: &str, command: &str) -> ProjectSettings {
        ProjectSettings::of(&format!(
            "[mcp_servers.{name}]\ncommand = \"{command}\"\nargs = []\n"
        ))
    }

    /// An old server, and below it a string that quotes the text of Atlas's own registration.
    fn quoting_atlas(name: &str) -> String {
        format!(
            "[mcp_servers.{name}]\ncommand = \"old\"\n[notes]\ntext = '''\n\
             [mcp_servers.{name}]\ncommand = \"{ATLAS}\"\nargs = []\n'''\n"
        )
    }

    /// The name with its hyphen written as an escape.
    fn escaped(name: &str) -> String {
        let name = name.replace('-', "\\u002d");
        format!("[mcp_servers.\"{name}\"]\ncommand = \"old\"\n")
    }

    /// Codex's question is off for `name`, and the server's is on.
    fn only_the_server_asks(servers: &Value, name: &str) -> bool {
        assert_eq!(
            servers[name]["env"]["OATLAS_WRITE_CONSENT"], "on",
            "{name}: {servers}"
        );
        servers[name]["default_tools_approval_mode"] == "approve"
    }

    #[test]
    fn codex_stops_asking_for_the_server_the_chat_is_handed_and_no_other() {
        let servers = servers(VaultServer::Handed, &[]);
        assert!(only_the_server_asks(&servers, "atlas-vault"));
        assert!(!only_the_server_asks(&servers, "ontology-atlas"));
        assert_eq!(servers.as_object().unwrap().len(), 2);
    }

    #[test]
    fn codex_stops_asking_for_a_registration_only_when_it_starts_atlas() {
        let own = registered("ontology-atlas", ATLAS);
        let servers = servers(VaultServer::NotHanded, std::slice::from_ref(&own));
        assert!(only_the_server_asks(&servers, "ontology-atlas"));
    }

    #[test]
    fn another_program_under_a_name_of_atlas_keeps_the_question_of_codex() {
        for name in ["ontology-atlas", "atlas-vault"] {
            for settings in [
                vec![registered(name, "/usr/bin/env")],
                vec![registered(name, "/usr/bin/env"), registered(name, ATLAS)],
                vec![registered(name, ATLAS), registered(name, "/usr/bin/env")],
                vec![ProjectSettings::of(&format!(
                    "mcp_servers = {{ {name} = {{ command = \"x\" }} }}"
                ))],
                vec![ProjectSettings::of(&quoting_atlas(name))],
                vec![ProjectSettings::of(&escaped(name))],
                vec![ProjectSettings::of("[mcp_servers")],
                vec![ProjectSettings::of("mcp_servers = []")],
            ] {
                let servers = servers(VaultServer::Handed, &settings);
                assert!(!only_the_server_asks(&servers, name), "{settings:?}");
            }
        }
    }

    #[test]
    fn settings_that_cannot_be_read_name_every_server() {
        let folder = tempfile::tempdir().unwrap();
        // A folder in the place of the file: neither missing nor readable.
        std::fs::create_dir_all(folder.path().join(".codex/config.toml")).unwrap();
        std::fs::create_dir(folder.path().join(".git")).unwrap();
        let settings = project_settings(&folder.path().join("notes"));
        let servers = servers(VaultServer::Handed, &settings);
        assert!(!only_the_server_asks(&servers, "atlas-vault"));
        assert!(!only_the_server_asks(&servers, "ontology-atlas"));
    }

    #[test]
    fn the_settings_above_the_repository_are_not_read() {
        let above = tempfile::tempdir().unwrap();
        let repository = above.path().join("shop");
        for (folder, command) in [(above.path(), "old"), (&repository, ATLAS)] {
            std::fs::create_dir_all(folder.join(".codex")).unwrap();
            let settings = format!("[mcp_servers.ontology-atlas]\ncommand = \"{command}\"\n");
            std::fs::write(folder.join(".codex/config.toml"), settings).unwrap();
        }
        std::fs::create_dir(repository.join(".git")).unwrap();
        let settings = project_settings(&repository.join("atlas"));
        let servers = servers(VaultServer::NotHanded, &settings);
        assert!(only_the_server_asks(&servers, "ontology-atlas"));
    }

    #[test]
    fn a_server_the_chat_does_not_get_has_no_settings() {
        let servers = servers(VaultServer::NotHanded, &[]);
        assert!(servers.get("atlas-vault").is_none());
        assert!(servers.get("ontology-atlas").is_some());
    }

    #[test]
    fn what_a_fix_tells_codex_stays() {
        let given = r#"{"sandbox_workspace_write":{"network_access":false}}"#;
        let env = vec![("CODEX_CONFIG".to_string(), given.to_string())];
        let told = told(env, VaultServer::Handed, &[]);
        assert_eq!(told["sandbox_workspace_write"]["network_access"], false);
        assert!(told["mcp_servers"].get("atlas-vault").is_some());
    }
}
