//! Which worktrees and local branches `origin/<base>` already holds and from which nothing can be
//! lost. One read builds the plan; the same read, taken again for one item, is its re-check.

use self::only_here::NotCompared;
use act_door::Turns;
use std::cell::LazyCell;
use std::collections::{HashMap, HashSet};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

use super::occupants::{Holder, held_by};
use crate::operations::{FetchState, KeptReason};
use agents_at_work::git_read::read_first_line;
use agents_at_work::lock::{LockState, judge_lock, parse_lock_reason, process_start};
use agents_at_work::worktrees_listed::{PorcelainEntry, is_plain_ref_name, parse_porcelain};
use git_calls::hidden_edits::edits_hidden_from_status;
use git_calls::in_base::{InMain, lone_work_in_base};
use git_calls::runner::{LocalReadFailure, lone_local_git_read};
use git_calls::worktree_places::{admin_ids_by_worktree, resolve_as_far_as_it_exists as normalize};
use hardened_git::{
    ENTRIES_LOOKED_AT, OperationInProgress, Unfinished, branches_held_in_any, each_at_once,
    found_inside, worktree_listing,
};

mod last_use;
mod only_here;
pub mod staying;

/// A kept row names at most this many paths; the rest are counted.
const PATHS_SHOWN: usize = 3;
/// Each runs a few `git` programs and walks a whole folder; a busy Mac keeps cores for the agents.
const JUDGED_AT_ONCE: usize = 6;
/// More ignored entries than this in one worktree are not checked one by one: it is kept.
const IGNORED_CHECK_CAP: usize = 400;
/// One without work of its own goes only once nobody used it for this long.
const UNUSED_FOR: Duration = Duration::from_hours(24);
/// Claude Code's own settings for one person; never in Git, so never restorable.
const LOCAL_SETTINGS: &str = ".claude/settings.local.json";

/// What Git's log of a branch says of its creation when Put back made it. Git writes no such word
/// for a detached worktree, which reads as one without a commit of its own.
pub(super) const PUT_BACK: &str = "atlas: put back";

#[derive(Debug, Clone, Copy)]
pub(super) struct FetchOutcome {
    pub(super) state: FetchState,
    /// Milliseconds since the epoch of the fetch the plan judged from, when known.
    pub(super) at: Option<u64>,
}

/// The checks that keep an item. Tests switch one off to prove it is the one that holds.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub(super) enum Guard {
    InBase,
    Moved,
    LastUse,
    OnlyHere,
    Task,
    Lock,
    Holders,
    Filtered,
    Uncommitted,
    Secret,
    Files,
    OriginAhead,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct WorktreeTarget {
    pub(super) path: PathBuf,
    /// Git's administrative folder of it, `<common>/worktrees/<id>`.
    pub(super) git_dir: PathBuf,
    pub(super) stale_lock: bool,
}

