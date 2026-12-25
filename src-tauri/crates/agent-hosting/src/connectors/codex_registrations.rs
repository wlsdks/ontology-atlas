//! Which program a project's own Codex settings start under one server name.

use std::path::Path;

use toml::{Table, Value};

/// One settings file of a project, read the way Codex reads it.
#[derive(Debug, Clone)]
pub(crate) enum ProjectSettings {
    Read(Table),
    /// It may name any server.
    Unreadable,
}

impl ProjectSettings {
    pub(crate) fn of(text: &str) -> Self {
        text.parse().map_or(Self::Unreadable, Self::Read)
    }

    /// What this file alone says of `name`.
    fn registration(&self, name: &str, program: &Path) -> Registration {
        let Self::Read(settings) = self else {
            return Registration::Other;
        };
        let server = match settings.get("mcp_servers") {
            None => None,
            Some(Value::Table(servers)) => servers.get(name),
            Some(_) => return Registration::Other,
        };
        match server {
            None => Registration::None,
            Some(server) if starts(server, program) => Registration::Atlas,
            Some(_) => Registration::Other,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Registration {
    /// No settings file names it.
    None,
    /// Every file that names it starts Atlas's program, with nothing added.
    Atlas,
    /// Another program, or one these files do not tell for certain.
    Other,
}

pub(crate) fn registration_of(
    name: &str,
    program: &Path,
    settings: &[ProjectSettings],
) -> Registration {
    let mut all = Registration::None;
    for file in settings {
        match file.registration(name, program) {
            Registration::None => {}
            Registration::Atlas => all = Registration::Atlas,
            Registration::Other => return Registration::Other,
        }
    }
    all
}

fn starts(server: &Value, program: &Path) -> bool {
    let command = server.get("command").and_then(Value::as_str);
    let has_no_arguments = server
        .get("args")
        .is_none_or(|args| args.as_array().is_some_and(Vec::is_empty));
    command.map(Path::new) == Some(program) && has_no_arguments && server.get("url").is_none()
}
