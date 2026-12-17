//! A meaning-transition record: prepared, verified and parsed by the rules the archive keeps
//! records with. Registered ahead of the build; each command fails `not-built` until it is.

const NOT_BUILT: &str = "not-built";

#[tauri::command(async)]
pub(crate) fn meaning_transition_prepare() -> Result<(), String> {
    Err(NOT_BUILT.to_string())
}

#[tauri::command(async)]
pub(crate) fn meaning_transition_verify() -> Result<(), String> {
    Err(NOT_BUILT.to_string())
}

#[tauri::command(async)]
pub(crate) fn meaning_transition_parse() -> Result<(), String> {
    Err(NOT_BUILT.to_string())
}