impl WorktreeTarget {
    /// As Git takes it, which reads no Windows verbatim path.
    pub(super) fn arg(&self) -> String {
        let text = self.path.to_string_lossy().into_owned();
        text.strip_prefix(r"\\?\")
            .map(str::to_owned)
            .unwrap_or(text)
    }

    pub(super) fn folder_name(&self) -> String {
        let name = self.path.file_name();
        name.map_or_default(|name| name.to_string_lossy().into_owned())
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct Item {
    /// `branch:<name>` or `worktree:<id>`; what the page and the events name it by.
    pub(super) key: String,
    pub(super) branch: Option<String>,
    pub(super) sha: String,
    pub(super) worktree: Option<WorktreeTarget>,
    pub(super) last_commit_at: Option<i64>,
    /// No commit was made here that the base branch then took.
    pub(super) is_without_work: bool,
    /// The branch's own settings, put back with it.
    pub(super) settings: Vec<(String, String)>,
    /// As `git status` names them.
    pub(super) ignored: Ignored,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(super) struct Ignored {
    pub(super) entries: Vec<String>,
    /// The files of `entries` that the main checkout does not hold with the same bytes, and no build
    /// makes again.
    pub(super) only_here: Vec<String>,
    /// The main checkout they were compared with.
    main: PathBuf,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) enum Verdict {
    /// With the ignored entries that go too.
    Remove(Ignored),
    Keep(KeptReason),
    /// Not a cleanup candidate, and no worktree the page shows: a branch alone that never moved.
    Unlisted,
}

#[derive(Debug, Clone)]
pub(super) struct Plan {
    pub(super) root: PathBuf,
    pub(super) base_branch: String,
    pub(super) base_sha: String,
    pub(super) fetch: FetchOutcome,
    pub(super) remove: Vec<Item>,
    pub(super) kept: Vec<(Item, KeptReason)>,
}

/// What is judged, unless it `stays` whatever is in it.
struct Candidate<'a> {
    item: Item,
    entry: Option<&'a PorcelainEntry>,
    stays: Option<KeptReason>,
}

/// What one read of the repository holds.
pub(super) struct Census {
    main: PathBuf,
    common_dir: PathBuf,
    base_branch: String,
    base_sha: String,
    first_parent: HashSet<String>,
    entries: Vec<(PorcelainEntry, Option<String>)>,
    branches: Vec<(String, String, Option<i64>)>,
    origin: HashMap<String, String>,
    /// Held by an unfinished operation, whose worktree Git lists without a branch.
    held: HashSet<String>,
    holders: Option<Vec<Holder>>,
    /// The folder of every task Atlas lists; `None` where that is not known.
    tasks: Option<HashSet<PathBuf>>,
    off: HashSet<Guard>,
}

fn read(cwd: &Path, args: &[&str]) -> Option<String> {
    lone_local_git_read(cwd, args).ok()
}

pub(super) fn listed_worktrees(cwd: &Path) -> Option<String> {
    let ask = |args: &[&str]| lone_local_git_read(cwd, args);
    worktree_listing(ask, LocalReadFailure::is_refusal).ok()
}

fn trimmed(cwd: &Path, args: &[&str]) -> Option<String> {
    read(cwd, args)
        .map(|text| text.trim().to_string())
        .filter(|text| !text.is_empty())
}

fn common_dir_of(root: &Path) -> Option<PathBuf> {
    let asked = ["rev-parse", "--path-format=absolute", "--git-common-dir"];
    trimmed(root, &asked).map(PathBuf::from)
}

/// Whether the repository has an `origin` remote.
pub(super) fn has_origin(root: &Path) -> bool {
    read(root, &["remote", "get-url", "origin"]).is_some()
}

/// When the last fetch finished: `FETCH_HEAD`'s modified time, in milliseconds.
pub(super) fn last_fetch_at(root: &Path) -> Option<u64> {
    let modified = std::fs::metadata(common_dir_of(root)?.join("FETCH_HEAD"))
        .ok()?
        .modified()
        .ok()?;
    u64::try_from(::confined_files::epoch_milliseconds(modified)).ok()
}

impl Census {
    /// One read of the repository. `Err` with a status when it cannot be judged at all.
    pub(super) fn read(
        root: &Path,
        holders: Option<Vec<Holder>>,
        tasks: Option<Vec<PathBuf>>,
        fetch: FetchState,
    ) -> Result<Self, &'static str> {
        let common_dir = common_dir_of(root).ok_or("unreadable")?;
        let listing = listed_worktrees(root).ok_or("unreadable")?;
        let admin_ids = admin_ids_by_worktree(&common_dir);
        let entries: Vec<(PorcelainEntry, Option<String>)> = parse_porcelain(&listing)
            .into_iter()
            .filter(|entry| !entry.bare)
            .map(|entry| {
                let id = admin_ids.get(&normalize(&entry.path)).cloned();
                (entry, id)
            })
            .collect();
        let main = entries
            .first()
            .map(|(entry, _)| normalize(&entry.path))
            .ok_or("unreadable")?;
        let line =
            git_calls::base_line::base_line(&|args: &[&str]| read(root, args)).ok_or("no-base")?;
        let base_branch = line.branch;
        let base_sha = match fetch {
            FetchState::NoRemote => line.here,
            _ => line.on_origin.or(line.here),
        }
        .ok_or("no-base")?;
        let first_parent = read(root, &["rev-list", "--first-parent", &base_sha])
            .ok_or("unreadable")?
            .lines()
            .map(str::to_string)
            .collect();
        let branches = read(
            root,
            &[
                "for-each-ref",
                "--format=%(refname)%00%(objectname)%00%(committerdate:unix)",
                "refs/heads",
            ],
        )
        .ok_or("unreadable")?
        .lines()
        .filter_map(|line| {
            let mut parts = line.split('\0');
            let name = parts.next()?.strip_prefix("refs/heads/")?.to_string();
            let sha = parts.next()?.to_string();
            let at = parts.next().and_then(|at| at.parse().ok());
            Some((name, sha, at))
        })
        .collect();
        let origin = read(
            root,
            &[
                "for-each-ref",
                "--format=%(refname)%00%(objectname)",
                "refs/remotes/origin",
            ],
        )
        .ok_or("unreadable")?
        .lines()
        .filter_map(|line| {
            let (name, sha) = line.split_once('\0')?;
            Some((
                name.strip_prefix("refs/remotes/origin/")?.to_string(),
                sha.to_string(),
            ))
        })
        .collect();
        let held = branches_held_in_any(&common_dir, None).map_err(|_| "unreadable")?;
        Ok(Self {
            main,
            common_dir,
            base_branch,
            base_sha,
            first_parent,
            entries,
            branches,
            origin,
            held,
            holders,
            tasks: tasks.map(|folders| {
                let real = |folder: &PathBuf| normalize(&folder.to_string_lossy());
                folders.iter().map(real).collect()
            }),
            off: HashSet::new(),
        })
    }

    #[cfg(test)]
    pub(super) fn without(mut self, guard: Guard) -> Self {
        self.off.insert(guard);
        self
    }

    fn on(&self, guard: Guard) -> bool {
        !self.off.contains(&guard)
    }

    pub(super) fn base_sha(&self) -> &str {
        &self.base_sha
    }

    /// Every candidate with its verdict: one per local branch other than the base, with the
    /// worktree it is checked out in, and one per detached worktree. Then each worktree that is no
    /// candidate with why, so that every worktree has an answer.
    pub(super) fn items(&self) -> Vec<(Item, Verdict)> {
        let candidates = self.candidates();
        let judged = each_at_once(JUDGED_AT_ONCE, &candidates, |candidate| {
            (
                self.is_without_work(&candidate.item),
                self.verdict(candidate),
            )
        });
        candidates
            .into_iter()
            .zip(judged)
            .map(|(candidate, (is_without_work, verdict))| {
                let item = Item {
                    is_without_work,
                    ..candidate.item
                };
                (item, verdict)
            })
            .collect()
    }

    fn is_without_work(&self, item: &Item) -> bool {
        self.first_parent.contains(&item.sha) || !self.moved_since_created(item)
    }

    fn verdict(&self, candidate: &Candidate) -> Verdict {
        match &candidate.stays {
            Some(reason) => Verdict::Keep(reason.clone()),
            None => self.judge(&candidate.item, candidate.entry),
        }
    }

    fn candidates(&self) -> Vec<Candidate<'_>> {
        let mut out: Vec<Candidate> = Vec::new();
        for (name, sha, at) in &self.branches {
            if *name == self.base_branch {
                continue;
            }
            let checked_out: Vec<&(PorcelainEntry, Option<String>)> = self
                .entries
                .iter()
                .filter(|(entry, _)| entry.branch.as_deref() == Some(name.as_str()))
                .collect();
            let worktree = match checked_out.as_slice() {
                [] => None,
                [(entry, Some(id))] if normalize(&entry.path) != self.main => {
                    Some((entry, id.clone()))
                }
                // The main checkout, a record Atlas cannot map, or a branch in two worktrees.
                _ => continue,
            };
            let item = Item {
                key: format!("branch:{name}"),
                branch: Some(name.clone()),
                sha: sha.clone(),
                worktree: worktree
                    .as_ref()
                    .map(|(entry, id)| Self::target(entry, self.git_dir(id))),
                last_commit_at: *at,
                is_without_work: false,
                settings: Vec::new(),
                ignored: Ignored::default(),
            };
            out.push(Candidate {
                item,
                entry: worktree.map(|(entry, _)| entry),
                stays: None,
            });
        }
        let answered: HashSet<PathBuf> = out
            .iter()
            .filter_map(|candidate| candidate.item.worktree.as_ref())
            .map(|target| target.path.clone())
            .collect();
        for (index, (entry, id)) in self.entries.iter().enumerate().skip(1) {
            if answered.contains(Path::new(&entry.path)) {
                continue;
            }
            if let (Some(id), None, Some(head)) = (id, &entry.branch, &entry.head) {
                let item = Item {
                    key: format!("worktree:{id}"),
                    branch: None,
                    sha: head.clone(),
                    worktree: Some(Self::target(entry, self.git_dir(id))),
                    last_commit_at: None,
                    is_without_work: false,
                    settings: Vec::new(),
                    ignored: Ignored::default(),
                };
                out.push(Candidate {
                    item,
                    entry: Some(entry),
                    stays: None,
                });
                continue;
            }
            let reason = if entry.branch.as_ref() == Some(&self.base_branch) {
                KeptReason::Base
            } else {
                KeptReason::Unmatched
            };
            out.push(Self::standing(index, entry, reason));
        }
        if let Some((main, _)) = self.entries.first() {
            out.push(Self::standing(0, main, KeptReason::Main));
        }
        out
    }

    /// A worktree that is never removed, by its place in Git's list: it has no item key of its own.
    fn standing(index: usize, entry: &PorcelainEntry, reason: KeptReason) -> Candidate<'_> {
        let item = Item {
            key: format!("listed:{index}"),
            branch: entry.branch.clone(),
            sha: entry.head.clone().unwrap_or_default(),
            worktree: Some(Self::target(entry, PathBuf::new())),
            last_commit_at: None,
            is_without_work: false,
            settings: Vec::new(),
            ignored: Ignored::default(),
        };
        Candidate {
            item,
            entry: Some(entry),
            stays: Some(reason),
        }
    }

