//! Atlas's own Node.js copies from before its pin moved. No agent starts from one, so each goes
//! once the new copy answers, except one a program still runs from.

use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;

use super::{
    MANAGED_NODE_VERSION, ManagedNodeArtifact, Turn, bin_dir_of, managed_node_program,
    managed_node_root, node_present_at,
};
use crate::acp::install::cli::NodeVersion;

/// Everything of an older version in Atlas's Node.js folder, a half-made install included. A link
/// in the folder's place leads to files Atlas did not make, so nothing there is one.
pub(crate) fn older_copies(app_data_dir: &Path) -> Vec<PathBuf> {
    let pinned = NodeVersion::find(MANAGED_NODE_VERSION);
    let root = managed_node_root(app_data_dir);
    if !std::fs::symlink_metadata(&root).is_ok_and(|root| root.is_dir()) {
        return Vec::new();
    }
    std::fs::read_dir(root).map_or_default(|entries| {
        entries
            .flatten()
            .filter(|entry| {
                NodeVersion::find(&entry.file_name().to_string_lossy())
                    .is_some_and(|version| Some(version) < pinned)
            })
            .map(|entry| entry.path())
            .collect()
    })
}

/// A complete older copy. It never counts as installed: the pin moves for security releases.
pub(crate) fn older_copy_present(app_data_dir: &Path, artifact: &ManagedNodeArtifact) -> bool {
    older_copies(app_data_dir)
        .iter()
        .any(|copy| node_present_at(&bin_dir_of(&copy.join(artifact.platform))))
}

/// Deletes the older copies once the pinned one is in place and answers.
pub(crate) fn delete_replaced(
    app_data_dir: &Path,
    artifact: &ManagedNodeArtifact,
    answers: &dyn Fn(&Path) -> bool,
) {
    if older_copies(app_data_dir).is_empty() {
        return;
    }
    let program = managed_node_program(app_data_dir, artifact);
    if program.is_file() && answers(&program) {
        delete_unused(app_data_dir);
    }
}

/// Why an older copy is still here.
#[derive(Debug)]
pub(crate) enum Stays {
    InUse,
    NotDeleted(std::io::Error),
}

/// Deletes each older copy no program runs from. Answers those that stay.
pub(crate) fn delete_unused(app_data_dir: &Path) -> Vec<(PathBuf, Stays)> {
    // Never refused: the wait ends early only for a Stop, and this one has none.
    let _turn = Turn::take(managed_node_root(app_data_dir), &AtomicBool::new(false));
    older_copies(app_data_dir)
        .into_iter()
        .filter_map(|copy| {
            let deleted = if !copy.is_dir() {
                std::fs::remove_file(&copy)
            } else if a_program_runs_from(&copy) {
                log::info!("an older Node.js stays while a program runs from it");
                return Some((copy, Stays::InUse));
            } else {
                std::fs::remove_dir_all(&copy)
            };
            match deleted {
                Err(err) if err.kind() != std::io::ErrorKind::NotFound => {
                    log::warn!("an older Node.js was not deleted: {err}");
                    Some((copy, Stays::NotDeleted(err)))
                }
                _ => None,
            }
        })
        .collect()
}

/// Yes, too, when the system does not say.
#[cfg(unix)]
fn a_program_runs_from(copy: &Path) -> bool {
    let (Ok(copy), Some(programs)) = (confined_files::real_path(copy), running_programs()) else {
        return true;
    };
    programs.iter().any(|program| program.starts_with(&copy))
}

/// Windows refuses to open a running program for writing.
#[cfg(windows)]
fn a_program_runs_from(copy: &Path) -> bool {
    std::fs::read_dir(copy).map_or(true, |platforms| {
        platforms
            .flatten()
            .map(|platform| bin_dir_of(&platform.path()).join(super::NODE_FILE))
            .filter(|node| node.exists())
            .any(|node| std::fs::OpenOptions::new().write(true).open(node).is_err())
    })
}

