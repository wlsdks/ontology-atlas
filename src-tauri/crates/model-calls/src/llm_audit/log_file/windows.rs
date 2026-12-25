// The Windows twin of the `openat` walk. Windows has no `openat`, so the handle is
// checked after it is opened: not a reparse point, one link, and its final path is
// the expected path inside the vault. A junction anywhere above the log moves the
// final path, so it is caught here. The log is held without delete sharing, so it
// cannot be renamed or replaced while a line is added.

use crate::llm_audit::{SIDECAR_DIR, audit_log_path};
use crate::system_calls::windows::{file_information, final_path_name, try_lock_byte};
use atlas_contract::coded_error::coded;
use std::fs::{self, File, OpenOptions};
use std::io::{Seek, SeekFrom};
use std::os::windows::fs::{MetadataExt, OpenOptionsExt};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};
use windows_sys::Win32::Foundation::ERROR_SHARING_VIOLATION;
use windows_sys::Win32::Storage::FileSystem::{
    FILE_ATTRIBUTE_REPARSE_POINT, FILE_FLAG_OPEN_REPARSE_POINT, FILE_SHARE_READ, FILE_SHARE_WRITE,
};

/// One byte far past any real log, so the lock excludes other writers without
/// blocking the Settings screen that reads the lines.
const LOCK_OFFSET: u64 = 0x7FFF_FFFF_FFFF_FFFE;

fn is_reparse_point(metadata: &fs::Metadata) -> bool {
    metadata.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0
}

fn link_count(file: &File) -> Result<u32, String> {
    file_information(file)
        .map(|info| info.nNumberOfLinks)
        .map_err(|error| coded("audit-log-write-failed", error))
}

fn final_path(file: &File) -> Result<String, String> {
    final_path_name(file).map_err(|error| coded("audit-log-tampered", error))
}

/// Where the handle really is, its link count, and that it is a plain file.
pub(super) fn verify_handle(expected: &Path, file: &File) -> Result<(), String> {
    let metadata = file
        .metadata()
        .map_err(|err| coded("audit-log-tampered", err))?;
    if is_reparse_point(&metadata) || !metadata.is_file() {
        return Err(coded("audit-log-tampered", "a link or not a regular file"));
    }
    if link_count(file)? != 1 {
        return Err(coded("audit-log-tampered", "hard-linked from another path"));
    }
    let actual = final_path(file)?;
    if !actual.eq_ignore_ascii_case(&expected.to_string_lossy()) {
        return Err(coded(
            "audit-log-tampered",
            "the log resolves outside the vault's .ontology-atlas folder",
        ));
    }
    Ok(())
}

fn is_sharing_violation(error: &std::io::Error) -> bool {
    error
        .raw_os_error()
        .and_then(|code| u32::try_from(code).ok())
        .is_some_and(|code| code == ERROR_SHARING_VIOLATION)
}

pub(in crate::llm_audit) fn open_audit_file(
    canonical_vault: &Path,
    wait: Duration,
) -> Result<(PathBuf, File), String> {
    let sidecar = canonical_vault.join(SIDECAR_DIR);
    super::create_sidecar_folder(canonical_vault)?;
    let sidecar_metadata =
        fs::symlink_metadata(&sidecar).map_err(|err| coded("audit-log-write-failed", err))?;
    if is_reparse_point(&sidecar_metadata) || !sidecar_metadata.is_dir() {
        return Err(coded(
            "audit-log-tampered",
            ".ontology-atlas is a link or not a directory",
        ));
    }
    let path = audit_log_path(canonical_vault);
    let open = || {
        let opened = OpenOptions::new()
            .read(true)
            .write(true)
            .create(true)
            // No delete sharing: the path cannot be renamed or replaced while held.
            .share_mode(FILE_SHARE_READ | FILE_SHARE_WRITE)
            .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
            .open(&path);
        match opened {
            Ok(file) => Ok(Some(file)),
            // A virus scanner or a sync client reads the file and lets nobody write meanwhile.
            Err(error) if is_sharing_violation(&error) => Ok(None),
            Err(error) => Err(coded("audit-log-tampered", error)),
        }
    };
    let started = Instant::now();
    let mut file = super::within(wait, open)?;
    verify_handle(&path, &file)?;

    super::within(wait.saturating_sub(started.elapsed()), || {
        try_lock_byte(&file, LOCK_OFFSET)
            .map(|is_locked| is_locked.then_some(()))
            .map_err(|error| coded("audit-log-write-failed", error))
    })?;
    // Opened without append (a part of a line is taken back), so writes start at the end here.
    file.seek(SeekFrom::End(0))
        .map_err(|err| coded("audit-log-write-failed", err))?;
    Ok((path, file))
}
