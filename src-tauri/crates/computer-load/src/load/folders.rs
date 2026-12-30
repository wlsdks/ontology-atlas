//! The one or two names the page is told of the working folder of a program that listens, or of an
//! agent that works in another folder.

#[cfg(test)]
mod tests;

use std::fmt;
use std::path::{Path, PathBuf};

use agents_at_work::plain_text::PlainText;
use agents_at_work::script_name::FILE_NAME_MAX;
use agents_at_work::worktrees_listed::deepest_worktree;
use atlas_contract::wire;
use secret_text::holds_secret;

const NAME_MAX_CHARS: usize = 40;
/// Folders of temporary files; one inside them has a name of its own.
const TEMPORARY: [&str; 4] = ["/tmp", "/private/tmp", "/var/tmp", "/private/var/tmp"];
/// macOS's temporary folders of one account: `<two letters>/<id>/T`.
const TEMPORARY_BY_ACCOUNT: [&str; 2] = ["/var/folders", "/private/var/folders"];
const TEMPORARY_BY_ACCOUNT_DEPTH: usize = 3;

/// The worktree of the open repository a server runs in, by its id in the list of worktrees.
#[wire(output)]
#[derive(Clone, PartialEq, Eq)]
pub(crate) struct ServerWorktreeId(pub(crate) String);

/// Git names a worktree after its folder, and no such name belongs in a log.
impl fmt::Debug for ServerWorktreeId {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("ServerWorktreeId(..)")
    }
}

/// How folders are named to the page: by at most two names and never by a path, the home folder's
/// name or a name the shared mask would change.
pub(super) struct FolderNames<'a> {
    pub(super) worktrees: &'a [(PathBuf, String)],
    pub(super) home: Option<&'a Path>,
}

impl FolderNames<'_> {
    /// Whether `folder` lies in no worktree of this repository. Without a worktree to hold it
    /// against, no folder is known to lie outside. O(worktrees).
    pub(super) fn is_outside(&self, folder: &Path) -> bool {
        !self.worktrees.is_empty() && deepest_worktree(folder, self.worktrees).is_none()
    }

    /// The deepest worktree `folder` lies in, by the paths and never by a name. O(worktrees).
    pub(super) fn worktree_id(&self, folder: &Path) -> Option<ServerWorktreeId> {
        let deepest = deepest_worktree(folder, self.worktrees)?;
        let (_, id) = self.worktrees.iter().find(|(path, _)| path == deepest)?;
        Some(ServerWorktreeId(id.clone()))
    }

    /// The worktrees a `folder` that lies in none would be taken for: those of its own name.
    /// O(worktrees).
    pub(super) fn namesakes(&self, folder: &Path) -> impl Iterator<Item = &Path> {
        let name = folder
            .file_name()
            .filter(|_| self.is_outside(folder))
            .map(ToOwned::to_owned);
        let worktrees = self.worktrees.iter().map(|(path, _)| path.as_path());
        worktrees.filter(move |path| name.is_some() && path.file_name() == name.as_deref())
    }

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
        let name = PlainText::line(folder.file_name()?.to_str()?, FILE_NAME_MAX)?;
        self.shown(name.text(), NAME_MAX_CHARS)
    }

    /// The name of a folder or file as the page may be told it. `None` when it tells the home
    /// folder or holds what the shared mask hides.
    pub(super) fn shown(&self, name: &str, max_chars: usize) -> Option<PlainText> {
        (!holds_secret(name)
            && !tells_a_path_or_an_address(name)
            && !self.tells_the_home_folder(name))
        .then(|| PlainText::line(name, max_chars))?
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

/// A whole path written as one name (`-Volumes-Work-shop`), or a cloud folder named by its account
/// (`Drive-me@example.com`).
fn tells_a_path_or_an_address(name: &str) -> bool {
    name.starts_with('-')
        || name
            .split_once('@')
            .is_some_and(|(account, host)| !account.is_empty() && host.contains('.'))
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