    fn git_dir(&self, id: &str) -> PathBuf {
        self.common_dir.join("worktrees").join(id)
    }

    fn target(entry: &PorcelainEntry, git_dir: PathBuf) -> WorktreeTarget {
        let stale_lock = entry.locked.as_ref().is_some_and(|reason| {
            judge_lock(parse_lock_reason(reason).as_ref(), process_start) == LockState::Stale
        });
        WorktreeTarget {
            path: PathBuf::from(&entry.path),
            git_dir,
            stale_lock,
        }
    }

    fn judge(&self, item: &Item, entry: Option<&PorcelainEntry>) -> Verdict {
        if self.is_in_operation(item) {
            return Verdict::Keep(KeptReason::InProgress);
        }
        let root = &self.main;
        let ahead = read(
            root,
            &[
                "rev-list",
                "--count",
                &format!("{}..{}", self.base_sha, item.sha),
            ],
        )
        .and_then(|count| count.trim().parse::<u32>().ok());
        let Some(ahead) = ahead else {
            return Verdict::Keep(KeptReason::NotSeenInBase);
        };
        // Asked at most once for one verdict: Git looks at every file of the worktree for it.
        let files_now = AskedOnce::new(Box::new(|| FilesNow::read(&item.worktree.as_ref()?.path)));
        if ahead > 0 && self.on(Guard::InBase) {
            let reason = self.why_history_is_not_in_base(item);
            return Verdict::Keep(match (&reason, &item.worktree) {
                // Another branch keeps the commits, and nothing keeps what is not committed.
                (KeptReason::InOther { .. }, Some(target)) => {
                    self.without_work(target, &files_now, reason)
                }
                _ => reason,
            });
        }
        if self.on(Guard::Moved)
            && self.is_without_work(item)
            && let Some(verdict) = self.kept_without_work(item, &files_now)
        {
            return verdict;
        }
        let mut ignored = Ignored::default();
        if let (Some(target), Some(entry)) = (&item.worktree, entry) {
            if entry.head.as_deref() != Some(item.sha.as_str()) {
                return Verdict::Keep(KeptReason::Changed);
            }
            if !target.path.exists() {
                return Verdict::Keep(KeptReason::FolderGone);
            }
            let path = normalize(&entry.path);
            if self.on(Guard::Task)
                && let Some(reason) = self.of_a_task(&path)
            {
                return Verdict::Keep(reason);
            }
            if let Some(reason) = self.worktrees_inside(&path) {
                return Verdict::Keep(reason);
            }
            if self.on(Guard::Lock) && entry.locked.is_some() && !target.stale_lock {
                return Verdict::Keep(KeptReason::LiveLock);
            }
            if self.on(Guard::Holders)
                && let Some(reason) = self.held(&path)
            {
                return Verdict::Keep(reason);
            }
            // Before the changes, which Git cannot tell from an unedited file of these.
            if self.on(Guard::Filtered)
                && let Some(reason) = self.filtered(&item.sha)
            {
                return Verdict::Keep(reason);
            }
            let Some(submodules) = submodules(&path) else {
                return Verdict::Keep(KeptReason::GitStopped);
            };
            // First what would be lost, since a person removes one with a submodule by hand.
            match self.ignored(&path, &files_now, &submodules) {
                Ok(found) => ignored = found,
                Err(reason) => return Verdict::Keep(reason),
            }
            if !submodules.is_empty() || target.git_dir.join("modules").exists() {
                return Verdict::Keep(KeptReason::Submodule);
            }
        }
        if self.on(Guard::OriginAhead)
            && let Some(branch) = &item.branch
            && let Some(remote) = self.origin.get(branch)
            && remote != &item.sha
        {
            let behind = read(
                root,
                &["rev-list", "--count", &format!("{}..{remote}", item.sha)],
            )
            .and_then(|count| count.trim().parse::<u32>().ok());
            if behind != Some(0) {
                return Verdict::Keep(KeptReason::OriginAhead);
            }
        }
        Verdict::Remove(ignored)
    }

