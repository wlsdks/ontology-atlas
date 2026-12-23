//! Agent programs at work on this Mac: a process whose own working folder lies in a worktree is
//! credited to the nearest agent program among itself and its ancestors. That is how a tool that
//! leaves no worktree lock, such as Codex, still shows where it works, including the Codex app,
//! whose one background server runs each command in that command's folder.
//! Only the person's own processes are read, and of those only the parent, start time, kernel
//! program name, executable path and working folder; never arguments or environment. Each agent
//! is also told by the terminal program it runs in: its nearest ancestor whose kernel name is in a
//! closed list, crossing at most one `login` the person started, which runs as root.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use atlas_contract::{Reading, Why};
use serde::Serialize;

use crate::child_process::process_key::StartTime;

/// A command runs for seconds and the agent thinks between commands; this keeps the worktree
/// credited through that pause instead of flickering away.
const RECENT_GRACE: Duration = Duration::from_secs(90);
/// A parent chain longer than this is not an agent's command tree.
const MAX_ANCESTORS: usize = 64;
/// launchd on macOS, init on Linux: what starts a background server, never a person's terminal.
const SYSTEM_LAUNCHER_PID: u32 = 1;

#[cfg_attr(
    not(any(target_os = "macos", target_os = "linux")),
    allow(dead_code, reason = "only macOS and Linux read agent processes")
)]
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) enum AgentTool {
    ClaudeCode,
    Codex,
}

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

/// The kernel name of the one program the terminal walk may cross outside the listing.
const LOGIN: &str = "login";

/// A parent outside the person's listing, as the walk may read it: its own parent and name, when
/// the person is its real user. `None` for any other.
pub(crate) type HopRead<'a> = &'a dyn Fn(u32) -> Option<(u32, String)>;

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

/// What the kernel says about one of the person's processes.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct ProcessFacts {
    pub(crate) pid: u32,
    pub(crate) parent: u32,
    pub(crate) started_at: Option<i64>,
    pub(crate) tool: Option<AgentTool>,
    pub(crate) folder: Option<PathBuf>,
    /// The kernel's short program name (at most 16 bytes), never a path or an argument.
    pub(crate) name: String,
}

/// What tells a process from a later one with its number: when it started, in the kernel's own
/// unit, and its user.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct Birth {
    pub(crate) started: StartTime,
    pub(crate) uid: u32,
}

/// One listing of the person's own processes, without their working folders.
#[derive(Clone, Default)]
pub(crate) struct Listing {
    pub(crate) processes: Vec<ProcessFacts>,
    /// By pid, for each of `processes`.
    pub(crate) births: HashMap<u32, Birth>,
}

impl Listing {
    pub(crate) fn by_pid(&self) -> HashMap<u32, &ProcessFacts> {
        self.processes.iter().map(|fact| (fact.pid, fact)).collect()
    }

    /// Whether the process `pid` that started at `started` still runs.
    pub(crate) fn has(&self, pid: u32, started: StartTime) -> bool {
        self.births
            .get(&pid)
            .is_some_and(|birth| birth.started == started)
    }
}

/// `start` and each process above it that `by_pid` holds, nearest first.
pub(crate) fn self_and_ancestors<'a>(
    start: &'a ProcessFacts,
    by_pid: &HashMap<u32, &'a ProcessFacts>,
) -> impl Iterator<Item = &'a ProcessFacts> {
    std::iter::successors(Some(start), |process| {
        by_pid
            .get(&process.parent)
            .copied()
            .filter(|parent| parent.pid != process.pid)
    })
    .take(MAX_ANCESTORS)
}

/// Claude Code installs as `claude` or as `.../claude/versions/<version>`; Codex as `codex`.
#[cfg_attr(
    not(any(target_os = "macos", target_os = "linux")),
    allow(dead_code, reason = "only macOS and Linux read agent processes")
)]
pub(crate) fn tool_for_executable(path: &Path) -> Option<AgentTool> {
    let name = path.file_name()?.to_str()?;
    match name {
        "claude" => return Some(AgentTool::ClaudeCode),
        "codex" => return Some(AgentTool::Codex),
        _ => {}
    }
    let versions = path.parent()?;
    let installed = versions.parent()?;
    (versions.file_name()? == "versions" && installed.file_name()? == "claude")
        .then_some(AgentTool::ClaudeCode)
}

