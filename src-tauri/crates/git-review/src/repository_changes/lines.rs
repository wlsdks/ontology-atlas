//! The changed lines of a few files, uncommitted or of one commit.

use std::path::Path;

use serde::Serialize;

use super::drawn::{GitLine, drawn};
use super::patch::Patch;
use super::rows::{FOLDED_OVER, Kind, binary_kind, is_withheld};
use crate::PageIndexes;
use crate::document::validate_restore_source;
use crate::repo::unfinished;
use crate::repository_files::{
    AS_SPELLED, ChangedFile, Judged, Listing, Mode, NoTick, OnDisk, Seen, judge, look_at, printed,
    side_by_side,
};
use crate::runner::{run_git, run_git_read_lines_bounded, run_git_with_input};
use shown_changes::named_commit::NamedCommit;
use shown_changes::scoped_reads::joined;
use shown_changes::withheld::{GuardedChange, is_secret_name};

/// Changed lines shown of an opened file.
const MOST_SHOWN: usize = 3_000;
/// The longest patch that is read.
const LONGEST_PATCH: usize = 2 * 1024 * 1024;
/// Looks at a file that is written while it is read.
const ATTEMPTS: usize = 2;

/// As `git diff` prints by itself; how it pairs lines stays the person's own setting.
const PATCH: [&str; 7] = [
    "--patch",
    "--unified=3",
    "--inter-hunk-context=0",
    "--no-color",
    "--src-prefix=a/",
    "--dst-prefix=b/",
    "--ws-error-highlight=none",
];
/// Without it a config can take the space that starts an empty unchanged line away.
const WITH_ITS_SPACE: [&str; 2] = ["-c", "diff.suppressBlankEmpty=false"];

/// To Git a name stands for all below it, so a file that became a folder would bring along what the
/// folder holds, a secret file too. Those files are new where this one is gone, and the other way
/// round, which tells them apart.
const ONLY_GONE: &str = "--diff-filter=D";
const ONLY_HELD: &str = "--diff-filter=AMT";
const ONLY_RENAMED: &str = "--diff-filter=R";

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct GitFileLines {
    path: String,
    /// Of the content these lines were read from; `None` for a commit's file, which cannot change.
    stamp: Option<String>,
    /// Its removed and added lines, where Git compares them.
    changed: Option<usize>,
    /// Of those, how many are in `content`.
    shown: usize,
    content: Content,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "form", rename_all = "camelCase")]
enum Content {
    Lines { lines: Vec<GitLine> },
    None { why: Why },
}

/// Why no lines are sent.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
enum Why {
    Secret,
    Binary,
    Image,
    Lfs,
    Submodule,
    Link,
    Permissions,
    /// Over [`FOLDED_OVER`] changed lines, and not asked to be opened.
    Folded,
    /// Over [`LONGEST_PATCH`].
    TooLarge,
    /// Git lists no such file now, or it could not be read.
    Unreadable,
    /// The row says why the file cannot be committed here, and no lines would explain it.
    NoTick,
}

impl GitFileLines {
    fn without(path: &str, stamp: Option<String>, why: Why) -> Self {
        Self {
            path: path.to_string(),
            stamp,
            changed: None,
            shown: 0,
            content: Content::None { why },
        }
    }

    fn of(path: &str, stamp: Option<String>, read: Result<Patch, Why>, is_open: bool) -> Self {
        let found = match read {
            Ok(found) => found,
            Err(why) => return Self::without(path, stamp, why),
        };
        if let Some(why) = why_no_lines(path, &found) {
            return Self::without(path, stamp, why);
        }
        let changed = found.changed();
        if changed > FOLDED_OVER && !is_open {
            return Self {
                changed: Some(changed),
                ..Self::without(path, stamp, Why::Folded)
            };
        }
        let (lines, shown) = drawn(&found.without_secrets(), MOST_SHOWN);
        Self {
            path: path.to_string(),
            stamp,
            changed: Some(changed),
            shown,
            content: Content::Lines { lines },
        }
    }
}

fn why_no_lines(name: &str, patch: &Patch) -> Option<Why> {
    if patch.is_submodule() {
        Some(Why::Submodule)
    } else if patch.is_link() {
        Some(Why::Link)
    } else if patch.is_binary {
        Some(why_binary(name))
    } else if patch.is_pointer() {
        Some(Why::Lfs)
    } else {
        patch.is_mode_alone().then_some(Why::Permissions)
    }
}

