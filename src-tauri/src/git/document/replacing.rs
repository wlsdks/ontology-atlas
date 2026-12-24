//! The step of a restore that changes the file, done as Discard does it: what stood there is held for
//! Put back, or goes where the person agreed to once they were told that there is no room.

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use super::RestoreOver;
use crate::app_shell::trash::Trash;
use crate::coded_error::coded;
use crate::git::classify::first_nonempty_line;
use crate::git::discard::{clear, left};
use crate::git::held_text::{
    Act, Aside, Left, Standing, Taking, is_free, move_exclusively, on_another_disk,
};
use crate::git::runner::{run_git, run_git_write};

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
    pub(super) over: RestoreOver,
    pub(super) is_withheld: bool,
}

#[derive(Debug, PartialEq, Eq)]
pub(super) enum Replaced {
    Done {
        put_back: Option<u32>,
        is_trashed: bool,
        /// Another file stands there than before.
        is_another: bool,
    },
    /// Nothing changed: the person has not agreed yet that the text goes there.
    NoRoom(Unheld),
}

/// Where the replaced file is until the version stands.
enum Before {
    Nothing,
    Aside(Aside),
    /// `None` when the system does not tell the place.
    Trashed(Option<PathBuf>),
}

impl Replacing<'_> {
    pub(super) fn run(&self, trash: &dyn Trash) -> Result<Replaced, String> {
        let mut taking = Taking::begin(Act::Discard, self.repo_root);
        let before = if self.seen == Left::Nothing {
            if !is_free(self.repo_root, self.path) {
                return Err(coded("restore-place-taken", ""));
            }
            // It takes no room.
            let _ = taking.hold(self.path, Standing::Nothing, self.is_withheld);
            Before::Nothing
        } else {
            let aside = Aside::take(self.repo_root, self.path, Act::Discard).map_err(|error| {
                on_another_disk(&error).unwrap_or_else(|| coded("git-restore-failed", error))
            })?;
            // Only now can nobody write it any more, so only now is it the text that was checked.
            if !self.seen.is_still(&aside.standing()) {
                aside.give_back()?;
                return Err(coded("restore-changed-since", ""));
            }
            let is_held = Standing::read(aside.top(), self.path)
                .is_some_and(|was| taking.hold(self.path, was, self.is_withheld));
            match self.unheld(trash).filter(|_| !is_held) {
                Some(goes) if self.agreed() != Some(goes) => {
                    aside.give_back()?;
                    return Ok(Replaced::NoRoom(goes));
                }
                Some(Unheld::Trash) => {
                    aside.give_back()?;
                    let place = trash.take(&self.repo_root.join(self.path));
                    let refused = |reason| coded("restore-trash-refused", reason);
                    Before::Trashed(place.map_err(refused)?)
                }
                None | Some(Unheld::Lost) => Before::Aside(aside),
            }
        };
        if let Err(error) = self.write() {
            self.give_back(before)?;
            return Err(error);
        }
        let after = self.left();
        let is_another = !self.seen.is_still(&after);
        let put_back = is_another.then(|| taking.finish(|_| after.clone()));
        let is_trashed = matches!(before, Before::Trashed(_));
        if let Before::Aside(aside) = before {
            aside.throw_away();
        }
        Ok(Replaced::Done {
            put_back: put_back.flatten(),
            is_trashed,
            is_another,
        })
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

    fn write(&self) -> Result<(), String> {
        let source = format!("--source={}", self.source);
        let args = [
            "restore",
            &source,
            "--worktree",
            "--staged",
            "--",
            self.path,
        ];
        let error = match run_git_write(self.repo_root, &args) {
            Ok(run) if run.success => return Ok(()),
            Ok(run) => coded(
                "git-restore-failed",
                first_nonempty_line(&run.stderr).unwrap_or_default(),
            ),
            // Ended at its limit it may have written the file.
            Err(error) => error,
        };
        clear(self.repo_root, self.source, self.path);
        Err(error)
    }

    /// What Git left at the place, and [`Left::Unknown`] when somebody wrote there since.
    fn left(&self) -> Left {
        let as_git_stores_it = left(self.repo_root, self.source, self.path);
        if as_git_stores_it != Left::Unknown {
            return as_git_stores_it;
        }
        // A version whose line ends Git would now store otherwise still has its own bytes.
        let before = Left::read(self.repo_root, self.path);
        let is_same = self.has_the_bytes().unwrap_or(false);
        if is_same && before.is_still(&Left::read(self.repo_root, self.path)) {
            before
        } else {
            Left::Unknown
        }
    }

    fn has_the_bytes(&self) -> Result<bool, String> {
        let version = format!("{}:{}", self.source, self.path);
        let version = run_git(self.repo_root, &["rev-parse", "--verify", &version])?;
        let hash = ["hash-object", "--no-filters", "--", self.path];
        let file = run_git(self.repo_root, &hash)?;
        Ok(version.success && file.success && version.stdout == file.stdout)
    }

    fn give_back(&self, before: Before) -> Result<(), String> {
        match before {
            Before::Nothing => Ok(()),
            Before::Aside(aside) => aside.give_back(),
            Before::Trashed(place) => {
                let to = self.repo_root.join(self.path);
                let is_back = place.is_some_and(|place| move_exclusively(&place, &to).is_ok());
                is_back
                    .then_some(())
                    .ok_or_else(|| coded("restore-file-trashed", self.path))
            }
        }
    }
}
