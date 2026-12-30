//! What this computer spends, process by process: its CPU, memory and the TCP ports it listens on,
//! and the computer as a whole. It knows no repository, worktree or page.
//!
//! One reading takes the owner's table of processes. Of each process it reads the usage and the
//! ports, and the program file of one outside every agent or listening, which only its name and maker
//! outlive. Of a program that listens it reads the working folder, and of the one it runs for; and of
//! a Node.js or Python program the name of its script. A folder and a script are read once in a
//! process's life, and the identifier of an app once while it runs. No other argument is looked at, and open files are never read.

mod once_per_life;
mod program;
mod spent;
#[cfg(test)]
mod tests;

use std::cell::LazyCell;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use actor_kit::{Earlier, Known, Lane, Moment, Source};
use atlas_contract::Why;
use machine_calls::process_key::ProcessKey;
use machine_calls::processes::Processes;
use machine_calls::resources::{
    ComputerUse, CpuTicks, ProgramArguments, Resources, Unmeasured, Usage,
};

use crate::limits::{RATE_LAPSE, READ_DEADLINE};
use crate::listing::{Listing, ProcessFacts, self_and_ancestors};
use crate::process_table::ProcessTable;
use once_per_life::OncePerLife;
use program::{AppIdentifiers, Apps};
pub use program::{Program, Runtime};
use spent::{Since, Spent, Totals};

/// Tells the file name of the script a program runs, or that it has none to tell. It gets the
/// program's arguments by handing over a block to be filled, and erases that block: only the name
/// outlives the call.
pub type ScriptName = fn(Runtime, &mut dyn FnMut(&mut [u8]) -> Option<usize>) -> Option<String>;

/// Tells whether a program is the file watcher of Git. It gets the arguments as [`ScriptName`] does, and only
/// the answer outlives the call.
pub type TellsGitWatcher = fn(&mut dyn FnMut(&mut [u8]) -> Option<usize>) -> bool;

/// What the person's processes, and the computer, spent at one moment.
pub struct Load {
    /// The listing the figures are of.
    pub table: Arc<ProcessTable>,
    /// Atlas's own pid.
    pub atlas: u32,
    /// Those of `table` that were still there, the oldest first.
    pub processes: Vec<ProcessLoad>,
    pub computer: ComputerUse,
    /// The cores the whole computer kept busy; `None` as for [`ProcessLoad::cores`].
    pub busy_cores: Option<f64>,
    /// Whether a reading close enough before this one makes its rates.
    pub has_rates: bool,
    began: Moment,
    apps: AppIdentifiers,
    folders: OncePerLife<PathBuf>,
    scripts: OncePerLife<String>,
    spent: Totals,
}

/// What one process spends.
pub struct ProcessLoad {
    pub pid: u32,
    /// `None` when it ended since the listing.
    pub memory_bytes: Option<u64>,
    /// The cores it kept busy since the reading before, with those of its children that ended;
    /// `None` without one, or after a pause long enough to make a rate meaningless.
    pub cores: Option<f64>,
    /// The TCP ports it listens on, ascending; `None` when the system did not tell them.
    pub ports: Option<Vec<u16>>,
    /// Of one outside every agent, and of one that listens.
    pub program: Option<Program>,
}

impl Load {
    /// The working folder of a program that listens, or of the one it runs for, as it was when that
    /// was first seen.
    pub fn folder(&self, pid: u32) -> Option<&Path> {
        self.folders.get(self.key_of(pid)?).map(PathBuf::as_path)
    }

    /// The script a Node.js or Python program that listens was started with.
    pub fn script(&self, pid: u32) -> Option<&str> {
        self.scripts.get(self.key_of(pid)?).map(String::as_str)
    }

    /// Where an app lies that a program of this reading belongs to, by the identifier [`Program::app`]
    /// told; `None` for any other app of this computer.
    pub fn app_folder(&self, identifier: &str) -> Option<&Path> {
        self.apps.folder(identifier)
    }

    /// When the reading began: no other one has the same moment.
    pub const fn began(&self) -> Moment {
        self.began
    }

    /// Whether it began at least `age` ago.
    pub(crate) fn is_older_than(&self, age: Duration) -> bool {
        self.began.is_older_than(age)
    }

    fn key_of(&self, pid: u32) -> Option<ProcessKey> {
        Some(self.table.listing.births.get(&pid)?.key)
    }