fn why_binary(path: &str) -> Why {
    if binary_kind(path) == Kind::Image {
        Why::Image
    } else {
        Why::Binary
    }
}

/// The lines of the uncommitted files `paths`, in that order. Only a file that Git lists as changed
/// now is read. Which ones are withheld is asked at each call: that depends on the text of files
/// that are not asked for, and only a new look tells whether one was written.
pub(super) fn uncommitted(
    repo_root: &Path,
    paths: &[String],
    open: &[String],
    indexes: &PageIndexes,
) -> Result<Vec<GitFileLines>, String> {
    let listing = Listing::shown(repo_root, indexes)?;
    let is_asked = |file: &&ChangedFile| paths.contains(&file.path);
    let files: Vec<ChangedFile> = listing.files.iter().filter(is_asked).cloned().collect();
    let operation = unfinished(repo_root)?;
    let (guard, judged) = std::thread::scope(|scope| {
        let guard = scope.spawn(|| GuardedChange::uncommitted(repo_root, repo_root, "."));
        let judged = judge(repo_root, &listing, &files, operation);
        (joined(guard), judged)
    });
    let (guard, judged) = (guard??, judged?);
    side_by_side(paths, |path| {
        let Some(file) = files.iter().find(|file| file.path == *path) else {
            return GitFileLines::without(path, None, Why::Unreadable);
        };
        let asked = Asked {
            repo_root,
            head: listing.head.as_deref(),
            judged: &judged,
        };
        if is_withheld(&guard, file) {
            let stamp = look_at(repo_root, file, 0).stamp;
            return GitFileLines::without(path, Some(stamp), Why::Secret);
        }
        asked.lines(file, open.contains(path))
    })
}

struct Asked<'a> {
    repo_root: &'a Path,
    head: Option<&'a str>,
    judged: &'a Judged,
}

impl Asked<'_> {
    /// The lines with the stamp of the content they were read from: it is the same before and
    /// after, or the file is being written and the page asks again.
    fn lines(&self, file: &ChangedFile, is_open: bool) -> GitFileLines {
        let mut seen = look_at(self.repo_root, file, 0);
        for _ in 0..ATTEMPTS {
            let patch = match self.why_unread(file, &seen) {
                Some(why) => Err(why),
                None => self.patch(file, &seen),
            };
            let after = look_at(self.repo_root, file, 0);
            if after.stamp == seen.stamp {
                return GitFileLines::of(&file.path, Some(after.stamp), patch, is_open);
            }
            seen = after;
        }
        GitFileLines::without(&file.path, None, Why::Unreadable)
    }

    fn why_unread(&self, file: &ChangedFile, seen: &Seen) -> Option<Why> {
        let no_tick = self.judged.no_tick(file);
        if no_tick.is_some_and(|reason| reason != NoTick::Conflict) {
            return Some(Why::NoTick);
        }
        if file.is_repository() {
            return Some(Why::Submodule);
        }
        let mode = if file.disk_mode == Mode::Nothing {
            file.old_mode
        } else {
            file.disk_mode
        };
        if mode == Mode::Link || matches!(seen.on_disk, OnDisk::Link(_)) {
            return Some(Why::Link);
        }
        if self.judged.is_large_file(file) {
            return Some(Why::Lfs);
        }
        let OnDisk::File(facts) = &seen.on_disk else {
            return (seen.on_disk != OnDisk::Nothing).then_some(Why::Unreadable);
        };
        if file.old_mode != Mode::Nothing {
            return None;
        }
        // All of a new file is its patch.
        if facts.is_binary || self.judged.is_never_compared(file) {
            Some(why_binary(&file.path))
        } else {
            let most = u64::try_from(LONGEST_PATCH).unwrap_or(u64::MAX);
            (facts.size > most).then_some(Why::TooLarge)
        }
    }

    fn patch(&self, file: &ChangedFile, seen: &Seen) -> Result<Patch, Why> {
        let start = [&AS_SPELLED[..], &WITH_ITS_SPACE, &["diff"], &PATCH].concat();
        let is_gone = seen.on_disk == OnDisk::Nothing;
        match self.head.filter(|_| file.old_mode != Mode::Nothing) {
            Some(head) if is_gone => {
                let gone = [ONLY_GONE, head, "--", &file.path];
                bounded(self.repo_root, &[&start[..], &gone].concat())
            }
            Some(head) => {
                let old = file.committed_text(head);
                bounded(
                    self.repo_root,
                    &[&start[..], &[&old, "--", &file.path]].concat(),
                )
            }
            None if is_gone => Err(Why::Unreadable),
            None => self.new_file(&start, &file.path),
        }
    }

    /// The whole of a file the last commit does not have, as Git would store it.
    fn new_file(&self, start: &[&str], path: &str) -> Result<Patch, Why> {
        let here = format!("./{path}");
        let args = [start, &["--no-index", "--", "/dev/null", &here]].concat();
        let answer = run_git_with_input(self.repo_root, &args, b"").map_err(|_| Why::Unreadable)?;
        // One, as for any two files that differ.
        if !matches!(answer.code, Some(0 | 1)) {
            return Err(Why::Unreadable);
        }
        if answer.stdout.len() > LONGEST_PATCH {
            return Err(Why::TooLarge);
        }
        Ok(Patch::read(&answer.stdout_text()))
    }
}

