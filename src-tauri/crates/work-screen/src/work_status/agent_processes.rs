//! Agent programs at work on this Mac: a process whose own working folder lies in a worktree is
//! credited to the nearest agent program among itself and its ancestors. That is how a tool that
//! leaves no worktree lock, such as Codex, still shows where it works, including the Codex app,
//! whose one background server runs each command in that command's folder.
//! Which processes run is `machine_facts`'s to say; nothing here lists them. Each agent is also
//! told by the terminal program it runs in: its nearest ancestor whose kernel name is in a closed
//! list, crossing at most one `login` the person started, which runs as root.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::{Instant, SystemTime};

use atlas_contract::{Reading, Why};
#[cfg(test)]
use machine_facts::Listing;
use machine_facts::{AgentTool, Known, ProcessFacts, ProcessTable, self_and_ancestors};
use serde::Serialize;

use super::agent_roll::{Agents, Moment, Roll, Seen};

/// launchd on macOS, init on Linux: what starts a background server, never a person's terminal.
const SYSTEM_LAUNCHER_PID: u32 = 1;

/// The program an agent runs in, from the kernel names of its ancestors.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) enum TerminalProgram {
    Terminal,
    Iterm,
    Ghostty,
    Vscode,
    Cursor,
    Warp,
    Wezterm,
    Kitty,
    Alacritty,
}

/// The terminal program a kernel name (at most 16 bytes) is, from a closed list. Measured on
/// 2026-12-21 with `ps -c` on real ancestors: Terminal (`Terminal`, the shell under a root
/// `login`). From the app bundle's executable name: VS Code (`Code`; its pty host and helpers
/// `Code Helper…`). From each vendor's bundle, not run here: iTerm2 (`iTerm2`, its server
/// `iTermServer-…`), Ghostty (`ghostty`), Cursor (`Cursor`, `Cursor Helper…`), Warp (`stable`,
/// `Warp`), WezTerm (`wezterm-gui`), kitty (`kitty`), Alacritty (`alacritty`).
pub(crate) fn terminal_for_name(name: &str) -> Option<TerminalProgram> {
    Some(match name {
        "Terminal" => TerminalProgram::Terminal,
        "iTerm2" => TerminalProgram::Iterm,
        name if name.starts_with("iTermServer") => TerminalProgram::Iterm,
        "ghostty" | "Ghostty" => TerminalProgram::Ghostty,
        "Code" => TerminalProgram::Vscode,
        name if name.starts_with("Code Helper") => TerminalProgram::Vscode,
        "Cursor" => TerminalProgram::Cursor,
        name if name.starts_with("Cursor Helper") => TerminalProgram::Cursor,
        "stable" | "Warp" => TerminalProgram::Warp,
        "wezterm-gui" | "wezterm" => TerminalProgram::Wezterm,
        "kitty" => TerminalProgram::Kitty,
        "alacritty" | "Alacritty" => TerminalProgram::Alacritty,
        _ => return None,
    })
}

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub(crate) struct AgentProcess {
    /// The agent program's pid, not the command's.
    pub(crate) pid: u32,
    pub(crate) tool: AgentTool,
    /// Seconds since the epoch.
    pub(crate) started_at: Option<i64>,
    /// The working folder of the agent or of a command it runs.
    pub(crate) folder: PathBuf,
    /// `folder` is the agent program's own, not only a command's.
    pub(crate) stands_here: bool,
    /// The terminal program it runs in; `None` for tmux, a launchd job or a name outside the list.
    pub(crate) terminal: Option<TerminalProgram>,
}

/// Each process with a working folder, credited to its agent among itself and its ancestors; one
/// entry per agent and folder. A background server's own folder is not work. A chain through an
/// Atlas agent session (`acp_pids`) is that session's, which the page shows by its own pid.
/// O(processes × chain length).
pub(crate) fn credit_to_agents(table: &ProcessTable, acp_pids: &[u32]) -> Vec<AgentProcess> {
    let facts = table.listing.processes.iter();
    let by_pid: HashMap<u32, &ProcessFacts> = facts.map(|fact| (fact.pid, fact)).collect();
    let mut credited: Vec<AgentProcess> = table
        .listing
        .processes
        .iter()
        .filter_map(|fact| {
            let folder = fact.folder.clone()?;
            let agent = session_agent(fact, &by_pid, acp_pids)?;
            if fact.tool.is_some() && is_background_server(agent, &by_pid) {
                return None;
            }
            Some(AgentProcess {
                pid: agent.pid,
                tool: agent.tool?,
                started_at: agent.started_at,
                stands_here: agent.folder.as_ref() == Some(&folder),
                folder,
                terminal: terminal_of(agent, &by_pid, &table.logins),
            })
        })
        .collect();
    credited.sort_by(|a, b| (a.pid, &a.folder).cmp(&(b.pid, &b.folder)));
    credited.dedup();
    credited
}

