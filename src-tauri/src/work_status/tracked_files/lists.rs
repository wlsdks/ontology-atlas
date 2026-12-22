//! Which worktrees' names are held and when Git lists one again: once, then when its stamp moves
//! and ten seconds have passed. Git's output is read no further than `NAMES_READ` names or
//! `BYTES_READ`.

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
const BYTES_READ: u64 = 64 * 1024 * 1024;
/// How long Git may take to list one worktree.
const LIST_DEADLINE: Duration = Duration::from_secs(10);
/// Git lists one worktree at most this often, however often its stamp moves.
const LIST_AGAIN_AFTER: Duration = Duration::from_secs(10);

/// A worktree Git gave no list for is tried again this often, though its stamp stands still.
const FAILED_AGAIN_AFTER: Duration = Duration::from_secs(60);

/// Git's answer for one worktree.
pub(in crate::work_status) type Listing = Result<Vec<String>, Unlisted>;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(in crate::work_status) enum Unlisted {
    Failed,
    /// Past `NAMES_READ` or `BYTES_READ`.
    TooMany,
    /// It came back within `LIST_AGAIN_AFTER` of its last list.
    TooSoon,
}

/// One worktree to list: its folder, its id and the stamp of its Git files.
pub(in crate::work_status) type Asked = (PathBuf, String, String);

#[derive(Clone)]
struct Listed {
    id: String,
    stamp: String,
    read_at: Instant,
    unlisted: Option<Unlisted>,
}

impl Listed {
    fn is_due(&self, stamp: &str, now: Instant) -> bool {
        let since = now.duration_since(self.read_at);
        since >= LIST_AGAIN_AFTER
            && match self.unlisted {
                None | Some(Unlisted::TooMany) => self.stamp != stamp,
                Some(Unlisted::Failed) => self.stamp != stamp || since >= FAILED_AGAIN_AFTER,
                Some(Unlisted::TooSoon) => true,
            }
    }
}

/// The names of one repository's asked worktrees and how each was read.
#[derive(Clone, Default)]
pub(in crate::work_status) struct Lists {
    root: PathBuf,
    worktrees: Vec<Listed>,
    /// Asked worktrees past `WORKTREES_LISTED`.
    past_most: Vec<String>,
    /// When Git last listed each worktree no longer asked for, while that forbids a new list.
    departed: Vec<(String, Instant)>,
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

/// The main checkout, then the worktrees of `worktree_ids` this repository lists, by id. Stats
/// three files a worktree. `None` when the root is no repository now.
pub(super) fn asked_worktrees(root: &Path, worktree_ids: &[String]) -> Option<Vec<Asked>> {
    let stamps = activity_stamps(root)?;
    let mut asked: Vec<Asked> = worktree_folders(root)
        .into_iter()
        .filter(|(_, id)| id == MAIN_ID || worktree_ids.contains(id))
        .filter_map(|(folder, id)| {
            let stamp = stamps.get(&id)?.clone();
            Some((folder, id, stamp))
        })
        .collect();
    asked.sort_by(|(_, a, _), (_, b, _)| (a != MAIN_ID, a).cmp(&(b != MAIN_ID, b)));
    Some(asked)
}

impl Lists {
    /// These lists brought up to date for the main checkout and `worktree_ids`: one `git ls-files`
    /// for each worktree that is due, one at a time.
    pub(in crate::work_status) fn refreshed(self, worktree_ids: &[String]) -> Option<Self> {
        let asked = asked_worktrees(&self.root, worktree_ids)?;
        Some(self.listing(asked, Instant::now(), names_git_tracks))
    }

