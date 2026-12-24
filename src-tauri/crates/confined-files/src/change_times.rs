//! Which file systems move a file's change time on every write, so that an equal stamp proves an
//! unwritten file. FAT and exFAT keep none (macOS reports the modified time in its place, so
//! putting the modified time back puts the "change time" back too), and a network or unknown file
//! system answers with whatever its server or driver keeps.

/// Whether the file system macOS `statfs` (`f_fstypename`) or Windows `GetVolumeInformation` calls
/// `name` moves the change time on every write.
pub fn moves_change_time_by_name(name: &str) -> bool {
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

/// Never known here: Windows is asked through an open handle, by the index alone.
#[cfg(not(any(target_os = "macos", target_os = "linux")))]
pub fn moves_change_time(_path: &std::path::Path) -> bool {
    false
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

    #[cfg(any(target_os = "macos", target_os = "linux"))]
    #[test]
    fn the_volume_of_the_test_folder_is_known() {
        assert!(moves_change_time(&std::env::temp_dir()));
        assert!(!moves_change_time(std::path::Path::new("/nowhere/at/all")));
    }
}
