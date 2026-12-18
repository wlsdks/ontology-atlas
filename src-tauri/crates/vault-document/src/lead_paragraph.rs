//! The first paragraph of a body: the definition every surface shows, and the lines the concept
//! panel's editor replaces.

use std::ops::Range;

use answer_format::whitespace::{collapse_whitespace, is_whitespace, trim};

use crate::title_heading::heading_text;

/// The first paragraph and where it sits, in lines of the body.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LeadParagraph {
    /// The whole paragraph as one line; empty when there is none.
    pub text: String,
    /// Its lines, or the empty range at the line a new paragraph would go in at.
    pub lines: Range<usize>,
}

/// The first paragraph after the title heading (one of `titles`) and an optional `## Definition`.
/// `None` when a block that is no sentence (a table, HTML, an indented snippet) sits there.
/// O(lines up to its end).
pub fn lead_paragraph(body: &str, titles: &[&str]) -> Option<LeadParagraph> {
    let mut lines = lines(body).enumerate().peekable();
    let is_blank = |(_, line): &(usize, &str)| trim(line).is_empty();

    while lines.next_if(is_blank).is_some() {}
    if lines.next_if(|(_, line)| is_title(line, titles)).is_some() {
        while lines.next_if(is_blank).is_some() {}
    }
    if lines
        .next_if(|(_, line)| is_definition_heading(line))
        .is_some()
    {
        while lines.next_if(is_blank).is_some() {}
    }

    let start = lines
        .peek()
        .map_or_else(|| body.matches('\n').count() + 1, |&(at, _)| at);
    let mut paragraph: Vec<&str> = Vec::new();
    for (_, line) in lines {
        let trimmed = trim(line);
        if trimmed.is_empty() {
            break;
        }
        if is_underline(trimmed) || is_table_rule(trimmed) {
            return None;
        }
        if line.starts_with("    ") || line.starts_with('\t') {
            if paragraph.is_empty() {
                return None;
            }
            paragraph.push(trimmed);
            continue;
        }
        if opens_a_block_no_sentence_holds(trimmed) {
            return None;
        }
        if opens_another_block(trimmed) {
            break;
        }
        paragraph.push(trimmed);
    }
    Some(LeadParagraph {
        text: collapse_whitespace(&paragraph.join(" ")),
        lines: start..start + paragraph.len(),
    })
}

/// The lines, each without the carriage return an unusual line end leaves; the last keeps its own.
fn lines(body: &str) -> impl Iterator<Item = &str> {
    let last = body.matches('\n').count();
    body.split('\n').enumerate().map(move |(at, line)| {
        if at < last {
            line.strip_suffix('\r').unwrap_or(line)
        } else {
            line
        }
    })
}

/// The line past at most three spaces: more make it a snippet.
fn unindented(line: &str) -> Option<&str> {
    let text = line.trim_start_matches(' ');
    (line.len() - text.len() <= 3).then_some(text)
}

fn is_title(line: &str, titles: &[&str]) -> bool {
    unindented(line)
        .and_then(|line| line.strip_prefix('#'))
        .and_then(heading_text)
        .is_some_and(|text| titles.contains(&without_closing_marks(text)))
}

/// `Title ##` as `Title`.
fn without_closing_marks(text: &str) -> &str {
    let before = text.trim_end_matches('#');
    if before.len() < text.len() && before.ends_with(is_whitespace) {
        let title = trim(before);
        if !title.is_empty() {
            return title;
        }
    }
    text
}

fn is_definition_heading(line: &str) -> bool {
    let is_space = |character| matches!(character, ' ' | '\t');
    let Some(rest) = unindented(line)
        .and_then(|line| line.strip_prefix("##"))
        .filter(|rest| rest.starts_with(is_space))
        .and_then(|rest| rest.trim_start_matches(is_space).strip_prefix("Definition"))
    else {
        return false;
    };
    let after = rest.trim_end_matches(is_space);
    after.is_empty()
        || (after.starts_with(is_space)
            && after
                .trim_start_matches(is_space)
                .bytes()
                .all(|byte| byte == b'#'))
}

/// `===` or `---`, which make the line above a heading.
fn is_underline(trimmed: &str) -> bool {
    trimmed.bytes().all(|byte| byte == b'=') || trimmed.bytes().all(|byte| byte == b'-')
}

/// The start of a table's second row: `|:---`.
fn is_table_rule(trimmed: &str) -> bool {
    let cell = trimmed.strip_prefix('|').unwrap_or(trimmed);
    let cell = cell.trim_start_matches(is_whitespace);
    cell.strip_prefix(':').unwrap_or(cell).starts_with("---")
}

/// A table, HTML, an image or a link definition.
fn opens_a_block_no_sentence_holds(trimmed: &str) -> bool {
    trimmed.starts_with(['|', '<'])
        || trimmed.starts_with("![")
        || trimmed
            .strip_prefix('[')
            .and_then(|rest| rest.split_once(']'))
            .is_some_and(|(name, after)| !name.is_empty() && after.starts_with(':'))
}

/// A heading, a quote, a fence, a list item or a rule.
fn opens_another_block(trimmed: &str) -> bool {
    let after_hashes = trimmed.trim_start_matches('#');
    let hashes = trimmed.len() - after_hashes.len();
    let after_digits = trimmed.trim_start_matches(|character: char| character.is_ascii_digit());
    let is_item = |rest: Option<&str>| rest.is_some_and(|rest| rest.starts_with(is_whitespace));
    ((1..=6).contains(&hashes)
        && (after_hashes.is_empty() || after_hashes.starts_with(is_whitespace)))
        || trimmed.starts_with('>')
        || trimmed.starts_with("```")
        || trimmed.starts_with("~~~")
        || is_item(trimmed.strip_prefix(['-', '+', '*']))
        || (after_digits.len() < trimmed.len() && is_item(after_digits.strip_prefix(['.', ')'])))
        || is_rule_of(trimmed, '*')
        || is_rule_of(trimmed, '_')
}

/// Three or more of `mark`, spaces between them.
fn is_rule_of(trimmed: &str, mark: char) -> bool {
    trimmed
        .chars()
        .all(|character| character == mark || is_whitespace(character))
        && trimmed.matches(mark).count() >= 3
}
