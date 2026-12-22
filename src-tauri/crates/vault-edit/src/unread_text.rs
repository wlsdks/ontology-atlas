//! The text of a whole frontmatter that no read shows: comments, a text of several lines in a map,
//! words under a list item, lines that are no entry, and the older of two values of one key. A write
//! that removes a file gives it back. A comment after a value is not here: a read shows it as part of
//! the value. One pass over the lines of each key.

use std::collections::{HashMap, HashSet};
use std::ops::Range;

use answer_format::whitespace::trim;
use vault_document::Document;
use vault_document::frontmatter::{
    Line, Value, block_text_end, entry_parts, indentation, is_structural,
};

use crate::comments::TakenText;
use crate::held_value::{BlockEntry, HeldValue, Written, has_text_under_its_name, is_empty_bullet};
use crate::work::each;

/// Every line of the frontmatter that holds such text, in order; a comment without the space before
/// it, any other line as written.
pub fn unread_text(document: &Document) -> Vec<TakenText> {
    let front_matter = document
        .raw()
        .get(..document.body_range().start)
        .unwrap_or_default();
    let lines = Line::all(front_matter);
    let between_fences = 1..lines.len().saturating_sub(1);
    // A key written again has its last lines here, which are the ones read.
    let mut written: HashMap<&str, Range<usize>> = HashMap::new();
    let mut repeated: HashSet<&str> = HashSet::new();
    for (key, range) in document.written_entries() {
        if written.insert(key, range).is_some() {
            repeated.insert(key);
        }
    }
    let shown: HashSet<usize> = document
        .frontmatter()
        .iter()
        .filter_map(|(key, value)| {
            let range = written.remove(key.as_str())?;
            let held = HeldValue::at(document, range, repeated.contains(key.as_str()))?;
            Some(shown_lines(document, Some(value), &held))
        })
        .flatten()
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

/// Where each line of a key that a read gives whole starts, and each bullet with nothing after it,
/// which has nothing to give; `value` is what the read gives.
pub(crate) fn shown_lines(
    document: &Document,
    value: Option<&Value>,
    held: &HeldValue,
) -> Vec<usize> {
    let key_line = held.key_line.start;
    let written = document.raw().get(held.lines.clone()).unwrap_or_default();
    let lines = Line::all_from(written, held.lines.start);
    let under = lines.get(1..).unwrap_or_default();
    let empty_bullets = each(under)
        .filter(|line| is_empty_bullet(line.text))
        .map(|line| line.start);
    match &held.written {
        Written::Blank | Written::FlowList => vec![key_line],
        Written::BlockList(entries) => std::iter::once(key_line)
            .chain(each(entries).map(|entry| entry.line.start))
            .chain(empty_bullets)
            .collect(),
        Written::BlockMap(entries) => std::iter::once(key_line)
            .chain(outside_texts(
                document,
                entries,
                member_lines(value, under)
                    .into_values()
                    .chain(empty_bullets),
            ))
            .collect(),
        Written::FlowMap(members) => {
            #[expect(
                clippy::redundant_closure_for_method_calls,
                reason = "the map's crate is no dependency here, so its `len` has no path"
            )]
            let read = value.and_then(Value::as_map).map_or(0, |read| read.len());
            if members.len() <= read {
                vec![key_line]
            } else {
                Vec::new()
            }
        }
        Written::Scalar => {
            let entry = lines.first().and_then(|line| entry_parts(line.text));
            let depth = indentation(&held.indentation);
            let end = entry
                .and_then(|(_, value)| block_text_end(&lines, 1, depth, value))
                .unwrap_or(1);
            lines.iter().take(end).map(|line| line.start).collect()
        }
    }
}

/// Where the line starts that a read gives the value of each member from: the last one of its name,
/// also one that is written under another member.
pub(crate) fn member_lines(value: Option<&Value>, under: &[Line<'_>]) -> HashMap<String, usize> {
    let Some(read) = value.and_then(Value::as_map) else {
        return HashMap::new();
    };
    each(under)
        .filter(|line| is_structural(line.text))
        .filter_map(|line| Some((entry_parts(line.text)?.0, line.start)))
        .filter(|(name, _)| read.contains_key(name))
        .collect()
}

/// Those of `lines` that are in no text of several lines: such a text is given back whole, also the
/// lines of it that a read takes for members of their own.
fn outside_texts(
    document: &Document,
    entries: &[BlockEntry],
    lines: impl Iterator<Item = usize>,
) -> Vec<usize> {
    // In the order of their lines, and none inside another.
    let texts: Vec<Range<usize>> = each(entries)
        .filter(|entry| has_text_under_its_name(document, entry))
        .map(|entry| entry.line.start..entry.end)
        .collect();
    lines
        .filter(|start| {
            let above = texts.partition_point(|text| text.start <= *start);
            !above
                .checked_sub(1)
                .and_then(|at| texts.get(at))
                .is_some_and(|text| text.contains(start))
        })
        .collect()
}
