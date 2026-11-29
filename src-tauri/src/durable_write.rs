//! Replacing a whole file so a crash or power loss leaves either the old bytes or the new ones,
//! never a torn or empty file: the bytes go to a fresh temporary beside the target, which is
//! flushed to disk, renamed over the target and, where the system allows it, the folder is
//! flushed too so the rename itself survives.

use std::fs::{self, File, OpenOptions};
use std::io::{self, Write};
use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering};

/// Writes `bytes` to `target` durably. The temporary carries the name the vault-open sweep
/// recognises, so one a crash leaves behind is cleared later; it is created owner-only.
pub(crate) fn write_durably(target: &Path, bytes: &[u8]) -> io::Result<()> {
    let folder = target
        .parent()
        .filter(|folder| !folder.as_os_str().is_empty())
        .unwrap_or(Path::new("."));
    let name = target
        .file_name()
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "no file name"))?
        .to_string_lossy();
    let (temporary_path, mut temporary) = create_temporary(folder, &name)?;
    let written = (|| {
        temporary.write_all(bytes)?;
        temporary.sync_all()?;
        drop(temporary);
        fs::rename(&temporary_path, target)
    })();
    if written.is_err() {
        let _ = fs::remove_file(&temporary_path);
    }
    written?;
    flush_folder(folder);
    Ok(())
}

fn create_temporary(folder: &Path, name: &str) -> io::Result<(std::path::PathBuf, File)> {
    static SEQUENCE: AtomicU64 = AtomicU64::new(0);
    let nonce = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |elapsed| elapsed.as_nanos());
    for _ in 0..64 {
        let path = folder.join(crate::vault::temporary_files::names::atomic_temporary_name(
            name,
            std::process::id(),
            nonce,
            SEQUENCE.fetch_add(1, Ordering::Relaxed),
        ));
        let mut options = OpenOptions::new();
        options.write(true).create_new(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        match options.open(&path) {
            Ok(file) => return Ok((path, file)),
            Err(error) if error.kind() == io::ErrorKind::AlreadyExists => continue,
            Err(error) => return Err(error),
        }
    }
    Err(io::Error::new(
        io::ErrorKind::AlreadyExists,
        "no free temporary name",
    ))
}

/// Best effort: the rename is already done, and a folder that cannot be flushed changes
/// nothing a reader sees. Windows has no folder handle to flush; NTFS journals the rename.
fn flush_folder(folder: &Path) {
    #[cfg(unix)]
    if let Ok(handle) = File::open(folder) {
        let _ = handle.sync_all();
    }
    #[cfg(not(unix))]
    let _ = folder;
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch(label: &str) -> std::path::PathBuf {
        let base =
            std::env::temp_dir().join(format!("oatlas-durable-{label}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        fs::create_dir_all(&base).unwrap();
        base
    }

    #[test]
    fn a_replacement_leaves_only_the_new_bytes_and_no_temporary() {
        let base = scratch("replace");
        let target = base.join("journal.json");
        fs::write(&target, "old").unwrap();
        write_durably(&target, b"new").unwrap();
        assert_eq!(fs::read_to_string(&target).unwrap(), "new");
        let names: Vec<_> = fs::read_dir(&base)
            .unwrap()
            .map(|entry| entry.unwrap().file_name())
            .collect();
        assert_eq!(names, ["journal.json"]);
        let _ = fs::remove_dir_all(base);
    }

    /// Two writers of one target each use their own temporary, so neither renames the other's
    /// half-written bytes into place.
    #[test]
    fn concurrent_writers_never_share_a_temporary() {
        let base = scratch("concurrent");
        let target = base.join("journal.json");
        let contents: Vec<String> = (0..8).map(|n| format!("{n}").repeat(64 * 1024)).collect();
        std::thread::scope(|scope| {
            for text in &contents {
                let target = &target;
                scope.spawn(move || {
                    for _ in 0..8 {
                        write_durably(target, text.as_bytes()).unwrap();
                    }
                });
            }
        });
        let last = fs::read_to_string(&target).unwrap();
        assert!(contents.contains(&last), "a torn mix of writers was kept");
        let _ = fs::remove_dir_all(base);
    }

    #[cfg(unix)]
    #[test]
    fn the_file_is_owner_only() {
        use std::os::unix::fs::PermissionsExt;
        let base = scratch("mode");
        let target = base.join("journal.json");
        write_durably(&target, b"x").unwrap();
        assert_eq!(
            fs::metadata(&target).unwrap().permissions().mode() & 0o777,
            0o600
        );
        let _ = fs::remove_dir_all(base);
    }
}
