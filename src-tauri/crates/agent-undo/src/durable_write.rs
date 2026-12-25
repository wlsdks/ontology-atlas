//! How the store writes its files: whole, so that a crash leaves the old one or the new one, and
//! readable by their owner alone, since they hold copies of notes that may be.

use std::fs::{self, File, OpenOptions};
use std::io;
use std::path::Path;

use confined_files::fault_points::{Operation, perform};
use confined_files::{is_atlas_temporary, write_file_durably};

/// The marker in the name of a temporary file that an older Atlas wrote. [`sweep_partials`]
/// removes what a crash left of them when the store is first used.
const PARTIAL_MARK: &str = ".partial-";

/// Replaces `path` with `bytes`, and makes its folder when there is none.
pub(crate) fn write_durably(path: &Path, bytes: &[u8]) -> io::Result<()> {
    let folder = path
        .parent()
        .ok_or_else(|| io::Error::other("a store file has no folder"))?;
    perform(Operation::MakeFolder, folder, || fs::create_dir_all(folder))?;
    // The file is whole either way; without its folder's flush a power cut may bring the old one back.
    let _ = write_file_durably(path, bytes)?;
    Ok(())
}

/// Opens the file at `path` to add to its end, and makes it when there is none.
pub(crate) fn open_to_append(path: &Path) -> io::Result<File> {
    let mut options = OpenOptions::new();
    options.create(true).append(true);
    make_for_its_owner_alone(&mut options);
    perform(Operation::Create, path, || options.open(path))
}

/// Opens an empty file at `path`, whatever was there.
pub(crate) fn create_empty(path: &Path) -> io::Result<File> {
    let mut options = OpenOptions::new();
    options.write(true).create(true).truncate(true);
    make_for_its_owner_alone(&mut options);
    perform(Operation::Create, path, || options.open(path))
}

#[cfg(unix)]
fn make_for_its_owner_alone(options: &mut OpenOptions) {
    std::os::unix::fs::OpenOptionsExt::mode(options, 0o600);
}

/// Windows gives a new file the access list of its folder.
#[cfg(not(unix))]
fn make_for_its_owner_alone(_options: &mut OpenOptions) {}

/// Removes, from each of `folders`, every temporary file that an ended write left, in the spelling of
/// today and in the older ones. Runs before this process writes there. Returns how many went.
pub(crate) fn sweep_partials(folders: &[&Path]) -> usize {
    let mut removed = 0;
    for folder in folders {
        let Ok(entries) = fs::read_dir(folder) else {
            continue;
        };
        for entry in entries.flatten() {
            let Ok(name) = entry.file_name().into_string() else {
                continue;
            };
            let left = name.contains(PARTIAL_MARK)
                || name.ends_with(".partial")
                || is_atlas_temporary(&name);
            let is_file = entry.file_type().is_ok_and(|kind| kind.is_file());
            if left && is_file && fs::remove_file(entry.path()).is_ok() {
                removed += 1;
            }
        }
    }
    removed
}
