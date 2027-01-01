//! One row per worktree `git worktree list` reports, with where its head stands against the
//! base branch and who holds it.

mod kept_listing;
mod known_heads;
mod remote;

#[cfg(test)]
mod tests;

use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, Instant};

use atlas_contract::{Budget, Halt};
use hardened_git::{HeadMove, worktree_listing};
use serde::Serialize;

use git_calls::runner::{LocalReadFailure, Refusal};
use git_calls::worktree_places::{
    admin_ids_by_worktree, modified, points_back, resolve_as_far_as_it_exists as normalize,
};

use crate::work_status::fingerprint::repository_stamp;
use agents_at_work::agent_processes::{AgentProcess, TerminalProgram};
use agents_at_work::agent_roll::{Agents, Left, Program};
use agents_at_work::agent_tool::AgentTool;
use agents_at_work::git_read::{git_read, read_first_line, read_last_lines, unless_late};
use agents_at_work::lock::{LockState, LockTool, judge_lock, parse_lock_reason, process_start};
use agents_at_work::unread::Unread;
use agents_at_work::worktrees_listed::{PorcelainEntry, is_plain_ref_name, parse_porcelain};
use granted_vault::SourceRefusal;
use kept_listing::Listing;
use known_heads::{KnownHeads, Wanted};

/// The shares of one listing's deadline that its parts get. A part that is late is unknown in that
/// answer. The answer stands while Git's records do, for a minute at most; then the part is read again.
const NAMING_SHARE: Duration = Duration::from_secs(10);
const HEADS_SHARE: Duration = Duration::from_secs(15);
const BASE_LINE_SHARE: Duration = Duration::from_secs(10);

