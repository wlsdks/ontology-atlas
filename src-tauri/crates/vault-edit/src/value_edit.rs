//! Changing one entry of a list or of `relation_notes` by the line it is on. The other entries keep
//! their lines, with the comments between them, the block texts and the lines a reader does not give
//! back. An entry whose removal would take such text with it, and a value that is not of the shape
//! the change needs, are refused and nothing is changed.
//!
//! A list or map on the line of its key (`[a, b]`, `{ a: b }`) holds nothing beside its entries, so
//! that line is written again, a list in its one order.

use std::collections::HashSet;

use answer_format::collation::compare_text;
use vault_document::Document;
use vault_document::frontmatter::{Line, block_text_end, is_block_indicator, is_structural};

use crate::comments::TakenText;
use crate::document_edit::{EditRefusal, KeyChange, apply, framed};
use crate::held_value::{BlockEntry, HeldNote, HeldValue, NOTES_KEY, NoteLines, Written};
use crate::key_patch::PatchedFrontmatter;
use crate::node_fields::normalized_references;
use crate::serialized_frontmatter::{flow_value, key_text};
use crate::setting::Setting;
use crate::work::each;

/// What an edit makes of a name an entry has.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Kept {
    Same,
    As(String),
    Gone,
}

/// What a key that lost its last entry is left as. A comment under it, or an older line of the same
/// key above it, keeps the empty value in any case.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Emptied {
    EmptyValue,
    NoKey,
}

/// Bytes of the file and what replaces them.
pub(crate) struct LineEdit {
    pub range: std::ops::Range<usize>,
    pub text: String,
}

/// `text` with `edits` made; they do not overlap, and those at one place keep their order.
pub(crate) fn with_edits(text: &str, mut edits: Vec<LineEdit>) -> String {
    edits.sort_by_key(|edit| edit.range.start);
    let mut edited = String::with_capacity(text.len());
    let mut cursor = 0;
    for edit in edits {
        edited.push_str(text.get(cursor..edit.range.start).unwrap_or_default());
        edited.push_str(&edit.text);
        cursor = cursor.max(edit.range.end);
    }
    edited.push_str(text.get(cursor..).unwrap_or_default());
    edited
}

/// `text` with the line of the key rewritten as `key: value` and every line under it kept.
pub(crate) fn with_key_line(text: &str, held: &HeldValue, key: &str, value: &str) -> String {
    let ending = Document::from_text(text).line_ending();
    with_edits(
        text,
        vec![LineEdit {
            range: held.key_line.clone(),
            text: format!("{}{}: {value}{ending}", held.indentation, key_text(key)),
        }],
    )
}

/// `text`, in which `key` has no entry left, without the key or with the empty `value` on its line.
pub(crate) fn emptied(text: &str, key: &str, value: &str, when: Emptied) -> String {
    let document = Document::from_text(text);
    let Some(held) = HeldValue::of(&document, key) else {
        return text.to_string();
    };
    let under = text
        .get(held.key_line.end..held.lines.end)
        .unwrap_or_default();
    let holds_text = !answer_format::whitespace::trim(under).is_empty();
    if when == Emptied::NoKey && !holds_text && !held.repeated {
        return document
            .with_range_replaced(held.lines, "")
            .unwrap_or_else(|| text.to_string());
    }
    with_key_line(text, &held, key, value)
}

/// `after` when it differs from `before` in what it reads under `key` alone.
pub(crate) fn only_changing(before: &str, after: String, key: &str) -> Result<String, EditRefusal> {
    let (old, new) = (Document::from_text(before), Document::from_text(&after));
    let others = |document: &Document| -> Vec<(String, Setting)> {
        document
            .frontmatter()
            .iter()
            .filter(|(held, _)| held.as_str() != key)
            .map(|(held, value)| (held.as_str().to_string(), Setting::from(value)))
            .collect()
    };
    if others(&old) == others(&new) && old.body() == new.body() {
        Ok(after)
    } else {
        Err(EditRefusal::OtherLinesChange {
            key: key.to_string(),
        })
    }
}

fn shape_of(document: &Document, key: &str) -> &'static str {
    match document.frontmatter().get(key).map(Setting::from) {
        Some(Setting::List(_)) => "a list",
        Some(Setting::Map(_)) => "a map",
        Some(Setting::Number(_)) => "a number",
        Some(Setting::Bool(_)) => "true or false",
        _ => "text",
    }
}

