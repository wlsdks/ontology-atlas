#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]
use super::scope::{canonical_root, resolve_existing_inside};
use serde::Serialize;
use std::fs;
use std::io::Read;
use std::path::Path;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct TauriTextFile {
    text: String,
    last_modified: i64,
}

#[cfg(test)]
impl TauriTextFile {
    pub(crate) fn last_modified(&self) -> i64 {
        self.last_modified
    }

    pub(crate) fn text(&self) -> &str {
        &self.text
    }
}

#[tauri::command(async)]
pub(crate) fn read_vault_text_file(
    root_path: String,
    relative_path: String,
) -> Result<TauriTextFile, String> {
    crate::blocking::in_place(|| read_vault_text_file_pausing(&root_path, &relative_path, &|_| {}))
}

/// [`read_vault_text_file`], with `after_read` called between the read and the second look at
/// the file; a test parks a racing edit there.
fn read_vault_text_file_pausing(
    root_path: &str,
    relative_path: &str,
    after_read: &dyn Fn(usize),
) -> Result<TauriTextFile, String> {
    let path = resolve_existing_inside(root_path, relative_path)?;
    let vault = open_vault(&canonical_root(root_path)?)?;
    refuse_note_too_large(&vault, &path)?;
    let (text, last_modified) = read_text_snapshot(&vault, &path, after_read)?;
    Ok(TauriTextFile {
        text,
        last_modified,
    })
}

/// A Markdown note over the size the folder holds is refused before a byte of it is read; other
/// vault files, such as the append-only records, have no such limit.
const NOTE_TOO_LARGE: &str = "note-too-large";

fn refuse_note_too_large(vault: &::confined_files::VaultRoot, path: &Path) -> Result<(), String> {
    let is_note = path
        .extension()
        .is_some_and(|extension| extension.eq_ignore_ascii_case("md"));
    let stamp = path
        .strip_prefix(vault.path())
        .ok()
        .filter(|_| is_note)
        .and_then(|relative| vault.confined_file(relative))
        .and_then(|file| file.stamp().ok().flatten());
    match stamp {
        Some(stamp) if stamp.size() > ::confined_files::VAULT_NOTE_MAX_BYTES => {
            Err(NOTE_TOO_LARGE.to_string())
        }
        _ => Ok(()),
    }
}

fn open_vault(root: &Path) -> Result<::confined_files::VaultRoot, String> {
    ::confined_files::VaultRoot::open(root).map_err(|err| err.to_string())
}

/// The text of `path` (canonical, inside `vault`) and the modification time of the very version
/// the text came from. Reading and then asking the path for its time can pair old text with the
/// time of a write that landed in between, and a later save checked against that time would
/// overwrite the newer text; the snapshot looks at the open file before and after the read.
fn read_text_snapshot(
    vault: &::confined_files::VaultRoot,
    path: &Path,
    after_read: &dyn Fn(usize),
) -> Result<(String, i64), String> {
    let file = path
        .strip_prefix(vault.path())
        .ok()
        .and_then(|relative| vault.confined_file(relative))
        .ok_or_else(|| String::from("resolved path must stay inside the selected vault"))?;
    #[cfg(test)]
    let snapshot = file.read_snapshot_pausing(after_read);
    #[cfg(not(test))]
    let snapshot = {
        let _ = after_read;
        file.read_snapshot()
    };
    let snapshot = snapshot
        .map_err(|err| err.to_string())?
        // Gone between the containment check and the open, or not a regular file: the same
        // answer a missing file gets, which the WebView reads as one.
        .ok_or_else(|| std::io::Error::from_raw_os_error(2).to_string())?;
    // Signed: a file last changed before 1970 has a negative time and is still read.
    let last_modified = snapshot.stamp.modified_whole_milliseconds();
    // `fs::read_to_string`'s own words, which the WebView recognises as a file that is not UTF-8.
    let text = String::from_utf8(snapshot.bytes)
        .map_err(|_| String::from("stream did not contain valid UTF-8"))?;
    Ok((text, last_modified))
}

