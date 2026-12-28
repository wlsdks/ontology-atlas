//! What Tickets learns of the agents in the worktrees of a repository: for each worktree one stands in,
//! how it stands. It is the same read on the same pace as Monitor's, and no name, id or step of a session
//! leaves it.

use std::path::{Path, PathBuf};

use agents_at_work::agent_processes::{self, AgentProcess};
use agents_at_work::running::Running;
use agents_at_work::worktrees_listed::deepest_worktree;
use atlas_contract::{Budget, Fetch, Moment};
use git_calls::worktree_places::{resolve_as_far_as_it_exists as normalize, worktree_folders};
use machine_facts::AgentTool;

use super::parse::SessionState;
use super::{Folders, ReadStatus, SessionsRead, read_held};
use crate::operations::WorkStatusAgentSessions;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum AgentStands {
    Works,
    WaitsForThePerson,
    /// It replied or failed, and its program still runs.
    Rests,
    /// It runs, and nothing says how it stands: a program other than Claude Code, or one whose list was
    /// not read.
    NotTold,
}

/// One agent in a worktree.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AgentSeen {
    pub worktree: PathBuf,
    pub stands: AgentStands,
    /// When it last used a tool, to 20 seconds. Told of Claude Code alone, and for an hour.
    pub worked_at: Option<Moment>,
}

/// The agents in the worktrees. `None` unless the person has the read of the
/// list switched on and it went well, and while another read runs. The caller's thread waits.
pub fn agents_in_worktrees(running: &Running, top: &Path) -> Option<Vec<AgentSeen>> {
    // First of all: no process is listed either for a read the person has not switched on.
    if !super::list_is_on() {
        return None;
    }
    let budget = Budget::of(<WorkStatusAgentSessions as Fetch>::DEADLINE);
    let agents = running.agents(&budget).ok()?;
    let processes = agent_processes::of_now(agents)?;
    let asked = Folders {
        root: Some(top.to_path_buf()),
        ..Folders::default()
    };
    let data_folder = running.data_folder.as_deref()?;
    let read = read_held(&asked, &processes, data_folder, None, false, false)?;
    let worktrees = worktree_folders(&normalize(&top.to_string_lossy()));
    told(read, &processes, &worktrees)
}

fn told(
    read: SessionsRead,
    processes: &[AgentProcess],
    worktrees: &[(PathBuf, String)],
) -> Option<Vec<AgentSeen>> {
    if !matches!(read.status, ReadStatus::Read | ReadStatus::NoSession) {
        return None;
    }
    let rows = read.rows.unwrap_or_default();
    let sessions = rows.into_iter().filter(|row| !row.is_folder_gone);
    let sessions = sessions.filter_map(|row| {
        let (folder, _) = worktrees.iter().find(|(_, id)| *id == row.worktree_id)?;
        let last_use = row.files.tool_uses.last();
        Some(AgentSeen {
            worktree: folder.clone(),
            stands: stands(row.state),
            worked_at: last_use.and_then(|step| Moment::at_epoch_ms(step.at_ms)),
        })
    });
    let others = processes
        .iter()
        .filter(|one| one.tool != AgentTool::ClaudeCode);
    let others = others.filter_map(|one| {
        let folder = normalize(&one.folder.to_string_lossy());
        let worktree = deepest_worktree(&folder, worktrees)?;
        Some(AgentSeen {
            worktree: worktree.to_path_buf(),
            stands: AgentStands::NotTold,
            worked_at: None,
        })
    });
    Some(sessions.chain(others).collect())
}

const fn stands(state: Option<SessionState>) -> AgentStands {
    match state {
        Some(SessionState::Working) => AgentStands::Works,
        Some(SessionState::WaitingApproval | SessionState::WaitingAnswer) => {
            AgentStands::WaitsForThePerson
        }
        Some(SessionState::Replied | SessionState::Failed) => AgentStands::Rests,
        None => AgentStands::NotTold,
    }
}

#[cfg(test)]
mod tests {
    use super::super::SessionRow;
    use super::super::session_facts::{SessionFacts, ToolUseStep};
    use super::*;

    fn row(worktree: &str, state: Option<SessionState>, is_folder_gone: bool) -> SessionRow {
        SessionRow {
            worktree_id: worktree.to_string(),
            pid: 7,
            state,
            name: None,
            files: SessionFacts::default(),
            is_folder_gone,
        }
    }

    fn codex_in(folder: &str) -> AgentProcess {
        AgentProcess {
            pid: 8,
            tool: AgentTool::Codex,
            started_at: None,
            folder: folder.into(),
            stands_here: true,
            terminal: None,
        }
    }

    fn read(status: ReadStatus, rows: Vec<SessionRow>) -> SessionsRead {
        SessionsRead {
            status,
            read_serial: 1,
            rows: Some(rows),
            in_tasks: None,
        }
    }

    #[test]
    fn each_agent_is_told_by_the_worktree_it_stands_in() {
        // As `worktree_folders` spells them.
        let [shop, pay] = ["/code/shop", "/code/shop/wt/pay"].map(normalize);
        let worktrees = [
            (shop.clone(), "main".to_string()),
            (pay.clone(), "pay".to_string()),
        ];
        let mut works = row("main", Some(SessionState::Working), false);
        let used = |at_ms| ToolUseStep { at_ms, count: 1 };
        works.files.tool_uses = vec![used(20_000), used(60_000)];
        let rows = vec![
            works,
            row("pay", Some(SessionState::WaitingAnswer), false),
            row("pay", Some(SessionState::Working), true),
            row("main", None, false),
        ];
        let others = [codex_in("/code/shop/wt/pay/src"), codex_in("/code/other")];
        let told = told(read(ReadStatus::Read, rows), &others, &worktrees).unwrap();
        let told: Vec<_> = told
            .iter()
            .map(|one| {
                let worked_at = one.worked_at.map(Moment::epoch_ms);
                (&one.worktree, one.stands, worked_at)
            })
            .collect();
        assert_eq!(
            told,
            [
                (&shop, AgentStands::Works, Some(60_000)),
                (&pay, AgentStands::WaitsForThePerson, None),
                (&shop, AgentStands::NotTold, None),
                (&pay, AgentStands::NotTold, None),
            ]
        );
    }

    #[test]
    fn a_list_that_was_not_read_says_nothing_and_one_of_nobody_says_so() {
        for status in [
            ReadStatus::Pending,
            ReadStatus::Failed,
            ReadStatus::Unsupported,
        ] {
            assert_eq!(told(read(status, Vec::new()), &[], &[]), None, "{status:?}");
        }
        assert_eq!(
            told(read(ReadStatus::NoSession, Vec::new()), &[], &[]),
            Some(vec![])
        );
    }
}
