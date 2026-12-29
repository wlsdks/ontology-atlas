//! A computer whose processes, and what they use, a test writes down.

use std::collections::HashMap;
use std::fmt;
use std::path::{Path, PathBuf};
use std::sync::mpsc::{Receiver, Sender, channel};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use crate::process_key::ProcessKey;
use crate::processes::{Listed, ProcessRecord, Processes, SessionTerminal, Unlisted};
use crate::resources::{
    ComputerUse, CpuTicks, Memory, ProgramArguments, Resources, Unmeasured, Usage,
};

/// One process as a test writes it. One named `login` was started by the person, whoever runs it.
#[derive(Debug, Clone)]
pub struct Scripted {
    pub record: ProcessRecord,
    pub executable: Option<PathBuf>,
    pub working_folder: Option<PathBuf>,
}

/// What one process uses, as a test writes it. One nothing is written of uses nothing anyone can read.
#[derive(Debug, Clone, Default)]
pub struct ScriptedUse {
    pub usage: Option<Usage>,
    pub ports: Option<Vec<u16>>,
    /// Its own name first, as a shell hands them over; none is a system that refuses them.
    pub arguments: Vec<String>,
}

/// How often each kind was read, and of which processes where that is what a test asks.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Reads {
    pub listings: usize,
    pub usages: usize,
    pub ports: usize,
    pub computers: usize,
    /// The process of each read, in order.
    pub programs: Vec<u32>,
    pub apps: Vec<PathBuf>,
    pub folders: Vec<u32>,
    pub arguments: Vec<u32>,
}

/// It answers the case table of [`Processes`] and [`Resources`] as
/// [`KernelProcesses`](crate::processes::KernelProcesses) does (`tests/one_table_for_both_sources.rs`). A clone is the same computer, so a test changes
/// what runs, and counts the listings, beside the reader that holds the other.
#[derive(Debug, Clone)]
pub struct ScriptedProcesses(Arc<Mutex<Script>>);

#[derive(Debug)]
struct Script {
    own_uid: u32,
    answer: Result<Vec<Scripted>, Unlisted>,
    gone: Vec<ProcessKey>,
    uncollected: Vec<ProcessKey>,
    session_leaders: Vec<u32>,
    copies_of_their_parent: Vec<u32>,
    uses: HashMap<u32, ScriptedUse>,
    apps: HashMap<PathBuf, String>,
    terminals: Vec<(u32, u32)>,
    computer: Result<ComputerUse, Unmeasured>,
    /// The next read of the computer waits for it.
    held: Option<Receiver<()>>,
    reads: Reads,
    panics: bool,
    is_atlas_hidden: bool,
    before_listing: Option<BeforeListing>,
}

/// Told the number of each listing, from 1, before it is made.
struct BeforeListing(Change);

type Change = Box<dyn FnMut(&ScriptedProcesses, usize) + Send>;

impl fmt::Debug for BeforeListing {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("BeforeListing")
    }
}

impl ScriptedProcesses {
    /// The number of Atlas itself, which every list holds until [`Self::hide_atlas`].
    pub const ATLAS: u32 = 999_999;
    /// A computer at rest, for a test of something else.
    const AT_REST: ComputerUse = ComputerUse {
        memory: Memory {
            used_bytes: 1 << 30,
            total_bytes: 1 << 34,
            pressure: None,
        },
        cpu: CpuTicks {
            busy: [0; 3],
            idle: 0,
            core_count: 8,
        },
        gpu_percent: None,
        load_average: None,
    };

    /// `processes` beside Atlas itself.
    pub fn running(own_uid: u32, processes: Vec<Scripted>) -> Self {
        Self::answering(own_uid, Ok(processes))
    }

    pub fn unlisted(why: Unlisted) -> Self {
        Self::answering(0, Err(why))
    }

    fn answering(own_uid: u32, answer: Result<Vec<Scripted>, Unlisted>) -> Self {
        Self(Arc::new(Mutex::new(Script {
            own_uid,
            answer,
            gone: Vec::new(),
            uncollected: Vec::new(),
            session_leaders: Vec::new(),
            copies_of_their_parent: Vec::new(),
            uses: HashMap::new(),
            apps: HashMap::new(),
            terminals: Vec::new(),
            computer: Ok(Self::AT_REST),
            held: None,
            reads: Reads::default(),
            panics: false,
            is_atlas_hidden: false,
            before_listing: None,
        })))
    }

