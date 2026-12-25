//! The names Atlas gives a file while it is being written, and the one recogniser the vault-open
//! sweep removes debris by, so the writers and the sweep cannot drift apart. The sweep deletes only
//! a whole name in one of these exact shapes, never a person's file that mentions the marker.
//!
//! | Writer | Shape |
//! |---|---|
//! | atomic write (app and Rust MCP server) | `.<name>.oatlas-tmp-<pid>-<hex>-<hex>` |
//! | create-only write | `.oatlas-create-<pid>-<hex>-<hex>.tmp` |
//! | the JavaScript MCP server's sidecar write, before the Rust server | `.<name>.oatlas-tmp-<pid>-<uuid>` |
//! | the JavaScript MCP server's and the removed CLI's atomic write | `<name>.oatlas-tmp-<pid>` |
//!
//! The two JavaScript shapes stay recognised: a vault an older server or the CLI wrote can still
//! hold its debris. Every shape starts with a dot except the oldest, so a Markdown walk never
//! lists a temporary.

use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

const TEMPORARY_MARKER: &str = ".oatlas-tmp-";
const CREATE_PREFIX: &str = ".oatlas-create-";
const CREATE_SUFFIX: &str = ".tmp";

/// The longest name one folder entry may have on the file systems a vault lives on (ext4, APFS,
/// NTFS count 255 bytes or units); a longer name fails with `ENAMETOOLONG`.
const LONGEST_FILE_NAME_BYTES: usize = 255;

/// The atomic-write name for `file_name`. The shape adds up to 60 bytes to the file's name, so a
/// name that would pass 255 bytes keeps only as much of the file's name as fits, cut on a character
/// boundary; the sweep needs a non-empty target and nothing else of it.
pub fn atomic_temporary_name(file_name: &str, process: u32, nonce: u128, sequence: u64) -> String {
    let whole = format!(".{file_name}{TEMPORARY_MARKER}{process}-{nonce:x}-{sequence:x}");
    if whole.len() <= LONGEST_FILE_NAME_BYTES {
        return whole;
    }
    let overhead = whole.len() - file_name.len();
    let room = LONGEST_FILE_NAME_BYTES.saturating_sub(overhead).max(1);
    let kept: String = file_name
        .chars()
        .scan(0_usize, |used, letter| {
            *used += letter.len_utf8();
            (*used <= room).then_some(letter)
        })
        .collect();
    let kept = if kept.is_empty() { "x" } else { kept.as_str() };
    format!(".{kept}{TEMPORARY_MARKER}{process}-{nonce:x}-{sequence:x}")
}

/// The create-only name, which carries no part of the file's name and so never grows.
pub fn create_temporary_name(process: u32, nonce: u128, sequence: u64) -> String {
    format!("{CREATE_PREFIX}{process}-{nonce:x}-{sequence:x}{CREATE_SUFFIX}")
}

fn clock_nonce() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |elapsed| elapsed.as_nanos())
}

/// A fresh atomic-write name for a file called `file_name`: this process, the clock, a counter.
/// Two writers in one process or two processes never pick one, and `create_new` refuses the rare
/// tie.
pub fn next_atomic_temporary_name(file_name: &str) -> String {
    static SEQUENCE: AtomicU64 = AtomicU64::new(0);
    let sequence = SEQUENCE.fetch_add(1, Ordering::Relaxed);
    atomic_temporary_name(file_name, std::process::id(), clock_nonce(), sequence)
}

/// [`next_atomic_temporary_name`] whose nonce no other program can predict: two hashes under
/// fresh `RandomState` keys, which the standard library seeds from the system's random source. A
/// write that creates its temporary in a folder others may write in uses it, so nothing can be
/// planted at the name ahead of it.
pub fn next_unguessable_temporary_name(file_name: &str) -> String {
    use std::hash::{BuildHasher, RandomState};
    static SEQUENCE: AtomicU64 = AtomicU64::new(0);
    let sequence = SEQUENCE.fetch_add(1, Ordering::Relaxed);
    let half = || u128::from(RandomState::new().hash_one(sequence));
    atomic_temporary_name(
        file_name,
        std::process::id(),
        (half() << 64) | half(),
        sequence,
    )
}

/// A fresh create-only name, as [`next_atomic_temporary_name`] picks one.
pub fn next_create_temporary_name() -> String {
    static SEQUENCE: AtomicU64 = AtomicU64::new(0);
    let sequence = SEQUENCE.fetch_add(1, Ordering::Relaxed);
    create_temporary_name(std::process::id(), clock_nonce(), sequence)
}

fn is_digits(text: &str) -> bool {
    !text.is_empty() && text.bytes().all(|byte| byte.is_ascii_digit())
}

fn is_lower_hex(text: &str) -> bool {
    !text.is_empty()
        && text
            .bytes()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
}

/// `<pid>-<hex>-<hex>`, as the Rust writers produce.
fn is_pid_hex_hex(text: &str) -> bool {
    let mut parts = text.split('-');
    matches!(
        (parts.next(), parts.next(), parts.next(), parts.next()),
        (Some(pid), Some(nonce), Some(sequence), None)
            if is_digits(pid) && is_lower_hex(nonce) && is_lower_hex(sequence)
    )
}

/// `<pid>-<uuid>`, as Node's `randomUUID()` produces: lower-case 8-4-4-4-12 hex.
fn is_pid_uuid(text: &str) -> bool {
    let Some((pid, uuid)) = text.split_once('-') else {
        return false;
    };
    let groups: Vec<&str> = uuid.split('-').collect();
    is_digits(pid)
        && groups.len() == 5
        && groups
            .iter()
            .zip([8, 4, 4, 4, 12])
            .all(|(group, length)| group.len() == length && is_lower_hex(group))
}

