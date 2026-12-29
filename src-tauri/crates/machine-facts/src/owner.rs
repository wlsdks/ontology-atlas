use std::ops::Deref;
use std::sync::Arc;
use std::time::Duration;

use actor_kit::{Known, Lane, Pace};
use atlas_contract::{Late, Why};
use machine_calls::processes::{KernelProcesses, Processes};
use machine_calls::resources::{ProgramArguments, Resources};
use tokio::runtime::Handle;
use tokio::sync::watch;
use tokio::time::timeout;

use crate::limits::{
    FIRST_REST, LOAD_READ_DEADLINE, LOAD_SHARED_FOR, LONGEST_REST, READ_DEADLINE, SHARED_FOR,
    TABLE_KEPT_FOR, UNRATED_SHARED_FOR,
};
use crate::listing::ProcessFacts;
use crate::load::{Load, LoadOf, Runtime, ScriptName, TellsGitWatcher};
use crate::process_table::{ProcessTable, TableOf};

#[cfg(test)]
mod tests;

/// The one owner of what Atlas knows of this computer. A clone asks the same owner.
#[derive(Clone)]
pub struct MachineFacts {
    processes: Arc<Lane<ProcessTable>>,
    load: Arc<LoadSwitch>,
    arguments: Arc<dyn ProgramArguments + Send + Sync>,
    script_name: ScriptName,
}

/// Who looks at load. Each switches it on and off for itself, and all share one reading.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LoadReader {
    Work,
    MenuBarPanel,
}

/// Which of them look now.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
struct Looking {
    work: bool,
    menu_bar_panel: bool,
}

impl Looking {
    const fn of(&mut self, reader: LoadReader) -> &mut bool {
        match reader {
            LoadReader::Work => &mut self.work,
            LoadReader::MenuBarPanel => &mut self.menu_bar_panel,
        }
    }

    const fn is_anybody(self) -> bool {
        self.work || self.menu_bar_panel
    }
}

/// Load is measured only while somebody has it switched on: until then there is no lane to ask.
struct LoadSwitch {
    measuring: watch::Sender<Measuring>,
    start: Box<dyn Fn() -> (Lane<Load>, watch::Receiver<()>) + Send + Sync>,
}

struct Measuring {
    looking: Looking,
    /// Started by an ask while on, and not before the last one is gone: a read that hangs keeps its
    /// thread through off and on, and another lane's would take one more.
    lane: Option<Arc<Lane<Load>>>,
    /// Closes once the last lane is gone, with its source and every reading it held.
    gone: watch::Receiver<()>,
}

/// A reading of load. While one is held, switching load off waits.
pub struct HeldLoad {
    load: Arc<Load>,
    _lane: Arc<Lane<Load>>,
}

impl Deref for HeldLoad {
    type Target = Load;

    fn deref(&self) -> &Load {
        &self.load
    }
}

impl MachineFacts {
    pub fn of_this_computer(on: &Handle, script_name: ScriptName) -> Self {
        Self::of(on, KernelProcesses, script_name)
    }

    /// The facts of the computer `source` tells of.
    pub fn of<C>(on: &Handle, source: C, script_name: ScriptName) -> Self
    where
        C: Processes + Resources + ProgramArguments + Clone + Send + Sync + 'static,
    {
        let pace = Pace {
            shared_for: SHARED_FOR,
            deadline: READ_DEADLINE,
            first_rest: FIRST_REST,
            longest_rest: LONGEST_REST,
            kept_for: TABLE_KEPT_FOR,
        };
        let table_source = source.clone();
        let processes = Lane::start(on, pace, move || TableOf(table_source.clone()));
        let processes = Arc::new(processes);
        let arguments = Arc::new(source.clone());
        let start = {
            let (on, processes) = (on.clone(), Arc::clone(&processes));
            move || load_lane(&on, &processes, &source, script_name)
        };
        Self {
            processes,
            arguments,
            script_name,
            load: Arc::new(LoadSwitch {
                measuring: watch::Sender::new(Measuring {
                    looking: Looking::default(),
                    lane: None,
                    gone: watch::channel(()).1,
                }),
                start: Box::new(start),
            }),
        }
    }

    /// The processes that run, waited for no longer than `limit`.
    pub async fn processes(&self, limit: Duration) -> Known<Arc<ProcessTable>> {
        self.processes.ask(limit).await
    }

    /// The same by a listing that began after this ask, for whoever acts on it.
    pub async fn processes_anew(&self, limit: Duration) -> Known<Arc<ProcessTable>> {
        self.processes.ask_anew(limit).await
    }

