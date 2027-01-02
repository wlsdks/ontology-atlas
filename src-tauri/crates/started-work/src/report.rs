//! What an agent says at the end of a task, read by the form Atlas asked it for and by nothing else. The
//! four headings are English whatever the person and the agent write in, so one rule reads all of them.
//!
//! A report is the last run of at least two of the headings, each once, outside a code block. A heading
//! stands alone in its line, or has its first words behind its colon; `#`, `*` and `_` around it count for
//! nothing. Under it each entry of a list is a line, and so is each paragraph. Another heading ends it, and
//! in the last one a paragraph behind a list, which is the agent's farewell. What is left out so, or cut to
//! fit, makes the report [`Whole::No`].

use std::ops::Range;

use agent_talk::report::{Named, Report, ReportLine, Section, Whole, WithReport};
use agent_talk::report_request::{BEFORE_REQUEST, REPORT_REQUEST};
use atlas_contract::wire;

use crate::branch_name::in_one_line;
use crate::what_came::ReportAsked;
use masked_words::{masked, masked_markdown, masked_part};

/// What Start adds to this message, if anything: nothing to an empty one, which begins no turn.
pub(crate) fn request_behind(message: &str) -> Option<&'static str> {
    let message = message.trim_start();
    (!message.is_empty() && !message.starts_with(COMMAND)).then_some(REPORT_REQUEST)
}

/// The message as the agent gets it.
pub(crate) fn with_request(message: &str, asked: ReportAsked) -> String {
    match request_behind(message).filter(|_| asked == ReportAsked::Yes) {
        Some(request) => format!("{message}{BEFORE_REQUEST}{request}"),
        None => message.to_owned(),
    }
}

/// The report in an answer apart from its other words, or `None` where it has none. Also `None` where a
/// part of the report, as a code block, would be in neither of the two.
#[must_use]
pub fn with_report(answer: &str) -> Option<WithReport> {
    answer.lines().filter_map(Heading::read).nth(1)?;
    let blocks = Blocks::last_in(answer).filter(|blocks| !blocks.lacks_code)?;
    let lines: Vec<&str> = answer.lines().collect();
    // A mask that took a whole line would have the two counted apart.
    if blocks.lines != lines.len() {
        return None;
    }
    let others = blocks
        .others
        .iter()
        .filter_map(|part| lines.get(part.clone()));
    let others: Vec<String> = others
        .map(|lines| lines.join("\n").trim_end().to_owned())
        .filter(|text| !text.is_empty())
        .collect();
    let others = others.join("\n\n");
    let others = others.trim();
    // A secret can have its name in the report, which these words stand without.
    let others = masked_part(others, answer).unwrap_or_else(|| others.to_owned());
    Some(WithReport {
        others: masked_markdown(&others).unwrap_or(others),
        report: blocks.report(Whole::Yes),
    })
}

/// How many bytes [`with_request`] adds.
pub(crate) fn length_of_request(message: &str, asked: ReportAsked) -> usize {
    with_request(message, asked).len() - message.len()
}

