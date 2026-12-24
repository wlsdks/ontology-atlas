//! A store file replaced whole, so a crash leaves the old file or the new one and never a part.
//!
//! Local to this crate for now: `confined-files` is getting a shared durable-write helper, and this
//! one moves onto it once that lands.

use std::fs::{self, File};
use std::io;
use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering};

use confined_files::fault_points::{Operation, flush, perform, write_whole};
use confined_files::is_atlas_temporary;

/// The marker in a temporary file's name. A name holding it that this process did not write is
/// what a crash left, and [`sweep_partials`] removes it when the store is first used.
const PARTIAL_MARK: &str = ".partial-";

/// Writes `bytes` to a temporary file beside `path`, flushes it to the disk, renames it over
/// `path`, then flushes the folder so the rename survives a power cut. The folder flush is best
/// effort: Windows cannot open a folder as a file without backup rights, and NTFS journals the
/// rename itself.
pub(crate) fn write_durably(path: &Path, bytes: &[u8]) -> io::Result<()> {
    static NEXT: AtomicU64 = AtomicU64::new(0);
    let (Some(folder), Some(name)) = (path.parent(), path.file_name()) else {
        return Err(io::Error::other("a store file has no folder"));
    };
    perform(Operation::MakeFolder, folder, || fs::create_dir_all(folder))?;
    let partial = folder.join(format!(
        "{}{PARTIAL_MARK}{}-{}",
        name.to_string_lossy(),
        std::process::id(),
        NEXT.fetch_add(1, Ordering::Relaxed)
    ));
    let written = (|| {
        let mut file = perform(Operation::Create, &partial, || File::create(&partial))?;
        write_whole(&mut file, bytes, &partial)?;
        flush(&partial, || file.sync_all())?;
        drop(file);
        perform(Operation::Rename, path, || fs::rename(&partial, path))
    })();
    if written.is_err() {
        let _ = perform(Operation::Remove, &partial, || fs::remove_file(&partial));
    }
    written?;
    flush_folder(folder);
    Ok(())
}

#[cfg(unix)]
fn flush_folder(folder: &Path) {
    if let Ok(open) = File::open(folder) {
        let _ = flush(folder, || open.sync_all());
    }
}

#[cfg(not(unix))]
fn flush_folder(_folder: &Path) {}

/// Removes, from each of `folders`, every temporary file a write of another process left: one
/// whose name holds [`PARTIAL_MARK`] and names another process, the index's old `.partial` spelling,
/// and the open turn's mark's. Runs before this process writes there. Returns how many went.
pub(crate) fn sweep_partials(folders: &[&Path]) -> usize {
    let mine = format!("{PARTIAL_MARK}{}-", std::process::id());
    let mut removed = 0;
    for folder in folders {
        let Ok(entries) = fs::read_dir(folder) else {
            continue;
        };
        for entry in entries.flatten() {
            let Ok(name) = entry.file_name().into_string() else {
                continue;
            };
            let left = (name.contains(PARTIAL_MARK) && !name.contains(&mine))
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
