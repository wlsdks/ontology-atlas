//! Names a Make block writes to and a Start names: one path segment, a folder a Make may write
//! into, and a Git branch. Each is checked here, where the file is judged, so a later runner never
//! receives a name that climbs out of its folder or means something else on another system.

use serde::Serialize;

use crate::values::{BlockId, Text, TextPart};

/// The longest file name a Make block writes, in characters, before `.md`.
pub const FILE_NAME_MAX_CHARS: usize = 120;
/// The folder a Markdown-file Make writes under, in both kinds of folder: an organization folder
/// keeps what it writes for people there, and no file under it is a concept in any vault.
pub const WRITABLE_ROOT: &str = "deliverables";
/// What a picked part of a file name becomes when nothing of it is left.
const EMPTY_PART: &str = "untitled";

/// Names Windows keeps for devices, in any letter case and with any extension.
const DEVICE_NAMES: [&str; 22] = [
    "con", "prn", "aux", "nul", "com1", "com2", "com3", "com4", "com5", "com6", "com7", "com8",
    "com9", "lpt1", "lpt2", "lpt3", "lpt4", "lpt5", "lpt6", "lpt7", "lpt8", "lpt9",
];

/// A character that cannot stand in one path segment on macOS, Windows or Linux.
fn is_unsafe_character(character: char) -> bool {
    character.is_control()
        || matches!(
            character,
            '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|' | '\0'
        )
}

fn is_device_name(segment: &str) -> bool {
    let stem = segment.split('.').next().unwrap_or_default().trim_end();
    DEVICE_NAMES
        .iter()
        .any(|device| stem.eq_ignore_ascii_case(device))
}

/// One path segment: not empty, no unsafe character, not starting with `.` (so neither `..` nor a
/// hidden name), no space or `.` at its end (Windows drops them), not a device name, at most
/// [`FILE_NAME_MAX_CHARS`] characters.
pub fn is_segment(segment: &str) -> bool {
    !segment.is_empty()
        && segment.chars().count() <= FILE_NAME_MAX_CHARS
        && !segment.starts_with('.')
        && !segment.starts_with(' ')
        && !segment.ends_with(['.', ' '])
        && !segment.chars().any(is_unsafe_character)
        && !is_device_name(segment)
}

/// The name of a file a Make writes, without `.md`: literal text the judge checked, and picks of
/// earlier results that [`FileName::resolve`] reduces to one segment.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(transparent)]
pub struct FileName(Text);

impl FileName {
    /// `None` when a literal part holds an unsafe character, or the name has no pick and is not one
    /// segment, or it starts with a literal that starts with `.`.
    pub fn new(text: Text) -> Option<Self> {
        let literal_ok = text.parts().iter().all(|part| match part {
            TextPart::Literal(literal) => !literal.chars().any(is_unsafe_character),
            TextPart::Pick(_) => true,
        });
        let starts_safely = match text.parts().first() {
            Some(TextPart::Literal(first)) => !first.starts_with(['.', ' ']),
            Some(TextPart::Pick(_)) => true,
            None => false,
        };
        let whole_ok = text.picks().next().is_some() || is_segment(&text.written());
        (literal_ok && starts_safely && whole_ok).then_some(Self(text))
    }

    pub fn text(&self) -> &Text {
        &self.0
    }

    /// The segment a run writes, with each pick's result as `picked` gives it. A picked result is
    /// reduced to safe characters (an unsafe one becomes `-`), the whole is cut to
    /// [`FILE_NAME_MAX_CHARS`], and a name that is still not one segment (empty, a leading `.`, a
    /// device name) becomes `untitled` with what is left after it. The answer is always one
    /// segment.
    pub fn resolve(&self, picked: impl Fn(&BlockId) -> String) -> String {
        let joined: String = self
            .0
            .parts()
            .iter()
            .map(|part| match part {
                TextPart::Literal(literal) => literal.clone(),
                TextPart::Pick(id) => picked(id)
                    .chars()
                    .map(|character| {
                        if is_unsafe_character(character) {
                            '-'
                        } else {
                            character
                        }
                    })
                    .collect(),
            })
            .collect();
        let cut: String = joined.chars().take(FILE_NAME_MAX_CHARS).collect();
        let trimmed = cut.trim_matches(|character: char| character == '.' || character == ' ');
        if is_segment(trimmed) {
            return trimmed.to_string();
        }
        let fallback = format!("{EMPTY_PART}-{trimmed}");
        let fallback: String = fallback.chars().take(FILE_NAME_MAX_CHARS).collect();
        let fallback = fallback.trim_end_matches(['.', ' ', '-']).to_string();
        if is_segment(&fallback) {
            fallback
        } else {
            EMPTY_PART.to_string()
        }
    }
}

/// A folder a Markdown-file Make may write into: `deliverables` or a folder below it, every part
/// one segment. Nothing else is writable this way: not an organization's record, not `sources/`,
/// not `automations/`, not the wiki and not a concept's folder, each of which has its own writer.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(transparent)]
pub struct WritableFolder(String);

