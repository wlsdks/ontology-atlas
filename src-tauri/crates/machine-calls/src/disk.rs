//! The room left on a disk.

use std::io;
use std::path::Path;

/// Bytes the current user may still write on the volume holding `path`, which must exist.
#[cfg(unix)]
pub fn free_space(path: &Path) -> io::Result<u64> {
    let stats = rustix::fs::statvfs(path)?;
    Ok(stats.f_bavail.saturating_mul(stats.f_frsize))
}

/// Bytes the current user may still write on the volume holding `path`, which must exist.
#[cfg(windows)]
pub fn free_space(path: &Path) -> io::Result<u64> {
    crate::windows::free_space(path)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_folder_s_disk_has_room_and_a_missing_path_is_an_error() {
        let folder = tempfile::tempdir().unwrap();
        assert!(free_space(folder.path()).unwrap() > 0);
        let missing = free_space(&folder.path().join("missing")).unwrap_err();
        assert_eq!(missing.kind(), io::ErrorKind::NotFound);
    }
}
