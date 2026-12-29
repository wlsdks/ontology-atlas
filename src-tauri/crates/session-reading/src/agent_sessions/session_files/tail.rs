//! The onward read of a session file: the whole lines appended since the last read, at most
//! 256 KiB of one file a read and less when the session read's budget has less left, the rest
//! left for the next read; and the read back through a stretch an onward read skipped, newest
//! lines first. A whole line is never taken twice; a line still being written is left for the
//! next read, which takes it whole. Files are opened without following a link and read only when they are regular files; a
//! missing file is no error, only nothing to read.

use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::ops::Range;
use std::os::unix::fs::{MetadataExt, OpenOptionsExt};
use std::path::Path;

/// The most bytes one read takes of one file.
pub(crate) const READ_CAP_BYTES: u64 = 256 * 1024;

/// How far a file has been read. The next read starts at `offset`, the start of the first line
/// not yet taken whole; a file replaced or cut shorter is read again as a new one.
#[derive(Default)]
pub(crate) struct Cursor {
    offset: u64,
    /// Device and inode of the file read, so a replaced file is not read on from an old offset.
    identity: Option<(u64, u64)>,
    /// The last read skipped the bytes from here on and ended inside the line it began in, a line
    /// longer than a read: its rest is skipped too, never parsed from its middle.
    skipping_from: Option<u64>,
}

impl Cursor {
    /// Whether the skipped stretch has no end yet: the line it ends in is not read to its end.
    pub(crate) fn is_in_line(&self) -> bool {
        self.skipping_from.is_some()
    }
}

/// The whole lines one read took.
pub(crate) struct Appended {
    pub(crate) lines: Vec<u8>,
    /// The file is new to the cursor, or another file now stands in its place.
    pub(crate) first: bool,
    /// The bytes between the last read and these lines, never read: more was appended than one
    /// read takes, or this is the first read of a file larger than that.
    pub(crate) skipped: Option<Range<u64>>,
    /// The bytes this read took from the file, the partial line it left included.
    pub(crate) bytes_read: u64,
}

/// Opens `path` for reading only if it is a regular file reached without a link as its last
/// part. `None` when it is missing, a link, a folder, a pipe or unreadable.
pub(crate) fn open_regular(path: &Path) -> Option<(File, std::fs::Metadata)> {
    #[cfg(test)]
    opened::record(path);
    let file = std::fs::OpenOptions::new()
        .read(true)
        .custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK)
        .open(path)
        .ok()?;
    let meta = file.metadata().ok()?;
    meta.is_file().then_some((file, meta))
}

/// Which file this is, so a file put in another's place is not read on from its offset.
pub(super) fn identity(meta: &std::fs::Metadata) -> (u64, u64) {
    (meta.dev(), meta.ino())
}

/// The whole of a regular file of at most `cap` bytes; `None` when it is larger or not regular.
pub(crate) fn read_small(path: &Path, cap: u64) -> Option<Vec<u8>> {
    let (file, meta) = open_regular(path)?;
    if meta.len() > cap {
        return None;
    }
    let mut bytes = Vec::with_capacity(usize::try_from(meta.len()).ok()?);
    file.take(cap + 1).read_to_end(&mut bytes).ok()?;
    (bytes.len() as u64 <= cap).then_some(bytes)
}

/// `read_appended` taking no more than `budget` has left, lowered by the bytes read; nothing once
/// the budget is spent, so the cursor waits for the next read.
pub(crate) fn read_within(path: &Path, cursor: &mut Cursor, budget: &mut u64) -> Option<Appended> {
    if *budget == 0 {
        return None;
    }
    let appended = read_appended(path, cursor, *budget)?;
    *budget = budget.saturating_sub(appended.bytes_read);
    Some(appended)
}