/// Why a folder is not one a Make may write into.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum FolderRefusal {
    /// A part is not one segment.
    NotAPath,
    /// A path, outside `deliverables/`.
    NotWritable,
}

impl WritableFolder {
    pub(crate) fn parse(text: &str) -> Result<Self, FolderRefusal> {
        let trimmed = text.strip_suffix('/').unwrap_or(text);
        if trimmed.is_empty() || !trimmed.split('/').all(is_segment) {
            return Err(FolderRefusal::NotAPath);
        }
        if trimmed.split('/').next() != Some(WRITABLE_ROOT) {
            return Err(FolderRefusal::NotWritable);
        }
        Ok(Self(trimmed.to_string()))
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

/// A Git branch as `git check-ref-format --branch` accepts it, and never one that a command line
/// could read as an option.
pub fn is_branch_name(name: &str) -> bool {
    let bad_character = name.chars().any(|character| {
        character.is_control()
            || character.is_whitespace()
            || matches!(character, '~' | '^' | ':' | '?' | '*' | '[' | '\\')
    });
    !name.is_empty()
        && name.len() <= 200
        && !bad_character
        && !name.starts_with('-')
        && name != "@"
        && name != "HEAD"
        && !name.contains("..")
        && !name.contains("@{")
        && !name.contains("//")
        && !name.starts_with('/')
        && !name.ends_with(['/', '.'])
        && name
            .split('/')
            .all(|part| !part.starts_with('.') && !part.ends_with(".lock"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn text(written: &str) -> Text {
        Text::parse(written).unwrap()
    }

    #[test]
    fn a_segment_is_one_safe_name_on_every_system() {
        for good in ["notes", "Weekly note 12-05", "회의록"] {
            assert!(is_segment(good), "{good}");
        }
        for bad in [
            "",
            ".",
            "..",
            ".git",
            "a/b",
            "a\\b",
            "C:",
            "nul",
            "COM1",
            "con.txt",
            "end.",
            "end ",
            " lead",
            "a\0b",
            "a?b",
            &"x".repeat(121),
        ] {
            assert!(!is_segment(bad), "{bad:?}");
        }
    }

    #[test]
    fn a_file_name_checks_its_literal_parts_and_reduces_its_picks() {
        assert!(FileName::new(text("../../.git/hooks/post-merge")).is_none());
        assert!(FileName::new(text("notes/${each}")).is_none());
        assert!(FileName::new(text(".${each}")).is_none());
        assert!(FileName::new(text("nul")).is_none());
        let name = FileName::new(text("${each}")).unwrap();
        let resolve = |value: &str| name.resolve(|_| value.to_string());
        assert_eq!(
            resolve("../../.git/hooks/post-merge"),
            "-..-.git-hooks-post-merge"
        );
        assert_eq!(resolve(".."), "untitled");
        assert_eq!(resolve("con"), "untitled-con");
        assert_eq!(resolve(""), "untitled");
        assert_eq!(resolve("Refund limit: 50"), "Refund limit- 50");
        assert_eq!(
            resolve(&"y".repeat(500)).chars().count(),
            FILE_NAME_MAX_CHARS
        );
        for value in ["../x", "a/b\\c", "..", "COM1.md", "\u{0}", " . "] {
            assert!(
                is_segment(&resolve(value)),
                "{value:?} -> {}",
                resolve(value)
            );
        }
    }

    #[test]
    fn a_make_writes_only_under_deliverables() {
        assert!(WritableFolder::parse("deliverables").is_ok());
        assert!(WritableFolder::parse("deliverables/handover/").is_ok());
        for (path, refusal) in [
            ("automations", FolderRefusal::NotWritable),
            ("organization/roles", FolderRefusal::NotWritable),
            ("sources", FolderRefusal::NotWritable),
            ("wiki", FolderRefusal::NotWritable),
            ("Deliverables", FolderRefusal::NotWritable),
            ("deliverables/../organization", FolderRefusal::NotAPath),
            ("deliverables/.git", FolderRefusal::NotAPath),
            ("/deliverables", FolderRefusal::NotAPath),
            ("deliverables//x", FolderRefusal::NotAPath),
        ] {
            assert_eq!(WritableFolder::parse(path), Err(refusal), "{path}");
        }
    }

    #[test]
    fn a_branch_is_a_git_branch_name_and_never_an_option() {
        for good in ["main", "release/2.9", "feat/automation-file"] {
            assert!(is_branch_name(good), "{good}");
        }
        for bad in [
            "",
            "-f",
            "--upload-pack=x",
            "a..b",
            "a b",
            "x.lock",
            ".hidden",
            "a/",
            "a//b",
            "a@{1}",
            "@",
            "HEAD",
            "a~1",
            "a^",
            "a:b",
            "end.",
        ] {
            assert!(!is_branch_name(bad), "{bad}");
        }
    }
}
