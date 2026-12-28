//! Where a merge that is only tried puts its objects: a folder of its own, so that the person's repository
//! gets none. It goes with the value; of a program that was killed, with the system's temporary files.

use std::ffi::{OsStr, OsString};
use std::io;
use std::path::{Path, PathBuf};

use hardened_git::GitRunError;
use uuid::Uuid;

use crate::place::Asking;

const ALTERNATES: &str = "GIT_ALTERNATE_OBJECT_DIRECTORIES";
const OBJECTS: &str = "GIT_OBJECT_DIRECTORY";

pub(crate) struct Trial {
    folder: PathBuf,
    environment: Vec<(OsString, OsString)>,
}

impl Trial {
    pub(crate) fn new(git: Asking, repository: &Path) -> Result<Option<Self>, GitRunError> {
        let args = [
            "rev-parse",
            "--path-format=absolute",
            "--git-path",
            "objects",
        ];
        let Some(printed) = git.asked(repository, &args, None)? else {
            return Ok(None);
        };
        let Ok(folder) = own_folder() else {
            return Ok(None);
        };
        let mut environment: Vec<(OsString, OsString)> = std::env::vars_os().collect();
        let mut alternates = quoted(printed.strip_suffix('\n').unwrap_or(&printed));
        let inherited = environment.iter().find(|(name, _)| name == ALTERNATES);
        if let Some((_, inherited)) = inherited.filter(|(_, list)| !list.is_empty()) {
            alternates.push(if cfg!(windows) { ";" } else { ":" });
            alternates.push(inherited);
        }
        environment.retain(|(name, _)| name != ALTERNATES && name != OBJECTS);
        let set = |name: &str, value: &OsStr| (OsString::from(name), value.to_os_string());
        environment.push(set(ALTERNATES, &alternates));
        environment.push(set(OBJECTS, folder.as_os_str()));
        Ok(Some(Self {
            folder,
            environment,
        }))
    }

    pub(crate) fn environment(&self) -> Vec<(OsString, OsString)> {
        self.environment.clone()
    }
}

fn own_folder() -> io::Result<PathBuf> {
    let folder = std::env::temp_dir().join(format!("ontology-atlas-trial-{}", Uuid::new_v4()));
    let mut builder = std::fs::DirBuilder::new();
    #[cfg(unix)]
    std::os::unix::fs::DirBuilderExt::mode(&mut builder, 0o700);
    builder.create(&folder)?;
    Ok(folder)
}

impl Drop for Trial {
    #[expect(
        clippy::disallowed_methods,
        reason = "the folder is this value's own, made above under a new name outside every vault"
    )]
    fn drop(&mut self) {
        // What stays goes with the system's temporary files.
        let _not_removed = std::fs::remove_dir_all(&self.folder);
    }
}

/// The list separates folders by a sign a folder's name may hold, so each is written quoted.
fn quoted(folder: &str) -> OsString {
    let escaped = folder.replace('\\', "\\\\").replace('"', "\\\"");
    OsString::from(format!("\"{escaped}\""))
}
