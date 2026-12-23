//! A machine described by hand, counting each read made of it.

use std::collections::HashMap;
use std::path::PathBuf;

use super::attribute::ToolGroup;
use super::source::{CpuTicks, LoadSource, MacMemory, Pressure, Usage};
use crate::work_status::agent_processes::{AgentTool, Birth, Listing, ProcessFacts};
use crate::work_status::agent_sessions::plain_text::PlainText;
use machine_calls::process_key::ProcessKey;
use machine_calls::processes::Unlisted;

pub(crate) const MIB: u64 = 1024 * 1024;
pub(crate) const EPOCH_SECONDS: i64 = 1_700_000_000;
pub(crate) const PERSON_UID: u32 = 501;
pub(crate) const ATLAS_PID: u32 = 5;
pub(crate) const HOME: &str = "/Users/me";

pub(crate) type BeforeListing = Box<dyn FnMut(&mut FakeMac, usize)>;

#[derive(Default)]
pub(crate) struct FakeMac {
    pub(crate) processes: Vec<ProcessFacts>,
    pub(crate) births: HashMap<u32, Birth>,
    pub(crate) usage: HashMap<u32, Usage>,
    pub(crate) folders: HashMap<u32, PathBuf>,
    pub(crate) ports: HashMap<u32, Vec<u16>>,
    pub(crate) executables: HashMap<u32, PathBuf>,
    pub(crate) scripts: HashMap<u32, String>,
    pub(crate) gpu: Option<u8>,
    pub(crate) refuse_listing: bool,
    pub(crate) refuse_memory: bool,
    pub(crate) refuse_ports: bool,
    pub(crate) cpu_ticks: Option<CpuTicks>,
    pub(crate) load_average: Option<f64>,
    /// Told each listing's number, from 1, before it is made.
    pub(crate) before_listing: Option<BeforeListing>,
    pub(crate) listings: usize,
    pub(crate) usage_reads: usize,
    pub(crate) folder_reads: usize,
    pub(crate) port_reads: usize,
    pub(crate) executable_reads: usize,
    /// The process of each read, in order.
    pub(crate) script_reads: Vec<u32>,
    pub(crate) mac_reads: usize,
    pub(crate) load_average_reads: usize,
}

/// Process `pid`, started at `moment` in the kernel's own unit.
pub(crate) const fn started_at(pid: u32, moment: u64) -> ProcessKey {
    ProcessKey::fixture_started(pid, moment)
}

impl LoadSource for FakeMac {
    fn processes(&mut self) -> Result<Listing, Unlisted> {
        self.listings += 1;
        if let Some(mut change) = self.before_listing.take() {
            change(self, self.listings);
            self.before_listing = Some(change);
        }
        if self.refuse_listing {
            return Err(Unlisted::Refused);
        }
        Ok(Listing {
            processes: self.processes.clone(),
            births: self.births.clone(),
        })
    }
    fn usage(&mut self, pid: u32) -> Option<Usage> {
        self.usage_reads += 1;
        self.usage.get(&pid).copied()
    }
    fn working_folder(&mut self, pid: u32) -> Option<PathBuf> {
        self.folder_reads += 1;
        self.folders.get(&pid).cloned()
    }
    fn listening_ports(&mut self, pid: u32) -> Option<Vec<u16>> {
        self.port_reads += 1;
        (!self.refuse_ports).then(|| self.ports.get(&pid).cloned().unwrap_or_default())
    }
    fn executable(&mut self, pid: u32) -> Option<PathBuf> {
        self.executable_reads += 1;
        self.executables.get(&pid).cloned()
    }
    fn script_name(&mut self, pid: u32, _: ToolGroup) -> Option<PlainText> {
        self.script_reads.push(pid);
        PlainText::line(self.scripts.get(&pid)?, 255)
    }
    fn home_folder(&self) -> Option<PathBuf> {
        Some(PathBuf::from(HOME))
    }
    fn atlas_pid(&self) -> u32 {
        ATLAS_PID
    }
    fn memory(&mut self) -> Option<MacMemory> {
        self.mac_reads += 1;
        (!self.refuse_memory).then_some(MacMemory {
            used_bytes: 30 * 1024 * MIB,
            total_bytes: 64 * 1024 * MIB,
            pressure: Some(Pressure::Warning),
        })
    }
    fn cpu(&mut self) -> Option<CpuTicks> {
        self.mac_reads += 1;
        self.cpu_ticks
    }
    fn gpu_percent(&mut self) -> Option<u8> {
        self.mac_reads += 1;
        self.gpu
    }
    fn load_average(&mut self) -> Option<f64> {
        self.load_average_reads += 1;
        self.load_average
    }
}

impl FakeMac {
    pub(crate) fn with_cpu() -> Self {
        Self {
            cpu_ticks: Some(CpuTicks {
                busy: [100, 50, 0],
                idle: 850,
                core_count: 18,
            }),
            gpu: Some(31),
            load_average: Some(34.314),
            ..Self::default()
        }
    }

    /// A process of this user: its parent, kernel name, agent tool, folder and memory. Its program
    /// file is `/usr/bin/<name>`.
    pub(crate) fn add(
        &mut self,
        pid: u32,
        parent: u32,
        name: &str,
        tool: Option<AgentTool>,
        folder: &str,
        memory_mib: u64,
    ) {
        self.processes.push(ProcessFacts {
            pid,
            parent,
            started_at: Some(EPOCH_SECONDS - 100),
            tool,
            folder: None,
            name: name.to_string(),
        });
        self.births.insert(
            pid,
            Birth {
                key: started_at(pid, u64::from(pid)),
                uid: PERSON_UID,
            },
        );
        self.folders.insert(pid, PathBuf::from(folder));
        self.executables
            .insert(pid, PathBuf::from("/usr/bin").join(name));
        self.usage.insert(
            pid,
            Usage {
                memory_bytes: memory_mib * MIB,
                cpu_ns: 1_000_000_000,
                children_cpu_ns: 0,
            },
        );
    }

    pub(crate) fn process(&mut self, pid: u32) -> &mut ProcessFacts {
        self.processes
            .iter_mut()
            .find(|fact| fact.pid == pid)
            .expect("a process that was added")
    }

    pub(crate) fn end(&mut self, pid: u32) {
        self.processes.retain(|fact| fact.pid != pid);
        self.births.remove(&pid);
        self.usage.remove(&pid);
        self.ports.remove(&pid);
    }
}
