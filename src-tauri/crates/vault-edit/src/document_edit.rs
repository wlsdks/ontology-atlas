//! Changing a file by its lines. A key that is set replaces the lines of that key where it sits,
//! at the column its line starts, or is added just before the closing fence; a key that is removed
//! takes its lines away, with every line indented under it. Every other byte stays: comments,
//! blank lines, quoting, the order of the other keys, the byte-order mark and the file's own line
//! ending. So no other line changes how it is read: a top-level line stays top-level.
//!
//! A key set to the value it holds keeps its lines. The file is read again after each change, so a later change sees the lines an earlier one made.

use answer_format::whitespace::is_whitespace;
use vault_document::{Document, RawShape};

use crate::serialized_frontmatter::entry_text;
use crate::setting::Setting;

/// One change to a top-level key.
#[derive(Debug, Clone, PartialEq)]
pub enum KeyChange {
    /// `Setting::Null` here removes the key.
    Set {
        key: String,
        value: Setting,
    },
    Remove {
        key: String,
    },
}

impl KeyChange {
    pub fn set(key: impl Into<String>, value: Setting) -> Self {
        Self::Set {
            key: key.into(),
            value,
        }
    }

    pub fn remove(key: impl Into<String>) -> Self {
        Self::Remove { key: key.into() }
    }
}

/// Why a file cannot be edited by its lines: the edit would lose or change text it does not name.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum EditRefusal {
    #[error(
        "the frontmatter opens with --- and never closes, so no line of it can be changed safely. Close it with a --- line, then retry."
    )]
    Unclosed,
    #[error(
        "{key}: holds {holds}, so an entry cannot be added without replacing what is written there. Write {key}: as {wanted} in the file, then retry."
    )]
    AnotherShape {
        key: String,
        holds: &'static str,
        wanted: &'static str,
    },
    #[error(
        "{name} in {key}: has lines under it that no reader gives back, and they would go with it. Move that text to the body, then retry."
    )]
    LinesUnder { key: String, name: String },
    #[error(
        "the note about {name} in relation_notes: takes several lines, and a one-line note would replace all of them. Change that note in the file."
    )]
    NoteOfSeveralLines { name: String },
    #[error(
        "relation_notes: holds one note about {first} and another about {second}, which would become one name. Give both the same note, then retry."
    )]
    NotesMeet { first: String, second: String },
    #[error(
        "{key}: is written twice, and a removal would bring back the value above. Keep one {key}: line, then retry."
    )]
    Repeated { key: String },
    #[error(
        "line {line}: {what}, so this patch would erase text that was never read. {instead}, or change {key}: in the file."
    )]
    Unread {
        key: String,
        line: usize,
        what: String,
        instead: String,
    },
    #[error("the lines of {key}: cannot be changed without another line reading differently.")]
    OtherLinesChange { key: String },
}

/// The file with a frontmatter block, so the changes below have lines to land in: a file with none
/// gets an empty block above its text.
pub(crate) fn framed(raw: &str) -> Result<String, EditRefusal> {
    let document = Document::from_text(raw);
    match document.shape() {
        RawShape::Framed => Ok(raw.to_string()),
        RawShape::Unclosed => Err(EditRefusal::Unclosed),
        RawShape::Empty => Ok("---\n---\n\n".to_string()),
        RawShape::Plain => {
            let ending = document.line_ending();
            let unmarked = raw.trim_start_matches('\u{FEFF}');
            let (mark, _) = raw.split_at(raw.len() - unmarked.len());
            let text = unmarked.trim_start_matches(['\r', '\n']);
            Ok(format!("{mark}---{ending}---{ending}{ending}{text}"))
        }
    }
}

/// Whether `document` reads `value` under `key` already.
fn holds(document: &Document, key: &str, value: &Setting) -> bool {
    document
        .frontmatter()
        .get(key)
        .is_some_and(|held| Setting::from(held) == *value)
}

pub(crate) fn apply(text: &str, change: &KeyChange) -> String {
    let document = Document::from_text(text);
    // Writing the value a key has again would only lose what the reader does not carry, such as a
    // comment in its list.
    if let KeyChange::Set { key, value } = change
        && holds(&document, key, value)
    {
        return text.to_string();
    }
    let ending = document.line_ending();
    let (key, setting) = match change {
        KeyChange::Set { key, value } => (key.as_str(), Some(value)),
        KeyChange::Remove { key } => (key.as_str(), None),
    };
    let lines = setting.and_then(|value| entry_text(key, value, ending));
    let Some(lines) = lines else {
        let mut current = text.to_string();
        while let Some(range) = Document::from_text(&current).entry_range(key) {
            let Some(next) = Document::from_text(&current).with_range_replaced(range, "") else {
                break;
            };
            current = next;
        }
        return current;
    };
    // A value of several lines is a block, which would take the stray lines under a one-line
    // value as its text, so it replaces them too.
    let replaced = if lines.contains(ending) {
        document.entry_range(key)
    } else {
        document.value_range(key)
    };
    let edited = match replaced {
        Some(range) => {
            let indentation = leading_whitespace(text.get(range.start..).unwrap_or_default());
            let replacement = format!("{}{ending}", indented(&lines, indentation, ending));
            document.with_range_replaced(range, &replacement)
        }
        None => document
            .insertion_point()
            .and_then(|at| document.with_range_replaced(at..at, &format!("{lines}{ending}"))),
    };
    edited.unwrap_or_else(|| text.to_string())
}

