//! The lines that hold one key's value, as a change of one entry needs them: each item of a list or
//! member of a map with its own line, the lines under it, and whether the reader takes those lines.
//! What the reader does not carry (a comment, a line under an item, a text where a list belongs) is
//! seen here, so an edit keeps it or refuses and never drops it.

use std::ops::Range;

use vault_document::Document;
use vault_document::frontmatter::{
    Line, entry_parts, indentation, is_block_indicator, is_structural, list_item, split_top_level,
    unquote,
};

/// The key that holds why each relation is there: a map from the other node to a note.
pub const NOTES_KEY: &str = "relation_notes";

/// One item of a block list or member of a block map.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BlockEntry {
    /// The item, or the key of the member, as read.
    pub name: String,
    /// What the member's line holds after its key, as written; empty for an item.
    pub value: String,
    /// The whole line the entry starts on.
    pub line: Range<usize>,
    /// After the last line that sits under the entry.
    pub end: usize,
    /// Whether a line that is no comment sits under it.
    pub has_lines_under: bool,
}

/// How the value of a key is written.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Written {
    /// Nothing but comments: `key:`.
    Blank,
    FlowList,
    /// The members between the braces, each as written.
    FlowMap(Vec<String>),
    BlockList(Vec<BlockEntry>),
    BlockMap(Vec<BlockEntry>),
    /// A text, a number, a boolean or a block scalar.
    Scalar,
}

/// A key of the frontmatter and the lines that go with it.
#[derive(Debug, Clone)]
pub struct HeldValue {
    pub written: Written,
    /// The line of the key.
    pub key_line: Range<usize>,
    /// The key's line and every line under it.
    pub lines: Range<usize>,
    /// The whitespace before the key.
    pub indentation: String,
    /// Whether a line that is no comment sits under the key.
    pub has_text_under: bool,
    /// Whether another line above writes the same key, which a reader does not see.
    pub repeated: bool,
}

fn whitespace_before(text: &str) -> String {
    text.chars().take(indentation(text)).collect()
}

impl HeldValue {
    /// The last time `key` is written in `document`, which is the one read.
    pub fn of(document: &Document, key: &str) -> Option<Self> {
        let range = document.entry_range(key)?;
        let lines = Line::all_from(document.raw().get(range.clone())?, range.start);
        let (first, under) = lines.split_first()?;
        let (_, value) = entry_parts(first.text)?;
        let written = if value.is_empty() {
            match under.iter().find(|line| is_structural(line.text)) {
                None => Written::Blank,
                Some(line) if list_item(line.text).is_some() => {
                    Written::BlockList(list_entries(under))
                }
                Some(line) => Written::BlockMap(map_entries(under, indentation(line.text))),
            }
        } else if value.len() >= 2 && value.starts_with('[') && value.ends_with(']') {
            Written::FlowList
        } else if value.len() >= 2 && value.starts_with('{') && value.ends_with('}') {
            let inner = value.get(1..value.len() - 1).unwrap_or_default();
            Written::FlowMap(
                split_top_level(inner, ',', true)
                    .into_iter()
                    .map(answer_format::whitespace::trim)
                    .filter(|member| !member.is_empty())
                    .map(str::to_string)
                    .collect(),
            )
        } else {
            Written::Scalar
        };
        Some(Self {
            written,
            key_line: first.start..first.end,
            lines: range,
            indentation: whitespace_before(first.text),
            has_text_under: under.iter().any(|line| is_structural(line.text)),
            repeated: document.times_written(key) > 1,
        })
    }
}

