//! Whether the agent would load a server of a name that Atlas gives one of its own.

mod servers_file;

use std::path::{Path, PathBuf};

use confined_files::is_within;
use serde_json::Value;

use servers_file::Unreadable;

/// Where a repository names servers for whoever works in it or below it.
const PROJECT_SERVERS: &str = ".mcp.json";
/// In that file as in the person's own.
const SERVERS: &str = "mcpServers";

/// The first file by which Claude Code in `folder` would load a server `name`. It keeps the servers that the
/// person added in one of `own`. One that cannot be read may name it.
pub fn file_naming(name: &str, folder: &Path, own: &[PathBuf]) -> Option<PathBuf> {
    let names =
        |servers: Option<&Value>| servers.is_some_and(|servers| servers.get(name).is_some());
    let above = folder.ancestors().map(|above| above.join(PROJECT_SERVERS));
    let mut of_projects = above.map(|file| {
        let is_so = may_say(&file, |said| names(said.get(SERVERS)));
        (file, is_so)
    });
    let of_a_project = of_projects.find(|(_, is_so)| *is_so).map(|(file, _)| file);
    of_a_project.or_else(|| {
        let is_here = |project: &str| is_within(Path::new(project), folder);
        let is_so = |own: &&PathBuf| {
            may_say(own, |said| {
                let projects = said.get("projects").and_then(Value::as_object);
                let mut here = projects.into_iter().flatten();
                names(said.get(SERVERS))
                    || here.any(|(project, said)| is_here(project) && names(said.get(SERVERS)))
            })
        };
        own.iter().find(is_so).cloned()
    })
}

fn may_say(file: &Path, says: impl Fn(&Value) -> bool) -> bool {
    match servers_file::read(file) {
        Ok(None) => false,
        Ok(Some(text)) => serde_json::from_slice(&text).map_or(true, |said| says(&said)),
        Err(Unreadable) => true,
    }
}

#[cfg(test)]
mod tests {
    use std::fs;

    use serde_json::json;

    use super::*;

    const NAME: &str = "atlas-hand";

    fn servers_named(name: &str) -> String {
        json!({ "mcpServers": { name: { "command": "x" } } }).to_string()
    }

    #[test]
    fn a_server_of_the_same_name_is_found_wherever_the_agent_would_load_it() {
        let root = tempfile::tempdir().unwrap();
        let (below, own) = (
            root.path().join("work/a/b"),
            root.path().join(".claude.json"),
        );
        fs::create_dir_all(&below).unwrap();
        let file = root.path().join("work/.mcp.json");
        let of_another_account = root.path().join("private/.claude.json");
        let all = [of_another_account.clone(), own.clone()];
        let found = || file_naming(NAME, &below, &all);
        assert_eq!(found(), None);
        fs::write(&file, servers_named("other")).unwrap();
        assert_eq!(found(), None);
        for names in [servers_named(NAME), "{".to_owned()] {
            fs::write(&file, names).unwrap();
            assert_eq!(found(), Some(file.clone()));
        }
        fs::remove_file(&file).unwrap();
        let servers: Value = serde_json::from_str(&servers_named(NAME)).unwrap();
        for (says, is_named) in [
            (servers.clone(), true),
            (
                json!({ "projects": { root.path().join("work").to_str().unwrap(): servers } }),
                true,
            ),
            (json!({ "projects": { "/another": servers } }), false),
            (
                json!({ "projects": { below.to_str().unwrap(): {} } }),
                false,
            ),
        ] {
            fs::write(&own, says.to_string()).unwrap();
            assert_eq!(found().is_some(), is_named, "{says}");
        }
        fs::write(&own, "{").unwrap();
        assert_eq!(found(), Some(own.clone()), "it may name one");
        fs::create_dir(root.path().join("private")).unwrap();
        fs::write(&of_another_account, servers_named(NAME)).unwrap();
        assert_eq!(found(), Some(of_another_account));
    }
}
