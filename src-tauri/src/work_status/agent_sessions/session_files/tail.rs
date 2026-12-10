//! The onward read of a session file: the whole lines appended since the last read, at most
//! 256 KiB a read, never a byte read twice. Files are opened without following a link and read
//! only when they are regular files; a missing file is no error, only nothing to read.

use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::Path;

/// The most bytes one read takes of one file.
pub(crate) const READ_CAP_BYTES: u64 = 256 * 1024;

/// How far a file has been read. The next read starts at `offset`; a file replaced or cut
/// shorter is read again as a new one.
#[derive(Default)]
pub(crate) struct Cursor {
    offset: u64,
    /// Device and inode of the file read, so a replaced file is not read on from an old offset.
    identity: Option<(u64, u64)>,
    /// The last read ended inside a line: its rest is skipped, never parsed from its middle.
    in_line: bool,
}

/// The whole lines one read took.
pub(crate) struct Appended {
    pub(crate) lines: Vec<u8>,
    /// The read began at the file's first byte, so nothing earlier went unread.
    pub(crate) from_start: bool,
    /// Bytes between the last read and these were never read: more was appended than one read
    /// takes, or this is the first read of a file larger than that.
    pub(crate) skipped: bool,
}

/// Opens `path` for reading only if it is a regular file reached without a link as its last
/// part. `None` when it is missing, a link, a folder, a pipe or unreadable.
pub(crate) fn open_regular(path: &Path) -> Option<(File, std::fs::Metadata)> {
    #[cfg(test)]
    opened::record(path);
    let mut options = std::fs::OpenOptions::new();
    options.read(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK);
    }
    #[cfg(not(unix))]
    if std::fs::symlink_metadata(path)
        .ok()?
        .file_type()
        .is_symlink()
    {
        return None;
    }
    let file = options.open(path).ok()?;
    let meta = file.metadata().ok()?;
    meta.is_file().then_some((file, meta))
}

/// Which file this is, so a file put in another's place is not read on from its offset.
#[cfg(unix)]
fn identity(meta: &std::fs::Metadata) -> (u64, u64) {
    use std::os::unix::fs::MetadataExt;
    (meta.dev(), meta.ino())
}

/// Only macOS reads session files; elsewhere a cut file is the only replacement noticed.
#[cfg(not(unix))]
fn identity(_: &std::fs::Metadata) -> (u64, u64) {
    (0, 0)
}

/// The whole of a regular file of at most `cap` bytes; `None` when it is larger or not regular.
pub(crate) fn read_small(path: &Path, cap: u64) -> Option<Vec<u8>> {
    let (file, meta) = open_regular(path)?;
    if meta.len() > cap {
        return None;
    }
    let mut bytes = Vec::with_capacity(meta.len() as usize);
    file.take(cap + 1).read_to_end(&mut bytes).ok()?;
    (bytes.len() as u64 <= cap).then_some(bytes)
}

/// The whole lines appended to `path` since `cursor`, moving it to the end of what was read. The
/// first read, and a read after more than `READ_CAP_BYTES` was appended, take only the last
/// `READ_CAP_BYTES` and drop the line they begin inside. `None` when the file cannot be read.
pub(crate) fn read_appended(path: &Path, cursor: &mut Cursor) -> Option<Appended> {
    let (mut file, meta) = open_regular(path)?;
    let identity = identity(&meta);
    let first = cursor.identity != Some(identity) || meta.len() < cursor.offset;
    if first {
        *cursor = Cursor {
            identity: Some(identity),
            ..Cursor::default()
        };
    }
    let length = meta.len();
    let start = if first || length - cursor.offset > READ_CAP_BYTES {
        length.saturating_sub(READ_CAP_BYTES).max(cursor.offset)
    } else {
        cursor.offset
    };
    let skipped = start > cursor.offset;
    let from_start = start == 0;
    let mut bytes = Vec::with_capacity((length - start) as usize);
    file.seek(SeekFrom::Start(start)).ok()?;
    file.take(length - start).read_to_end(&mut bytes).ok()?;
    #[cfg(test)]
    opened::count_bytes(bytes.len());
    cursor.offset = start + bytes.len() as u64;

    // A read past skipped bytes may begin inside a line; that line is dropped whole.
    let mut lines = bytes;
    if skipped || cursor.in_line {
        match lines.iter().position(|byte| *byte == b'\n') {
            Some(end) => {
                lines.drain(..=end);
            }
            None => {
                cursor.in_line = true;
                return Some(Appended {
                    lines: vec![],
                    from_start,
                    skipped,
                });
            }
        }
    }
    match lines.iter().rposition(|byte| *byte == b'\n') {
        Some(end) => {
            cursor.in_line = end + 1 < lines.len();
            lines.truncate(end + 1);
        }
        None => {
            cursor.in_line = !lines.is_empty();
            lines.clear();
        }
    }
    Some(Appended {
        lines,
        from_start,
        skipped,
    })
}

/// Which files the tests saw opened and how many bytes were read, on this thread.
#[cfg(test)]
pub(crate) mod opened {
    use std::cell::RefCell;
    use std::path::{Path, PathBuf};

    thread_local! {
        static OPENED: RefCell<Vec<PathBuf>> = const { RefCell::new(Vec::new()) };
        static BYTES: RefCell<usize> = const { RefCell::new(0) };
    }

    pub(crate) fn record(path: &Path) {
        OPENED.with(|opened| opened.borrow_mut().push(path.to_path_buf()));
    }

    pub(crate) fn count_bytes(count: usize) {
        BYTES.with(|bytes| *bytes.borrow_mut() += count);
    }

    /// The paths asked to open and the bytes read since the last call, which starts both again.
    pub(crate) fn take() -> (Vec<PathBuf>, usize) {
        (
            OPENED.with(|opened| std::mem::take(&mut *opened.borrow_mut())),
            BYTES.with(|bytes| std::mem::take(&mut *bytes.borrow_mut())),
        )
    }
}