/// Where a worktree's head stands against the base branch (`main` in most repositories).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(rename = "WorktreeStanding"))]
#[serde(rename_all = "camelCase")]
pub(crate) enum Standing {
    /// The main checkout, or a worktree on the base branch itself; never a merged row.
    Base,
    /// The branch moved after it was created, and its head is an ancestor of the base off the
    /// base's first-parent line, or the base was moved up to a commit that was made on the branch: merged.
    Merged,
    /// Nothing beyond the base, and nothing of its own that the base took in.
    NoCommits,
    /// The head has commits the base does not.
    Ahead,
    /// No base branch, or the head could not be measured.
    Unknown,
}

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct WorktreeLock {
    state: LockState,
    tool: LockTool,
    agent_id: Option<String>,
    pid: Option<u32>,
    /// Seconds since the epoch, from the reason.
    session_started_at: Option<i64>,
    /// Milliseconds since the epoch: the `locked` file's modified time.
    locked_at: Option<u64>,
}

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct WorktreeRow {
    /// Git's administrative id, or `main` for the main checkout.
    id: String,
    path: String,
    branch: Option<String>,
    head: Option<String>,
    main_checkout: bool,
    missing: bool,
    standing: Standing,
    ahead: Option<u32>,
    /// Seconds since the epoch.
    last_commit_at: Option<i64>,
    last_commit_author: Option<String>,
    lock: Option<WorktreeLock>,
    /// Agent programs that stand in this worktree, or run a command in it, and in no deeper one.
    agent_processes: Vec<WorktreeProcess>,
    /// Agent programs that worked here and do so no more, the last to leave first. One that is at
    /// work in another folder is not told, nor one from before Atlas started.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    #[cfg_attr(test, ts(optional, as = "Option<_>"))]
    left_agents: Vec<LeftAgent>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct LeftAgent {
    pid: u32,
    tool: AgentTool,
    /// Seconds since the epoch.
    started_at: Option<i64>,
    /// Milliseconds since the epoch: when Atlas last saw it at work here, not when it ended.
    last_here_ms: i64,
    program: Program,
    /// As [`WorktreeProcess::terminal`].
    terminal: Option<TerminalProgram>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct WorktreeProcess {
    pid: u32,
    tool: AgentTool,
    /// Seconds since the epoch.
    started_at: Option<i64>,
    /// Its own working folder lies here. Otherwise it stands elsewhere and only ran a command here.
    stands_here: bool,
    /// The terminal program it runs in, Atlas among them; none when none of its ancestors is in the
    /// closed list (tmux, a launchd job, an unknown program).
    terminal: Option<TerminalProgram>,
}

#[derive(Clone)]
pub(super) struct RepositoryRead {
    pub(super) root: PathBuf,
    pub(super) repository: String,
    pub(super) host: Option<String>,
    /// `None` where Git was late.
    pub(super) has_remote: Option<bool>,
    pub(super) base_branch: Option<String>,
    pub(super) rows: Vec<WorktreeRow>,
    /// Git was late for no part of it.
    pub(super) is_whole: bool,
}

/// What a head with nothing beyond the base can be told apart by.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct ZeroAheadEvidence {
    /// `None` when the base's first-parent line could not be read.
    pub(crate) on_first_parent: Option<bool>,
    /// The branch's head differs from where its reflog says it was created.
    pub(crate) moved_since_created: bool,
    /// The head was committed on the branch, as its reflog says, and did not come to it from elsewhere.
    pub(crate) is_made_there: bool,
}

pub(crate) fn standing_of(
    is_base: bool,
    ahead: Option<u32>,
    evidence: ZeroAheadEvidence,
) -> Standing {
    if is_base {
        return Standing::Base;
    }
    match ahead {
        None => Standing::Unknown,
        Some(0) => match evidence.on_first_parent {
            None => Standing::Unknown,
            Some(false) if evidence.moved_since_created => Standing::Merged,
            Some(true) if evidence.is_made_there => Standing::Merged,
            Some(true | false) => Standing::NoCommits,
        },
        Some(_) => Standing::Ahead,
    }
}

fn unread_after(failure: LocalReadFailure, folder: &Path) -> Unread {
    match failure {
        LocalReadFailure::Missing => Unread::GitMissing,
        LocalReadFailure::Unstartable | LocalReadFailure::TooLarge => Unread::Unreadable,
        LocalReadFailure::Refused => match Refusal::of(folder.ancestors()) {
            Refusal::OfRepository => Unread::GitRefused,
            Refusal::NotRepository => Unread::NotRepository,
        },
    }
}

pub(super) fn read_repository(
    chosen: &Path,
    agents: &Agents,
    budget: &Budget,
) -> Result<RepositoryRead, Halt<Unread>> {
    let listing = if let Some(listing) = kept_listing::that_holds(chosen) {
        listing
    } else {
        let listing = Arc::new(list_repository(chosen, budget)?);
        kept_listing::keep(Arc::clone(&listing));
        listing
    };
    let mut read = listing.read.clone();
    attach_agent_processes(&mut read.rows, &agents.at_work);
    attach_left_agents(&mut read.rows, &agents.left);
    Ok(read)
}

/// Late only when Git did not list the worktrees in time: every other part has a share of its own.
fn list_repository(chosen: &Path, budget: &Budget) -> Result<Listing, Halt<Unread>> {
    let read_at = Instant::now();
    let refused = |halt| match halt {
        Halt::Late => Halt::Late,
        Halt::Refused(failure) => Halt::Refused(unread_after(failure, chosen)),
    };
    let toplevel = git_read(chosen, &["rev-parse", "--show-toplevel"], budget).map_err(refused)?;
    let root = granted_vault::GrantedSource::named(toplevel.trim())
        .map_err(|refusal| Halt::Refused(SourceRefusal::of(refusal).into()))?
        .into_path();
    let common_dir = git_read(
        &root,
        &["rev-parse", "--path-format=absolute", "--git-common-dir"],
        budget,
    )
    .map_err(refused)?;
    let common_dir = PathBuf::from(common_dir.trim());
    let stamp = repository_stamp(&common_dir);
    let listing = worktree_listing(
        |args| git_read(&root, args, budget),
        LocalReadFailure::is_refusal,
    )
    .map_err(refused)?;
    let entries = parse_porcelain(&listing);
    let pointers = entries
        .iter()
        .map(|entry| Path::new(&entry.path).join(".git"))
        .map(|pointer| {
            let written = modified(&pointer);
            (pointer, written)
        })
        .collect();

    let naming = budget.share(NAMING_SHARE);
    let remotes = unless_late(&root, &naming, |read| Some(remote::remotes(read)));
    let named = unless_late(&root, &naming, |read| {
        let has_no_remote = matches!(&remotes, Ok(Some(remotes)) if !remotes.is_any);
        named_base(read, entries.first().filter(|_| has_no_remote))
    });
    let has_names = remotes.is_ok() && named.is_ok();
    let remotes = remotes.ok().flatten();
    let has_remote = remotes.as_ref().map(|remotes| remotes.is_any);
    let remotes = remotes.unwrap_or_default();
    let repository = remotes.slug.unwrap_or_else(|| folder_name(&root));
    let (base_branch, base_head) = named
        .ok()
        .flatten()
        .map_or((None, None), |(branch, head)| (Some(branch), head));
    let admin_ids = admin_ids_by_worktree(&common_dir);

    let mut rows: Vec<WorktreeRow> = entries
        .iter()
        .enumerate()
        .filter(|(_, entry)| !entry.bare)
        .filter_map(|(index, entry)| {
            let main_checkout = index == 0;
            let id = if main_checkout {
                "main".to_string()
            } else {
                admin_ids.get(&normalize(&entry.path)).cloned()?
            };
            let path = PathBuf::from(&entry.path);
            let missing = !path.exists();
            if !main_checkout
                && !missing
                && !normalize(&entry.path).starts_with(&root)
                && !points_back(&path, &common_dir, &id)
            {
                return None;
            }
            Some(base_row(entry, id, main_checkout, missing, &common_dir))
        })
        .collect();

    let base = Base {
        branch: base_branch.as_deref(),
        head: base_head.as_deref(),
    };
    let known = known_heads::from_last_read();
    let (known, has_heads) = measure_heads(&root, &mut rows, base, &known, budget);
    known_heads::keep(known);
    let has_line = judge_standing(&root, &common_dir, &mut rows, base, budget);
    let is_whole = has_names && has_heads && has_line;
    Ok(Listing {
        chosen: chosen.to_path_buf(),
        common_dir,
        stamp,
        pointers,
        read_at,
        read: RepositoryRead {
            root,
            repository,
            host: remotes.host,
            has_remote,
            base_branch,
            rows,
            is_whole,
        },
    })
}

fn folder_name(root: &Path) -> String {
    root.file_name()
        .map_or_default(|name| name.to_string_lossy().into_owned())
}

fn base_row(
    entry: &PorcelainEntry,
    id: String,
    main_checkout: bool,
    missing: bool,
    common_dir: &Path,
) -> WorktreeRow {
    let lock = entry.locked.as_ref().map(|reason| {
        let parsed = parse_lock_reason(reason);
        let state = judge_lock(parsed.as_ref(), process_start);
        let locked_at =
            std::fs::symlink_metadata(common_dir.join("worktrees").join(&id).join("locked"))
                .and_then(|meta| meta.modified())
                .ok()
                .and_then(|time| u64::try_from(::confined_files::epoch_milliseconds(time)).ok());
        WorktreeLock {
            state,
            tool: parsed
                .as_ref()
                .map_or(LockTool::Unknown, |reason| reason.tool),
            agent_id: parsed.as_ref().and_then(|reason| reason.agent_id.clone()),
            pid: parsed.as_ref().map(|reason| reason.pid),
            session_started_at: parsed.as_ref().map(|reason| reason.started_at),
            locked_at,
        }
    });
    WorktreeRow {
        id,
        path: entry.path.clone(),
        branch: entry.branch.clone(),
        head: entry.head.clone(),
        main_checkout,
        missing,
        standing: Standing::Unknown,
        ahead: None,
        last_commit_at: None,
        last_commit_author: None,
        lock,
        agent_processes: vec![],
        left_agents: vec![],
    }
}

/// The base branch and its head. Without a remote no name but that of the main checkout's branch says
/// where work goes: `lone_main` is that checkout.
fn named_base(
    read: &dyn Fn(&[&str]) -> Option<String>,
    lone_main: Option<&PorcelainEntry>,
) -> Option<(String, Option<String>)> {
    if let Some(line) = git_calls::base_line::base_line(&read) {
        let head = verified_head(read, &line.reference);
        return Some((line.branch, head));
    }
    let main = lone_main.filter(|entry| !entry.bare)?;
    Some((main.branch.clone()?, main.head.clone()))
}

fn verified_head(read: &dyn Fn(&[&str]) -> Option<String>, reference: &str) -> Option<String> {
    read(&["rev-parse", "--verify", "--quiet", reference])
        .map(|head| head.trim().to_string())
        .filter(|head| !head.is_empty())
}

/// What the worktrees are measured against.
#[derive(Clone, Copy)]
struct Base<'a> {
    branch: Option<&'a str>,
    head: Option<&'a str>,
}

