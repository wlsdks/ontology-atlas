//! Finds which ACP agents exist on this machine and how to launch them. GUI apps
//! skip shell init files, so PATH is rebuilt from known locations, never by running
//! a login shell (it would execute the user's whole config). npx adapters are pinned.

pub(crate) mod bounded_command;
pub(crate) mod clearing;
pub mod conversations;
pub mod detection;
pub(crate) mod doctor;
pub mod install;
pub mod isolation;
pub mod launch;
pub mod operations;
pub(crate) mod registry;
pub mod runtime;
pub mod session;
pub mod task_baseline;
#[cfg(test)]
mod test_support;
mod working_dir;
