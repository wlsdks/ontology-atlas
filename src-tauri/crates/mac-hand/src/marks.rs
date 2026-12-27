//! Files beside the record that say all they have to by being there. Whatever stands in the place of one
//! counts as it, also one of a newer Atlas, and is left as it is.

use std::io;
use std::path::{Path, PathBuf};

use confined_files::fault_points::{Operation, perform, perform_read};
use confined_files::{FolderFlush, write_file_durably};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Mark {
    TurnedOff,
    /// The person wants no control on the screen.
    ControlHidden,
    /// An app was picked once, or every app allowed, so the control has been on the screen.
    AppPicked,
}

impl Mark {
    const fn file(self) -> &'static str {
        match self {
            Self::TurnedOff => "turned-off",
            Self::ControlHidden => "control-hidden",
            Self::AppPicked => "app-picked",
        }
    }

    pub(crate) fn place_in(self, folder: &Path) -> PathBuf {
        folder.join(self.file())
    }

    /// An error where nobody can tell.
    pub(crate) fn stands_in(self, folder: &Path) -> io::Result<bool> {
        let file = self.place_in(folder);
        match perform_read(&file, || std::fs::symlink_metadata(&file)) {
            Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(false),
            found => found.map(|_| true),
        }
    }

    pub(crate) fn is_put(self, folder: Option<&Path>) -> io::Result<()> {
        let folder = folder.ok_or(io::ErrorKind::NotFound)?;
        // Where it cannot be told whether it is there, it is written.
        if self.stands_in(folder).is_ok_and(|stands| stands) {
            return Ok(());
        }
        perform(Operation::MakeFolder, folder, || {
            std::fs::create_dir_all(folder)
        })?;
        let words = format!("{}\n", self.file());
        match write_file_durably(&self.place_in(folder), words.as_bytes())? {
            FolderFlush::Done | FolderFlush::NotOffered => Ok(()),
            FolderFlush::Failed(error) => Err(error),
        }
    }

    /// A power loss right after it may bring the file back.
    pub(crate) fn is_taken(self, folder: Option<&Path>) -> io::Result<()> {
        let file = self.place_in(folder.ok_or(io::ErrorKind::NotFound)?);
        match perform(Operation::Remove, &file, || std::fs::remove_file(&file)) {
            Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()),
            removed => removed,
        }
    }
}