    /// The app packed in the folder `app` calls itself `identifier`.
    pub fn has_app(&self, app: &Path, identifier: &str) {
        self.script().apps.insert(app.into(), identifier.into());
    }

    pub fn start(&self, process: Scripted) {
        if let Ok(rows) = &mut self.script().answer {
            rows.push(process);
        }
    }

    /// `process` ends after it was listed and before anything more is read of it.
    pub fn end_after_the_list(&self, process: ProcessKey) {
        self.script().gone.push(process);
    }

    /// `process` ends and its parent has not waited for it.
    pub fn exit_uncollected(&self, process: ProcessKey) {
        self.script().uncollected.push(process);
    }

    /// `pid` started a session of its own.
    pub fn starts_a_session(&self, pid: u32) {
        self.script().session_leaders.push(pid);
    }

    /// `pid` was forked and has started no program yet.
    pub fn copies_its_parent(&self, pid: u32) {
        self.script().copies_of_their_parent.push(pid);
    }

    pub fn becomes_a_program(&self, pid: u32) {
        let mut script = self.script();
        script.copies_of_their_parent.retain(|copy| *copy != pid);
    }

    pub fn end(&self, process: ProcessKey) {
        if let Ok(rows) = &mut self.script().answer {
            rows.retain(|row| row.record.key != process);
        }
    }

    pub fn refuse(&self) {
        self.script().answer = Err(Unlisted::Refused);
    }

    /// The computer runs `answer` from now on, or tells why it lists nothing.
    pub fn becomes(&self, answer: Result<Vec<Scripted>, Unlisted>) {
        self.script().answer = answer;
    }

    /// The terminal of `pid` is `device`.
    pub fn runs_on(&self, pid: u32, device: u32) {
        self.script().terminals.push((pid, device));
    }

    pub fn uses(&self, pid: u32, what: ScriptedUse) {
        self.script().uses.insert(pid, what);
    }

    pub fn uses_as_a_whole(&self, computer: Result<ComputerUse, Unmeasured>) {
        self.script().computer = computer;
    }

    /// The next read of the computer as a whole hangs until the sender goes.
    pub fn hold_the_computer(&self) -> Sender<()> {
        let (ends, held) = channel();
        self.script().held = Some(held);
        ends
    }

    /// `change` runs before each listing, told its number from 1, and may change this computer.
    pub fn before_each_listing(&self, change: impl FnMut(&Self, usize) + Send + 'static) {
        self.script().before_listing = Some(BeforeListing(Box::new(change)));
    }

    /// The system leaves Atlas itself out of its list.
    pub fn hide_atlas(&self) {
        self.script().is_atlas_hidden = true;
    }

    /// The next listing panics, and the one after it does not.
    pub fn panic_once(&self) {
        self.script().panics = true;
    }

    /// How often the processes were listed.
    pub fn listings(&self) -> usize {
        self.script().reads.listings
    }

    pub fn reads(&self) -> Reads {
        self.script().reads.clone()
    }

    fn script(&self) -> MutexGuard<'_, Script> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

impl Script {
    fn listed(&mut self) -> Result<&[Scripted], Unlisted> {
        self.reads.listings += 1;
        assert!(!std::mem::take(&mut self.panics), "a planted panic");
        self.answer.as_deref().map_err(|why| *why)
    }

    fn still_running(&self, pid: u32) -> Option<&Scripted> {
        let rows = self.answer.as_ref().ok()?;
        rows.iter().find(|row| {
            let key = row.record.key;
            key.pid() == pid && !self.gone.contains(&key) && !self.uncollected.contains(&key)
        })
    }

    fn use_of(&self, pid: u32) -> Option<&ScriptedUse> {
        self.still_running(pid)?;
        self.uses.get(&pid)
    }
}

impl Processes for ScriptedProcesses {
    fn atlas(&self) -> u32 {
        Self::ATLAS
    }

    fn own(&self) -> Result<Listed<ProcessRecord>, Unlisted> {
        let change = self.script().before_listing.take();
        if let Some(BeforeListing(mut change)) = change {
            change(self, self.listings() + 1);
            self.script().before_listing = Some(BeforeListing(change));
        }
        let mut script = self.script();
        let person = script.own_uid;
        let uncollected = script.uncollected.clone();
        let is_atlas_hidden = script.is_atlas_hidden;
        let records = script.listed()?.iter().map(|row| &row.record);
        let mut own: Vec<ProcessRecord> = records
            .filter(|record| record.uid == person && !uncollected.contains(&record.key))
            .cloned()
            .collect();
        let is_written = own.iter().any(|record| record.key.pid() == Self::ATLAS);
        if !is_written && !is_atlas_hidden {
            own.push(ProcessRecord {
                key: ProcessKey::fixture(Self::ATLAS),
                parent: 1,
                uid: person,
                name: "ontology-atlas".into(),
            });
        }
        Listed::own(own, Self::ATLAS)
    }

