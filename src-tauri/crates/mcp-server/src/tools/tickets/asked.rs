//! What the two tools are given, held to the limits their schemas state.

use std::path::PathBuf;

use serde::Deserialize;
use work_tickets::{
    AskedIs, Checked, Close, LONGEST_HOW, LONGEST_LABEL, LONGEST_LINE, LONGEST_TITLE, MOST_POINTS,
    Met, NewLeft, SettledBy, TicketNumber,
};

use crate::arguments::Arguments;
use crate::error::ToolError;

const MOST_PLACES: usize = 40;
const MOST_PLACES_KEPT: usize = 10;
const MOST_WORDS_KEPT: usize = 5;
/// A ticket may hold more: a person's own, or the numbered points of a task.
const MOST_POINTS_WRITTEN: usize = 5;
const MOST_LINES: usize = 10;

/// What a call of `start_ticket` is for.
pub(super) enum StartCall {
    /// `take` alone: the ticket's words, and nothing is written.
    Read {
        number: TicketNumber,
        folder: Option<PathBuf>,
    },
    Write(Start),
}

pub(super) struct Start {
    pub(super) asked: Option<String>,
    pub(super) asked_is: AskedIs,
    pub(super) title: Option<String>,
    pub(super) may_change: Vec<String>,
    pub(super) must_not_change: Vec<String>,
    pub(super) must_not: Vec<String>,
    pub(super) done_when: Vec<String>,
    pub(super) take: Option<TicketNumber>,
    pub(super) folder: Option<PathBuf>,
}

pub(super) struct Update {
    pub(super) ticket: TicketNumber,
    pub(super) found: Vec<String>,
    pub(super) widen: Option<Widen>,
    /// Points by their number, the first is 1, each at most once.
    pub(super) checked: Vec<(usize, Checked)>,
    pub(super) close: Option<Close>,
    pub(super) folder: Option<PathBuf>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Widen {
    pub(super) may_change: Vec<String>,
    pub(super) why: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "snake_case")]
enum AskedIsWord {
    TheirWords,
    MySummary,
}

#[derive(Deserialize)]
#[serde(rename_all = "snake_case")]
enum MetWord {
    Met,
    NotMet,
    NotChecked,
}