/// The most that is kept of an end, in characters.
const MOST_KEPT: usize = 2_000;
const LONGEST_LINE: usize = 300;
/// How much of the end of a message is looked through for a report, and of its beginning for its words.
const READ_BYTES: usize = 32 * 1024;
/// A command of Claude Code, such as `/review`, would take what stands behind it for its own.
const COMMAND: char = '/';
const CUT: char = '…';

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum AgentTold {
    Report {
        report: Report,
    },
    /// Its last message has no report. Nothing is made of it.
    Words {
        text: String,
        whole: Whole,
    },
    /// No last message was heard, or an empty one.
    Nothing,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Heading {
    Did,
    Decided,
    LeftOut,
    NotChecked,
}

impl Heading {
    const ALL: [Self; 4] = [Self::Did, Self::Decided, Self::LeftOut, Self::NotChecked];
    /// What has to stay where not all of it fits: a thing done is seen in Git as well.
    const FIRST_KEPT: [Self; 4] = [Self::LeftOut, Self::NotChecked, Self::Decided, Self::Did];

    const fn word(self) -> &'static str {
        match self {
            Self::Did => "Did",
            Self::Decided => "Decided",
            Self::LeftOut => "Left out",
            Self::NotChecked => "Not checked",
        }
    }

    /// The heading `line` is, with what stands behind its colon.
    fn read(line: &str) -> Option<(Self, &str)> {
        /// Set in by more, Markdown takes it for code, as an example is.
        const MOST_BLANKS: usize = 3;
        let marks = |letter: char| matches!(letter, '*' | '_');
        let blanks = line.len() - line.trim_start().len();
        if blanks > MOST_BLANKS || line.starts_with('\t') {
            return None;
        }
        let line = line.trim_start().trim_start_matches('#').trim_start();
        // A star with a space behind it is the mark of a list.
        let line = line.trim_start_matches(marks);
        Self::ALL.into_iter().find_map(|heading| {
            let word = line.get(..heading.word().len())?;
            let behind = line.get(word.len()..)?;
            if !word.eq_ignore_ascii_case(heading.word()) {
                return None;
            }
            let behind = behind.trim_start_matches(marks);
            match behind.strip_prefix([':', '：']) {
                Some(said) => Some((heading, said.trim_start_matches(marks).trim())),
                None => behind.trim().is_empty().then_some((heading, "")),
            }
        })
    }
}

/// What is kept of a last message: its report in the form it was asked in, or its first words.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct KeptWords {
    pub(crate) form: Form,
    pub(crate) text: String,
    pub(crate) whole: Whole,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Form {
    Report,
    Words,
}

impl KeptWords {
    /// None of a message that says nothing.
    pub(crate) fn of(message: &str) -> Option<Self> {
        if message.trim().is_empty() {
            return None;
        }
        let end = end_of(message);
        let Some(blocks) = Blocks::last_in(end) else {
            return Some(first_words(message));
        };
        // Four times nothing, as behind an answer to a greeting, tells less than the answer does.
        if blocks.says_nothing() && end.len() == message.len() {
            let answer: String = message.split_inclusive('\n').take(blocks.at).collect();
            return (!answer.trim().is_empty()).then(|| first_words(&answer));
        }
        Some(blocks.kept())
    }

    pub(crate) fn told(&self) -> AgentTold {
        let report = match self.form {
            Form::Report => Blocks::last_in(&self.text),
            Form::Words => None,
        };
        match report {
            Some(blocks) => AgentTold::Report {
                report: blocks.report(self.whole),
            },
            None => AgentTold::Words {
                text: self.text.clone(),
                whole: self.whole,
            },
        }
    }
}

fn end_of(message: &str) -> &str {
    let from = message.len().saturating_sub(READ_BYTES);
    let end = message.get(message.ceil_char_boundary(from)..);
    let end = end.unwrap_or_default();
    match end.split_once('\n') {
        Some((_, whole_lines)) if from > 0 => whole_lines,
        _ => end,
    }
}

fn first_words(message: &str) -> KeptWords {
    let read = message.get(..message.floor_char_boundary(READ_BYTES));
    let mut is_whole = read == Some(message);
    let masked = masked(read.unwrap_or_default());
    let lines: Vec<&str> = masked.lines().map(str::trim_end).collect();
    let masked = lines.join("\n");
    let text = cut_to(masked.trim(), MOST_KEPT);
    is_whole &= text == masked.trim();
    KeptWords {
        form: Form::Words,
        text,
        whole: whole(is_whole),
    }
}

const fn whole(is_whole: bool) -> Whole {
    if is_whole { Whole::Yes } else { Whole::No }
}

/// What is read of a kept text.
pub(crate) fn short_of(kept: &str) -> String {
    cut_to(kept, MOST_KEPT)
}

fn cut_to(text: &str, most: usize) -> String {
    if text.chars().count() <= most {
        return text.to_owned();
    }
    let kept: String = text.chars().take(most - 1).collect();
    format!("{}{CUT}", kept.trim_end())
}

