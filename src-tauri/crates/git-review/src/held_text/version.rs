//! The text of a version as Git writes it, with the line ends and the filters of its file, written
//! by Atlas: Git itself first deletes whatever took the place meanwhile.

use std::io;
use std::path::Path;

use super::Left;
use super::aside::{Aside, Ready};
use crate::repository_files::{AS_SPELLED, printed};
use atlas_contract::coded_error::coded;

/// It stands beside its place until it takes it, and is removed when it never does.
pub(in super::super) struct Version {
    ready: Ready,
    left: Left,
}

impl Version {
    /// The version of `commit` at `path`; `None` when that is no plain file. Git refuses
    /// one whose filter does not run here, which it could only print as it is stored.
    pub(in super::super) fn beside(
        repo_root: &Path,
        commit: &str,
        path: &str,
    ) -> Result<Option<Self>, String> {
        let list = ["ls-tree", "--full-tree", "-z", commit, "--", path];
        let listed = printed(repo_root, &[&AS_SPELLED[..], &list].concat(), b"")?;
        if !listed.starts_with(b"100") {
            return Ok(None);
        }
        let can_run = listed.starts_with(b"100755");
        let bytes = text_as_written(repo_root, commit, path)?;
        let ready = Ready::with_text(&repo_root.join(path), &bytes, can_run);
        let ready = ready.map_err(|error| coded("git-command-failed", error))?;
        let left = ready.left(repo_root);
        Ok(Some(Self { ready, left }))
    }

    /// Takes the place, and says what stands there now; refused when anything does already. The
    /// file `aside` has it noted first, for the run of Atlas that finds it there.
    pub(in super::super) fn place(self, place: &Path, aside: Option<&Aside>) -> io::Result<Left> {
        if let Some(aside) = aside {
            aside.note_written(&self.left)?;
        }
        self.ready.place(place)?;
        Ok(self.left)
    }

    /// Takes the place of the file that stands there.
    pub(in super::super) fn replace(self, place: &Path) -> io::Result<Left> {
        self.ready.replace(place)?;
        Ok(self.left)
    }
}

fn text_as_written(repo_root: &Path, commit: &str, path: &str) -> Result<Vec<u8>, String> {
    let version = format!("{commit}:{path}");
    let args = ["cat-file", "--filters", &version];
    printed(repo_root, &[&AS_SPELLED[..], &args].concat(), b"")
}
