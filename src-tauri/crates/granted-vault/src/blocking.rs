//! Where a command waits (`actor_kit::blocking`), on Tauri's runtime, as the app's `blocking.rs` does:
//! for this crate and those cut from the app that stand on it, as `actor-kit` cannot name Tauri.

pub(crate) use actor_kit::blocking::in_place;

pub async fn run_blocking<T, F>(work: F) -> Result<T, String>
where
    F: FnOnce() -> Result<T, String> + Send + 'static,
    T: Send + 'static,
{
    let runtime = tauri::async_runtime::handle().inner().clone();
    actor_kit::blocking::run_blocking(runtime, work).await
}