/// The nearest agent above a process, then the outermost one of that same tool above it, so a
/// `claude` an agent runs for a moment counts toward the session that started it.
fn session_agent<'a>(
    start: &'a ProcessFacts,
    by_pid: &HashMap<u32, &'a ProcessFacts>,
    acp_pids: &[u32],
) -> Option<&'a ProcessFacts> {
    let mut found: Option<&ProcessFacts> = None;
    for process in self_and_ancestors(start, by_pid) {
        if acp_pids.contains(&process.pid) {
            return None;
        }
        if process.tool.is_some() && found.is_none_or(|agent| agent.tool == process.tool) {
            found = Some(process);
        }
    }
    found
}

/// The nearest ancestor of `agent` whose kernel name is in the terminal list, across at most one
/// `login`. O(chain length).
fn terminal_of(
    agent: &ProcessFacts,
    by_pid: &HashMap<u32, &ProcessFacts>,
    logins: &HashMap<u32, u32>,
) -> Option<TerminalProgram> {
    let mut top = agent;
    for ancestor in self_and_ancestors(agent, by_pid).skip(1) {
        if let Some(terminal) = terminal_for_name(&ancestor.name) {
            return Some(terminal);
        }
        top = ancestor;
    }
    let above_login = by_pid.get(logins.get(&top.parent)?)?;
    self_and_ancestors(above_login, by_pid).find_map(|ancestor| terminal_for_name(&ancestor.name))
}

/// An agent the system launched rather than a terminal, such as the Codex app's server, sits in
/// one folder whether or not it works; only the commands it runs say where it works.
fn is_background_server(agent: &ProcessFacts, by_pid: &HashMap<u32, &ProcessFacts>) -> bool {
    self_and_ancestors(agent, by_pid)
        .take_while(|process| process.tool == agent.tool)
        .last()
        .is_some_and(|top| top.parent == SYSTEM_LAUNCHER_PID || top.parent == 0)
}

/// The agent programs that run under an Atlas agent session. O(processes × chain length).
fn agents_under(table: &ProcessTable, acp_pids: &[u32]) -> HashSet<u32> {
    let by_pid = table.listing.by_pid();
    let processes = table.listing.processes.iter();
    processes
        .filter(|fact| fact.tool.is_some())
        .filter(|fact| {
            self_and_ancestors(fact, &by_pid).any(|process| acp_pids.contains(&process.pid))
        })
        .map(|fact| fact.pid)
        .collect()
}

static ROLL: Mutex<Roll> = Mutex::new(Roll::new());

/// The agents outside Atlas after `known`. Only a listing from now moves the roll: an old table
/// would bring back a program that ended.
pub(super) fn agents_told(
    known: Known<Arc<ProcessTable>>,
    acp_pids_in: impl Fn(&ProcessTable) -> Vec<u32>,
) -> Known<Agents> {
    let mut roll = ROLL.lock().unwrap_or_else(PoisonError::into_inner);
    match known {
        Known::Yes(table) => {
            let acp_pids = acp_pids_in(&table);
            let seen = Seen {
                at_work: credit_to_agents(&table, &acp_pids),
                starts: (table.listing.processes.iter())
                    .map(|fact| (fact.pid, fact.started_at))
                    .collect(),
                of_atlas: agents_under(&table, &acp_pids),
            };
            let now = Moment {
                at: Instant::now(),
                epoch_ms: ::confined_files::epoch_milliseconds(SystemTime::now()),
            };
            Known::Yes(roll.after(seen, now, Path::exists))
        }
        Known::AsOf(_, why) => Known::AsOf(roll.last_told(), why),
        Known::Unknown(why) => Known::Unknown(why),
    }
}

/// What the board says of the agents. Rows that are not from now are left out: the page holds the
/// board it last read, with its date.
pub(super) fn on_the_board(agents: Known<Agents>) -> (Agents, Reading) {
    match agents {
        Known::Yes(agents) => (agents, Reading::Known),
        Known::AsOf(_, why) | Known::Unknown(why) => (Agents::default(), Reading::Unknown { why }),
    }
}

/// The agents to compare with what a reader holds: nothing while they are unknown, since an empty
/// list would read as every agent gone. A system without a source never has one to compare.
pub(super) fn to_compare(agents: Known<Agents>) -> Option<Agents> {
    match agents {
        Known::Yes(agents) | Known::AsOf(agents, _) => Some(agents),
        Known::Unknown(Why::NoSource) => Some(Agents::default()),
        Known::Unknown(_) => None,
    }
}

/// The agents a list that says `read` may be placed by: those of now, since an old table names one
/// that ended. A system without a source never has one to name.
pub(super) fn of_now(agents: Known<Agents>) -> Option<Vec<AgentProcess>> {
    match agents {
        Known::Yes(agents) => Some(agents.at_work),
        Known::Unknown(Why::NoSource) => Some(vec![]),
        Known::AsOf(..) | Known::Unknown(_) => None,
    }
}

