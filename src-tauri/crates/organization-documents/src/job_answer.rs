//! What an agent program answered to a job's request ([`crate::job_request`]). Each line is kept
//! whole or refused whole and nothing in it is repaired, so what the page shows is only what the
//! agent wrote in the shape it was asked for, resting on entries it was given.

use std::collections::{BTreeMap, BTreeSet};

use atlas_contract::{Count, wire};
use serde::Deserialize;

use crate::hand_write::HAND_TITLE_MAX_CHARS;
use crate::job_request::JobRun;
use crate::shape::{fact_name_key, visible_text};
use crate::source_text::squash;

/// What is known of a run from the lines that came so far.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct JobAnswer {
    /// What a first request answers about the job; `null` until that line came, and for a request
    /// that does cases.
    pub job: Option<AboutJob>,
    /// The cases done, in the order they came.
    pub cases: Vec<CaseResult>,
    /// Each thing to decide once, in the order they came up.
    pub questions: Vec<JobQuestion>,
    /// Lines that count for nothing.
    pub refused: Vec<RefusedLine>,
    /// The numbers of the cases that no line did yet. None once the job is stopped or needs more
    /// than text.
    pub missing: Vec<u32>,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AboutJob {
    pub name: String,
    /// Why it is not done at all.
    pub stop: Option<JobStop>,
    /// What it cannot be done without, such as a file.
    pub needs: Option<String>,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct JobStop {
    pub why: String,
    /// What can be done in its place, when the agent said.
    pub instead: Option<String>,
}

/// One case, done.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CaseResult {
    pub number: u32,
    /// The case itself, when it was made up.
    pub made_up: Option<String>,
    /// The result, each blank in it written `[[name]]`.
    pub text: String,
    pub blanks: Vec<ResultBlank>,
    /// The numbers of the entries it rests on.
    pub used: Vec<u32>,
    /// What the agent thinks may be wrong with following a rule here.
    pub doubt: Option<String>,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ResultBlank {
    pub name: String,
    pub end: BlankEnd,
}

/// Who fills a blank.
#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BlankEnd {
    /// The person's answer to its question, once for every case.
    Decide,
    /// The person, each time.
    Fill,
}

/// One question about the job.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct JobQuestion {
    /// The name of the blank it settles.
    pub about: String,
    pub question: String,
    /// The cases that wait for it.
    pub cases: Vec<u32>,
    /// Entries that say different things about it.
    pub disagree: Vec<u32>,
}

/// A line that was not kept.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RefusedLine {
    /// Its place in the answer, from 1.
    pub line: Count,
    /// The case it names, when that is one asked for.
    pub case: Option<u32>,
    pub reason: LineRefusal,
}

/// Why a line was refused.
#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LineRefusal {
    /// Not one JSON object of the shape asked for.
    Shape,
    /// Its id is of no case of this request.
    NotAsked,
    AlreadyAnswered,
    /// A case before the line about the job, or after one that ends the answer.
    OutOfPlace,
    /// It names an entry that was not sent.
    RuleNotGiven,
    /// A blank of the text without its entry, an entry without its blank, or a broken mark.
    Blank,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct WrittenJob {
    #[serde(rename = "id")]
    _id: String,
    name: String,
    stop: Option<String>,
    instead: Option<String>,
    needs: Option<String>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct WrittenCase {
    #[serde(rename = "id")]
    _id: String,
    case: Option<String>,
    text: String,
    blanks: Vec<WrittenBlank>,
    used: Option<Vec<u32>>,
    doubt: Option<String>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct WrittenBlank {
    name: String,
    end: WrittenEnd,
    question: Option<String>,
    disagree: Option<Vec<u32>>,
}

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
enum WrittenEnd {
    Decide,
    Fill,
}

/// Only the id of a line, for one whose shape is wrong.
#[derive(Deserialize)]
struct Named {
    id: String,
}

/// `typed` on one line, `None` when nothing in it is seen.
fn shown(typed: Option<&str>) -> Option<String> {
    typed.map(visible_text).filter(|typed| !typed.is_empty())
}

/// The names between `[[` and `]]` in `text`, squashed. Linear in the text.
fn blank_names(text: &str) -> Result<BTreeSet<String>, LineRefusal> {
    let mut names = BTreeSet::new();
    let mut pieces = text.split("[[");
    if pieces.next().is_some_and(|before| before.contains("]]")) {
        return Err(LineRefusal::Blank);
    }
    for piece in pieces {
        let (name, after) = piece.split_once("]]").ok_or(LineRefusal::Blank)?;
        if after.contains("]]") {
            return Err(LineRefusal::Blank);
        }
        names.insert(squash(name));
    }
    Ok(names)
}

/// Reads every line an answer to `run` has so far, in the order they came. The same lines always
/// read the same, so a page can ask again with one line more.
pub fn judge_answer<'a>(run: &JobRun, lines: impl IntoIterator<Item = &'a str>) -> JobAnswer {
    let mut read = Reading {
        run,
        rules: run.rules.iter().copied().collect(),
        answer: JobAnswer::default(),
        asked: BTreeMap::new(),
    };
    let mut done = BTreeSet::new();
    for (line, at) in lines.into_iter().zip(1..) {
        let number = read.number_of(line);
        let kept = match number {
            None => Err(match serde_json::from_str::<Named>(line) {
                Ok(_) => LineRefusal::NotAsked,
                Err(_) => LineRefusal::Shape,
            }),
            Some(number) if done.contains(&number) => Err(LineRefusal::AlreadyAnswered),
            Some(0) => read.job(line),
            Some(number) => read.case(number, line),
        };
        match kept {
            Ok(()) => done.extend(number),
            Err(reason) => read.answer.refused.push(RefusedLine {
                line: Count::of(at),
                case: number.filter(|number| *number > 0),
                reason,
            }),
        }
    }
    let ended = read.answer.job.as_ref().is_some_and(AboutJob::ends);
    if !ended {
        read.answer.missing = run
            .cases
            .iter()
            .copied()
            .filter(|number| !done.contains(number))
            .collect();
    }
    read.answer
}

impl AboutJob {
    /// Whether no case is done.
    fn ends(&self) -> bool {
        self.stop.is_some() || self.needs.is_some()
    }
}

struct Reading<'a> {
    run: &'a JobRun,
    rules: BTreeSet<u32>,
    answer: JobAnswer,
    /// Where each question is in the answer, by its blank's name as names are compared.
    asked: BTreeMap<String, usize>,
}

