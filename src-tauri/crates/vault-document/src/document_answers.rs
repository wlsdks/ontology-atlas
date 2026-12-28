//! What one concept document says of a person's answers: the questions it still asks, and every
//! passage that carries a dated answer (`answer_stamp`). Read before and after an agent records an
//! answer, the two tell whether the question is gone and where the answer went, so the screen
//! says what the document says and not what the agent says it did. Nothing here writes.
//!
//! The questions are the uncertainty reader's own (`uncertainty_items`), so a question listed on a
//! screen is the question found here. Beneath one, a passage is all that stands between it, or the
//! dated answer before, and the dated answer. Anywhere else it is the paragraph or list item the
//! dated answer ends, from its start or the dated answer before: nothing marks where, inside a
//! paragraph, an answer begins. Fenced code holds no passage.

use answer_format::code_fence::{CodeFences, FencedLine};
use answer_format::whitespace::trim;
use confined_files::VaultRoot;
use serde::Serialize;

use crate::answer_stamp::answer_stamps;
use crate::bare_address::bare_address_end;
use crate::body_findings::{is_title_line, section_heading};
use crate::document::{Document, RawShape};
use crate::recorded_unknowns::concept_files;
use crate::section_items::{FoldedLine, fold_line, is_thematic_break, item_text};
use crate::uncertainty_items::{OpenQuestion, open_questions, without_task_box};

/// An open question of the document.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct AskedQuestion {
    /// The 1-based line of the file the question starts on.
    pub line: usize,
    /// The question alone, whatever answer stands beneath it.
    pub statement: String,
}

/// Words of the document that end in a dated answer.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct AnswerPassage {
    /// The 1-based line of the file the passage starts on.
    pub line: usize,
    /// The passage on one line as the document writes it, without the dated mark: what compares with
    /// any other text of the document.
    pub text: String,
    /// The characters of `text`, by their UTF-16 place, that are no words of it: each backslash that
    /// keeps a mark from being Markdown or ends a line, and the space a line of nothing else leaves.
    pub marks: Vec<usize>,
    /// `(a person's answer, YYYY-MM-DD)`, spelled as the request spells it.
    pub stamp: String,
    /// The statement of the open question it stands beneath, one of `questions`; `None` anywhere
    /// else in the document.
    pub under: Option<String>,
}

impl AnswerPassage {
    /// The passage as it reads: what compares with words a person typed.
    pub fn words(&self) -> String {
        let mut marks = self.marks.iter().peekable();
        let units: Vec<u16> = self
            .text
            .encode_utf16()
            .enumerate()
            .filter(|(at, _)| marks.next_if_eq(&at).is_none())
            .map(|(_, unit)| unit)
            .collect();
        String::from_utf16_lossy(&units)
    }
}

/// The questions and the dated answers of one document, each in line order.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct DocumentAnswers {
    pub questions: Vec<AskedQuestion>,
    pub passages: Vec<AnswerPassage>,
}

/// What the concept document `slug` of the vault at `root` asks and was answered. `None` for what
/// the lists of questions leave out by the same walk (a slug outside the vault, a hidden, linked
/// or skipped file or folder, `sources/`, `wiki/`), and for a file that is gone, cannot be read or
/// is no concept. O(the vault's file names + the document's bytes).
pub fn document_answers(root: &VaultRoot, slug: &str) -> Option<DocumentAnswers> {
    let listing = root.markdown_listing();
    let (file, _) = concept_files(root, &listing)
        .into_iter()
        .find(|(_, listed)| listed == slug)?;
    let snapshot = file.read_snapshot().ok()??;
    answers_of(&Document::from_bytes(snapshot.bytes))
}

/// `document_answers` of a note a caller holds as text: the faked app of the browser specs and
/// `pnpm ui:look`, which have no folder to walk.
pub fn document_answers_in(text: &str) -> Option<DocumentAnswers> {
    answers_of(&Document::from_text(text))
}

/// Whether a file's bytes can hold a dated answer, for a walk that parses no other.
pub(crate) fn may_hold_answers(bytes: &[u8]) -> bool {
    const NAMED: &[u8] = b"s answer, ";
    bytes.windows(NAMED.len()).any(|window| window == NAMED)
}