/// The agent a process of kernel name `name` is. An upgrade deletes the file a running agent was
/// started from, and macOS then tells no `executable`; the name alone decides that case.
#[cfg(any(target_os = "macos", test))]
fn agent_tool(name: &str, executable: Option<&Path>) -> Option<AgentTool> {
    match (executable, name) {
        (Some(path), _) => tool_for_executable(path),
        (None, "codex") => Some(AgentTool::Codex),
        (None, "claude") => Some(AgentTool::ClaudeCode),
        (None, name) => is_claude_code_version(name).then_some(AgentTool::ClaudeCode),
    }
}

/// Claude Code's program file is named by its version, such as `2.1.330`.
#[cfg(any(target_os = "macos", test))]
fn is_claude_code_version(name: &str) -> bool {
    let parts: Vec<&str> = name.split('.').collect();
    parts.len() == 3
        && parts
            .iter()
            .all(|part| !part.is_empty() && part.bytes().all(|byte| byte.is_ascii_digit()))
}

/// Each process with a working folder, credited to its agent among itself and its ancestors; one
/// entry per agent and folder. A background server's own folder is not work. A chain through an
/// Atlas agent session (`acp_pids`) is that session's, which the page shows by its own pid. The
/// terminal walk reads nothing outside `facts`. O(processes × chain length).
pub(crate) fn credit_to_agents(facts: &[ProcessFacts], acp_pids: &[u32]) -> Vec<AgentProcess> {
    credit_with_hop(facts, acp_pids, &|_| None)
}

/// `credit_to_agents`, the terminal walk crossing one parent outside `facts` through `hop`.
pub(crate) fn credit_with_hop(
    facts: &[ProcessFacts],
    acp_pids: &[u32],
    hop: HopRead<'_>,
) -> Vec<AgentProcess> {
    let by_pid: HashMap<u32, &ProcessFacts> = facts.iter().map(|fact| (fact.pid, fact)).collect();
    let mut credited: Vec<AgentProcess> = facts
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
                terminal: terminal_of(agent, &by_pid, hop),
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
    let mut current = start;
    for _ in 0..MAX_ANCESTORS {
        if acp_pids.contains(&current.pid) {
            return None;
        }
        match (found, current.tool) {
            (None, Some(_)) => found = Some(current),
            (Some(agent), Some(tool)) if agent.tool == Some(tool) => found = Some(current),
            _ => {}
        }
        if current.parent == 0 || current.parent == current.pid {
            break;
        }
        let Some(parent) = by_pid.get(&current.parent) else {
            break;
        };
        current = parent;
    }
    found
}

/// The nearest ancestor of `agent` whose kernel name is in the terminal list, through the listing
/// and across at most one parent outside it, which only `hop` reads and only a `login` passes.
/// Stops at launchd, at a loop, or after `MAX_ANCESTORS`. O(chain length).
pub(crate) fn terminal_of(
    agent: &ProcessFacts,
    by_pid: &HashMap<u32, &ProcessFacts>,
    hop: HopRead<'_>,
) -> Option<TerminalProgram> {
    let mut parent = agent.parent;
    let mut hopped = false;
    for _ in 0..MAX_ANCESTORS {
        if parent <= SYSTEM_LAUNCHER_PID {
            return None;
        }
        let (name, next) = match by_pid.get(&parent) {
            Some(fact) => (fact.name.clone(), fact.parent),
            None if !hopped => {
                hopped = true;
                let (next, name) = hop(parent)?;
                if name != LOGIN {
                    return None;
                }
                (name, next)
            }
            None => return None,
        };
        if let Some(terminal) = terminal_for_name(&name) {
            return Some(terminal);
        }
        if next == parent {
            return None;
        }
        parent = next;
    }
    None
}

