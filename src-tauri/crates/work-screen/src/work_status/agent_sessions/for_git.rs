//! What Git's page learns of the Claude Code sessions in the worktree its folder stands in: each
//! one's state, and that worktree. It is the same read on the same pace as Monitor's and Needs
//! you's; everything else a row holds stays here.

use std::path::{Path, PathBuf};

use serde::Serialize;

use super::super::agent_processes::AgentProcess;
use super::parse::SessionState;
use super::{Folders, SessionRow, SessionsRead, read_held};
use git_calls::worktree_places::{resolve_as_far_as_it_exists as normalize, worktree_folders};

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
    /// Absent when the ask already held `read_serial`. Empty also when no read went well yet: the
    /// page says nothing then, never that nobody is here.
    #[serde(skip_serializing_if = "Option::is_none")]
    sessions: Option<Vec<AgentHere>>,
}

/// The sessions in the worktree whose top is `top`, a session started in a folder below it too.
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
    let worktree = worktree_at(top, &worktree_folders(top));
    Some(cut(read, worktree.as_deref()))
}

/// The worktree whose top is `top`. One that only lies around it is another checkout.
pub(in crate::work_status) fn worktree_at(
    top: &Path,
    worktrees: &[(PathBuf, String)],
) -> Option<String> {
    let top = normalize(&top.to_string_lossy());
    let (_, id) = worktrees.iter().find(|(folder, _)| *folder == top)?;
    Some(id.clone())
}

pub(super) fn cut(read: SessionsRead, worktree: Option<&str>) -> AgentsHere {
    let here = |row: &SessionRow| Some(row.worktree_id.as_str()) == worktree;
    AgentsHere {
        read_serial: read.read_serial,
        sessions: read.rows.map(|rows| {
            rows.into_iter()
                .filter(here)
                .map(|row| AgentHere {
                    state: state_here(row.state),
                    worktree_id: row.worktree_id,
                })
                .collect()
        }),
    }
}

const fn state_here(state: Option<SessionState>) -> StateHere {
    match state {
        Some(SessionState::Working) => StateHere::Working,
        Some(SessionState::WaitingApproval | SessionState::WaitingAnswer) => StateHere::Waiting,
        Some(SessionState::Replied | SessionState::Failed) | None => StateHere::Open,
    }
}