/// The first and last 1-based lines of the file the open question `statement` of `document` takes,
/// with whatever stands beneath it; `None` when the document does not ask it.
pub fn question_lines(document: &Document, statement: &str) -> Option<(usize, usize)> {
    let body = BodyAt::of(document)?;
    open_questions(body.kind, body.text, body.first_line)
        .into_iter()
        .find(|question| question.statement == statement)
        .map(|question| (question.line, question.last_line))
}

/// A concept document's body and where it starts in the file.
struct BodyAt<'a> {
    kind: &'a str,
    text: &'a str,
    first_line: usize,
}

impl<'a> BodyAt<'a> {
    /// `None` for a file that is no concept.
    fn of(document: &'a Document) -> Option<Self> {
        if document.shape() == RawShape::Unclosed {
            return None;
        }
        let kind = document
            .frontmatter()
            .text("kind")
            .filter(|kind| !kind.is_empty())?;
        let raw = document.raw();
        let body_range = document.body_range();
        let lines_before_body = raw
            .get(..body_range.start)
            .map_or(0, |head| head.matches('\n').count());
        Some(Self {
            kind,
            text: raw.get(body_range).unwrap_or_default(),
            first_line: lines_before_body + 1,
        })
    }
}

pub(crate) fn answers_of(document: &Document) -> Option<DocumentAnswers> {
    let BodyAt {
        kind,
        text: body,
        first_line,
    } = BodyAt::of(document)?;
    let questions = open_questions(kind, body, first_line);
    let mut passages = passages_outside(&questions, body, first_line);
    for question in &questions {
        let start = passages.len();
        push_passages(&question.beneath, &mut passages);
        for passage in passages.iter_mut().skip(start) {
            passage.under = Some(question.statement.clone());
        }
    }
    passages.sort_by_key(|passage| passage.line);
    Some(DocumentAnswers {
        questions: questions
            .into_iter()
            .map(|question| AskedQuestion {
                line: question.line,
                statement: question.statement,
            })
            .collect(),
        passages,
    })
}

/// The passages of the body outside the items of `questions`, which are in line order: a question
/// that quotes a dated answer in its own words is not one.
fn passages_outside(
    questions: &[OpenQuestion],
    body: &str,
    first_line: usize,
) -> Vec<AnswerPassage> {
    let mut passages = Vec::new();
    let mut block: Vec<FoldedLine> = Vec::new();
    let mut previous: Vec<FoldedLine> = Vec::new();
    let mut fences = CodeFences::default();
    let mut questions = questions.iter().peekable();
    for (offset, raw) in body.split('\n').enumerate() {
        let line = first_line + offset;
        let text = unquoted(trim(raw));
        while questions.next_if(|asked| asked.last_line < line).is_some() {}
        let is_fenced = fences.read(text) != FencedLine::Outside;
        let is_asked = questions.peek().is_some_and(|asked| asked.line <= line);
        let ends_all = is_fenced
            || is_asked
            || section_heading(text).is_some()
            || is_title_line(text)
            || is_thematic_break(text);
        if ends_all {
            close_block(&mut block, &mut previous, &mut passages);
            previous.clear();
            continue;
        }
        if text.is_empty() {
            close_block(&mut block, &mut previous, &mut passages);
            continue;
        }
        if let Some(opening) = item_text(text) {
            close_block(&mut block, &mut previous, &mut passages);
            block.push(FoldedLine {
                line,
                text: without_task_box(opening),
            });
        } else {
            block.push(FoldedLine { line, text });
        }
    }
    close_block(&mut block, &mut previous, &mut passages);
    passages
}

