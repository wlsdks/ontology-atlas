//! A year of one person's work with agents in the open project, day by day and week by week, from
//! Git and Improve's ledger. Counts only: no subject, address, path or session.

use std::path::{Path, PathBuf};
use std::time::Duration;

use atlas_contract::{Budget, Count, Late, Millis, Moment, wire};
use git_calls::code_sources::CodeSources;
use git_calls::repo::find_repo_root_or_refusal;
use git_calls::worktree_places::common_dir;
use granted_vault::{
    GrantedSource, GrantedVault, bound_inside_a_hidden_folder, just_start_container,
};

use crate::harness_improve::runtime::past::{Past, PastGap};
use calendar::Calendar;
use named_agent::NamedAgent;
use so_far::DaysSoFar;
use tally::Tally;

pub(crate) mod calendar;
mod code_part;
mod history;
mod named_agent;
mod person;
pub(crate) mod so_far;
mod standing;
mod tally;
#[cfg(test)]
mod tests;

const WEEK_DAYS: usize = 7;
const WEEKS: usize = 53;
const DAYS: usize = WEEKS * WEEK_DAYS;

/// The most every history may take together. Its log took 2.4 s over 26,000 commits.
const HISTORY_MOST: Duration = Duration::from_secs(20);

/// Every date is `YYYY-MM-DD` on this computer's clock.
#[wire(output)]
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct WorkYear {
    /// The first of the days looked at, a Monday.
    first_date: String,
    /// Today when it was read, and the last of those days.
    last_date: String,
    /// The days with a commit or a session, oldest first.
    days: Vec<WorkDay>,
    /// All 53, oldest first, each from Monday to Sunday; the last holds today.
    weeks: Vec<WorkWeek>,
    /// The day the oldest session in Improve's ledger began. Nothing is known of sessions before it:
    /// the ledger forgets after the time chosen in Settings.
    sessions_from_date: Option<String>,
    /// The end of Improve's last check; a later session is not counted yet.
    sessions_checked_at: Option<Moment>,
    /// Why the commits and the project's counts tell less than all; empty when nothing is missing.
    commit_gaps: Vec<CommitGap>,
    /// Why the sessions tell less than all.
    session_gaps: Vec<SessionGap>,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct WorkDay {
    date: String,
    /// Commits, merges aside, that name an agent as co-author and whose author, read through the
    /// repository's mailmap, has the address or the name this repository's Git is set to; by the
    /// author's time. A namesake in the same project is counted too.
    commits: Count,
    /// Whose names those commits carry, in the order of `NamedAgent`. One that names two agents
    /// counts for each, so these may add up to more than `commits`.
    agents: Vec<DayAgent>,
    /// Main sessions that began on it.
    sessions: Count,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct DayAgent {
    agent: NamedAgent,
    /// Never zero.
    commits: Count,
}

/// A part is `null` where its source does not reach back to the week or cannot be read; a week of
/// zeros was quiet.
#[wire(output)]
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct WorkWeek {
    first_date: String,
    last_date: String,
    commits: Option<CommitWeek>,
    sessions: Option<SessionWeek>,
    project: Option<ProjectWeek>,
}

/// The person's own commits that name an agent, as `WorkDay` counts them.
#[wire(output)]
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct CommitWeek {
    commits: Count,
    /// Days with such a commit.
    days: Count,
    /// Parts of the code they touched: three folders below `src` and `src-tauri`, else two.
    parts: Count,
}

/// The person's sessions. Each stands, with all it did and the runs it started, in the week it
/// began.
#[wire(output)]
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct SessionWeek {
    /// Main sessions.
    sessions: Count,
    /// Days on which a main session began.
    days: Count,
    /// Typed in main sessions; what a run was given, an agent wrote.
    typed_messages: Count,
    main_tool_calls: Count,
    /// Of subagents and teammates.
    run_tool_calls: Count,
    /// Without the teammates, as Improve counts them.
    subagent_runs: Count,
    teammate_runs: Count,
    /// The turns of main sessions added up: sessions side by side make more of it than the clock
    /// shows.
    turn_ms: Millis,
    /// The most that the turns of one main session add up to.
    longest_session_turn_ms: Millis,
    /// Main sessions whose turns say how long they took: older agent programs wrote no time, and
    /// such a session adds nothing to the two figures above.
    timed_sessions: Count,
    /// Main sessions that can be judged for Improve's costly habits: one shows, or every figure is
    /// known.
    sessions_judged: Count,
    /// Those of them in which no costly habit shows.
    sessions_without_habit: Count,
}

/// What the main branch held at the end of the week, whoever wrote it: the project's counts, and not
/// one person's. Where there is no main branch it is the checked-out one.
#[wire(output)]
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct ProjectWeek {
    /// Documents in the open map's folders of concepts; `null` where the map lies outside the
    /// repository of its code.
    concept_documents: Option<Count>,
    /// Skills, agent files and rules in `.claude/` and `.agents/`, one in both counted once.
    agent_guides: Count,
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum CommitGap {
    NoRepository,
    /// Git has neither a `user.email` nor a `user.name` here, so nobody can say which commits are
    /// the person's. The project's counts are told.
    NoPerson,
    /// A shallow clone: older commits are not on this computer.
    HistoryCut,
    /// A connected code folder is gone or not granted.
    CodeUnreached,
    TooSlow,
    Unreadable,
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum SessionGap {
    /// Improve checks sessions on a Mac alone.
    Unsupported,
    /// Its checks are off; what earlier ones counted is told.
    ChecksOff,
    NeverChecked,
    /// A newer Atlas wrote the ledger or its settings.
    NewerAtlas,
    /// A connected code folder is gone or not granted.
    CodeUnreached,
    Unreadable,
}

impl From<PastGap> for SessionGap {
    fn from(gap: PastGap) -> Self {
        match gap {
            PastGap::Unsupported => Self::Unsupported,
            PastGap::Off => Self::ChecksOff,
            PastGap::NeverChecked => Self::NeverChecked,
            PastGap::NewerAtlas => Self::NewerAtlas,
            PastGap::Unreadable => Self::Unreadable,
        }
    }
}

/// The year of the code `vault` stands for: its connected folders, or what lies around it. A history
/// that takes too long is left out, and the sessions are told all the same. `tell` hears the days as
/// they are met, the newest first.
pub(crate) fn work_year(
    vault: &GrantedVault,
    past_of: impl Fn(&Path) -> Past,
    calendar: &Calendar,
    budget: &Budget,
    tell: &dyn Fn(DaysSoFar),
) -> Result<WorkYear, Late> {
    let mut tally = Tally::default();
    let histories = budget.share(HISTORY_MOST);
    let mut read = Vec::new();
    let folders = code_folders(vault);
    let last = folders.len().saturating_sub(1);
    for (index, folder) in folders.into_iter().enumerate() {
        let Some(folder) = folder else {
            tally.miss_commits(CommitGap::CodeUnreached);
            tally.miss_sessions(SessionGap::CodeUnreached);
            continue;
        };
        tally.add_past(past_of(&folder));
        let days = tally.days_so_far(calendar);
        let tell_days = |own: &[history::DayCommits], is_log_read: bool| {
            tell(days.with(own, calendar, is_log_read && index == last));
        };
        let history = repository_of(&folder).and_then(|root| {
            // Two worktrees of one repository share its history.
            let common = common_dir(&root).unwrap_or_else(|| root.clone());
            if read.contains(&common) {
                return Ok(None);
            }
            read.push(common);
            let map = folder_in(&root, vault);
            history::history(&root, map.as_deref(), calendar, &histories, &tell_days).map(Some)
        });
        match history {
            Ok(Some(history)) => tally.add_history(history, calendar),
            Ok(None) => {}
            Err(gap) => tally.miss_commits(gap),
        }
    }
    budget.left()?;
    Ok(tally.told(calendar))
}

/// `folder` from the top of its repository as the disk spells it, ending in `/`; empty for the top.
fn folder_in(root: &Path, folder: &Path) -> Option<String> {
    let inside = folder.strip_prefix(root).ok()?;
    let parts = inside.components().map(|part| part.as_os_str().to_str());
    parts.map(|part| Some(format!("{}/", part?))).collect()
}

/// Each code folder once, by its real path; `None` for a connected one that cannot be read. The
/// repository around the vault is one when a project is connected to it, or none to any.
fn code_folders(vault: &GrantedVault) -> Vec<Option<PathBuf>> {
    let code = CodeSources::of_any(vault);
    let has_around =
        code.is_around_connected() || !code.sources.iter().any(|source| source.connected);
    let mut folders = Vec::new();
    for source in &code.sources {
        let folder = if source.connected {
            GrantedSource::named(&source.root)
                .ok()
                .filter(|folder| !bound_inside_a_hidden_folder(folder))
                .map(GrantedSource::into_path)
        } else if has_around {
            Some(PathBuf::from(&source.root))
        } else {
            continue;
        };
        if !folders.contains(&folder) {
            folders.push(folder);
        }
    }
    folders
}

fn repository_of(folder: &Path) -> Result<PathBuf, CommitGap> {
    match find_repo_root_or_refusal(folder) {
        Ok(Some(root)) if just_start_container().as_ref() != Some(&root) => Ok(root),
        Ok(_) => Err(CommitGap::NoRepository),
        Err(_) => Err(CommitGap::Unreadable),
    }
}