fn flow_list(names: &[String]) -> Setting {
    normalized_references(&names.iter().map(Setting::text).collect::<Vec<_>>())
}

/// `raw` with each name of the list `key` kept as `keep` says and `add` put where the list's order
/// has it, or last in a list in an order of its own. A name that would stand twice stands once.
pub fn edit_list(
    raw: &str,
    key: &str,
    keep: &dyn Fn(&str) -> Kept,
    add: &[String],
    when_empty: Emptied,
) -> Result<String, EditRefusal> {
    let text = framed(raw)?;
    let document = Document::from_text(&text);
    let Some(held) = HeldValue::of(&document, key) else {
        return Ok(if add.is_empty() {
            raw.to_string()
        } else {
            apply(&text, &KeyChange::set(key, flow_list(add)))
        });
    };
    let after = match &held.written {
        Written::Blank if !add.is_empty() => {
            with_key_line(&text, &held, key, &flow_value(&flow_list(add)))
        }
        Written::FlowList => {
            let before = document.frontmatter().list(key).unwrap_or_default();
            let mut names: Vec<String> = Vec::with_capacity(before.len() + add.len());
            for name in before {
                match keep(name) {
                    Kept::Same => names.push(name.clone()),
                    Kept::As(other) => names.push(other),
                    Kept::Gone => {}
                }
            }
            let held_names: HashSet<&String> = names.iter().collect();
            let added: Vec<String> = each(add)
                .filter(|name| !held_names.contains(name))
                .cloned()
                .collect();
            names.extend(added);
            if names == before {
                return Ok(raw.to_string());
            }
            if names.is_empty() {
                emptied(&text, key, "[]", when_empty)
            } else {
                with_key_line(&text, &held, key, &flow_value(&flow_list(&names)))
            }
        }
        Written::BlockList(entries) => {
            let Some(edits) = block_list_edits(&text, key, &held, entries, keep, add)? else {
                return Ok(raw.to_string());
            };
            let edited = with_edits(&text, edits.lines);
            if edits.left == 0 {
                emptied(&edited, key, "[]", when_empty)
            } else {
                edited
            }
        }
        _ if add.is_empty() => return Ok(raw.to_string()),
        _ => {
            return Err(EditRefusal::AnotherShape {
                key: key.to_string(),
                holds: shape_of(&document, key),
                wanted: "a list",
            });
        }
    };
    only_changing(&text, after, key)
}

struct BlockListEdits {
    lines: Vec<LineEdit>,
    /// How many items the list has after them.
    left: usize,
}

/// The line changes that make `entries` what `keep` and `add` say, or `None` when they are already.
fn block_list_edits(
    text: &str,
    key: &str,
    held: &HeldValue,
    entries: &[BlockEntry],
    keep: &dyn Fn(&str) -> Kept,
    add: &[String],
) -> Result<Option<BlockListEdits>, EditRefusal> {
    let ending = Document::from_text(text).line_ending();
    let first = held.first_entry_line(text);
    let line = text.get(first.clone()).unwrap_or_default();
    let indentation = line.split('-').next().unwrap_or_default();
    let item = |name: &str| {
        format!(
            "{indentation}- {}{ending}",
            flow_value(&Setting::text(name))
        )
    };
    let mut lines: Vec<LineEdit> = Vec::new();
    let mut kept: Vec<(String, &BlockEntry)> = Vec::new();
    let mut kept_names: HashSet<String> = HashSet::new();
    let unmoved: HashSet<&str> = each(entries)
        .filter(|entry| keep(&entry.name) == Kept::Same)
        .map(|entry| entry.name.as_str())
        .collect();
    for entry in each(entries) {
        let name = match keep(&entry.name) {
            Kept::Same => {
                kept_names.insert(entry.name.clone());
                kept.push((entry.name.clone(), entry));
                continue;
            }
            Kept::As(name) => Some(name)
                .filter(|name| !unmoved.contains(name.as_str()) && !kept_names.contains(name)),
            Kept::Gone => None,
        };
        let replacement = match name {
            Some(name) => {
                let line = item(&name);
                kept_names.insert(name.clone());
                kept.push((name, entry));
                line
            }
            None if entry.has_lines_under => {
                return Err(EditRefusal::LinesUnder {
                    key: key.to_string(),
                    name: entry.name.clone(),
                });
            }
            None => String::new(),
        };
        lines.push(LineEdit {
            range: entry.line.clone(),
            text: replacement,
        });
    }
    let mut added: Vec<&String> = each(add)
        .filter(|name| !kept_names.contains(*name))
        .collect();
    added.sort_by(|left, right| compare_text(left, right));
    added.dedup();
    if lines.is_empty() && added.is_empty() {
        return Ok(None);
    }
    let in_order = kept.is_sorted_by(|(left, _), (right, _)| compare_text(left, right).is_le());
    let left = kept.len() + added.len();
    let start = if kept.is_empty() {
        first.start
    } else {
        start_of_comments_above(text, first.start)
    };
    for name in each(added) {
        let before = if in_order {
            kept.partition_point(|(held, _)| compare_text(held, name).is_le())
                .checked_sub(1)
                .and_then(|at| kept.get(at))
        } else {
            kept.last()
        };
        // After the entry it follows and what sits under it, so a comment above the next one stays
        // with that one; first in the list, where the list starts.
        let at = before.map_or(start, |(_, entry)| entry.end);
        lines.push(LineEdit {
            range: at..at,
            text: item(name),
        });
    }
    Ok(Some(BlockListEdits { lines, left }))
}