/// Reads the block's passages, or keeps a block with none as the one before the next: a dated answer
/// standing alone dates the undated block above it.
fn close_block<'a>(
    block: &mut Vec<FoldedLine<'a>>,
    previous: &mut Vec<FoldedLine<'a>>,
    passages: &mut Vec<AnswerPassage>,
) {
    if block.is_empty() {
        return;
    }
    let folded = Folded::of(block);
    match answer_stamps(&folded.text).next() {
        None => std::mem::swap(previous, block),
        Some(stamp) => {
            if answer_words(&folded.text, 0, stamp.at.start).is_none() {
                previous.append(block);
                push_passages(previous, passages);
            } else {
                push_passages(block, passages);
            }
            previous.clear();
        }
    }
    block.clear();
}

/// Lines folded into one, with where each began.
struct Folded {
    text: String,
    /// Where each line starts in `text`, and its line of the file.
    starts: Vec<(usize, usize)>,
    /// Where each `\\` that ends a line before another stands in `text`.
    breaks: Vec<usize>,
}

impl Folded {
    fn of(lines: &[FoldedLine]) -> Self {
        let mut folded = Self {
            text: String::new(),
            starts: Vec::with_capacity(lines.len()),
            breaks: Vec::new(),
        };
        for line in lines {
            let text = unquoted(line.text);
            if text.is_empty() {
                continue;
            }
            if folded.text.ends_with('\\') {
                folded.breaks.push(folded.text.len() - 1);
            }
            fold_line(&mut folded.text, text);
            folded
                .starts
                .push((folded.text.len() - text.len(), line.line));
        }
        folded
    }

    /// The line of the file the byte at `at` came from.
    fn line_at(&self, at: usize) -> usize {
        let next = self.starts.partition_point(|(start, _)| *start <= at);
        next.checked_sub(1)
            .and_then(|index| self.starts.get(index))
            .map_or(0, |(_, line)| *line)
    }
}

/// One passage for each dated answer in `lines`: the words since the one before it.
fn push_passages(lines: &[FoldedLine], passages: &mut Vec<AnswerPassage>) {
    let folded = Folded::of(lines);
    let mut from = 0;
    for stamp in answer_stamps(&folded.text) {
        let (start, words) =
            answer_words(&folded.text, from, stamp.at.start).unwrap_or((stamp.at.start, ""));
        passages.push(AnswerPassage {
            line: folded.line_at(start),
            text: words.to_string(),
            marks: marks_in(words, |at| {
                folded.breaks.binary_search(&(start + at)).is_ok()
            }),
            stamp: stamp.text(),
            under: None,
        });
        from = stamp.at.end;
    }
}

/// The words between one dated answer and the next, and where they start: neither the marks that
/// close the first (`.`, `*`) nor emphasis opened for the second. `None` when there are none.
fn answer_words(text: &str, from: usize, to: usize) -> Option<(usize, &str)> {
    let between = text.get(from..to)?;
    let opened = if from == 0 {
        between
    } else {
        between.trim_start_matches(['.', ',', ';', '*', '_', '\u{3002}'])
    };
    let opened = opened.trim_start();
    let words = opened.trim_end();
    let unmarked = words.trim_end_matches(['*', '_']);
    let words = if unmarked.is_empty() || unmarked.ends_with(char::is_whitespace) {
        unmarked.trim_end()
    } else {
        words
    };
    (!words.is_empty()).then(|| (to - opened.len(), words))
}

/// The UTF-16 places in `text` of the backslashes no reader sees. One inside a code span or a bare
/// address is a letter there. `is_break` tells the byte places where a line ended.
fn marks_in(text: &str, is_break: impl Fn(usize) -> bool) -> Vec<usize> {
    let mut marks = Vec::new();
    let mut characters = text.char_indices().peekable();
    // The end of the code span or the address being passed.
    let mut verbatim_to = 0;
    let mut place = 0;
    let mut last_read = ' ';
    while let Some((at, character)) = characters.next() {
        let here = place;
        place += character.len_utf16();
        if at >= verbatim_to {
            match character {
                '`' => verbatim_to = code_span_end(text, at),
                'h' | 'H' | 'w' | 'W' => verbatim_to = bare_address_end(text, at).unwrap_or(at),
                '\\' if is_break(at) => {
                    marks.push(here);
                    if last_read == ' ' && characters.next_if(|(_, next)| *next == ' ').is_some() {
                        marks.push(place);
                        place += 1;
                    }
                    continue;
                }
                '\\' => {
                    if let Some((_, next)) =
                        characters.next_if(|(_, next)| next.is_ascii_punctuation())
                    {
                        marks.push(here);
                        place += 1;
                        last_read = next;
                        continue;
                    }
                }
                _ => {}
            }
        }
        last_read = character;
    }
    marks
}

