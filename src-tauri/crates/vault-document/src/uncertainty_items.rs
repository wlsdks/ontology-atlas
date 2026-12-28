//! The list items of a node's uncertainty section, each with the line it starts on and what it
//! asks of a reader: a read, a run, or a person's answer.
//!
//! The section is the first one `uncertainty-missing` accepts, found by the validator's own
//! heading, fence and placeholder rules (`body_findings`), so a section the check counts is the
//! section read here. `section_items` reads the list, once over the body.
//!
//! A question a person's dated answer was added beneath stays that question: the statement is the
//! question alone, so its document and statement still name it.

use std::collections::HashSet;

use serde::Serialize;

use crate::answer_stamp::first_answer_stamp;
use crate::body_findings::{
    heading_names, is_placeholder_line, is_schema_furniture, kind_placeholders,
};
use crate::meaning_wording::UNCERTAINTY_HEADINGS;
use crate::section_items::{
    FoldedLine, Section, SectionBlock, SectionItem, after_mark, fold_line, read_section,
    section_items,
};

/// What an unknown asks for. An item of the section is never `Raised`: that comes from a
/// person's reservation in the frontmatter.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum UnknownState {
    /// A plain item: nobody has read the code behind it yet.
    Unread,
    /// An open task item `- [ ]`: only a run can settle it.
    NeedsRun,
    /// An item ending in `?` or `？`, whatever dated answer stands beneath it: a person answers it.
    Question,
    /// `review_state: human_decides`: a person reserved the whole document.
    Raised,
}

/// One open item of the uncertainty section.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UncertaintyItem {
    /// The 1-based line of the file the item starts on.
    pub line: usize,
    /// The item's text without its bullet or task box, continuation lines folded with one space;
    /// a question's ends before the dated answer beneath it.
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

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum TaskBox {
    Absent,
    Open,
    Done,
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

/// An item's text without the task box it may open with.
pub(crate) fn without_task_box(text: &str) -> &str {
    task_box(text).1
}

fn asks_a_person(text: &str) -> bool {
    text.trim_end().ends_with(['?', '\u{ff1f}'])
}

/// The question a dated answer was added beneath, and how many lines folded into the item are the
/// question's own; `None` when no line above the first dated answer ends in a question mark. Of
/// several such lines the last ends the question: a question may ask twice, and an answer is
/// written on its own line. O(the item's bytes).
fn question_above_answer(
    item: &SectionItem,
    opening: &str,
    whole: &str,
) -> Option<(String, usize)> {
    let answered_at = first_answer_stamp(whole)?.at.start;
    let mut read = opening.to_string();
    let mut question = None;
    for own_lines in 0..=item.continued.len() {
        if read.len() > answered_at {
            break;
        }
        if asks_a_person(&read) {
            question = Some((read.len(), own_lines));
        }
        if let Some(next) = item.continued.get(own_lines) {
            fold_line(&mut read, next.text);
        }
    }
    let (end, own_lines) = question?;
    whole
        .get(..end)
        .map(|question| (question.to_string(), own_lines))
}

/// The item as an unknown and how many of its folded lines the statement holds, or `None` for a
/// done task, a placeholder or a coverage line.
fn unknown_of(
    item: &SectionItem,
    placeholders: &HashSet<String>,
) -> Option<(UncertaintyItem, usize)> {
    let (task, opening) = task_box(item.opening);
    if task == TaskBox::Done {
        return None;
    }
    let whole = item.text_from(opening);
    let (statement, own_lines) =
        question_above_answer(item, opening, &whole).unwrap_or((whole, item.continued.len()));
    if is_not_mapped_line(&statement) || is_placeholder_line(&statement, placeholders) {
        return None;
    }
    let state = if asks_a_person(&statement) {
        UnknownState::Question
    } else if task == TaskBox::Open {
        UnknownState::NeedsRun
    } else {
        UnknownState::Unread
    };
    let unknown = UncertaintyItem {
        line: item.line,
        statement,
        state,
    };
    Some((unknown, own_lines))
}

fn uncertainty_section(body: &str, first_line: usize) -> Vec<SectionItem<'_>> {
    section_items(body, first_line, |heading| {
        heading_names(heading, &UNCERTAINTY_HEADINGS)
    })
}