/// Fills what Git says of each row's head: what is known, then what it answers within its share.
/// The heads now known, and whether none was left out.
fn measure_heads(
    root: &Path,
    rows: &mut [WorktreeRow],
    base: Base<'_>,
    known: &KnownHeads,
    budget: &Budget,
) -> (KnownHeads, bool) {
    let (known, is_whole) = {
        let heads_of = |is_counted: fn(&WorktreeRow, Base<'_>) -> bool| {
            rows.iter()
                .filter(|row| is_counted(row, base))
                .filter_map(|row| row.head.as_deref())
                .collect()
        };
        let wanted = Wanted {
            heads: heads_of(|_, _| true),
            counted: heads_of(|row, base| !stands_on_base_branch(row, base.branch)),
            base_head: base.head,
        };
        known.brought_up_to_date(root, &wanted, &budget.share(HEADS_SHARE))
    };
    for row in rows {
        let Some(head) = row.head.as_deref() else {
            continue;
        };
        row.ahead = if stands_on_base_branch(row, base.branch) {
            // The base branch is the base, even with unpushed commits beside a fetched remote.
            Some(0)
        } else {
            base.head.and_then(|_| known.ahead(head))
        };
        if let Some(last) = known.last_commit(head) {
            row.last_commit_at = Some(last.at);
            row.last_commit_author.clone_from(&last.author);
        }
    }
    (known, is_whole)
}

