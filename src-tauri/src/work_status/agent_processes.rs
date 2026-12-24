//! Agent programs at work on this Mac: a process whose own working folder lies in a worktree is
//! credited to the nearest agent program among itself and its ancestors. That is how a tool that
//! leaves no worktree lock, such as Codex, still shows where it works, including the Codex app,
//! whose one background server runs each command in that command's folder.
//! Which processes run is `machine_facts`'s to say; nothing here lists them. Each agent is also
//! told by the terminal program it runs in: its nearest ancestor whose kernel name is in a closed
//! list, crossing at most one `login` the person started, which runs as root.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use atlas_contract::{Reading, Why};
#[cfg(test)]
use machine_facts::Listing;
use machine_facts::{AgentTool, Known, ProcessFacts, ProcessTable, self_and_ancestors};
use serde::Serialize;

/// A command runs for seconds and the agent thinks between commands; this keeps the worktree
/// credited through that pause instead of flickering away.
const RECENT_GRACE: Duration = Duration::from_secs(90);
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

static RECENT: Mutex<Vec<(AgentProcess, Instant)>> = Mutex::new(Vec::new());

/// Agents at work in `table`, plus folders an agent that still runs worked in within
/// `RECENT_GRACE`.
pub(super) fn agents_at_work(table: &ProcessTable, acp_pids: &[u32]) -> Vec<AgentProcess> {
    let live = credit_to_agents(table, acp_pids);
    let alive: HashMap<u32, Option<i64>> = table
        .listing
        .processes
        .iter()
        .filter(|fact| fact.tool.is_some())
        .map(|fact| (fact.pid, fact.started_at))
        .collect();
    let Ok(mut recent) = RECENT.lock() else {
        return live;
    };
    remember(&mut recent, live, &alive, Instant::now(), Path::exists)
}

/// What the board says of the agents. Rows that are not from now are left out: the page holds the
/// board it last read, with its date.
pub(super) fn on_the_board(agents: Known<Vec<AgentProcess>>) -> (Vec<AgentProcess>, Reading) {
    match agents {
        Known::Yes(rows) => (rows, Reading::Known),
        Known::AsOf(_, why) | Known::Unknown(why) => (vec![], Reading::Unknown { why }),
    }
}

/// The agents to compare with what a reader holds: nothing while they are unknown, since an empty
/// list would read as every agent gone. A system without a source never has one to compare.
pub(super) fn to_compare(agents: Known<Vec<AgentProcess>>) -> Option<Vec<AgentProcess>> {
    match agents {
        Known::Yes(rows) | Known::AsOf(rows, _) => Some(rows),
        Known::Unknown(Why::NoSource) => Some(vec![]),
        Known::Unknown(_) => None,
    }
}

/// The agents a list that says `read` may be placed by: those of now, since an old table names one
/// that ended. A system without a source never has one to name.
pub(super) fn of_now(agents: Known<Vec<AgentProcess>>) -> Option<Vec<AgentProcess>> {
    match agents {
        Known::Yes(rows) => Some(rows),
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

/// Keeps a remembered folder while it exists, its agent runs with the same start, and it was seen
/// within `RECENT_GRACE`; refreshes or adds what is live. Returns the union, ordered.
pub(crate) fn remember(
    recent: &mut Vec<(AgentProcess, Instant)>,
    live: Vec<AgentProcess>,
    alive: &HashMap<u32, Option<i64>>,
    now: Instant,
    exists: impl Fn(&Path) -> bool,
) -> Vec<AgentProcess> {
    recent.retain(|(process, seen)| {
        now.duration_since(*seen) < RECENT_GRACE
            && alive.get(&process.pid) == Some(&process.started_at)
            && exists(&process.folder)
    });
    for process in live {
        match recent.iter_mut().find(|(known, _)| *known == process) {
            Some(entry) => entry.1 = now,
            None => recent.push((process, now)),
        }
    }
    let mut all: Vec<AgentProcess> = recent.iter().map(|(process, _)| process.clone()).collect();
    all.sort_by(|a, b| (a.pid, &a.folder).cmp(&(b.pid, &b.folder)));
    all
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

    fn agent() -> AgentProcess {
        AgentProcess {
            pid: 40,
            tool: AgentTool::Codex,
            started_at: Some(1),
            folder: "/repo".into(),
            terminal: None,
        }
    }

    #[test]
    fn agents_that_are_unknown_are_never_told_as_no_agent_at_work() {
        let unread = [Why::Refused, Why::Late, Why::Failed, Why::Stopped];
        for why in unread {
            for agents in [Known::Unknown(why), Known::AsOf(vec![agent()], why)] {
                let (rows, reading) = on_the_board(agents);
                assert_eq!(
                    (rows, reading),
                    (vec![], Reading::Unknown { why }),
                    "[R-STATE-6] source `process-list` was not read and answered a list"
                );
            }
            assert_eq!(to_compare(Known::Unknown(why)), None);
            let dated = Known::AsOf(vec![agent()], why);
            assert_eq!(to_compare(dated), Some(vec![agent()]));
            let dated = Known::AsOf(vec![agent()], why);
            assert_eq!(
                of_now(dated),
                None,
                "{why:?}: an old table places no session"
            );
        }
        assert_eq!(to_compare(Known::Unknown(Why::NoSource)), Some(vec![]));
        assert_eq!(
            on_the_board(Known::Yes(vec![])),
            (vec![], Reading::Known),
            "nobody at work is known"
        );
    }
}