/// The patch that `args` print, read no further than its longest.
fn bounded(repo_root: &Path, args: &[&str]) -> Result<Patch, Why> {
    let read =
        run_git_read_lines_bounded(repo_root, args, usize::MAX, LONGEST_PATCH, LONGEST_PATCH);
    match read {
        Ok(read) if read.cut => Err(Why::TooLarge),
        Ok(read) if read.success => Ok(Patch::read(&read.kept)),
        _ => Err(Why::Unreadable),
    }
}

/// Whether `commit` holds something other than a folder at `path`.
fn is_held_at(repo_root: &Path, commit: &str, path: &str) -> Result<bool, String> {
    let list = ["ls-tree", "--full-tree", "-z", commit, "--", path];
    let listed = printed(repo_root, &[&AS_SPELLED[..], &list].concat(), b"")?;
    Ok(!listed.is_empty() && !listed.starts_with(b"040000 "))
}

/// The lines of the files `paths` that `commit` changed against its first parent, or that it holds
/// untracked, where it is a stash.
pub(super) fn of_commit(
    repo_root: &Path,
    commit: &str,
    paths: &[String],
    open: &[String],
) -> Result<Vec<GitFileLines>, String> {
    let commit = NamedCommit::read(repo_root, &validate_restore_source(commit)?)?;
    let is_shallow = ["rev-parse", "--is-shallow-repository"];
    let is_parent_missing =
        commit.first_parent.is_none() && run_git(repo_root, &is_shallow)?.stdout.trim() == "true";
    if is_parent_missing {
        // All the commit holds would read as added by it.
        let unread = |path: &String| GitFileLines::without(path, None, Why::Unreadable);
        return Ok(paths.iter().map(unread).collect());
    }
    let guard = GuardedChange::of_commit(repo_root, ".", &commit)?;
    let untracked = match commit.untracked_in_stash(repo_root)? {
        Some(untracked) => Some((
            GuardedChange::of_untracked(repo_root, &untracked, &guard)?,
            untracked,
        )),
        None => None,
    };
    side_by_side(paths, |path| {
        let (guard, commit) = match &untracked {
            Some((added, untracked)) if !guard.holds(path) => (added, untracked),
            _ => (&guard, &commit),
        };
        if !guard.holds(path) {
            return GitFileLines::without(path, None, Why::Unreadable);
        }
        let old = guard.renamed_from(path);
        let mut names = old.into_iter().chain([path.as_str()]);
        if names.any(|name| is_secret_name(name) || guard.withheld().contains(name)) {
            return GitFileLines::without(path, None, Why::Secret);
        }
        let only = match is_held_at(repo_root, &commit.hash, path) {
            Err(_) => return GitFileLines::without(path, None, Why::Unreadable),
            Ok(_) if old.is_some() => ONLY_RENAMED,
            Ok(true) => ONLY_HELD,
            Ok(false) => ONLY_GONE,
        };
        let with_the_first = ["-c", "log.showRoot=true", "log"];
        let start = [&AS_SPELLED[..], &WITH_ITS_SPACE, &with_the_first].concat();
        let of_one = [
            "--no-walk",
            "--diff-merges=first-parent",
            "--format=",
            "-M",
            only,
        ];
        let which = [&commit.hash, "--", old.unwrap_or(path), path];
        let args = [&start[..], &of_one, &PATCH, &which].concat();
        GitFileLines::of(path, None, bounded(repo_root, &args), open.contains(path))
    })
}