/// Where each row stands against the base, whose first-parent line is read once and only when some
/// head has nothing beyond it. `false` when that line was wanted and late.
fn judge_standing(
    root: &Path,
    common_dir: &Path,
    rows: &mut [WorktreeRow],
    base: Base<'_>,
    budget: &Budget,
) -> bool {
    let Some(base_head) = base.head else {
        return true;
    };
    let needs_line = rows
        .iter()
        .any(|row| !is_base_row(row, base.branch) && row.ahead == Some(0));
    let line = if needs_line {
        let args = ["rev-list", "--first-parent", base_head];
        git_read(root, &args, &budget.share(BASE_LINE_SHARE))
    } else {
        Ok(String::new())
    };
    let first_parent: Option<HashSet<&str>> = line.as_ref().ok().map(|text| text.lines().collect());
    for row in rows {
        let is_base = is_base_row(row, base.branch);
        let on_first_parent = first_parent
            .as_ref()
            .map(|line| row.head.as_ref().is_some_and(|head| line.contains(&**head)));
        let is_asked = !is_base && row.ahead == Some(0);
        let evidence = ZeroAheadEvidence {
            on_first_parent,
            moved_since_created: is_asked && moved_since_created(common_dir, row),
            is_made_there: is_asked
                && on_first_parent == Some(true)
                && is_made_there(common_dir, row),
        };
        row.standing = standing_of(is_base, row.ahead, evidence);
    }
    !matches!(line, Err(Halt::Late))
}

/// The first reflog entry's new id is where the branch was created; a head still there never
/// moved, so it has nothing that could have been merged. A detached head reads its own log.
fn moved_since_created(common_dir: &Path, row: &WorktreeRow) -> bool {
    let created = reflog_of(common_dir, row)
        .and_then(|log| read_first_line(&log))
        .and_then(|line| line.split_whitespace().nth(1).map(str::to_string));
    row.head.is_some() && created.is_some() && created != row.head
}

