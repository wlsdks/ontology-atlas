//! Folders planted with known answers, looked through as the app does.
#![expect(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    reason = "the tests plant files, links and pipes, and run the plain git"
)]
#![expect(clippy::panic, reason = "a test fails by panicking")]

#[path = "planted/chosen.rs"]
mod chosen;
#[path = "planted/chosen_safely.rs"]
mod chosen_safely;
#[path = "planted/cost.rs"]
mod cost;
#[path = "planted/desk.rs"]
mod desk;
#[cfg(unix)]
#[path = "planted/hostile.rs"]
mod hostile;
#[path = "planted/mixed.rs"]
mod mixed;
#[path = "planted/one_or_none.rs"]
mod one_or_none;
#[path = "planted/plant.rs"]
mod plant;
#[path = "planted/real_git.rs"]
mod real_git;
