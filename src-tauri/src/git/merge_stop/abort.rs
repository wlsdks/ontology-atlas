//! What `git merge --abort` would take with it, before it runs, and the abort that loses none of it
//! unsaid.
//!
//! Git takes back everything the index holds, whoever staged it. So each staged file is compared with
//! what the merge itself made: what the merge brought may go, what a person staged elsewhere is taken
//! out of the index first and stays on disk, and an edit on top of the merge is held for Put back.

use std::collections::BTreeSet;
use std::fs;
use std::path::Path;
use std::sync::LazyLock;

use confined_files::sha256_hex;

use super::entries::{Entries, Entry, tree};
use super::stopped::{Conflict, InIndex, Merged, Stopped};
use crate::git::held_files::{HeldFiles, bytes_of, readable};
use crate::git::held_text::{Left, Standing, has_room};

mod press;

pub(super) use press::{ABORT, Aborted, abort};

/// A file whose edit goes and is held.
#[derive(Debug, Clone, PartialEq, Eq)]
struct Kept {
    path: String,
    /// The edit is not staged, and Git refuses to abort over it: it is set aside first.
    is_unstaged: bool,
}

/// What an abort does beyond taking back what the merge brought.
#[derive(Debug, Default)]
pub(super) struct Plan {
    /// The files in conflict whose text goes for good.
    pub(super) conflicted: Vec<String>,
    /// Those of them that were settled and edited again, over which Git refuses to abort.
    edited_again: Vec<String>,
    kept: Vec<Kept>,
    /// The person's own staged files, which the merge left alone, each with what the index gets in
    /// place of it.
    unstaged: Vec<(String, Option<Entry>)>,
    /// What only a person can move out of the way.
    pub(super) waits: BTreeSet<String>,
}

impl Plan {
    pub(super) fn read(
        repo_root: &Path,
        stopped: &Stopped,
        merged: &Merged,
    ) -> Result<Self, String> {
        let committed = tree(repo_root, &stopped.head)?;
        let mut plan = Reading {
            repo_root,
            stopped,
            merged,
            committed: &committed,
            held: HeldFiles::of(repo_root),
            plan: Self::default(),
        };
        plan.compare();
        plan.look_for_what_is_in_the_way()?;
        Ok(plan.plan)
    }

    pub(super) fn kept(&self) -> Vec<String> {
        self.kept.iter().map(|kept| kept.path.clone()).collect()
    }

    /// Adds to [`Self::waits`] what the store cannot take.
    pub(super) fn find_room(&mut self, repo_root: &Path) {
        let mut bytes = 0;
        for Kept { path, .. } in &self.kept {
            match Standing::read(repo_root, path) {
                Some(text) if has_room(bytes + text.len()) => bytes += text.len(),
                _ => {
                    self.waits.insert(path.clone());
                }
            }
        }
    }

    /// The files the abort changes that no commit and no side of the merge holds.
    fn named(&self) -> impl Iterator<Item = &str> {
        let kept = self.kept.iter().map(|kept| kept.path.as_str());
        self.conflicted.iter().map(String::as_str).chain(kept)
    }

    /// Equal only for a question about the same merge, the same files and the same texts. It is made
    /// with a key of this process and tells nothing of them.
    pub(super) fn question(&self, repo_root: &Path, stopped: &Stopped, merged: &Merged) -> String {
        static KEY: LazyLock<String> =
            LazyLock::new(|| format!("{}{}", uuid::Uuid::new_v4(), uuid::Uuid::new_v4()));
        let texts: Vec<_> = self
            .named()
            .map(|path| {
                let staged = stopped.index.entries.get(path);
                (path, Left::read(repo_root, path), staged)
            })
            .collect();
        let of = (&stopped.head, &stopped.heads, &merged.tree);
        let whole = format!("{} {of:?} {self:?} {texts:?}", *KEY);
        sha256_hex(whole.as_bytes())
    }
}

struct Reading<'a> {
    repo_root: &'a Path,
    stopped: &'a Stopped,
    merged: &'a Merged,
    committed: &'a Entries,
    held: HeldFiles<'a>,
    plan: Plan,
}

