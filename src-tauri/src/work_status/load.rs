//! Load: how much memory and CPU each session's command tree uses, summed by tool, and how busy this
//! Mac's memory, CPU and GPU are and how much work waits for its cores. One sample is one process
//! listing, for each process one read of its usage and one of the TCP ports it listens on, a program
//! path for those outside or listening, and four reads for the Mac; the working folder is asked once
//! for a program that listens and for the agent it runs for, and again for a server that may be
//! stopped and its session. The last two samples with those folders and the offers of a stop are
//! kept, in memory, until ten seconds after the last ask. Of a Node.js or Python program that listens
//! one more read, once in its life, takes the name of its script (`script_name`); no other argument
//! is looked at, open files are never read, and no path reaches the page; a session's figure goes only to a pid the page sent.
//! For a session whose step start the page sends, the cores of the programs that step started
//! are summed apart, the agent programs left out (`236a2b21`): a hung agent's spinner and a dev
//! server from before the step never look like work.

#![cfg_attr(
    not(target_os = "macos"),
    allow(
        dead_code,
        reason = "only macOS samples, so the sampler's half is unused elsewhere"
    )
)]

pub(super) mod attribute;
#[cfg(test)]
pub(super) mod fake_mac;
mod folders;
pub(super) mod holder;
pub(super) mod offers;
mod once_per_life;
pub(super) mod ports;
pub(super) mod programs;
mod script_name;
pub(super) mod source;
#[cfg(all(test, target_os = "macos"))]
pub(super) mod stand_ins;
#[cfg(test)]
mod tests;

use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::{Serialize, Serializer};

use attribute::{Measured, SessionLoad, ToolGroup, by_session, group_for};
use folders::{FolderNames, Folders};
use holder::{Holder, holder_of};
use offers::Offers;
use ports::{PortRow, Scripts, ServerFacts, port_rows, servers};
use programs::{OutsidePrograms, is_macos_own, outside_programs, program_name};
use source::{CpuTicks, LoadSource, Pressure, Usage};

use super::agent_processes::{Listing, ProcessFacts, self_and_ancestors};
use super::known::Reading;
#[cfg(target_os = "macos")]
use super::lease::Lease;
use super::process_signal::{StopTarget, Surroundings};

/// The page asks every 5 s; an ask sooner than this answers from the last sample.
const SAMPLE_GAP: Duration = Duration::from_secs(4);
/// A previous sample older than this (Work status was hidden) makes no CPU rate.
const RATE_LAPSE: Duration = Duration::from_secs(15);
/// The samples and the offers leave memory this long after the last ask.
#[cfg(target_os = "macos")]
const KEPT_AFTER_LAST_ASK: Duration = Duration::from_secs(10);
/// Session pids one ask may send; the page shows far fewer, and the rest are dropped.
const MAX_SESSION_PIDS: usize = 64;
/// A program counts for a step when it started no earlier than this before the step's record:
/// the record is written as the command starts, and a start is told in whole seconds.
const STEP_SLACK_MS: i64 = 2_000;

/// What the page asks one sample about, beside the worktrees.
#[derive(Clone, Copy)]
pub(crate) struct Asked<'a> {
    /// The granted repository the sample and its offers belong to.
    pub(crate) root: &'a Path,
    /// Atlas's own agent sessions.
    pub(crate) acp_pids: &'a [u32],
    /// The sessions the page shows.
    pub(crate) session_pids: &'a [u32],
    /// By session pid, when the step it shows began, in milliseconds since the epoch; `None` when
    /// the page sent none, so no step figure is made.
    pub(crate) step_starts_ms: Option<&'a HashMap<u32, i64>>,
}

#[cfg(test)]
impl<'a> Asked<'a> {
    pub(crate) fn new(acp_pids: &'a [u32], session_pids: &'a [u32]) -> Self {
        Self {
            root: Path::new("/repo"),
            acp_pids,
            session_pids,
            step_starts_ms: None,
        }
    }
}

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
}

/// What a load ask answers when it is answered at all: a sample, or that this system has no load
/// source, which no later ask can change.
#[derive(Debug, Clone, PartialEq)]
pub(crate) enum LoadAnswer {
    Read(Box<LoadRead>),
    #[cfg_attr(
        target_os = "macos",
        allow(dead_code, reason = "only a system without a load source answers it")
    )]
    NoSource,
}