#[tauri::command(async)]
pub(crate) fn read_vault_text_tail(
    root_path: String,
    relative_path: String,
    max_lines: usize,
) -> Result<String, String> {
    crate::blocking::in_place(|| {
        let path = resolve_existing_inside(&root_path, &relative_path)?;
        read_text_tail(&path, max_lines, MAX_TEXT_TAIL_BYTES).map_err(|err| err.to_string())
    })
}

const MAX_TEXT_TAIL_BYTES: u64 = 1024 * 1024;

#[expect(
    clippy::naive_bytecount,
    reason = "three newline counts do not justify the bytecount dependency"
)]
fn read_text_tail(path: &Path, max_lines: usize, max_bytes: u64) -> std::io::Result<String> {
    use std::io::{Seek, SeekFrom};
    const CHUNK_BYTES: usize = 16 * 1024;

    let mut file = fs::File::open(path)?;
    let end = file.metadata()?.len();
    let floor = end.saturating_sub(max_bytes);
    let mut start = end;
    let mut newlines = 0;
    let mut chunks: Vec<Vec<u8>> = Vec::new();
    while start > floor && newlines <= max_lines {
        let from = start.saturating_sub(CHUNK_BYTES as u64).max(floor);
        let length =
            usize::try_from(start - from).map_or(CHUNK_BYTES, |left| left.min(CHUNK_BYTES));
        let mut chunk = vec![0_u8; length];
        file.seek(SeekFrom::Start(from))?;
        file.read_exact(&mut chunk)?;
        newlines += chunk.iter().filter(|byte| **byte == b'\n').count();
        chunks.push(chunk);
        start = from;
    }
    let tail: Vec<u8> = chunks.into_iter().rev().flatten().collect();
    let text = String::from_utf8_lossy(&tail);
    let mut lines: Vec<&str> = text.lines().collect();
    if start > 0 && !lines.is_empty() {
        lines.remove(0);
    }
    let keep = lines.len().saturating_sub(max_lines);
    Ok(lines.get(keep..).unwrap_or_default().join("\n"))
}

/// An i64 LE mtime (negative before 1970), then raw bytes: a serde `Vec<u8>` is one JSON number
/// per byte.
#[tauri::command(async)]
pub(crate) fn read_vault_binary_file(
    root_path: String,
    relative_path: String,
) -> Result<tauri::ipc::Response, String> {
    crate::blocking::in_place(|| {
        let path = resolve_existing_inside(&root_path, &relative_path)?;
        read_stamped_bytes(&path).map(tauri::ipc::Response::new)
    })
}

/// The integer the WebView gets as a file's `lastModified`, as
/// `confined_files::FileStamp::modified_whole_milliseconds` gives it.
pub(crate) use ::confined_files::epoch_milliseconds as whole_milliseconds_since_epoch;

/// The most a file read whole for the page may hold: the limit of an original in the Library.
const BINARY_MAX_BYTES: u64 = raw_source_text::SOURCE_MAX_BYTES;
const BINARY_TOO_LARGE: &str = "vault-file-too-large";

fn read_stamped_bytes(path: &Path) -> Result<Vec<u8>, String> {
    let file = fs::File::open(path).map_err(|err| err.to_string())?;
    let metadata = file.metadata().map_err(|err| err.to_string())?;
    if metadata.len() > BINARY_MAX_BYTES {
        return Err(BINARY_TOO_LARGE.to_string());
    }
    let modified = metadata.modified().map_err(|err| err.to_string())?;
    let last_modified = whole_milliseconds_since_epoch(modified);
    read_within(file, BINARY_MAX_BYTES, last_modified.to_le_bytes().to_vec())
}

/// `start`, then all of `reader`, refused once it holds more than `max_bytes`: a file can grow after
/// its size was asked.
fn read_within(reader: impl Read, max_bytes: u64, mut start: Vec<u8>) -> Result<Vec<u8>, String> {
    let read = reader
        .take(max_bytes + 1)
        .read_to_end(&mut start)
        .map_err(|err| err.to_string())?;
    if u64::try_from(read).is_ok_and(|read| read <= max_bytes) {
        Ok(start)
    } else {
        Err(BINARY_TOO_LARGE.to_string())
    }
}

#[cfg(test)]
mod tests {
    use std::io::Read;