fn leading_whitespace(text: &str) -> &str {
    let rest = text.trim_start_matches(is_whitespace);
    text.get(..text.len() - rest.len()).unwrap_or_default()
}

/// `lines` with `indentation` before each line that is not empty, so a value replacing a key keeps
/// the column the key started at and every line after it stays at the margin.
fn indented(lines: &str, indentation: &str, ending: &str) -> String {
    if indentation.is_empty() {
        return lines.to_string();
    }
    lines
        .split(ending)
        .map(|line| {
            if line.is_empty() {
                String::new()
            } else {
                format!("{indentation}{line}")
            }
        })
        .collect::<Vec<_>>()
        .join(ending)
}

/// `raw` with `changes` applied in order.
pub fn edit_frontmatter(raw: &str, changes: &[KeyChange]) -> Result<String, EditRefusal> {
    let mut text = framed(raw)?;
    for change in changes {
        text = apply(&text, change);
    }
    Ok(text)
}

/// `raw` with its body replaced. The body starts after one blank line, whatever the old one had,
/// and takes the file's line ending, so a CRLF file does not end up with both.
pub fn replace_body(raw: &str, body: &str) -> Result<String, EditRefusal> {
    let text = framed(raw)?;
    let document = Document::from_text(&text);
    let ending = document.line_ending();
    let start = document.body_range().start;
    let mut head = text.get(..start).unwrap_or_default().to_string();
    if !head.ends_with('\n') {
        head.push_str(ending);
    }
    head.push_str(ending);
    let clean = body.trim_start_matches('\n');
    if ending == "\r\n" {
        head.push_str(&clean.replace("\r\n", "\n").replace('\n', "\r\n"));
    } else {
        head.push_str(clean);
    }
    Ok(head)
}