/// Where the code span that opens at `at` ends, or the run of backticks when none closes it.
fn code_span_end(text: &str, at: usize) -> usize {
    let run = |from: usize| {
        text.bytes()
            .skip(from)
            .take_while(|byte| *byte == b'`')
            .count()
    };
    let opening = run(at);
    let mut from = at + opening;
    while let Some(next) = text.get(from..).and_then(|rest| rest.find('`')) {
        let closing = run(from + next);
        from += next + closing;
        if closing == opening {
            return from;
        }
    }
    at + opening
}

/// A line without the marks of the quote it stands in.
fn unquoted(mut line: &str) -> &str {
    while let Some(rest) = line.strip_prefix('>') {
        line = trim(rest);
    }
    line
}

#[cfg(test)]
mod tests {
    use super::*;

    const STAMP: &str = "(a person's answer, 2026-12-22)";

    fn read(body: &str) -> DocumentAnswers {
        document_answers_in(&format!("---\nkind: capability\n---\n{body}")).expect("a concept")
    }

    fn passage(line: usize, text: &str, under: Option<&str>) -> AnswerPassage {
        AnswerPassage {
            line,
            text: text.to_string(),
            marks: vec![],
            stamp: STAMP.to_string(),
            under: under.map(str::to_string),
        }
    }

    #[test]
    fn an_answer_beneath_its_question_is_a_passage_under_it_and_the_question_stays() {
        let question = Some("Do points return?");
        for (beneath, line, text) in [
            (format!("  Yes, next day. {STAMP}"), 6, "Yes, next day."),
            (format!("  - Yes, next day. {STAMP}"), 6, "Yes, next day."),
            (format!("Yes, next day. {STAMP}"), 6, "Yes, next day."),
            (
                format!("\n  Yes.\n\n  Next day. *{STAMP}*"),
                7,
                "Yes. Next day.",
            ),
            (format!("  > 네,\n  > 다음 날. {STAMP}"), 6, "네, 다음 날."),
            (
                format!("  - Yes,\n  - next day.\n  {STAMP}"),
                6,
                "Yes, next day.",
            ),
        ] {
            let body =
                format!("## Uncertainty\n- Do points return?\n{beneath}\n- The retry is unread.\n");
            for body in [body.replace('\n', "\r\n"), body] {
                assert_eq!(
                    read(&body),
                    DocumentAnswers {
                        questions: vec![AskedQuestion {
                            line: 5,
                            statement: "Do points return?".to_string(),
                        }],
                        passages: vec![passage(line, text, question)],
                    },
                    "{body:?}"
                );
            }
        }
    }

    #[test]
    fn an_answer_in_the_body_is_the_paragraph_or_list_item_it_ends() {
        let body = format!(
            "Refunds a payment.\n\n## Rules\n\nA refund closes the order,\nalways. {STAMP}\n\n\
             - Coupons come back.\n- Points return\n  the next day. {STAMP}\n  - 배송비는 뺀다. {STAMP}\n\n\
             ## Uncertainty\n- [x] Nothing open: answered on 2026-12-22.\n"
        );
        let answers = read(&body);
        assert_eq!(answers.questions, vec![]);
        assert_eq!(
            answers.passages,
            vec![
                passage(8, "A refund closes the order, always.", None),
                passage(12, "Points return the next day.", None),
                passage(14, "배송비는 뺀다.", None),
            ]
        );
    }