    #[test]
    fn a_binary_read_is_the_mtime_then_the_raw_bytes() {
        let dir_temp = tempfile::tempdir().expect("a temporary folder");
        let dir = dir_temp.path().join("atlas-binary-read");
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("figure.png");
        let body: Vec<u8> = (0..=255).collect();
        std::fs::write(&file, &body).unwrap();

        let stamped = super::read_stamped_bytes(&file).unwrap();

        let (stamp, bytes) = stamped.split_at(8);
        assert_eq!(bytes, body.as_slice());
        let expected = crate::vault::walk::metadata_mtime_ms(&file).unwrap();
        assert_eq!(
            u128::try_from(i64::from_le_bytes(stamp.try_into().unwrap())),
            Ok(expected)
        );
    }

    /// A sparse file can claim any size, and a page that shows a picture reads it without asking its
    /// size, so an unlimited read let one planted file fill the memory of the whole computer.
    #[test]
    fn a_file_over_the_limit_is_refused_unread_however_large_it_says_it_is() {
        let dir_temp = tempfile::tempdir().expect("a temporary folder");
        let file = dir_temp.path().join("sparse.png");
        let sparse = std::fs::File::create(&file).unwrap();
        let sizes = [super::BINARY_MAX_BYTES + 1, 1 << 40];
        // Windows sets aside the whole size, which its disk has no room for past the first.
        let claimed = if cfg!(windows) {
            &sizes[..1]
        } else {
            &sizes[..]
        };
        for &size in claimed {
            sparse.set_len(size).unwrap();
            assert_eq!(
                super::read_stamped_bytes(&file).unwrap_err(),
                super::BINARY_TOO_LARGE,
                "{size}"
            );
        }
    }

    /// The size is asked before the read, so a file that grows after it is stopped by the read.
    #[test]
    fn a_read_stops_one_byte_past_the_limit_and_takes_a_file_exactly_at_it() {
        let mut file = std::io::repeat(7).take(4);
        assert_eq!(
            super::read_within(&mut file, 4, vec![1]),
            Ok(vec![1, 7, 7, 7, 7])
        );

        let mut grown = std::io::repeat(7).take(1000);
        assert_eq!(
            super::read_within(&mut grown, 4, vec![1]),
            Err(super::BINARY_TOO_LARGE.to_string())
        );
        assert_eq!(grown.limit(), 995, "the rest stays unread");
    }

    /// The note a screen shows comes only from the folder it opened: a name that climbs out, a
    /// whole path, a link that leads out and a note over the size limit are refused, and the
    /// refusal carries no text of what they name.
    #[test]
    fn a_note_outside_the_folder_or_over_the_limit_is_refused_unread() {
        let base_temp = tempfile::tempdir().expect("a temporary folder");
        let base = base_temp.path();
        let vault = base.join("vault");
        std::fs::create_dir_all(vault.join("notes")).unwrap();
        std::fs::write(base.join("outside.md"), "planted secret").unwrap();
        std::fs::write(vault.join("notes/kept.md"), "kept").unwrap();
        std::fs::File::create(vault.join("notes/large.md"))
            .unwrap()
            .set_len(::confined_files::VAULT_NOTE_MAX_BYTES + 1)
            .unwrap();
        let read =
            |path: &str| super::read_vault_text_file(vault.to_string_lossy().into(), path.into());

        assert_eq!(read("notes/kept.md").unwrap().text, "kept");
        assert_eq!(
            read("notes/large.md").unwrap_err(),
            super::NOTE_TOO_LARGE,
            "a note over the limit"
        );
        // Windows makes a link only for an administrator, so it has no such path to refuse here.
        let leaving = [
            "../outside.md",
            "notes/../../outside.md",
            "/etc/hosts",
            #[cfg(unix)]
            "notes/x.md",
        ];
        #[cfg(unix)]
        std::os::unix::fs::symlink("../../outside.md", vault.join("notes/x.md")).unwrap();
        for path in leaving {
            let refused = read(path).expect_err(path);
            assert!(!refused.contains("planted secret"), "{path}: {refused}");
        }
    }

