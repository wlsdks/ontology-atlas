//! The working folder of a program that listens, and the one or two names the page is told of it.

#[cfg(test)]
mod tests;

use std::collections::HashMap;
use std::path::{Path, PathBuf};

use super::attribute::deepest_worktree;
use crate::child_process::process_key::StartTime;
use crate::work_status::agent_processes::Birth;
use crate::work_status::agent_sessions::plain_text::PlainText;
use crate::work_status::command_line::masked_line;

const NAME_MAX_CHARS: usize = 40;
/// The longest name macOS gives a folder, in bytes.
const FOLDER_NAME_MAX_BYTES: usize = 255;
/// Folders of temporary files; one inside them has a name of its own.
const TEMPORARY: [&str; 4] = ["/tmp", "/private/tmp", "/var/tmp", "/private/var/tmp"];
/// macOS's temporary folders of one account: `<two letters>/<id>/T`.
const TEMPORARY_BY_ACCOUNT: [&str; 2] = ["/var/folders", "/private/var/folders"];
const TEMPORARY_BY_ACCOUNT_DEPTH: usize = 3;

/// The working folder of each process it was asked for, read once in that process's life; `None`
/// when macOS refused it. No `Debug`: it holds paths.
#[derive(Default)]
pub(super) struct Folders(HashMap<u32, (StartTime, Option<PathBuf>)>);

impl Folders {
    /// The folders of `pids`, each from `earlier` or by one `read`; those of other processes are
    /// let go. O(pids).
    pub(super) fn of(
        pids: impl Iterator<Item = u32>,
        births: &HashMap<u32, Birth>,
        earlier: Option<&Self>,
        mut read: impl FnMut(u32) -> Option<PathBuf>,
    ) -> Self {
        let mut folders = HashMap::new();
        for pid in pids {
            let Some(started) = births.get(&pid).map(|birth| birth.started) else {
                continue;
            };
            folders.entry(pid).or_insert_with(|| {
                earlier
                    .and_then(|earlier| earlier.0.get(&pid))
                    .filter(|(of, _)| *of == started)
                    .cloned()
                    .unwrap_or_else(|| (started, read(pid)))
            });
        }
        Self(folders)
    }

    pub(super) fn get(&self, pid: u32) -> Option<&Path> {
        self.0.get(&pid)?.1.as_deref()
    }
}

/// How folders are named to the page: by at most two names and never by a path, the home folder's
/// name or a name the shared mask would change.
pub(super) struct FolderNames<'a> {
    pub(super) worktrees: &'a [(PathBuf, String)],
    pub(super) home: Option<&'a Path>,
}

impl FolderNames<'_> {
    /// `folder`'s own name, after its worktree's when it lies in one; empty when it has none to
    /// show. O(worktrees).
    pub(super) fn names(&self, folder: &Path) -> Vec<PlainText> {
        let Some(name) = self.name(folder) else {
            return vec![];
        };
        deepest_worktree(folder, self.worktrees)
            .filter(|worktree| *worktree != folder)
            .and_then(|worktree| self.name(worktree))
            .into_iter()
            .chain([name])
            .collect()
    }

    /// `folder`'s own name after that of the nearest folder above it whose name none of `others`
    /// has at the same height; `None` when no such folder has a name to show. O(depth × others).
    pub(super) fn names_apart(&self, folder: &Path, others: &[&Path]) -> Option<Vec<PlainText>> {
        let name = self.name(folder)?;
        let above = folder
            .ancestors()
            .enumerate()
            .skip(1)
            .find_map(|(height, above)| {
                let above = self.name(above)?;
                others
                    .iter()
                    .all(|other| {
                        let of_other = other.ancestors().nth(height);
                        of_other.and_then(|other| self.name(other)).as_ref() != Some(&above)
                    })
                    .then_some(above)
            })?;
        Some(vec![above, name])
    }

    fn name(&self, folder: &Path) -> Option<PlainText> {
        if self.names_nothing(folder) {
            return None;
        }
        let name = folder.file_name()?.to_str()?;
        let whole = PlainText::line(name, FOLDER_NAME_MAX_BYTES)?;
        let masked = masked_line(name, FOLDER_NAME_MAX_BYTES)?;
        (masked == whole && !self.tells_the_home_folder(name))
            .then(|| PlainText::line(name, NAME_MAX_CHARS))?
    }

    /// The root, any account's home folder, or a folder of temporary files itself.
    fn names_nothing(&self, folder: &Path) -> bool {
        let users = Path::new("/Users");
        folder.parent().is_none()
            || folder == users
            || folder.parent() == Some(users)
            || Some(folder) == self.home
            || TEMPORARY
                .iter()
                .any(|temporary| folder == Path::new(temporary))
            || TEMPORARY_BY_ACCOUNT.iter().any(|temporary| {
                folder
                    .strip_prefix(temporary)
                    .is_ok_and(|below| below.components().count() <= TEMPORARY_BY_ACCOUNT_DEPTH)
            })
    }

    /// The home folder's own name, or its whole path written as one name, as agent tools name
    /// the folders they keep for a project (`-Users-me-shop`).
    fn tells_the_home_folder(&self, name: &str) -> bool {
        self.home.is_some_and(|home| {
            home.file_name().is_some_and(|own| {
                own.to_string_lossy().eq_ignore_ascii_case(name)
                    || as_one_name(name).contains(&as_one_name(&home.to_string_lossy()))
            })
        })
    }
}

fn as_one_name(text: &str) -> String {
    text.chars()
        .map(|c| {
            if c.is_alphanumeric() {
                c.to_ascii_lowercase()
            } else {
                '-'
            }
        })
        .collect()
}
