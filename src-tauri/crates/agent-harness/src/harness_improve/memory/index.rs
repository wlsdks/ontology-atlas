//! The memory index (`MEMORY.md`): its facts, the load limit a new line must stay under, and
//! whether a kind's note already exists in any form.

use super::super::contract::{ConfigFs, EntryKind, Kind, Reason};
use super::normal_form;
use super::note;
use confined_files::hex_digest as lower_hex;
use sha2::{Digest, Sha256};
use std::ffi::OsStr;
use std::io::Read;
use std::path::Path;

/// The index file Claude Code loads at every session start.
pub const MEMORY_INDEX: &str = "MEMORY.md";
/// Claude Code loads the index's first 200 lines or 25,000 bytes; a Keep stays under both.
pub const INDEX_LINE_LIMIT: u32 = 200;
pub const INDEX_BYTE_LIMIT: u64 = 25_000;

/// The index's lines, bytes and SHA-256 (lower hex); the text itself is never kept.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct IndexFacts {
    pub lines: u32,
    pub bytes: u64,
    pub sha256: String,
    /// Whether the last line has its line ending; an empty index counts as ended.
    pub ends_with_newline: bool,
}

/// Why a kind is held: no proposal shows and Keep refuses with `held`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Hold {
    /// `atlas-<kind>.md`, or the note of the kind sharing its cause, exists as a file, a link or
    /// anything else, in any case or form.
    NoteExists,
    /// The index is at the limit or the new line would reach it; `lines` is its count now.
    OverLimit { lines: u32, bytes: u64 },
}

pub(crate) fn sha256_hex(bytes: &[u8]) -> String {
    lower_hex(&Sha256::digest(bytes))
}

#[expect(
    clippy::naive_bytecount,
    reason = "three newline counts do not justify the bytecount dependency"
)]
/// Lines as Claude Code counts them: each line ending, plus a last line without one.
#[cfg(target_os = "macos")]
pub(crate) fn line_count(bytes: &[u8]) -> u32 {
    let endings = bytes.iter().filter(|byte| **byte == b'\n').count();
    let tail = usize::from(!bytes.is_empty() && !bytes.ends_with(b"\n"));
    u32::try_from(endings + tail).unwrap_or(u32::MAX)
}

#[expect(
    clippy::naive_bytecount,
    reason = "three newline counts do not justify the bytecount dependency"
)]
/// The index facts in one pass over `MEMORY.md` under `memory_folder`; `None` without an index.
pub fn index_facts(fs: &dyn ConfigFs, memory_folder: &Path) -> Result<Option<IndexFacts>, Reason> {
    let mut file = match fs.open_read(&memory_folder.join(MEMORY_INDEX)) {
        Ok(file) => file,
        Err(Reason::NotFound) => return Ok(None),
        Err(reason) => return Err(reason),
    };
    let mut hasher = Sha256::new();
    let mut facts = IndexFacts {
        ends_with_newline: true,
        ..IndexFacts::default()
    };
    let mut last = None;
    let mut buffer = [0_u8; 16 * 1024];
    loop {
        let read = file.read(&mut buffer).map_err(|_| Reason::Unreadable)?;
        if read == 0 {
            break;
        }
        let Some(chunk) = buffer.get(..read) else {
            return Err(Reason::Unreadable);
        };
        hasher.update(chunk);
        facts.bytes += read as u64;
        let endings = chunk.iter().filter(|byte| **byte == b'\n').count();
        facts.lines = facts
            .lines
            .saturating_add(u32::try_from(endings).unwrap_or(u32::MAX));
        last = chunk.last().copied();
    }
    if last.is_some_and(|byte| byte != b'\n') {
        facts.lines = facts.lines.saturating_add(1);
        facts.ends_with_newline = false;
    }
    facts.sha256 = lower_hex(&hasher.finalize());
    Ok(Some(facts))
}

/// Whether the index, `lines` and `bytes` now, would reach a limit once `added` bytes of one more
/// line are appended.
pub(crate) fn reaches_limit(lines: u32, bytes: u64, added: u64) -> bool {
    lines.saturating_add(1) >= INDEX_LINE_LIMIT || bytes.saturating_add(added) >= INDEX_BYTE_LIMIT
}

/// Whether `name` is `kind`'s note in any case or Hangul form.
pub(crate) fn names_note(name: &OsStr, kind: Kind) -> bool {
    let name = name.to_string_lossy();
    normal_form::compose(&name).to_lowercase() == kind.note_file()
}

/// Whether `line` is `wanted` once both are composed and a trailing `\r` is dropped.
#[cfg(target_os = "macos")]
pub(crate) fn same_line(line: &[u8], wanted: &str) -> bool {
    let line = line.strip_suffix(b"\r").unwrap_or(line);
    std::str::from_utf8(line)
        .is_ok_and(|line| normal_form::compose(line) == normal_form::compose(wanted))
}

/// Why `kind` is held in `memory_folder`, read through `fs`; `None` when a Keep could go ahead.
pub fn hold(
    fs: &dyn ConfigFs,
    memory_folder: &Path,
    kind: Kind,
    locale: &str,
) -> Result<Option<Hold>, Reason> {
    let entries = fs.read_dir(memory_folder)?;
    let twin = kind.same_cause();
    if entries.iter().any(|entry| {
        names_note(&entry.name, kind) || twin.is_some_and(|twin| names_note(&entry.name, twin))
    }) {
        return Ok(Some(Hold::NoteExists));
    }
    if entries.iter().any(|entry| {
        entry.name == OsStr::new(MEMORY_INDEX) && !matches!(entry.kind, EntryKind::File)
    }) {
        return Err(Reason::NotRegular);
    }
    let facts = index_facts(fs, memory_folder)?.unwrap_or_else(|| IndexFacts {
        ends_with_newline: true,
        ..IndexFacts::default()
    });
    let text = note::note_text(kind, locale).ok_or(Reason::Unreadable)?;
    let line = note::index_line(kind, &text);
    let added = line.len() as u64 + 1 + u64::from(!facts.ends_with_newline);
    if reaches_limit(facts.lines, facts.bytes, added) {
        return Ok(Some(Hold::OverLimit {
            lines: facts.lines,
            bytes: facts.bytes,
        }));
    }
    Ok(None)
}
