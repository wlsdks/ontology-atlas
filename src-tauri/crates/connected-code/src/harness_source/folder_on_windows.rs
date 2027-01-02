//! [`super::folder`] on Windows: nothing is asked of a path of the code folder, so a link in it is never
//! followed, and where one stands is told.

use std::fs;
use std::ops::ControlFlow;
use std::path::{Path, PathBuf};

use confined_files::{NameKind, WalkRefusal, Walked, WalkedFolder, WalkedFor};

use super::{NameOf, NotListed, NotThere};

/// A code folder whose grant was just asked, open for one pass over it.
#[derive(Debug)]
pub struct CodeFolder {
    walked: WalkedFolder,
}

/// A file or a folder inside the code folder, open already.
pub(crate) struct Place {
    walked: Walked,
}

impl CodeFolder {
    /// The folder is one whose grant was just asked.
    pub fn open(root: &Path) -> Result<Self, String> {
        WalkedFolder::open(root)
            .map(|walked| Self { walked })
            .map_err(|refusal| {
                log::warn!("a connected code folder was not opened: {refusal}");
                match refusal {
                    WalkRefusal::Missing | WalkRefusal::NotAFolder => "harness-source-missing",
                    _ => "harness-source-unavailable",
                }
                .to_string()
            })
    }

    pub(crate) fn place(&self, requested: &Path) -> Result<Place, NotThere> {
        let walked = self.walked.at(requested, WalkedFor::Reading)?;
        Ok(Place { walked })
    }

    /// [`Self::place`] of a name whose text nobody asks for: where it is below the folder.
    pub(crate) fn asked(&self, requested: &Path) -> Result<PathBuf, NotThere> {
        let walked = self.walked.at(requested, WalkedFor::Asking)?;
        Ok(walked.relative().to_path_buf())
    }

    /// A link is told as one before anybody asks where it leads, so no missing name is behind one.
    #[expect(clippy::unused_self, reason = "the other systems ask the folder")]
    pub(crate) fn is_behind_a_link(&self, _requested: &Path) -> bool {
        false
    }
}

impl Place {
    /// Its path below the folder, with no link on it and a short name as the long one.
    pub(crate) fn relative(&self) -> &Path {
        self.walked.relative()
    }

    pub(crate) fn is_folder(&self) -> bool {
        self.walked.is_folder()
    }

    /// The file by the handle it was judged by.
    pub(crate) fn open(&self) -> Result<fs::File, String> {
        self.walked.file().map_err(|error| {
            format!(
                "harness-read-failed: {}: {error}",
                self.relative().display()
            )
        })
    }

    /// Calls `take` with each name in the folder, in no order, until it fails.
    pub(crate) fn each_name(
        &self,
        mut take: impl FnMut(Option<&str>, NameOf) -> Result<(), String>,
    ) -> Result<(), NotListed> {
        let ended = self.walked.each_name(|name, kind| {
            let what = match kind {
                NameKind::File => NameOf::File,
                // What lies in a folder of the cloud is asked for and refused by its own name.
                NameKind::Folder | NameKind::CloudFolder => NameOf::Folder,
                NameKind::Link => NameOf::Link,
                NameKind::Cloud => NameOf::InTheCloud,
                NameKind::Other => NameOf::Unreadable,
            };
            match take(name.to_str(), what) {
                Ok(()) => ControlFlow::Continue(()),
                Err(refused) => ControlFlow::Break(refused),
            }
        });
        match ended {
            Ok(None) => Ok(()),
            Ok(Some(refused)) => Err(NotListed::Refused(refused)),
            Err(WalkRefusal::Io(error)) => Err(NotListed::Failed(error)),
            Err(other) => Err(NotListed::Failed(std::io::Error::other(other))),
        }
    }
}

impl From<WalkRefusal> for NotThere {
    fn from(refusal: WalkRefusal) -> Self {
        match refusal {
            WalkRefusal::Missing | WalkRefusal::NotAFolder => Self::Missing,
            WalkRefusal::Link => Self::Link,
            WalkRefusal::Cloud => Self::InTheCloud,
            WalkRefusal::Moved => Self::Changed,
            WalkRefusal::Io(error) => Self::Failed(error),
        }
    }
}
