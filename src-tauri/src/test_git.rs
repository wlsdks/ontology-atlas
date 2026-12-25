//! What a test does to the Git the app runs, for the tests of every module: another `git` in its
//! place, a commit it waits on for ever, and the code folders a vault is connected to. The app's own
//! build has none of it.

use std::fs;
use std::path::Path;
#[cfg(unix)]
use std::path::PathBuf;

use act_door::{Claim, Turn, Turns};

/// A turn for what a test asks below a command.
pub(crate) fn a_turn() -> Turn {
    let turns = Turns::shared_with_nobody();
    turns
        .wait([Claim::file("of-a-test".as_ref())])
        .expect("nobody else is in this line")
}

/// Records `folders` as the code folders connected for the projects of `vault`, as the app's own
/// record writes them.
pub(crate) fn connect(vault: &Path, folders: &[(&str, &Path)]) {
    let bindings: Vec<serde_json::Value> = folders
        .iter()
        .map(|(project, root)| {
            serde_json::json!({
                "projectSlug": project,
                "sourceId": "made-up",
                "rootPath": root,
                "kind": "git",
                "boundAt": "2026-09-01T00:00:00.000Z",
            })
        })
        .collect();
    let record = vault.join(project_source::SOURCE_STATE_RELATIVE_PATH);
    fs::create_dir_all(record.parent().unwrap()).unwrap();
    let text = serde_json::json!({ "contractVersion": 1, "bindings": bindings });
    fs::write(record, text.to_string()).unwrap();
}

/// The one file that holds a commit of a repository, moved aside for a pipe Git waits on for ever,
/// as a dead disk or another program could leave it.
#[cfg(unix)]
pub(crate) struct PlantedPipe {
    object: PathBuf,
    kept: PathBuf,
}

#[cfg(unix)]
impl PlantedPipe {
    pub(crate) fn over(checkout: &Path, commit: &str) -> Self {
        let (folder, name) = commit.split_at(2);
        let object = checkout.join(".git/objects").join(folder).join(name);
        let kept = object.with_extension("kept");
        fs::rename(&object, &kept).unwrap();
        crate::directory_handles::make_fifo(&object);
        Self { object, kept }
    }

    pub(crate) fn lift(self) {
        fs::rename(&self.kept, &self.object).unwrap();
    }
}

/// A `git` the test puts first on the search path, and a shorter deadline, for the calling thread
/// alone, so reads on other threads keep the real program.
#[cfg(unix)]
pub(crate) mod stand_in {
    use std::cell::RefCell;
    use std::ffi::OsString;
    use std::path::{Path, PathBuf};
    use std::time::Duration;

    struct Installed {
        folder: PathBuf,
        deadline: Duration,
    }

    thread_local! { static INSTALLED: RefCell<Option<Installed>> = const { RefCell::new(None) }; }

    pub(crate) struct Guard;

    impl Drop for Guard {
        fn drop(&mut self) {
            INSTALLED.with_borrow_mut(|installed| *installed = None);
        }
    }

    /// Until the guard drops, this thread's Git programs are looked up in `folder` first, and a
    /// local read ends at `deadline`.
    pub(crate) fn install(folder: &Path, deadline: Duration) -> Guard {
        INSTALLED.with_borrow_mut(|installed| {
            *installed = Some(Installed {
                folder: folder.to_path_buf(),
                deadline,
            });
        });
        Guard
    }

    pub(crate) fn search_path() -> Option<OsString> {
        let folder =
            INSTALLED.with_borrow(|installed| installed.as_ref().map(|i| i.folder.clone()))?;
        let inherited = std::env::var_os("PATH").unwrap_or_default();
        let folders = std::iter::once(folder).chain(std::env::split_paths(&inherited));
        std::env::join_paths(folders).ok()
    }

    /// A `git` in `folder` that runs a minute when an argument is `hung_on`, and is the real one
    /// for every other run, so Atlas's own config pre-reads before a read still answer.
    pub(crate) fn git_that_never_finishes(folder: &Path, hung_on: &str) {
        let hangs = format!("[ \"$argument\" = '{hung_on}' ] && exec sleep 60");
        write_git(folder, &hangs);
    }

    /// The real `git`, after `seconds` when an argument is `slow_on`.
    pub(crate) fn git_that_waits(folder: &Path, slow_on: &str, seconds: &str) {
        let waits = format!("[ \"$argument\" = '{slow_on}' ] && sleep {seconds}");
        write_git(folder, &waits);
    }

    fn write_git(folder: &Path, for_each_argument: &str) {
        let real_path = std::env::var("PATH").expect("a search path");
        crate::test_program::write_stand_in(
            &folder.join("git"),
            &format!(
                "for argument in \"$@\"; do {for_each_argument}; done\n\
                 PATH='{}' exec git \"$@\"",
                real_path.replace('\'', "'\\''")
            ),
        );
    }

    pub(crate) fn deadline() -> Option<Duration> {
        INSTALLED.with_borrow(|installed| installed.as_ref().map(|i| i.deadline))
    }
}
