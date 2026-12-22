//! Windows has no `openat`, so each check opens the path itself without
//! following a final link and reads the handle: volume serial and file index
//! for identity, link count, reparse attribute and change time.

use std::fs::{self, File, OpenOptions};
use std::io;
use std::os::windows::fs::OpenOptionsExt;
use std::path::Path;
use windows_sys::Win32::Storage::FileSystem::{
    FILE_ATTRIBUTE_REPARSE_POINT, FILE_FLAG_BACKUP_SEMANTICS, FILE_FLAG_OPEN_REPARSE_POINT,
    FILE_READ_ATTRIBUTES, FILE_SHARE_DELETE, FILE_SHARE_READ, FILE_SHARE_WRITE,
};

/// Every sharing flag: reading never stops the writer, a rename or a delete.
/// A change is caught by comparing entries, as on Unix.
const SHARE_ALL: u32 = FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE;

pub(super) struct Entry {
    pub(super) meta: fs::Metadata,
    pub(super) volume: u64,
    pub(super) index: u64,
    pub(super) links: u32,
    pub(super) changed: i64,
    pub(super) usn: i64,
    pub(super) reparse: bool,
}

/// The file's last change-journal number. Write and change times tick about every
/// 15 ms, so a same-size rewrite inside one tick leaves them equal; NTFS gives the
/// rewrite a new number. 0 where the volume keeps no journal.
fn usn(file: &File) -> i64 {
    let Some((record, returned)) = crate::system_calls::windows::usn_record(file) else {
        return 0;
    };
    // USN_RECORD_V2 keeps `Usn` at byte 24; V3, with 128-bit file ids, at byte 40.
    let major = record.first().map_or(0, |word| (word >> 32) & 0xFFFF);
    let word = if major == 3 { 5 } else { 3 };
    if returned < (word + 1) * 8 {
        return 0;
    }
    record.get(word).map_or(0, |usn| usn.cast_signed())
}

pub(super) fn entry_of(file: &File) -> io::Result<Entry> {
    let meta = file.metadata()?;
    let info = crate::system_calls::windows::file_information(file)?;
    let basic = crate::system_calls::windows::file_basic_information(file)?;
    Ok(Entry {
        meta,
        volume: u64::from(info.dwVolumeSerialNumber),
        index: (u64::from(info.nFileIndexHigh) << 32) | u64::from(info.nFileIndexLow),
        links: info.nNumberOfLinks,
        changed: basic.ChangeTime,
        usn: usn(file),
        reparse: info.dwFileAttributes & FILE_ATTRIBUTE_REPARSE_POINT != 0,
    })
}

/// The entry at `path`; with `follow` false a link or junction is read as itself.
pub(super) fn entry_at(path: &Path, follow: bool) -> io::Result<Entry> {
    let mut flags = FILE_FLAG_BACKUP_SEMANTICS;
    if !follow {
        flags |= FILE_FLAG_OPEN_REPARSE_POINT;
    }
    let file = OpenOptions::new()
        .access_mode(FILE_READ_ATTRIBUTES)
        .share_mode(SHARE_ALL)
        .custom_flags(flags)
        .open(path)?;
    entry_of(&file)
}

/// The log, opened as itself if it is a link so the stamp check refuses it.
pub(super) fn open_log(path: &Path) -> io::Result<File> {
    OpenOptions::new()
        .read(true)
        .share_mode(SHARE_ALL)
        .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
        .open(path)
}