    /// Why one without work of its own stays, or nothing when only the checks of every other item are left.
    fn kept_without_work(&self, item: &Item, files_now: &AskedOnce<'_>) -> Option<Verdict> {
        let is_put_back = self.is_put_back(item);
        let Some(target) = &item.worktree else {
            return Some(if is_put_back {
                Verdict::Keep(KeptReason::PutBack)
            } else {
                Verdict::Unlisted
            });
        };
        let reason = if is_put_back {
            KeptReason::PutBack
        } else if self.on(Guard::LastUse) && !is_unused(target, files_now) {
            KeptReason::NoWork
        } else if self.on(Guard::OnlyHere) && only_here::has_commits_only_here(self, item, target) {
            KeptReason::CommitsInLogOnly
        } else {
            return None;
        };
        Some(Verdict::Keep(self.without_work(target, files_now, reason)))
    }

    fn is_in_operation(&self, item: &Item) -> bool {
        let branch = item.branch.as_ref();
        let own = item.worktree.as_ref();
        branch.is_some_and(|name| self.held.contains(name))
            || own.is_some_and(|worktree| {
                OperationInProgress::in_git_dir(&worktree.git_dir).is_some()
            })
    }

    /// A task's line, and with it the way back to its conversation, leaves Atlas's list once its folder
    /// and Git's record are gone; its own card clears it away and keeps both.
    fn of_a_task(&self, worktree: &Path) -> Option<KeptReason> {
        match &self.tasks {
            None => Some(KeptReason::TasksUnknown),
            Some(tasks) => tasks.contains(worktree).then_some(KeptReason::Task),
        }
    }