impl Reading<'_> {
    fn compare(&mut self) {
        let stopped = self.stopped;
        let names = self.committed.keys().chain(stopped.index.entries.keys());
        let names: BTreeSet<&String> = names.chain(stopped.conflicts.keys()).collect();
        for path in names {
            let staged = stopped.index.entries.get(path);
            let committed = self.committed.get(path);
            if let Some(conflict) = stopped.conflicts.get(path) {
                self.in_conflict(path, conflict, committed);
            } else if staged != committed {
                self.staged(path, staged, committed);
            }
        }
    }

    /// Whether the file on disk is not what the index says.
    fn is_edited(&self, path: &str, staged: Option<&Entry>) -> bool {
        if staged.is_some() {
            self.stopped.edited.contains(path)
        } else {
            self.stopped.stands(&self.held, path)
        }
    }

    fn in_conflict(&mut self, path: &str, conflict: &Conflict, committed: Option<&Entry>) {
        let InIndex::Settled(staged) = &conflict.in_index else {
            self.plan.conflicted.push(path.to_string());
            return;
        };
        let is_edited = self.is_edited(path, staged.as_ref());
        if is_edited {
            self.plan.edited_again.push(path.to_string());
        }
        // One settled as the last commit has it loses nothing.
        if is_edited || staged.as_ref() != committed {
            self.plan.conflicted.push(path.to_string());
        }
    }

    fn staged(&mut self, path: &str, staged: Option<&Entry>, committed: Option<&Entry>) {
        // The folder of another repository stands as it is, whatever commit the index names.
        if [staged, committed]
            .into_iter()
            .flatten()
            .any(Entry::is_repository)
        {
            return;
        }
        let made = self.merged.entries.get(path);
        let is_edited = self.is_edited(path, staged);
        // A name Atlas cannot spell is one it cannot give back either.
        let is_foreseen = !path.contains('\u{FFFD}');
        let plan = &mut self.plan;
        let path = path.to_string();
        if staged == made {
            let comes_back = committed.is_some();
            let is_gone = fs::symlink_metadata(self.repo_root.join(&path)).is_err();
            // A file the merge brought and somebody deleted is gone after the abort too.
            if is_edited && (comes_back || !is_gone) {
                if is_foreseen {
                    plan.kept.push(Kept {
                        path,
                        is_unstaged: true,
                    });
                } else {
                    plan.waits.insert(path);
                }
            }
            return;
        }
        // Then the disk has another text than the index, and to put either away would lose it.
        let is_split = is_edited && staged.is_some_and(|staged| !staged.is_empty());
        let is_untouched_by_the_merge = made == committed;
        if !is_foreseen || is_split {
            plan.waits.insert(path);
        } else if is_untouched_by_the_merge {
            plan.unstaged.push((path, committed.cloned()));
        } else if is_edited && staged.is_some() {
            plan.waits.insert(path);
        } else {
            plan.kept.push(Kept {
                path,
                is_unstaged: is_edited,
            });
        }
    }

    /// Where Git writes a file of the last commit back it takes away what it calls ignored without a
    /// word: a file in the place of a folder it needs, and all a folder holds where it needs a file.
    fn look_for_what_is_in_the_way(&mut self) -> Result<(), String> {
        let unstaged: BTreeSet<&str> = self
            .plan
            .unstaged
            .iter()
            .map(|(path, _)| path.as_str())
            .collect();
        let entries = &self.stopped.index.entries;
        let is_held = |name: &str| -> Result<bool, String> {
            Ok(!unstaged.contains(name) && self.held.holds(name.as_bytes())?)
        };
        let mut found = BTreeSet::new();
        for (path, committed) in self.committed {
            let is_written =
                entries.get(path) != Some(committed) && !unstaged.contains(path.as_str());
            if !is_written {
                continue;
            }
            for (at, _) in path.match_indices('/') {
                let folder = path.get(..at).unwrap_or_default();
                match fs::symlink_metadata(self.repo_root.join(folder)) {
                    Err(_) => break,
                    Ok(stands) if stands.is_dir() => {}
                    Ok(_) => {
                        let spelled = readable(&self.held.on_disk(folder.as_bytes()));
                        if !is_held(&spelled)? {
                            found.insert(spelled);
                        }
                        break;
                    }
                }
            }
            let is_folder = fs::symlink_metadata(self.repo_root.join(path));
            if is_folder.is_ok_and(|stands| stands.is_dir()) && !committed.is_repository() {
                let spelled = readable(&self.held.on_disk(path.as_bytes()));
                let mut below = Vec::new();
                files_below(self.repo_root, spelled.clone(), &mut below);
                for name in below {
                    if !is_held(&name)? {
                        found.insert(name);
                    }
                }
                // One that has to be set aside stays in the folder, and Git needs the place.
                let below = format!("{spelled}/");
                let unstaged = self.plan.kept.iter().filter(|kept| kept.is_unstaged);
                let unstaged = unstaged.map(|kept| &kept.path);
                let edited = unstaged.chain(&self.plan.edited_again);
                found.extend(edited.filter(|name| name.starts_with(&below)).cloned());
            }
        }
        self.plan.waits.extend(found);
        Ok(())
    }
}

/// Adds every file below `folder`, whatever it is; a folder that cannot be read stands for all it
/// holds.
fn files_below(repo_root: &Path, folder: String, found: &mut Vec<String>) {
    let Ok(entries) = fs::read_dir(repo_root.join(&folder)) else {
        found.push(folder);
        return;
    };
    for entry in entries.flatten() {
        let name = format!("{folder}/{}", readable(&bytes_of(&entry.file_name())));
        if entry.file_type().is_ok_and(|kind| kind.is_dir()) {
            files_below(repo_root, name, found);
        } else {
            found.push(name);
        }
    }
}
