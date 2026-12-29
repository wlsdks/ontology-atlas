use std::fs;
use std::path::{Path, PathBuf};

use super::{Durable, OwnLog, OwnLogRefused, lock};
use crate::fault_points::{Fault, FaultRun, Operation};

fn log_in(folder: &tempfile::TempDir) -> PathBuf {
    folder.path().join("app/own.log")
}

fn opened(
    path: &Path,
    trim: impl FnOnce(&[u8]) -> Option<Vec<u8>>,
) -> Result<OwnLog, OwnLogRefused> {
    OwnLog::lock_and_open(path, &path.with_extension("lock"), trim)
}

fn taken(path: &Path) -> OwnLog {
    opened(path, |_| None).unwrap()
}

fn text(path: &Path) -> String {
    fs::read_to_string(path).unwrap()
}

#[test]
fn a_line_after_a_torn_one_starts_on_its_own_line() {
    let folder = tempfile::tempdir().unwrap();
    let path = log_in(&folder);
    fs::create_dir(folder.path().join("app")).unwrap();
    fs::write(&path, "one\ntw").unwrap();
    let mut log = taken(&path);
    log.append(b"three", Durable::Yes).unwrap();
    log.append(b"four", Durable::No).unwrap();
    assert_eq!(text(&path), "one\ntw\nthree\nfour\n");
}

#[test]
fn a_full_disk_tears_one_line_and_the_next_is_whole() {
    let folder = tempfile::tempdir().unwrap();
    let path = log_in(&folder);
    let mut log = taken(&path);
    {
        // The second half of the one write does not fit.
        let _full = FaultRun::under(&path, 1, Fault::DiskFull);
        log.append(b"does not fit", Durable::Yes).unwrap_err();
    }
    log.append(b"fits", Durable::Yes).unwrap();
    assert_eq!(text(&path), "does n\nfits\n");
}

#[test]
fn a_line_that_does_not_reach_the_disk_is_an_error_only_where_that_was_asked() {
    let folder = tempfile::tempdir().unwrap();
    let path = log_in(&folder);
    let mut log = taken(&path);
    let failing_flush = || FaultRun::under(&path, 2, Fault::Fails);
    let _fault = failing_flush();
    log.append(b"flushed", Durable::Yes).unwrap_err();
    let _fault = failing_flush();
    log.append(b"handed over", Durable::No).unwrap();
}

#[test]
fn a_line_with_a_line_feed_inside_is_refused() {
    let folder = tempfile::tempdir().unwrap();
    let path = log_in(&folder);
    let answer = taken(&path).append(b"one\ntwo", Durable::No);
    assert!(
        answer.is_err() && text(&path).is_empty(),
        "[R-PERS-4] build the whole line, then append once"
    );
}

#[test]
fn one_log_has_one_holder_until_it_lets_go() {
    let folder = tempfile::tempdir().unwrap();
    let path = log_in(&folder);
    let first = taken(&path);
    let second = opened(&path, |_| None);
    assert!(
        matches!(second, Err(OwnLogRefused::HeldByAnother)),
        "{second:?}"
    );
    drop(first);
    taken(&path);
}

#[test]
fn a_trimmed_log_stays_locked_against_a_second_holder() {
    let folder = tempfile::tempdir().unwrap();
    let path = log_in(&folder);
    drop(taken(&path));
    let _trimmed = opened(&path, |_| Some(b"kept\n".to_vec())).unwrap();
    let second = opened(&path, |_| None);
    assert!(
        matches!(second, Err(OwnLogRefused::HeldByAnother)),
        "{second:?}"
    );
}

#[test]
fn a_file_that_cannot_be_locked_is_told_apart_from_one_that_cannot_be_written() {
    let folder = tempfile::tempdir().unwrap();
    let path = log_in(&folder);
    drop(taken(&path));
    let fault = FaultRun::under(&path.with_extension("lock"), 0, Fault::Fails);
    let refused = opened(&path, |_| None);
    assert!(
        matches!(refused, Err(OwnLogRefused::NoLock(_))),
        "{refused:?}"
    );
    assert!(matches!(fault.reached(), Some((Operation::Lock, _))));
    drop(fault);

    fs::remove_file(&path).unwrap();
    let _full = FaultRun::under(&path, 0, Fault::DiskFull);
    let refused = opened(&path, |_| None);
    assert!(
        matches!(refused, Err(OwnLogRefused::Unusable(_))),
        "{refused:?}"
    );
}

/// The death falls between every two operations of a trim and an append, one after the other.
#[test]
fn a_death_at_any_moment_leaves_the_old_lines_or_the_trimmed_ones_and_a_log_that_goes_on() {
    for at in 0.. {
        let folder = tempfile::tempdir().unwrap();
        let path = log_in(&folder);
        fs::create_dir(folder.path().join("app")).unwrap();
        fs::write(&path, "old\nnew\n").unwrap();
        let died = FaultRun::under(folder.path(), at, Fault::Dies);
        if let Ok(mut log) = opened(&path, |_| Some(b"new\n".to_vec())) {
            let _ = log.append(b"added", Durable::Yes);
        }
        let was_reached = died.reached().is_some();
        drop(died);

        let left = text(&path);
        let old = left.strip_prefix("old\n").unwrap_or(&left);
        assert!(old.starts_with("new\n"), "after {at} operations: {left:?}");
        taken(&path).append(b"next", Durable::Yes).unwrap();
        assert!(text(&path).ends_with("\nnext\n"), "after {at} operations");
        if !was_reached {
            assert_eq!(left, "new\nadded\n");
            break;
        }
    }
}

#[cfg(unix)]
#[test]
fn the_log_and_its_lock_are_the_persons_alone_and_never_a_link() {
    use std::os::unix::fs::{PermissionsExt, symlink};

    let folder = tempfile::tempdir().unwrap();
    let path = log_in(&folder);
    drop(opened(&path, |_| Some(Vec::new())).unwrap());
    for file in [&path, &path.with_extension("lock")] {
        let mode = fs::metadata(file).unwrap().permissions().mode();
        assert_eq!(
            mode & 0o777,
            0o600,
            "[R-PERS-8] others can read {}",
            file.display()
        );
    }

    fs::remove_file(&path).unwrap();
    let elsewhere = folder.path().join("elsewhere");
    fs::write(&elsewhere, "").unwrap();
    symlink(&elsewhere, &path).unwrap();
    opened(&path, |_| None).unwrap_err();
}

#[test]
fn a_program_that_shares_the_open_lock_keeps_nobody_out_once_it_is_let_go() {
    let folder = tempfile::tempdir().unwrap();
    let path = folder.path().join("own.lock");
    let held = lock(&path).unwrap();
    let shared = held.0.try_clone().unwrap();
    assert!(matches!(lock(&path), Err(OwnLogRefused::HeldByAnother)));
    drop(held);
    assert!(lock(&path).is_ok());
    drop(shared);
}