    /// Git deletes a folder whole, with a worktree that stands in an ignored part of it.
    fn worktrees_inside(&self, worktree: &Path) -> Option<KeptReason> {
        let inside = places_inside(worktree, self.entries.iter().map(|(entry, _)| entry));
        let (paths, more) = shortened(inside);
        (!paths.is_empty()).then_some(KeptReason::HoldsWorktree { paths, more })
    }

    /// Why a worktree without a commit of its own stays: who works there, what is not committed, or
    /// that Git did not say, goes before `otherwise`.
    fn without_work(
        &self,
        target: &WorktreeTarget,
        files_now: &AskedOnce<'_>,
        otherwise: KeptReason,
    ) -> KeptReason {
        if !target.path.exists() {
            return KeptReason::FolderGone;
        }
        let path = normalize(&target.path.to_string_lossy());
        self.held(&path)
            .or_else(|| {
                self.files(&path, files_now, &[]).err().filter(|reason| {
                    matches!(reason, KeptReason::Uncommitted | KeptReason::GitStopped)
                })
            })
            .unwrap_or(otherwise)
    }

    fn ignored(
        &self,
        path: &Path,
        files_now: &AskedOnce<'_>,
        submodules: &[PathBuf],
    ) -> Result<Ignored, KeptReason> {
        let entries = self.files(path, files_now, submodules)?;
        let only_here = match only_here::files_only_here(&self.main, path, &entries) {
            Ok(files) => files,
            Err(NotCompared::Secret(path)) if self.on(Guard::Secret) => {
                let paths = vec![path];
                return Err(KeptReason::Secret { paths, more: 0 });
            }
            Err(NotCompared::Secret(_) | NotCompared::Unread) => return Err(KeptReason::Unchecked),
        };
        Ok(Ignored {
            entries,
            only_here,
            main: self.main.clone(),
        })
    }

    /// The base has not its commits, so it stays whatever this says.
    fn why_history_is_not_in_base(&self, item: &Item) -> KeptReason {
        let in_base = lone_work_in_base(&self.main, &self.common_dir, &self.base_sha, &item.sha);
        if matches!(in_base, InMain::Merged(_) | InMain::AsOtherCommits(_)) {
            return KeptReason::InBaseAsOtherCommits;
        }
        let holding = read(
            &self.main,
            &[
                "for-each-ref",
                "--contains",
                &item.sha,
                "--sort=-committerdate",
                "--format=%(refname)",
                "refs/heads",
            ],
        )
        .unwrap_or_default();
        let others = holding
            .lines()
            .filter_map(|line| line.strip_prefix("refs/heads/"))
            .filter(|name| Some(*name) != item.branch.as_deref());
        let others: Vec<&str> = others.collect();
        // The base branch here may be ahead of the one it was compared with.
        let base = others.iter().find(|name| **name == self.base_branch);
        base.or_else(|| others.first())
            .map_or(KeptReason::NotSeenInBase, |branch| KeptReason::InOther {
                branch: branch.to_string(),
            })
    }

    /// The first reflog entry's new id is where the branch was created; a head still there never
    /// moved. A detached worktree reads its own `HEAD` log.
    fn moved_since_created(&self, item: &Item) -> bool {
        self.creation_of(item)
            .is_some_and(|line| line.split_whitespace().nth(1) != Some(item.sha.as_str()))
    }

    fn is_put_back(&self, item: &Item) -> bool {
        !self.moved_since_created(item)
            && self.creation_of(item).is_some_and(|line| {
                line.split_once('\t')
                    .is_some_and(|(_, why)| why == PUT_BACK)
            })
    }

    fn creation_of(&self, item: &Item) -> Option<String> {
        let log = match (&item.branch, &item.worktree) {
            (Some(branch), _) if is_plain_ref_name(branch) => self
                .common_dir
                .join("logs")
                .join("refs")
                .join("heads")
                .join(branch),
            (None, Some(target)) => target.git_dir.join("logs").join("HEAD"),
            _ => return None,
        };
        read_first_line(&log)
    }

    fn held(&self, worktree: &Path) -> Option<KeptReason> {
        held_by(self.holders.as_deref(), worktree)
    }

    /// Files of the commit that `git worktree add` could not write here.
    fn filtered(&self, sha: &str) -> Option<KeptReason> {
        let checked_out = hardened_git::Filtered::CheckedOut(sha);
        match git_calls::runner::filtered_files(&self.main, &[], checked_out) {
            Ok(paths) if paths.is_empty() => None,
            Ok(paths) => Some(listed(
                &KeptReason::Filtered {
                    paths: vec![],
                    more: 0,
                },
                paths,
            )),
            Err(error) if error == git_calls::runner::CONDITIONAL_SETTINGS => {
                Some(KeptReason::Settings)
            }
            Err(_) => Some(KeptReason::GitStopped),
        }
    }

