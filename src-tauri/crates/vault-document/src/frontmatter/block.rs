//! The lines between the two `---` fences read as top-level keys and their values.
//!
//! The shapes are the ones a vault holds: `key: scalar`, `key: [a, b]`, `key: { x: 1 }`, a block
//! list under `key:`, a block mapping under `key:` and a `|` or `>` block scalar. A line that is
//! none of them is a diagnostic, never a refusal: the node still loads with what could be read.
//!
//! A top-level key starts at the frontmatter's margin ([`super::Margin`]); a line indented past
//! the key above it belongs to that key's value, as YAML nests it, and is never a key of its own.

use answer_format::whitespace::{is_line_terminator, is_whitespace, trim};
use indexmap::IndexMap;

use super::block_scalar::{BlockIndicator, read_block_scalar};
use super::diagnostic::{Diagnostic, LineFault, unclosed_mark};
use super::entry_line::{EntryLine, read_entry};
use super::inline::split_top_level;
use super::line::Line;
use super::margin::{indentation, is_structural};
use super::quoting::{QuoteFault, parse_scalar, quote_fault, suggested_value, unquote};
use super::value::{Scalar, Value};
use crate::schema::GRAPH_ARRAY_KEYS;

/// Keys that would shadow what a JavaScript object inherits; the vault never holds them.
const UNSAFE_KEYS: [&str; 3] = ["__proto__", "constructor", "prototype"];

/// One top-level key and the lines it owns.
#[derive(Debug, Clone, PartialEq)]
pub struct ReadEntry {
    pub key: String,
    /// Index of the key's line among the lines read.
    pub first_line: usize,
    /// The lines a new value replaces: the key line, and every line indented under it when the
    /// key opens a block (no value on its line, or `|` or `>`).
    pub line_count: usize,
    /// The lines that go with the key: the key line and every line indented under it.
    pub owned_line_count: usize,
    /// `None` for a key the reader refuses.
    pub value: Option<Value>,
}

#[derive(Debug, Default)]
pub struct ReadBlock {
    pub entries: Vec<ReadEntry>,
    pub diagnostics: Vec<Diagnostic>,
}

/// Reads `lines`, the lines between the fences; `lines[0]` is line 2 of the file.
pub fn read_block(lines: &[Line<'_>]) -> ReadBlock {
    let mut block = ReadBlock::default();
    let mut index = 0;
    while index < lines.len() {
        index = read_entry_at(lines, index, &mut block);
    }
    block
}

/// The line number a diagnostic reports for `lines[index]`.
fn number(index: usize) -> usize {
    index + 2
}

fn text_at<'a>(lines: &[Line<'a>], index: usize) -> &'a str {
    lines.get(index).map_or("", |line| line.text)
}

fn starts_with_whitespace(text: &str) -> bool {
    text.chars().next().is_some_and(is_whitespace)
}

/// `^\s+-\s+` : an indented list item that no key owns.
fn is_indented_list_item(text: &str) -> bool {
    starts_with_whitespace(text) && list_marker_rest(text).is_some()
}

/// Whether a line opens a block list: `- ` with an item after it or with none.
pub fn is_list_line(text: &str) -> bool {
    list_marker_rest(text).is_some()
}

/// What follows `-` and at least one whitespace character after optional leading whitespace.
fn list_marker_rest(text: &str) -> Option<&str> {
    let rest = text.trim_start_matches(is_whitespace).strip_prefix('-')?;
    rest.starts_with(is_whitespace).then_some(rest)
}

/// `^\s*-\s+(.+)$` : the item of a block list. `.` takes no line break, so a break inside the item
/// ends the list.
///
/// The expression gives back whitespace one character at a time until what is left holds no line
/// break; that is the longest whitespace run that stops after the last break, found here in one
/// pass instead of one pass per character given back.
pub fn list_item(text: &str) -> Option<&str> {
    let rest = list_marker_rest(text)?;
    let whitespace = characters(rest)
        .take_while(|(_, character)| is_whitespace(*character))
        .count();
    let mut length = 0;
    let mut after_last_break = 1;
    for (index, (_, character)) in characters(rest).enumerate() {
        length = index + 1;
        if is_line_terminator(character) {
            after_last_break = index + 1;
        }
    }
    // The item starts after `skipped` characters of the whitespace and is not empty.
    let skipped = whitespace.min(length.saturating_sub(1));
    if skipped < after_last_break {
        return None;
    }
    let start = characters(rest)
        .nth(skipped)
        .map_or(rest.len(), |(index, _)| index);
    rest.get(start..)
}

