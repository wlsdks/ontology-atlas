//! This Mac read for the processes a test started and nothing else.

use std::path::PathBuf;

use machine_calls::processes::Unlisted;

use super::attribute::ToolGroup;
use super::source::{CpuTicks, LoadSource, MacMemory, MacSource, Usage};
use crate::work_status::agent_processes::{Listing, ProcessFacts, self_and_ancestors};
use crate::work_status::agent_sessions::plain_text::PlainText;

/// Lists `root`'s own tree and what `keeps_beside` lets in, so no other program can be offered,
/// signalled or asked for its arguments.
pub(crate) struct StandInsOnly {
    pub(crate) root: u32,
    pub(crate) keeps_beside: fn(&ProcessFacts) -> bool,
}

impl LoadSource for StandInsOnly {
    fn processes(&mut self) -> Result<Listing, Unlisted> {
        let whole = MacSource.processes()?;
        let by_pid = whole.by_pid();
        let processes = whole
            .processes
            .iter()
            .filter(|process| {
                (self.keeps_beside)(process)
                    || self_and_ancestors(process, &by_pid).any(|above| above.pid == self.root)
            })
            .cloned()
            .collect();
        Ok(Listing {
            processes,
            births: whole.births.clone(),
        })
    }
    fn usage(&mut self, pid: u32) -> Option<Usage> {
        MacSource.usage(pid)
    }
    fn working_folder(&mut self, pid: u32) -> Option<PathBuf> {
        MacSource.working_folder(pid)
    }
    fn listening_ports(&mut self, pid: u32) -> Option<Vec<u16>> {
        MacSource.listening_ports(pid)
    }
    fn executable(&mut self, pid: u32) -> Option<PathBuf> {
        MacSource.executable(pid)
    }
    fn script_name(&mut self, pid: u32, kind: ToolGroup) -> Option<PlainText> {
        MacSource.script_name(pid, kind)
    }
    fn home_folder(&self) -> Option<PathBuf> {
        MacSource.home_folder()
    }
    fn atlas_pid(&self) -> u32 {
        MacSource.atlas_pid()
    }
    fn memory(&mut self) -> Option<MacMemory> {
        MacSource.memory()
    }
    fn cpu(&mut self) -> Option<CpuTicks> {
        MacSource.cpu()
    }
    fn gpu_percent(&mut self) -> Option<u8> {
        MacSource.gpu_percent()
    }
    fn load_average(&mut self) -> Option<f64> {
        MacSource.load_average()
    }
}