/// The whole lines appended to `path` since `cursor`, at most `limit` bytes on from where the
/// read starts, moving the cursor to the start of the first line not yet taken whole. The first
/// read, and a read after more than `READ_CAP_BYTES` was appended, start at the last
/// `READ_CAP_BYTES` and drop the line they begin inside; `limit` never moves the start. `None`
/// when the file cannot be read. O(bytes read).
pub(crate) fn read_appended(path: &Path, cursor: &mut Cursor, limit: u64) -> Option<Appended> {
    let (mut file, meta) = open_regular(path)?;
    let identity = identity(&meta);
    let length = meta.len();
    let first = cursor.identity != Some(identity) || length < cursor.offset;
    if first {
        *cursor = Cursor {
            identity: Some(identity),
            ..Cursor::default()
        };
    }
    let start = if first || length - cursor.offset > READ_CAP_BYTES {
        length.saturating_sub(READ_CAP_BYTES).max(cursor.offset)
    } else {
        cursor.offset
    };
    if start > cursor.offset {
        cursor.skipping_from.get_or_insert(cursor.offset);
    }
    let taken = (length - start).min(limit);
    let mut bytes = Vec::with_capacity(usize::try_from(taken).ok()?);
    file.seek(SeekFrom::Start(start)).ok()?;
    file.take(taken).read_to_end(&mut bytes).ok()?;
    #[cfg(test)]
    opened::count_bytes(bytes.len());
    let bytes_read = bytes.len() as u64;
    let mut appended = Appended {
        lines: vec![],
        first,
        skipped: None,
        bytes_read,
    };

    // A read past skipped bytes may begin inside a line; that line is dropped whole.
    let first_whole = if let Some(from) = cursor.skipping_from {
        let line_end = bytes.iter().position(|byte| *byte == b'\n');
        let end = line_end.map_or(bytes.len(), |at| at + 1);
        appended.skipped = Some(from..start + end as u64);
        if line_end.is_none() {
            cursor.offset = start + bytes_read;
            return Some(appended);
        }
        cursor.skipping_from = None;
        end
    } else {
        0
    };
    let end = bytes
        .iter()
        .rposition(|byte| *byte == b'\n')
        .map_or(0, |last| last + 1)
        .max(first_whole);
    cursor.offset = start + end as u64;
    bytes.truncate(end);
    bytes.drain(..first_whole);
    appended.lines = bytes;
    Some(appended)
}

/// The whole lines at the end of `skipped`, a stretch an onward read of `cursor` passed over, and
/// lowers its end to where the first of them starts: about `READ_CAP_BYTES` a call, more when one
/// line is longer, never over `limit`. No line when `limit` ends inside the last one. `None` when
/// the file cannot be read or is no longer the cursor's. O(bytes read).
pub(crate) fn read_back(
    path: &Path,
    cursor: &Cursor,
    skipped: &mut Range<u64>,
    limit: u64,
) -> Option<ReadBack> {
    let (mut file, meta) = open_regular(path)?;
    if cursor.identity != Some(identity(&meta)) || meta.len() < skipped.end {
        return None;
    }
    let mut lines: Vec<u8> = vec![];
    let mut start = skipped.end;
    loop {
        let bytes_read = skipped.end - start;
        let size = READ_CAP_BYTES
            .min(start - skipped.start)
            .min(limit.saturating_sub(bytes_read));
        if size == 0 {
            return Some(ReadBack {
                lines: vec![],
                bytes_read,
            });
        }
        start -= size;
        let mut stretch = vec![0; usize::try_from(size).ok()?];
        file.seek(SeekFrom::Start(start)).ok()?;
        file.read_exact(&mut stretch).ok()?;
        #[cfg(test)]
        opened::count_bytes(stretch.len());
        let line_end = stretch.iter().position(|byte| *byte == b'\n');
        stretch.append(&mut lines);
        lines = stretch;
        // The skipped stretch starts at a line's start; any other start may lie inside one.
        let first_whole = if start == skipped.start {
            Some(0)
        } else {
            line_end.map(|at| at + 1).filter(|at| *at < lines.len())
        };
        if let Some(first_whole) = first_whole {
            let bytes_read = skipped.end - start;
            skipped.end = start + first_whole as u64;
            lines.drain(..first_whole);
            return Some(ReadBack { lines, bytes_read });
        }
    }
}

/// The whole lines one read back took.
pub(crate) struct ReadBack {
    pub(crate) lines: Vec<u8>,
    pub(crate) bytes_read: u64,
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