    /// Whether a package manager or a build made the folder it is in, whose thousands of names say
    /// nothing of a person's secrets. People tag large folders of their own as a cache too, so a tag
    /// alone says it only within an ignored `entry` that the main checkout has as well.
    fn is_among_made_names(&self, worktree: &Path, entry: &Path, path: &Path) -> bool {
        let is_in_main = self.main.join(entry).exists();
        let mut above = path.ancestors().skip(1);
        above.any(|above| {
            let folder = worktree.join(above);
            !above.as_os_str().is_empty()
                && (is_of_packages_or_cargo(&folder) || (is_in_main && is_made_folder(&folder)))
        })
    }

    /// The ignored entries, once nothing here would be lost with them: uncommitted or untracked
    /// changes; then, at any depth, what an ignored entry holds that names a secret, or a `.git`
    /// other than that of a submodule; then ignored entries that no build makes again and that the main
    /// checkout does not also have, ignored, at the same place.
    fn files(
        &self,
        worktree: &Path,
        files_now: &AskedOnce<'_>,
        submodules: &[PathBuf],
    ) -> Result<Vec<String>, KeptReason> {
        let FilesNow {
            is_changed,
            ignored,
            ..
        } = (**files_now).clone().ok_or(KeptReason::GitStopped)?;
        if is_changed && self.on(Guard::Uncommitted) {
            return Err(KeptReason::Uncommitted);
        }
        let ignored_entries: HashSet<&Path> = ignored.iter().map(Path::new).collect();
        let is_secret = |path: &Path| {
            let mut above = path.ancestors();
            names_a_secret(path)
                && above
                    .find(|above| ignored_entries.contains(above))
                    .is_some_and(|entry| !self.is_among_made_names(worktree, entry, path))
        };
        let secret: Vec<String> = match found_inside(worktree, ENTRIES_LOOKED_AT, is_secret) {
            Ok(found) => found
                .iter()
                .filter(|path| {
                    !submodules
                        .iter()
                        .any(|submodule| **path == submodule.join(".git"))
                })
                .map(|path| path.to_string_lossy().into_owned())
                .collect(),
            Err(Unfinished) => return Err(KeptReason::Unchecked),
        };
        if self.on(Guard::Secret) && !secret.is_empty() {
            return Err(listed(
                &KeptReason::Secret {
                    paths: vec![],
                    more: 0,
                },
                secret,
            ));
        }
        if !self.on(Guard::Files) || ignored.is_empty() {
            return Ok(ignored);
        }
        if ignored.len() > IGNORED_CHECK_CAP {
            return Err(listed(
                &KeptReason::Files {
                    paths: vec![],
                    more: 0,
                },
                ignored,
            ));
        }
        let present: Vec<&String> = ignored
            .iter()
            .filter(|path| std::fs::symlink_metadata(self.main.join(path)).is_ok())
            .collect();
        // Newline-separated: a name Git quotes never matches, so its worktree stays.
        let mut args = vec!["check-ignore", "--"];
        args.extend(present.iter().map(|path| path.as_str()));
        let ignored_in_main: HashSet<String> = if present.is_empty() {
            HashSet::new()
        } else {
            read(&self.main, &args)
                .unwrap_or_default()
                .lines()
                .map(|path| path.trim_end_matches('/').to_string())
                .collect()
        };
        let lacking: Vec<String> = ignored
            .iter()
            .filter(|path| {
                !ignored_in_main.contains(*path) && !is_made_again(worktree, Path::new(path))
            })
            .cloned()
            .collect();
        if lacking.is_empty() {
            return Ok(ignored);
        }
        Err(listed(
            &KeptReason::Files {
                paths: vec![],
                more: 0,
            },
            lacking,
        ))
    }
}

/// Where Git's `entries` stand in the folder `worktree`, itself left out.
fn places_inside<'a>(
    worktree: &Path,
    entries: impl Iterator<Item = &'a PorcelainEntry>,
) -> Vec<String> {
    entries
        .map(|entry| normalize(&entry.path))
        .filter_map(|path| Some(path.strip_prefix(worktree).ok()?.to_path_buf()))
        .filter(|path| !path.as_os_str().is_empty())
        .map(|path| path.to_string_lossy().into_owned())
        .collect()
}

/// The places of its submodules. Git refuses to remove a worktree that has one, whatever is in it.
fn submodules(worktree: &Path) -> Option<Vec<PathBuf>> {
    let staged = read(worktree, &["ls-files", "--stage", "-z"])?;
    let links = staged
        .split('\0')
        .filter(|line| line.starts_with("160000 "));
    Some(
        links
            .filter_map(|line| Some(line.split_once('\t')?.1.into()))
            .collect(),
    )
}

/// What Git says of a worktree's files, with the edits it was told not to look at.
#[derive(Clone)]
pub(super) struct FilesNow {
    is_changed: bool,
    /// A file of the commit is not there.
    pub(super) is_missing_any: bool,
    /// Sorted.
    ignored: Vec<String>,
}

/// What [`FilesNow::read`] says of one worktree while one verdict on it is reached.
type AskedOnce<'a> = LazyCell<Option<FilesNow>, Box<dyn FnOnce() -> Option<FilesNow> + 'a>>;