/// Masked from one heading to the next, so no name of a secret takes a heading for what it names.
fn masked_apart(message: &str) -> String {
    let mut parts = vec![String::new()];
    for line in message.split_inclusive('\n') {
        if Heading::read(line).is_some() {
            parts.push(String::new());
        }
        if let Some(part) = parts.last_mut() {
            part.push_str(line);
        }
    }
    let mut kept = String::with_capacity(message.len());
    for part in parts {
        let shown = masked(&part);
        kept.push_str(&shown);
        // A mask may have taken the end of the line.
        if part.ends_with('\n') && !shown.ends_with('\n') {
            kept.push('\n');
        }
    }
    kept
}

/// The lines under each heading of one report, in the order it has them.
struct Blocks {
    /// How many lines stand before the first heading.
    at: usize,
    under: Vec<(Heading, Vec<Entry>)>,
    /// The lines that are of no entry and no heading, in the order of the text.
    others: Vec<Range<usize>>,
    /// How many lines the text has.
    lines: usize,
    /// A code block stands under a heading. It is in no entry.
    lacks_code: bool,
    is_whole: bool,
}

struct Entry {
    /// Its number in the list, as `2. `; else a dash.
    mark: String,
    text: String,
}

impl Blocks {
    fn last_in(message: &str) -> Option<Self> {
        let message = masked_apart(message);
        let lines = outside_code(&message);
        let headings: Vec<(usize, Heading, &str)> = lines
            .iter()
            .enumerate()
            .filter_map(|(at, line)| {
                let (heading, said) = Heading::read(line.as_deref()?)?;
                Some((at, heading, said))
            })
            .collect();
        let mut seen = Vec::new();
        let is_new = |(_, heading, _): &&(usize, Heading, &str)| {
            let is_new = !seen.contains(heading);
            seen.push(*heading);
            is_new
        };
        let last = headings.iter().rev().take_while(is_new).count();
        if last < 2 {
            return None;
        }
        let run = headings.get(headings.len() - last..)?;
        let at = run.first()?.0;
        let before = Range { start: 0, end: at };
        let mut blocks = Self {
            at,
            under: Vec::new(),
            others: Vec::from([before]),
            lines: lines.len(),
            lacks_code: false,
            is_whole: true,
        };
        for (place, (at, heading, said)) in run.iter().enumerate() {
            let next = run.get(place + 1).map(|(next, _, _)| *next);
            let end = next.unwrap_or(lines.len());
            let below = lines.get(at + 1..end).unwrap_or_default();
            let said = entries(said, below, next.is_none());
            blocks.others.push(at + 1 + said.read..end);
            blocks.lacks_code |= said.lacks_code;
            blocks.is_whole &= said.read == below.len() && !said.lacks_code;
            blocks.under.push((*heading, said.entries));
        }
        Some(blocks)
    }

    fn says_nothing(&self) -> bool {
        self.is_whole
            && self
                .under
                .iter()
                .all(|(_, entries)| matches!(entries.as_slice(), [only] if says_none(&only.text)))
    }

    fn under(&self, heading: Heading) -> &[Entry] {
        let mut under = self.under.iter();
        let found = under.find(|(of, _)| *of == heading);
        found.map_or(&[], |(_, entries)| entries)
    }

    /// The first line under each heading, then as many whole ones as fit, those that matter most first.
    fn kept(&self) -> KeptWords {
        let mut is_whole = self.is_whole;
        let headings: usize = self
            .under
            .iter()
            .map(|(heading, _)| heading.word().chars().count() + ":\n".len())
            .sum();
        let mut lines_of = |heading| -> Vec<String> {
            let lines = self.under(heading).iter().map(|entry| {
                let text = cut_to(&entry.text, LONGEST_LINE);
                is_whole &= text == entry.text;
                format!("{}{text}\n", entry.mark)
            });
            lines.collect()
        };
        let mut kept = Heading::FIRST_KEPT.map(|heading| (heading, lines_of(heading)));
        let length = |line: &String| line.chars().count();
        let first: usize = kept
            .iter()
            .filter_map(|(_, lines)| lines.first())
            .map(length)
            .sum();
        let mut left = MOST_KEPT.saturating_sub(headings + first);
        for (_, lines) in &mut kept {
            let mut is_first = true;
            lines.retain(|line| {
                if std::mem::take(&mut is_first) {
                    return true;
                }
                let rest = left.checked_sub(length(line));
                left = rest.unwrap_or(left);
                is_whole &= rest.is_some();
                rest.is_some()
            });
        }
        let text = self.under.iter().map(|(heading, _)| {
            let lines = kept.iter().find(|(of, _)| of == heading);
            let lines = lines.map_or(&[][..], |(_, lines)| lines);
            format!("{}:\n{}", heading.word(), lines.concat())
        });
        let text = text.collect();
        KeptWords {
            form: Form::Report,
            text,
            whole: whole(is_whole),
        }
    }

