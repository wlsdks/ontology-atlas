//! The reads one load sample makes, behind one trait so a test can count them. Each read is a
//! kernel call of macOS's own: no program is spawned and no file opened; of a process's sockets, only
//! listening TCP ports are read, and of its arguments only the script name `script_name` takes.

use std::path::PathBuf;

use serde::Serialize;

use super::attribute::ToolGroup;
use machine_calls::processes::Unlisted;

use crate::work_status::agent_sessions::plain_text::PlainText;
use machine_facts::Listing;

/// What one process uses now.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct Usage {
    /// What Activity Monitor calls Memory: the process's physical footprint.
    pub(crate) memory_bytes: u64,
    /// User and system time since the process started.
    pub(crate) cpu_ns: u64,
    /// The same of its ended children and of theirs, which macOS hands to the parent that waits
    /// for them: all that is left of a program shorter than the time between two samples.
    pub(crate) children_cpu_ns: u64,
}

/// macOS's own reading of memory pressure.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(rename = "MemoryPressure"))]
#[serde(rename_all = "camelCase")]
pub(crate) enum Pressure {
    Normal,
    Warning,
    Critical,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct MacMemory {
    pub(crate) used_bytes: u64,
    pub(crate) total_bytes: u64,
    pub(crate) pressure: Option<Pressure>,
}

/// CPU time of the whole Mac, summed over its cores, in scheduler ticks; each counter wraps.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct CpuTicks {
    pub(crate) busy: [u32; 3],
    pub(crate) idle: u32,
    pub(crate) core_count: u32,
}

impl CpuTicks {
    /// The cores busy on average between `earlier` and this read. O(1).
    pub(crate) fn cores_since(&self, earlier: &Self) -> Option<f64> {
        let busy: u64 = self
            .busy
            .iter()
            .zip(earlier.busy.iter())
            .map(|(now, then)| u64::from(now.wrapping_sub(*then)))
            .sum();
        let total = busy + u64::from(self.idle.wrapping_sub(earlier.idle));
        (total > 0).then(|| {
            answer_format::number::nearest(busy) / answer_format::number::nearest(total)
                * f64::from(self.core_count)
        })
    }
}

pub(crate) trait LoadSource {
    /// One listing of the person's own processes; an error when the kernel refuses it.
    fn processes(&mut self) -> Result<Listing, Unlisted>;
    /// `None` when the process ended since the listing.
    fn usage(&mut self, pid: u32) -> Option<Usage>;
    fn working_folder(&mut self, pid: u32) -> Option<PathBuf>;
    /// `None` when the kernel does not list the process's descriptors.
    fn listening_ports(&mut self, pid: u32) -> Option<Vec<u16>>;
    /// The program file's path, only to name the program and to tell macOS's own.
    fn executable(&mut self, pid: u32) -> Option<PathBuf>;
    /// The file name of the script a Node.js or Python program was started with; `None` when it
    /// has none to tell.
    fn script_name(&mut self, pid: u32, kind: ToolGroup) -> Option<PlainText>;
    /// The person's home folder, only so it is never named.
    fn home_folder(&self) -> Option<PathBuf>;
    /// Atlas's own pid.
    fn atlas_pid(&self) -> u32;
    fn memory(&mut self) -> Option<MacMemory>;
    fn cpu(&mut self) -> Option<CpuTicks>;
    /// The busiest graphics processor's "Device Utilization %"; `None` when macOS reports none.
    fn gpu_percent(&mut self) -> Option<u8>;
    /// Running and runnable threads averaged over the last minute, for the whole Mac: one system
    /// call, never one per process.
    fn load_average(&mut self) -> Option<f64>;
}

#[cfg(target_os = "macos")]
pub(crate) use mac::MacSource;

#[cfg(target_os = "macos")]
mod mac {
    use std::path::PathBuf;

    use super::super::script_name::script_name;
    use super::{CpuTicks, LoadSource, MacMemory, PlainText, Pressure, ToolGroup, Usage};
    use machine_facts::{Listing, listed_processes};

    use machine_calls::processes::{KernelProcesses, Processes as _, Unlisted};
    use machine_calls::resources::{self, Resources as _};

    pub(crate) struct MacSource;

    impl LoadSource for MacSource {
        fn processes(&mut self) -> Result<Listing, Unlisted> {
            listed_processes(&KernelProcesses)
        }

        fn usage(&mut self, pid: u32) -> Option<Usage> {
            let used = KernelProcesses.usage(pid)?;
            Some(Usage {
                memory_bytes: used.memory_bytes,
                cpu_ns: used.cpu_ns,
                children_cpu_ns: used.children_cpu_ns,
            })
        }

        fn working_folder(&mut self, pid: u32) -> Option<PathBuf> {
            KernelProcesses.working_folder(pid)
        }

        fn listening_ports(&mut self, pid: u32) -> Option<Vec<u16>> {
            KernelProcesses.listening_ports(pid)
        }

        fn executable(&mut self, pid: u32) -> Option<PathBuf> {
            KernelProcesses.executable(pid)
        }

        fn script_name(&mut self, pid: u32, kind: ToolGroup) -> Option<PlainText> {
            script_name(kind, |block| KernelProcesses.arguments(pid, block))
        }

        fn home_folder(&self) -> Option<PathBuf> {
            crate::home::home_folder()
        }

        fn atlas_pid(&self) -> u32 {
            KernelProcesses.atlas()
        }

        fn memory(&mut self) -> Option<MacMemory> {
            let memory = KernelProcesses.computer().ok()?.memory;
            Some(MacMemory {
                used_bytes: memory.used_bytes,
                total_bytes: memory.total_bytes,
                pressure: memory.pressure.map(|level| match level {
                    resources::Pressure::Normal => Pressure::Normal,
                    resources::Pressure::Warning => Pressure::Warning,
                    resources::Pressure::Critical => Pressure::Critical,
                }),
            })
        }

        fn cpu(&mut self) -> Option<CpuTicks> {
            let cpu = KernelProcesses.computer().ok()?.cpu;
            Some(CpuTicks {
                busy: cpu.busy,
                idle: cpu.idle,
                core_count: cpu.core_count,
            })
        }

        fn gpu_percent(&mut self) -> Option<u8> {
            KernelProcesses.computer().ok()?.gpu_percent
        }

        fn load_average(&mut self) -> Option<f64> {
            KernelProcesses.computer().ok()?.load_average
        }
    }
}
