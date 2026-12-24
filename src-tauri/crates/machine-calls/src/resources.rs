//! What the processes of this computer use now, and the computer as a whole. Each read is a call of
//! the kernel's own: no program is started and no file opened. Of a process's sockets only the TCP
//! ports it listens on are told.

use crate::processes::{KernelProcesses, Processes as _};

#[cfg(target_os = "macos")]
use crate::macos::resources as system;
#[cfg(not(target_os = "macos"))]
use crate::no_resources as system;

/// What one process uses now.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Usage {
    /// What Activity Monitor calls Memory: the process's physical footprint.
    pub memory_bytes: u64,
    /// User and system time since the process started.
    pub cpu_ns: u64,
    /// The same of its ended children and of theirs, which the system hands to the parent that
    /// waits for them: all that is left of a program shorter than the time between two reads.
    pub children_cpu_ns: u64,
}

/// The system's own judgement of how short its memory is.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Pressure {
    Normal,
    Warning,
    Critical,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Memory {
    pub used_bytes: u64,
    pub total_bytes: u64,
    /// `None` for a level the system does not document.
    pub pressure: Option<Pressure>,
}

/// CPU time of the whole computer, summed over its cores, in scheduler ticks; each counter wraps.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct CpuTicks {
    pub busy: [u32; 3],
    pub idle: u32,
    pub core_count: u32,
}

/// The computer as a whole.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct ComputerUse {
    pub memory: Memory,
    pub cpu: CpuTicks,
    /// Of the busiest graphics processor; `None` when the system reports none.
    pub gpu_percent: Option<u8>,
    /// Running and runnable threads averaged over the last minute.
    pub load_average: Option<f64>,
}

/// Why the computer as a whole told nothing.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Unmeasured {
    /// Atlas has no way to ask this system, now or later.
    NoSource,
    /// The system was asked for its memory and its CPU and refused one. A later ask may be answered.
    Refused,
}

/// Where the use of a computer is read. A read of a process answers `None` once it ended.
pub trait Resources {
    /// One that ended keeps its time, with no memory, until its parent waits for it and takes the
    /// time over; `None` after that.
    fn usage(&self, pid: u32) -> Option<Usage>;
    /// The TCP ports it listens on, ascending and each once.
    fn listening_ports(&self, pid: u32) -> Option<Vec<u16>>;
    fn computer(&self) -> Result<ComputerUse, Unmeasured>;
}

/// What Atlas itself uses.
pub fn own_usage() -> Option<Usage> {
    KernelProcesses.usage(KernelProcesses.atlas())
}

/// Where the arguments of a program are read. It stands apart from [`Resources`] so that only a
/// reader that names it can ask: the block holds the program's environment too.
pub trait ProgramArguments {
    /// Fills `block` with the argument count, the program's path, the arguments and the environment
    /// of `pid`, and answers how many bytes were written. The caller owns the block and erases it.
    fn arguments(&self, pid: u32, block: &mut [u8]) -> Option<usize>;
}

impl Resources for KernelProcesses {
    fn usage(&self, pid: u32) -> Option<Usage> {
        system::usage(pid)
    }

    fn listening_ports(&self, pid: u32) -> Option<Vec<u16>> {
        system::listening_ports(pid)
    }

    fn computer(&self) -> Result<ComputerUse, Unmeasured> {
        system::computer()
    }
}

impl ProgramArguments for KernelProcesses {
    fn arguments(&self, pid: u32, block: &mut [u8]) -> Option<usize> {
        system::arguments(pid, block)
    }
}
