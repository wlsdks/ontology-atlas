//! macOS's own counters, through calls no crate the app links wraps: the kernel's process records
//! (`libproc`), who holds the other end of a local socket and who signed a program, the Mac's
//! memory and CPU (Mach, `sysctl`), its GPU, fans, heat and sleep (`IOKit`) and what a folder holds
//! alone (`getattrlistbulk`), and what an app says of itself (`NSBundle`, `NSWorkspace`). Every function here
//! is safe to call; the `unsafe` stays inside it.

mod accelerator;
pub(crate) mod app_bundle;
pub mod awake;
pub(crate) mod code_signature;
pub mod disk;
pub mod host;
pub mod inherited;
pub(crate) mod peer_token;
pub mod peers;
pub mod processes;
mod program_arguments;
pub(crate) mod resources;
pub(crate) mod running_app;
pub mod sensors;
pub(crate) mod settings_page;
