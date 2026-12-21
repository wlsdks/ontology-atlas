//! An automation written back to its file text, in the one canonical form: reading what this
//! writes gives the same automation, and writing it again gives the same bytes.
//!
//! The form: LF line ends; the frontmatter's keys `title`, `blocks`, `lines` in that order; each
//! block's `id`, `kind`, its choice and then its fields in a fixed order; a value plain when YAML
//! reads it back as the same text, double-quoted otherwise; a count left out when it is the
//! default. The body holds the person's notes, then one `## <id>` section per AI step in block
//! order, one blank line between parts. Writing a file read from a hand edit therefore changes
//! only this: comments, quoting, key order and blank lines in the frontmatter, trailing spaces,
//! blank lines at the ends of a section, and CRLF line ends.

use crate::blocks::{
    BRANCH_CHOICES, BranchTest, CONNECT_CHOICES, Connect, MAKE_CHOICES, MakeWhat, READ_CHOICES,
    ReadWhat, START_CHOICES, Schedule, StartWhen, Step, choice_word,
};
use crate::file_read::{BLOCKS_KEY, LINES_KEY, TITLE_KEY};
use crate::judge::Automation;
use crate::refusal::Field;
use crate::values::{BlockId, Text};

/// The file text of `automation`.
pub fn write_automation(automation: &Automation) -> String {
    let mut out = String::from("---\n");
    out.push_str(&format!("{TITLE_KEY}: {}\n", scalar(automation.title())));
    out.push_str(&format!("{BLOCKS_KEY}:\n"));
    for block in automation.blocks() {
        let mut fields: Vec<(Field, String)> = vec![
            (Field::Id, scalar(block.id.as_str())),
            (Field::Kind, block.step.kind().word().to_string()),
        ];
        fields.extend(step_fields(&block.step));
        for (at, (field, value)) in fields.iter().enumerate() {
            let lead = if at == 0 { "  - " } else { "    " };
            out.push_str(&format!("{lead}{}: {}\n", field.key(), value));
        }
    }
    if automation.lines().is_empty() {
        out.push_str(&format!("{LINES_KEY}: []\n"));
    } else {
        out.push_str(&format!("{LINES_KEY}:\n"));
        for line in automation.lines() {
            let exit = line.exit.word().map_or_default(|word| format!(".{word}"));
            out.push_str(&format!("  - {}{exit} -> {}\n", line.from, line.to));
        }
    }
    out.push_str("---\n");
    let mut parts: Vec<String> = Vec::new();
    if !automation.notes().is_empty() {
        parts.push(automation.notes().to_string());
    }
    for block in automation.blocks() {
        if let Step::AiStep(step) = &block.step {
            parts.push(format!("## {}\n\n{}", block.id, step.instruction));
        }
    }
    for part in parts {
        out.push('\n');
        out.push_str(&part);
        out.push('\n');
    }
    out
}

fn pick(id: &BlockId) -> String {
    scalar(&format!("${{{id}}}"))
}

fn text(value: &Text) -> String {
    scalar(&value.written())
}