    /// A save is checked against the time a read returned, so a read must never pair the text of
    /// one version with the time of a later one: the save would then overwrite the later text.
    #[test]
    fn a_write_between_the_read_and_its_stamp_is_never_paired_with_the_old_text() {
        let dir_temp = tempfile::tempdir().expect("a temporary folder");
        let dir = dir_temp.path().join("atlas-stable-read");
        std::fs::create_dir_all(&dir).unwrap();
        let note = dir.join("note.md");
        std::fs::write(&note, "old").unwrap();
        std::fs::File::options()
            .write(true)
            .open(&note)
            .unwrap()
            .set_modified(std::time::UNIX_EPOCH + std::time::Duration::from_hours(271_752))
            .unwrap();
        let writes = std::cell::Cell::new(0);

        let read =
            super::read_vault_text_file_pausing(&dir.to_string_lossy(), "note.md", &|attempt| {
                if attempt == 0 {
                    std::fs::write(&note, "the newer text").unwrap();
                    writes.set(writes.get() + 1);
                }
            })
            .unwrap();

        assert_eq!(writes.get(), 1, "the racing write did not run");
        assert_eq!(read.text, "the newer text");
        assert_eq!(
            u128::try_from(read.last_modified),
            Ok(crate::vault::walk::metadata_mtime_ms(&note).unwrap())
        );
    }

    /// A note last changed before 1970 (`touch -t 196001010000`) has a negative time; every read
    /// returns it, rounded down to the millisecond, and a save checked against it goes through.
    #[test]
    fn a_file_changed_before_1970_is_read_with_its_negative_time() {
        let dir_temp = tempfile::tempdir().expect("a temporary folder");
        let dir = dir_temp.path().join("atlas-pre-epoch");
        std::fs::create_dir_all(&dir).unwrap();
        let note = dir.join("old.md");
        std::fs::write(&note, "# 1960").unwrap();
        std::fs::File::options()
            .write(true)
            .open(&note)
            .unwrap()
            .set_modified(
                std::time::UNIX_EPOCH - std::time::Duration::new(315_532_800, 250_400_000),
            )
            .unwrap();
        let root = dir.to_string_lossy().into_owned();
        let expected = -315_532_800_251_i64;

        let single = super::read_vault_text_file(root.clone(), "old.md".into()).unwrap();
        assert_eq!(single.text, "# 1960");
        assert_eq!(single.last_modified, expected);
        let stamped = super::read_stamped_bytes(&note).unwrap();
        assert_eq!(
            i64::from_le_bytes(stamped[..8].try_into().unwrap()),
            expected
        );

        tauri::async_runtime::block_on(crate::vault::write::write_vault_text_file(
            root,
            "old.md".into(),
            "# saved".into(),
            crate::vault::save_over::SaveOver::ReadAt(
                crate::vault::write::reading(expected).milliseconds(),
            ),
        ))
        .unwrap();
        assert_eq!(std::fs::read_to_string(&note).unwrap(), "# saved");
    }

    #[test]
    fn a_tail_read_returns_only_the_last_whole_lines() {
        let dir_temp = tempfile::tempdir().expect("a temporary folder");
        let dir = dir_temp.path().join("atlas-tail-read");
        std::fs::create_dir_all(&dir).unwrap();
        let log = dir.join("activity.jsonl");
        let lines: Vec<String> = (0..1000)
            .map(|i| format!("{{\"v\":1,\"summary\":\"entry {i:04}\"}}"))
            .collect();
        std::fs::write(&log, format!("{}\n", lines.join("\n"))).unwrap();

        let tail = super::read_text_tail(&log, 50, super::MAX_TEXT_TAIL_BYTES).unwrap();
        assert_eq!(tail, lines[950..].join("\n"));

        let short = super::read_text_tail(&log, 50, 100).unwrap();
        assert!(!short.is_empty() && short.lines().count() < 50);
        assert!(
            lines[950..].join("\n").ends_with(&short),
            "a capped read keeps whole lines only"
        );

        std::fs::write(&log, "one\ntwo").unwrap();
        assert_eq!(
            super::read_text_tail(&log, 50, super::MAX_TEXT_TAIL_BYTES).unwrap(),
            "one\ntwo"
        );
    }
}