impl FilesNow {
    pub(super) fn read(worktree: &Path) -> Option<Self> {
        let asked = [
            "status",
            "--porcelain=v1",
            "-z",
            "--ignored",
            "--untracked-files=normal",
        ];
        let status = read(worktree, &asked)?;
        let mut now = Self {
            is_changed: false,
            is_missing_any: false,
            ignored: Vec::new(),
        };
        let mut fields = status.split('\0');
        while let Some(field) = fields.next() {
            if field.len() < 4 {
                continue;
            }
            let (code, path) = field.split_at(3);
            if code.starts_with('R') || code.starts_with('C') {
                fields.next();
            }
            if code == "!! " {
                now.ignored.push(path.trim_end_matches('/').to_string());
            } else {
                now.is_changed = true;
                now.is_missing_any |= code.ends_with("D ");
            }
        }
        now.is_changed |= !edits_hidden_from_status(worktree, &[], worktree)
            .ok()?
            .is_empty();
        now.ignored.sort();
        Some(now)
    }
}

/// The last look before Git deletes `worktree`, at what cannot be made again: its head, an operation that
/// began, names that were not judged, a worktree made inside it, and last the files it alone has.
pub(super) fn is_as_judged(worktree: &WorktreeTarget, sha: &str, ignored: &Ignored) -> bool {
    trimmed(&worktree.path, &["rev-parse", "HEAD"]).as_deref() == Some(sha)
        && OperationInProgress::in_git_dir(&worktree.git_dir).is_none()
        && FilesNow::read(&worktree.path)
            .is_some_and(|now| !now.is_changed && now.ignored == ignored.entries)
        && listed_worktrees(&worktree.path).is_some_and(|listed| {
            let path = normalize(&worktree.path.to_string_lossy());
            places_inside(&path, parse_porcelain(&listed).iter()).is_empty()
        })
        && only_here::files_only_here(&ignored.main, &worktree.path, &ignored.entries)
            .is_ok_and(|now| now == ignored.only_here)
}

/// Whether a worktree is on `branch`, or an operation in one gives it back when it ends. One that
/// cannot be told is in use.
pub(super) fn is_branch_in_use(root: &Path, branch: &str) -> bool {
    let held =
        common_dir_of(root).and_then(|common_dir| branches_held_in_any(&common_dir, None).ok());
    let (Some(listed), Some(held)) = (listed_worktrees(root), held) else {
        return true;
    };
    held.contains(branch)
        || parse_porcelain(&listed)
            .iter()
            .any(|entry| entry.branch.as_deref() == Some(branch))
}

/// Whether the entry at `path` names a secret, or is Claude Code's local settings.
fn names_a_secret(path: &Path) -> bool {
    let path = path.to_string_lossy();
    connected_code::code_reader::refusal::path_refusal(&path)
        == Some(connected_code::code_reader::SECRET)
        || path == LOCAL_SETTINGS
        || path.ends_with(&format!("/{LOCAL_SETTINGS}"))
}

/// Whether what `folder` holds is made again by a package manager or a build. Cargo's `target` lacks the
/// tag of a cache where a script made the folder before Cargo did.
fn is_made_folder(folder: &Path) -> bool {
    is_proven_made(folder)
        || (folder.ends_with("target") && folder.with_file_name("Cargo.toml").exists())
}

/// The same by what the tool itself wrote there, for a folder that no other checkout has.
fn is_proven_made(folder: &Path) -> bool {
    is_of_packages_or_cargo(folder) || is_tagged_as_cache(folder)
}

fn is_of_packages_or_cargo(folder: &Path) -> bool {
    folder.ends_with("node_modules")
        || (folder.ends_with("target") && folder.join(".rustc_info.json").exists())
        || (folder.join("pyvenv.cfg").exists() && is_tagged_as_cache(folder))
}

/// The first line that the Cache Directory Tagging Specification asks of a `CACHEDIR.TAG`.
const CACHE_SIGNATURE: &[u8] = b"Signature: 8a477f597d28d172789f06886806bc55";

fn is_tagged_as_cache(folder: &Path) -> bool {
    let mut first = [0; CACHE_SIGNATURE.len()];
    std::fs::File::open(folder.join("CACHEDIR.TAG"))
        .and_then(|mut tag| tag.read_exact(&mut first))
        .is_ok_and(|()| first == CACHE_SIGNATURE)
}

fn is_made_again(worktree: &Path, path: &Path) -> bool {
    let mut places = path.ancestors();
    places.any(|place| !place.as_os_str().is_empty() && is_proven_made(&worktree.join(place)))
}

fn is_unused(target: &WorktreeTarget, files_now: &AskedOnce<'_>) -> bool {
    last_use::last_use_of(target, files_now).is_some_and(|at| {
        SystemTime::now()
            .duration_since(at)
            .is_ok_and(|unused| unused >= UNUSED_FOR)
    })
}

