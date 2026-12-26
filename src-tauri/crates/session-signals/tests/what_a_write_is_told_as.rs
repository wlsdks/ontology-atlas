//! What a real change on the disk is told as.
#![expect(
    clippy::disallowed_methods,
    reason = "the test plays Claude Code, which writes its own files"
)]

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::mpsc::{Receiver, channel};
use std::time::Duration;

use session_signals::{Signal, Watch};
use tempfile::{TempDir, tempdir};

const PATIENCE: Duration = Duration::from_secs(20);

fn settings_folder(root: &TempDir, name: &str) -> PathBuf {
    let folder = root.path().join(name);
    fs::create_dir_all(folder.join("sessions")).expect("a settings folder");
    folder
}

fn watch(settings: &[&Path]) -> (Watch, Receiver<Signal>) {
    let (tell, told) = channel();
    let settings: Vec<PathBuf> = settings.iter().map(|path| path.to_path_buf()).collect();
    let watch = Watch::on(
        &settings,
        &|folder| fs::canonicalize(folder).ok(),
        move |signal| {
            tell.send(signal).ok();
        },
    );
    (watch, told)
}

fn write(folder: &Path, name: &str) {
    fs::write(folder.join("sessions").join(name), "{}").expect("a file of a session");
}

fn is_of(signal: &Signal, folder: &Path) -> bool {
    matches!(signal, Signal::Changed { settings, .. } if settings == folder)
}

/// What is told up to the first change in `folder`, that one left out.
fn told_before(told: &Receiver<Signal>, folder: &Path) -> Vec<Signal> {
    let mut before = Vec::new();
    loop {
        let signal = told.recv_timeout(PATIENCE).expect("a signal in time");
        if is_of(&signal, folder) {
            return before;
        }
        before.push(signal);
    }
}

#[test]
fn a_session_that_begins_changes_or_ends_is_told_with_its_settings_folder() {
    let root = tempdir().expect("a folder");
    let (own, work) = (
        settings_folder(&root, "own"),
        settings_folder(&root, "work"),
    );
    let (watch, told) = watch(&[&own, &work]);
    assert_eq!(watch.unwatched(), [] as [PathBuf; 0]);
    write(&own, "42.json");
    told_before(&told, &own);
    // What the first write was told as is over once a later one of another folder is told.
    write(&work, "41.json");
    told_before(&told, &work);
    fs::remove_file(own.join("sessions/42.json")).expect("the session's file");
    told_before(&told, &own);
}

#[test]
fn a_key_beside_a_session_is_passed_over() {
    let root = tempdir().expect("a folder");
    let (own, work) = (
        settings_folder(&root, "own"),
        settings_folder(&root, "work"),
    );
    let (_watch, told) = watch(&[&own, &work]);
    for name in ["41.abc.key", "41.key", "notes.json"] {
        write(&own, name);
    }
    write(&work, "41.json");
    let before = told_before(&told, &work);
    assert!(!before.iter().any(|signal| is_of(signal, &own)));
}

#[test]
fn a_settings_folder_in_which_no_session_ever_ran_is_named_and_the_others_are_watched() {
    let root = tempdir().expect("a folder");
    let own = settings_folder(&root, "own");
    let never = root.path().join("never");
    let (watch, told) = watch(&[&never, &own]);
    assert_eq!(watch.unwatched(), [never]);
    write(&own, "41.json");
    told_before(&told, &own);
}

#[test]
fn the_first_sessions_folder_of_a_settings_folder_is_told_and_nothing_else_in_it_is() {
    let root = tempdir().expect("a folder");
    let own = root.path().join("own");
    fs::create_dir(&own).expect("a settings folder");
    let (watch, told) = watch(&[&own]);
    assert_eq!(watch.unwatched(), std::slice::from_ref(&own));
    fs::write(own.join("history.jsonl"), "{}").expect("another file");
    fs::create_dir(own.join("projects")).expect("another folder");
    fs::create_dir(own.join("sessions")).expect("the folder of the sessions");
    let first = told.recv_timeout(PATIENCE).expect("a signal in time");
    assert_eq!(first, Signal::FolderReplaced { settings: own });
}

#[test]
fn a_sessions_folder_that_is_taken_away_is_told_as_replaced() {
    let root = tempdir().expect("a folder");
    let own = settings_folder(&root, "own");
    write(&own, "41.json");
    let (_watch, told) = watch(&[&own]);
    fs::remove_dir_all(own.join("sessions")).expect("the folder of the sessions");
    let replaced = Signal::FolderReplaced { settings: own };
    while told.recv_timeout(PATIENCE).expect("a signal in time") != replaced {}
}

#[cfg(unix)]
#[test]
fn two_settings_folders_that_share_one_sessions_folder_are_both_told() {
    let root = tempdir().expect("a folder");
    let own = settings_folder(&root, "own");
    let other = root.path().join("other");
    fs::create_dir(&other).expect("a settings folder");
    std::os::unix::fs::symlink(own.join("sessions"), other.join("sessions")).expect("a link");
    for shared in [[&own, &other], [&other, &own]] {
        let (_watch, told) = watch(&shared.map(PathBuf::as_path));
        write(&own, "41.json");
        told_before(&told, shared[0]);
        told_before(&told, shared[1]);
    }
}
