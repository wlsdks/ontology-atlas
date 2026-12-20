//! Opens one settings file below a base without following a link at any component below it,
//! and reads at most `SETTINGS_MAX_BYTES`. A failure is a code; it never carries file content.

use serde::Serialize;
use std::fs;
use std::io::{Read, Seek, SeekFrom};
use std::path::Path;
use std::time::UNIX_EPOCH;

pub(super) const SETTINGS_MAX_BYTES: u64 = 1024 * 1024;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub(crate) enum OpenFailure {
    Missing,
    Link,
    NotAFile,
    NotAFolder,
    PermissionDenied,
    TooLarge,
    Io,
}

pub(super) struct SettingsBytes {
    pub bytes: Vec<u8>,
    pub size: u64,
    pub modified_ms: Option<u64>,
}

#[cfg(test)]
thread_local! {
    pub(super) static OPENED: std::cell::RefCell<Vec<std::path::PathBuf>> =
        const { std::cell::RefCell::new(Vec::new()) };
}

fn io_failure(error: &std::io::Error) -> OpenFailure {
    match error.kind() {
        std::io::ErrorKind::NotFound => OpenFailure::Missing,
        std::io::ErrorKind::PermissionDenied => OpenFailure::PermissionDenied,
        _ => OpenFailure::Io,
    }
}

/// `base` is resolved first; `relative` names the folders and the file below it.
pub(super) fn read_settings_below(
    base: &Path,
    relative: &[&str],
) -> Result<SettingsBytes, OpenFailure> {
    #[cfg(test)]
    OPENED.with(|opened| {
        let mut path = base.to_path_buf();
        path.extend(relative);
        opened.borrow_mut().push(path);
    });
    let base = crate::verbatim::canonicalize(base).map_err(|error| io_failure(&error))?;
    let file = open_below(&base, relative)?;
    read_bounded(file)
}

/// At most the last `max_bytes` of one regular file below `base`, opened as `read_settings_below`
/// opens one and, on Unix, refused when it has another name (a hard link). A read that starts past
/// the file's start drops the partial line it begins in, so what is returned starts at a line.
/// O(`max_bytes`).
pub(super) fn read_tail_below(
    base: &Path,
    relative: &[&str],
    max_bytes: u64,
) -> Result<Vec<u8>, OpenFailure> {
    #[cfg(test)]
    OPENED.with(|opened| {
        let mut path = base.to_path_buf();
        path.extend(relative);
        opened.borrow_mut().push(path);
    });
    let base = crate::verbatim::canonicalize(base).map_err(|error| io_failure(&error))?;
    let mut file = open_below(&base, relative)?;
    let metadata = file.metadata().map_err(|error| io_failure(&error))?;
    if !metadata.is_file() {
        return Err(OpenFailure::NotAFile);
    }
    // A second name for the same file is a hard link: it could be another file Git keeps beside
    // this one (`config`), so a file with more than one name is refused as a link is. Only this
    // tail read checks it; settings files keep their own rules (`read_settings_below`).
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        if metadata.nlink() != 1 {
            return Err(OpenFailure::Link);
        }
    }
    let start = metadata.len().saturating_sub(max_bytes);
    // One byte before the cut says whether the cut falls at a line's start.
    let from = start.saturating_sub(1);
    file.seek(SeekFrom::Start(from))
        .map_err(|error| io_failure(&error))?;
    let mut bytes = Vec::new();
    file.take(max_bytes + (start - from))
        .read_to_end(&mut bytes)
        .map_err(|error| io_failure(&error))?;
    if start > 0 {
        let first_line_end = bytes.iter().position(|byte| *byte == b'\n');
        bytes.drain(..first_line_end.map_or(bytes.len(), |end| end + 1));
    }
    Ok(bytes)
}

fn read_bounded(file: fs::File) -> Result<SettingsBytes, OpenFailure> {
    let metadata = file.metadata().map_err(|error| io_failure(&error))?;
    if !metadata.is_file() {
        return Err(OpenFailure::NotAFile);
    }
    if metadata.len() > SETTINGS_MAX_BYTES {
        return Err(OpenFailure::TooLarge);
    }
    let mut bytes = Vec::new();
    file.take(SETTINGS_MAX_BYTES + 1)
        .read_to_end(&mut bytes)
        .map_err(|error| io_failure(&error))?;
    if bytes.len() as u64 > SETTINGS_MAX_BYTES {
        return Err(OpenFailure::TooLarge);
    }
    let modified_ms = metadata
        .modified()
        .ok()
        .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
        .map(|elapsed| elapsed.as_millis() as u64);
    Ok(SettingsBytes {
        size: bytes.len() as u64,
        bytes,
        modified_ms,
    })
}

/// Folders are opened only to walk through them (`FolderOpening::PassThrough`), so a folder that
/// grants search but not read (`0311`) is still passed.
#[cfg(unix)]
fn open_below(base: &Path, relative: &[&str]) -> Result<fs::File, OpenFailure> {
    use crate::directory_handles::{
        FolderOpening, Refusal, WalkError, open_file_at, open_folder_no_follow,
    };

    let Some((file_name, folders)) = relative.split_last() else {
        return Err(OpenFailure::Io);
    };
    let mut folder = base.to_path_buf();
    for name in folders {
        if name.contains('/') {
            return Err(OpenFailure::Io);
        }
        folder.push(name);
    }
    if file_name.contains('/') || file_name.as_bytes().contains(&0) {
        return Err(OpenFailure::Io);
    }
    let failure = |refusal: Refusal, error: &std::io::Error| match refusal {
        Refusal::Link => OpenFailure::Link,
        Refusal::NotAFolder => OpenFailure::NotAFolder,
        Refusal::Missing | Refusal::PermissionDenied | Refusal::Other => io_failure(error),
    };
    let parent =
        open_folder_no_follow(&folder, FolderOpening::PassThrough).map_err(
            |error| match error {
                WalkError::NotAbsolute | WalkError::UnsupportedComponent | WalkError::Root(_) => {
                    OpenFailure::Io
                }
                WalkError::Folder { refusal, error } => failure(refusal, &error),
            },
        )?;
    open_file_at(&parent, *file_name).map_err(|(refusal, error)| failure(refusal, &error))
}

#[cfg(windows)]
fn open_below(base: &Path, relative: &[&str]) -> Result<fs::File, OpenFailure> {
    use std::os::windows::fs::{MetadataExt, OpenOptionsExt};
    const FILE_FLAG_OPEN_REPARSE_POINT: u32 = 0x0020_0000;
    const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x0000_0400;

    let Some((file_name, folders)) = relative.split_last() else {
        return Err(OpenFailure::Io);
    };
    let mut path = base.to_path_buf();
    for folder in folders {
        path.push(folder);
        let metadata = fs::symlink_metadata(&path).map_err(|error| io_failure(&error))?;
        if metadata.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0 {
            return Err(OpenFailure::Link);
        }
        if !metadata.is_dir() {
            return Err(OpenFailure::NotAFolder);
        }
    }
    path.push(file_name);
    let file = fs::OpenOptions::new()
        .read(true)
        .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
        .open(&path)
        .map_err(|error| io_failure(&error))?;
    let metadata = file.metadata().map_err(|error| io_failure(&error))?;
    if metadata.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0 {
        return Err(OpenFailure::Link);
    }
    Ok(file)
}

#[cfg(not(any(unix, windows)))]
fn open_below(_base: &Path, _relative: &[&str]) -> Result<fs::File, OpenFailure> {
    Err(OpenFailure::Io)
}