#[cfg(target_os = "macos")]
fn running_programs() -> Option<Vec<PathBuf>> {
    use std::os::unix::ffi::OsStringExt as _;

    use crate::system_calls::macos::processes::{all_process_ids, executable_path};

    Some(
        all_process_ids()?
            .into_iter()
            .filter_map(executable_path)
            .map(|path| PathBuf::from(std::ffi::OsString::from_vec(path)))
            .collect(),
    )
}

#[cfg(all(unix, not(target_os = "macos")))]
fn running_programs() -> Option<Vec<PathBuf>> {
    let processes = std::fs::read_dir("/proc").ok()?;
    Some(
        processes
            .flatten()
            .filter_map(|process| std::fs::read_link(process.path().join("exe")).ok())
            .collect(),
    )
}

#[cfg(test)]
#[cfg(unix)]
mod tests {
    use super::*;
    use crate::acp::install::node::{MANAGED_NODE, NODE_FILE, managed_node_bin_dir_for};
    use crate::test_folder::TestFolder;

    /// Atlas's Node.js folder with an older copy, its archive, and a newer copy.
    fn folder(name: &str) -> (TestFolder, ManagedNodeArtifact, PathBuf) {
        let app = TestFolder::new(name);
        let artifact = MANAGED_NODE.unwrap();
        let root = managed_node_root(&app);
        let old = root.join("v24.1.0");
        for copy in [&old, &root.join("v99.0.0")] {
            std::fs::create_dir_all(bin_dir_of(&copy.join(artifact.platform))).unwrap();
        }
        std::fs::write(root.join("node-v24.1.0-any.tar.gz"), b"").unwrap();
        (app, artifact, old)
    }

    #[test]
    fn older_copies_go_once_the_new_one_answers_and_a_newer_one_stays() {
        let (app, artifact, old) = folder("node-older");
        delete_replaced(&app, &artifact, &|_| true);
        assert!(old.exists(), "the new copy is not in place");

        let bin = managed_node_bin_dir_for(&app, &artifact);
        std::fs::create_dir_all(&bin).unwrap();
        std::fs::write(bin.join(NODE_FILE), b"").unwrap();
        delete_replaced(&app, &artifact, &|_| false);
        assert!(old.exists(), "the new copy does not answer");

        delete_replaced(&app, &artifact, &|_| true);
        assert!(older_copies(&app).is_empty() && !old.exists());
        assert!(bin.join(NODE_FILE).exists());
        assert!(managed_node_root(&app).join("v99.0.0").exists());
    }

    #[test]
    fn copies_behind_a_link_are_not_atlas_s_to_delete() {
        let (app, artifact, old) = folder("node-older-linked");
        let (root, theirs) = (managed_node_root(&app), app.join("theirs"));
        std::fs::rename(&root, &theirs).unwrap();
        std::os::unix::fs::symlink(&theirs, &root).unwrap();
        let bin = managed_node_bin_dir_for(&app, &artifact);
        std::fs::create_dir_all(&bin).unwrap();
        std::fs::write(bin.join(NODE_FILE), b"").unwrap();
        delete_replaced(&app, &artifact, &|_| true);
        assert!(old.exists(), "a person's own Node.js was deleted");
    }

    #[test]
    fn a_copy_a_program_runs_from_stays_until_it_ends() {
        let (app, artifact, old) = folder("node-older-runs");
        let program = bin_dir_of(&old.join(artifact.platform)).join(NODE_FILE);
        std::fs::copy("/bin/sleep", &program).unwrap();
        let mut command = std::process::Command::new(&program);
        crate::child_process::no_console::hide_console(&mut command);
        let mut running = command.arg("60").spawn().unwrap();
        let stays = delete_unused(&app);
        running.kill().unwrap();
        running.wait().unwrap();
        assert!(
            matches!(stays.as_slice(), [(copy, Stays::InUse)] if *copy == old),
            "{stays:?}"
        );
        assert!(program.exists(), "a running program lost its files");
        assert!(delete_unused(&app).is_empty());
        assert!(!old.exists());
    }
}