    /// What `computer` spends, of the processes in `table`, with rates since `earlier`. The oldest
    /// process is read first, so a child that ends meanwhile is not in its parent's count while its
    /// own is still read. O(processes × chain length + listeners²).
    fn read<C: Processes + Resources + ProgramArguments>(
        table: Arc<ProcessTable>,
        computer: &C,
        script_name: ScriptName,
        earlier: Option<Earlier<'_, Self>>,
    ) -> Result<Self, Why> {
        let began = Moment::now();
        let listing = &table.listing;
        let last = earlier.map(|earlier| earlier.reading);
        let rated = earlier.filter(|earlier| earlier.ago <= RATE_LAPSE);
        let since = rated.map(|Earlier { reading, ago }| {
            Since::of(&reading.spent, &reading.table.listing, ago, |key| {
                computer.is_there(key)
            })
        });

        let listed = oldest_first(listing, |key| computer.is_there(key));
        let used: Vec<Option<Usage>> = listed
            .iter()
            .map(|one| computer.usage(one.fact.pid))
            .collect();

        let chains = Chains {
            by_pid: listing.by_pid(),
            atlas: computer.atlas(),
        };
        let running_apps = || computer.running_apps();
        let mut apps = Apps {
            read: AppIdentifiers::default(),
            earlier: last.map(|last| &last.apps),
            running: LazyCell::new(&running_apps),
        };
        let processes: Vec<ProcessLoad> = listed
            .iter()
            .zip(&used)
            .map(|(one, usage)| {
                let pid = one.fact.pid;
                let ports = computer.listening_ports(pid);
                let listens = ports.as_ref().is_some_and(|ports| !ports.is_empty());
                let program = (listens || !chains.is_under_an_agent(one.fact)).then(|| {
                    let file = computer.executable(pid);
                    let is_new = last.is_none_or(|last| last.key_of(pid) != Some(one.key));
                    Program::of(one.fact, file.as_deref(), is_new, &mut apps)
                });
                let rate = since.as_ref().zip(*usage);
                ProcessLoad {
                    pid,
                    memory_bytes: usage.map(|usage| usage.memory_bytes),
                    cores: rate.map(|(since, usage)| since.cores(one.key, usage)),
                    ports,
                    program,
                }
            })
            .collect();
        let apps = apps.read;

        let servers = servers(&listed, &processes, &chains);
        let folders = OncePerLife::of(
            servers.iter().flat_map(|server| {
                let its_own = (!server.is_the_systems_own()).then_some(server.listed.key);
                let of_whom_it_runs_for = server
                    .runs_for
                    .iter()
                    .filter_map(|above| Some(listing.births.get(above)?.key));
                its_own.into_iter().chain(of_whom_it_runs_for)
            }),
            last.map(|last| &last.folders),
            |pid| {
                let in_the_table = chains.by_pid.get(&pid)?.folder.clone();
                in_the_table.or_else(|| computer.working_folder(pid))
            },
        );
        let scripts = OncePerLife::of(
            servers
                .iter()
                .filter(|server| server.runs_a_script(chains.atlas))
                .map(|server| server.listed.key),
            last.map(|last| &last.scripts),
            |pid| {
                let runtime = Runtime::named(&chains.by_pid.get(&pid)?.name)?;
                script_name(runtime, &mut |block| computer.arguments(pid, block))
            },
        );
        drop(servers);

        let has_rates = since.is_some();
        let spent = Totals::after(since, spent_by_each(&listed, &used));
        let as_a_whole = computer.computer().map_err(why_unmeasured)?;
        Ok(Self {
            processes,
            computer: as_a_whole,
            busy_cores: rated
                .and_then(|earlier| busy_cores(as_a_whole.cpu, earlier.reading.computer.cpu)),
            has_rates,
            began,
            apps,
            folders,
            scripts,
            spent,
            atlas: chains.atlas,
            table,
        })
    }

    /// One reading of a table a test writes, without a lane.
    #[cfg(any(test, feature = "test-hooks"))]
    pub fn read_once<C: Processes + Resources + ProgramArguments>(
        table: ProcessTable,
        computer: &C,
        script_name: ScriptName,
        earlier: Option<(&Self, Duration)>,
    ) -> Result<Self, Why> {
        let earlier = earlier.map(|(reading, ago)| Earlier { reading, ago });
        Self::read(Arc::new(table), computer, script_name, earlier)
    }
}

struct Listed<'a> {
    key: ProcessKey,
    fact: &'a ProcessFacts,
}

fn spent_by_each<'l>(
    listed: &'l [Listed<'_>],
    used: &'l [Option<Usage>],
) -> impl Iterator<Item = (ProcessKey, Spent)> {
    listed.iter().zip(used).filter_map(|(one, usage)| {
        let parent = one.fact.parent;
        let usage = (*usage)?;
        Some((one.key, Spent { parent, usage }))
    })
}

fn oldest_first(listing: &Listing, is_there: impl Fn(ProcessKey) -> bool) -> Vec<Listed<'_>> {
    let mut listed: Vec<Listed<'_>> = listing
        .processes
        .iter()
        .filter_map(|fact| {
            let key = listing.births.get(&fact.pid)?.key;
            is_there(key).then_some(Listed { key, fact })
        })
        .collect();
    listed.sort_by_key(|one| (one.fact.started_at, one.fact.pid));
    listed
}

