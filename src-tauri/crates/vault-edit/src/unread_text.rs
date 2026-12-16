//! The text of a whole frontmatter that no read shows: comments, a text of several lines in a map,
//! words under a list item, lines that are no entry, and the older of two values of one key. A write
//! that removes a file gives it back. A comment after a value is not here: a read shows it as part of
//! the value. One pass over the lines of each key.

use std::collections::{HashMap, HashSet};

use answer_format::whitespace::trim;
use vault_document::Document;
use vault_document::frontmatter::{
    Line, Value, block_text_end, entry_parts, indentation, is_structural,
};

use crate::comments::TakenText;
use crate::held_value::{BlockEntry, HeldValue, Written, has_text_under_its_name};

/// Every line of the frontmatter that holds such text, in order; a comment without the space before
/// it, any other line as written.
pub fn unread_text(document: &Document) -> Vec<TakenText> {
    let head = document
        .raw()
        .get(..document.body_range().start)
        .unwrap_or_default();
    let lines = Line::all(head);
    let between_fences = 1..lines.len().saturating_sub(1);
    let shown: HashSet<usize> = document
        .frontmatter()
        .keys()
        .filter_map(|key| HeldValue::of(document, key).map(|held| (key, held)))
        .flat_map(|(key, held)| shown_lines(document, key, &held))
        .collect();
    lines
        .iter()
        .enumerate()
        .filter(|(index, _)| between_fences.contains(index))
        .filter(|(_, line)| !trim(line.text).is_empty() && !shown.contains(&line.start))
        .map(|(index, line)| TakenText {
            line: index + 1,
            text: if is_structural(line.text) {
                line.text.trim_end().to_string()
            } else {
                trim(line.text).to_string()
            },
        })
        .collect()
}

/// Where each line of `key` that a read gives whole starts.
fn shown_lines(document: &Document, key: &str, held: &HeldValue) -> Vec<usize> {
    let key_line = held.key_line.start;
    let written = document.raw().get(held.lines.clone()).unwrap_or_default();
    let lines = Line::all_from(written, held.lines.start);
    let under = lines.get(1..).unwrap_or_default();
    match &held.written {
        Written::Blank | Written::FlowList => vec![key_line],
        Written::BlockList(entries) => std::iter::once(key_line)
            .chain(entries.iter().map(|entry| entry.line.start))
            .collect(),
        Written::BlockMap(entries) => std::iter::once(key_line)
            .chain(shown_members(document, key, entries, under))
            .collect(),
        Written::FlowMap(members) => {
            let read = read_members(document, key).len();
            if members.len() <= read {
                vec![key_line]
            } else {
                Vec::new()
            }
        }
        Written::Scalar => {
            let value = lines.first().and_then(|line| entry_parts(line.text));
            let depth = indentation(&held.indentation);
            let end = value
                .and_then(|(_, value)| block_text_end(&lines, 1, depth, value))
                .unwrap_or(1);
            lines.iter().take(end).map(|line| line.start).collect()
        }
    }
}

fn read_members<'a>(document: &'a Document, key: &str) -> HashSet<&'a str> {
    match document.frontmatter().get(key) {
        Some(Value::Map(members)) => members.keys().map(String::as_str).collect(),
        _ => HashSet::new(),
    }
}

/// The lines of a block map whose member a read gives. A member with a text of several lines is
/// given back whole, also the lines of it that a read takes for members of their own.
fn shown_members(
    document: &Document,
    key: &str,
    entries: &[BlockEntry],
    under: &[Line<'_>],
) -> Vec<usize> {
    let mut last: HashMap<String, usize> = HashMap::new();
    for line in under.iter().filter(|line| is_structural(line.text)) {
        if let Some((name, _)) = entry_parts(line.text) {
            last.insert(name, line.start);
        }
    }
    let texts: Vec<&BlockEntry> = entries
        .iter()
        .filter(|entry| has_text_under_its_name(document, entry))
        .collect();
    let read = read_members(document, key);
    last.into_iter()
        .filter(|(name, _)| read.contains(name.as_str()))
        .map(|(_, start)| start)
        .filter(|start| {
            !texts
                .iter()
                .any(|entry| (entry.line.start..entry.end).contains(start))
        })
        .collect()
}
