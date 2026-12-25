//! What a test does to the Git the app runs, for the tests of every module: another `git` in its
//! place, a commit it waits on for ever, and the code folders a vault is connected to. No build that
//! ships has any of it.

use std::fs;
use std::path::Path;
#[cfg(unix)]
use std::path::PathBuf;

use act_door::{Claim, Turn, Turns};

/// A turn for what a test asks below a command.
pub fn a_turn() -> Turn {
    let turns = Turns::shared_with_nobody();
    turns
        .wait([Claim::file("of-a-test".as_ref())])
        .expect("nobody else is in this line")
}

/// Records `folders` as the code folders connected for the projects of `vault`, as the app's own
/// record writes them.
pub fn connect(vault: &Path, folders: &[(&str, &Path)]) {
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
    fs::create_dir_all(record.parent().expect("a folder")).expect("the folder is made");
    let text = serde_json::json!({ "contractVersion": 1, "bindings": bindings });
    fs::write(record, text.to_string()).expect("the record is written");
}

/// The one file that holds a commit of a repository, moved aside for a pipe Git waits on for ever,
/// as a dead disk or another program could leave it.
#[cfg(unix)]
pub struct PlantedPipe {
    object: PathBuf,
    kept: PathBuf,
}

#[cfg(unix)]
impl PlantedPipe {
    pub fn over(checkout: &Path, commit: &str) -> Self {
        let (folder, name) = commit.split_at(2);
        let object = checkout.join(".git/objects").join(folder).join(name);
        let kept = object.with_extension("kept");
        fs::rename(&object, &kept).expect("the object is moved aside");
        confined_files::directory_handles::make_fifo(&object);
        Self { object, kept }
    }

    pub fn lift(self) {
        fs::rename(&self.kept, &self.object).expect("the object is put back");
    }
}

/// A `git` the test puts first on the search path, and a shorter deadline, for the calling thread
/// alone, so reads on other threads keep the real program.
#[cfg(unix)]
pub mod stand_in {
    use std::path::Path;

    pub use crate::stand_in::{Guard, install};

    /// A `git` in `folder` that runs a minute when an argument is `hung_on`, and is the real one
    /// for every other run, so Atlas's own config pre-reads before a read still answer.
    pub fn git_that_never_finishes(folder: &Path, hung_on: &str) {
        let hangs = format!("[ \"$argument\" = '{hung_on}' ] && exec sleep 60");
        write_git(folder, &hangs);
    }

    /// The real `git`, after `seconds` when an argument is `slow_on`.
    pub fn git_that_waits(folder: &Path, slow_on: &str, seconds: &str) {
        let waits = format!("[ \"$argument\" = '{slow_on}' ] && sleep {seconds}");
        write_git(folder, &waits);
    }

    fn write_git(folder: &Path, for_each_argument: &str) {
        let real_path = std::env::var("PATH").expect("a search path");
        machine_calls::stand_in_program::write_stand_in(
            &folder.join("git"),
            &format!(
                "for argument in \"$@\"; do {for_each_argument}; done\n\
                 PATH='{}' exec git \"$@\"",
                real_path.replace('\'', "'\\''")
            ),
        );
    }
}
