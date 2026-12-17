//! A note's first paragraph as the palette matches it, and the frontmatter it leaves out: the
//! TypeScript reader's `buildExcerpt` and `stripFrontmatterBlock`, each regular expression of theirs
//! written as the scan it performs. Every step is one pass over the text, O(n), except the table
//! separator, which may look again from each line start inside one run of blanks and dashes.

use answer_format::whitespace::is_whitespace;

use crate::similar_title::is_word_character;

/// The longest excerpt, in UTF-16 units.
const EXCERPT_MAX: usize = 320;
/// The longest emphasised run, in characters, between its underscores.
const EMPHASIS_INNER_MAX: usize = 400;

fn is_line_end(character: char) -> bool {
    matches!(character, '\n' | '\r' | '\u{2028}' | '\u{2029}')
}

fn at_line_start(text: &[char], at: usize) -> bool {
    at == 0 || text.get(at - 1).copied().is_some_and(is_line_end)
}

fn starts_with(text: &[char], at: usize, needle: &str) -> bool {
    let mut rest = text.get(at..).unwrap_or_default().iter();
    needle
        .chars()
        .all(|expected| rest.next() == Some(&expected))
}

/// The text without the frontmatter block at its start and the blank lines after it:
/// `stripFrontmatterBlock`. O(n).
pub fn strip_frontmatter_block(text: &str) -> &str {
    let Some(after_open) = text.strip_prefix("---") else {
        return text;
    };
    let rest = match after_open.find("\n---") {
        Some(close) => {
            let after = &after_open[close + 4..];
            after.strip_prefix('\n').unwrap_or(after)
        }
        None => text,
    };
    let unreturned = rest.strip_prefix('\r').unwrap_or(rest);
    if unreturned.starts_with('\n') {
        unreturned.trim_start_matches('\n')
    } else {
        rest
    }
}

/// Removes every match `find(text, at)` reports, scanning from the left; a match is `(start, end)`
/// with `start >= at`, and the text between matches is kept, or replaced by `with`.
fn replace_matches(
    text: Vec<char>,
    mut find: impl FnMut(&[char], usize) -> Option<(usize, usize)>,
    mut with: impl FnMut(&[char], &mut Vec<char>),
) -> Vec<char> {
    let mut out = Vec::with_capacity(text.len());
    let mut at = 0;
    while at <= text.len() {
        let Some((start, end)) = find(&text, at) else {
            break;
        };
        out.extend_from_slice(text.get(at..start).unwrap_or_default());
        with(text.get(start..end).unwrap_or_default(), &mut out);
        at = if end > start { end } else { end + 1 };
        if end == start {
            out.extend(text.get(start..at.min(text.len())).unwrap_or_default());
        }
    }
    out.extend_from_slice(text.get(at.min(text.len())..).unwrap_or_default());
    out
}

fn drop_match(_: &[char], _: &mut Vec<char>) {}

/// /```[\s\S]*?```/g
fn fenced_block(text: &[char], at: usize) -> Option<(usize, usize)> {
    let start = (at..text.len()).find(|&position| starts_with(text, position, "```"))?;
    let close = (start + 3..text.len()).find(|&position| starts_with(text, position, "```"))?;
    Some((start, close + 3))
}

/// /^#+\s.*$/gm
fn heading_line(text: &[char], at: usize) -> Option<(usize, usize)> {
    (at..text.len()).find_map(|start| {
        if !at_line_start(text, start) || text.get(start) != Some(&'#') {
            return None;
        }
        let marks_end = (start..text.len())
            .find(|&position| text.get(position) != Some(&'#'))
            .unwrap_or(text.len());
        if !text.get(marks_end).copied().is_some_and(is_whitespace) {
            return None;
        }
        let line_end = (marks_end + 1..text.len())
            .find(|&position| text.get(position).copied().is_some_and(is_line_end))
            .unwrap_or(text.len());
        Some((start, line_end))
    })
}

/// /!\[[^\]]*\]\([^)]*\)/g, and with `image` false /\[([^\]]+)\]\([^)]+\)/g.
fn bracketed(text: &[char], at: usize, image: bool) -> Option<(usize, usize, usize, usize)> {
    (at..text.len()).find_map(|start| {
        let open = if image {
            (text.get(start) == Some(&'!')).then_some(start + 1)?
        } else {
            start
        };
        if text.get(open) != Some(&'[') {
            return None;
        }
        let close = (open + 1..text.len()).find(|&position| text.get(position) == Some(&']'))?;
        if !image && close == open + 1 {
            return None;
        }
        if text.get(close + 1) != Some(&'(') {
            return None;
        }
        let end = (close + 2..text.len()).find(|&position| text.get(position) == Some(&')'))?;
        if !image && end == close + 2 {
            return None;
        }
        Some((start, end + 1, open + 1, close))
    })
}

fn is_table_mark(character: char) -> bool {
    is_whitespace(character) || matches!(character, '|' | ':' | '-')
}

