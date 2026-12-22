//! The ticked files, as Git lists them now.

use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::Path;

use super::{FileChosen, FileNamed, FileNotAllowed};
use crate::git::repository_files::{ChangedFile, Judged, Listing, Mode, is_stored_by_git};

pub(super) struct Chosen {
    pub(super) files: Vec<ChangedFile>,
    /// As the page sent them, in the order of `files`.
    stamps: Vec<String>,
}

impl Chosen {
    /// The files `asked` for among those of `listing`. The error names those it does not have as
    /// they were shown, and none when nothing was asked for: Git would take that for everything.
    pub(super) fn among(listing: &Listing, asked: &[FileChosen]) -> Result<Self, Vec<String>> {
        let listed: BTreeMap<&str, &ChangedFile> = listing
            .files
            .iter()
            .map(|file| (file.path.as_str(), file))
            .collect();
        let asked: BTreeMap<&str, &FileChosen> =
            asked.iter().map(|it| (it.path.as_str(), it)).collect();
        let mut chosen = Self {
            files: Vec::new(),
            stamps: Vec::new(),
        };
        let mut unlisted = Vec::new();
        for (path, asked) in asked {
            match listed.get(path) {
                Some(file) if file.old_path == asked.old_path => {
                    chosen.files.push((*file).clone());
                    chosen.stamps.push(asked.stamp.clone());
                }
                _ => unlisted.push(path.to_string()),
            }
        }
        if chosen.files.is_empty() || !unlisted.is_empty() {
            return Err(unlisted);
        }
        Ok(chosen)
    }

    /// The names whose file the commit takes from the disk.
    pub(super) fn on_disk(&self) -> Vec<&str> {
        let files = self.files.iter();
        let stand = files.filter(|file| file.disk_mode != Mode::Nothing);
        stand.map(|file| file.path.as_str()).collect()
    }

    /// The names the commit holds no more.
    pub(super) fn gone(&self) -> Vec<&str> {
        let files = self.files.iter();
        let deleted = files.filter(|file| file.disk_mode == Mode::Nothing);
        let deleted = deleted.map(|file| file.path.as_str());
        let old = self
            .files
            .iter()
            .filter_map(|file| file.old_path.as_deref());
        deleted.chain(old).collect()
    }

    /// The files that may not be committed one by one, each with its reason.
    pub(super) fn not_allowed(&self, judged: &Judged) -> Vec<FileNotAllowed> {
        let files = self.files.iter();
        files
            .filter_map(|file| {
                Some(FileNotAllowed {
                    path: file.path.clone(),
                    why: judged.no_tick(file)?,
                })
            })
            .collect()
    }

    /// The files whose stamp in `seen` is not the one the page was shown.
    pub(super) fn unlike(&self, seen: &[String]) -> Vec<String> {
        let files = self.files.iter().zip(self.stamps.iter().zip(seen));
        files
            .filter(|(_, (shown, seen))| shown != seen)
            .map(|(file, _)| file.path.clone())
            .collect()
    }

    pub(super) fn names(&self) -> BTreeSet<&str> {
        self.gone().into_iter().chain(self.on_disk()).collect()
    }

    /// The names a commit with paths takes. A name stands for everything below it as well, so a
    /// file that is a folder now is left out where a chosen file lies in the folder: Git takes the
    /// old file away with that one, and cannot read a folder.
    pub(super) fn given_to_git(&self, repo_root: &Path) -> Vec<&str> {
        let names = self.names();
        let holds_a_chosen_file = |name: &str| {
            let below = format!("{name}/");
            let mut after = names.range(below.as_str()..);
            after.next().is_some_and(|next| next.starts_with(&below))
        };
        let is_folder = |name: &str| {
            let place = repo_root.join(name);
            fs::symlink_metadata(&place).is_ok_and(|it| it.is_dir()) && !is_stored_by_git(&place)
        };
        let given = names.iter().copied();
        given
            .filter(|name| !(holds_a_chosen_file(name) && is_folder(name)))
            .collect()
    }

    /// `names` as files: the two names of a chosen rename are one.
    pub(super) fn files_named<'a>(
        &self,
        names: impl IntoIterator<Item = &'a str>,
    ) -> Vec<FileNamed> {
        let renamed: BTreeMap<&str, &ChangedFile> = self
            .files
            .iter()
            .flat_map(|file| {
                let names = file.old_path.iter().chain([&file.path]);
                names.map(move |name| (name.as_str(), file))
            })
            .collect();
        let files: BTreeSet<FileNamed> = names
            .into_iter()
            .map(|name| {
                renamed.get(name).map_or_else(
                    || FileNamed {
                        path: name.to_string(),
                        old_path: None,
                    },
                    |file| FileNamed {
                        path: file.path.clone(),
                        old_path: file.old_path.clone(),
                    },
                )
            })
            .collect();
        files.into_iter().collect()
    }
}
