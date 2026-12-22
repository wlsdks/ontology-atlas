//! Which worktrees' names are held and when Git lists one again: once, then when its stamp moves
//! and ten seconds have passed. Git's output is read no further than `NAMES_READ` names.

use std::io::{BufRead, BufReader, Read};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError, mpsc};
use std::time::{Duration, Instant};

use super::{Names, TrackedFiles, WORKTREES_LISTED};
use crate::work_status::activity::{MAIN_ID, activity_stamps};
use crate::work_status::agent_sessions::worktree_folders;

/// The names Git may print for one worktree; one with more is left out.
const NAMES_READ: usize = 100_000;
/// How long Git may take to list one worktree.
const LIST_DEADLINE: Duration = Duration::from_secs(10);
/// Git lists one worktree at most this often, however often its stamp moves.
const LIST_AGAIN_AFTER: Duration = Duration::from_secs(10);

/// Git's answer for one worktree; `None` when it gave no list or one past `NAMES_READ`.
pub(in crate::work_status) type Listing = Option<Vec<String>>;

/// One worktree to list: its folder, its id and the stamp of its Git files.
pub(in crate::work_status) type Asked = (PathBuf, String, String);

#[derive(Clone)]
struct Listed {
    id: String,
    stamp: String,
    read_at: Instant,
    left_out: bool,
}

/// The names of one repository's asked worktrees and how each was read.
#[derive(Clone, Default)]
pub(in crate::work_status) struct Lists {
    root: PathBuf,
    worktrees: Vec<Listed>,
    files: Arc<TrackedFiles>,
}

static HELD: Mutex<Option<Lists>> = Mutex::new(None);

fn held_lists() -> MutexGuard<'static, Option<Lists>> {
    HELD.lock().unwrap_or_else(PoisonError::into_inner)
}

/// The lists held now; empty until read, and 10 s after the last ask.
#[cfg_attr(
    not(any(test, target_os = "macos")),
    expect(dead_code, reason = "only macOS reads steps")
)]
pub(in crate::work_status) fn current(root: &Path) -> Arc<TrackedFiles> {
    held(root).files
}

pub(in crate::work_status) fn held(root: &Path) -> Lists {
    held_lists()
        .as_ref()
        .filter(|lists| lists.root == root)
        .cloned()
        .unwrap_or_else(|| Lists {
            root: root.to_path_buf(),
            ..Lists::default()
        })
}

pub(in crate::work_status) fn hold(lists: Lists) {
    *held_lists() = Some(lists);
}

pub(in crate::work_status) fn forget() {
    *held_lists() = None;
}

impl Lists {
    /// These lists brought up to date for the main checkout and the worktrees of `worktree_ids`
    /// this repository lists. Stats three files a worktree, then one `git ls-files` for each that
    /// is due, one at a time. `None` when the root is no repository now.
    pub(in crate::work_status) fn refreshed(self, worktree_ids: &[String]) -> Option<Self> {
        let stamps = activity_stamps(&self.root)?;
        let asked = worktree_folders(&self.root)
            .into_iter()
            .filter(|(_, id)| id == MAIN_ID || worktree_ids.contains(id))
            .filter_map(|(folder, id)| {
                let stamp = stamps.get(&id)?.clone();
                Some((folder, id, stamp))
            })
            .collect();
        Some(self.listing(asked, Instant::now(), names_git_tracks))
    }

    /// `asked` after the rules of when to list again; `list` is one Git read.
    pub(in crate::work_status) fn listing(
        self,
        asked: Vec<Asked>,
        now: Instant,
        mut list: impl FnMut(&Path) -> Listing,
    ) -> Self {
        let mut worktrees = Vec::new();
        let mut names = Vec::new();
        let mut changed = false;
        for (folder, id, stamp) in asked.into_iter().take(WORKTREES_LISTED) {
            let held = self.worktrees.iter().find(|held| held.id == id);
            if let Some(held) = held.filter(|held| {
                held.stamp == stamp || now.duration_since(held.read_at) < LIST_AGAIN_AFTER
            }) {
                worktrees.push(held.clone());
                names.push((folder, id, Names::Kept));
                continue;
            }
            changed = true;
            let listing = list(&folder);
            worktrees.push(Listed {
                id: id.clone(),
                stamp,
                read_at: now,
                left_out: listing.is_none(),
            });
            names.push((folder, id, Names::Read(listing.unwrap_or_default())));
        }
        if !changed && worktrees.len() == self.worktrees.len() {
            return self;
        }
        Self {
            files: Arc::new(self.files.followed_by(names)),
            root: self.root,
            worktrees,
        }
    }

    pub(in crate::work_status) fn files(&self) -> &Arc<TrackedFiles> {
        &self.files
    }

    pub(in crate::work_status) fn worktree_ids(&self) -> impl Iterator<Item = &str> {
        self.worktrees.iter().map(|listed| listed.id.as_str())
    }

    /// Worktrees whose names could not be read or passed `NAMES_READ`.
    pub(in crate::work_status) fn left_out(&self) -> Vec<String> {
        self.worktrees
            .iter()
            .filter(|listed| listed.left_out)
            .map(|listed| listed.id.clone())
            .collect()
    }

    /// Whether Git listed the names of at least one worktree.
    pub(in crate::work_status) fn any_read(&self) -> bool {
        self.worktrees.iter().any(|listed| !listed.left_out)
    }
}

fn names_git_tracks(folder: &Path) -> Listing {
    let command = crate::git::git_command(folder, &["ls-files", "-z"]).ok()?;
    names_printed(command, NAMES_READ, LIST_DEADLINE)
}

/// The NUL-ended names `command` prints; `None` when it fails, prints more than `most` names or
/// runs past `deadline`, and it is then ended.
pub(super) fn names_printed(mut command: Command, most: usize, deadline: Duration) -> Listing {
    let mut child = command
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .ok()?;
    let names = names_within(&mut child, most, deadline);
    if names.is_none() {
        let _ = child.kill();
    }
    let ended = child.wait().ok()?;
    names.filter(|_| ended.success())
}

fn names_within(child: &mut Child, most: usize, deadline: Duration) -> Listing {
    let printed = child.stdout.take()?;
    let (send, receive) = mpsc::channel();
    std::thread::spawn(move || send.send(names_up_to(printed, most)));
    receive.recv_timeout(deadline).ok()?
}

pub(super) fn names_up_to(printed: impl Read, most: usize) -> Listing {
    let mut names = Vec::new();
    for name in BufReader::new(printed).split(0) {
        if names.len() == most {
            return None;
        }
        names.push(String::from_utf8_lossy(&name.ok()?).into_owned());
    }
    Some(names)
}
