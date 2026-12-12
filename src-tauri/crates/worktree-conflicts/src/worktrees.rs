//! The worktrees Git lists, and what is under way in each: a merge or rebase, and files not
//! committed yet, by name.

use std::collections::BTreeSet;
use std::path::{Path, PathBuf};

use confined_files::{real_path, ProbeFolder};
use hardened_git::CommitId;

use crate::git::Git;

/// A worktree whose folder exists.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Worktree {
    pub(crate) path: PathBuf,
    /// `None` when its head is detached.
    pub(crate) branch: Option<String>,
    /// `None` before the first commit.
    pub(crate) head: Option<CommitId>,
}

impl Worktree {
    pub(crate) fn shown_path(&self) -> String {
        self.path.to_string_lossy().into_owned()
    }
}

/// What a read of a worktree's own folder found.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(crate) struct Folder {
    pub(crate) in_progress: bool,
    pub(crate) uncommitted: BTreeSet<Vec<u8>>,
}

/// The worktrees with a folder on this computer. `lists_nul` is false for a Git without
/// `worktree list -z` (before 2.36).
pub(crate) fn present_worktrees(git: &Git, lists_nul: bool) -> Option<Vec<Worktree>> {
    let (args, end): (&[&str], u8) = if lists_nul {
        (&["worktree", "list", "--porcelain", "-z"], 0)
    } else {
        (&["worktree", "list", "--porcelain"], b'\n')
    };
    let listed = parse(&git.bytes(args)?, end);
    let is_gone = |path: &Path| {
        real_path(path).is_err_and(|error| {
            matches!(
                error.kind(),
                std::io::ErrorKind::NotFound | std::io::ErrorKind::NotADirectory
            )
        })
    };
    Some(
        listed
            .into_iter()
            .filter(|worktree| !is_gone(&worktree.path))
            .collect(),
    )
}

fn parse(listing: &[u8], end: u8) -> Vec<Worktree> {
    let mut worktrees: Vec<Option<Worktree>> = Vec::new();
    for field in listing.split(|byte| *byte == end) {
        let (key, value) = match field.iter().position(|byte| *byte == b' ') {
            Some(space) => (
                field.get(..space).unwrap_or_default(),
                field.get(space + 1..).unwrap_or_default(),
            ),
            None => (field, &[][..]),
        };
        if key == b"worktree" {
            worktrees.push(Some(Worktree {
                path: path_of(value),
                branch: None,
                head: None,
            }));
            continue;
        }
        let Some(last) = worktrees.last_mut() else {
            continue;
        };
        match (key, last.as_mut()) {
            // A bare repository has no files of its own.
            (b"bare", _) => *last = None,
            (b"HEAD", Some(worktree)) => {
                worktree.head = CommitId::new(&String::from_utf8_lossy(value))
                    .filter(|head| head.as_str().bytes().any(|digit| digit != b'0'));
            }
            (b"branch", Some(worktree)) => {
                let name = String::from_utf8_lossy(value);
                worktree.branch = Some(name.strip_prefix("refs/heads/").unwrap_or(&name).into());
            }
            _ => {}
        }
    }
    worktrees.into_iter().flatten().collect()
}

#[cfg(unix)]
fn path_of(bytes: &[u8]) -> PathBuf {
    use std::os::unix::ffi::OsStrExt;
    PathBuf::from(std::ffi::OsStr::from_bytes(bytes))
}

#[cfg(not(unix))]
fn path_of(bytes: &[u8]) -> PathBuf {
    PathBuf::from(String::from_utf8_lossy(bytes).into_owned())
}

/// Left in a worktree's Git folder while a merge, rebase, cherry-pick or revert is unfinished.
const UNDER_WAY: [&str; 5] = [
    "MERGE_HEAD",
    "CHERRY_PICK_HEAD",
    "REVERT_HEAD",
    "rebase-merge",
    "rebase-apply",
];

/// Reads `folder`, or `None` when it cannot be read or belongs to another repository than
/// `common`: a stray record may name any folder, and Git run there would answer for that one.
pub(crate) fn read_folder(git: &Git, folder: &Path, common: &Path) -> Option<Folder> {
    let answer = |args: &[&str]| {
        let output = git.run_in(folder, args, None, &[]).ok()?;
        output.success().then_some(output.stdout)
    };
    let folders = answer(&[
        "rev-parse",
        "--path-format=absolute",
        "--git-dir",
        "--git-common-dir",
    ])?;
    let mut folders = folders.split(|byte| *byte == b'\n').map(path_of);
    let (own, its_common) = (folders.next()?, folders.next()?);
    if real_path(&its_common).ok()? != common {
        return None;
    }
    let own = ProbeFolder::open(&own).ok()?;
    let in_progress = UNDER_WAY
        .iter()
        .any(|name| matches!(own.facts(name), Ok(Some(_))));
    // A submodule's own files are its own; only the commit it stands at is this repository's.
    let status = answer(&[
        "status",
        "--porcelain=v1",
        "-z",
        "--no-renames",
        "--untracked-files=all",
        "--ignore-submodules=dirty",
    ])?;
    Some(Folder {
        in_progress,
        uncommitted: status
            .split(|byte| *byte == 0)
            .filter_map(|row| row.get("XY ".len()..))
            .filter(|path| !path.is_empty())
            .map(<[u8]>::to_vec)
            .collect(),
    })
}

/// The repository's Git folder all its worktrees share.
pub(crate) fn common_folder(git: &Git) -> Option<PathBuf> {
    let printed = git.bytes(&["rev-parse", "--path-format=absolute", "--git-common-dir"])?;
    real_path(&path_of(printed.strip_suffix(b"\n").unwrap_or(&printed))).ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    const HEAD: &str = "0123456789abcdef0123456789abcdef01234567";

    #[test]
    fn a_listing_keeps_korean_names_and_leaves_out_a_bare_repository() {
        for end in ["\0", "\n"] {
            let listing = [
                "worktree /r".to_string(),
                "bare".to_string(),
                String::new(),
                "worktree /작업 폴더/가".to_string(),
                format!("HEAD {HEAD}"),
                "branch refs/heads/feat/한글".to_string(),
                String::new(),
                "worktree /d".to_string(),
                format!("HEAD {HEAD}"),
                "detached".to_string(),
                "locked by someone".to_string(),
                String::new(),
                "worktree /new".to_string(),
                format!("HEAD {}", "0".repeat(40)),
                "branch refs/heads/new".to_string(),
                String::new(),
            ]
            .join(end);
            let found = parse(listing.as_bytes(), end.as_bytes()[0]);
            let summary: Vec<(String, Option<&str>, bool)> = found
                .iter()
                .map(|one| (one.shown_path(), one.branch.as_deref(), one.head.is_some()))
                .collect();
            assert_eq!(
                summary,
                [
                    ("/작업 폴더/가".to_string(), Some("feat/한글"), true),
                    ("/d".to_string(), None, true),
                    ("/new".to_string(), Some("new"), false),
                ]
            );
        }
    }
}
