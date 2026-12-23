//! A computer whose processes a test writes down.

use std::path::PathBuf;

use crate::process_key::ProcessKey;
use crate::processes::{Listed, ProcessRecord, Processes, Unlisted};

/// One process as a test writes it.
#[derive(Debug, Clone)]
pub struct Scripted {
    pub record: ProcessRecord,
    pub executable: Option<PathBuf>,
    pub working_folder: Option<PathBuf>,
}

/// It answers the case table of [`Processes`] as [`KernelProcesses`](crate::processes::KernelProcesses)
/// does (`tests/one_table_for_both_sources.rs`).
#[derive(Debug, Clone)]
pub struct ScriptedProcesses {
    own_uid: u32,
    answer: Result<Vec<Scripted>, Unlisted>,
    gone: Vec<u32>,
    is_atlas_hidden: bool,
}

impl ScriptedProcesses {
    /// The number of Atlas itself, which every list holds until [`Self::hide_atlas`].
    const ATLAS: u32 = 999_999;

    /// `processes` beside Atlas itself.
    pub const fn running(own_uid: u32, processes: Vec<Scripted>) -> Self {
        Self {
            own_uid,
            answer: Ok(processes),
            gone: Vec::new(),
            is_atlas_hidden: false,
        }
    }

    pub const fn unlisted(why: Unlisted) -> Self {
        Self {
            own_uid: 0,
            answer: Err(why),
            gone: Vec::new(),
            is_atlas_hidden: false,
        }
    }

    /// `process` ends after it was listed and before anything more is read of it.
    pub fn end_after_the_list(&mut self, process: ProcessKey) {
        self.gone.push(process.pid());
    }

    /// The system leaves Atlas itself out of its list.
    pub const fn hide_atlas(&mut self) {
        self.is_atlas_hidden = true;
    }

    fn still_running(&self, pid: u32) -> Option<&Scripted> {
        let rows = self.answer.as_ref().ok()?;
        rows.iter()
            .find(|row| row.record.key.pid() == pid && !self.gone.contains(&pid))
    }
}

impl Processes for ScriptedProcesses {
    fn own(&self) -> Result<Listed<ProcessRecord>, Unlisted> {
        let rows = self.answer.as_ref().map_err(|why| *why)?;
        let own = rows.iter().filter(|row| row.record.uid == self.own_uid);
        let atlas = (!self.is_atlas_hidden).then(|| ProcessRecord {
            key: ProcessKey::fixture(Self::ATLAS),
            parent: 1,
            uid: self.own_uid,
            name: "ontology-atlas".into(),
        });
        let listed = own.map(|row| row.record.clone()).chain(atlas);
        Listed::own(listed.collect(), Self::ATLAS)
    }

    fn programs(&self) -> Result<Listed<PathBuf>, Unlisted> {
        let rows = self.answer.as_ref().map_err(|why| *why)?;
        let programs = rows
            .iter()
            .filter_map(|row| self.executable(row.record.key.pid()));
        Ok(Listed::new(programs.collect()))
    }

    fn executable(&self, pid: u32) -> Option<PathBuf> {
        self.still_running(pid)?.executable.clone()
    }

    fn working_folder(&self, pid: u32) -> Option<PathBuf> {
        self.still_running(pid)?.working_folder.clone()
    }
}
