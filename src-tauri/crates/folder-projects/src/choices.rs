//! The choice of each picked folder: on the disk, and here where it could not be written there.

use std::collections::HashMap;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, OnceLock, PoisonError};

use confined_files::StoredError;

use crate::kept::{self, KeptFolder, NotWritten, kept_folders, kept_of};
use crate::opened::NotOpened;

#[derive(Default)]
pub(crate) struct Choices {
    file: OnceLock<PathBuf>,
    /// They last until Atlas quits, or until a later change of theirs is written.
    unsaved: Mutex<HashMap<PathBuf, KeptFolder>>,
    /// The folders being taken off the list, `None` for all of them: nothing of them is kept, opened or
    /// changed any more.
    leaving: Mutex<Vec<Option<PathBuf>>>,
}

/// Until it is dropped, the folder it was made for is leaving.
pub(crate) struct Leaves<'a> {
    choices: &'a Choices,
    folder: Option<PathBuf>,
}

impl Drop for Leaves<'_> {
    fn drop(&mut self) {
        let mut leaving = self.choices.leaving();
        if let Some(at) = leaving.iter().position(|one| *one == self.folder) {
            leaving.swap_remove(at);
        }
    }
}

/// Where a change begins when no choice is kept.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Start {
    /// It is the first one.
    Anew,
    /// There is nothing to change, as another Atlas took the folder off its list.
    Never,
}

impl Choices {
    pub(crate) fn keep_in(&self, file: PathBuf) {
        let _ = self.file.set(file);
    }

    pub(crate) fn leaves(&self, folder: Option<&Path>) -> Leaves<'_> {
        let folder = folder.map(Path::to_path_buf);
        self.leaving().push(folder.clone());
        Leaves {
            choices: self,
            folder,
        }
    }

    pub(crate) fn is_leaving(&self, folder: &Path) -> bool {
        let leaving = self.leaving();
        (leaving.iter()).any(|one| one.as_deref().is_none_or(|one| one == folder))
    }

    pub(crate) fn of(&self, folder: &Path) -> Option<KeptFolder> {
        if self.is_leaving(folder) {
            return None;
        }
        let unsaved = self.unsaved().get(folder).cloned();
        unsaved.or_else(|| kept_of(self.file.get()?, folder))
    }

    pub(crate) fn is_saved(&self, folder: &Path) -> bool {
        self.file.get().is_some() && !self.unsaved().contains_key(folder)
    }

    pub(crate) fn all(&self) -> io::Result<Vec<KeptFolder>> {
        let mut folders = match self.file.get() {
            Some(file) => kept_folders(file)?,
            None => Vec::new(),
        };
        let unsaved = self.unsaved();
        folders.retain(|one| !unsaved.contains_key(&one.folder));
        folders.extend(unsaved.values().cloned());
        Ok(folders)
    }

    /// The folder whose choice has an open project at `place` or around it; of several, the nearest one
    /// round it, then the one that was opened last, as each change is kept behind the others.
    /// O(kept projects).
    pub(crate) fn around(&self, place: &Path) -> Option<PathBuf> {
        let folders = self.all().ok()?;
        let round = (folders.into_iter().enumerate()).filter_map(|(at, kept)| {
            let depth = (kept.open())
                .filter(|project| place.starts_with(project))
                .map(|project| project.components().count())
                .max()?;
            Some((depth, at, kept.folder))
        });
        round.max().map(|(_, _, folder)| folder)
    }

    /// Changes the choice in `folder` and answers it. What waits here goes before what the disk holds,
    /// which is older; `open` is what the person sees where the disk cannot be read either.
    pub(crate) fn change(
        &self,
        folder: &Path,
        start: Start,
        open: Option<&KeptFolder>,
        change: impl Fn(&mut KeptFolder) -> Result<(), NotOpened>,
    ) -> Result<KeptFolder, NotOpened> {
        if self.is_leaving(folder) {
            return Err(NotOpened::NotChosenBefore);
        }
        let first = || (start == Start::Anew).then(|| KeptFolder::of(folder));
        let changed = |kept: Option<KeptFolder>| {
            let mut kept = kept.or_else(first).ok_or(NotOpened::NotChosenBefore)?;
            change(&mut kept)?;
            Ok(kept)
        };
        let waiting = self.unsaved().get(folder).cloned();
        if let Some(file) = self.file.get() {
            let mut written = None;
            let saved = kept::change(file, folder, |on_disk| {
                let kept = changed(waiting.clone().or(on_disk))?;
                written = Some(kept.clone());
                Ok(kept)
            });
            match (saved, written) {
                (Ok(()), Some(kept)) => {
                    self.unsaved().remove(folder);
                    return Ok(kept);
                }
                (Err(NotWritten::Refused(why)), _) => return Err(why),
                (Err(NotWritten::Stored(why)), _) => {
                    log::error!("the choice of projects is not kept: {why}");
                }
                (Ok(()), None) => {}
            }
        }
        let on_disk = || kept_of(self.file.get()?, folder);
        let kept = changed(waiting.or_else(on_disk).or_else(|| open.cloned()))?;
        self.unsaved().insert(folder.to_path_buf(), kept.clone());
        Ok(kept)
    }

    /// Whether [`Self::all`] is every one there is, as this build can tell.
    pub(crate) fn are_all_known(&self) -> io::Result<bool> {
        let file = self.file.get();
        file.map_or(Ok(true), |file| kept::is_every_folder_known(file))
    }

    /// Whether a newer Atlas's record names `folder`, or stands where every choice is meant.
    pub(crate) fn is_held_by_newer(&self, folder: Option<&Path>) -> io::Result<bool> {
        let file = self.file.get();
        file.map_or(Ok(false), |file| kept::is_named_by_newer(file, folder))
    }

    /// Drops the choice in `folder`, or every choice.
    pub(crate) fn forget(&self, folder: Option<&Path>) -> Result<(), StoredError> {
        if let Some(file) = self.file.get() {
            kept::forget(file, folder)?;
        }
        self.unsaved()
            .retain(|kept, _| folder.is_some_and(|folder| kept != folder));
        Ok(())
    }

    /// What [`Self::forget`] dropped. One the disk does not take waits here.
    pub(crate) fn put_back(&self, dropped: Vec<KeptFolder>) {
        for kept in dropped {
            let saved = self
                .file
                .get()
                .is_some_and(|file| kept::change(file, &kept.folder, |_| Ok(kept.clone())).is_ok());
            if !saved {
                self.unsaved().insert(kept.folder.clone(), kept);
            }
        }
    }

    fn leaving(&self) -> MutexGuard<'_, Vec<Option<PathBuf>>> {
        self.leaving.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn unsaved(&self) -> MutexGuard<'_, HashMap<PathBuf, KeptFolder>> {
        self.unsaved.lock().unwrap_or_else(PoisonError::into_inner)
    }
}