    fn programs(&self) -> Result<Listed<PathBuf>, Unlisted> {
        let mut script = self.script();
        script.listed()?;
        let rows = script.answer.as_ref().map_err(|why| *why)?;
        let running = rows
            .iter()
            .filter_map(|row| script.still_running(row.record.key.pid()));
        let programs = running.filter_map(|row| row.executable.clone());
        Ok(Listed::new(programs.collect()))
    }

    fn executable(&self, pid: u32) -> Option<PathBuf> {
        let mut script = self.script();
        script.reads.programs.push(pid);
        script.still_running(pid)?.executable.clone()
    }

    fn app_identifier(&self, app: &Path) -> Option<String> {
        let mut script = self.script();
        script.reads.apps.push(app.into());
        script.apps.get(app).cloned()
    }

    fn working_folder(&self, pid: u32) -> Option<PathBuf> {
        let mut script = self.script();
        script.reads.folders.push(pid);
        script.still_running(pid)?.working_folder.clone()
    }

    fn login_parent(&self, pid: u32) -> Option<u32> {
        let script = self.script();
        let record = &script.still_running(pid)?.record;
        (record.name == "login").then_some(record.parent)
    }

    fn on_terminal(&self, terminal: SessionTerminal) -> Vec<u32> {
        let script = self.script();
        let on = script
            .terminals
            .iter()
            .filter(|(_, on)| *on == terminal.device);
        on.map(|(pid, _)| *pid).collect()
    }

    fn leads_session(&self, pid: u32) -> bool {
        let script = self.script();
        script.still_running(pid).is_some() && script.session_leaders.contains(&pid)
    }

    fn is_copy_of_its_parent(&self, pid: u32) -> bool {
        self.script().copies_of_their_parent.contains(&pid)
    }

    fn is_there(&self, process: ProcessKey) -> bool {
        let script = self.script();
        process == ProcessKey::fixture(Self::ATLAS)
            || (!script.gone.contains(&process)
                && script
                    .answer
                    .iter()
                    .flatten()
                    .any(|row| row.record.key == process))
    }
}

impl Resources for ScriptedProcesses {
    fn usage(&self, pid: u32) -> Option<Usage> {
        let mut script = self.script();
        script.reads.usages += 1;
        let waits = |key: &ProcessKey| key.pid() == pid && !script.gone.contains(key);
        if script.uncollected.iter().any(waits) {
            let last = script.uses.get(&pid)?.usage?;
            return Some(Usage {
                memory_bytes: 0,
                ..last
            });
        }
        script.use_of(pid)?.usage
    }

    fn listening_ports(&self, pid: u32) -> Option<Vec<u16>> {
        let mut script = self.script();
        script.reads.ports += 1;
        let mut ports = script.use_of(pid)?.ports.clone()?;
        ports.sort_unstable();
        ports.dedup();
        Some(ports)
    }

    fn computer(&self) -> Result<ComputerUse, Unmeasured> {
        let held = self.script().held.take();
        if let Some(held) = held {
            // Its sender only goes; it never sends.
            let _ = held.recv();
        }
        let mut script = self.script();
        script.reads.computers += 1;
        script.computer
    }
}

impl ProgramArguments for ScriptedProcesses {
    /// Written as macOS writes it: the count, the path, filling to a multiple of eight, the
    /// arguments and an environment.
    fn arguments(&self, pid: u32, block: &mut [u8]) -> Option<usize> {
        let mut script = self.script();
        script.reads.arguments.push(pid);
        let words = &script.use_of(pid)?.arguments;
        let program = script.still_running(pid)?.executable.as_ref()?;
        let mut strings = program.to_str()?.as_bytes().to_vec();
        strings.resize((strings.len() + 1).next_multiple_of(8), 0);
        for word in words.iter().map(String::as_str).chain(["KEY=scripted"]) {
            strings.extend(word.bytes().chain([0]));
        }
        let count = i32::try_from(words.len()).ok().filter(|count| *count > 0)?;
        let written = [&count.to_ne_bytes(), strings.as_slice()].concat();
        block.get_mut(..written.len())?.copy_from_slice(&written);
        (written.len() < block.len()).then_some(written.len())
    }
}
