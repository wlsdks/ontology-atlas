//! The comments of a frontmatter, which no reader gives back as comments, and which of them a change
//! took out of the file.
//!
//! A comment is a line that starts with `#`, or what follows ` #` on a line outside quotes, as YAML
//! has it. The vault's reader takes the second kind for part of the value, so a value that is
//! replaced takes such a comment with it. A `#` line inside the block text of a key is text, which a
//! read shows; one inside the block text of a map's member is taken for a comment, since no read
//! shows it.

use std::collections::{HashMap, HashSet};

use answer_format::whitespace::{is_whitespace, trim};
use vault_document::Document;
use vault_document::frontmatter::{
    Line, block_text_end, entry_parts, indentation, is_structural, list_item, unquote,
};

use crate::work::each;

/// Text a change took out of the frontmatter, and the line of the file it was on.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TakenText {
    pub line: usize,
    pub text: String,
}

/// The comments of one frontmatter.
#[derive(Debug, Default)]
struct Comments {
    written: Vec<TakenText>,
    /// What follows ` #` inside quotes: text, but where a comment is once the value it was part of
    /// is written again.
    quoted: Vec<String>,
}

/// The comments of `before` that `after` holds no more.
pub fn taken(before: &Document, after: &Document) -> Vec<TakenText> {
    let (old, new) = (Comments::of(before), Comments::of(after));
    // How often each text is there.
    let mut held: HashMap<&str, usize> = HashMap::new();
    let written = new.written.iter().map(|comment| &comment.text);
    for text in written.chain(&new.quoted) {
        *held.entry(text).or_default() += 1;
    }
    let mut remove_one = |text: &str| match held.get_mut(text) {
        Some(times) if *times > 0 => {
            *times -= 1;
            true
        }
        _ => false,
    };
    for text in &old.quoted {
        remove_one(text);
    }
    each(old.written)
        .filter(|comment| !remove_one(&comment.text))
        .collect()
}

/// Whether a line of `range`, the lines that go with one key, has a comment.
pub fn any_in(document: &Document, range: &std::ops::Range<usize>) -> bool {
    let line_at = |at: usize| {
        let above = document.raw().get(..at).unwrap_or_default();
        above.matches('\n').count() + 1
    };
    let (first, after) = (line_at(range.start), line_at(range.end));
    Comments::of(document)
        .written
        .iter()
        .any(|comment| (first..after).contains(&comment.line))
}

impl Comments {
    fn of(document: &Document) -> Self {
        let head = document
            .raw()
            .get(..document.body_range().start)
            .unwrap_or_default();
        let lines = Line::all(head);
        let keys: HashSet<usize> = document
            .written_entries()
            .map(|(_, range)| range.start)
            .collect();
        let mut comments = Self::default();
        let mut index = 0;
        while let Some(line) = lines.get(index) {
            index += 1;
            if !is_structural(line.text) {
                let text = trim(line.text);
                if !text.is_empty() {
                    comments.add(index, text);
                }
                continue;
            }
            let value = match list_item(line.text) {
                Some(item) => item,
                None => match entry_parts(line.text) {
                    Some((_, value)) => {
                        let depth = indentation(line.text);
                        if keys.contains(&line.start)
                            && let Some(end) = block_text_end(&lines, index, depth, value)
                        {
                            index = end;
                            continue;
                        }
                        value
                    }
                    None => line.text,
                },
            };
            let mut quoted = Vec::new();
            if let Some(comment) = after_value(value, &mut quoted) {
                comments.add(index, comment);
            }
            comments.quoted.append(&mut quoted);
        }
        comments
    }

    fn add(&mut self, line: usize, text: &str) {
        self.written.push(TakenText {
            line,
            text: text.to_string(),
        });
    }
}

/// The comment `value`, the rest of a line, ends with; `quoted` gets what its quoted texts hold
/// after a ` #`.
fn after_value<'a>(value: &'a str, quoted: &mut Vec<String>) -> Option<&'a str> {
    let value = trim(value);
    let is_flow = value.starts_with(['[', '{']);
    let mut after_space = true;
    let mut opens = true;
    let mut characters = value.char_indices();
    while let Some((at, character)) = characters.next() {
        if character == '#' && after_space {
            return value.get(at..);
        }
        if opens && matches!(character, '"' | '\'') {
            let Some(length) = quoted_length(value.get(at..).unwrap_or_default(), character) else {
                // A quote that never closes is a letter.
                return after_space_mark(value);
            };
            let end = at + length;
            let text = unquote(value.get(at..end).unwrap_or_default());
            quoted.extend(after_space_mark(&text).map(str::to_string));
            while characters.offset() < end {
                characters.next();
            }
            (opens, after_space) = (false, false);
            continue;
        }
        after_space = is_whitespace(character);
        opens = is_flow && (after_space && opens || matches!(character, '[' | '{' | ',' | ':'));
    }
    None
}

/// From the first `#` of `text` that is its first character or follows a space.
fn after_space_mark(text: &str) -> Option<&str> {
    let mut after_space = true;
    for (at, character) in text.char_indices() {
        if character == '#' && after_space {
            return text.get(at..);
        }
        after_space = is_whitespace(character);
    }
    None
}

/// How long the text in quotes at the start of `text` is, both quotes included.
fn quoted_length(text: &str, quote: char) -> Option<usize> {
    let mut characters = text.char_indices().skip(1).peekable();
    while let Some((at, character)) = characters.next() {
        if character == '\\' && quote == '"' {
            characters.next();
        } else if character == quote {
            if quote == '\'' && matches!(characters.peek(), Some((_, '\''))) {
                characters.next();
                continue;
            }
            return Some(at + 1);
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    fn comments(lines: &str) -> Vec<(usize, String)> {
        Comments::of(&Document::from_text(&format!("---\n{lines}---\n# body\n")))
            .written
            .into_iter()
            .map(|comment| (comment.line, comment.text))
            .collect()
    }

    #[test]
    fn a_comment_is_a_line_or_what_follows_a_space_and_a_mark_outside_quotes() {
        assert_eq!(
            comments(
                "# top\na: b # one\nc: \"x # no\" # two\nd: 'it''s # no'\ne: a#b\nf: # three\n  - g # four\nh: [\"i # no\", j] # five\nk: It's # six\nl: \"never # seven\n"
            ),
            [
                (2, "# top"),
                (3, "# one"),
                (4, "# two"),
                (7, "# three"),
                (8, "# four"),
                (9, "# five"),
                (10, "# six"),
                (11, "# seven"),
            ]
            .map(|(line, text)| (line, text.to_string()))
        );
    }

    #[test]
    fn a_marked_line_of_a_block_text_is_text_and_one_after_it_is_a_comment() {
        assert_eq!(
            comments("a: |\n    # heading\n    words # more\n  # after\nb: c\n"),
            [(5, "# after".to_string())]
        );
    }

    #[test]
    fn a_comment_is_taken_once_for_each_time_it_is_gone() {
        let read = |lines: &str| Document::from_text(&format!("---\n{lines}---\n"));
        let before = read("a:\n  - b # x\n  - c # x\nd: \"e # x\"\n");
        assert_eq!(taken(&before, &before), []);
        let one = TakenText {
            line: 4,
            text: "# x".to_string(),
        };
        assert_eq!(
            taken(&before, &read("a:\n  - b # x\nd: \"e # x\"\n")),
            [one]
        );
        // The item is written again in quotes, its comment part of the text as it was read.
        assert_eq!(
            taken(&before, &read("a: [\"b # x\", \"c # x\"]\nd: \"e # x\"\n")),
            []
        );
    }
}