#[expect(
    clippy::too_many_lines,
    reason = "kept whole until the function-size follow-up splits it"
)]
fn step_fields(step: &Step) -> Vec<(Field, String)> {
    let word = |value: &str| value.to_string();
    let mut fields = Vec::new();
    match step {
        Step::Start { when } => {
            fields.push((
                Field::When,
                word(choice_word(&START_CHOICES, when.choice())),
            ));
            match when {
                StartWhen::AtSetTimes { schedule } => match schedule {
                    Schedule::Hour => fields.push((Field::Every, word("hour"))),
                    Schedule::Day { at } => {
                        fields.push((Field::Every, word("day")));
                        fields.push((Field::At, scalar(&at.written())));
                    }
                    Schedule::Weekday { at } => {
                        fields.push((Field::Every, word("weekday")));
                        fields.push((Field::At, scalar(&at.written())));
                    }
                    Schedule::Week { on, at } => {
                        fields.push((Field::Every, word("week")));
                        fields.push((Field::On, word(on.word())));
                        fields.push((Field::At, scalar(&at.written())));
                    }
                },
                StartWhen::PromiseNearsDue { days } => fields.push((Field::Days, days.to_string())),
                StartWhen::CommitLands { branch } => fields.push((Field::Branch, scalar(branch))),
                StartWhen::PathChanges { path } => {
                    fields.push((Field::Path, scalar(path.as_str())));
                }
                StartWhen::AutomationFinished { automation }
                | StartWhen::FetchFoundNew { automation } => {
                    fields.push((Field::Automation, scalar(automation)));
                }
                StartWhen::SourceArrives
                | StartWhen::AccountsDiffer
                | StartWhen::MeasureMovesAway
                | StartWhen::ConceptCodeChanged
                | StartWhen::ByHand => {}
            }
        }
        Step::Read { what } => {
            fields.push((Field::What, word(choice_word(&READ_CHOICES, what.choice()))));
            match what {
                ReadWhat::Process { process } => {
                    fields.push((Field::Process, scalar(process.as_str())));
                }
                ReadWhat::GoalMeasures { goal } => {
                    fields.push((Field::Goal, scalar(goal.as_str())));
                }
                ReadWhat::ConceptAndNeighbours { concept } => {
                    fields.push((Field::Concept, scalar(concept.as_str())));
                }
                ReadWhat::NamedFile { file } => fields.push((Field::File, scalar(file.as_str()))),
                ReadWhat::Fetched { from } => fields.push((Field::From, pick(from))),
                ReadWhat::NewSources
                | ReadWhat::RecordAround
                | ReadWhat::ChangedFiles
                | ReadWhat::ChangedConcepts
                | ReadWhat::WikiDocuments => {}
            }
        }
        Step::Branch { test } => {
            fields.push((
                Field::Test,
                word(choice_word(&BRANCH_CHOICES, test.choice())),
            ));
            fields.push((Field::Subject, pick(test.subject())));
            match test {
                BranchTest::ListLongerThan { count, .. } => {
                    fields.push((Field::Count, count.to_string()));
                }
                BranchTest::TextHolds { word: held, .. } => {
                    fields.push((Field::Word, scalar(held)));
                }
                _ => {}
            }
        }
        Step::ForEach { over, cap } => {
            fields.push((Field::Over, pick(over)));
            fields.push((Field::Cap, cap.to_string()));
        }
        Step::AiStep(step) => {
            fields.push((Field::Title, scalar(&step.title)));
            if let Some(bot) = &step.bot {
                fields.push((Field::Bot, scalar(bot)));
            }
            fields.push((Field::Result, word(step.result.word())));
        }
        Step::Make { what, content } => {
            fields.push((Field::What, word(choice_word(&MAKE_CHOICES, what.choice()))));
            match what {
                MakeWhat::DeliverableDraft { title } | MakeWhat::WikiDraft { title } => {
                    fields.push((Field::Title, text(title)));
                }
                MakeWhat::MarkdownFile { folder, name } => {
                    fields.push((Field::Folder, scalar(folder.as_str())));
                    fields.push((Field::Name, text(name.text())));
                }
                MakeWhat::RecordProposals
                | MakeWhat::TodayLine
                | MakeWhat::ReviewProposal
                | MakeWhat::AccurateStamp => {}
            }
            fields.push((Field::Content, text(content)));
        }
        Step::AskMe { question } => fields.push((Field::Question, text(question))),
        Step::Connect(connect) => {
            fields.push((
                Field::Action,
                word(choice_word(&CONNECT_CHOICES, connect.choice())),
            ));
            let tries = match connect {
                Connect::Fetch { service, from } => {
                    fields.push((Field::Service, scalar(service)));
                    fields.push((Field::From, scalar(from)));
                    0
                }
                Connect::Send {
                    service,
                    to,
                    text: body,
                    tries,
                } => {
                    fields.push((Field::Service, scalar(service)));
                    fields.push((Field::To, scalar(to)));
                    fields.push((Field::Text, text(body)));
                    *tries
                }
                Connect::SendToAddress {
                    connection,
                    text: body,
                    tries,
                } => {
                    fields.push((Field::Connection, scalar(connection)));
                    fields.push((Field::Text, text(body)));
                    *tries
                }
            };
            if tries > 0 {
                fields.push((Field::Tries, tries.to_string()));
            }
        }
    }
    fields
}

/// Words YAML could read as something other than text.
const RESERVED: [&str; 8] = ["null", "true", "false", "yes", "no", "on", "off", "~"];

/// `value` as a YAML scalar: plain when it starts with a letter or `$`, holds none of the
/// characters that end or comment a plain scalar, and is no reserved word; double-quoted
/// otherwise.
pub(crate) fn scalar(value: &str) -> String {
    let starts_plainly = value
        .chars()
        .next()
        .is_some_and(|first| first.is_alphabetic() || first == '$');
    let plain = starts_plainly
        && value.trim() == value
        && !value.chars().any(|character| {
            character.is_control() || matches!(character, ':' | '#' | '"' | '\'' | '\\' | '`')
        })
        && !RESERVED.iter().any(|word| value.eq_ignore_ascii_case(word));
    if plain {
        return value.to_string();
    }
    let mut quoted = String::with_capacity(value.len() + 2);
    quoted.push('"');
    for character in value.chars() {
        match character {
            '"' => quoted.push_str("\\\""),
            '\\' => quoted.push_str("\\\\"),
            '\n' => quoted.push_str("\\n"),
            '\t' => quoted.push_str("\\t"),
            '\r' => quoted.push_str("\\r"),
            other if other.is_control() => quoted.push_str(&format!("\\u{:04x}", u32::from(other))),
            other => quoted.push(other),
        }
    }
    quoted.push('"');
    quoted
}