    #[test]
    fn several_answers_of_one_day_are_as_many_passages_each_with_its_own_words() {
        let body = format!(
            "First. {STAMP}. Second,\nwrapped. *{STAMP}* **Third** {STAMP}\n\n## Uncertainty\n\
             - Who approves?\n  The shop. {STAMP}\n  - The bank. {STAMP}\n"
        );
        assert_eq!(
            read(&body).passages,
            vec![
                passage(4, "First.", None),
                passage(4, "Second, wrapped.", None),
                passage(5, "**Third**", None),
                passage(9, "The shop.", Some("Who approves?")),
                passage(10, "The bank.", Some("Who approves?")),
            ]
        );
    }

    #[test]
    fn a_backslash_is_a_mark_in_prose_and_a_letter_in_code_and_in_an_address() {
        for (written, text, words) in [
            (r"3\~5일 \*all\*", r"3\~5일 \*all\*", "3~5일 *all*"),
            (
                r"It reads `C:\.git\config`.",
                r"It reads `C:\.git\config`.",
                r"It reads `C:\.git\config`.",
            ),
            (r"``a`\.b`` \. `\", r"``a`\.b`` \. `\", r"``a`\.b`` . `\"),
            (r"\`C:\\.git\`", r"\`C:\\.git\`", r"`C:\.git`"),
            (
                r"C:\dir\ https://a.b/c\_d \_e",
                r"C:\dir\ https://a.b/c\_d \_e",
                r"C:\dir\ https://a.b/c\_d _e",
            ),
            ("😀 a\\\n\\\n\\# b", "😀 a\\ \\ \\# b", "😀 a # b"),
            (
                "Uses `foo\\\nbar` x",
                "Uses `foo\\ bar` x",
                "Uses `foo\\ bar` x",
            ),
        ] {
            let passages = read(&format!("{written} {STAMP}\n")).passages;
            assert_eq!(passages.len(), 1, "{written}");
            assert_eq!(passages[0].text, text);
            assert_eq!(passages[0].words(), words, "{written}");
        }
    }

    #[test]
    fn a_dated_answer_alone_on_its_line_dates_the_block_above_it() {
        assert_eq!(
            read(&format!("Lead.\n\nPoints return.\n\n{STAMP}\n")).passages,
            vec![passage(6, "Points return.", None)]
        );
        assert_eq!(
            read(&format!("Points return. {STAMP}\n\n{STAMP}\n")).passages,
            vec![passage(4, "Points return.", None), passage(6, "", None)]
        );
        assert_eq!(
            read(&format!("Lead.\n\n## Rules\n\n{STAMP}\n")).passages,
            vec![passage(8, "", None)]
        );
    }

    #[test]
    fn code_a_quoted_mark_in_a_question_and_a_settled_question_are_no_answer_beneath_one() {
        let code = read(&format!("```\nYes. {STAMP}\n```\n"));
        assert_eq!(code, DocumentAnswers::default());

        let quoted = read(&format!("## Uncertainty\n- Does {STAMP}\n  still hold?\n"));
        assert_eq!(quoted.questions.len(), 1);
        assert_eq!(quoted.passages, vec![]);

        let settled = read(&format!("## Uncertainty\n- [x] Is it?\n  Yes. {STAMP}\n"));
        assert_eq!(settled.questions, vec![]);
        assert_eq!(settled.passages, vec![passage(5, "Is it? Yes.", None)]);
    }

    #[test]
    fn a_note_that_is_no_concept_has_no_answer() {
        let asks = "## Uncertainty\n- Who?\n";
        assert_eq!(document_answers_in(asks), None);
        assert_eq!(
            document_answers_in(&format!("---\nkind: domain\n{asks}")),
            None
        );
    }

    #[test]
    fn the_answer_serializes_in_the_shape_the_screen_reads() {
        let body = format!("Yes. {STAMP}\n\n## Uncertainty\n- Who?\n  Ann. {STAMP}\n");
        assert_eq!(
            serde_json::to_value(read(&body)).expect("json"),
            serde_json::json!({
                "questions": [{ "line": 7, "statement": "Who?" }],
                "passages": [
                    { "line": 4, "text": "Yes.", "marks": [], "stamp": STAMP, "under": null },
                    { "line": 8, "text": "Ann.", "marks": [], "stamp": STAMP, "under": "Who?" },
                ],
            })
        );
    }
}