/// An agent the system launched rather than a terminal, such as the Codex app's server, sits in
/// one folder whether or not it works; only the commands it runs say where it works.
fn is_background_server(agent: &ProcessFacts, by_pid: &HashMap<u32, &ProcessFacts>) -> bool {
    let mut current = agent;
    for _ in 0..MAX_ANCESTORS {
        match by_pid.get(&current.parent) {
            Some(parent) if parent.tool == agent.tool => current = parent,
            _ => return current.parent == SYSTEM_LAUNCHER_PID || current.parent == 0,
        }
    }
    false
}

/// The processes with an agent among themselves and their ancestors: the only ones whose working
/// folder can be credited. O(processes × chain length).
#[cfg_attr(
    not(target_os = "macos"),
    allow(dead_code, reason = "only macOS credits a working folder")
)]
pub(crate) fn under_agents(facts: &[ProcessFacts]) -> std::collections::HashSet<u32> {
    let by_pid: HashMap<u32, &ProcessFacts> = facts.iter().map(|fact| (fact.pid, fact)).collect();
    facts
        .iter()
        .filter(|start| self_and_ancestors(start, &by_pid).any(|process| process.tool.is_some()))
        .map(|fact| fact.pid)
        .collect()
}

static RECENT: Mutex<Vec<(AgentProcess, Instant)>> = Mutex::new(Vec::new());

/// What a hop read for a parent outside the listing, kept per agent pid and start, so one agent
/// costs one read however often it is listed. Pruned to the agents alive at each read.
#[cfg(target_os = "macos")]
type HopCache = HashMap<(u32, Option<i64>), Option<(u32, String)>>;
#[cfg(target_os = "macos")]
static HOPS: Mutex<Option<HopCache>> = Mutex::new(None);

/// What the agent-process read answered: the agents at work, or that this system has no source to
/// read them from, which is not the same as no agent at work.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum ProcessesRead {
    Known(Vec<AgentProcess>),
    Unknown(Why),
}

impl ProcessesRead {
    /// The agents found; none when this system has no source, which is not the same as no agent.
    pub(crate) fn rows(&self) -> &[AgentProcess] {
        match self {
            Self::Known(rows) => rows,
            Self::Unknown(_) => &[],
        }
    }

    pub(crate) fn reading(&self) -> Reading {
        match self {
            Self::Known(_) => Reading::Known,
            Self::Unknown(why) => Reading::Unknown { why: *why },
        }
    }
}

/// Agents at work now, plus folders an agent that still runs worked in within `RECENT_GRACE`.
pub(crate) fn agent_processes(acp_pids: &[u32]) -> ProcessesRead {
    read_agent_processes(system_processes(), acp_pids)
}

/// What a read on this system answers before any is made: whether it has a source at all.
pub(crate) const fn source_reading() -> Reading {
    if cfg!(any(target_os = "macos", target_os = "linux")) {
        Reading::Known
    } else {
        Reading::NO_SOURCE
    }
}

/// `own` is the person's processes, or `None` on a system with no way to list them.
fn read_agent_processes(own: Option<Vec<ProcessFacts>>, acp_pids: &[u32]) -> ProcessesRead {
    let Some(facts) = own else {
        return ProcessesRead::Unknown(Why::NoSource);
    };
    let live = credited_with_terminals(&facts, acp_pids);
    let alive: HashMap<u32, Option<i64>> = facts
        .iter()
        .filter(|fact| fact.tool.is_some())
        .map(|fact| (fact.pid, fact.started_at))
        .collect();
    let Ok(mut recent) = RECENT.lock() else {
        return ProcessesRead::Known(live);
    };
    ProcessesRead::Known(remember(
        &mut recent,
        live,
        &alive,
        Instant::now(),
        Path::exists,
    ))
}