/// /^[\s|:-]*-{2,}[\s|:-]*$/gm, with the backtracking order of a regular expression: the latest
/// pair of dashes first, then the latest line end after its dashes.
fn table_separator(text: &[char], at: usize) -> Option<(usize, usize)> {
    (at..=text.len()).find_map(|start| {
        if !at_line_start(text, start) {
            return None;
        }
        let run_end = (start..text.len())
            .find(|&position| !text.get(position).copied().is_some_and(is_table_mark))
            .unwrap_or(text.len());
        let mut dashes = start + 2;
        let mut candidates = Vec::new();
        while dashes <= run_end {
            if starts_with(text, dashes - 2, "--") {
                candidates.push(dashes - 2);
            }
            dashes += 1;
        }
        candidates.into_iter().rev().find_map(|first_dash| {
            let dash_end = (first_dash..run_end)
                .find(|&position| text.get(position) != Some(&'-'))
                .unwrap_or(run_end);
            (dash_end..=run_end)
                .rev()
                .find(|&position| {
                    position == text.len() || text.get(position).copied().is_some_and(is_line_end)
                })
                .map(|end| (start, end))
        })
    })
}

/// /\s*\|\s*/g
fn table_pipe(text: &[char], at: usize) -> Option<(usize, usize)> {
    let mut start = at;
    while start < text.len() {
        let blank_end = (start..text.len())
            .find(|&position| !text.get(position).copied().is_some_and(is_whitespace))
            .unwrap_or(text.len());
        if text.get(blank_end) == Some(&'|') {
            let end = (blank_end + 1..text.len())
                .find(|&position| !text.get(position).copied().is_some_and(is_whitespace))
                .unwrap_or(text.len());
            return Some((start, end));
        }
        start = if blank_end > start {
            blank_end
        } else {
            start + 1
        };
    }
    None
}

/// /^\s*[-•]\s+/gm
fn list_mark(text: &[char], at: usize) -> Option<(usize, usize)> {
    (at..text.len()).find_map(|start| {
        if !at_line_start(text, start) {
            return None;
        }
        let blank_end = (start..text.len())
            .find(|&position| !text.get(position).copied().is_some_and(is_whitespace))
            .unwrap_or(text.len());
        if !matches!(text.get(blank_end), Some('-' | '•')) {
            return None;
        }
        let end = (blank_end + 1..text.len())
            .find(|&position| !text.get(position).copied().is_some_and(is_whitespace))
            .unwrap_or(text.len());
        (end > blank_end + 1).then_some((start, end))
    })
}

fn is_name_character(character: Option<&char>) -> bool {
    character.is_some_and(|&c| c == '_' || is_word_character(c))
}

/// /(?<![\p{L}\p{N}_])(_{1,2})(?=[^\s_])([^_\n]{0,400}[^\s_])\1(?![\p{L}\p{N}_])/gu: the start,
/// the end, and the run between the marks.
fn underscore_emphasis(text: &[char], at: usize) -> Option<(usize, usize, usize, usize)> {
    (at..text.len()).find_map(|start| {
        if text.get(start) != Some(&'_') || (start > 0 && is_name_character(text.get(start - 1))) {
            return None;
        }
        let marks = if text.get(start + 1) == Some(&'_') {
            2
        } else {
            1
        };
        let inner_start = start + marks;
        let first = *text.get(inner_start)?;
        if is_whitespace(first) || first == '_' {
            return None;
        }
        let close = (inner_start..text.len())
            .find(|&position| matches!(text.get(position), Some('_' | '\n')))
            .filter(|&position| text.get(position) == Some(&'_'))?;
        let inner_length = close - inner_start;
        if inner_length == 0 || inner_length > EMPHASIS_INNER_MAX + 1 {
            return None;
        }
        if text.get(close - 1).copied().is_some_and(is_whitespace) {
            return None;
        }
        if (0..marks).any(|offset| text.get(close + offset) != Some(&'_')) {
            return None;
        }
        let end = close + marks;
        if is_name_character(text.get(end)) {
            return None;
        }
        Some((start, end, inner_start, close))
    })
}

/// `dropUnderscoreEmphasis`: `_word_` and `__two words__` lose their marks, `__init__` keeps them.
fn drop_underscore_emphasis(text: Vec<char>) -> Vec<char> {
    let mut out = Vec::with_capacity(text.len());
    let mut at = 0;
    while let Some((start, end, inner_start, inner_end)) = underscore_emphasis(&text, at) {
        out.extend_from_slice(text.get(at..start).unwrap_or_default());
        let inner = text.get(inner_start..inner_end).unwrap_or_default();
        let marks = inner_start - start;
        if marks == 2 && !inner.iter().copied().any(is_whitespace) {
            out.extend_from_slice(text.get(start..end).unwrap_or_default());
        } else {
            out.extend_from_slice(inner);
        }
        at = end;
    }
    out.extend_from_slice(text.get(at..).unwrap_or_default());
    out
}

