//! A turn's baseline: the files it may touch, read and hashed at its start. Registered ahead of
//! the build; the command fails `not-built` until it is.

const NOT_BUILT: &str = "not-built";

#[tauri::command(async)]
pub(crate) fn acp_task_baseline_capture() -> Result<(), String> {
    Err(NOT_BUILT.to_string())
}