/// `credit_with_hop` with the kernel's short record as the hop, read once per agent pid and start.
#[cfg(target_os = "macos")]
fn credited_with_terminals(facts: &[ProcessFacts], acp_pids: &[u32]) -> Vec<AgentProcess> {
    let Ok(mut guard) = HOPS.lock() else {
        return credit_to_agents(facts, acp_pids);
    };
    let cache = guard.get_or_insert_with(HashMap::new);
    let agents: std::collections::HashSet<(u32, Option<i64>)> = facts
        .iter()
        .filter(|fact| fact.tool.is_some())
        .map(|fact| (fact.pid, fact.started_at))
        .collect();
    cache.retain(|key, _| agents.contains(key));
    let by_pid: HashMap<u32, &ProcessFacts> = facts.iter().map(|fact| (fact.pid, fact)).collect();
    let cache = std::cell::RefCell::new(cache);
    // The agent a hop is made for: the one whose chain left the listing at that parent.
    let hop = |parent: u32| {
        let agent = facts
            .iter()
            .filter(|fact| fact.tool.is_some())
            .find(|fact| leaves_listing_at(fact, &by_pid) == Some(parent))?;
        let key = (agent.pid, agent.started_at);
        if let Some(kept) = cache.borrow().get(&key) {
            return kept.clone();
        }
        let read = login_parent(parent);
        cache.borrow_mut().insert(key, read.clone());
        read
    };
    credit_with_hop(facts, acp_pids, &hop)
}

#[cfg(not(target_os = "macos"))]
fn credited_with_terminals(facts: &[ProcessFacts], acp_pids: &[u32]) -> Vec<AgentProcess> {
    credit_to_agents(facts, acp_pids)
}

/// The first parent above `agent` that the listing lacks. O(chain length).
#[cfg(target_os = "macos")]
fn leaves_listing_at(agent: &ProcessFacts, by_pid: &HashMap<u32, &ProcessFacts>) -> Option<u32> {
    let mut parent = agent.parent;
    for _ in 0..MAX_ANCESTORS {
        if parent <= SYSTEM_LAUNCHER_PID {
            return None;
        }
        match by_pid.get(&parent) {
            Some(fact) if fact.parent != parent => parent = fact.parent,
            Some(_) => return None,
            None => return Some(parent),
        }
    }
    None
}

/// A parent outside the listing, read by its short record: its parent and kernel name, only when
/// the person is its real user and it is named `login`. One kernel call; nothing else of it.
#[cfg(target_os = "macos")]
fn login_parent(pid: u32) -> Option<(u32, String)> {
    let record =
        crate::system_calls::macos::processes::short_record(libc::pid_t::try_from(pid).ok()?)?;
    let own_uid = rustix::process::getuid().as_raw();
    (record.real_uid == own_uid && record.name == LOGIN).then_some((record.parent, record.name))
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

#[cfg(target_os = "macos")]
fn own_processes() -> Vec<ProcessFacts> {
    let Some(mut facts) = listed_processes().map(|listing| listing.processes) else {
        return vec![];
    };
    // A working folder is a path lookup in the kernel; only an agent's own command tree needs one.
    let wanted = under_agents(&facts);
    for fact in &mut facts {
        if wanted.contains(&fact.pid) {
            fact.folder = mac_working_folder(fact.pid as libc::pid_t);
        }
    }
    facts
}

/// Every one of the person's own processes with its working folder, for Workshop's cleanup on a
/// press: a folder any of them works in, an idle shell's included, is never removed. `None` when
/// the kernel refuses the listing or the system cannot tell a process's working folder.
#[cfg(not(windows))]
#[cfg_attr(
    target_os = "linux",
    expect(
        clippy::unnecessary_wraps,
        reason = "the macOS listing can be refused; one signature"
    )
)]
pub(crate) fn processes_with_folders() -> Option<Vec<ProcessFacts>> {
    #[cfg(target_os = "macos")]
    {
        let mut facts = listed_processes()?.processes;
        for fact in &mut facts {
            fact.folder = mac_working_folder(fact.pid as libc::pid_t);
        }
        Some(facts)
    }
    #[cfg(target_os = "linux")]
    {
        Some(own_processes())
    }
    #[cfg(not(any(target_os = "macos", target_os = "linux")))]
    {
        None
    }
}

