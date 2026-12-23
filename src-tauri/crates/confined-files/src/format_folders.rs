//! A derived file of a later format lives in a folder named by its format number, so two builds of
//! Atlas keep two copies and neither discards the other's. Another format's folder goes once no
//! build opened it for [`OTHER_FORMAT_KEPT`] (`docs/architecture/detail/persistence.md` 2.1, Q53).

use std::ffi::OsStr;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

const OTHER_FORMAT_KEPT: Duration = Duration::from_hours(720);

/// [`prune_unopened_folder`] for each folder of `formats` named by a format number other than
/// `own`.
pub fn prune_other_formats(formats: &Path, own: u32, files: &[&str], now: SystemTime) {
    for folder in other_formats(formats, own) {
        prune_unopened_folder(&folder, files, now);
    }
}

/// Removes `folder` when its files are all `files` and were all last written too long before
/// `now`. A folder holding any other name is left whole.
pub fn prune_unopened_folder(folder: &Path, files: &[&str], now: SystemTime) {
    let Ok(entries) = fs::read_dir(folder) else {
        return;
    };
    let held: Vec<_> = entries.collect();
    let only_unopened_files = held.iter().all(|entry| {
        entry.as_ref().is_ok_and(|entry| {
            files.iter().any(|name| entry.file_name() == *name) && is_unopened(&entry.path(), now)
        })
    });
    if held.is_empty() || !only_unopened_files {
        return;
    }
    for entry in held.iter().flatten() {
        let _ = fs::remove_file(entry.path());
    }
    let _ = fs::remove_dir(folder);
}

/// Dates `file`, in this build's own format folder, as opened at `now`: what a build of another
/// format judges the folder by.
pub fn mark_opened(file: &Path, now: SystemTime) {
    if let Ok(file) = fs::File::options().write(true).open(file) {
        let _ = file.set_modified(now);
    }
}

/// Removes every other format's folder at once, whatever it holds: the person asked for the
/// deletion of what is kept there.
pub fn remove_other_formats(formats: &Path, own: u32) -> io::Result<()> {
    for folder in other_formats(formats, own) {
        fs::remove_dir_all(folder)?;
    }
    Ok(())
}

fn other_formats(formats: &Path, own: u32) -> Vec<PathBuf> {
    let Ok(folders) = fs::read_dir(formats) else {
        return Vec::new();
    };
    folders
        .flatten()
        .filter(|folder| {
            folder.file_type().is_ok_and(|kind| kind.is_dir())
                && is_another_format(&folder.file_name(), own)
        })
        .map(|folder| folder.path())
        .collect()
}

fn is_another_format(name: &OsStr, own: u32) -> bool {
    name.to_str()
        .filter(|name| !name.starts_with('0') && name.bytes().all(|byte| byte.is_ascii_digit()))
        .and_then(|name| name.parse::<u32>().ok())
        .is_some_and(|format| format != own)
}

fn is_unopened(file: &Path, now: SystemTime) -> bool {
    fs::symlink_metadata(file)
        .ok()
        .filter(fs::Metadata::is_file)
        .and_then(|metadata| metadata.modified().ok())
        .and_then(|written| now.duration_since(written).ok())
        .is_some_and(|age| age > OTHER_FORMAT_KEPT)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn another_formats_folder_goes_once_unopened_for_thirty_days_and_holding_only_known_files() {
        let place = tempfile::tempdir().unwrap();
        let days = |count: u64| Duration::from_hours(24 * count);
        let now = SystemTime::now() + days(31);
        for file in [
            "1/scan.json",
            "2/scan.json",
            "3/scan.json",
            "3/lock",
            "4/scan.json",
            "4/a-name-this-build-does-not-know",
            "notes/scan.json",
        ] {
            let path = place.path().join(file);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(path, "{}").unwrap();
        }
        mark_opened(&place.path().join("3/lock"), now - days(29));

        prune_other_formats(place.path(), 1, &["scan.json", "lock"], now);

        let mut left: Vec<String> = fs::read_dir(place.path())
            .unwrap()
            .flatten()
            .map(|entry| entry.file_name().to_string_lossy().into_owned())
            .collect();
        left.sort();
        assert_eq!(left, ["1", "3", "4", "notes"]);
        assert_eq!(fs::read_dir(place.path().join("3")).unwrap().count(), 2);
        assert_eq!(fs::read_dir(place.path().join("4")).unwrap().count(), 2);

        remove_other_formats(place.path(), 1).unwrap();
        assert!(place.path().join("1").exists() && place.path().join("notes").exists());
        assert!(!place.path().join("3").exists() && !place.path().join("4").exists());
    }
}
