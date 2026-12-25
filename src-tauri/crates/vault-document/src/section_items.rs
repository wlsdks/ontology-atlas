//! The list items under one heading of a body, each whole: `uncertainty_items` reads what a node
//! does not know through it, `row_document` what it covers and leaves out.
//!
//! A top-level item is a `-`, `*` or `+` bullet or a `1.` or `1)` ordered item at the section's
//! base indent; nested items and continuation lines fold into it, a thematic break ends it and is
//! no item, fenced code is skipped, and `\r\n` reads as `\n`. Prose that is no item is not read.
//! Headings are the validator's own (`body_findings`).

use answer_format::code_fence::{CodeFences, FencedLine};
use answer_format::whitespace::trim;

use crate::body_findings::{is_title_line, section_heading};

/// One top-level item, its text borrowed from the body.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct SectionItem<'a> {
    /// The 1-based line of the file the item starts on.
    pub(crate) line: usize,
    /// The text after the bullet on that line.
    pub(crate) opening: &'a str,
    /// Each line folded into it, none empty.
    pub(crate) continued: Vec<FoldedLine<'a>>,
}

/// One line folded into an item, without its indent or the bullet of a nested item.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct FoldedLine<'a> {
    /// The 1-based line of the file.
    pub(crate) line: usize,
    pub(crate) text: &'a str,
}

impl SectionItem<'_> {
    /// The whole item on one line.
    pub(crate) fn text(&self) -> String {
        self.text_from(self.opening)
    }

    /// The whole item on one line, `opening` standing for its first: what is left of it once a
    /// task box is taken off.
    pub(crate) fn text_from(&self, opening: &str) -> String {
        let mut text = opening.to_string();
        for line in &self.continued {
            fold_line(&mut text, line.text);
        }
        text
    }
}

/// Adds one more line to a text kept on one line.
pub(crate) fn fold_line(text: &mut String, line: &str) {
    if !text.is_empty() {
        text.push(' ');
    }
    text.push_str(line);
}

/// Columns of leading space, a tab reaching the next multiple of four as CommonMark counts it.
fn indent_columns(line: &str) -> usize {
    line.chars()
        .take_while(|character| matches!(character, ' ' | '\t'))
        .fold(0, |columns, character| match character {
            '\t' => columns + 4 - columns % 4,
            _ => columns + 1,
        })
}

/// The text after a list marker that a space, a tab or the line's end follows: a `-`, `*` or `+`
/// bullet, or an ordered `1.` or `1)` of at most nine digits, as CommonMark allows.
pub(crate) fn item_text(trimmed: &str) -> Option<&str> {
    if let Some(text) = ["-", "*", "+"]
        .into_iter()
        .find_map(|bullet| after_mark(trimmed, bullet))
    {
        return Some(text);
    }
    let digits = trimmed.bytes().take_while(u8::is_ascii_digit).count();
    if !(1..=9).contains(&digits) {
        return None;
    }
    let rest = trimmed.get(digits..)?;
    after_mark(rest, ".").or_else(|| after_mark(rest, ")"))
}

/// `---`, `* * *`, `___`: three or more of one of `-`, `*`, `_`, with only spaces or tabs between.
pub(crate) fn is_thematic_break(trimmed: &str) -> bool {
    let mut marks = trimmed
        .chars()
        .filter(|character| !matches!(character, ' ' | '\t'));
    let Some(mark) = marks.next().filter(|mark| matches!(mark, '-' | '*' | '_')) else {
        return false;
    };
    let mut count = 1;
    for character in marks {
        if character != mark {
            return false;
        }
        count += 1;
    }
    count >= 3
}

/// The text after `mark` when a space, a tab or the end follows it.
pub(crate) fn after_mark<'a>(text: &'a str, mark: &str) -> Option<&'a str> {
    let rest = text.strip_prefix(mark)?;
    (rest.is_empty() || rest.starts_with([' ', '\t'])).then(|| trim(rest))
}

/// Where a line stands against the section being read.
#[derive(Default)]
struct SectionReader<'a> {
    items: Vec<SectionItem<'a>>,
    open: Option<SectionItem<'a>>,
    /// The indent of the section's first bullet; a bullet no deeper starts an item.
    base_indent: Option<usize>,
    after_blank: bool,
}