/// The characters of `text` with the offset each starts at; a test thread counts each one read.
fn characters(text: &str) -> impl Iterator<Item = (usize, char)> + '_ {
    text.char_indices().inspect(|_| {
        #[cfg(test)]
        tests::CHARACTERS_READ.with(|count| count.set(count.get() + 1));
    })
}

/// The index of the first line from `start` that a line indented `indent` deep does not own: the
/// next structural line indented no deeper. With `items_at_indent`, a list item at `indent` is
/// still owned: a block list written at its key's own column.
fn block_end(lines: &[Line<'_>], start: usize, indent: usize, items_at_indent: bool) -> usize {
    (start..lines.len())
        .find(|&at| {
            let text = text_at(lines, at);
            let depth = indentation(text);
            is_structural(text)
                && (depth < indent
                    || (depth == indent && !(items_at_indent && list_marker_rest(text).is_some())))
        })
        .unwrap_or(lines.len())
}

/// The index after the last line in `start..end` that goes with a key indented `indent` deep: a
/// structural line, or a comment indented past the key; `start` when there is none. The blank
/// lines and shallower comments after it are not the entry's.
fn owned_end(lines: &[Line<'_>], start: usize, end: usize, indent: usize) -> usize {
    (start..end)
        .rev()
        .find(|&at| {
            let text = text_at(lines, at);
            is_structural(text) || (!trim(text).is_empty() && indentation(text) > indent)
        })
        .map_or(start, |at| at + 1)
}

/// The first structural line under a key indented `indent` deep, when it says a block follows: a
/// block list or a block mapping.
fn nested_kind(lines: &[Line<'_>], start: usize, indent: usize) -> Option<Nested> {
    let first = (start..lines.len()).find(|&at| is_structural(text_at(lines, at)))?;
    let text = text_at(lines, first);
    let depth = indentation(text);
    if is_list_line(text) && depth >= indent {
        return Some(Nested::List);
    }
    (depth > indent).then_some(Nested::Mapping)
}

#[derive(PartialEq, Eq)]
enum Nested {
    List,
    Mapping,
}

fn read_entry_at(lines: &[Line<'_>], index: usize, block: &mut ReadBlock) -> usize {
    let text = text_at(lines, index);
    if !is_structural(text) {
        return index + 1;
    }
    let indent = indentation(text);
    let entry = if trim(text).starts_with(':') {
        None
    } else {
        read_entry(text)
    };
    let Some(EntryLine { key, value }) = entry else {
        if !trim(text).starts_with(':') {
            report_line_without_entry(text, number(index), &mut block.diagnostics);
        }
        let end = block_end(lines, index + 1, indent, false);
        report_unread(lines, index + 1..end, None, &mut block.diagnostics);
        return owned_end(lines, index + 1, end, indent);
    };
    let line_number = number(index);
    if let Some(indicator) = BlockIndicator::of(&value) {
        let end = block_end(lines, index + 1, indent, false);
        let scalar = read_block_scalar(
            lines.get(..end).unwrap_or_default(),
            index + 1,
            indent,
            &indicator,
        );
        // From the key's next line, as for a list or a mapping: the text's own lines are indented
        // past the key, and the blank lines after its last one stay out of the entry.
        let owned = owned_end(lines, index + 1, end, indent);
        let span = EntryLines::block(index, owned);
        block.finish_entry(
            key.clone(),
            Value::Text(scalar.text),
            &span,
            line_number,
            true,
        );
        report_unread(lines, scalar.next..end, Some(&key), &mut block.diagnostics);
        return owned;
    }
    if value.is_empty() {
        return match nested_kind(lines, index + 1, indent) {
            Some(Nested::List) => {
                let end = block_end(lines, index + 1, indent, true);
                let (items, unread) = read_block_list(lines, index + 1, end);
                let owned = owned_end(lines, index + 1, end, indent);
                let span = EntryLines::block(index, owned);
                block.finish_entry(key.clone(), Value::List(items), &span, line_number, false);
                for at in unread {
                    report_unread(lines, at..at + 1, Some(&key), &mut block.diagnostics);
                }
                owned
            }
            Some(Nested::Mapping) => {
                let end = block_end(lines, index + 1, indent, false);
                let members = read_block_mapping(lines, index + 1, end, &mut block.diagnostics);
                let owned = owned_end(lines, index + 1, end, indent);
                let span = EntryLines::block(index, owned);
                block.finish_entry(key, Value::Map(Box::new(members)), &span, line_number, true);
                owned
            }
            None => {
                let end = block_end(lines, index + 1, indent, false);
                let owned = owned_end(lines, index + 1, end, indent);
                let span = EntryLines::block(index, owned);
                block.finish_entry(key, Value::Text(String::new()), &span, line_number, true);
                owned
            }
        };
    }
    let (scalar, check_relation) =
        if value.starts_with('[') && value.ends_with(']') && value.chars().count() >= 2 {
            let inner = value.get(1..value.len() - 1).unwrap_or_default();
            let items = split_top_level(inner, ',', false)
                .into_iter()
                .map(|part| unquote(trim(part)))
                .filter(|item| !item.is_empty())
                .collect();
            (Value::List(items), false)
        } else if value.starts_with('{') && value.ends_with('}') && value.chars().count() >= 2 {
            let members = read_inline_mapping(&value, line_number, &mut block.diagnostics);
            (Value::Map(Box::new(members)), true)
        } else {
            report_literal_text(&key, line_number, &value, &mut block.diagnostics);
            let scalar = match parse_scalar(&value) {
                Scalar::Text(text) => Value::Text(text),
                Scalar::Number(number) => Value::Number(number),
                Scalar::Bool(flag) => Value::Bool(flag),
            };
            (scalar, true)
        };
    let end = block_end(lines, index + 1, indent, false);
    let owned = owned_end(lines, index + 1, end, indent);
    let span = EntryLines {
        first_line: index,
        next: index + 1,
        owned_next: owned,
    };
    block.finish_entry(key.clone(), scalar, &span, line_number, check_relation);
    report_unread(lines, index + 1..end, Some(&key), &mut block.diagnostics);
    owned
}

fn report_line_without_entry(text: &str, line_number: usize, diagnostics: &mut Vec<Diagnostic>) {
    let trimmed = trim(text);
    if is_indented_list_item(text) {
        diagnostics.push(Diagnostic::list_item_without_key(line_number));
    } else if !trimmed.is_empty() && !trimmed.starts_with('#') {
        diagnostics.push(Diagnostic::must_use_key_value(line_number));
    }
}

/// Reports each line in `range` that sits under a top-level line but is not part of its value:
/// under `key`, a `key: value` line is said to be no key; any other line is reported as it would
/// be at the top level.
fn report_unread(
    lines: &[Line<'_>],
    range: std::ops::Range<usize>,
    key: Option<&str>,
    diagnostics: &mut Vec<Diagnostic>,
) {
    for at in range {
        let text = text_at(lines, at);
        if !is_structural(text) || trim(text).starts_with(':') {
            continue;
        }
        if is_indented_list_item(text) || read_entry(text).is_none() {
            report_line_without_entry(text, number(at), diagnostics);
        } else if let Some(key) = key {
            diagnostics.push(Diagnostic::indented_under(number(at), key));
        }
    }
}

/// The items of a block list in `lines[start..end]`, and the lines it does not read: its `- `
/// lines are its items. A line indented past the first item continues the item above it, and so
/// does a deeper `- ` line once one has; the vault holds no nesting, so such lines are not read
/// and not reported. Any other line is unread.
fn read_block_list(lines: &[Line<'_>], start: usize, end: usize) -> (Vec<String>, Vec<usize>) {
    let mut items = Vec::new();
    let mut unread = Vec::new();
    let mut first_indent = None;
    let mut continuing = false;
    for at in start..end {
        let text = text_at(lines, at);
        if !is_structural(text) {
            continue;
        }
        let nested = first_indent.is_some_and(|first| indentation(text) > first);
        if let Some(item) = list_item(text).filter(|_| !(continuing && nested)) {
            first_indent.get_or_insert_with(|| indentation(text));
            items.push(unquote(trim(item)));
            continuing = false;
        } else {
            if !nested {
                unread.push(at);
            }
            continuing = true;
        }
    }
    (items, unread)
}

/// The members of the block under a key, `lines[start..end]`. Deeper lines are members of the same
/// mapping, not nested ones: the vault holds no nesting.
fn read_block_mapping(
    lines: &[Line<'_>],
    start: usize,
    end: usize,
    diagnostics: &mut Vec<Diagnostic>,
) -> IndexMap<String, Scalar> {
    let mut members = IndexMap::new();
    for at in start..end {
        let text = text_at(lines, at);
        if !is_structural(text) {
            continue;
        }
        let line_number = number(at);
        if let Some(member) = read_mapping_member(text, line_number, diagnostics) {
            report_quote_fault(&member.key, line_number, &member.value, diagnostics);
            insert_member(&mut members, member, line_number, diagnostics);
        }
    }
    members
}

fn read_inline_mapping(
    value: &str,
    line_number: usize,
    diagnostics: &mut Vec<Diagnostic>,
) -> IndexMap<String, Scalar> {
    let mut members = IndexMap::new();
    let inner = trim(value.get(1..value.len() - 1).unwrap_or_default());
    if inner.is_empty() {
        return members;
    }
    for part in split_top_level(inner, ',', true) {
        if let Some(member) = read_mapping_member(part, line_number, diagnostics) {
            report_quote_fault(&member.key, line_number, &member.value, diagnostics);
            insert_member(&mut members, member, line_number, diagnostics);
        }
    }
    members
}

fn read_mapping_member(
    text: &str,
    line_number: usize,
    diagnostics: &mut Vec<Diagnostic>,
) -> Option<EntryLine> {
    let member = read_entry(text);
    let trimmed = trim(text);
    if member.is_none() && !trimmed.is_empty() && !trimmed.starts_with('#') {
        diagnostics.push(Diagnostic::must_use_key_value(line_number));
    }
    member
}

fn insert_member(
    members: &mut IndexMap<String, Scalar>,
    member: EntryLine,
    line_number: usize,
    diagnostics: &mut Vec<Diagnostic>,
) {
    if UNSAFE_KEYS.contains(&member.key.as_str()) {
        diagnostics.push(Diagnostic::unsafe_key(line_number, &member.key));
        return;
    }
    members.insert(member.key, parse_scalar(&member.value));
}

/// A value that opens a quote it does not close as its last character is read as literal text
/// everywhere, while the node loads cleanly; say so.
fn report_quote_fault(
    key: &str,
    line_number: usize,
    value: &str,
    diagnostics: &mut Vec<Diagnostic>,
) {
    let Some(fault) = quote_fault(value) else {
        return;
    };
    let suggestion = suggested_value(value);
    let repair = if suggestion.is_empty() {
        String::new()
    } else {
        format!(": `{key}: {suggestion}`")
    };
    let how = match fault {
        QuoteFault::ClosesEarly => {
            "closes its quote before the end of the value, so the rest is read as literal text"
        }
        QuoteFault::NeverCloses => {
            "opens a quote the value never closes, so the quote is read as literal text"
        }
    };
    let line_fault = match fault {
        QuoteFault::ClosesEarly => LineFault::QuoteClosesEarly,
        QuoteFault::NeverCloses => LineFault::QuoteNeverCloses,
    };
    diagnostics.push(Diagnostic {
        code: super::diagnostic::DiagnosticCode::MalformedQuotedScalar,
        line: line_number,
        message: format!(
            "Frontmatter line {line_number} `{key}:` {how}. Close the quote or remove it{repair}"
        ),
        fault: line_fault,
    });
}

/// What a top-level value opens and never closes: a quote, or a list or a mapping, each then read as
/// literal text. A relation key is reported for holding no list instead.
fn report_literal_text(
    key: &str,
    line_number: usize,
    value: &str,
    diagnostics: &mut Vec<Diagnostic>,
) {
    report_quote_fault(key, line_number, value, diagnostics);
    if GRAPH_ARRAY_KEYS.contains(&key) {
        return;
    }
    if let Some(fault) = unclosed_mark(value) {
        diagnostics.push(Diagnostic::unclosed_value(line_number, key, fault));
    }
}

/// The lines of one entry, as indexes among the lines read.
struct EntryLines {
    first_line: usize,
    /// After the lines a new value replaces.
    next: usize,
    /// After every line that goes with the key.
    owned_next: usize,
}

impl EntryLines {
    /// A key that opens a block: its value is every line under it.
    fn block(first_line: usize, next: usize) -> Self {
        Self {
            first_line,
            next,
            owned_next: next,
        }
    }
}

impl ReadBlock {
    /// Records an entry. `check_relation` is whether a value that is not a list is reported for a
    /// relation key.
    fn finish_entry(
        &mut self,
        key: String,
        value: Value,
        lines: &EntryLines,
        line_number: usize,
        check_relation: bool,
    ) {
        let first_line = lines.first_line;
        let line_count = lines.next.saturating_sub(first_line).max(1);
        let owned_line_count = lines.owned_next.saturating_sub(first_line).max(line_count);
        if UNSAFE_KEYS.contains(&key.as_str()) {
            self.diagnostics
                .push(Diagnostic::unsafe_key(line_number, &key));
            self.entries.push(ReadEntry {
                key,
                first_line,
                line_count,
                owned_line_count,
                value: None,
            });
            return;
        }
        if check_relation && GRAPH_ARRAY_KEYS.contains(&key.as_str()) && value.as_list().is_none() {
            self.diagnostics.push(Diagnostic::relation_not_a_list(
                line_number,
                &key,
                value.as_text(),
            ));
        }
        let mut value = value;
        if let Value::List(items) = &mut value {
            // A list is kept for as long as its document is: without the room it grew into.
            items.shrink_to_fit();
        }
        self.entries.push(ReadEntry {
            key,
            first_line,
            line_count,
            owned_line_count,
            value: Some(value),
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use proptest::prelude::*;
    use std::cell::Cell;

    thread_local! {
        /// Characters `characters` handed out on this thread.
        pub(super) static CHARACTERS_READ: Cell<usize> = const { Cell::new(0) };
    }

    /// The expression itself, taking back one whitespace character at a time.
    fn list_item_by_giving_back(text: &str) -> Option<&str> {
        let rest = list_marker_rest(text)?;
        let whitespace = rest
            .chars()
            .take_while(|character| is_whitespace(*character))
            .count();
        (1..=whitespace).rev().find_map(|skipped| {
            let start = rest
                .char_indices()
                .nth(skipped)
                .map_or(rest.len(), |(index, _)| index);
            let item = rest.get(start..)?;
            (!item.is_empty() && !item.chars().any(is_line_terminator)).then_some(item)
        })
    }

    proptest! {
        #[test]
        fn one_pass_gives_the_item_the_expression_gives(
            text in proptest::collection::vec(
                prop_oneof![Just(' '), Just('\t'), Just('\r'), Just('\n'), Just('\u{2028}'), Just('-'), Just('a')],
                0..24,
            )
        ) {
            let text: String = text.into_iter().collect();
            prop_assert_eq!(list_item(&text), list_item_by_giving_back(&text));
        }
    }

    #[test]
    fn a_dash_and_eight_thousand_carriage_returns_is_read_in_one_pass() {
        let text = format!("- {}", "\r".repeat(8_000));
        let before = CHARACTERS_READ.with(Cell::get);
        assert_eq!(list_item(&text), None);
        assert_eq!(list_item(&format!("{text}x")), Some("x"));
        // Three passes over each line at most: the whitespace, the line breaks and the item's
        // start. The line-break pass reads every character of both lines, so a count below that
        // means the characters were read past the counter.
        let read = CHARACTERS_READ.with(Cell::get) - before;
        assert!(
            read <= 3 * (2 * text.len() + 1),
            "a line of whitespace is read in one pass: {read}"
        );
        assert!(read >= 2 * text.len(), "every character is counted: {read}");
    }
}