/// True only for a whole name in one of the writers' shapes above.
pub fn is_atlas_temporary(name: &str) -> bool {
    if let Some(middle) = name
        .strip_prefix(CREATE_PREFIX)
        .and_then(|rest| rest.strip_suffix(CREATE_SUFFIX))
    {
        return is_pid_hex_hex(middle);
    }
    let Some((target, suffix)) = name.rsplit_once(TEMPORARY_MARKER) else {
        return false;
    };
    if is_digits(suffix) {
        return !target.is_empty();
    }
    let hidden_target = target
        .strip_prefix('.')
        .is_some_and(|rest| !rest.is_empty());
    hidden_target && (is_pid_hex_hex(suffix) || is_pid_uuid(suffix))
}

/// Whether an atomic write of the file `file_name` made `name`.
pub fn is_atlas_temporary_of(name: &str, file_name: &str) -> bool {
    let target = name.rsplit_once(TEMPORARY_MARKER).map(|(target, _)| target);
    is_atlas_temporary(name)
        && target.and_then(|target| target.strip_prefix('.')) == Some(file_name)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_name_the_writers_produce_is_recognised() {
        for (file_name, process, nonce, sequence) in [
            ("note.md", 41, 0x18f_u128, 0),
            ("library-collections.json", 7, u128::MAX, u64::MAX),
            (".mcp.json", 1, 1, 1),
            ("\u{d55c}\u{ae00}.md", 2, 3, 4),
            ("a b.md", 5, 6, 7),
        ] {
            let atomic = atomic_temporary_name(file_name, process, nonce, sequence);
            assert!(is_atlas_temporary(&atomic), "{atomic}");
            assert!(atomic.starts_with('.'), "{atomic}");
        }
        let create = create_temporary_name(41, 0x18f, 3);
        assert!(is_atlas_temporary(&create), "{create}");
        let first = next_create_temporary_name();
        assert!(is_atlas_temporary(&first), "{first}");
        assert_ne!(first, next_create_temporary_name());
        assert_ne!(
            next_atomic_temporary_name("a.md"),
            next_atomic_temporary_name("a.md")
        );
    }

    /// The nonce comes from the system's random source, not the clock: two names made in the same
    /// instant share no nonce, and the sweep still recognizes each.
    #[test]
    fn an_unguessable_name_draws_a_fresh_random_nonce() {
        let nonce = |name: &str| name.rsplit('-').nth(1).map(str::to_owned);
        let first = next_unguessable_temporary_name("note.md");
        let second = next_unguessable_temporary_name("note.md");
        assert!(is_atlas_temporary(&first), "{first}");
        assert!(first.starts_with(".note.md.oatlas-tmp-"), "{first}");
        assert_ne!(nonce(&first), nonce(&second), "{first} {second}");
    }

    #[test]
    fn a_short_name_keeps_the_whole_file_name() {
        assert_eq!(
            atomic_temporary_name("note.md", 41, 0x18f, 0),
            ".note.md.oatlas-tmp-41-18f-0"
        );
        let short = next_atomic_temporary_name("note.md");
        assert!(short.starts_with(".note.md.oatlas-tmp-"), "{short}");
    }

    #[test]
    fn a_long_file_name_still_gets_a_name_the_disk_accepts_and_the_sweep_recognises() {
        for file_name in ["a".repeat(250), "\u{d55c}".repeat(80), "b".repeat(255)] {
            for name in [
                next_atomic_temporary_name(&file_name),
                atomic_temporary_name(&file_name, u32::MAX, u128::MAX, u64::MAX),
            ] {
                assert!(name.len() <= LONGEST_FILE_NAME_BYTES, "{}", name.len());
                assert!(is_atlas_temporary(&name), "{name}");
            }
        }
    }

    /// Every shape a writer gives a temporary file, and names a person could give one.
    #[test]
    fn the_listed_names_are_recognized_as_listed() {
        let cases: serde_json::Value = serde_json::from_str(include_str!(
            "../../../../tests/fixtures/atlas-temporary-names.json"
        ))
        .unwrap();
        for (key, expected) in [("temporary", true), ("notTemporary", false)] {
            for name in cases[key].as_array().unwrap() {
                let name = name.as_str().unwrap();
                assert_eq!(is_atlas_temporary(name), expected, "{name}");
            }
        }
        assert!(
            cases["temporary"]
                .as_array()
                .unwrap()
                .contains(&serde_json::json!(atomic_temporary_name(
                    ".mcp.json",
                    1,
                    1,
                    1
                )))
        );
    }

    /// A person may name a file after the marker; only the writers' exact shapes are Atlas's.
    #[test]
    fn a_person_s_file_that_mentions_the_marker_is_not_a_temporary() {
        for name in [
            ".oatlas-tmp-notes.md",
            "why.oatlas-tmp-files-appear.md",
            ".oatlas-create-plan.tmp",
            "pkg.oatlas-tmp-fixture",
            ".oatlas-tmp-123",
            "note.md.oatlas-tmp-",
            "note.md.oatlas-tmp-12a",
            ".note.md.oatlas-tmp-1-ABC-0",
            "note.md.oatlas-tmp-1-18f-0",
            ".note.md.oatlas-tmp-1-18f-0-9",
            ".oatlas-create-1-18f.tmp",
            ".oatlas-create-1-18f-0.tmp.md",
            ".note.md.oatlas-tmp-1-3b241101-e2bb-4255-8caf-4136c566a96",
            "note.md",
            ".DS_Store",
        ] {
            assert!(!is_atlas_temporary(name), "{name}");
        }
    }
}
