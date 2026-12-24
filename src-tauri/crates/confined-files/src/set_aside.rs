//! A record this build cannot read is moved beside itself, never deleted on sight, and the copies
//! go once they are older than [`SET_ASIDE_KEPT`] (`docs/architecture/detail/persistence.md` 2.1,
//! R-CFG-8). Every owner names its copies one way: `<name>.damaged-<ms>-<pid>-<n>`, the moment it
//! was set aside, this process and a per-process count, so two copies never take one name.

use std::ffi::OsString;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use crate::temporary_name::{is_atlas_temporary, is_atlas_temporary_of};

const MARKER: &str = ".damaged-";

/// How long a set-aside copy stays: as long as another format's derived folder (Q53).
pub const SET_ASIDE_KEPT: Duration = Duration::from_hours(720);

/// Moves `path` to a set-aside name beside it and answers that name. Refuses rather than replace a
/// file already there.
pub fn set_aside(path: &Path) -> io::Result<PathBuf> {
    static COUNT: AtomicU64 = AtomicU64::new(0);
    let name = path
        .file_name()
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "no file name to set aside"))?;
    let at = millis_since_epoch(SystemTime::now());
    let count = COUNT.fetch_add(1, Ordering::Relaxed);
    let mut aside = OsString::from(name);
    aside.push(format!("{MARKER}{at}-{}-{count}", std::process::id()));
    let aside = path.with_file_name(aside);
    if fs::symlink_metadata(&aside).is_ok() {
        return Err(io::Error::new(
            io::ErrorKind::AlreadyExists,
            "a set-aside copy already has this name",
        ));
    }
    fs::rename(path, &aside)?;
    Ok(aside)
}

/// Removes the set-aside copies directly in `folder` set aside more than [`SET_ASIDE_KEPT`]
/// before `now`. Only a plain file of exactly the set-aside shape goes.
pub fn prune_set_aside(folder: &Path, now: SystemTime) {
    let Ok(entries) = fs::read_dir(folder) else {
        return;
    };
    let oldest = millis_since_epoch(now.checked_sub(SET_ASIDE_KEPT).unwrap_or(UNIX_EPOCH));
    for entry in entries.filter_map(Result::ok) {
        let is_file = entry.file_type().is_ok_and(|kind| kind.is_file());
        let set_aside_at = entry.file_name().to_str().and_then(set_aside_moment);
        if is_file && set_aside_at.is_some_and(|at| at < oldest) {
            let _ = fs::remove_file(entry.path());
        }
    }
}

/// Removes the temporaries directly in `folder` that a write cut short left there: those untouched for
/// an hour, as another process may be writing a younger one.
pub fn remove_left_temporaries(folder: &Path, now: SystemTime) {
    const LEFT_FOR: Duration = Duration::from_hours(1);
    let Ok(entries) = fs::read_dir(folder) else {
        return;
    };
    let is_left = |metadata: &fs::Metadata| {
        let since = metadata.modified().map(|at| now.duration_since(at));
        metadata.is_file() && matches!(since, Ok(Ok(since)) if since >= LEFT_FOR)
    };
    for entry in entries.filter_map(Result::ok) {
        let is_temporary = entry.file_name().to_str().is_some_and(is_atlas_temporary);
        if is_temporary && entry.metadata().is_ok_and(|metadata| is_left(&metadata)) {
            let _ = fs::remove_file(entry.path());
        }
    }
}

/// Removes what lies beside `path` of the same record: its set-aside copies, and the temporaries of its
/// writes, one being written now included, as the record is not to be there any more.
pub fn remove_copies_of(path: &Path) {
    let Some((folder, name)) = path
        .parent()
        .zip(path.file_name().and_then(|name| name.to_str()))
    else {
        return;
    };
    let Ok(entries) = fs::read_dir(folder) else {
        return;
    };
    let is_copy = |other: &str| {
        let is_aside = other
            .strip_prefix(name)
            .is_some_and(|rest| rest.starts_with(MARKER) && set_aside_moment(other).is_some());
        is_aside || is_atlas_temporary_of(other, name)
    };
    for entry in entries.filter_map(Result::ok) {
        let is_file = entry.file_type().is_ok_and(|kind| kind.is_file());
        if is_file && entry.file_name().to_str().is_some_and(is_copy) {
            let _ = fs::remove_file(entry.path());
        }
    }
}

