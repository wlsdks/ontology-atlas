//! A computer whose processes a test writes down.

use std::path::PathBuf;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use crate::process_key::ProcessKey;
use crate::processes::{Listed, ProcessRecord, Processes, Unlisted};

/// One process as a test writes it. One named `login` was started by the person, whoever runs it.
#[derive(Debug, Clone)]
pub struct Scripted {
    pub record: ProcessRecord,
    pub executable: Option<PathBuf>,
    pub working_folder: Option<PathBuf>,
}

/// It answers the case table of [`Processes`] as [`KernelProcesses`](crate::processes::KernelProcesses)
/// does (`tests/one_table_for_both_sources.rs`). A clone is the same computer, so a test changes
/// what runs, and counts the listings, beside the reader that holds the other.
#[derive(Debug, Clone)]
pub struct ScriptedProcesses(Arc<Mutex<Script>>);

#[derive(Debug)]
struct Script {
    own_uid: u32,
    answer: Result<Vec<Scripted>, Unlisted>,
    gone: Vec<u32>,
    listings: usize,
    panics: bool,
    is_atlas_hidden: bool,
}

impl ScriptedProcesses {
    /// The number of Atlas itself, which every list holds until [`Self::hide_atlas`].
    const ATLAS: u32 = 999_999;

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
            listings: 0,
            panics: false,
            is_atlas_hidden: false,
        })))
    }

    pub fn start(&self, process: Scripted) {
        if let Ok(rows) = &mut self.script().answer {
            rows.push(process);
        }
    }

    /// `process` ends after it was listed and before anything more is read of it.
    pub fn end_after_the_list(&self, process: ProcessKey) {
        self.script().gone.push(process.pid());
    }

    pub fn refuse(&self) {
        self.script().answer = Err(Unlisted::Refused);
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
        self.script().listings
    }

    fn script(&self) -> MutexGuard<'_, Script> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

impl Script {
    fn listed(&mut self) -> Result<&[Scripted], Unlisted> {
        self.listings += 1;
        assert!(!std::mem::take(&mut self.panics), "a planted panic");
        self.answer.as_deref().map_err(|why| *why)
    }

    fn still_running(&self, pid: u32) -> Option<&Scripted> {
        let rows = self.answer.as_ref().ok()?;
        rows.iter()
            .find(|row| row.record.key.pid() == pid && !self.gone.contains(&pid))
    }
}

impl Processes for ScriptedProcesses {
    fn own(&self) -> Result<Listed<ProcessRecord>, Unlisted> {
        let mut script = self.script();
        let person = script.own_uid;
        let atlas = (!script.is_atlas_hidden).then(|| ProcessRecord {
            key: ProcessKey::fixture(Self::ATLAS),
            parent: 1,
            uid: person,
            name: "ontology-atlas".into(),
        });
        let records = script.listed()?.iter().map(|row| &row.record);
        let own = records.filter(|record| record.uid == person).cloned();
        Listed::own(own.chain(atlas).collect(), Self::ATLAS)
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
        self.script().still_running(pid)?.executable.clone()
    }

    fn working_folder(&self, pid: u32) -> Option<PathBuf> {
        self.script().still_running(pid)?.working_folder.clone()
    }

    fn login_parent(&self, pid: u32) -> Option<u32> {
        let script = self.script();
        let record = &script.still_running(pid)?.record;
        (record.name == "login").then_some(record.parent)
    }
}
