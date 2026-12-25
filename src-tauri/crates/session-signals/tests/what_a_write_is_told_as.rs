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
    let watch = Watch::on(&settings, move |signal| {
        tell.send(signal).ok();
    });
    (watch, told)
}

fn write(folder: &Path, name: &str) {
    fs::write(folder.join("sessions").join(name), "{}").expect("a file of a session");
}

/// Passes over what is told of others until `folder` is.
fn wait_for(told: &Receiver<Signal>, folder: &Path) {
    let changed = Signal::Changed(folder.to_path_buf());
    while told.recv_timeout(PATIENCE).expect("a signal in time") != changed {}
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
    wait_for(&told, &own);
    // What the first write was told as is over once a later one of another folder is told.
    write(&work, "41.json");
    wait_for(&told, &work);
    fs::remove_file(own.join("sessions/42.json")).expect("the session's file");
    wait_for(&told, &own);
}

#[test]
fn a_key_and_any_other_file_beside_a_session_are_passed_over() {
    let root = tempdir().expect("a folder");
    let (own, work) = (
        settings_folder(&root, "own"),
        settings_folder(&root, "work"),
    );
    let (_watch, told) = watch(&[&own, &work]);
    fs::create_dir(own.join("sessions/43.json.d")).expect("a folder");
    for name in [
        "41.abc.key",
        "41.key",
        ".json",
        "notes.json",
        "43.json.d/41.json",
    ] {
        write(&own, name);
    }
    write(&work, "41.json");
    assert_eq!(told.recv_timeout(PATIENCE), Ok(Signal::Changed(work)));
}

#[test]
fn a_settings_folder_in_which_no_session_ever_ran_is_named_and_the_others_are_watched() {
    let root = tempdir().expect("a folder");
    let own = settings_folder(&root, "own");
    let never = root.path().join("never");
    let (watch, told) = watch(&[&never, &own]);
    assert_eq!(watch.unwatched(), [never]);
    write(&own, "41.json");
    assert_eq!(told.recv_timeout(PATIENCE), Ok(Signal::Changed(own)));
}

#[cfg(unix)]
#[test]
fn a_settings_folder_behind_a_link_is_named_as_it_was_given() {
    let root = tempdir().expect("a folder");
    let real = settings_folder(&root, "real");
    let link = root.path().join("link");
    std::os::unix::fs::symlink(&real, &link).expect("a link");
    let (_watch, told) = watch(&[&link]);
    write(&real, "41.json");
    assert_eq!(told.recv_timeout(PATIENCE), Ok(Signal::Changed(link)));
}
