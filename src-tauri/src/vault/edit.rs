//! The editor's saves through `vault-edit`: frontmatter, body, a new file, a rename with its
//! referrers, and the editor's slug rule. Registered ahead of the build; each command fails
//! `not-built` until it is.

// Linked ahead of the build so the registries need no edit; the build replaces this line.
use vault_edit as _;

const NOT_BUILT: &str = "not-built";

#[tauri::command(async)]
pub(crate) fn vault_edit_frontmatter() -> Result<(), String> {
    Err(NOT_BUILT.to_string())
}

#[tauri::command(async)]
pub(crate) fn vault_edit_body() -> Result<(), String> {
    Err(NOT_BUILT.to_string())
}

#[tauri::command(async)]
pub(crate) fn vault_edit_new_file() -> Result<(), String> {
    Err(NOT_BUILT.to_string())
}

#[tauri::command(async)]
pub(crate) fn vault_edit_rename() -> Result<(), String> {
    Err(NOT_BUILT.to_string())
}

#[tauri::command(async)]
pub(crate) fn vault_edit_slug() -> Result<(), String> {
    Err(NOT_BUILT.to_string())
}
