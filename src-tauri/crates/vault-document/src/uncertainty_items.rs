//! The list items of a node's uncertainty section, each with the line it starts on and what it
//! asks of a reader: a read, a run, or a person's answer.
//!
//! The section is the first one `uncertainty-missing` accepts, found by the validator's own
//! heading, fence and placeholder rules (`body_findings`), so a section the check counts is the
//! section read here. One pass over the body's lines, O(n) in its bytes.

use std::collections::HashSet;

use answer_format::whitespace::trim;
use serde::Serialize;

use crate::body_findings::{
    heading_names, is_fence_line, is_placeholder_line, is_title_line, kind_placeholders,
    section_heading,
};
use crate::meaning_wording::UNCERTAINTY_HEADINGS;

/// What an unknown asks for. An item of the section is never `Raised`: that comes from a
/// person's reservation in the frontmatter.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum UnknownState {
    /// A plain item: nobody has read the code behind it yet.
    Unread,
    /// An open task item `- [ ]`: only a run can settle it.
    NeedsRun,
    /// An item ending in `?` or `？`: a person answers it.
    Question,
    /// `review_state: human_decides`: a person reserved the whole document.
    Raised,
}

/// One open item of the uncertainty section.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UncertaintyItem {
    /// The 1-based line of the file the item starts on.
    pub line: usize,
    /// The item's text without its bullet or task box, continuation lines folded with one space.
    pub statement: String,
    pub state: UnknownState,
}

/// ASCII whitespace as a regular expression's `\s` reads it without Unicode: `[\t\n\v\f\r ]`.
fn is_regex_space(character: char) -> bool {
    matches!(character, '\t' | '\n' | '\u{b}' | '\u{c}' | '\r' | ' ')
}

/// Whether `line` is one of the coverage lines Atlas keeps under the project's `## Uncertainty`
/// (`Not mapped yet: …`), with or without a bullet: only `finalize_project_meaning` changes them.
/// The same test as `(?i-u)^\s*(?:[-*+]\s+)?Not mapped yet:`.
pub fn is_not_mapped_line(line: &str) -> bool {
    const PREFIX: &str = "not mapped yet:";
    let starts_with_prefix = |text: &str| {
        text.get(..PREFIX.len())
            .is_some_and(|head| head.eq_ignore_ascii_case(PREFIX))
    };
    let text = line.trim_start_matches(is_regex_space);
    if starts_with_prefix(text) {
        return true;
    }
    text.strip_prefix(['-', '*', '+'])
        .filter(|rest| rest.starts_with(is_regex_space))
        .is_some_and(|rest| starts_with_prefix(rest.trim_start_matches(is_regex_space)))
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
fn item_text(trimmed: &str) -> Option<&str> {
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
fn is_thematic_break(trimmed: &str) -> bool {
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

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum TaskBox {
    Absent,
    Open,
    Done,
}

/// The text after `mark` when a space, a tab or the end follows it.
fn after_mark<'a>(text: &'a str, mark: &str) -> Option<&'a str> {
    let rest = text.strip_prefix(mark)?;
    (rest.is_empty() || rest.starts_with([' ', '\t'])).then(|| trim(rest))
}

/// The task box at the start of an item's text, and the text after it.
fn task_box(text: &str) -> (TaskBox, &str) {
    if let Some(rest) = after_mark(text, "[ ]") {
        return (TaskBox::Open, rest);
    }
    if let Some(rest) = after_mark(text, "[x]").or_else(|| after_mark(text, "[X]")) {
        return (TaskBox::Done, rest);
    }
    (TaskBox::Absent, text)
}

/// An item being read: where it starts, its text so far and its task box.
struct OpenItem {
    line: usize,
    statement: String,
    task: TaskBox,
}

impl OpenItem {
    fn start(line: usize, text: &str) -> Self {
        let (task, rest) = task_box(text);
        Self {
            line,
            statement: rest.to_string(),
            task,
        }
    }

    fn fold_in(&mut self, text: &str) {
        if text.is_empty() {
            return;
        }
        if !self.statement.is_empty() {
            self.statement.push(' ');
        }
        self.statement.push_str(text);
    }

    /// The item as an unknown, or `None` for a done task, a placeholder or a coverage line.
    fn into_unknown(self, placeholders: &HashSet<String>) -> Option<UncertaintyItem> {
        if self.task == TaskBox::Done
            || is_not_mapped_line(&self.statement)
            || is_placeholder_line(&self.statement, placeholders)
        {
            return None;
        }
        let asks_a_person = self.statement.trim_end().ends_with(['?', '\u{ff1f}']);
        let state = if asks_a_person {
            UnknownState::Question
        } else if self.task == TaskBox::Open {
            UnknownState::NeedsRun
        } else {
            UnknownState::Unread
        };
        Some(UncertaintyItem {
            line: self.line,
            statement: self.statement,
            state,
        })
    }
}

/// Where a line stands against the section being read.
struct SectionReader<'a> {
    placeholders: &'a HashSet<String>,
    items: Vec<UncertaintyItem>,
    open: Option<OpenItem>,
    /// The indent of the section's first bullet; a bullet no deeper starts an item.
    base_indent: Option<usize>,
    after_blank: bool,
}

