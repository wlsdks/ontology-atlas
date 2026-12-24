//! The step of a restore that changes the file, done as Discard does it: what stood there is held for
//! Put back, or goes where the person agreed to once they were told that there is no room.

use std::io::ErrorKind;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use super::RestoreOver;
use crate::app_shell::trash::Trash;
use crate::coded_error::coded;
use crate::git::discard::unstage;
use crate::git::held_text::{
    Act, Aside, Left, Standing, Taking, Version, is_free, is_on_the_disk_of_git, move_exclusively,
    on_another_disk,
};
use crate::git::repository_files::{AS_SPELLED, printed, printed_by_write};

#[cfg(test)]
mod tests;

/// Where a text goes that no commit has and there is no room to hold.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Unheld {
    Trash,
    /// Nothing can keep it.
    Lost,
}

/// One document and the version that takes its place.
pub(super) struct Replacing<'a> {
    pub(super) repo_root: &'a Path,
    /// From the top of the repository.
    pub(super) path: &'a str,
    /// A commit, or `HEAD`.
    pub(super) source: &'a str,
    /// What stood there when the document was checked.
    pub(super) seen: Left,
    pub(super) staged: Staged,
    pub(super) over: RestoreOver,
    pub(super) is_withheld: bool,
}

/// What Git's index had of the document before the restore.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Staged {
    /// The last commit's text, or nothing of a file that Git does not know.
    Nothing,
    Changed,
    New,
}

#[derive(Debug, PartialEq, Eq)]
pub(super) enum Replaced {
    Done(Done),
    /// Nothing changed: the person has not agreed yet that the text goes there.
    NoRoom(Unheld),
}

#[derive(Debug, PartialEq, Eq)]
pub(super) struct Done {
    pub(super) put_back: Option<u32>,
    pub(super) is_trashed: bool,
    /// Another file stands there than before.
    pub(super) is_another: bool,
    /// The index kept the version, since another Git held it all the while.
    pub(super) is_still_staged: bool,
}

/// Where the replaced file is until the version stands.
enum Taken {
    /// The document had been deleted.
    Nothing,
    Aside(Aside),
    /// In its place, since the Git folder lies on another disk and no rename takes it there whole.
    /// Put back could not move the version away there either, so nothing is held.
    InPlace,
    /// `None` when the system does not tell the place.
    Trashed(Option<PathBuf>),
}

