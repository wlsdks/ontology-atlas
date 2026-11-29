// The Windows twin of the `openat` walk. Windows has no `openat`, so the handle is
// checked after it is opened: not a reparse point, one link, and its final path is
// the expected path inside the vault. A junction anywhere above the log moves the
// final path, so it is caught here. The log is held without delete sharing, so it
// cannot be renamed or replaced while a reservation holds it.

use super::{AUDIT_LOCK_RETRIES, AUDIT_LOCK_RETRY_PAUSE};
use crate::coded_error::coded;
use crate::llm_audit::{audit_log_path, SIDECAR_DIR};
use crate::system_calls::windows::{file_information, final_path_name, try_lock_byte};
use std::fs::{self, File, OpenOptions};
use std::io::{Seek, SeekFrom};
use std::os::windows::fs::{MetadataExt, OpenOptionsExt};
use std::path::{Path, PathBuf};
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

fn try_lock(file: &File) -> std::io::Result<bool> {
    try_lock_byte(file, LOCK_OFFSET)
}

pub(in crate::llm_audit) fn open_audit_file(
    canonical_vault: &Path,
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
    let mut file = OpenOptions::new()
        .read(true)
        .write(true)
        .create(true)
        // No delete sharing: the path cannot be renamed or replaced while held.
        .share_mode(FILE_SHARE_READ | FILE_SHARE_WRITE)
        .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
        .open(&path)
        .map_err(|err| coded("audit-log-tampered", err))?;
    verify_handle(&path, &file)?;

    let mut retries = 0;
    loop {
        match try_lock(&file) {
            Ok(true) => break,
            Ok(false) if retries == AUDIT_LOCK_RETRIES => {
                return Err(coded("audit-log-busy", ""));
            }
            Ok(false) => {
                retries += 1;
                std::thread::sleep(AUDIT_LOCK_RETRY_PAUSE);
            }
            Err(error) => return Err(coded("audit-log-write-failed", error)),
        }
    }
    // Opened without append (finalize truncates), so writes start at the end here.
    file.seek(SeekFrom::End(0))
        .map_err(|err| coded("audit-log-write-failed", err))?;
    Ok((path, file))
}
