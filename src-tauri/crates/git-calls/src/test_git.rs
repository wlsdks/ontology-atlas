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
    pub use crate::stand_in::{Guard, install};
}

/// As the person's Stop does it.
pub fn stop_commits(repo_root: &std::path::Path) -> bool {
    crate::running::stop(repo_root)
}