/// A new file: the entries in order, one blank line, then the body.
pub fn new_file(entries: &[(String, Setting)], body: &str) -> String {
    let mut text = String::from("---\n");
    for (key, setting) in entries {
        if let Some(lines) = entry_text(key, setting, "\n") {
            text.push_str(&lines);
            text.push('\n');
        }
    }
    text.push_str("---\n\n");
    text.push_str(body.trim_start_matches('\n'));
    text
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_change_touches_only_its_own_lines_in_a_file_with_comments_and_odd_quoting() {
        let raw = "---\n# kept\nuid: x\ntitle:   'Odd'\ncapabilities:\n  - b\n  - a\nnote: keep   me\n---\nBody\n";
        let edited = edit_frontmatter(
            raw,
            &[
                KeyChange::set("capabilities", Setting::texts(["a", "b", "c"])),
                KeyChange::set("status", Setting::text("ok")),
            ],
        )
        .expect("edits");
        assert_eq!(
            edited,
            "---\n# kept\nuid: x\ntitle:   'Odd'\ncapabilities: [a, b, c]\nnote: keep   me\nstatus: ok\n---\nBody\n"
        );
    }

    #[test]
    fn a_crlf_file_stays_crlf_and_a_removed_key_leaves_no_blank_line() {
        let raw = "---\r\nuid: x\r\ndomain: d\r\n---\r\n\r\nBody\r\n";
        let edited = edit_frontmatter(
            raw,
            &[
                KeyChange::remove("domain"),
                KeyChange::set("title", Setting::text("T")),
            ],
        )
        .expect("edits");
        assert_eq!(edited, "---\r\nuid: x\r\ntitle: T\r\n---\r\n\r\nBody\r\n");
        let replaced = replace_body(&edited, "\n\nnew\nlines").expect("replaces");
        assert_eq!(
            replaced,
            "---\r\nuid: x\r\ntitle: T\r\n---\r\n\r\nnew\r\nlines"
        );
    }

    #[test]
    fn a_file_without_frontmatter_gets_a_block_above_its_text_and_an_unclosed_one_is_refused() {
        let edited = edit_frontmatter(
            "# Notes\n\ntext\n",
            &[KeyChange::set("kind", Setting::text("domain"))],
        )
        .expect("edits");
        assert_eq!(edited, "---\nkind: domain\n---\n\n# Notes\n\ntext\n");
        let windows = edit_frontmatter(
            "\u{FEFF}# Notes\r\n\r\ntext\r\n",
            &[KeyChange::set("kind", Setting::text("domain"))],
        );
        assert_eq!(
            windows.as_deref(),
            Ok("\u{FEFF}---\r\nkind: domain\r\n---\r\n\r\n# Notes\r\n\r\ntext\r\n")
        );
        assert_eq!(
            edit_frontmatter("---\nkind: domain\n", &[KeyChange::remove("kind")]),
            Err(EditRefusal::Unclosed)
        );
    }

    /// The frontmatter as read, without `key`.
    fn others(text: &str, key: &str) -> Vec<(String, vault_document::frontmatter::Value)> {
        vault_document::Document::from_text(text)
            .frontmatter()
            .iter()
            .filter(|(held, _)| held.as_str() != key)
            .map(|(held, value)| (held.as_str().to_string(), value.clone()))
            .collect()
    }

    #[test]
    fn a_change_reads_back_as_made_and_no_other_key_reads_differently() {
        let files = [
            "---\ntitle: Top\nsteps:\n  - id: a\n    title: Nested\n    description: Deep\n---\n",
            "---\nsteps:\n  - id: a\n    title: Nested\ntitle: Top\n---\n",
            "---\n  title: Indented\n  labels:\n    en: Map\n  description: Old\n---\n",
            "---\n  title: T\nkind: k\n  nested: n\ndescription: d\n---\n",
            "---\nkind: capability\n  description: stray\ntitle: T\n---\n",
            "---\ndescription: |\n  one\n  two\ntitle: T\n---\n",
            "---\ndescription: |\n  Some text.\nlabels:\n  en: Map\n  # ko: later\nkind: k\n---\n",
            "---\ndescription: |\n  Some text.\nlabels:\n  # later\nkind: k\n---\n",
            "---\ndescription: This capability does X and\n  continues on the next line.\ntitle: T\n---\n",
            "---\ntitle: T\nlabels:\n  en: Map\n- x: y\n---\n",
        ];
        let changes = [
            ("title", Setting::text("New")),
            ("title", Setting::Null),
            ("description", Setting::text("line one\nline two")),
            ("description", Setting::Null),
            ("labels", Setting::texts(["x"])),
            ("labels", Setting::Null),
            ("kind", Setting::text("a\nb")),
        ];
        for file in files {
            for (key, value) in &changes {
                let edited = edit_frontmatter(file, &[KeyChange::set(*key, value.clone())])
                    .expect("an edit of a closed frontmatter");
                let read = vault_document::Document::from_text(&edited);
                let expected = match value {
                    Setting::Null => None,
                    Setting::Text(text) => {
                        Some(vault_document::frontmatter::Value::Text(text.clone()))
                    }
                    Setting::List(_) => {
                        Some(vault_document::frontmatter::Value::List(vec!["x".into()]))
                    }
                    _ => unreachable!("only texts, lists and nulls are set here"),
                };
                assert_eq!(
                    read.frontmatter().get(key).cloned(),
                    expected,
                    "{key} in {file:?}: {edited:?}"
                );
                assert_eq!(
                    others(&edited, key),
                    others(file, key),
                    "{key} in {file:?}: {edited:?}"
                );
            }
        }
    }

    #[test]
    fn a_replaced_key_keeps_its_column_and_a_removed_key_takes_its_nested_lines() {
        let indented = "---\n  title: Old\n  kind: k\n---\n";
        assert_eq!(
            edit_frontmatter(indented, &[KeyChange::set("title", Setting::text("a\nb"))]),
            Ok("---\n  title: |-\n    a\n    b\n  kind: k\n---\n".to_string())
        );
        let nested = "---\ntitle: T\nsteps:\n  - id: a\n    kind: x\nslug: s\n---\n";
        assert_eq!(
            edit_frontmatter(nested, &[KeyChange::remove("steps")]),
            Ok("---\ntitle: T\nslug: s\n---\n".to_string())
        );
        assert_eq!(
            edit_frontmatter(nested, &[KeyChange::remove("kind")]),
            Ok(nested.to_string())
        );
    }

    /// The blank lines after a `|` text are not its value, so setting or removing it keeps them.
    #[test]
    fn a_changed_block_text_keeps_the_blank_lines_after_it() {
        for indicator in ["|", ">", "|-", "|+"] {
            let raw = format!("---\nsummary: {indicator}\n  one\n\n\nkind: capability\n---\n");
            let cases = [
                (
                    KeyChange::set("summary", Setting::text("New")),
                    "---\nsummary: New\n\n\nkind: capability\n---\n",
                ),
                (
                    KeyChange::set("summary", Setting::text("a\nb")),
                    "---\nsummary: |-\n  a\n  b\n\n\nkind: capability\n---\n",
                ),
                (
                    KeyChange::remove("summary"),
                    "---\n\n\nkind: capability\n---\n",
                ),
            ];
            for (change, expected) in cases {
                assert_eq!(
                    edit_frontmatter(&raw, std::slice::from_ref(&change)),
                    Ok(expected.to_string()),
                    "{change:?} on {raw:?}"
                );
            }
        }
    }

    #[test]
    fn a_new_file_has_one_blank_line_before_the_body() {
        let text = new_file(
            &[
                ("uid".to_string(), Setting::text("u")),
                ("slug".to_string(), Setting::text("a")),
            ],
            "\n\n# A\n",
        );
        assert_eq!(text, "---\nuid: u\nslug: a\n---\n\n# A\n");
    }
}
