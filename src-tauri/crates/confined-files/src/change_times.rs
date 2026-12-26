//! Which file systems move a file's change time on every write, so that an equal stamp proves an
//! unwritten file. FAT and exFAT keep none (macOS reports the modified time in its place, so
//! putting the modified time back puts the "change time" back too), and a network or unknown file
//! system answers with whatever its server or driver keeps.

/// Whether the file system macOS `statfs` (`f_fstypename`) or Windows `GetVolumeInformation` calls
/// `name` moves the change time on every write.
#[cfg(any(target_os = "macos", windows, test))]
fn moves_change_time_by_name(name: &str) -> bool {
    ["apfs", "hfs", "ntfs", "refs"]
        .iter()
        .any(|known| name.eq_ignore_ascii_case(known))
}

/// Whether the file system Linux `statfs` numbers `magic` (`f_type`) does: ext2/3/4, btrfs, xfs,
/// and tmpfs (kept by the kernel itself).
#[cfg(any(target_os = "linux", test))]
fn moves_change_time_by_magic(magic: i64) -> bool {
    const EXT4: i64 = 0xEF53;
    const BTRFS: i64 = 0x9123_683E;
    const XFS: i64 = 0x5846_5342;
    const TMPFS: i64 = 0x0102_1994;
    matches!(magic, EXT4 | BTRFS | XFS | TMPFS)
}

/// Whether the file system holding `path` moves the change time on every write.
#[cfg(target_os = "macos")]
pub fn moves_change_time(path: &std::path::Path) -> bool {
    let Ok(info) = rustix::fs::statfs(path) else {
        return false;
    };
    let name: Vec<u8> = info
        .f_fstypename
        .iter()
        .take_while(|&&unit| unit != 0)
        .map(|&unit| unit.cast_unsigned())
        .collect();
    moves_change_time_by_name(&String::from_utf8_lossy(&name))
}

/// Whether the file system holding `path` moves the change time on every write.
#[cfg(target_os = "linux")]
pub fn moves_change_time(path: &std::path::Path) -> bool {
    rustix::fs::statfs(path).is_ok_and(|info| moves_change_time_by_magic(info.f_type))
}

/// Whether the file system holding `path` moves the change time on every write.
#[cfg(windows)]
pub fn moves_change_time(path: &std::path::Path) -> bool {
    use std::os::windows::fs::OpenOptionsExt;

    use windows_sys::Win32::Storage::FileSystem::{
        FILE_FLAG_BACKUP_SEMANTICS, FILE_READ_ATTRIBUTES,
    };

    std::fs::OpenOptions::new()
        .access_mode(FILE_READ_ATTRIBUTES)
        // Lets a folder open.
        .custom_flags(FILE_FLAG_BACKUP_SEMANTICS)
        .open(crate::literal_path::literal_path(path))
        .ok()
        .and_then(|file| file_system_name(&file))
        .is_some_and(|name| moves_change_time_by_name(&name))
}

/// Never known on any other system.
#[cfg(not(any(target_os = "macos", target_os = "linux", windows)))]
pub fn moves_change_time(_path: &std::path::Path) -> bool {
    false
}

/// The name of the file system holding the open file or folder ("NTFS", "ReFS", "exFAT", "FAT32").
#[cfg(windows)]
pub(crate) fn file_system_name(file: &std::fs::File) -> Option<String> {
    use std::os::windows::io::AsRawHandle;
    use std::ptr::null_mut;

    use windows_sys::Win32::Storage::FileSystem::GetVolumeInformationByHandleW;

    let mut name = [0u16; 64];
    let length = u32::try_from(name.len()).ok()?;
    // SAFETY: the handle stays open for the call; only the file-system name is asked for, into
    // `name` of `length` UTF-16 units, and every other out pointer is null.
    let read = unsafe {
        GetVolumeInformationByHandleW(
            file.as_raw_handle(),
            null_mut(),
            0,
            null_mut(),
            null_mut(),
            null_mut(),
            name.as_mut_ptr(),
            length,
        )
    };
    if read == 0 {
        return None;
    }
    let units = name.split(|&unit| unit == 0).next()?;
    Some(String::from_utf16_lossy(units))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_file_systems_that_move_the_change_time_on_every_write_are_known() {
        for name in ["apfs", "hfs", "NTFS", "ReFS"] {
            assert!(moves_change_time_by_name(name), "{name}");
        }
        for name in [
            "msdos", "exfat", "FAT32", "FAT", "exFAT", "smbfs", "nfs", "webdav", "afpfs", "", "zfs",
        ] {
            assert!(!moves_change_time_by_name(name), "{name}");
        }
        for magic in [0xEF53, 0x9123_683E, 0x5846_5342, 0x0102_1994] {
            assert!(moves_change_time_by_magic(magic), "{magic:#x}");
        }
        // vfat, exfat, nfs, cifs, smb2, fuse, overlayfs.
        for magic in [
            0x4d44,
            0x2011_BAB0,
            0x6969,
            0xFF53_4D42,
            0xFE53_4D42,
            0x6573_5546,
            0x794C_7630,
        ] {
            assert!(!moves_change_time_by_magic(magic), "{magic:#x}");
        }
    }

    #[test]
    fn the_volume_of_the_test_folder_is_known() {
        assert!(moves_change_time(&std::env::temp_dir()));
        assert!(!moves_change_time(std::path::Path::new("/nowhere/at/all")));
    }
}
