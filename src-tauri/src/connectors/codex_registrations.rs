//! Which program a project's own Codex settings start under one server name.

use std::path::Path;

use super::codex_toml::collect_codex_servers;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Registration {
    /// No settings file names it.
    None,
    /// Every file that names it starts Atlas's program, with nothing added.
    Atlas,
    /// Another program, or one these lines do not tell for certain.
    Other,
}

/// Goes by the name's letters, so a way to write the table that the scanner does not know is
/// `Other`, never `None`.
pub(crate) fn registration_of(name: &str, program: &Path, settings: &[String]) -> Registration {
    let mut naming = settings
        .iter()
        .filter(|text| text.contains(name))
        .peekable();
    if naming.peek().is_none() {
        return Registration::None;
    }
    let starts_atlas = |text: &String| {
        let mut found = collect_codex_servers(text).connectors.into_iter();
        found
            .find(|server| server.name == name)
            .is_some_and(|server| {
                server.args.is_empty()
                    && server.url.is_none()
                    && server.command.as_deref().map(Path::new) == Some(program)
            })
    };
    if naming.all(starts_atlas) {
        Registration::Atlas
    } else {
        Registration::Other
    }
}