/// The person's own processes without their working folders: one listing and one kernel record
/// per process. The name is checked first, so only an agent-looking process pays for its path
/// read. `None` when the kernel refuses the listing.
#[cfg(target_os = "macos")]
pub(crate) fn listed_processes() -> Option<Listing> {
    let pids = crate::system_calls::macos::processes::all_process_ids()?;
    let own_uid = rustix::process::getuid().as_raw();
    let mut listing = Listing::default();
    for pid in pids.into_iter().filter(|pid| *pid > 0) {
        if let Some((facts, birth)) = mac_process(pid, own_uid) {
            listing.births.insert(facts.pid, birth);
            listing.processes.push(facts);
        }
    }
    Some(listing)
}

#[cfg(target_os = "macos")]
fn mac_process(pid: libc::pid_t, own_uid: libc::uid_t) -> Option<(ProcessFacts, Birth)> {
    let info = crate::system_calls::macos::processes::bsd_info(pid)?;
    if info.pbi_uid != own_uid {
        return None;
    }
    let name = c_text(&info.pbi_comm);
    let looks_like_agent = name == "claude"
        || name == "codex"
        || (!name.is_empty() && name.chars().all(|c| c.is_ascii_digit() || c == '.'));
    let facts = ProcessFacts {
        pid: pid.cast_unsigned(),
        parent: info.pbi_ppid,
        started_at: Some(info.pbi_start_tvsec.cast_signed()),
        tool: looks_like_agent
            .then(|| agent_tool(&name, mac_executable(pid).as_deref()))
            .flatten(),
        folder: None,
        name,
    };
    let birth = Birth {
        started: StartTime::of_record(&info),
        uid: info.pbi_uid,
    };
    Some((facts, birth))
}

#[cfg(target_os = "macos")]
fn c_text(bytes: &[libc::c_char]) -> String {
    let bytes: Vec<u8> = bytes
        .iter()
        .take_while(|byte| **byte != 0)
        .map(|byte| byte.cast_unsigned())
        .collect();
    String::from_utf8_lossy(&bytes).into_owned()
}

#[cfg(target_os = "macos")]
pub(crate) fn mac_executable(pid: libc::pid_t) -> Option<PathBuf> {
    let buffer = crate::system_calls::macos::processes::executable_path(pid)?;
    Some(PathBuf::from(String::from_utf8(buffer).ok()?))
}

#[cfg(target_os = "macos")]
pub(crate) fn mac_working_folder(pid: libc::pid_t) -> Option<PathBuf> {
    let info = crate::system_calls::macos::processes::vnode_path_info(pid)?;
    let path: Vec<libc::c_char> = info.pvi_cdir.vip_path.iter().flatten().copied().collect();
    let text = c_text(&path);
    (!text.is_empty()).then(|| PathBuf::from(text))
}

#[cfg(target_os = "linux")]
fn own_processes() -> Vec<ProcessFacts> {
    use std::os::unix::fs::MetadataExt;
    let own_uid = rustix::process::getuid().as_raw();
    let Ok(entries) = std::fs::read_dir("/proc") else {
        return vec![];
    };
    entries
        .flatten()
        .filter_map(|entry| {
            /// `ppid` is field 4; the fields after `comm`'s closing parenthesis begin at field 3.
            const PARENT_FIELD_AFTER_COMM: usize = 4 - 3;
            let pid: u32 = entry.file_name().to_str()?.parse().ok()?;
            if entry.metadata().ok()?.uid() != own_uid {
                return None;
            }
            let stat = std::fs::read_to_string(entry.path().join("stat")).ok()?;
            let name = stat
                .split_once('(')
                .and_then(|(_, rest)| rest.rsplit_once(')'))
                .map_or_else(String::new, |(name, _)| name.to_string());
            let parent = stat
                .rsplit_once(')')?
                .1
                .split_whitespace()
                .nth(PARENT_FIELD_AFTER_COMM)?
                .parse()
                .ok()?;
            let tool = std::fs::read_link(entry.path().join("exe"))
                .ok()
                .and_then(|path| tool_for_executable(&path));
            // Only an agent's start is compared, so only an agent pays for reading it.
            let started_at = tool.and_then(|_| match super::worktrees::lock::process_start(pid) {
                super::worktrees::lock::ProcessStart::StartedAt(at) => Some(at),
                _ => None,
            });
            Some(ProcessFacts {
                pid,
                parent,
                started_at,
                tool,
                folder: std::fs::read_link(entry.path().join("cwd")).ok(),
                name,
            })
        })
        .collect()
}

