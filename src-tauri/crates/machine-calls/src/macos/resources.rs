//! What a process and the whole Mac use, from the kernel's own records.

use std::sync::OnceLock;

use super::accelerator::device_utilization_percent;
use super::host::{cpu_load_ticks, load_averages, sysctl_number, timebase, vm_statistics};
pub(crate) use super::processes::listening_tcp_ports as listening_ports;
use super::processes::resource_usage_v2;
pub(crate) use super::program_arguments::program_arguments as arguments;
use crate::resources::{ComputerUse, CpuTicks, Memory, Pressure, Unmeasured, Usage};

/// `kern.memorystatus_vm_pressure_level` in `<sys/kern_memorystatus.h>`.
const PRESSURE_NORMAL: i32 = 1;
const PRESSURE_WARNING: i32 = 2;
const PRESSURE_CRITICAL: i32 = 4;

pub(crate) fn usage(pid: u32) -> Option<Usage> {
    let info = resource_usage_v2(pid)?;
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

pub(crate) fn computer() -> Result<ComputerUse, Unmeasured> {
    Ok(ComputerUse {
        memory: memory().ok_or(Unmeasured::Refused)?,
        cpu: cpu().ok_or(Unmeasured::Refused)?,
        gpu_percent: device_utilization_percent(),
        load_average: load_averages().map(|[one_minute, _]| one_minute),
    })
}

fn memory() -> Option<Memory> {
    let stats = vm_statistics()?;
    // Activity Monitor's Memory Used: app memory, wired and compressed.
    let app = u64::from(stats.internal_page_count).saturating_sub(u64::from(stats.purgeable_count));
    let pages = app + u64::from(stats.wire_count) + u64::from(stats.compressor_page_count);
    let pressure = match sysctl_number::<i32>(c"kern.memorystatus_vm_pressure_level") {
        Some(PRESSURE_NORMAL) => Some(Pressure::Normal),
        Some(PRESSURE_WARNING) => Some(Pressure::Warning),
        Some(PRESSURE_CRITICAL) => Some(Pressure::Critical),
        _ => None,
    };
    Some(Memory {
        used_bytes: pages * page_size(),
        total_bytes: memory_total_bytes()?,
        pressure,
    })
}

fn cpu() -> Option<CpuTicks> {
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

/// Constant while the app runs, as are the next two, so read once.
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn macos_hands_an_ended_childs_time_to_the_one_that_waited_for_it() {
        let own = std::process::id();
        let before = usage(own).expect("own usage").children_cpu_ns;
        let spin = "i=0; while [ $i -lt 100000 ]; do i=$((i+1)); done";
        let status = std::process::Command::new("/bin/sh")
            .args(["-c", spin])
            .spawn()
            .and_then(|mut shell| shell.wait());
        assert!(status.is_ok_and(|status| status.success()));
        let after = usage(own).expect("own usage").children_cpu_ns;
        assert!(after - before > 1_000_000, "{}", after - before);
    }

    /// Of a block too long for it the kernel writes the end, where the environment is.
    #[test]
    fn a_block_with_too_little_room_is_no_answer() {
        assert_eq!(arguments(std::process::id(), &mut [0; 16]), None);
    }

    #[test]
    fn this_mac_tells_its_memory_and_its_cores() {
        let told = computer().expect("this Mac");
        assert!(told.memory.used_bytes > 0 && told.memory.used_bytes <= told.memory.total_bytes);
        assert!(told.cpu.core_count > 0 && told.load_average.is_some());
    }
}