    fn report(&self, whole: Whole) -> Report {
        let section = |heading| {
            let entries = self.under(heading);
            match entries {
                [] => Section::NotSaid,
                [only] if says_none(&only.text) => Section::SaidNone,
                _ => Section::Told {
                    lines: entries.iter().map(Entry::line).collect(),
                },
            }
        };
        Report {
            did: section(Heading::Did),
            decided: section(Heading::Decided),
            left_out: section(Heading::LeftOut),
            not_checked: section(Heading::NotChecked),
            whole,
        }
    }
}

impl Entry {
    fn line(&self) -> ReportLine {
        ReportLine {
            text: self.text.clone(),
            names: names_in(&self.text),
        }
    }
}

/// `None` for each line of a code block and its fences.
fn outside_code(message: &str) -> Vec<Option<String>> {
    let mut fence: Option<&str> = None;
    let lines = message.lines().map(|line| {
        let begins = line.trim_start();
        let marks = ["```", "~~~"]
            .into_iter()
            .find(|marks| begins.starts_with(marks));
        match (fence, marks) {
            (None, None) => return Some(line.to_owned()),
            (None, Some(marks)) => fence = Some(marks),
            (Some(open), Some(marks)) if open == marks => fence = None,
            (Some(_), _) => {}
        }
        None
    });
    lines.collect()
}

/// What stands under one heading.
struct Under {
    entries: Vec<Entry>,
    /// How many of the lines below are read. What stands behind them is no part of the report.
    read: usize,
    lacks_code: bool,
}

fn entries(said: &str, below: &[Option<String>], is_last: bool) -> Under {
    let mut entries: Vec<Entry> = Vec::new();
    if !said.is_empty() {
        entries.push(Entry::new("", said));
    }
    let (mut is_apart, mut has_list, mut lacks_code) = (false, false, false);
    for (read, line) in below.iter().enumerate() {
        let Some(line) = line else {
            lacks_code = true;
            is_apart = true;
            continue;
        };
        let text = line.trim();
        if text.is_empty() || is_rule(text) {
            is_apart = true;
            continue;
        }
        if text.starts_with('#') && text.trim_start_matches('#').starts_with(' ') {
            return Under {
                entries,
                read,
                lacks_code,
            };
        }
        let (mark, words) = list_mark(text);
        let is_indented = line.starts_with([' ', '\t']);
        if !mark.is_empty() {
            has_list = true;
            entries.push(Entry::new(mark, words));
        } else if is_apart && has_list && is_last && !is_indented {
            return Under {
                entries,
                read,
                lacks_code,
            };
        } else if let Some(entry) = entries
            .last_mut()
            .filter(|_| !is_apart || (has_list && is_indented))
        {
            entry.text = format!("{} {}", entry.text, in_one_line(text));
        } else {
            entries.push(Entry::new("", text));
        }
        is_apart = false;
    }
    Under {
        entries,
        read: below.len(),
        lacks_code,
    }
}

impl Entry {
    fn new(mark: &str, text: &str) -> Self {
        let number = mark.trim_end_matches(['.', ')']);
        let is_number = !number.is_empty() && number.bytes().all(|byte| byte.is_ascii_digit());
        Self {
            mark: if is_number {
                format!("{number}. ")
            } else {
                "- ".to_owned()
            },
            text: in_one_line(text),
        }
    }
}

fn is_rule(text: &str) -> bool {
    text.len() >= 3
        && ["-", "*", "_"]
            .iter()
            .any(|mark| text.replace(mark, "").is_empty())
}