    /// The name of the script that `program` runs. `None` where it runs none, or has ended since.
    pub fn script_of(&self, program: &ProcessFacts) -> Option<String> {
        let runtime = Runtime::named(&program.name)?;
        (self.script_name)(runtime, &mut |block| {
            self.arguments.arguments(program.pid, block)
        })
    }

    /// Whether `program` is the file watcher of Git, as `tells` says. Of any program but Git nothing is read.
    pub fn is_git_watcher(&self, program: &ProcessFacts, tells: TellsGitWatcher) -> bool {
        program.name == "git" && tells(&mut |block| self.arguments.arguments(program.pid, block))
    }

    /// What this computer spends, waited for no longer than `limit`; `None` until `reader` switched
    /// load on and while it has it off. Late while a read from before it was off still hangs.
    pub async fn load(&self, reader: LoadReader, limit: Duration) -> Option<Known<HeldLoad>> {
        let Ok(lane) = self.load.lane(reader)? else {
            return Some(Known::Unknown(Why::Late));
        };
        let mut load = lane.ask(limit).await;
        let lacks_rates = |load: &Load| !load.has_rates && load.is_older_than(UNRATED_SHARED_FOR);
        if matches!(&load, Known::Yes(load) if lacks_rates(load)) {
            load = lane.ask_anew(limit).await;
        }
        Some(load.map(|load| HeldLoad { load, _lane: lane }))
    }

    /// The same by a reading that began after this ask, for whoever cannot wait until the last one
    /// is too old to share.
    pub async fn load_anew(&self, reader: LoadReader, limit: Duration) -> Option<Known<HeldLoad>> {
        let Ok(lane) = self.load.lane(reader)? else {
            return Some(Known::Unknown(Why::Late));
        };
        let load = lane.ask_anew(limit).await;
        Some(load.map(|load| HeldLoad { load, _lane: lane }))
    }

    /// "On" again changes nothing, nor does "off" while another reader looks. The last off ends once a reading in flight did and each one told was let
    /// go. It does not wait for a reading that hangs, which nobody is told and which goes when it
    /// returns.
    pub async fn switch_load(&self, reader: LoadReader, on: bool) {
        let mut ended = None;
        self.load.measuring.send_modify(|measuring| {
            *measuring.looking.of(reader) = on;
            if !measuring.looking.is_anybody() {
                ended = measuring.lane.take().zip(Some(measuring.gone.clone()));
            }
        });
        if let Some((lane, mut gone)) = ended {
            drop(lane);
            // Nothing is ever sent: a change is the end.
            let _ = timeout(LOAD_READ_DEADLINE, gone.changed()).await;
        }
    }
}

impl LoadSwitch {
    /// The lane to ask, `None` while `reader` has load off.
    fn lane(&self, reader: LoadReader) -> Option<Result<Arc<Lane<Load>>, Late>> {
        let mut lane = None;
        self.measuring.send_modify(|measuring| {
            if !*measuring.looking.of(reader) {
                return;
            }
            if measuring.lane.is_none() && measuring.is_last_gone() {
                let (started, gone) = (self.start)();
                (measuring.lane, measuring.gone) = (Some(Arc::new(started)), gone);
            }
            lane = Some(measuring.lane.clone().ok_or(Late));
        });
        lane
    }
}

impl Measuring {
    fn is_last_gone(&self) -> bool {
        self.gone.has_changed().is_err()
    }
}

/// A lane of load, and what closes once it is gone.
fn load_lane<C>(
    on: &Handle,
    processes: &Arc<Lane<ProcessTable>>,
    computer: &C,
    script_name: ScriptName,
) -> (Lane<Load>, watch::Receiver<()>)
where
    C: Processes + Resources + ProgramArguments + Clone + Send + 'static,
{
    let pace = Pace {
        shared_for: LOAD_SHARED_FOR,
        deadline: LOAD_READ_DEADLINE,
        first_rest: FIRST_REST,
        longest_rest: LONGEST_REST,
        kept_for: TABLE_KEPT_FOR,
    };
    let (held_by_the_lane, gone) = watch::channel(());
    let (computer, processes) = (computer.clone(), Arc::clone(processes));
    let lane = Lane::start(on, pace, move || {
        let _ = &held_by_the_lane;
        LoadOf {
            processes: Arc::clone(&processes),
            computer: computer.clone(),
            script_name,
        }
    });
    (lane, gone)
}