/// A code span keeps its inside as written; outside one, emphasis and quote marks go.
fn drop_inline_marks(text: Vec<char>) -> Vec<char> {
    let mut out = Vec::with_capacity(text.len());
    let mut plain = Vec::new();
    let mut at = 0;
    let flush = |plain: &mut Vec<char>, out: &mut Vec<char>| {
        let kept: Vec<char> = plain
            .drain(..)
            .filter(|c| !matches!(c, '*' | '`' | '>'))
            .collect();
        out.extend(drop_underscore_emphasis(kept));
    };
    while at < text.len() {
        let span = (text.get(at) == Some(&'`'))
            .then(|| {
                (at + 1..text.len())
                    .find(|&position| matches!(text.get(position), Some('`' | '\n')))
                    .filter(|&position| text.get(position) == Some(&'`'))
            })
            .flatten();
        match span {
            Some(close) => {
                flush(&mut plain, &mut out);
                out.extend_from_slice(text.get(at + 1..close).unwrap_or_default());
                at = close + 1;
            }
            None => {
                plain.extend(text.get(at).copied());
                at += 1;
            }
        }
    }
    flush(&mut plain, &mut out);
    out
}

/// /\s+/g → ' '
fn single_spaces(text: Vec<char>) -> Vec<char> {
    let mut out = Vec::with_capacity(text.len());
    for character in text {
        if !is_whitespace(character) {
            out.push(character);
        } else if out.last() != Some(&' ') {
            out.push(' ');
        }
    }
    out
}

/// /(?:·\s*){2,}/g → '· '
fn collapse_middots(text: Vec<char>) -> Vec<char> {
    replace_matches(
        text,
        |text, at| {
            (at..text.len()).find_map(|start| {
                let mut end = start;
                let mut dots = 0;
                while text.get(end) == Some(&'·') {
                    dots += 1;
                    end += 1;
                    while text.get(end).copied().is_some_and(is_whitespace) {
                        end += 1;
                    }
                }
                (dots >= 2).then_some((start, end))
            })
        },
        |_, out| out.extend(['·', ' ']),
    )
}

fn is_blank_or_middot(character: char) -> bool {
    is_whitespace(character) || character == '·'
}

/// `buildExcerpt`: the body's prose without code, headings, images, link targets, table rules and
/// list marks, on one line, cut at a space before 320 UTF-16 units. O(n), but the table rule.
pub(crate) fn build_excerpt(body: &str) -> String {
    let text: Vec<char> = body.chars().collect();
    let text = replace_matches(text, fenced_block, drop_match);
    let text = replace_matches(text, heading_line, drop_match);
    let text = replace_matches(
        text,
        |text, at| bracketed(text, at, true).map(|(start, end, _, _)| (start, end)),
        drop_match,
    );
    let text = {
        let mut out = Vec::with_capacity(text.len());
        let mut at = 0;
        while let Some((start, end, inner_start, inner_end)) = bracketed(&text, at, false) {
            out.extend_from_slice(text.get(at..start).unwrap_or_default());
            out.extend_from_slice(text.get(inner_start..inner_end).unwrap_or_default());
            at = end;
        }
        out.extend_from_slice(text.get(at..).unwrap_or_default());
        out
    };
    let text = replace_matches(text, table_separator, drop_match);
    let text = replace_matches(text, table_pipe, |_, out| out.extend([' ', '·', ' ']));
    let text = replace_matches(text, list_mark, drop_match);
    let text = drop_inline_marks(text);
    let text = collapse_middots(single_spaces(text));
    let stripped: String = text.into_iter().collect();
    let stripped = stripped.trim_matches(is_blank_or_middot);
    let stripped = answer_format::whitespace::trim(stripped);
    if answer_format::utf16::len(stripped) <= EXCERPT_MAX {
        return stripped.to_string();
    }
    let cut = answer_format::utf16::prefix(stripped, EXCERPT_MAX);
    let safe = match cut.rfind(' ') {
        Some(space) if answer_format::utf16::len(&cut[..space]) * 5 > EXCERPT_MAX * 3 => {
            &cut[..space]
        }
        _ => cut,
    };
    let safe = safe.trim_end_matches(|c: char| is_whitespace(c) || "·,.:;".contains(c));
    format!("{safe}…")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_frontmatter_and_the_blank_lines_after_it_go() {
        assert_eq!(strip_frontmatter_block("---\na: 1\n---\n\n\nBody"), "Body");
        assert_eq!(strip_frontmatter_block("---\na: 1\n---\r\n\nBody"), "Body");
        assert_eq!(strip_frontmatter_block("--- no close"), "--- no close");
        assert_eq!(strip_frontmatter_block("Body"), "Body");
    }

    #[test]
    fn an_excerpt_keeps_prose_and_drops_markup() {
        let body = "# Title\n\nSome `code_x` and **bold** _word_ and __init__ [link](x) ![i](y).\n\n```\nfenced\n```\n| a | b |\n|---|---|\n- item";
        assert_eq!(
            build_excerpt(body),
            "Some code_x and bold word and __init__ link . · a · b · - item"
        );
    }
}
