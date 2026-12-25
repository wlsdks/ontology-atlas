//! What processes use, for `pnpm perf:app-open -- --rest`: `process_use <pid>...` prints a line for
//! each that runs, with its number, that of the app macOS holds answerable for it, its physical
//! footprint in bytes, its CPU time and that of its ended children in nanoseconds, and how often it
//! woke a resting processor. `ps` and `top` tell neither of the last two.
#![cfg_attr(
    target_os = "macos",
    expect(
        clippy::print_stdout,
        reason = "a measuring tool prints what it measured"
    )
)]

#[cfg(target_os = "macos")]
fn main() {
    use machine_calls::macos::processes::{answerable_for, wakeups};
    use machine_calls::processes::KernelProcesses;
    use machine_calls::resources::Resources as _;

    for pid in std::env::args().skip(1).filter_map(|pid| pid.parse().ok()) {
        let (Some(usage), Some(woken)) = (KernelProcesses.usage(pid), wakeups(pid)) else {
            continue;
        };
        let answerable = answerable_for(pid).unwrap_or(pid);
        println!(
            "{pid} {answerable} {} {} {} {woken}",
            usage.memory_bytes, usage.cpu_ns, usage.children_cpu_ns
        );
    }
}

#[cfg(not(target_os = "macos"))]
fn main() {}