/// The unknowns the first uncertainty section of `body` records, in order. `first_line` is the
/// line of the file `body` starts on, and `kind` decides which starter placeholders are skipped.
/// `section_items` says what an item is.
pub fn uncertainty_items(kind: &str, body: &str, first_line: usize) -> Vec<UncertaintyItem> {
    let placeholders = kind_placeholders(kind);
    uncertainty_section(body, first_line)
        .iter()
        .filter_map(|item| unknown_of(item, placeholders))
        .map(|(unknown, _)| unknown)
        .collect()
}

/// A question `uncertainty_items` lists, with what stands beneath it.
pub(crate) struct OpenQuestion<'a> {
    pub(crate) line: usize,
    pub(crate) statement: String,
    /// The lines from the end of the question to the end of its item; empty without a dated
    /// answer.
    pub(crate) beneath: Vec<FoldedLine<'a>>,
    /// The last line of the item.
    pub(crate) last_line: usize,
}

/// The questions among `uncertainty_items`, by the same rules.
pub(crate) fn open_questions<'a>(
    kind: &str,
    body: &'a str,
    first_line: usize,
) -> Vec<OpenQuestion<'a>> {
    let placeholders = kind_placeholders(kind);
    uncertainty_section(body, first_line)
        .into_iter()
        .filter_map(|mut item| {
            let (unknown, own_lines) = unknown_of(&item, placeholders)?;
            if unknown.state != UnknownState::Question {
                return None;
            }
            let last_line = item.continued.last().map_or(item.line, |last| last.line);
            Some(OpenQuestion {
                line: unknown.line,
                statement: unknown.statement,
                beneath: item.continued.split_off(own_lines),
                last_line,
            })
        })
        .collect()
}

/// What an uncertainty section leaves for whoever has the source to answer.
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct OpenProse<'a> {
    /// The section's heading as written.
    pub(crate) heading: &'a str,
    /// Each with the line of the file it starts on.
    pub(crate) lines: Vec<(usize, String)>,
}