/// Whether the head was committed on the branch, by the newest entries of the same reflog.
fn is_made_there(common_dir: &Path, row: &WorktreeRow) -> bool {
    let log = reflog_of(common_dir, row).and_then(|log| read_last_lines(&log));
    log.is_some_and(|log| {
        let moves = log.lines().filter_map(|line| {
            let (ids, why) = line.split_once('\t')?;
            Some(HeadMove {
                commit: ids.split_whitespace().nth(1)?.to_string(),
                at: 0,
                why: why.to_string(),
            })
        });
        let mut to_head = moves.filter(|one| Some(&one.commit) == row.head.as_ref());
        to_head.any(|one| one.is_made())
    })
}

fn reflog_of(common_dir: &Path, row: &WorktreeRow) -> Option<PathBuf> {
    match row.branch.as_deref() {
        Some(branch) => is_plain_ref_name(branch).then(|| {
            common_dir
                .join("logs")
                .join("refs")
                .join("heads")
                .join(branch)
        }),
        None => Some(
            common_dir
                .join("worktrees")
                .join(&row.id)
                .join("logs")
                .join("HEAD"),
        ),
    }
}

fn is_base_row(row: &WorktreeRow, base: Option<&str>) -> bool {
    row.main_checkout || stands_on_base_branch(row, base)
}

fn stands_on_base_branch(row: &WorktreeRow, base: Option<&str>) -> bool {
    base.is_some() && row.branch.as_deref() == base
}

/// Index of the deepest worktree containing a folder, on whole path components. A missing worktree
/// still claims its folder, so work in a removed nested worktree never falls to its parent.
/// O(rows) per folder over paths normalized once.
fn deepest_row(paths: &[PathBuf], folder: &Path) -> Option<usize> {
    paths
        .iter()
        .enumerate()
        .filter(|(_, path)| folder.starts_with(path))
        .max_by_key(|(_, path)| path.components().count())
        .map(|(index, _)| index)
}

fn normalized_paths(rows: &[WorktreeRow]) -> Vec<PathBuf> {
    rows.iter().map(|row| normalize(&row.path)).collect()
}

/// One entry per agent per worktree, however many of its folders the agent works in.
pub(crate) fn attach_agent_processes(rows: &mut [WorktreeRow], processes: &[AgentProcess]) {
    let paths = normalized_paths(rows);
    for process in processes {
        let folder = normalize(&process.folder.to_string_lossy());
        let Some(row) = deepest_row(&paths, &folder).and_then(|index| rows.get_mut(index)) else {
            continue;
        };
        if row.missing {
            continue;
        }
        let mut known = row.agent_processes.iter_mut();
        if let Some(known) = known.find(|known| known.pid == process.pid) {
            known.stands_here |= process.stands_here;
            continue;
        }
        row.agent_processes.push(WorktreeProcess {
            pid: process.pid,
            tool: process.tool.into(),
            started_at: process.started_at,
            stands_here: process.stands_here,
            terminal: process.terminal,
        });
    }
    for row in rows.iter_mut() {
        row.agent_processes.sort_by_key(|process| process.pid);
    }
}

/// One entry per agent per worktree: `left` has the last to leave first, so its first is its last.
fn attach_left_agents(rows: &mut [WorktreeRow], left: &[Left]) {
    let paths = normalized_paths(rows);
    for Left {
        agent,
        last_here_ms,
        program,
    } in left
    {
        let folder = normalize(&agent.folder.to_string_lossy());
        let Some(row) = deepest_row(&paths, &folder).and_then(|index| rows.get_mut(index)) else {
            continue;
        };
        let is_told = (row.left_agents.iter())
            .any(|told| (told.pid, told.started_at) == (agent.pid, agent.started_at));
        if row.missing || is_told {
            continue;
        }
        row.left_agents.push(LeftAgent {
            pid: agent.pid,
            tool: agent.tool.into(),
            started_at: agent.started_at,
            last_here_ms: *last_here_ms,
            program: *program,
            terminal: agent.terminal,
        });
    }
}
