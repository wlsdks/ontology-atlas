//! Where a merge that is only tried puts its objects: a folder of its own, so that the person's repository
//! gets none. It goes with the value; of a program that was killed, with the system's temporary files.

use std::ffi::{OsStr, OsString};
use std::fs::DirBuilder;
use std::io;
use std::path::{Path, PathBuf};

use uuid::Uuid;

const ALTERNATES: &str = "GIT_ALTERNATE_OBJECT_DIRECTORIES";
const OBJECTS: &str = "GIT_OBJECT_DIRECTORY";
/// Where Git reads `.gitattributes`, from 2.41 on. In a tree without files none names a merge program, so one
/// that only says yes does not pass main's side off as a merge.
const ATTRIBUTES: &str = "GIT_ATTR_SOURCE";
const NO_FILES: &str = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";
const NO_FILES_SHA256: &str = "6ef19b41225c5369f1c104d45d8d85efa9b057b53b14b4b9b939dd74decc5321";

pub(crate) struct Trial {
    folder: PathBuf,
    variables: [(&'static str, OsString); 3],
}

impl Trial {
    /// Over the objects of the repository that keeps its own in `objects`.
    pub(crate) fn over(objects: &Path, is_sha256: bool) -> io::Result<Self> {
        let objects = objects.to_str().ok_or(io::ErrorKind::InvalidFilename)?;
        let folder = own_folder()?;
        let mut alternates = quoted(objects);
        let inherited = std::env::var_os(ALTERNATES);
        if let Some(inherited) = inherited.filter(|list| !list.is_empty()) {
            alternates.push(if cfg!(windows) { ";" } else { ":" });
            alternates.push(inherited);
        }
        let no_files = if is_sha256 { NO_FILES_SHA256 } else { NO_FILES };
        let own = folder.as_os_str().to_os_string();
        Ok(Self {
            folder,
            variables: [
                (ALTERNATES, alternates),
                (OBJECTS, own),
                (ATTRIBUTES, no_files.into()),
            ],
        })
    }

    pub(crate) const fn variables(&self) -> &[(&'static str, OsString)] {
        &self.variables
    }
}

fn own_folder() -> io::Result<PathBuf> {
    let folder = std::env::temp_dir().join(format!("ontology-atlas-trial-{}", Uuid::new_v4()));
    for_the_person_alone().create(&folder)?;
    Ok(folder)
}

/// No other account of the computer may open what it makes. Windows keeps to the folder above.
fn for_the_person_alone() -> DirBuilder {
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        let mut builder = DirBuilder::new();
        builder.mode(0o700);
        builder
    }
    #[cfg(not(unix))]
    DirBuilder::new()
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
    let mut quoted = OsString::from("\"");
    quoted.push(OsStr::new(&escaped));
    quoted.push("\"");
    quoted
}