impl SectionReader<'_> {
    fn close_item(&mut self) {
        if let Some(item) = self.open.take() {
            self.items.extend(item.into_unknown(self.placeholders));
        }
    }

    /// One line of the section outside fenced code, `\r` already taken off.
    fn read_line(&mut self, number: usize, line: &str) {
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
        if let Some(text) = item_text(trimmed).filter(|_| is_top_level) {
            self.close_item();
            self.base_indent.get_or_insert(indent);
            self.open = Some(OpenItem::start(number, text));
            return;
        }
        // Text at the list's own indent after a blank line ends the item.
        if is_top_level && after_blank {
            self.close_item();
            return;
        }
        if let Some(item) = self.open.as_mut() {
            item.fold_in(item_text(trimmed).unwrap_or(trimmed));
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

/// The unknowns the first uncertainty section of `body` records, in order. `first_line` is the
/// line of the file `body` starts on, and `kind` decides which starter placeholders are skipped.
///
/// A top-level item is a `-`, `*` or `+` bullet or a `1.` or `1)` ordered item at the section's
/// base indent; nested items and continuation lines fold into it, a thematic break ends it and is
/// no item, fenced code is skipped, and `\r\n` reads as `\n`. Prose that is no item is not read.
pub fn uncertainty_items(kind: &str, body: &str, first_line: usize) -> Vec<UncertaintyItem> {
    let mut reader = SectionReader {
        placeholders: kind_placeholders(kind),
        items: Vec::new(),
        open: None,
        base_indent: None,
        after_blank: false,
    };
    let mut in_section = false;
    let mut fenced = false;
    for (offset, raw) in body.split('\n').enumerate() {
        let line = raw.strip_suffix('\r').unwrap_or(raw);
        let trimmed = trim(line);
        if is_fence_line(trimmed) {
            fenced = !fenced;
            if in_section {
                reader.read_fence(line);
            }
            continue;
        }
        if fenced {
            continue;
        }
        if let Some(heading) = section_heading(trimmed) {
            if in_section {
                break;
            }
            in_section = heading_names(heading, &UNCERTAINTY_HEADINGS);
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

    fn items(body: &str) -> Vec<(usize, String, UnknownState)> {
        uncertainty_items("capability", body, 1)
            .into_iter()
            .map(|item| (item.line, item.statement, item.state))
            .collect()
    }

    fn one(line: usize, statement: &str, state: UnknownState) -> (usize, String, UnknownState) {
        (line, statement.to_string(), state)
    }

    #[test]
    fn a_plain_item_is_unread_and_an_open_task_needs_a_run() {
        let body =
            "# T\n\n## Uncertainty\n\n- The cache was not read.\n- [ ] Run the scale gate.\n";
        assert_eq!(
            items(body),
            vec![
                one(5, "The cache was not read.", UnknownState::Unread),
                one(6, "Run the scale gate.", UnknownState::NeedsRun),
            ]
        );
    }

    #[test]
    fn a_done_task_is_settled_and_records_nothing() {
        let body = "## Uncertainty\n\n- [x] Ran the gate.\n- [X] Ran it twice?\n- Open.\n";
        assert_eq!(items(body), vec![one(5, "Open.", UnknownState::Unread)]);
    }

    #[test]
    fn an_item_ending_in_either_question_mark_asks_a_person_task_or_not() {
        let body =
            "## Uncertainty\n\n- Is B2B split?\n- [ ] Which warehouse？  \n* Plain + mark? no\n";
        assert_eq!(
            items(body),
            vec![
                one(3, "Is B2B split?", UnknownState::Question),
                one(4, "Which warehouse？", UnknownState::Question),
                one(5, "Plain + mark? no", UnknownState::Unread),
            ]
        );
    }

    #[test]
    fn coverage_lines_and_starter_placeholders_record_nothing() {
        let body = "## Uncertainty\n\nNot mapped yet: 2 of 9 areas, 3 of 40 abilities.\n\n\
                    - Not mapped yet: src/a (1 of 2 abilities not on the map)\n\
                    - <what you did not read or could not check>\n\
                    - <TODO>\n\
                    - Real line.\n";
        assert_eq!(
            items(body),
            vec![one(8, "Real line.", UnknownState::Unread)]
        );
    }

    #[test]
    fn every_heading_the_validator_accepts_opens_the_section() {
        for heading in [
            "## Uncertainty",
            "## Open questions",
            "### Unknowns",
            "## Not checked:",
            "## **Confidence**",
            "## Uncertainty and limits",
        ] {
            let body = format!("Lead.\n\n{heading}\n- One.\n");
            assert_eq!(
                items(&body),
                vec![one(4, "One.", UnknownState::Unread)],
                "{heading}"
            );
        }
    }

    #[test]
    fn only_the_first_section_is_read_and_the_next_heading_ends_it() {
        let body =
            "## Evidence\n- Not this.\n## Uncertainty\n- This.\n## Open questions\n- Not this?\n";
        assert_eq!(items(body), vec![one(4, "This.", UnknownState::Unread)]);
    }

    #[test]
    fn continuation_lines_and_nested_items_fold_into_their_item() {
        let body = "## Uncertainty\n\n\
                    - First line\n  goes on\nlazily.\n  - nested detail\n\n  after a blank, indented.\n\
                    - Second.\n\n\
                    A paragraph after the list is no item.\n";
        assert_eq!(
            items(body),
            vec![
                one(
                    3,
                    "First line goes on lazily. nested detail after a blank, indented.",
                    UnknownState::Unread
                ),
                one(9, "Second.", UnknownState::Unread),
            ]
        );
    }

    #[test]
    fn crlf_lines_read_as_lf_lines_and_keep_their_numbers() {
        let body = "## Uncertainty\r\n\r\n- One\r\n  more\r\n- [ ] Two?\r\n";
        assert_eq!(
            items(body),
            vec![
                one(3, "One more", UnknownState::Unread),
                one(5, "Two?", UnknownState::Question),
            ]
        );
    }

    #[test]
    fn an_ordered_item_is_an_item_and_a_thematic_break_is_none() {
        let body = "## Uncertainty\n\n1. First.\n2) Second?\n- - -\n* * *\n***\n___\n- Third\n---\ntext after the break.\n10. Tenth.\n1234567890. Not an item.\n";
        assert_eq!(
            items(body),
            vec![
                one(3, "First.", UnknownState::Unread),
                one(4, "Second?", UnknownState::Question),
                one(9, "Third", UnknownState::Unread),
                one(12, "Tenth. 1234567890. Not an item.", UnknownState::Unread),
            ]
        );
    }

    #[test]
    fn a_body_without_the_section_records_nothing() {
        assert_eq!(items("# T\n\n## Evidence\n\n- A cited file.\n"), vec![]);
        assert_eq!(items(""), vec![]);
    }

    #[test]
    fn fenced_code_is_no_heading_and_no_statement() {
        let body =
            "## Uncertainty\n- Before.\n```\n## Not a heading\n- not an item\n```\n- After.\n";
        assert_eq!(
            items(body),
            vec![
                one(2, "Before.", UnknownState::Unread),
                one(7, "After.", UnknownState::Unread),
            ]
        );
    }

    #[test]
    fn the_first_line_offset_numbers_lines_of_the_file() {
        let found = uncertainty_items("element", "## Uncertainty\n- One.\n", 10);
        assert_eq!(found.first().map(|item| item.line), Some(11));
    }

    #[test]
    fn a_not_mapped_line_is_recognised_as_the_coverage_pattern_does() {
        for line in [
            "Not mapped yet: 1 of 2 areas",
            "  - not MAPPED yet: x",
            "*\tNot mapped yet:",
            "\u{b}+ Not mapped yet:",
        ] {
            assert!(is_not_mapped_line(line), "{line:?}");
        }
        for line in [
            "-Not mapped yet:",
            "Not mapped yet",
            "x Not mapped yet:",
            "\u{a0}Not mapped yet:",
        ] {
            assert!(!is_not_mapped_line(line), "{line:?}");
        }
    }
}
