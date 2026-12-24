//! macOS's own counters, through calls no crate the app links wraps: the kernel's process records
//! (`libproc`), the Mac's memory and CPU (Mach, `sysctl`) and its GPU (`IOKit`). Every function here
//! is safe to call; the `unsafe` stays inside it.

mod accelerator;
pub mod host;
pub mod processes;
mod program_arguments;
pub(crate) mod resources;
