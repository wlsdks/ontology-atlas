//! Where npm keeps its cache when only npm knows: a computer-wide npm setting, say, that
//! [`super::npx_cache_root`] does not read. npm is asked once when a fetch runs, never when a
//! screen opens, and the answer outlives a restart in the app's folder.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Mutex, PoisonError};
use std::time::Duration;

use crate::acp::launch::AcpLaunch;
use crate::child_process::command_output;

/// `npm config get` answers in well under a second; a first start waits on the system's check.
const ANSWER_LIMIT: Duration = Duration::from_secs(15);
const MAX_ANSWER_BYTES: u64 = 64 * 1024;

/// The `_npx` folder npm named, by home folder.
static KNOWN: Mutex<BTreeMap<PathBuf, PathBuf>> = Mutex::new(BTreeMap::new());

/// Also the name of this build's folder, so a build of another format keeps its own file.
const FORMAT: u32 = 1;

#[derive(serde::Serialize, serde::Deserialize)]
struct Place {
    format: u32,
    root: PathBuf,
}

fn place_file(app_data: &Path) -> PathBuf {
    app_data
        .join("npx-cache-place")
        .join(FORMAT.to_string())
        .join("place.json")
}

/// A place that is gone, as after the person cleared npm's cache, is no place.
pub(super) fn known(home: &Path) -> Option<PathBuf> {
    KNOWN
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .get(home)
        .filter(|root| root.is_dir())
        .cloned()
}

/// Takes up what an earlier start of the app was told.
pub(crate) fn load(app_data: &Path, home: &Path) {
    if let Ok(text) = std::fs::read_to_string(place_file(app_data))
        && let Ok(Place {
            format: FORMAT,
            root,
        }) = serde_json::from_str(&text)
        && root.is_absolute()
    {
        KNOWN
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .insert(home.to_path_buf(), root);
    }
}

/// Keeps the place of a fetch that ended well; the place Atlas would look in anyway needs no note.
pub(crate) fn remember(app_data: &Path, home: &Path, root: &Path) {
    let file = place_file(app_data);
    let mut known = KNOWN.lock().unwrap_or_else(PoisonError::into_inner);
    if super::expected_root(home) == root {
        known.remove(home);
        let _ = std::fs::remove_file(file);
        return;
    }
    if known
        .insert(home.to_path_buf(), root.to_path_buf())
        .as_deref()
        == Some(root)
        && file.exists()
    {
        return;
    }
    let place = Place {
        format: FORMAT,
        root: root.to_path_buf(),
    };
    let written = serde_json::to_vec(&place)
        .map_err(std::io::Error::from)
        .and_then(|json| {
            std::fs::create_dir_all(file.parent().unwrap_or(app_data))?;
            confined_files::write_file_durably(&file, &json)
        });
    if let Err(err) = written {
        log::warn!("npm's cache place was not kept: {err}");
    }
}

/// npm's own answer, from the npm beside the npx that fetches, in the environment and folder the
/// fetch runs in. `None` when it gives none.
pub(crate) fn ask_npm(
    launch: &AcpLaunch,
    set_environment: impl FnOnce(&mut Command),
    working_dir: &Path,
) -> Option<PathBuf> {
    let npm = launch
        .program
        .with_file_name(if cfg!(windows) { "npm.cmd" } else { "npm" });
    if !npm.is_file() {
        return None;
    }
    let mut command = Command::new(npm);
    crate::child_process::no_console::hide_console(&mut command);
    command
        .args(["config", "get", "cache"])
        .current_dir(working_dir)
        .stdin(Stdio::null());
    set_environment(&mut command);
    match command_output::run(command, ANSWER_LIMIT, MAX_ANSWER_BYTES) {
        Ok((true, text)) => absolute(&text).map(|cache| cache.join("_npx")),
        Ok((false, _)) | Err(_) => None,
    }
}

/// The last line that says something, when it is a whole path.
fn absolute(text: &str) -> Option<PathBuf> {
    let line = text.lines().map(str::trim).rfind(|line| !line.is_empty())?;
    Some(PathBuf::from(line)).filter(|path| path.is_absolute())
}

/// What a restart leaves: the file, and nothing in memory.
#[cfg(test)]
pub(crate) fn forget_in_memory(home: &Path) {
    KNOWN
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .remove(home);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_newer_npx_cache_place_is_kept_as_it_is() {
        let app = crate::test_folder::TestFolder::new("npx-cache-place");
        let (home, root) = (app.join("home"), app.join("cache/_npx"));
        std::fs::create_dir_all(&root).expect("a cache folder");
        let newer = app.join("npx-cache-place/2/place.json");
        std::fs::create_dir_all(newer.with_file_name("")).expect("a newer build's folder");
        let text = r#"{"format":2,"root":"/elsewhere"}"#;
        std::fs::write(&newer, text).expect("a newer build's file");

        load(&app, &home);
        assert_eq!(known(&home), None);
        remember(&app, &home, &root);
        forget_in_memory(&home);
        load(&app, &home);
        assert_eq!(known(&home), Some(root));
        remember(&app, &home, &super::super::expected_root(&home));
        assert!(!place_file(&app).exists());
        assert_eq!(std::fs::read_to_string(&newer).ok().as_deref(), Some(text));
    }

    /// npm named a computer-wide place once; the person's own `~/.npmrc` names another since. A
    /// value only npm can read leaves the remembered place in force.
    #[test]
    fn the_persons_own_npmrc_outranks_a_remembered_place() {
        let app = crate::test_folder::TestFolder::new("npx-cache-npmrc");
        let (home, wide, own) = (app.join("home"), app.join("wide/_npx"), app.join("own"));
        for dir in [&home, &wide] {
            std::fs::create_dir_all(dir).expect("a folder");
        }
        remember(&app, &home, &wide);
        let root = |npmrc: String| {
            std::fs::write(home.join(".npmrc"), npmrc).expect("the person's npmrc");
            super::super::npx_cache_root(Some(&home))
        };
        assert_eq!(root(String::new()), Some(wide.clone()));
        assert_eq!(root("cache=${HOME}/own\n".to_string()), Some(wide));
        assert_eq!(
            root(format!("cache={}\n", own.display())),
            Some(own.join("_npx"))
        );
    }
}