/// The paragraphs of the uncertainty section and those of its items that ask a question no dated
/// answer stands beneath, in order; `None` without the section. The other items are settled by
/// reading or running code. Left out are a placeholder, a coverage line, a comment, a table, and a
/// line that only leads into what follows it (`:`). O(the body's bytes).
pub(crate) fn open_prose<'a>(
    kind: &str,
    body: &'a str,
    first_line: usize,
) -> Option<OpenProse<'a>> {
    let placeholders = kind_placeholders(kind);
    let Section { heading, blocks } = read_section(body, first_line, |heading| {
        heading_names(heading, &UNCERTAINTY_HEADINGS)
    })?;
    let mut comment_goes_on = false;
    let mut lines = Vec::new();
    for block in blocks {
        let (line, statement) = match block {
            SectionBlock::Item(item) => {
                let Some((unknown, own_lines)) = unknown_of(&item, placeholders) else {
                    continue;
                };
                if unknown.state != UnknownState::Question || own_lines < item.continued.len() {
                    continue;
                }
                (unknown.line, unknown.statement)
            }
            SectionBlock::Paragraph(paragraph) => {
                let text = paragraph.text();
                let is_comment = comment_goes_on || text.starts_with("<!--");
                comment_goes_on = is_comment && !text.contains("-->");
                if is_comment
                    || text.starts_with('|')
                    || text.ends_with([':', '\u{ff1a}'])
                    || first_answer_stamp(&text).is_some()
                    || is_schema_furniture(&text)
                    || is_not_mapped_line(&text)
                    || is_placeholder_line(&text, placeholders)
                {
                    continue;
                }
                (paragraph.line, text)
            }
        };
        lines.push((line, statement));
    }
    Some(OpenProse { heading, lines })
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

    fn prose(body: &str) -> Vec<(usize, String)> {
        open_prose("capability", body, 1).map_or_default(|open| open.lines)
    }

    #[test]
    fn open_prose_is_the_paragraphs_and_the_questions_not_what_code_settles() {
        let body = "## Open questions\n\nNobody agreed how long\nstock is held.\n\n- The cache was not read.\n- [ ] Run the gate.\n- [x] Who approves?\n- Who pays the courier?\n\n두 번째 문단.\n";
        let open = open_prose("capability", body, 1).expect("the section");
        assert_eq!(open.heading, "Open questions");
        assert_eq!(
            open.lines,
            vec![
                (3, "Nobody agreed how long stock is held.".to_string()),
                (9, "Who pays the courier?".to_string()),
                (11, "두 번째 문단.".to_string()),
            ]
        );
        assert_eq!(items(body).len(), 3, "the paragraphs moved Review's rows");
        assert_eq!(open_prose("capability", "# T\n\nNo section.\n", 1), None);
    }

    #[test]
    fn open_prose_leaves_out_what_is_answered_or_is_no_statement() {
        for left_out in [
            "How long? Two days. (a person's answer, 2026-12-22)",
            "- How long?\n  Two days. (a person's answer, 2026-12-22)",
            "Not mapped yet: `src/a`.",
            "<!-- a note\n\nof two paragraphs -->",
            "| a | b |\n| - | - |",
            "What is left to read:",
        ] {
            let body = format!("## Uncertainty\n\n{left_out}\n\nStill open.\n");
            let found: Vec<String> = prose(&body).into_iter().map(|(_, text)| text).collect();
            assert_eq!(found, vec!["Still open."], "{left_out}");
        }
        for kind in crate::schema::KNOWN_KINDS {
            let starter = crate::starter_body::starter_body(kind, "T").unwrap_or_default();
            assert_eq!(
                open_prose(kind, &starter, 1).map_or_default(|open| open.lines),
                vec![],
                "{kind}"
            );
        }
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
    fn a_question_with_a_dated_answer_beneath_it_is_still_that_question_alone() {
        const STAMP: &str = "(a person's answer, 2026-12-22)";
        for beneath in [
            format!("  Yes, by country. {STAMP}"),
            format!("  - Yes, by country. {STAMP}"),
            format!("Yes, by country. {STAMP}"),
            format!("\n  Yes, by country.\n\n  Each has its own list. {STAMP}"),
            format!("  - Yes.\n  - By country.\n  {STAMP}"),
            "  Yes, by country. (a person's\n  answer, 2026-12-22)".to_string(),
            "  나라별로 나눠요. (a person\u{2019}s answer, 2026-12-22)".to_string(),
            format!("  Yes. {STAMP}\n  - No, by size. {STAMP}"),
            format!("  Yes. {STAMP}\n  `src/shop.rs` says otherwise."),
        ] {
            let body = format!("## Uncertainty\n- Is B2B\n  split?\n{beneath}\n- Next.\n");
            for body in [body.replace('\n', "\r\n"), body] {
                let found = items(&body);
                assert_eq!(found.len(), 2, "{body:?}");
                assert_eq!(
                    found.first(),
                    Some(&one(2, "Is B2B split?", UnknownState::Question)),
                    "{body:?}"
                );
            }
        }
        let task = format!("## Uncertainty\n- [ ] 창고는 어디예요？\n  서울. {STAMP}\n");
        assert_eq!(
            items(&task),
            vec![one(2, "창고는 어디예요？", UnknownState::Question)]
        );
        let asked_twice = format!("## Uncertainty\n- Is it A?\n  Or B?\n  B. {STAMP}\n");
        assert_eq!(
            items(&asked_twice),
            vec![one(2, "Is it A? Or B?", UnknownState::Question)]
        );
    }

    #[test]
    fn brackets_that_are_no_dated_answer_beneath_a_question_change_nothing() {
        for (item, statement, state) in [
            (
                "- Is it split (by country)?",
                "Is it split (by country)?",
                UnknownState::Question,
            ),
            (
                "- Is it split?\n  (see `docs/b2b.md`)",
                "Is it split? (see `docs/b2b.md`)",
                UnknownState::Unread,
            ),
            (
                "- Is it split?\n  (a person's answer, soon)",
                "Is it split? (a person's answer, soon)",
                UnknownState::Unread,
            ),
            (
                "- Does (a person's answer, 2026-12-22)\n  still hold?",
                "Does (a person's answer, 2026-12-22) still hold?",
                UnknownState::Question,
            ),
            (
                "- [ ] Run the gate.\n  It ran. (a person's answer, 2026-12-22)",
                "Run the gate. It ran. (a person's answer, 2026-12-22)",
                UnknownState::NeedsRun,
            ),
        ] {
            assert_eq!(
                items(&format!("## Uncertainty\n{item}\n")),
                vec![one(2, statement, state)],
                "{item}"
            );
        }
        let done = "## Uncertainty\n- [x] Is it?\n  Yes. (a person's answer, 2026-12-22)\n";
        assert_eq!(items(done), vec![]);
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
