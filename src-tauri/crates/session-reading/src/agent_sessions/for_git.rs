//! What Git's page learns of the Claude Code sessions in the worktrees of the open repository: each
//! one's state and its worktree, and which worktree the open folder stands in. It is the same read on the same pace as Monitor's and Needs
//! you's; everything else a row holds stays here.

use std::path::Path;

use serde::Serialize;

use super::parse::SessionState;
use super::{Folders, SessionRow, SessionsRead, read_held};
use crate::operations::WorkStatusAgentSessions;
use agents_at_work::agent_processes;
use agents_at_work::agent_processes::AgentProcess;
use agents_at_work::running::Running;
use agents_at_work::worktrees_listed::{open_worktree, worktree_at};
use atlas_contract::{Budget, Fetch};
use git_calls::worktree_places::worktree_folders;

/// What a commit has to know of a session.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
enum StateHere {
    Working,
    Waiting,
    /// It replied, failed or has no word that still stands, and its program still runs.
    Open,
}

#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
struct AgentHere {
    state: StateHere,
    worktree_id: String,
}

#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentsHere {
    read_serial: u64,
    /// The open folder's own worktree: what a commit, a switch or a stash there is about. `null` where
    /// Git lists none for it, and then no session is told either.
    open_worktree_id: Option<String>,
    /// Those of every worktree Git lists for the repository. Absent when the ask already held `read_serial`. Empty also when no read went well yet: the
    /// page says nothing then, never that nobody is here.
    #[serde(skip_serializing_if = "Option::is_none")]
    sessions: Option<Vec<AgentHere>>,
}

/// [`agents_here`] for the open folder, by the agents that run now.
pub fn agents_for_git(
    running: &Running,
    vault_path: &str,
    read_serial: Option<u64>,
) -> Option<AgentsHere> {
    // First of all: no process is listed either for a read the person has not switched on.
    if !super::list_is_on() {
        return None;
    }
    let top = open_worktree(vault_path)?;
    let budget = Budget::of(<WorkStatusAgentSessions as Fetch>::DEADLINE);
    let agents = running.agents(&budget).ok()?;
    agents_here(
        &top,
        &agent_processes::of_now(agents)?,
        running.data_folder.as_deref()?,
        read_serial,
    )
}

/// The sessions in the worktrees of the repository around `top`, the top of one of them; a session
/// started in a folder below a top too, and none whose folder is gone.
/// `None` while another read runs and unless the person has the read switched on. The ask never says
/// `steps`, and by itself it keeps no session's name.
pub(crate) fn agents_here(
    top: &Path,
    processes: &[AgentProcess],
    working_folder: &Path,
    held_serial: Option<u64>,
) -> Option<AgentsHere> {
    let asked = Folders {
        root: Some(top.to_path_buf()),
        ..Folders::default()
    };
    let read = read_held(&asked, processes, working_folder, held_serial, false, false)?;
    Some(cut(read, worktree_at(top, &worktree_folders(top))))
}

pub(super) fn cut(read: SessionsRead, open_worktree_id: Option<String>) -> AgentsHere {
    let is_told = |row: &SessionRow| open_worktree_id.is_some() && !row.is_folder_gone;
    AgentsHere {
        read_serial: read.read_serial,
        sessions: read.rows.map(|rows| {
            rows.into_iter()
                .filter(is_told)
                .map(|row| AgentHere {
                    state: state_here(row.state),
                    worktree_id: row.worktree_id,
                })
                .collect()
        }),
        open_worktree_id,
    }
}

const fn state_here(state: Option<SessionState>) -> StateHere {
    match state {
        Some(SessionState::Working) => StateHere::Working,
        Some(SessionState::WaitingApproval | SessionState::WaitingAnswer) => StateHere::Waiting,
        Some(SessionState::Replied | SessionState::Failed) | None => StateHere::Open,
    }
}
