use std::fs;
use std::io::Read;
use std::path::Path;

use super::Place;

pub(super) const HARNESS_TEXT_MAX_BYTES: u64 = 4 * 1024 * 1024;

pub(super) struct BoundedText {
    pub text: String,
    pub bytes: u64,
}

fn io_failure(relative: &Path, error: &std::io::Error) -> String {
    format!("harness-read-failed: {}: {error}", relative.display())
}

// The file already passed the allowlist on its canonical path, so a link swapped in afterwards
// fails here rather than being followed.
#[cfg(unix)]
pub(super) fn open_no_follow(root: &Path, relative: &Path) -> Result<fs::File, String> {
    use confined_files::directory_handles::{Refusal, open_file_at};

    let changed = || "harness-path-changed".to_string();
    let root_fd = confined_files::folder_entries::open_absolute_directory_no_follow(root)
        .map_err(|_| changed())?;
    let parent = confined_files::folder_entries::open_relative_directory(
        &root_fd,
        relative.parent().unwrap_or_else(|| Path::new("")),
    )
    .map_err(|_| changed())?
    .ok_or_else(changed)?;
    let name = std::ffi::CString::new(relative.file_name().ok_or_else(changed)?.as_encoded_bytes())
        .map_err(|_| changed())?;
    open_file_at(&parent, name.as_c_str()).map_err(|(refusal, error)| match refusal {
        Refusal::Missing | Refusal::Link => changed(),
        _ => io_failure(relative, &error),
    })
}

/// At most `max` bytes of a regular file, opened without following a link. A file over `max` gives
/// back only its first `head_when_over` bytes and says so. The error never carries file content.
pub(super) struct BoundedBytes {
    pub bytes: Vec<u8>,
    /// The whole file's size on disk.
    pub len: u64,
    pub over: bool,
}

pub(super) fn read_up_to(
    place: &Place,
    max: u64,
    head_when_over: u64,
) -> Result<BoundedBytes, String> {
    let relative = place.relative();
    let file = place.open()?;
    let metadata = file
        .metadata()
        .map_err(|error| io_failure(relative, &error))?;
    if !metadata.is_file() {
        return Err("harness-not-a-file".into());
    }
    let over = |file: fs::File| -> Result<BoundedBytes, String> {
        let mut head = Vec::new();
        file.take(head_when_over)
            .read_to_end(&mut head)
            .map_err(|error| io_failure(relative, &error))?;
        Ok(BoundedBytes {
            bytes: head,
            len: metadata.len(),
            over: true,
        })
    };
    if metadata.len() > max {
        return over(file);
    }
    let mut bytes = Vec::new();
    (&file)
        .take(max + 1)
        .read_to_end(&mut bytes)
        .map_err(|error| io_failure(relative, &error))?;
    if bytes.len() as u64 > max {
        bytes.truncate(usize::try_from(head_when_over).unwrap_or(usize::MAX));
        return Ok(BoundedBytes {
            bytes,
            len: metadata.len(),
            over: true,
        });
    }
    Ok(BoundedBytes {
        bytes,
        len: metadata.len(),
        over: false,
    })
}

/// Text with no NUL byte and valid UTF-8, or the code a harness read refuses it with.
pub(super) fn text_of(bytes: Vec<u8>) -> Result<String, String> {
    if bytes.contains(&0) {
        return Err("harness-not-text".into());
    }
    String::from_utf8(bytes).map_err(|_| "harness-not-text".to_string())
}

/// The error never carries file content.
pub(super) fn read_bounded_text(place: &Place) -> Result<BoundedText, String> {
    let read = read_up_to(place, HARNESS_TEXT_MAX_BYTES, 0)?;
    if read.over {
        return Err("harness-file-too-large".into());
    }
    Ok(BoundedText {
        text: text_of(read.bytes)?,
        bytes: read.len,
    })
}
