//! Where a repository keeps its tickets, and the worktrees they are about.

use std::io;
use std::path::{Path, PathBuf};

use confined_files::{EntryKind, ProbeFolder, is_same_folder, real_path};
use hardened_git::{CommitId, GitInvocation, GitRunError, run_git, worktree_listing};

use crate::additions::WorkPlace;
use crate::store::NotWritten;

const OURS: &str = "ontology-atlas";
const TICKETS: &str = "tickets";
/// Names of commits and files, of a history of any length.
const MOST_OUTPUT: usize = 64 * 1024 * 1024;

/// What Git printed in `folder` where it exited 0, and `None` where it refused.
pub(crate) fn asked(
    folder: &Path,
    args: &[&str],
    stdin: Option<&[u8]>,
) -> Result<Option<String>, GitRunError> {
    let args: Vec<String> = args.iter().map(ToString::to_string).collect();
    let mut invocation = GitInvocation::new(folder, &args);
    invocation.max_output = MOST_OUTPUT;
    invocation.stdin = stdin;
    let output = run_git(invocation)?;
    Ok(output.success().then(|| output.stdout_text()))
}

pub(crate) struct Repository {
    /// The worktree the folder is in.
    pub(crate) top: PathBuf,
    /// The Git folder that all worktrees of the repository share.
    pub(crate) shared: PathBuf,
}

pub(crate) fn repository_of(folder: &Path) -> Result<Repository, NotWritten> {
    let args = ["rev-parse", "--show-toplevel", "--git-common-dir"];
    let printed = asked(folder, &args, None)?.ok_or(NotWritten::NoRepository)?;
    let mut lines = printed.lines();
    let (Some(top), Some(shared), None) = (lines.next(), lines.next(), lines.next()) else {
        return Err(NotWritten::NoRepository);
    };
    // It may be told from the folder that was asked in.
    Ok(Repository {
        top: real_path(Path::new(top))?,
        shared: real_path(&folder.join(shared))?,
    })
}

/// `<shared>/ontology-atlas/tickets`, as no link and none that leads through one: a repository can come
/// with one that leads elsewhere.
pub(crate) fn tickets_in(shared: &Path) -> PathBuf {
    shared.join(OURS).join(TICKETS)
}

fn refuse_link(folder: &Path) -> io::Result<()> {
    let name = folder.file_name().unwrap_or_default().to_string_lossy();
    let above = ProbeFolder::open(folder.parent().unwrap_or(folder))?;
    match above.facts(&name)? {
        Some(found) if found.kind == EntryKind::Directory => Ok(()),
        Some(_) => Err(io::Error::other(
            "the place of the tickets is a link or a file and no folder",
        )),
        None => Err(io::ErrorKind::NotFound.into()),
    }
}

/// Whether the folder of the tickets is there. One that is a link, or below one, is an error.
pub(crate) fn is_there(tickets: &Path) -> io::Result<bool> {
    let ours = tickets.parent().unwrap_or(tickets);
    for folder in [ours, tickets] {
        match refuse_link(folder) {
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(false),
            looked => looked?,
        }
    }
    Ok(true)
}

/// Makes the folder of the tickets, for the person alone.
pub(crate) fn make(tickets: &Path) -> io::Result<()> {
    let ours = tickets.parent().unwrap_or(tickets);
    for folder in [ours, tickets] {
        let mut builder = std::fs::DirBuilder::new();
        #[cfg(unix)]
        std::os::unix::fs::DirBuilderExt::mode(&mut builder, 0o700);
        match builder.create(folder) {
            Err(error) if error.kind() != io::ErrorKind::AlreadyExists => return Err(error),
            _ => refuse_link(folder)?,
        }
    }
    Ok(())
}

/// The worktrees Git lists.
pub(crate) fn worktrees(folder: &Path) -> Result<Vec<WorkPlace>, GitRunError> {
    let ask =
        |args: &[&str]| asked(folder, args, None).and_then(|it| it.ok_or(GitRunError::Stopped));
    let has_refused = |error: &GitRunError| matches!(error, GitRunError::Stopped);
    let listing = worktree_listing(ask, has_refused)?;
    let mut places: Vec<WorkPlace> = Vec::new();
    for field in listing.split('\0') {
        let (key, value) = field.split_once(' ').unwrap_or((field, ""));
        if key == "worktree" {
            places.push(WorkPlace {
                folder: value.into(),
                branch: None,
                start: None,
            });
        }
        let Some(place) = places.last_mut() else {
            continue;
        };
        match key {
            "branch" => place.branch = value.strip_prefix("refs/heads/").map(str::to_string),
            // Before the first commit it is all zeros.
            "HEAD" if value.bytes().any(|byte| byte != b'0') => {
                place.start = CommitId::new(value).map(|commit| commit.as_str().to_string());
            }
            _ => {}
        }
    }
    Ok(places)
}

/// The worktree of `listed` that `top` is.
pub(crate) fn listed_as(listed: Vec<WorkPlace>, top: &Path) -> Option<WorkPlace> {
    let mut places = listed.into_iter();
    let mut place = places.find(|place| is_same_folder(&place.folder, top))?;
    place.folder = top.to_path_buf();
    Some(place)
}