impl Replacing<'_> {
    pub(super) fn run(&self, trash: &dyn Trash) -> Result<Replaced, String> {
        self.replace(self.take()?, trash)
    }

    fn take(&self) -> Result<Taken, String> {
        if self.seen == Left::Nothing {
            if !is_free(self.repo_root, self.path) {
                return Err(coded("restore-place-taken", ""));
            }
            return Ok(if is_on_the_disk_of_git(self.repo_root) {
                Taken::Nothing
            } else {
                Taken::InPlace
            });
        }
        match Aside::take(self.repo_root, self.path, self.act()) {
            // Only now can nobody write it any more, so only now is it the text that was checked.
            Ok(aside) if self.seen.is_still(&aside.standing()) => Ok(Taken::Aside(aside)),
            Ok(aside) => {
                aside.give_back()?;
                Err(coded("restore-changed-since", ""))
            }
            Err(error) if on_another_disk(&error).is_some() => {
                self.refuse_another()?;
                Ok(Taken::InPlace)
            }
            Err(error) => Err(coded("git-restore-failed", error)),
        }
    }

    fn refuse_another(&self) -> Result<(), String> {
        let now = Left::read(self.repo_root, self.path);
        if self.seen.is_still(&now) {
            Ok(())
        } else {
            Err(coded("restore-changed-since", ""))
        }
    }

    fn replace(&self, taken: Taken, trash: &dyn Trash) -> Result<Replaced, String> {
        let mut taking = Taking::begin(self.act(), self.repo_root);
        let mut hold = |was| taking.hold(self.path, was, self.is_withheld);
        let is_kept = match &taken {
            Taken::Nothing => hold(Standing::Nothing),
            Taken::Aside(aside) => Standing::read(aside.top(), self.path).is_some_and(hold),
            Taken::InPlace | Taken::Trashed(_) => self.seen == Left::Nothing,
        };
        let goes = self.unheld(trash).filter(|_| !is_kept);
        if let Some(goes) = goes
            && self.agreed() != Some(goes)
        {
            self.give_back(taken)?;
            return Ok(Replaced::NoRoom(goes));
        }
        let taken = if goes == Some(Unheld::Trash) {
            self.give_back(taken)?;
            let place = trash.take(&self.repo_root.join(self.path));
            Taken::Trashed(place.map_err(|reason| coded("restore-trash-refused", reason))?)
        } else {
            taken
        };
        let after = match self.write(&taken) {
            Ok(after) => after,
            Err(error) => {
                self.give_back(taken)?;
                return Err(error);
            }
        };
        let is_another = !self.seen.is_still(&after);
        let put_back = is_another.then(|| taking.finish(|_| after.clone()));
        let is_trashed = matches!(taken, Taken::Trashed(_));
        if let Taken::Aside(aside) = taken {
            aside.throw_away();
        }
        Ok(Replaced::Done(Done {
            put_back: put_back.flatten(),
            is_trashed,
            is_another,
            is_still_staged: (self.act() == Act::Restore || self.staged != Staged::Nothing)
                && self.unstage().is_err(),
        }))
    }

    fn act(&self) -> Act {
        if self.source == "HEAD" {
            Act::Discard
        } else {
            Act::Restore
        }
    }

    /// Where the text goes when it is not held; `None` for one that the last commit has.
    fn unheld(&self, trash: &dyn Trash) -> Option<Unheld> {
        match self.over {
            RestoreOver::Unchanged => None,
            _ if trash.is_here() && !self.is_withheld => Some(Unheld::Trash),
            _ => Some(Unheld::Lost),
        }
    }

    fn agreed(&self) -> Option<Unheld> {
        match self.over {
            RestoreOver::Unheld { goes, .. } => Some(goes),
            _ => None,
        }
    }

    /// The version of another commit is in the index for as long as the file is aside, so that a
    /// later run of Atlas can tell it from what somebody wrote. On an error nothing has changed.
    fn write(&self, taken: &Taken) -> Result<Left, String> {
        let as_restore = |error: String| {
            let codes = ["git-command-failed", "git-discard-failed"];
            let detail = codes.iter().find_map(|code| error.strip_prefix(code));
            let restore = |detail| format!("git-restore-failed{detail}");
            detail.map(restore).unwrap_or(error)
        };
        let version =
            Version::beside(self.repo_root, self.source, self.path).map_err(as_restore)?;
        let version = version.ok_or_else(|| coded("restore-source-missing", ""))?;
        let entry = match self.act() {
            Act::Restore => Some(self.entry().map_err(as_restore)?),
            _ => None,
        };
        if entry.is_some() {
            unstage(self.repo_root, Some(self.source), &[self.path]).map_err(as_restore)?;
        }
        let place = self.repo_root.join(self.path);
        let placed = match taken {
            Taken::InPlace if self.seen != Left::Nothing => {
                self.refuse_another().map(|()| version.replace(&place))
            }
            _ => Ok(version.place(&place)),
        };
        let placed = placed.and_then(|placed| {
            placed.map_err(|error| match error.kind() {
                ErrorKind::AlreadyExists => coded("restore-place-taken", ""),
                _ => coded("git-restore-failed", error),
            })
        });
        placed.inspect_err(|_| {
            if let Some(entry) = entry
                && let Err(error) = self.stage_again(&entry)
            {
                log::warn!("git: what was staged of a document is not again: {error}");
            }
        })
    }

    /// What the index has of the document, as Git takes it back.
    fn entry(&self) -> Result<Vec<u8>, String> {
        let list = ["ls-files", "--stage", "--full-name", "-z", "--", self.path];
        printed(self.repo_root, &[&AS_SPELLED[..], &list].concat(), b"")
    }

    fn stage_again(&self, entry: &[u8]) -> Result<(), String> {
        let remove = ["update-index", "--force-remove", "--", self.path];
        let give = ["update-index", "-z", "--index-info"];
        let args = if entry.is_empty() { &remove[..] } else { &give };
        let args = [&AS_SPELLED[..], args].concat();
        printed_by_write(self.repo_root, &args, entry).map(|_| ())
    }

    /// The last commit's entry in the index again, so that the replaced text, put back, meets no
    /// third one there. A file that was new to Git stays named to it.
    fn unstage(&self) -> Result<(), String> {
        let said = unstage(self.repo_root, Some("HEAD"), &[self.path]).and_then(|()| {
            if self.staged != Staged::New {
                return Ok(());
            }
            let add = ["add", "--intent-to-add", "--force", "--", self.path];
            printed_by_write(self.repo_root, &[&AS_SPELLED[..], &add].concat(), b"").map(|_| ())
        });
        said.inspect_err(|error| log::warn!("git: a restored document stays staged: {error}"))
    }

    fn give_back(&self, taken: Taken) -> Result<(), String> {
        match taken {
            Taken::Nothing | Taken::InPlace => Ok(()),
            Taken::Aside(aside) => aside.give_back(),
            Taken::Trashed(place) => {
                let to = self.repo_root.join(self.path);
                let is_back = place.is_some_and(|place| move_exclusively(&place, &to).is_ok());
                is_back
                    .then_some(())
                    .ok_or_else(|| coded("restore-file-trashed", self.path))
            }
        }
    }
}