/// Where the run of comment lines that ends at `at` starts.
fn start_of_comments_above(text: &str, at: usize) -> usize {
    let mut start = at;
    while let Some(above) = text.get(..start).and_then(|head| head.strip_suffix('\n')) {
        let line_start = above.rfind('\n').map_or(0, |newline| newline + 1);
        let line = above.get(line_start..).unwrap_or_default();
        if !answer_format::whitespace::trim(line).starts_with('#') {
            break;
        }
        start = line_start;
    }
    start
}

/// One line of `relation_notes` while it is edited: the note, if the line holds one, and where.
struct NoteEdit {
    held: HeldNote,
    name: String,
}

/// What became of each held note, in order; `None` for one that goes.
fn notes_after(
    held: Vec<HeldNote>,
    keep: &dyn Fn(&str) -> Kept,
) -> Result<Vec<Option<NoteEdit>>, EditRefusal> {
    let mut after: Vec<Option<NoteEdit>> = Vec::with_capacity(held.len());
    let unmoved: Vec<HeldNote> = held
        .iter()
        .filter(|note| keep(&note.name) == Kept::Same)
        .cloned()
        .collect();
    for note in held {
        let name = match keep(&note.name) {
            Kept::Same => note.name.clone(),
            Kept::As(name) => {
                let twin = unmoved
                    .iter()
                    .find(|other| other.name == name)
                    .map(|other| (&other.name, &other.text))
                    .or_else(|| {
                        after
                            .iter()
                            .flatten()
                            .find(|edit| edit.name == name)
                            .map(|edit| (&edit.held.name, &edit.held.text))
                    });
                match twin {
                    None => name,
                    Some((_, text)) if *text == note.text && note.lines != NoteLines::Unread => {
                        after.push(None);
                        continue;
                    }
                    Some((other, _)) => {
                        return Err(EditRefusal::NotesMeet {
                            first: other.clone(),
                            second: note.name,
                        });
                    }
                }
            }
            Kept::Gone if note.lines == NoteLines::Unread => {
                return Err(EditRefusal::LinesUnder {
                    key: NOTES_KEY.to_string(),
                    name: note.name,
                });
            }
            Kept::Gone => {
                after.push(None);
                continue;
            }
        };
        after.push(Some(NoteEdit { held: note, name }));
    }
    Ok(after)
}

fn member_text(name: &str, text: &str) -> String {
    format!("{}: {}", key_text(name), flow_value(&Setting::text(text)))
}

