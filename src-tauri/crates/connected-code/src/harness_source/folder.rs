//! The code folder a read works in, and where a name asked of it really is. On Unix that is asked of
//! the real path, by links too, and the file is opened after it with none followed. Windows
//! (`folder_on_windows.rs`) opens each name on the way as itself, since asking there for the real
//! path of a link calls the computer it leads to.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use super::read::open_no_follow;
use super::{NameOf, NotListed, NotThere, is_missing};

/// A code folder whose grant was just asked, open for one pass over it.
#[derive(Debug)]
pub struct CodeFolder {
    root: PathBuf,
}

/// A file or a folder inside the code folder.
pub(crate) struct Place {
    root: PathBuf,
    canonical: PathBuf,
    relative: PathBuf,
}

impl CodeFolder {
    /// Windows opens the folder here, which can fail; elsewhere each read does.
    pub fn open(root: &Path) -> Result<Self, String> {
        let root = root.to_path_buf();
        Ok(Self { root })
    }

    pub(crate) fn place(&self, requested: &Path) -> Result<Place, NotThere> {
        let canonical =
            confined_files::verbatim::canonicalize(self.root.join(requested)).map_err(|error| {
                if is_missing(&error) {
                    NotThere::Missing
                } else {
                    NotThere::Failed(error)
                }
            })?;
        let relative = canonical
            .strip_prefix(&self.root)
            .map_err(|_| NotThere::Outside)?
            .to_path_buf();
        Ok(Place {
            root: self.root.clone(),
            canonical,
            relative,
        })
    }

    /// [`Self::place`] of a name whose text nobody asks for: where it is below the folder.
    pub(crate) fn asked(&self, requested: &Path) -> Result<PathBuf, NotThere> {
        self.place(requested).map(|place| place.relative)
    }

    /// Whether a missing name is one only because a link on the way leads nowhere.
    pub(crate) fn is_behind_a_link(&self, requested: &Path) -> bool {
        let mut at = self.root.clone();
        for part in requested.components() {
            at.push(part);
            match fs::symlink_metadata(&at) {
                Ok(metadata) if metadata.file_type().is_symlink() => return true,
                Ok(_) => {}
                Err(_) => return false,
            }
        }
        false
    }
}

impl Place {
    /// Its path below the folder, with no link on it.
    pub(crate) fn relative(&self) -> &Path {
        &self.relative
    }

    pub(crate) fn is_folder(&self) -> bool {
        self.canonical.is_dir()
    }

    /// The file, opened with no link followed: one put on its path since is refused.
    pub(crate) fn open(&self) -> Result<fs::File, String> {
        open_no_follow(&self.root, &self.relative)
    }

    /// Calls `take` with each name in the folder, in no order, until it fails.
    pub(crate) fn each_name(
        &self,
        mut take: impl FnMut(Option<&str>, NameOf) -> Result<(), String>,
    ) -> Result<(), NotListed> {
        let failed = |error: io::Error| NotListed::Failed(error);
        for entry in fs::read_dir(&self.canonical).map_err(failed)? {
            let entry = entry.map_err(failed)?;
            let what = match entry.file_type() {
                Ok(kind) if kind.is_file() => NameOf::File,
                Ok(kind) if kind.is_dir() => NameOf::Folder,
                // A link among them: it is read only where somebody asks for its name.
                _ => NameOf::Unlisted,
            };
            take(entry.file_name().to_str(), what).map_err(NotListed::Refused)?;
        }
        Ok(())
    }
}