/// The items of a block list as the reader finds them: a line indented past the first item, and a
/// deeper `- ` line once one has, belong to the item above.
fn list_entries(under: &[Line<'_>]) -> Vec<BlockEntry> {
    let mut entries: Vec<BlockEntry> = Vec::new();
    let mut first_indent = None;
    let mut continuing = false;
    for line in under {
        let deeper = first_indent.is_some_and(|first| indentation(line.text) > first);
        if !is_structural(line.text) {
            extend_over_comment(&mut entries, line, deeper);
            continue;
        }
        match list_item(line.text).filter(|_| !(continuing && deeper)) {
            Some(item) => {
                first_indent.get_or_insert_with(|| indentation(line.text));
                entries.push(BlockEntry {
                    name: unquote(answer_format::whitespace::trim(item)),
                    value: String::new(),
                    line: line.start..line.end,
                    end: line.end,
                    has_lines_under: false,
                });
                continuing = false;
            }
            None => {
                if deeper && let Some(last) = entries.last_mut() {
                    last.end = line.end;
                    last.has_lines_under = true;
                }
                continuing = true;
            }
        }
    }
    entries
}

/// The members of a block map whose first member is indented `first` deep. The reader takes a
/// deeper `key: value` line for a member too; as written it belongs to the member above.
fn map_entries(under: &[Line<'_>], first: usize) -> Vec<BlockEntry> {
    let mut entries: Vec<BlockEntry> = Vec::new();
    let mut level = first;
    for line in under {
        let depth = indentation(line.text);
        let deeper = depth > level;
        if !is_structural(line.text) {
            extend_over_comment(&mut entries, line, deeper);
        } else if deeper {
            if let Some(last) = entries.last_mut() {
                last.end = line.end;
                last.has_lines_under = true;
            }
        } else if let Some((name, value)) = entry_parts(line.text) {
            level = depth;
            entries.push(BlockEntry {
                name,
                value: value.to_string(),
                line: line.start..line.end,
                end: line.end,
                has_lines_under: false,
            });
        }
    }
    entries
}

/// A comment indented past the entries goes with the entry above it.
fn extend_over_comment(entries: &mut [BlockEntry], line: &Line<'_>, deeper: bool) {
    let blank = answer_format::whitespace::trim(line.text).is_empty();
    if deeper
        && !blank
        && let Some(last) = entries.last_mut()
    {
        last.end = line.end;
    }
}

/// Where the text of a note is.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NoteLines {
    /// All of it on the line of its name.
    One,
    /// A `|` or `>` block under its name.
    Block,
    /// Lines under its name that are no block: no reader gives them back.
    Unread,
}

/// A note of `relation_notes`, with the whole of its text.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HeldNote {
    pub name: String,
    pub text: String,
    pub lines: NoteLines,
}

impl HeldNote {
    pub fn of_entry(document: &Document, entry: &BlockEntry) -> Self {
        let one_line = || unquote(&entry.value);
        let (text, lines) = if is_block_indicator(&entry.value) {
            let written = document
                .raw()
                .get(entry.line.start..entry.end)
                .unwrap_or_default();
            let alone = Document::from_text(&format!("---\n{written}---\n"));
            let text = alone.frontmatter().text(&entry.name).map(str::to_string);
            match text.filter(|_| alone.diagnostics().is_empty()) {
                Some(text) => (text, NoteLines::Block),
                None => (one_line(), NoteLines::Unread),
            }
        } else if entry.has_lines_under {
            (one_line(), NoteLines::Unread)
        } else {
            (one_line(), NoteLines::One)
        };
        Self {
            name: entry.name.clone(),
            text,
            lines,
        }
    }

    /// The note a member of a `{ name: text }` line holds.
    pub fn of_member(member: &str) -> Option<Self> {
        let (name, value) = entry_parts(member)?;
        Some(Self {
            name,
            text: unquote(value),
            lines: NoteLines::One,
        })
    }
}

/// Whether the value of a block map's member is a text in the lines under its name, of which a read
/// shows the indicator alone.
pub fn has_text_under_its_name(document: &Document, entry: &BlockEntry) -> bool {
    is_block_indicator(&entry.value) && {
        let note = HeldNote::of_entry(document, entry);
        note.lines != NoteLines::Block || !note.text.is_empty()
    }
}

/// The notes of `relation_notes`, in the order they are written; none when it holds no map.
pub fn held_notes(document: &Document) -> Vec<HeldNote> {
    match HeldValue::of(document, NOTES_KEY).map(|held| held.written) {
        Some(Written::FlowMap(members)) => members
            .iter()
            .filter_map(|member| HeldNote::of_member(member))
            .collect(),
        Some(Written::BlockMap(entries)) => entries
            .iter()
            .map(|entry| HeldNote::of_entry(document, entry))
            .collect(),
        _ => Vec::new(),
    }
}