#[derive(Deserialize)]
#[serde(rename_all = "snake_case")]
enum SettledByWord {
    Agent,
    Person,
    AnotherComputer,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct CheckedWord {
    met: MetWord,
    how: Option<String>,
}

/// `how` is needed: a bare tick would only say that somebody ticked.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct PointWord {
    point: usize,
    met: MetWord,
    how: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct LeftWord {
    text: String,
    about: String,
    settled_by: Option<SettledByWord>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct CloseWord {
    done_when: Vec<CheckedWord>,
    #[serde(default)]
    did: Vec<String>,
    decided: Vec<String>,
    left_out: Vec<LeftWord>,
    not_checked: Vec<LeftWord>,
}

/// Refused and not cut: the agent alone knows which words can go.
fn fits(text: &str, field: &str, most: usize) -> Result<(), ToolError> {
    let length = text.trim().chars().count();
    if length == 0 {
        return Err(ToolError::invalid(format!("{field} must not be empty.")));
    }
    if length > most {
        return Err(ToolError::invalid(format!(
            "{field} has {length} characters and may have {most}."
        )));
    }
    Ok(())
}

fn count_fits(count: usize, field: &str, most: usize) -> Result<(), ToolError> {
    if count > most {
        return Err(ToolError::invalid(format!(
            "{field} has {count} entries and may have {most}."
        )));
    }
    Ok(())
}

fn lines_fit(lines: &[String], field: &str, most: usize) -> Result<(), ToolError> {
    count_fits(lines.len(), field, most)?;
    let mut lines = lines.iter().enumerate();
    lines.try_for_each(|(at, line)| fits(line, &format!("{field}[{at}]"), LONGEST_LINE))
}

fn list(arguments: &Arguments, field: &str, most: usize) -> Result<Vec<String>, ToolError> {
    let lines: Vec<String> = arguments.read(field)?.unwrap_or_default();
    lines_fit(&lines, field, most)?;
    Ok(lines)
}

fn needed(arguments: &Arguments, field: &str, most: usize) -> Result<Vec<String>, ToolError> {
    let lines = list(arguments, field, most)?;
    if lines.is_empty() {
        return Err(ToolError::invalid(format!(
            "{field} must name at least one."
        )));
    }
    Ok(lines)
}

fn ticket(arguments: &Arguments, field: &str) -> Result<Option<TicketNumber>, ToolError> {
    let Some(text) = arguments.read::<String>(field)? else {
        return Ok(None);
    };
    let number = TicketNumber::parse(text.trim());
    let number = number.ok_or_else(|| {
        ToolError::invalid(format!("{field} must be a ticket's number, as T-214."))
    })?;
    Ok(Some(number))
}

fn folder(arguments: &Arguments) -> Result<Option<PathBuf>, ToolError> {
    let folder = arguments.read::<PathBuf>("folder")?;
    match folder {
        Some(folder) if !folder.is_absolute() => {
            Err(ToolError::invalid("folder must be an absolute path."))
        }
        folder => Ok(folder),
    }
}

impl StartCall {
    pub(super) fn read(arguments: &Arguments) -> Result<Self, ToolError> {
        let names_a_plan = !list(arguments, "may_change", MOST_PLACES)?.is_empty()
            || !list(arguments, "done_when", MOST_POINTS_WRITTEN)?.is_empty();
        match ticket(arguments, "take")? {
            Some(number) if !names_a_plan => Ok(Self::Read {
                number,
                folder: folder(arguments)?,
            }),
            _ => Start::read(arguments).map(Self::Write),
        }
    }
}

impl Start {
    fn read(arguments: &Arguments) -> Result<Self, ToolError> {
        let asked: Option<String> = arguments.read("asked")?;
        let title: Option<String> = arguments.read("title")?;
        let take = ticket(arguments, "take")?;
        match &asked {
            Some(asked) => fits(asked, "asked", LONGEST_LINE)?,
            None if take.is_none() => {
                return Err(ToolError::invalid(
                    "asked is missing: say what the person asked, or name in take the ticket a person wrote.",
                ));
            }
            None => {}
        }
        if let Some(title) = &title {
            fits(title, "title", LONGEST_TITLE)?;
        }
        let asked_is = match arguments.read("asked_is")? {
            Some(AskedIsWord::TheirWords) => AskedIs::TheirWords,
            Some(AskedIsWord::MySummary) | None => AskedIs::MySummary,
        };
        Ok(Self {
            asked,
            asked_is,
            title,
            may_change: needed(arguments, "may_change", MOST_PLACES)?,
            must_not_change: list(arguments, "must_not_change", MOST_PLACES_KEPT)?,
            must_not: list(arguments, "must_not", MOST_WORDS_KEPT)?,
            done_when: needed(arguments, "done_when", MOST_POINTS_WRITTEN)?,
            take,
            folder: folder(arguments)?,
        })
    }
}

impl Update {
    pub(super) fn read(arguments: &Arguments) -> Result<Self, ToolError> {
        let ticket = ticket(arguments, "ticket")?.ok_or_else(|| {
            ToolError::invalid("ticket is missing: name the one to add to, as T-214.")
        })?;
        let widen: Option<Widen> = arguments.read("widen")?;
        if let Some(widen) = &widen {
            if widen.may_change.is_empty() {
                return Err(ToolError::invalid(
                    "widen.may_change must name at least one.",
                ));
            }
            lines_fit(&widen.may_change, "widen.may_change", MOST_PLACES)?;
            fits(&widen.why, "widen.why", LONGEST_LINE)?;
        }
        let close: Option<CloseWord> = arguments.read("close")?;
        let checked: Vec<PointWord> = arguments.read("checked")?.unwrap_or_default();
        if close.is_some() && !checked.is_empty() {
            return Err(ToolError::invalid(
                "Give checked or close, not both: close.done_when says it of every point.",
            ));
        }
        let update = Self {
            ticket,
            found: list(arguments, "found", MOST_LINES)?,
            widen,
            checked: points_checked(checked)?,
            close: close.map(CloseWord::checked).transpose()?,
            folder: folder(arguments)?,
        };
        let says_nothing = update.found.is_empty()
            && update.widen.is_none()
            && update.checked.is_empty()
            && update.close.is_none()
            && update.folder.is_none();
        if says_nothing {
            return Err(ToolError::invalid(
                "Nothing to add: give found, checked, widen, close or folder.",
            ));
        }
        Ok(update)
    }
}

impl From<MetWord> for Met {
    fn from(word: MetWord) -> Self {
        match word {
            MetWord::Met => Self::Met,
            MetWord::NotMet => Self::NotMet,
            MetWord::NotChecked => Self::NotChecked,
        }
    }
}

fn points_checked(words: Vec<PointWord>) -> Result<Vec<(usize, Checked)>, ToolError> {
    count_fits(words.len(), "checked", MOST_POINTS)?;
    let mut points: Vec<(usize, Checked)> = Vec::new();
    for (at, word) in words.into_iter().enumerate() {
        fits(&word.how, &format!("checked[{at}].how"), LONGEST_HOW)?;
        if points.iter().any(|(point, _)| *point == word.point) {
            return Err(ToolError::invalid(format!(
                "checked names point {} twice.",
                word.point
            )));
        }
        let checked = Checked {
            met: word.met.into(),
            how: Some(word.how),
        };
        points.push((word.point, checked));
    }
    Ok(points)
}

impl CloseWord {
    fn checked(self) -> Result<Close, ToolError> {
        count_fits(self.done_when.len(), "close.done_when", MOST_POINTS)?;
        let done_when = self.done_when.into_iter().enumerate().map(|(at, word)| {
            if let Some(how) = &word.how {
                fits(how, &format!("close.done_when[{at}].how"), LONGEST_HOW)?;
            }
            Ok(Checked {
                met: word.met.into(),
                how: word.how,
            })
        });
        lines_fit(&self.did, "close.did", MOST_LINES)?;
        lines_fit(&self.decided, "close.decided", MOST_LINES)?;
        Ok(Close {
            done_when: done_when.collect::<Result<_, ToolError>>()?,
            did: self.did,
            decided: self.decided,
            left_out: left(self.left_out, "close.left_out")?,
            not_checked: left(self.not_checked, "close.not_checked")?,
        })
    }
}

fn left(words: Vec<LeftWord>, field: &str) -> Result<Vec<NewLeft>, ToolError> {
    count_fits(words.len(), field, MOST_LINES)?;
    let left = words.into_iter().enumerate().map(|(at, word)| {
        fits(&word.text, &format!("{field}[{at}].text"), LONGEST_LINE)?;
        fits(&word.about, &format!("{field}[{at}].about"), LONGEST_LABEL)?;
        Ok(NewLeft {
            text: word.text,
            about: word.about,
            settled_by: word.settled_by.map(|word| match word {
                SettledByWord::Agent => SettledBy::Agent,
                SettledByWord::Person => SettledBy::Person,
                SettledByWord::AnotherComputer => SettledBy::AnotherComputer,
            }),
        })
    });
    left.collect()
}