impl Reading<'_> {
    /// The number `line` answers: a case of this request, or 0 for the job itself.
    fn number_of(&self, line: &str) -> Option<u32> {
        let named: Named = serde_json::from_str(line).ok()?;
        let digits = named.id.strip_prefix(&*self.run.mark)?.strip_prefix('-')?;
        let number: u32 = digits.parse().ok()?;
        let is_asked = self.run.cases.contains(&number) || (number == 0 && self.run.first);
        (number.to_string() == digits && is_asked).then_some(number)
    }

    fn job(&mut self, line: &str) -> Result<(), LineRefusal> {
        let written: WrittenJob = serde_json::from_str(line).map_err(|_| LineRefusal::Shape)?;
        let name = visible_text(&written.name);
        if !(1..=HAND_TITLE_MAX_CHARS).contains(&name.chars().count()) {
            return Err(LineRefusal::Shape);
        }
        self.answer.job = Some(AboutJob {
            name,
            stop: shown(written.stop.as_deref()).map(|why| JobStop {
                why,
                instead: shown(written.instead.as_deref()),
            }),
            needs: shown(written.needs.as_deref()),
        });
        Ok(())
    }

    fn case(&mut self, number: u32, line: &str) -> Result<(), LineRefusal> {
        if self.run.first && self.answer.job.as_ref().is_none_or(AboutJob::ends) {
            return Err(LineRefusal::OutOfPlace);
        }
        let written: WrittenCase = serde_json::from_str(line).map_err(|_| LineRefusal::Shape)?;
        let made_up = shown(written.case.as_deref());
        if visible_text(&written.text).is_empty() || made_up.is_some() != self.run.first {
            return Err(LineRefusal::Shape);
        }
        let used = self.given(written.used.unwrap_or_default())?;
        let mut without_entry = blank_names(&written.text)?;
        let mut blanks = Vec::with_capacity(written.blanks.len());
        let mut questions = Vec::new();
        for blank in written.blanks {
            let name = squash(&blank.name);
            if visible_text(&name).is_empty() || !without_entry.remove(&name) {
                return Err(LineRefusal::Blank);
            }
            let disagree = self.given(blank.disagree.unwrap_or_default())?;
            // One entry cannot disagree with itself, and a blank filled each time settles nothing.
            let is_told = matches!(blank.end, WrittenEnd::Decide) && disagree.len() > 1;
            if !disagree.is_empty() && !is_told {
                return Err(LineRefusal::Shape);
            }
            let end = match blank.end {
                WrittenEnd::Fill => BlankEnd::Fill,
                WrittenEnd::Decide => {
                    let question = shown(blank.question.as_deref()).ok_or(LineRefusal::Shape)?;
                    questions.push((name.clone(), question, disagree));
                    BlankEnd::Decide
                }
            };
            blanks.push(ResultBlank { name, end });
        }
        if !without_entry.is_empty() {
            return Err(LineRefusal::Blank);
        }
        for (name, question, disagree) in questions {
            self.ask(number, name, question, disagree);
        }
        self.answer.cases.push(CaseResult {
            number,
            made_up,
            text: written.text,
            blanks,
            used,
            doubt: shown(written.doubt.as_deref()),
        });
        Ok(())
    }

    /// `numbers` in order, each once; refused when one is of no entry that was sent.
    fn given(&self, numbers: Vec<u32>) -> Result<Vec<u32>, LineRefusal> {
        let numbers: BTreeSet<u32> = numbers.into_iter().collect();
        if numbers.is_subset(&self.rules) {
            Ok(numbers.into_iter().collect())
        } else {
            Err(LineRefusal::RuleNotGiven)
        }
    }

    /// One question serves every case that has a blank of its name.
    fn ask(&mut self, case: u32, about: String, question: String, disagree: Vec<u32>) {
        let questions = &mut self.answer.questions;
        let at = *self
            .asked
            .entry(fact_name_key(&about))
            .or_insert(questions.len());
        if let Some(held) = questions.get_mut(at) {
            if !held.cases.contains(&case) {
                held.cases.push(case);
            }
            held.disagree.extend(disagree);
            held.disagree.sort_unstable();
            held.disagree.dedup();
        } else {
            questions.push(JobQuestion {
                about,
                question,
                cases: vec![case],
                disagree,
            });
        }
    }
}