impl Serialize for LoadAnswer {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        match self {
            Self::Read(read) => read.serialize(serializer),
            Self::NoSource => Reading::NO_SOURCE.serialize(serializer),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct LoadRead {
    pub(crate) status: LoadStatus,
    /// By session pid, only pids the page sent: each session's own command tree.
    pub(crate) sessions: BTreeMap<u32, SessionLoad>,
    pub(crate) mac: Option<MacLoad>,
    /// One row a server; `None`: not read in this sample.
    pub(crate) ports: Option<Vec<PortRow>>,
    /// `None`: not read in this sample.
    pub(crate) outside_programs: Option<OutsidePrograms>,
}

impl LoadRead {
    fn failed() -> Self {
        Self {
            status: LoadStatus::Failed,
            sessions: BTreeMap::new(),
            mac: None,
            ports: None,
            outside_programs: None,
        }
    }
}

/// A process across samples: its pid and start, so a reused pid is another process.
type ProcessKey = (u32, Option<i64>);

/// What the next sample needs from this one: CPU totals, to make rates, and the folders
/// and script names read.
pub(crate) struct Sample {
    at: Instant,
    /// Seconds since the epoch, to tell a process that started since this sample.
    at_epoch_seconds: i64,
    cpu_ns: HashMap<ProcessKey, u64>,
    mac_cpu: CpuTicks,
    folders: Folders,
    scripts: Scripts,
}

/// Two decimals: the page shows cores and load to one.
fn rounded(cores: f64) -> f64 {
    (cores * 100.0).round() / 100.0
}

/// The one of `acp_pids` that is `process` or above it. O(chain length).
fn acp_session_of(
    process: &ProcessFacts,
    by_pid: &HashMap<u32, &ProcessFacts>,
    acp_pids: &[u32],
) -> Option<u32> {
    self_and_ancestors(process, by_pid)
        .map(|above| above.pid)
        .find(|pid| acp_pids.contains(pid))
}

/// The nearest agent program among `process` and its ancestors whose pid is in `sent`, so a session
/// started inside another keeps its own tree. O(chain length).
fn sent_session_of(
    process: &ProcessFacts,
    by_pid: &HashMap<u32, &ProcessFacts>,
    sent: &HashSet<u32>,
) -> Option<u32> {
    self_and_ancestors(process, by_pid)
        .find(|above| above.tool.is_some() && sent.contains(&above.pid))
        .map(|session| session.pid)
}

/// What one sample read of one process.
struct Observed<'a> {
    fact: &'a ProcessFacts,
    holder: Holder,
    /// `None` when it ended since the listing.
    usage: Option<Usage>,
    /// `None` on the first sample, or after a pause long enough to make a rate meaningless.
    cpu_cores: Option<f64>,
    /// `None` when the kernel did not tell them.
    ports: Option<Vec<u16>>,
    /// For a process outside, and for any other that listens and is not told by its kind alone.
    name: Option<String>,
    /// Told with `name`.
    is_macos_own: bool,
}

/// The cores `fact` used since `previous`, `cpu_ns` being its total now.
fn cores_since(
    previous: Option<&Sample>,
    now: Instant,
    fact: &ProcessFacts,
    cpu_ns: u64,
) -> Option<f64> {
    let earlier = previous?;
    let wall_ns = now.saturating_duration_since(earlier.at).as_nanos() as f64;
    let before = earlier
        .cpu_ns
        .get(&(fact.pid, fact.started_at))
        .copied()
        .or_else(|| {
            // A process that started since the last sample used all its time in between.
            fact.started_at
                .is_some_and(|start| start >= earlier.at_epoch_seconds)
                .then_some(0)
        });
    Some(before.map_or(0.0, |before| {
        cpu_ns.saturating_sub(before) as f64 / wall_ns.max(1.0)
    }))
}

/// Each listed process with one read of its usage, one of its ports and, when it is named, one of
/// its program's path; a path macOS refuses leaves the kernel's short name. O(processes × ancestor
/// chain).
fn observe<'a>(
    source: &mut impl LoadSource,
    listing: &'a Listing,
    by_pid: &HashMap<u32, &ProcessFacts>,
    asked: Asked<'_>,
    previous: Option<&Sample>,
    now: Instant,
) -> Vec<Observed<'a>> {
    let sent: HashSet<u32> = asked.session_pids.iter().copied().collect();
    listing
        .processes
        .iter()
        .map(|fact| {
            let holder = holder_of(fact, by_pid, asked.acp_pids, &sent);
            let usage = source.usage(fact.pid);
            let ports = source.listening_ports(fact.pid);
            let is_named = holder == Holder::Outside
                || (ports.as_ref().is_some_and(|ports| !ports.is_empty())
                    && !is_told_by_its_kind(group_for(&fact.name, fact.tool)));
            let executable = is_named.then(|| source.executable(fact.pid)).flatten();
            Observed {
                fact,
                holder,
                usage,
                cpu_cores: usage.and_then(|usage| cores_since(previous, now, fact, usage.cpu_ns)),
                ports,
                is_macos_own: executable.as_deref().is_some_and(is_macos_own),
                name: is_named.then(|| {
                    executable
                        .and_then(|path| program_name(&path))
                        .unwrap_or_else(|| fact.name.clone())
                }),
            }
        })
        .collect()
}

