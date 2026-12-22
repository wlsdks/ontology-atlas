//! The room left on a disk, and which disk a folder is on.

use std::ffi::OsString;
use std::path::Path;

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Volume {
    /// Equal for two folders on one disk.
    pub id: OsString,
    pub free: u64,
}

/// The volume `path` is on, or will be once it is made.
pub(crate) fn volume(path: &Path) -> Option<Volume> {
    let at = path.ancestors().find(|dir| dir.exists())?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        let stat = rustix::fs::statvfs(at).ok()?;
        Some(Volume {
            id: std::fs::metadata(at).ok()?.dev().to_string().into(),
            free: stat.f_bavail.saturating_mul(stat.f_frsize),
        })
    }
    #[cfg(windows)]
    {
        let real = std::path::absolute(at).ok()?;
        Some(Volume {
            id: real.components().next()?.as_os_str().to_ascii_lowercase(),
            free: crate::system_calls::windows::free_disk_space(at).ok()?,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_folder_not_made_yet_is_on_the_disk_of_the_one_above_it() {
        let folder = tempfile::tempdir().unwrap();
        let here = volume(folder.path()).unwrap();
        let later = volume(&folder.path().join("not/made/yet")).unwrap();
        assert_eq!(here.id, later.id);
        assert!(here.free > 0);
    }
}