/// The mark of a list entry and what stands behind it; no mark for other text.
fn list_mark(text: &str) -> (&str, &str) {
    let Some((mark, words)) = text.split_once(char::is_whitespace) else {
        return ("", text);
    };
    let number = mark.strip_suffix(['.', ')']).unwrap_or_default();
    let is_number = (1..=3).contains(&number.len()) && number.bytes().all(|it| it.is_ascii_digit());
    if is_number || matches!(mark, "-" | "*" | "+" | "•" | "·") {
        (mark, words.trim_start())
    } else {
        ("", text)
    }
}

/// Alone under a heading it says that there is nothing, in the four languages Atlas speaks: an agent
/// translates the word that it was asked to write in English.
fn says_none(text: &str) -> bool {
    const NONE: [&str; 13] = [
        "none",
        "nothing",
        "n/a",
        "없음",
        "없습니다",
        "없어요",
        "해당 없음",
        "なし",
        "特になし",
        "ありません",
        "无",
        "無",
        "没有",
    ];
    let is_around = |letter: char| ".。*_`()-—".contains(letter) || letter.is_whitespace();
    let word = text.trim_matches(is_around).to_lowercase();
    NONE.contains(&word.as_str())
}

fn names_in(text: &str) -> Vec<Named> {
    let mut names = Vec::new();
    let mut rest = text;
    while let Some(at) = rest.find(['`', '[']) {
        let from = rest.get(at..).unwrap_or_default();
        let (name, behind) = if let Some(quoted) = from.strip_prefix('`') {
            let Some((name, behind)) = quoted.split_once('`') else {
                break;
            };
            (file_named(name), behind)
        } else if let Some((name, behind)) = from
            .strip_prefix("[[")
            .and_then(|linked| linked.split_once("]]"))
        {
            (concept_named(name), behind)
        } else {
            (None, from.get(1..).unwrap_or_default())
        };
        names.extend(name.filter(|name| !names.contains(name)));
        rest = behind;
    }
    names
}

/// `domains/orders`: a slug, which never leaves the map's folder.
fn concept_named(name: &str) -> Option<Named> {
    let concept = name.split(['|', '#']).next().unwrap_or_default().trim();
    let is_of_a_slug = |letter: char| letter.is_alphanumeric() || "-_.".contains(letter);
    let is_slug = concept
        .split('/')
        .all(|part| is_open_part(part) && part.chars().all(is_of_a_slug));
    is_slug.then(|| Named::Concept {
        concept: concept.to_owned(),
    })
}

/// Of a path: none that is empty, is hidden, or leads out as `..` does.
fn is_open_part(part: &str) -> bool {
    !part.is_empty() && !part.starts_with('.')
}

/// `src/app.ts`, `app.ts:12`, `./app.ts#L3`; no command, address, call or option, no hidden file, as
/// `.env`, and no path that a shell or the disk would read as another.
fn file_named(name: &str) -> Option<Named> {
    const LONGEST_ENDING: usize = 5;
    let name = name.strip_prefix("./").unwrap_or(name);
    let path = name.split('#').next().unwrap_or_default();
    let is_place = |it: &str| {
        it.starts_with(|first: char| first.is_ascii_digit() || first == 'L')
            && it
                .bytes()
                .all(|it| it.is_ascii_digit() || b"L-:".contains(&it))
    };
    let path = match path.split_once(':') {
        Some((path, place)) if is_place(place) => path,
        _ => path,
    };
    let is_plain = |letter: char| letter.is_alphanumeric() || "/._-+@[]()~".contains(letter);
    let last = path.rsplit('/').next().unwrap_or_default();
    let has_ending = last.rsplit_once('.').is_some_and(|(_, ending)| {
        (1..=LONGEST_ENDING).contains(&ending.len())
            && ending.bytes().all(|it| it.is_ascii_alphanumeric())
            && ending.bytes().any(|it| it.is_ascii_alphabetic())
    });
    let has_folder = path.contains('/');
    let is_in_the_repository =
        !path.starts_with(['~', '-', '@']) && path.split('/').all(is_open_part);
    let is_file = is_in_the_repository && path.chars().all(is_plain) && (has_ending || has_folder);
    is_file.then(|| Named::File {
        path: path.to_owned(),
    })
}

#[cfg(test)]
mod tests;
