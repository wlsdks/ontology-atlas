//! The reads one load sample makes, behind one trait so a test can count them. Each read is a
//! kernel call of macOS's own: no program is spawned and no file opened; of a process's sockets, only
//! listening TCP ports are read, and of its arguments only the script name `script_name` takes.

use std::path::PathBuf;

use serde::Serialize;

use super::attribute::ToolGroup;
use crate::work_status::agent_processes::Listing;
use crate::work_status::agent_sessions::plain_text::PlainText;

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
    /// One listing of the person's own processes; `None` when the kernel refuses it.
    fn processes(&mut self) -> Option<Listing>;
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
    use std::sync::OnceLock;

    use super::super::script_name::script_name;
    use super::{CpuTicks, LoadSource, MacMemory, PlainText, Pressure, ToolGroup, Usage};
    use crate::work_status::agent_processes::{
        Listing, listed_processes, mac_executable, mac_working_folder,
    };

    use crate::system_calls::macos::host::{
        cpu_load_ticks, load_averages, sysctl_number, timebase, vm_statistics,
    };
    use crate::system_calls::macos::processes::{listening_tcp_ports, resource_usage_v2};
    use crate::system_calls::macos::program_arguments::program_arguments;

    /// `kern.memorystatus_vm_pressure_level` in `<sys/kern_memorystatus.h>`.
    const PRESSURE_NORMAL: i32 = 1;
    const PRESSURE_WARNING: i32 = 2;
    const PRESSURE_CRITICAL: i32 = 4;

    pub(crate) struct MacSource;

    /// Constant while the app runs, so read once.
    fn memory_total_bytes() -> Option<u64> {
        static TOTAL: OnceLock<Option<u64>> = OnceLock::new();
        *TOTAL.get_or_init(|| sysctl_number::<u64>(c"hw.memsize"))
    }

    fn core_count() -> u32 {
        static CORES: OnceLock<u32> = OnceLock::new();
        *CORES.get_or_init(|| {
            sysctl_number::<i32>(c"hw.logicalcpu")
                .and_then(|count| u32::try_from(count).ok())
                .unwrap_or(1)
        })
    }

    fn page_size() -> u64 {
        static PAGE: OnceLock<u64> = OnceLock::new();
        *PAGE.get_or_init(|| u64::try_from(rustix::param::page_size()).unwrap_or(16_384))
    }

    impl LoadSource for MacSource {
        fn processes(&mut self) -> Option<Listing> {
            listed_processes()
        }

        fn usage(&mut self, pid: u32) -> Option<Usage> {
            let info = resource_usage_v2(libc::c_int::try_from(pid).ok()?)?;
            let (numer, denom) = timebase();
            let nanoseconds = |user: u64, system: u64| {
                let units = user.saturating_add(system);
                let nanoseconds = u128::from(units) * u128::from(numer) / u128::from(denom);
                u64::try_from(nanoseconds).unwrap_or(u64::MAX)
            };
            Some(Usage {
                memory_bytes: info.ri_phys_footprint,
                cpu_ns: nanoseconds(info.ri_user_time, info.ri_system_time),
                children_cpu_ns: nanoseconds(info.ri_child_user_time, info.ri_child_system_time),
            })
        }

        fn working_folder(&mut self, pid: u32) -> Option<PathBuf> {
            mac_working_folder(pid as libc::pid_t)
        }

        fn listening_ports(&mut self, pid: u32) -> Option<Vec<u16>> {
            listening_tcp_ports(libc::pid_t::try_from(pid).ok()?)
        }

        fn executable(&mut self, pid: u32) -> Option<PathBuf> {
            mac_executable(libc::pid_t::try_from(pid).ok()?)
        }

        fn script_name(&mut self, pid: u32, kind: ToolGroup) -> Option<PlainText> {
            let pid = libc::pid_t::try_from(pid).ok()?;
            script_name(kind, |block| program_arguments(pid, block))
        }

        fn home_folder(&self) -> Option<PathBuf> {
            crate::home::home_folder()
        }

        fn atlas_pid(&self) -> u32 {
            std::process::id()
        }

        fn memory(&mut self) -> Option<MacMemory> {
            let stats = vm_statistics()?;
            // Activity Monitor's Memory Used: app memory, wired and compressed.
            let app = u64::from(stats.internal_page_count)
                .saturating_sub(u64::from(stats.purgeable_count));
            let pages = app + u64::from(stats.wire_count) + u64::from(stats.compressor_page_count);
            let pressure = match sysctl_number::<i32>(c"kern.memorystatus_vm_pressure_level") {
                Some(PRESSURE_NORMAL) => Some(Pressure::Normal),
                Some(PRESSURE_WARNING) => Some(Pressure::Warning),
                Some(PRESSURE_CRITICAL) => Some(Pressure::Critical),
                _ => None,
            };
            Some(MacMemory {
                used_bytes: pages * page_size(),
                total_bytes: memory_total_bytes()?,
                pressure,
            })
        }

        fn cpu(&mut self) -> Option<CpuTicks> {
            let ticks = cpu_load_ticks()?;
            let tick = |state: libc::c_int| {
                usize::try_from(state)
                    .ok()
                    .and_then(|index| ticks.get(index))
                    .copied()
                    .unwrap_or(0)
            };
            Some(CpuTicks {
                busy: [
                    tick(libc::CPU_STATE_USER),
                    tick(libc::CPU_STATE_SYSTEM),
                    tick(libc::CPU_STATE_NICE),
                ],
                idle: tick(libc::CPU_STATE_IDLE),
                core_count: core_count(),
            })
        }

        fn gpu_percent(&mut self) -> Option<u8> {
            crate::system_calls::macos::accelerator::device_utilization_percent()
        }

        fn load_average(&mut self) -> Option<f64> {
            let [one_minute, _] = load_averages()?;
            Some(one_minute)
        }
    }
}