impl<'a> SectionReader<'a> {
    fn close_item(&mut self) {
        self.items.extend(self.open.take());
    }

    /// One line of the section outside fenced code, `\r` already taken off.
    fn read_line(&mut self, number: usize, line: &'a str) {
        let trimmed = trim(line);
        if trimmed.is_empty() {
            self.after_blank = true;
            return;
        }
        let indent = indent_columns(line);
        let is_top_level = self.base_indent.is_none_or(|base| indent <= base);
        let after_blank = std::mem::replace(&mut self.after_blank, false);
        // Before the bullet test, since `- - -` and `* * *` also read as bullets.
        if is_thematic_break(trimmed) {
            self.close_item();
            return;
        }
        if let Some(opening) = item_text(trimmed).filter(|_| is_top_level) {
            self.close_item();
            self.base_indent.get_or_insert(indent);
            self.open = Some(SectionItem {
                line: number,
                opening,
                continued: Vec::new(),
            });
            return;
        }
        // Text at the list's own indent after a blank line ends the item.
        if is_top_level && after_blank {
            self.close_item();
            return;
        }
        if let Some(item) = self.open.as_mut() {
            let text = item_text(trimmed).unwrap_or(trimmed);
            if !text.is_empty() {
                item.continued.push(FoldedLine { line: number, text });
            }
        }
    }

    /// A fence line inside the section: one at the list's own indent ends the item.
    fn read_fence(&mut self, line: &str) {
        if self
            .base_indent
            .is_none_or(|base| indent_columns(line) <= base)
        {
            self.close_item();
        }
        self.after_blank = false;
    }
}

/// The items of the first section of `body` whose heading text `names_section` accepts, in order;
/// the next heading ends it. `first_line` is the line of the file `body` starts on. One pass, O(n)
/// in the body's bytes.
pub(crate) fn section_items(
    body: &str,
    first_line: usize,
    names_section: impl Fn(&str) -> bool,
) -> Vec<SectionItem<'_>> {
    let mut reader = SectionReader::default();
    let mut in_section = false;
    let mut fences = CodeFences::default();
    for (offset, raw) in body.split('\n').enumerate() {
        let line = raw.strip_suffix('\r').unwrap_or(raw);
        let trimmed = trim(line);
        match fences.read(line) {
            FencedLine::Mark => {
                if in_section {
                    reader.read_fence(line);
                }
                continue;
            }
            FencedLine::Code => continue,
            FencedLine::Outside => {}
        }
        if let Some(heading) = section_heading(trimmed) {
            if in_section {
                break;
            }
            in_section = names_section(heading);
            continue;
        }
        if is_title_line(trimmed) {
            if in_section {
                break;
            }
            continue;
        }
        if in_section {
            reader.read_line(first_line + offset, line);
        }
    }
    reader.close_item();
    reader.items
}

#[cfg(test)]
mod tests {
    use super::*;

    fn texts(body: &str) -> Vec<(usize, String)> {
        section_items(body, 1, |heading| heading == "Includes")
            .iter()
            .map(|item| (item.line, item.text()))
            .collect()
    }

    #[test]
    fn only_the_named_section_is_read_and_each_item_is_whole() {
        let body = "# T\n\n- Not this.\n\n## Includes\n- One\n  goes on\n  - and nests.\n- Two.\n\n## Excludes\n- Not this.\n";
        assert_eq!(
            texts(body),
            vec![
                (6, "One goes on and nests.".to_string()),
                (9, "Two.".to_string()),
            ]
        );
    }

    #[test]
    fn a_body_without_the_section_has_no_items() {
        assert_eq!(texts("## Excludes\n- Not this.\n"), vec![]);
        assert_eq!(texts("## Includes\n\nProse, no list.\n"), vec![]);
        assert_eq!(texts("```\n## Includes\n- code\n```\n"), vec![]);
    }

    #[test]
    fn a_replaced_opening_keeps_the_lines_folded_into_it() {
        let body = "## Includes\n- [ ]\n  Run it.\n";
        let items = section_items(body, 1, |_| true);
        let texts: Vec<String> = items.iter().map(|item| item.text_from("")).collect();
        assert_eq!(texts, vec!["Run it."]);
    }
}