/// The kind says it to a person: `node` is the runtime's file, not a program's name. An agent's own
/// port has no row, so it needs no name either.
fn is_told_by_its_kind(kind: ToolGroup) -> bool {
    matches!(kind, ToolGroup::Node | ToolGroup::Python | ToolGroup::Agent)
}

/// The processes credited to a session the page sent, each under an agent program. An Atlas session
/// owns its whole tree, so an agent inside it has no figure of its own. O(processes × ancestor
/// chain).
fn measure(
    observed: &[Observed<'_>],
    by_pid: &HashMap<u32, &ProcessFacts>,
    asked: Asked<'_>,
) -> Vec<Measured> {
    let sent: HashSet<u32> = asked.session_pids.iter().copied().collect();
    observed
        .iter()
        .filter(|process| {
            self_and_ancestors(process.fact, by_pid).any(|above| above.tool.is_some())
        })
        .filter_map(|process| {
            let fact = process.fact;
            let usage = process.usage?;
            let session = match acp_session_of(fact, by_pid, asked.acp_pids) {
                Some(acp) => sent.contains(&acp).then_some(acp),
                None => sent_session_of(fact, by_pid, &sent),
            }?;
            Some(Measured {
                pid: fact.pid,
                started_at: fact.started_at,
                tool: fact.tool,
                name: fact.name.clone(),
                session,
                memory_bytes: usage.memory_bytes,
                cpu_cores: process.cpu_cores,
            })
        })
        .collect()
}

/// One sample through `source`, against the worktrees Git lists, with rates from `previous` when
/// it is recent, for what the page `asked`, each server that may be stopped named in `offers`.
/// `Err` when the listing or a read of the Mac's memory or CPU fails; a process that ends between
/// the listing and its read is skipped. O(processes × ancestor chain).
pub(crate) fn sample(
    source: &mut impl LoadSource,
    worktrees: &[(PathBuf, String)],
    asked: Asked<'_>,
    previous: Option<&Sample>,
    offers: &mut Offers,
    now: Instant,
    now_epoch_seconds: i64,
) -> Result<(LoadRead, Sample), ()> {
    let listing = source.processes().ok_or(())?;
    let by_pid = listing.by_pid();
    let folders_read = previous.map(|earlier| &earlier.folders);
    let scripts_read = previous.map(|earlier| &earlier.scripts);
    let previous =
        previous.filter(|earlier| now.saturating_duration_since(earlier.at) <= RATE_LAPSE);
    let observed = observe(source, &listing, &by_pid, asked, previous, now);
    let measured = measure(&observed, &by_pid, asked);
    let memory = source.memory().ok_or(())?;
    let mac_cpu = source.cpu().ok_or(())?;
    let gpu_percent = source.gpu_percent();
    let load_average = source.load_average();

    let surroundings = Surroundings {
        by_pid: &by_pid,
        births: &listing.births,
        worktrees,
        acp_pids: asked.acp_pids,
    };
    let servers = servers(&observed, &by_pid, asked.acp_pids);
    let folders = Folders::of(
        servers.iter().flatten().flat_map(ports::Server::folders_of),
        &listing.births,
        folders_read,
        |pid| source.working_folder(pid),
    );
    let kinds: HashMap<u32, ToolGroup> = servers
        .iter()
        .flatten()
        .filter_map(ports::Server::script_of)
        .collect();
    let scripts = Scripts::of(
        kinds.keys().copied(),
        &listing.births,
        scripts_read,
        |pid| source.script_name(pid, *kinds.get(&pid)?),
    );
    let home = source.home_folder();
    let names = FolderNames {
        worktrees,
        home: home.as_deref(),
    };
    let ports = servers.map(|servers| {
        let facts = ServerFacts {
            folders: &folders,
            scripts: &scripts,
            names: &names,
        };
        port_rows(&servers, &facts, |question| {
            let target = surroundings
                .stop_target(source, question.pid)
                .filter(|target| {
                    target.session_pid == question.session_pid && target.ports == question.ports
                })?;
            Some(offers.offer(asked.root, target, now))
        })
    });
    let read = LoadRead {
        status: LoadStatus::Read,
        sessions: session_loads(&measured, asked, previous.is_some()),
        mac: Some(MacLoad {
            memory_used_bytes: memory.used_bytes,
            memory_total_bytes: memory.total_bytes,
            pressure: memory.pressure.unwrap_or(Pressure::Normal),
            cpu_cores: previous
                .and_then(|earlier| mac_cpu.cores_since(&earlier.mac_cpu))
                .map(rounded),
            core_count: mac_cpu.core_count,
            gpu_percent,
            load_average_1: load_average.map(rounded),
        }),
        ports,
        outside_programs: outside_programs(&observed),
    };
    let cpu_ns = observed
        .iter()
        .filter_map(|process| {
            let fact = process.fact;
            Some(((fact.pid, fact.started_at), process.usage?.cpu_ns))
        })
        .collect();
    Ok((
        read,
        Sample {
            at: now,
            at_epoch_seconds: now_epoch_seconds,
            cpu_ns,
            mac_cpu,
            folders,
            scripts,
        },
    ))
}

/// Each sent session's load, with its step's cores when the page asked for them and `has_rates`.
fn session_loads(
    measured: &[Measured],
    asked: Asked<'_>,
    has_rates: bool,
) -> BTreeMap<u32, SessionLoad> {
    let mut sessions = by_session(measured);
    for (pid, session) in &mut sessions {
        session.cpu_cores = session.cpu_cores.map(rounded);
        for group in &mut session.groups {
            group.cpu_cores = group.cpu_cores.map(rounded);
        }
        session.step_cpu_cores = asked.step_starts_ms.map(|starts| {
            let start_ms = starts.get(pid)?;
            has_rates
                .then(|| step_cores(measured, *pid, *start_ms))?
                .map(rounded)
        });
    }
    sessions
}

/// The cores of the processes credited to session `pid` that started at or after
/// `step_start_ms - STEP_SLACK_MS`, every agent program left out: the session's own, whose
/// spinner turns while it hangs, and any other. A process whose start is unknown never counts.
/// `None` when a counted process has no rate yet. O(processes).
fn step_cores(measured: &[Measured], pid: u32, step_start_ms: i64) -> Option<f64> {
    let from_ms = step_start_ms - STEP_SLACK_MS;
    measured
        .iter()
        .filter(|process| process.session == pid && process.pid != pid)
        .filter(|process| process.tool.is_none())
        // A start is told in whole seconds: it may lie anywhere in that second.
        .filter(|process| {
            process
                .started_at
                .is_some_and(|start| start.saturating_mul(1000) + 999 >= from_ms)
        })
        .try_fold(0.0, |total, process| Some(total + process.cpu_cores?))
}

/// Whose sample the last one is: the repository and the sessions the page sent.
#[derive(PartialEq, Eq)]
struct AskedFor {
    root: PathBuf,
    session_pids: BTreeSet<u32>,
}

#[derive(Default)]
struct Sampler {
    /// The person switched load off: no ask samples, whoever sends it.
    off: bool,
    asked_for: Option<AskedFor>,
    previous: Option<Sample>,
    last: Option<(Instant, LoadRead)>,
    offers: Offers,
}

static SAMPLER: Mutex<Option<Sampler>> = Mutex::new(None);

impl Sampler {
    /// The load of each of the first `MAX_SESSION_PIDS` of
    /// `session_pids` and of this Mac. Samples when `SAMPLE_GAP` has passed or another repository
    /// or other sessions are asked about, else answers with the last sample; `None` while load is
    /// switched off.
    fn answer(
        &mut self,
        source: &mut impl LoadSource,
        worktrees: &[(PathBuf, String)],
        asked: Asked<'_>,
        now: Instant,
        now_epoch_seconds: i64,
    ) -> Option<LoadRead> {
        if self.off {
            return None;
        }
        let asked = Asked {
            session_pids: asked
                .session_pids
                .get(..MAX_SESSION_PIDS)
                .unwrap_or(asked.session_pids),
            ..asked
        };
        self.keep_only_what_belongs_to(asked);
        if let Some((at, read)) = &self.last
            && now.saturating_duration_since(*at) < SAMPLE_GAP
        {
            return Some(read.clone());
        }
        let read = match sample(
            source,
            worktrees,
            asked,
            self.previous.as_ref(),
            &mut self.offers,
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

    /// Another repository drops everything; other sessions drop the last answer alone, since the
    /// CPU totals and the offers name processes and not the ask.
    fn keep_only_what_belongs_to(&mut self, asked: Asked<'_>) {
        let asked_for = AskedFor {
            root: asked.root.to_path_buf(),
            session_pids: asked.session_pids.iter().copied().collect(),
        };
        if self.asked_for.as_ref() == Some(&asked_for) {
            return;
        }
        if self
            .asked_for
            .as_ref()
            .is_some_and(|earlier| earlier.root != asked_for.root)
        {
            self.forget();
        }
        self.last = None;
        self.asked_for = Some(asked_for);
    }

    fn switch(&mut self, on: bool) {
        self.off = !on;
        if self.off {
            self.forget();
        }
    }

    fn forget(&mut self) {
        self.asked_for = None;
        self.previous = None;
        self.last = None;
        self.offers.clear();
    }
}

/// What offer `id` was made from; `None` when `root` was not offered it or it is gone.
pub(crate) fn offered(root: &Path, id: u64) -> Option<StopTarget> {
    let guard = SAMPLER.lock().ok()?;
    guard.as_ref()?.offers.find(root, id, Instant::now())
}

#[cfg(target_os = "macos")]
static LEASE: Lease = Lease::new(KEPT_AFTER_LAST_ASK, forget);

/// Drops the samples and the offers.
fn forget() {
    if let Ok(mut guard) = SAMPLER.lock()
        && let Some(sampler) = guard.as_mut()
    {
        sampler.forget();
    }
}

/// `Sampler::answer` on this Mac; `None` also while another sample runs.
#[cfg(target_os = "macos")]
pub(crate) fn load_read(worktrees: &[(PathBuf, String)], asked: Asked<'_>) -> Option<LoadAnswer> {
    leased_read(&LEASE, &mut source::MacSource, worktrees, asked)
}

/// Renews `lease` before the sample, so it does not end during one, and after it, so what the sample
/// left counts its whole time.
#[cfg(target_os = "macos")]
fn leased_read(
    lease: &'static Lease,
    source: &mut impl LoadSource,
    worktrees: &[(PathBuf, String)],
    asked: Asked<'_>,
) -> Option<LoadAnswer> {
    lease.renew();
    let epoch_seconds = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |since| since.as_secs() as i64);
    let read = SAMPLER
        .try_lock()
        .ok()?
        .get_or_insert_with(Sampler::default)
        .answer(source, worktrees, asked, Instant::now(), epoch_seconds);
    lease.renew();
    read.map(|read| LoadAnswer::Read(Box::new(read)))
}

/// What a load ask on this system answers before any is made: whether it has a source at all.
pub(crate) const fn source_reading() -> Reading {
    if cfg!(target_os = "macos") {
        Reading::Known
    } else {
        Reading::NO_SOURCE
    }
}

/// Load is read on macOS alone.
#[cfg(not(target_os = "macos"))]
#[expect(
    clippy::unnecessary_wraps,
    reason = "macOS answers None while switched off or busy; one signature"
)]
pub(crate) fn load_read(_worktrees: &[(PathBuf, String)], _asked: Asked<'_>) -> Option<LoadAnswer> {
    Some(LoadAnswer::NoSource)
}

/// Load is read now or not; "on" again changes nothing. Off waits out a sample in flight and drops
/// every sample and offer held.
pub(crate) fn set_reading(on: bool) {
    let Ok(mut guard) = SAMPLER.lock() else {
        return;
    };
    guard.get_or_insert_with(Sampler::default).switch(on);
}

#[cfg(test)]
pub(crate) fn holds_a_sample() -> bool {
    SAMPLER.lock().is_ok_and(|guard| {
        guard
            .as_ref()
            .is_some_and(|sampler| sampler.previous.is_some() || sampler.last.is_some())
    })
}
