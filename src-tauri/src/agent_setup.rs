//! Points agents at the bundled MCP server: the web build cannot know where the app keeps it.

#[cfg(any(target_os = "linux", test))]
use std::ffi::OsStr;
use std::path::PathBuf;

use serde::Serialize;

#[cfg(all(unix, any(target_os = "linux", test)))]
mod stable_copy;

/// Must match `MCP_BINARY_NAME` in `scripts/lib/packaging/mcp-binary.mjs`; Tauri's `externalBin`
/// bakes it into Contents/MacOS.
const MCP_BINARY_NAME: &str = "ontology-atlas-mcp";

fn bundled_binary_name() -> &'static str {
    if cfg!(target_os = "windows") {
        "ontology-atlas-mcp.exe"
    } else {
        MCP_BINARY_NAME
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BundledServer {
    pub path: Option<String>,
    pub available: bool,
    /// Diagnostic; the UI shows it verbatim.
    pub reason: Option<String>,
}

/// A sibling of the app executable; `tauri dev` copies it next to the dev executable.
pub(crate) fn resolve_bundled_binary() -> Result<PathBuf, String> {
    let exe = std::env::current_exe()
        .map_err(|e| format!("could not resolve the app executable: {e}"))?;
    let dir = exe
        .parent()
        .ok_or_else(|| String::from("the app executable has no parent directory"))?;
    Ok(dir.join(bundled_binary_name()))
}

/// Set by the AppImage runtime to the AppImage file's own path.
#[cfg(target_os = "linux")]
const APPIMAGE_ENV: &str = "APPIMAGE";

#[cfg(any(target_os = "linux", test))]
fn runs_as_appimage(appimage: Option<&OsStr>) -> bool {
    appimage.is_some_and(|path| !path.is_empty())
}

/// Async: an AppImage's first Connect copies the program, which must not hold the window.
#[tauri::command(async)]
pub fn mcp_bundled_server(app: tauri::AppHandle) -> BundledServer {
    match resolve_bundled_binary() {
        Ok(path) if path.is_file() => match path_for_agents(&app, path) {
            Ok(path) => BundledServer {
                path: Some(path.to_string_lossy().into_owned()),
                available: true,
                reason: None,
            },
            Err(reason) => BundledServer {
                path: None,
                available: false,
                reason: Some(reason),
            },
        },
        Ok(path) => BundledServer {
            path: None,
            available: false,
            reason: Some(format!(
                "The bundled MCP server is missing at {}. Rebuild with `pnpm mcp:build-binary`.",
                path.display()
            )),
        },
        Err(reason) => BundledServer {
            path: None,
            available: false,
            reason: Some(reason),
        },
    }
}

/// The path written into an agent's config: the bundled program itself, except inside an
/// AppImage, whose mount point is gone once Atlas quits.
#[cfg(target_os = "linux")]
fn path_for_agents(app: &tauri::AppHandle, bundled: PathBuf) -> Result<PathBuf, String> {
    use tauri::Manager;
    if !runs_as_appimage(std::env::var_os(APPIMAGE_ENV).as_deref()) {
        return Ok(bundled);
    }
    let bin_dir = app
        .path()
        .app_data_dir()
        .map_err(|err| format!("could not resolve the app data folder: {err}"))?
        .join("bin");
    stable_copy::install_stable_copy(
        &bundled,
        &bin_dir,
        bundled_binary_name(),
        &app.package_info().version,
    )
}

#[cfg(not(target_os = "linux"))]
fn path_for_agents(_app: &tauri::AppHandle, bundled: PathBuf) -> Result<PathBuf, String> {
    Ok(bundled)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_set_appimage_variable_moves_the_path() {
        assert!(runs_as_appimage(Some(OsStr::new(
            "/home/person/Applications/Atlas.AppImage"
        ))));
        assert!(!runs_as_appimage(Some(OsStr::new(""))));
        assert!(!runs_as_appimage(None));
    }
}