    /// The first `WORKTREES_LISTED` of `asked` after the rules of when to list again; `list` is one
    /// Git read.
    pub(in crate::work_status) fn listing(
        self,
        mut asked: Vec<Asked>,
        now: Instant,
        mut list: impl FnMut(&Path) -> Listing,
    ) -> Self {
        let past_most: Vec<String> = asked
            .split_off(asked.len().min(WORKTREES_LISTED))
            .into_iter()
            .map(|(_, id, _)| id)
            .collect();
        let mut worktrees = Vec::new();
        let mut names = Vec::new();
        let mut changed = false;
        for (folder, id, stamp) in asked {
            let held = self.worktrees.iter().find(|held| held.id == id);
            if let Some(held) = held.filter(|held| !held.is_due(&stamp, now)) {
                worktrees.push(held.clone());
                names.push((folder, id, Names::Kept));
                continue;
            }
            changed = true;
            let listed_lately = self.departed.iter().find_map(|(departed, read_at)| {
                (*departed == id && now.duration_since(*read_at) < LIST_AGAIN_AFTER)
                    .then_some(*read_at)
            });
            let listing = if listed_lately.is_some() {
                Err(Unlisted::TooSoon)
            } else {
                list(&folder)
            };
            worktrees.push(Listed {
                id: id.clone(),
                stamp,
                read_at: listed_lately.unwrap_or(now),
                unlisted: listing.as_ref().err().copied(),
            });
            names.push((folder, id, Names::Read(listing.unwrap_or_default())));
        }
        if !changed && worktrees.len() == self.worktrees.len() {
            return Self { past_most, ..self };
        }
        let departed = self
            .worktrees
            .into_iter()
            .map(|held| (held.id, held.read_at))
            .chain(self.departed)
            .filter(|(id, read_at)| {
                now.duration_since(*read_at) < LIST_AGAIN_AFTER
                    && !worktrees.iter().any(|listed| listed.id == *id)
            })
            .collect();
        Self {
            files: Arc::new(self.files.followed_by(names)),
            root: self.root,
            worktrees,
            past_most,
            departed,
        }
    }

    pub(in crate::work_status) fn files(&self) -> &Arc<TrackedFiles> {
        &self.files
    }

    pub(in crate::work_status) fn worktree_ids(&self) -> impl Iterator<Item = &str> {
        self.worktrees.iter().map(|listed| listed.id.as_str())
    }

    /// Asked worktrees whose names are not held: not read, too many, or past `WORKTREES_LISTED`.
    pub(in crate::work_status) fn left_out(&self) -> Vec<String> {
        self.worktrees
            .iter()
            .filter(|listed| listed.unlisted.is_some())
            .map(|listed| &listed.id)
            .chain(&self.past_most)
            .cloned()
            .collect()
    }

    /// Whether Git listed the names of at least one worktree.
    pub(in crate::work_status) fn any_read(&self) -> bool {
        self.worktrees
            .iter()
            .any(|listed| listed.unlisted.is_none())
    }
}

fn names_git_tracks(folder: &Path) -> Listing {
    let command =
        crate::git::git_command(folder, &["ls-files", "-z"]).map_err(|_| Unlisted::Failed)?;
    names_printed(command, NAMES_READ, LIST_DEADLINE)
}

/// The NUL-ended names `command` prints; it is ended when it prints more than a list may hold or
/// runs past `deadline`.
pub(super) fn names_printed(mut command: Command, most: usize, deadline: Duration) -> Listing {
    let mut child = command
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|_| Unlisted::Failed)?;
    let names = names_within(&mut child, most, deadline);
    if names.is_err() {
        let _ = child.kill();
    }
    let ended = child.wait().map_err(|_| Unlisted::Failed)?;
    names.and_then(|names| {
        if ended.success() {
            Ok(names)
        } else {
            Err(Unlisted::Failed)
        }
    })
}

fn names_within(child: &mut Child, most: usize, deadline: Duration) -> Listing {
    let printed = child.stdout.take().ok_or(Unlisted::Failed)?;
    let (send, receive) = mpsc::channel();
    std::thread::spawn(move || send.send(names_up_to(printed, most, BYTES_READ)));
    receive
        .recv_timeout(deadline)
        .map_err(|_| Unlisted::Failed)?
}

pub(super) fn names_up_to(printed: impl Read, most: usize, most_bytes: u64) -> Listing {
    let mut names = Vec::new();
    let mut printed = BufReader::new(printed.take(most_bytes + 1));
    for name in printed.by_ref().split(0) {
        let name = name.map_err(|_| Unlisted::Failed)?;
        if names.len() == most {
            return Err(Unlisted::TooMany);
        }
        names.push(String::from_utf8_lossy(&name).into_owned());
    }
    if printed.get_ref().limit() == 0 {
        return Err(Unlisted::TooMany);
    }
    Ok(names)
}