#[cfg(any(target_os = "macos", target_os = "linux"))]
#[expect(
    clippy::unnecessary_wraps,
    reason = "Windows has no process source; one signature"
)]
fn system_processes() -> Option<Vec<ProcessFacts>> {
    Some(own_processes())
}

/// Windows has no supported way to read another process's working folder.
#[cfg(not(any(target_os = "macos", target_os = "linux")))]
fn system_processes() -> Option<Vec<ProcessFacts>> {
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_system_with_no_process_source_answers_unknown_no_source_not_an_empty_list() {
        let read = read_agent_processes(None, &[]);
        assert_eq!(read, ProcessesRead::Unknown(Why::NoSource));
        assert!(read.rows().is_empty());
        assert_eq!(
            serde_json::to_value(read.reading()).expect("serializes"),
            serde_json::json!({ "kind": "unknown", "why": "no-source" })
        );
        let known_and_empty = read_agent_processes(Some(vec![]), &[]);
        assert_eq!(known_and_empty, ProcessesRead::Known(vec![]));
        assert_eq!(
            serde_json::to_value(known_and_empty.reading()).expect("serializes"),
            serde_json::json!({ "kind": "known" })
        );
    }

    /// An upgrade deletes the file a running agent was started from.
    #[test]
    fn a_program_named_as_an_agent_is_one_only_while_no_path_says_otherwise() {
        for (name, tool) in [
            ("claude", Some(AgentTool::ClaudeCode)),
            ("2.1.330", Some(AgentTool::ClaudeCode)),
            ("codex", Some(AgentTool::Codex)),
            ("node", None),
            ("7", None),
            ("2.1", None),
            ("2..330", None),
            ("...", None),
        ] {
            assert_eq!(agent_tool(name, None), tool, "{name}");
            assert_eq!(agent_tool(name, Some(Path::new("/opt/other"))), None);
        }
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn a_running_agent_whose_program_file_was_deleted_is_still_an_agent() {
        const ROLE: &str = "ATLAS_DELETED_PROGRAM_TEST";
        const LONGEST_RUN: Duration = Duration::from_secs(60);
        if std::env::var_os(ROLE).is_some() {
            std::thread::sleep(LONGEST_RUN);
            return;
        }
        let folder = tempfile::tempdir().expect("a temporary folder");
        let own_uid = rustix::process::getuid().as_raw();
        for (name, tool) in [
            ("2.1.330", AgentTool::ClaudeCode),
            ("codex", AgentTool::Codex),
        ] {
            let program = folder.path().join(name);
            std::fs::copy(std::env::current_exe().expect("this program"), &program)
                .expect("a stand-in program");
            let (_, module) = module_path!().split_once("::").expect("a module");
            let mut stand_in = std::process::Command::new(&program)
                .args([
                    "--exact",
                    &format!(
                        "{module}::a_running_agent_whose_program_file_was_deleted_is_still_an_agent"
                    ),
                ])
                .env(ROLE, "1")
                .stdout(std::process::Stdio::null())
                .stderr(std::process::Stdio::null())
                .spawn()
                .expect("the stand-in starts");
            std::fs::remove_file(&program).expect("its file is deleted");
            let pid = libc::pid_t::try_from(stand_in.id()).expect("a pid");
            let path = mac_executable(pid);
            let seen = mac_process(pid, own_uid).map(|(facts, _)| (facts.name, facts.tool));
            stand_in.kill().expect("it ends");
            stand_in.wait().expect("it is collected");
            assert_eq!(path, None);
            assert_eq!(seen, Some((name.to_string(), Some(tool))));
        }
    }

    #[cfg(not(any(target_os = "macos", target_os = "linux")))]
    #[test]
    fn this_system_has_no_process_source() {
        assert_eq!(agent_processes(&[]), ProcessesRead::Unknown(Why::NoSource));
    }
}
