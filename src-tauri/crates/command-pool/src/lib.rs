//! Where a command waits (`actor_kit::blocking`), on Tauri's runtime: once for the app and the crates
//! cut from it, as `actor-kit` cannot name Tauri.

/// [`actor_kit::blocking::run_blocking`] on the runtime every command runs on.
pub async fn run_blocking<T, F>(work: F) -> Result<T, String>
where
    F: FnOnce() -> Result<T, String> + Send + 'static,
    T: Send + 'static,
{
    let runtime = tauri::async_runtime::handle().inner().clone();
    actor_kit::blocking::run_blocking(runtime, work).await
}
