//! Where a command waits (`actor_kit::blocking`), on Tauri's runtime.

#[cfg(test)]
pub(crate) use actor_kit::blocking::{CLOSING, is_closing};
pub(crate) use actor_kit::blocking::{
    EXIT_DRAIN_LIMIT, close, drain, in_place, in_place_to_the_end,
};

pub(crate) use command_pool::run_blocking;

/// What a quit waits for in a test. As [`actor_kit::blocking::start_blocking`], on the runtime every command runs on.
#[cfg(test)]
pub(crate) fn start_blocking(work: impl FnOnce() + Send + 'static) {
    actor_kit::blocking::start_blocking(tauri::async_runtime::handle().inner(), work);
}