/// `raw` with each note kept as `keep` says and, with `set`, the note about that name holding that
/// text. Two different notes never become one, and a note of several lines is never replaced. The
/// comments that go with a note are given back.
pub fn edit_notes(
    raw: &str,
    keep: &dyn Fn(&str) -> Kept,
    set: Option<(&str, &str)>,
) -> Result<PatchedFrontmatter, EditRefusal> {
    let text = framed(raw)?;
    let document = Document::from_text(&text);
    let nothing_taken = |text: String| PatchedFrontmatter {
        text,
        taken: Vec::new(),
    };
    let mut taken = Vec::new();
    let Some(held) = HeldValue::of(&document, NOTES_KEY) else {
        return Ok(nothing_taken(match set {
            None => raw.to_string(),
            Some((name, note)) => apply(
                &text,
                &KeyChange::set(
                    NOTES_KEY,
                    Setting::Map(vec![(name.to_string(), Setting::text(note))]),
                ),
            ),
        }));
    };
    let after = match (&held.written, set) {
        (Written::Blank, Some((name, note))) => with_key_line(
            &text,
            &held,
            NOTES_KEY,
            &format!("{{ {} }}", member_text(name, note)),
        ),
        (Written::FlowMap(members), _) => {
            let Some(members) = flow_members(members, keep, set)? else {
                return Ok(nothing_taken(raw.to_string()));
            };
            if members.is_empty() {
                emptied(&text, NOTES_KEY, "{}", Emptied::NoKey)
            } else {
                with_key_line(
                    &text,
                    &held,
                    NOTES_KEY,
                    &format!("{{ {} }}", members.join(", ")),
                )
            }
        }
        (Written::BlockMap(entries), _) => {
            let (lines, left) = block_note_edits(&text, &document, entries, keep, set, &mut taken)?;
            if lines.is_empty() {
                return Ok(nothing_taken(raw.to_string()));
            }
            let edited = with_edits(&text, lines);
            if left == 0 {
                emptied(&edited, NOTES_KEY, "{}", Emptied::NoKey)
            } else {
                edited
            }
        }
        (_, None) => return Ok(nothing_taken(raw.to_string())),
        (_, Some(_)) => {
            return Err(EditRefusal::AnotherShape {
                key: NOTES_KEY.to_string(),
                holds: shape_of(&document, NOTES_KEY),
                wanted: "a map of notes",
            });
        }
    };
    let text = only_changing(&text, after, NOTES_KEY)?;
    Ok(PatchedFrontmatter { text, taken })
}

/// The comments on the lines of a note that go with it: those under its line, or under its block
/// text, in which a line that starts with `#` is text.
fn comments_under(document: &Document, entry: &BlockEntry) -> Vec<TakenText> {
    let raw = document.raw();
    let written = raw.get(entry.line.start..entry.end).unwrap_or_default();
    let above = raw.get(..entry.line.start).unwrap_or_default();
    let first = above.matches('\n').count() + 1;
    let lines = Line::all(written);
    let depth = lines.first().map_or(0, |line| {
        vault_document::frontmatter::indentation(line.text)
    });
    let after_note = block_text_end(&lines, 1, depth, &entry.value).unwrap_or(1);
    lines
        .iter()
        .enumerate()
        .skip(after_note)
        .map(|(index, line)| (index, answer_format::whitespace::trim(line.text)))
        .filter(|(_, text)| !text.is_empty() && !is_structural(text))
        .map(|(index, text)| TakenText {
            line: first + index,
            text: text.to_string(),
        })
        .collect()
}

/// The members of a `{ name: text }` line after the edit, or `None` when they are as they were. A
/// member that is no `name: text` is kept as written.
fn flow_members(
    members: &[String],
    keep: &dyn Fn(&str) -> Kept,
    set: Option<(&str, &str)>,
) -> Result<Option<Vec<String>>, EditRefusal> {
    let notes: Vec<Option<HeldNote>> = members
        .iter()
        .map(|member| HeldNote::of_member(member))
        .collect();
    let mut after = notes_after(notes.iter().flatten().cloned().collect(), keep)?.into_iter();
    let mut next: Vec<String> = Vec::with_capacity(members.len() + 1);
    let mut is_set = false;
    for (member, note) in members.iter().zip(&notes) {
        if note.is_none() {
            next.push(member.clone());
            continue;
        }
        let Some(edit) = after.next().flatten() else {
            continue;
        };
        if let Some((name, text)) = set.filter(|(name, _)| *name == edit.name) {
            is_set = true;
            if edit.held.text != text {
                next.push(member_text(name, text));
                continue;
            }
        }
        next.push(if edit.name == edit.held.name {
            member.clone()
        } else {
            renamed(member, &edit.name)
        });
    }
    if let Some((name, text)) = set.filter(|_| !is_set) {
        next.push(member_text(name, text));
    }
    Ok((next != members).then_some(next))
}