struct Chains<'a> {
    by_pid: HashMap<u32, &'a ProcessFacts>,
    atlas: u32,
}

impl Chains<'_> {
    fn is_under_an_agent(&self, process: &ProcessFacts) -> bool {
        self_and_ancestors(process, &self.by_pid).any(|above| above.tool.is_some())
    }

    /// The agent programs, and the program Atlas started, that `process` runs for: itself and those
    /// above it, nearest first. Atlas runs each of its conversations as one such program.
    fn runs_for(&self, process: &ProcessFacts) -> Vec<u32> {
        self_and_ancestors(process, &self.by_pid)
            .filter(|above| above.tool.is_some() || above.parent == self.atlas)
            .map(|above| above.pid)
            .collect()
    }
}

/// A process that listens on a port no process above it, run for the same program, listens on.
struct Server<'a> {
    listed: &'a Listed<'a>,
    program: Option<&'a Program>,
    runs_for: Vec<u32>,
}

impl Server<'_> {
    fn is_the_systems_own(&self) -> bool {
        self.runs_for.is_empty()
            && self
                .program
                .is_some_and(|program| program.is_the_systems_own)
    }

    /// The arguments an app hands its own runtime are not asked for, nor those of the program
    /// `atlas` itself started. Under an agent an app's runtime is the agent's choice.
    fn runs_a_script(&self, atlas: u32) -> bool {
        let is_an_apps_own =
            self.runs_for.is_empty() && self.program.is_some_and(|program| program.is_an_apps_own);
        Runtime::named(&self.listed.fact.name).is_some()
            && self.listed.fact.parent != atlas
            && !self.is_the_systems_own()
            && !is_an_apps_own
    }
}

/// Every server but the agent programs themselves. What is a server is ruled here and again in
/// `computer-load`, for the rows of the page (`load/ports.rs`). This rule must stay the
/// wider: a server only the other one knows would have no folder and no script.
fn servers<'a>(
    listed: &'a [Listed<'a>],
    processes: &'a [ProcessLoad],
    chains: &Chains<'_>,
) -> Vec<Server<'a>> {
    let ports: HashMap<u32, &[u16]> = processes
        .iter()
        .filter_map(|process| Some((process.pid, process.ports.as_deref()?)))
        .filter(|(_, ports)| !ports.is_empty())
        .collect();
    let is_opened_above = |port: &u16, fact: &ProcessFacts, runs_for: &[u32]| {
        self_and_ancestors(fact, &chains.by_pid)
            .skip(1)
            .filter(|above| {
                ports
                    .get(&above.pid)
                    .is_some_and(|held| held.contains(port))
            })
            .any(|above| chains.runs_for(above) == *runs_for)
    };
    listed
        .iter()
        .zip(processes)
        .filter(|(one, _)| one.fact.tool.is_none())
        .filter_map(|(one, process)| {
            let runs_for = chains.runs_for(one.fact);
            let has_its_own = ports
                .get(&process.pid)?
                .iter()
                .any(|port| !is_opened_above(port, one.fact, &runs_for));
            has_its_own.then_some(Server {
                listed: one,
                program: process.program.as_ref(),
                runs_for,
            })
        })
        .collect()
}

/// The cores busy on average from `then` to `now`. O(1).
fn busy_cores(now: CpuTicks, then: CpuTicks) -> Option<f64> {
    let busy: f64 = std::iter::zip(now.busy, then.busy)
        .map(|(now, then)| f64::from(now.wrapping_sub(then)))
        .sum();
    let all = busy + f64::from(now.idle.wrapping_sub(then.idle));
    (all > 0.0).then(|| busy / all * f64::from(now.core_count))
}

const fn why_unmeasured(why: Unmeasured) -> Why {
    match why {
        Unmeasured::NoSource => Why::NoSource,
        Unmeasured::Refused => Why::Refused,
    }
}

pub(crate) struct LoadOf<C> {
    pub(crate) processes: Arc<Lane<ProcessTable>>,
    pub(crate) computer: C,
    pub(crate) script_name: ScriptName,
}

impl<C: Processes + Resources + ProgramArguments + Send + 'static> Source for LoadOf<C> {
    type Reading = Load;
    type Needs = Arc<ProcessTable>;

    async fn needs(&mut self) -> Result<Arc<ProcessTable>, Why> {
        match self.processes.ask(READ_DEADLINE).await {
            Known::Yes(table) => Ok(table),
            Known::AsOf(_, why) | Known::Unknown(why) => Err(why),
        }
    }

    fn read(
        &mut self,
        table: Arc<ProcessTable>,
        earlier: Option<Earlier<'_, Load>>,
    ) -> Result<Load, Why> {
        Load::read(table, &self.computer, self.script_name, earlier)
    }
}