/// What a read on this system answers before any is made: whether it has a source at all.
pub(crate) const fn source_reading() -> Reading {
    if cfg!(any(target_os = "macos", target_os = "linux")) {
        Reading::Known
    } else {
        Reading::NO_SOURCE
    }
}

/// A table a test writes, with no key, no `login` and no session in it.
#[cfg(test)]
pub(crate) fn table_of(processes: impl Into<Vec<ProcessFacts>>) -> ProcessTable {
    ProcessTable {
        listing: Listing {
            processes: processes.into(),
            births: HashMap::new(),
        },
        logins: HashMap::new(),
        session_leaders: std::collections::HashSet::new(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn agents() -> Agents {
        let codex = AgentProcess {
            pid: 40,
            tool: AgentTool::Codex,
            started_at: Some(1),
            folder: "/repo".into(),
            stands_here: true,
            terminal: None,
        };
        Agents {
            at_work: vec![codex],
            left: vec![],
        }
    }

    fn codex_in(folder: &Path, runs: &[(u32, u32)]) -> Arc<ProcessTable> {
        let processes = runs.iter().map(|(pid, parent)| ProcessFacts {
            pid: *pid,
            parent: *parent,
            started_at: Some(i64::from(*pid)),
            tool: Some(AgentTool::Codex),
            folder: Some(folder.into()),
            name: "codex".into(),
        });
        Arc::new(table_of(processes.collect::<Vec<_>>()))
    }

    /// The agents told to work in `folder` and to have left it, by pid.
    fn told_of(folder: &Path, agents: &Agents) -> (Vec<u32>, Vec<u32>) {
        let at_work = agents.at_work.iter();
        let left = agents.left.iter().map(|left| &left.agent);
        let here = |agent: &&AgentProcess| agent.folder == folder;
        (
            at_work.filter(here).map(|agent| agent.pid).collect(),
            left.filter(here).map(|agent| agent.pid).collect(),
        )
    }

    #[test]
    fn a_table_that_is_not_from_now_ends_no_agent_and_brings_none_back() {
        let scratch = crate::test_folder::TestFolder::canonical("agents-told");
        let folder: &Path = &scratch;
        let (both, one) = (
            codex_in(folder, &[(90_001, 30), (90_002, 30)]),
            codex_in(folder, &[(90_001, 30)]),
        );
        let told = |known| match agents_told(known, |_| vec![]) {
            Known::Yes(agents) | Known::AsOf(agents, _) => told_of(folder, &agents),
            Known::Unknown(why) => panic!("{why:?}"),
        };
        assert_eq!(
            told(Known::Yes(both.clone())),
            (vec![90_001, 90_002], vec![])
        );
        let missed = Known::AsOf(one.clone(), Why::Late);
        assert_eq!(told(missed), (vec![90_001, 90_002], vec![]));
        assert_eq!(told(Known::Yes(one)), (vec![90_001], vec![90_002]));
        let old = Known::AsOf(both, Why::Late);
        assert_eq!(told(old), (vec![90_001], vec![90_002]));
    }

    #[test]
    fn a_program_first_seen_outside_an_atlas_conversation_is_dropped_once_it_is_seen_in_it() {
        let scratch = crate::test_folder::TestFolder::canonical("agents-of-atlas");
        let folder: &Path = &scratch;
        let table = codex_in(folder, &[(90_003, 90_004)]);
        let told = |acp_pids: Vec<u32>| {
            let Known::Yes(agents) = agents_told(Known::Yes(table.clone()), |_| acp_pids.clone())
            else {
                panic!("the table is from now");
            };
            told_of(folder, &agents)
        };
        assert_eq!(told(vec![]), (vec![90_003], vec![]));
        assert_eq!(told(vec![90_003]), (vec![], vec![]));
    }

    #[test]
    fn agents_that_are_unknown_are_never_told_as_no_agent_at_work() {
        let unread = [Why::Refused, Why::Late, Why::Failed, Why::Stopped];
        for why in unread {
            for agents in [Known::Unknown(why), Known::AsOf(agents(), why)] {
                assert_eq!(
                    on_the_board(agents),
                    (Agents::default(), Reading::Unknown { why }),
                    "[R-STATE-6] source `process-list` was not read and answered a list"
                );
            }
            assert_eq!(to_compare(Known::Unknown(why)), None);
            let dated = Known::AsOf(agents(), why);
            assert_eq!(to_compare(dated), Some(agents()));
            let dated = Known::AsOf(agents(), why);
            assert_eq!(
                of_now(dated),
                None,
                "{why:?}: an old table places no session"
            );
        }
        assert_eq!(
            to_compare(Known::Unknown(Why::NoSource)),
            Some(Agents::default())
        );
        assert_eq!(
            on_the_board(Known::Yes(Agents::default())),
            (Agents::default(), Reading::Known),
            "nobody at work is known"
        );
    }
}