fn shortened(mut paths: Vec<String>) -> (Vec<String>, u32) {
    paths.sort();
    let more = u32::try_from(paths.len().saturating_sub(PATHS_SHOWN)).unwrap_or(u32::MAX);
    paths.truncate(PATHS_SHOWN);
    (paths, more)
}

fn listed(kind: &KeptReason, paths: Vec<String>) -> KeptReason {
    let (paths, more) = shortened(paths);
    match kind {
        KeptReason::Secret { .. } => KeptReason::Secret { paths, more },
        KeptReason::Filtered { .. } => KeptReason::Filtered { paths, more },
        _ => KeptReason::Files { paths, more },
    }
}

/// Judges by origin as last fetched, and asks no remote.
pub(super) fn plan_without_fetch(
    root: &Path,
    holders: Option<Vec<Holder>>,
    tasks: Option<Vec<PathBuf>>,
) -> Result<Plan, &'static str> {
    let fetch = if has_origin(root) {
        FetchOutcome {
            state: FetchState::NotFetched,
            at: last_fetch_at(root),
        }
    } else {
        FetchOutcome {
            state: FetchState::NoRemote,
            at: None,
        }
    };
    let census = Census::read(root, holders, tasks, fetch.state)?;
    Ok(plan(root, &census, fetch))
}

/// Fetches, then judges. The fetch only ever adds to what `origin/<base>` holds, so a failed
/// one keeps more, never less.
pub(super) fn fetch_and_plan(
    turns: &Turns,
    root: &Path,
    holders: Option<Vec<Holder>>,
    tasks: Option<Vec<PathBuf>>,
) -> Result<Plan, &'static str> {
    let fetch = if !has_origin(root) {
        FetchOutcome {
            state: FetchState::NoRemote,
            at: None,
        }
    } else if git_calls::turn::fetch_prune_origin(turns, root) {
        FetchOutcome {
            state: FetchState::Fetched,
            at: last_fetch_at(root),
        }
    } else {
        FetchOutcome {
            state: FetchState::Failed,
            at: last_fetch_at(root),
        }
    };
    let census = Census::read(root, holders, tasks, fetch.state)?;
    Ok(plan(root, &census, fetch))
}

/// The plan: every candidate, those to remove oldest last commit first.
pub(super) fn plan(root: &Path, census: &Census, fetch: FetchOutcome) -> Plan {
    let mut remove = Vec::new();
    let mut kept = Vec::new();
    for (mut item, verdict) in census.items() {
        match verdict {
            Verdict::Remove(ignored) => {
                if item.last_commit_at.is_none() {
                    item.last_commit_at =
                        trimmed(root, &["log", "-1", "--format=%ct", &item.sha, "--"])
                            .and_then(|at| at.parse().ok());
                }
                item.ignored = ignored;
                let branch = item.branch.as_deref();
                match branch.map_or_else(|| Some(Vec::new()), |name| settings_of(root, name)) {
                    Some(settings) => {
                        item.settings = settings;
                        remove.push(item);
                    }
                    None => kept.push((item, KeptReason::GitStopped)),
                }
            }
            Verdict::Keep(reason) => kept.push((item, reason)),
            Verdict::Unlisted => {}
        }
    }
    remove.sort_by_key(|item| (item.last_commit_at.unwrap_or(i64::MAX), item.key.clone()));
    Plan {
        root: root.to_path_buf(),
        base_branch: census.base_branch.clone(),
        base_sha: census.base_sha.clone(),
        fetch,
        remove,
        kept,
    }
}

/// The `branch.<name>` section of the repository's own config, in order, a name said twice too.
pub(super) fn settings_of(root: &Path, branch: &str) -> Option<Vec<(String, String)>> {
    let listed = read(root, &["config", "--local", "-z", "--list"])?;
    let section = format!("branch.{branch}.");
    let settings = listed.split('\0').filter_map(|entry| {
        // A setting without a value is true.
        let (name, value) = entry.split_once('\n').unwrap_or((entry, "true"));
        let name = name.strip_prefix(&section)?;
        // `branch.a.b.remote` is a setting of the branch `a.b`.
        (!name.contains('.')).then(|| (name.to_string(), value.to_string()))
    });
    Some(settings.collect())
}

/// The one item as a census without holders reads it now; `None` when it is gone. The processes
/// are read last, since one can begin while the rest is judged.
pub(super) fn recheck(
    census: &Census,
    key: &str,
    holders: impl FnOnce() -> Option<Vec<Holder>>,
) -> Option<(Item, Verdict)> {
    let candidate = census
        .candidates()
        .into_iter()
        .find(|candidate| candidate.item.key == key)?;
    let verdict = census.verdict(&candidate);
    let held = match (&verdict, &candidate.item.worktree) {
        (Verdict::Remove(_), Some(worktree)) => {
            let path = normalize(&worktree.path.to_string_lossy());
            held_by(holders().as_deref(), &path)
        }
        _ => None,
    };
    Some((candidate.item, held.map_or(verdict, Verdict::Keep)))
}