/// When a copy named `name` was set aside, or `None` for any other name.
fn set_aside_moment(name: &str) -> Option<u128> {
    let (original, suffix) = name.rsplit_once(MARKER)?;
    let mut parts = suffix.split('-');
    let (at, process, count) = (parts.next()?, parts.next()?, parts.next()?);
    let whole = |part: &str| !part.is_empty() && part.bytes().all(|byte| byte.is_ascii_digit());
    (!original.is_empty() && parts.next().is_none() && whole(process) && whole(count))
        .then(|| at.parse().ok())
        .flatten()
}

fn millis_since_epoch(moment: SystemTime) -> u128 {
    moment
        .duration_since(UNIX_EPOCH)
        .map_or(0, |since| since.as_millis())
}

#[cfg(test)]
mod tests {
    use super::{
        SET_ASIDE_KEPT, prune_set_aside, remove_copies_of, remove_left_temporaries, set_aside,
        set_aside_moment,
    };
    use std::fs;
    use std::time::{Duration, SystemTime};

    #[test]
    fn two_copies_of_one_file_set_aside_at_once_both_stay() {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("settings.json");
        fs::write(&path, "first").unwrap();
        let first = set_aside(&path).unwrap();
        fs::write(&path, "second").unwrap();
        let second = set_aside(&path).unwrap();

        assert_ne!(first, second);
        assert_eq!(fs::read_to_string(first).unwrap(), "first");
        assert_eq!(fs::read_to_string(second).unwrap(), "second");
        assert!(!path.exists());
    }

    #[test]
    fn a_copy_goes_after_thirty_days_and_no_other_file_does() {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("journal.json");
        fs::write(&path, "kept").unwrap();
        let copy = set_aside(&path).unwrap();
        let earlier_spelling = folder.path().join("grants.json.damaged-1700000000");
        let person = folder.path().join("notes.damaged-1-2-3.md.txt");
        fs::write(&earlier_spelling, "").unwrap();
        fs::write(&person, "").unwrap();

        prune_set_aside(folder.path(), SystemTime::now());
        assert!(copy.exists(), "a fresh copy stays");

        let later = SystemTime::now() + SET_ASIDE_KEPT + Duration::from_secs(60);
        prune_set_aside(folder.path(), later);
        assert!(!copy.exists());
        assert!(earlier_spelling.exists());
        assert!(person.exists());
        assert_eq!(set_aside_moment("a.json.damaged-12-3-4"), Some(12));
    }

    #[test]
    fn every_copy_of_one_record_goes_and_no_other_file() {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("a.json");
        let write = |name: &str| fs::write(folder.path().join(name), "x").unwrap();
        write("a.json");
        set_aside(&path).unwrap();
        write(&crate::next_atomic_temporary_name("a.json"));
        let others = [
            "a.json".to_string(),
            "a.json.damaged-mine".to_string(),
            "ba.json.damaged-1-2-3".to_string(),
            crate::next_atomic_temporary_name("ba.json"),
        ];
        for name in &others {
            write(name);
        }
        remove_copies_of(&path);
        let left = fs::read_dir(folder.path()).unwrap();
        let mut left: Vec<_> = left
            .map(|entry| entry.unwrap().file_name().into_string().unwrap())
            .collect();
        left.sort();
        let mut others = others.to_vec();
        others.sort();
        assert_eq!(left, others);
    }

    #[test]
    fn a_temporary_goes_once_no_write_can_still_use_it() {
        let folder = tempfile::tempdir().unwrap();
        let left = folder
            .path()
            .join(crate::next_atomic_temporary_name("a.json"));
        let own = folder.path().join("a.json");
        for file in [&left, &own] {
            fs::write(file, "x").unwrap();
        }
        let now = SystemTime::now();
        remove_left_temporaries(folder.path(), now);
        assert!(left.exists());
        remove_left_temporaries(folder.path(), now + Duration::from_hours(2));
        assert!(!left.exists() && own.exists());
    }
}
