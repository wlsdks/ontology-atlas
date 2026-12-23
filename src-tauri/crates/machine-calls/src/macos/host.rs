//! The Mac's own counters: Mach's timebase and host statistics, and `sysctlbyname` numbers.

use std::mem::{MaybeUninit, size_of};
use std::sync::OnceLock;

/// `mach_timebase_info_data_t` in `<mach/mach_time.h>`.
#[repr(C)]
struct Timebase {
    numer: u32,
    denom: u32,
}

// Declared here because `libc` marks its copies as moved to another crate.
unsafe extern "C" {
    fn mach_host_self() -> libc::mach_port_t;
    fn mach_timebase_info(info: *mut Timebase) -> libc::kern_return_t;
}

/// The host port is a send right that each call adds a reference to, so it is asked once.
fn host() -> libc::mach_port_t {
    static HOST: OnceLock<libc::mach_port_t> = OnceLock::new();
    // SAFETY: takes no argument and cannot fail.
    *HOST.get_or_init(|| unsafe { mach_host_self() })
}

/// Nanoseconds per CPU-time unit as (numerator, denominator): 1/1 on Intel, 125/3 on Apple
/// silicon.
pub(crate) fn timebase() -> (u64, u64) {
    static TIMEBASE: OnceLock<(u64, u64)> = OnceLock::new();
    *TIMEBASE.get_or_init(|| {
        let mut info = Timebase { numer: 0, denom: 0 };
        // SAFETY: the struct is the one the call fills, live for the call.
        let status = unsafe { mach_timebase_info(&raw mut info) };
        if status != libc::KERN_SUCCESS || info.denom == 0 {
            return (1, 1);
        }
        (u64::from(info.numer), u64::from(info.denom))
    })
}

/// `HOST_VM_INFO64`: page counts by kind.
pub(crate) fn vm_statistics() -> Option<libc::vm_statistics64> {
    let mut page_counts = MaybeUninit::<libc::vm_statistics64>::zeroed();
    let mut count = libc::HOST_VM_INFO64_COUNT;
    // SAFETY: the buffer is one `vm_statistics64`, and `count` says so in its units.
    let status = unsafe {
        libc::host_statistics64(
            host(),
            libc::HOST_VM_INFO64,
            page_counts.as_mut_ptr().cast(),
            &raw mut count,
        )
    };
    // SAFETY: the call succeeded and filled the struct, which holds only integers.
    (status == libc::KERN_SUCCESS).then(|| unsafe { page_counts.assume_init() })
}

/// `HOST_CPU_LOAD_INFO`: ticks per CPU state, indexed by `CPU_STATE_*`.
pub(crate) fn cpu_load_ticks() -> Option<[libc::natural_t; libc::CPU_STATE_MAX as usize]> {
    let mut load = MaybeUninit::<libc::host_cpu_load_info>::zeroed();
    let mut count = libc::HOST_CPU_LOAD_INFO_COUNT;
    // SAFETY: the buffer is one `host_cpu_load_info`, and `count` says so in its units.
    let status = unsafe {
        libc::host_statistics(
            host(),
            libc::HOST_CPU_LOAD_INFO,
            load.as_mut_ptr().cast(),
            &raw mut count,
        )
    };
    // SAFETY: the call succeeded and filled the struct, which holds only integers.
    (status == libc::KERN_SUCCESS).then(|| unsafe { load.assume_init() }.cpu_ticks)
}

/// A number `sysctlbyname` answers. Sealed to plain integers, valid for any bit pattern.
pub(crate) trait SysctlNumber: Copy + Default + sealed::Sealed {}
impl SysctlNumber for i32 {}
impl SysctlNumber for u64 {}
mod sealed {
    pub trait Sealed {}
    impl Sealed for i32 {}
    impl Sealed for u64 {}
}

/// The value of `name`, when it is exactly one `T`.
pub(crate) fn sysctl_number<T: SysctlNumber>(name: &std::ffi::CStr) -> Option<T> {
    let mut value = T::default();
    let mut size = size_of::<T>();
    // SAFETY: the buffer is one `T` and the call is told its size, so it writes no more; `T` is
    // an integer, valid for whatever bytes it writes; `name` is NUL-terminated.
    let status = unsafe {
        libc::sysctlbyname(
            name.as_ptr(),
            (&raw mut value).cast(),
            &raw mut size,
            std::ptr::null_mut(),
            0,
        )
    };
    (status == 0 && size == size_of::<T>()).then_some(value)
}

/// The 1- and 5-minute load averages, as `getloadavg` gives them; the 15-minute one is not asked.
pub(crate) fn load_averages() -> Option<[f64; 2]> {
    let mut averages = [0.0_f64; 2];
    // SAFETY: the buffer holds two doubles and the call is told two, so it writes no more.
    let filled = unsafe { libc::getloadavg(averages.as_mut_ptr(), 2) };
    (filled == 2).then_some(averages)
}
