//! Load: how much memory and CPU each agent's command tree uses, summed per worktree and named by
//! tool, and how busy this Mac's memory, CPU and GPU are and how much work waits for its cores. One
//! sample is one process listing, one usage read per process under an agent (and per `java` outside
//! every tree), and four reads for the Mac. Only the previous sample is kept, in memory; arguments, environment and open files are
//! never read, and no path reaches the page; a session's figure goes only to a pid the page sent.

#![cfg_attr(
    not(target_os = "macos"),
    allow(
        dead_code,
        reason = "only macOS samples, so the sampler's half is unused elsewhere"
    )
)]

mod attribute;
mod source;
#[cfg(test)]
mod tests;

use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::Serialize;

use attribute::{attribute, by_session, LoadGroup, Measured, SessionLoad, WorktreeLoad};
use source::{CpuTicks, LoadSource, Pressure};

use super::agent_processes::{under_agents, ProcessFacts};

/// The page asks every 5 s; an ask sooner than this answers from the last sample.
const SAMPLE_GAP: Duration = Duration::from_secs(4);
/// A previous sample older than this (Work status was hidden) makes no CPU rate.
const RATE_LAPSE: Duration = Duration::from_secs(15);
/// A parent chain longer than this is not an agent's command tree.
const MAX_ANCESTORS: usize = 64;
/// Session pids one ask may send; the page shows far fewer, and the rest are dropped.
const MAX_SESSION_PIDS: usize = 64;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum LoadStatus {
    Read,
    /// A read macOS refused: this sample has no numbers, and the last good ones are not current.
    Failed,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct MacLoad {
    pub(crate) memory_used_bytes: u64,
    pub(crate) memory_total_bytes: u64,
    /// A level macOS reports outside its documented three reads as normal: no warning on doubt.
    pub(crate) pressure: Pressure,
    /// `None` on the first sample.
    pub(crate) cpu_cores: Option<f64>,
    pub(crate) core_count: u32,
    /// `None` when this Mac reports no GPU figure.
    pub(crate) gpu_percent: Option<u8>,
    /// The Mac's 1-minute load average; `None` when macOS refuses it, leaving the rest standing.
    #[serde(rename = "loadAverage1")]
    pub(crate) load_average_1: Option<f64>,
    /// The Mac's 5-minute load average, read with the 1-minute one.
    #[serde(rename = "loadAverage5")]
    pub(crate) load_average_5: Option<f64>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct LoadRead {
    pub(crate) status: LoadStatus,
    /// By worktree id: each worktree with a process counted in it.
    pub(crate) worktrees: BTreeMap<String, WorktreeLoad>,
    /// Load running outside every room, by group.
    pub(crate) outside: Vec<LoadGroup>,
    /// By session pid, only pids the page sent: each session's own command tree.
    pub(crate) sessions: BTreeMap<u32, SessionLoad>,
    pub(crate) mac: Option<MacLoad>,
}

impl LoadRead {
    fn failed() -> Self {
        Self {
            status: LoadStatus::Failed,
            worktrees: BTreeMap::new(),
            outside: vec![],
            sessions: BTreeMap::new(),
            mac: None,
        }
    }
}

/// A process across samples: its pid and start, so a reused pid is another process.
type ProcessKey = (u32, Option<i64>);

/// What the next sample needs from this one: CPU totals, to make rates.
pub(crate) struct Sample {
    at: Instant,
    /// Seconds since the epoch, to tell a process that started since this sample.
    at_epoch_seconds: i64,
    cpu_ns: HashMap<ProcessKey, u64>,
    mac_cpu: CpuTicks,
}

/// Two decimals: the page shows cores and load to one.
fn rounded(cores: f64) -> f64 {
    (cores * 100.0).round() / 100.0
}

/// The one of `acp_pids` that is `pid` or above it in `parents`. O(chain length).
fn acp_session_of(pid: u32, parents: &HashMap<u32, u32>, acp_pids: &[u32]) -> Option<u32> {
    let mut current = pid;
    for _ in 0..MAX_ANCESTORS {
        if acp_pids.contains(&current) {
            return Some(current);
        }
        match parents.get(&current) {
            Some(parent) if *parent != 0 && *parent != current => current = *parent,
            _ => return None,
        }
    }
    None
}

/// The nearest agent program among `start` and its ancestors whose pid is in `sent`, so a session
/// started inside another keeps its own tree. O(chain length).
fn sent_session_of(
    start: &ProcessFacts,
    by_pid: &HashMap<u32, &ProcessFacts>,
    sent: &HashSet<u32>,
) -> Option<u32> {
    let mut current = start;
    for _ in 0..MAX_ANCESTORS {
        if current.tool.is_some() && sent.contains(&current.pid) {
            return Some(current.pid);
        }
        if current.parent == 0 || current.parent == current.pid {
            return None;
        }
        current = by_pid.get(&current.parent)?;
    }
    None
}

/// One sample through `source`, against the worktrees Git lists, with rates from `previous` when
/// it is recent; `acp_pids` are Atlas's own agent sessions and `session_pids` the sessions the page
/// shows. `Err` when the listing or a read of the Mac's memory or CPU fails; a process that ends
/// between the listing and its read is skipped. O(processes × ancestor chain).
pub(crate) fn sample(
    source: &mut impl LoadSource,
    worktrees: &[(PathBuf, String)],
    acp_pids: &[u32],
    session_pids: &[u32],
    previous: Option<&Sample>,
    now: Instant,
    now_epoch_seconds: i64,
) -> Result<(LoadRead, Sample), ()> {
    let facts = source.processes().ok_or(())?;
    let under = under_agents(&facts);
    let parents: HashMap<u32, u32> = facts.iter().map(|fact| (fact.pid, fact.parent)).collect();
    let by_pid: HashMap<u32, &ProcessFacts> = facts.iter().map(|fact| (fact.pid, fact)).collect();
    let sent: HashSet<u32> = session_pids.iter().copied().collect();
    let previous =
        previous.filter(|earlier| now.saturating_duration_since(earlier.at) <= RATE_LAPSE);
    let wall_ns =
        previous.map(|earlier| now.saturating_duration_since(earlier.at).as_nanos() as f64);
    let mut cpu_ns = HashMap::new();
    let mut measured = Vec::new();
    for fact in &facts {
        let under_agent = under.contains(&fact.pid);
        if !under_agent && fact.name != "java" {
            continue;
        }
        let Some(usage) = source.usage(fact.pid) else {
            continue;
        };
        let key = (fact.pid, fact.started_at);
        cpu_ns.insert(key, usage.cpu_ns);
        let cpu_cores = previous.zip(wall_ns).map(|(earlier, wall_ns)| {
            let before = earlier.cpu_ns.get(&key).copied().or_else(|| {
                // A process that started since the last sample used all its time in between.
                fact.started_at
                    .is_some_and(|start| start >= earlier.at_epoch_seconds)
                    .then_some(0)
            });
            before.map_or(0.0, |before| {
                usage.cpu_ns.saturating_sub(before) as f64 / wall_ns.max(1.0)
            })
        });
        let acp_session = acp_session_of(fact.pid, &parents, acp_pids);
        // An Atlas session owns its whole tree, so an agent inside it has no figure of its own.
        let session = match acp_session {
            Some(acp) => sent.contains(&acp).then_some(acp),
            None if under_agent => sent_session_of(fact, &by_pid, &sent),
            None => None,
        };
        measured.push(Measured {
            pid: fact.pid,
            parent: fact.parent,
            tool: fact.tool,
            name: fact.name.clone(),
            folder: source.working_folder(fact.pid),
            under_agent,
            under_acp_session: acp_session.is_some(),
            session,
            memory_bytes: usage.memory_bytes,
            cpu_cores,
        });
    }
    let memory = source.memory().ok_or(())?;
    let mac_cpu = source.cpu().ok_or(())?;
    let gpu_percent = source.gpu_percent();
    let load_averages = source.load_averages();

    let (mut rooms, mut outside) = attribute(&measured, worktrees);
    for room in rooms.values_mut() {
        room.cpu_cores = room.cpu_cores.map(rounded);
        for group in &mut room.groups {
            group.cpu_cores = group.cpu_cores.map(rounded);
        }
    }
    for group in &mut outside {
        group.cpu_cores = group.cpu_cores.map(rounded);
    }
    let mut sessions = by_session(&measured, &sent);
    for session in sessions.values_mut() {
        session.cpu_cores = session.cpu_cores.map(rounded);
        for group in &mut session.groups {
            group.cpu_cores = group.cpu_cores.map(rounded);
        }
    }
    let read = LoadRead {
        status: LoadStatus::Read,
        worktrees: rooms,
        outside,
        sessions,
        mac: Some(MacLoad {
            memory_used_bytes: memory.used_bytes,
            memory_total_bytes: memory.total_bytes,
            pressure: memory.pressure.unwrap_or(Pressure::Normal),
            cpu_cores: previous
                .and_then(|earlier| mac_cpu.cores_since(&earlier.mac_cpu))
                .map(rounded),
            core_count: mac_cpu.core_count,
            gpu_percent,
            load_average_1: load_averages.map(|averages| rounded(averages.one_minute)),
            load_average_5: load_averages.map(|averages| rounded(averages.five_minutes)),
        }),
    };
    Ok((
        read,
        Sample {
            at: now,
            at_epoch_seconds: now_epoch_seconds,
            cpu_ns,
            mac_cpu,
        },
    ))
}

#[derive(Default)]
struct Sampler {
    /// The person switched load off: no ask samples, whoever sends it.
    off: bool,
    previous: Option<Sample>,
    last: Option<(Instant, LoadRead)>,
}

static SAMPLER: Mutex<Option<Sampler>> = Mutex::new(None);

/// `read` with only the sessions in `session_pids`: a last sample answered again was taken for
/// the pids of an earlier ask.
fn for_sessions(mut read: LoadRead, session_pids: &[u32]) -> LoadRead {
    let sent: HashSet<u32> = session_pids.iter().copied().collect();
    read.sessions.retain(|pid, _| sent.contains(pid));
    read
}

impl Sampler {
    /// The load of each worktree in `worktrees`, of each of the first `MAX_SESSION_PIDS` of
    /// `session_pids` and of this Mac. Samples when `SAMPLE_GAP` has passed, else answers with the
    /// last sample; `None` while load is switched off.
    fn answer(
        &mut self,
        source: &mut impl LoadSource,
        worktrees: &[(PathBuf, String)],
        acp_pids: &[u32],
        session_pids: &[u32],
        now: Instant,
        now_epoch_seconds: i64,
    ) -> Option<LoadRead> {
        if self.off {
            return None;
        }
        let session_pids = session_pids.get(..MAX_SESSION_PIDS).unwrap_or(session_pids);
        if let Some((at, read)) = &self.last
            && now.saturating_duration_since(*at) < SAMPLE_GAP
        {
            return Some(for_sessions(read.clone(), session_pids));
        }
        let read = match sample(
            source,
            worktrees,
            acp_pids,
            session_pids,
            self.previous.as_ref(),
            now,
            now_epoch_seconds,
        ) {
            Ok((read, taken)) => {
                self.previous = Some(taken);
                read
            }
            Err(()) => LoadRead::failed(),
        };
        self.last = Some((now, read.clone()));
        Some(read)
    }
}

/// `Sampler::answer` on this Mac; `None` also while another sample runs.
#[cfg(target_os = "macos")]
pub(crate) fn load_read(
    worktrees: &[(PathBuf, String)],
    acp_pids: &[u32],
    session_pids: &[u32],
) -> Option<LoadRead> {
    let mut guard = SAMPLER.try_lock().ok()?;
    let epoch_seconds = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |since| since.as_secs() as i64);
    guard.get_or_insert_with(Sampler::default).answer(
        &mut source::MacSource,
        worktrees,
        acp_pids,
        session_pids,
        Instant::now(),
        epoch_seconds,
    )
}

/// Load is read on macOS alone.
#[cfg(not(target_os = "macos"))]
pub(crate) fn load_read(
    _worktrees: &[(PathBuf, String)],
    _acp_pids: &[u32],
    _session_pids: &[u32],
) -> Option<LoadRead> {
    None
}

/// Whether the person leaves load on. Off waits out a sample in flight and drops every sample held.
pub(crate) fn set_reading(on: bool) {
    let Ok(mut guard) = SAMPLER.lock() else {
        return;
    };
    let sampler = guard.get_or_insert_with(Sampler::default);
    sampler.off = !on;
    sampler.previous = None;
    sampler.last = None;
}

#[cfg(test)]
pub(crate) fn holds_a_sample() -> bool {
    SAMPLER
        .lock()
        .map(|guard| {
            guard
                .as_ref()
                .is_some_and(|sampler| sampler.previous.is_some() || sampler.last.is_some())
        })
        .unwrap_or(false)
}
