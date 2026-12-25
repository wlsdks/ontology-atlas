//! Points agents at the bundled MCP server: the web build cannot know where the app keeps it.
#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]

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

/// Set by the AppImage runtime to the AppImage file's own path and to its mounted folder.
#[cfg(target_os = "linux")]
const APPIMAGE_ENV: &str = "APPIMAGE";
#[cfg(target_os = "linux")]
const APPDIR_ENV: &str = "APPDIR";
/// The AppImage runtime mounts the image at `<temp>/.mount_<name><hash>`.
#[cfg(any(target_os = "linux", test))]
const APPIMAGE_MOUNT_PREFIX: &str = ".mount_";

/// Every program started from an AppImage's terminal inherits `APPIMAGE`, a deb install of Atlas
/// included, so the variable counts only when this executable lies inside the image it names.
#[cfg(any(target_os = "linux", test))]
fn runs_as_appimage(
    appimage: Option<&OsStr>,
    appdir: Option<&OsStr>,
    exe: &std::path::Path,
    temp_dir: &std::path::Path,
) -> bool {
    let inside_appdir = appdir.is_some_and(|dir| !dir.is_empty() && exe.starts_with(dir));
    let inside_mount = exe
        .strip_prefix(temp_dir)
        .ok()
        .and_then(|rest| rest.components().next())
        .is_some_and(|folder| {
            folder
                .as_os_str()
                .to_string_lossy()
                .starts_with(APPIMAGE_MOUNT_PREFIX)
        });
    appimage.is_some_and(|path| !path.is_empty()) && (inside_appdir || inside_mount)
}

/// Whether a program lies at `path`. A development build of the app carries an empty stand-in for a
/// server nobody built (`build.rs`), which is no program.
pub(crate) fn is_built(path: &std::path::Path) -> bool {
    std::fs::metadata(path).is_ok_and(|file| file.is_file() && file.len() > 0)
}

/// Async: an AppImage's first Connect copies the program, which must not hold the window.
#[tauri::command(async)]
pub fn mcp_bundled_server(app: tauri::AppHandle) -> BundledServer {
    crate::blocking::in_place(|| match resolve_bundled_binary() {
        Ok(path) if is_built(&path) => match path_for_agents(&app, path) {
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
    })
}

/// The program as agents are given it; `None` where this build has none.
pub(crate) fn program_for_agents(app: &tauri::AppHandle) -> Option<PathBuf> {
    let bundled = resolve_bundled_binary().ok()?;
    is_built(&bundled)
        .then(|| path_for_agents(app, bundled).ok())
        .flatten()
}

/// The copy Connect installed in this run: both screens that ask on mount share one install, and
/// later asks skip comparing the two programs again.
#[cfg(target_os = "linux")]
static STABLE_COPY: std::sync::Mutex<Option<PathBuf>> = std::sync::Mutex::new(None);

/// The path written into an agent's config: the bundled program itself, except inside an
/// AppImage, whose mount point is gone once Atlas quits.
#[cfg(target_os = "linux")]
fn path_for_agents(app: &tauri::AppHandle, bundled: PathBuf) -> Result<PathBuf, String> {
    use tauri::Manager;
    let appimage = runs_as_appimage(
        std::env::var_os(APPIMAGE_ENV).as_deref(),
        std::env::var_os(APPDIR_ENV).as_deref(),
        &bundled,
        &std::env::temp_dir(),
    );
    if !appimage {
        return Ok(bundled);
    }
    let mut installed = STABLE_COPY
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    if let Some(path) = installed.as_ref() {
        return Ok(path.clone());
    }
    let bin_dir = app
        .path()
        .app_data_dir()
        .map_err(|err| format!("could not resolve the app data folder: {err}"))?
        .join("bin");
    let path = stable_copy::install_stable_copy(
        &bundled,
        &bin_dir,
        bundled_binary_name(),
        &app.package_info().version,
    )?;
    *installed = Some(path.clone());
    Ok(path)
}

#[expect(
    clippy::unnecessary_wraps,
    reason = "the version for the other platforms can fail, and callers share one signature"
)]
#[cfg(not(target_os = "linux"))]
fn path_for_agents(_app: &tauri::AppHandle, bundled: PathBuf) -> Result<PathBuf, String> {
    Ok(bundled)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_empty_stand_in_is_no_built_program() {
        let folder = tempfile::tempdir().expect("a folder");
        let program = folder.path().join(MCP_BINARY_NAME);
        assert!(!is_built(&program));
        std::fs::write(&program, "").expect("a stand-in");
        assert!(!is_built(&program));
        std::fs::write(&program, "program").expect("a program");
        assert!(is_built(&program));
        assert!(!is_built(folder.path()));
    }

    #[test]
    fn only_an_appimage_this_executable_runs_from_moves_the_path() {
        let temp = std::path::Path::new("/tmp");
        let image = Some(OsStr::new("/home/person/Applications/Atlas.AppImage"));
        let mounted = std::path::Path::new("/tmp/.mount_AtlasAb12/usr/bin/ontology-atlas-mcp");
        assert!(runs_as_appimage(image, None, mounted, temp));
        let extracted = std::path::Path::new("/opt/atlas-root/usr/bin/ontology-atlas-mcp");
        assert!(runs_as_appimage(
            image,
            Some(OsStr::new("/opt/atlas-root")),
            extracted,
            temp
        ));
        assert!(!runs_as_appimage(Some(OsStr::new("")), None, mounted, temp));
        assert!(!runs_as_appimage(None, None, mounted, temp));
    }

    #[test]
    fn a_variable_inherited_from_another_appimage_leaves_a_package_install_alone() {
        // A deb Atlas started from an AppImage's terminal sees that image's variables.
        let temp = std::path::Path::new("/tmp");
        let packaged = std::path::Path::new("/usr/bin/ontology-atlas-mcp");
        let image = Some(OsStr::new("/home/person/Applications/Editor.AppImage"));
        assert!(!runs_as_appimage(image, None, packaged, temp));
        assert!(!runs_as_appimage(
            image,
            Some(OsStr::new("/tmp/.mount_EditorXy34")),
            packaged,
            temp
        ));
        let other_temp = std::path::Path::new("/tmp/not-a-mount/usr/bin/ontology-atlas-mcp");
        assert!(!runs_as_appimage(image, None, other_temp, temp));
    }
}