/// `line`, an entry, with another name before its value as written.
fn renamed(line: &str, name: &str) -> String {
    let value = vault_document::frontmatter::entry_parts(line).map_or("", |(_, written)| written);
    format!("{}: {value}", key_text(name))
}

/// The line changes of a block of notes, and how many notes it has after them; `taken` gets the
/// comments that go.
fn block_note_edits(
    text: &str,
    document: &Document,
    entries: &[BlockEntry],
    keep: &dyn Fn(&str) -> Kept,
    set: Option<(&str, &str)>,
    taken: &mut Vec<TakenText>,
) -> Result<(Vec<LineEdit>, usize), EditRefusal> {
    let ending = document.line_ending();
    let indentation = entries.first().map_or_else(
        || "  ".to_string(),
        |entry| {
            let line = text.get(entry.line.clone()).unwrap_or_default();
            line.chars()
                .take(vault_document::frontmatter::indentation(line))
                .collect()
        },
    );
    let held: Vec<HeldNote> = entries
        .iter()
        .map(|entry| HeldNote::of_entry(document, entry))
        .collect();
    let after = notes_after(held, keep)?;
    let mut lines: Vec<LineEdit> = Vec::new();
    let mut left = 0;
    let mut is_set = false;
    let mut is_under_text = false;
    for (entry, edit) in entries.iter().zip(&after) {
        let is_block = is_block_indicator(&entry.value);
        let Some(edit) = edit else {
            // A block text goes whole. A comment under a one-line note stays, unless the note that is
            // then above it is a block text, of which it would become a line.
            let end = if is_block || is_under_text {
                taken.extend(comments_under(document, entry));
                entry.end
            } else {
                entry.line.end
            };
            lines.push(LineEdit {
                range: entry.line.start..end,
                text: String::new(),
            });
            continue;
        };
        is_under_text = is_block;
        left += 1;
        let mut line = None;
        if let Some((name, note)) = set.filter(|(name, _)| *name == edit.name) {
            is_set = true;
            if edit.held.text != note {
                if edit.held.lines != NoteLines::One {
                    return Err(EditRefusal::NoteOfSeveralLines {
                        name: name.to_string(),
                    });
                }
                line = Some(member_text(name, note));
            }
        }
        if line.is_none() && edit.name != edit.held.name {
            line = Some(renamed(
                text.get(entry.line.clone()).unwrap_or_default(),
                &edit.name,
            ));
        }
        if let Some(line) = line {
            lines.push(LineEdit {
                range: entry.line.clone(),
                text: format!("{indentation}{line}{ending}"),
            });
        }
    }
    if let Some((name, note)) = set.filter(|_| !is_set) {
        left += 1;
        let at = entries.last().map_or(0, |entry| entry.end);
        lines.push(LineEdit {
            range: at..at,
            text: format!("{indentation}{}{ending}", member_text(name, note)),
        });
    }
    Ok((lines, left))
}

/// `raw` with the one-line value of `key` set to `value`, or with the key's line gone for `None`.
/// Comments under the key stay; a value of several lines is refused.
pub fn edit_text(raw: &str, key: &str, value: Option<&str>) -> Result<String, EditRefusal> {
    let text = framed(raw)?;
    let document = Document::from_text(&text);
    let Some(held) = HeldValue::of(&document, key) else {
        return Ok(match value {
            None => raw.to_string(),
            Some(value) => apply(&text, &KeyChange::set(key, Setting::text(value))),
        });
    };
    if document.frontmatter().text(key) == value {
        return Ok(raw.to_string());
    }
    if document
        .value_range(key)
        .is_some_and(|range| range.end > held.key_line.end)
        && held.written != Written::Blank
    {
        return Err(EditRefusal::LinesUnder {
            key: key.to_string(),
            name: "the value".to_string(),
        });
    }
    let after = match value {
        Some(value) => with_key_line(&text, &held, key, &flow_value(&Setting::text(value))),
        None if held.has_text_under => {
            return Err(EditRefusal::LinesUnder {
                key: key.to_string(),
                name: "the value".to_string(),
            });
        }
        None if held.repeated => {
            return Err(EditRefusal::Repeated {
                key: key.to_string(),
            });
        }
        None => document
            .with_range_replaced(held.key_line, "")
            .unwrap_or_else(|| text.clone()),
    };
    only_changing(&text, after, key)
}
