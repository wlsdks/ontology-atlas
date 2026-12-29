//! This computer read for the processes a test started and nothing else.

use std::collections::HashMap;
use std::path::{Path, PathBuf};

use crate::process_key::ProcessKey;
use crate::processes::{
    KernelProcesses, Listed, ProcessRecord, Processes, SessionTerminal, Unlisted,
};
use crate::resources::{ComputerUse, ProgramArguments, Resources, Unmeasured, Usage};

/// Lists the tree of process `root` and what `keeps_beside` lets in, so no other program can be
/// offered, signalled or asked for its arguments.
#[derive(Debug, Clone, Copy)]
pub struct OneTree {
    pub root: u32,
    pub keeps_beside: fn(&ProcessRecord) -> bool,
}

impl Processes for OneTree {
    /// No process: the test itself started the stand-ins, and they are no conversations of Atlas.
    fn atlas(&self) -> u32 {
        0
    }

    fn own(&self) -> Result<Listed<ProcessRecord>, Unlisted> {
        let whole = KernelProcesses.own()?;
        let parents: HashMap<u32, u32> = whole
            .iter()
            .map(|row| (row.key.pid(), row.parent))
            .collect();
        let is_below_the_root = |pid: u32| {
            std::iter::successors(Some(pid), |pid| parents.get(pid).copied())
                .take(parents.len())
                .any(|pid| pid == self.root)
        };
        let rows = whole
            .into_iter()
            .filter(|row| is_below_the_root(row.key.pid()) || (self.keeps_beside)(row));
        Ok(Listed::new(rows.collect()))
    }

    fn programs(&self) -> Result<Listed<PathBuf>, Unlisted> {
        KernelProcesses.programs()
    }

    fn executable(&self, pid: u32) -> Option<PathBuf> {
        KernelProcesses.executable(pid)
    }

    fn app_identifier(&self, app: &Path) -> Option<String> {
        KernelProcesses.app_identifier(app)
    }

    fn working_folder(&self, pid: u32) -> Option<PathBuf> {
        KernelProcesses.working_folder(pid)
    }

    fn login_parent(&self, pid: u32) -> Option<u32> {
        KernelProcesses.login_parent(pid)
    }

    fn on_terminal(&self, terminal: SessionTerminal) -> Vec<u32> {
        KernelProcesses.on_terminal(terminal)
    }

    fn leads_session(&self, pid: u32) -> bool {
        KernelProcesses.leads_session(pid)
    }

    fn is_copy_of_its_parent(&self, pid: u32) -> bool {
        KernelProcesses.is_copy_of_its_parent(pid)
    }

    fn is_there(&self, process: ProcessKey) -> bool {
        KernelProcesses.is_there(process)
    }
}

impl Resources for OneTree {
    fn usage(&self, pid: u32) -> Option<Usage> {
        KernelProcesses.usage(pid)
    }

    fn listening_ports(&self, pid: u32) -> Option<Vec<u16>> {
        KernelProcesses.listening_ports(pid)
    }

    fn computer(&self) -> Result<ComputerUse, Unmeasured> {
        KernelProcesses.computer()
    }
}

impl ProgramArguments for OneTree {
    fn arguments(&self, pid: u32, block: &mut [u8]) -> Option<usize> {
        KernelProcesses.arguments(pid, block)
    }
}
