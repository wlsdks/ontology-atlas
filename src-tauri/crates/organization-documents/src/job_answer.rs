//! What an agent program answered to a job's request ([`crate::job_request`]). Each line is kept
//! whole or refused whole and nothing in it is repaired, so what the page shows is only what the
//! agent wrote in the shape it was asked for, resting on entries it was given.

use std::collections::{BTreeMap, BTreeSet};

use atlas_contract::wire;
use serde::Deserialize;

use crate::hand_write::HAND_TITLE_MAX_CHARS;
use crate::job_request::JobRun;
use crate::masking::holds_mask;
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
    pub refused_lines: Vec<RefusedLine>,
    /// The rules every result here was made under, by number. Send them back with a result that is
    /// done again, so that Rust can tell which rule is new to it.
    pub rules: Vec<u32>,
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
    /// What the agent thinks may be wrong with following a rule here, or what the case claims that no
    /// rule holds.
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
    /// A blank of the text without its entry, an entry without its blank, a broken mark, a masked
    /// number where a blank belongs, or a blank of the result it started from gone with no rule that
    /// settles it.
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
    settled: Option<Vec<WrittenSettled>>,
    doubt: Option<String>,
}

/// A blank of the result a case started from that holds its value now.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct WrittenSettled {
    name: String,
    /// `None` for the person's note on the case.
    rule: Option<u32>,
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

/// The most characters of a question: the page shows it in a line or two, and it goes on to every
/// later request of the job and into its file.
const QUESTION_MAX_CHARS: usize = 300;

/// The marks people put around words that are quoted.
const QUOTES: [(char, char); 6] = [
    ('"', '"'),
    ('\'', '\''),
    ('\u{201C}', '\u{201D}'),
    ('\u{2018}', '\u{2019}'),
    ('\u{300C}', '\u{300D}'),
    ('\u{300E}', '\u{300F}'),
];

/// `case` without the one pair of marks an agent sometimes puts around all of a case it made up.
fn unquoted(case: &str) -> &str {
    let within = |(open, close): (char, char)| {
        let held = case.strip_prefix(open)?.strip_suffix(close)?;
        (!held.contains([open, close])).then_some(held.trim())
    };
    QUOTES.into_iter().find_map(within).unwrap_or(case)
}

/// `typed` on one line, `None` when nothing in it is seen.
fn shown(typed: Option<&str>) -> Option<String> {
    typed.map(visible_text).filter(|typed| !typed.is_empty())
}

/// The names between `[[` and `]]` in `text`, squashed. Linear in the text.
pub(crate) fn blank_names(text: &str) -> Result<BTreeSet<String>, LineRefusal> {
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
        answer: JobAnswer {
            // A first request is made of the job's sentence, which its file has as rule 1.
            rules: if run.first {
                vec![1]
            } else {
                run.rules.clone()
            },
            ..JobAnswer::default()
        },
        asked: BTreeMap::new(),
    };
    let mut done = BTreeSet::new();
    for line in lines {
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
            Err(reason) => read.answer.refused_lines.push(RefusedLine {
                case: number.filter(|number| *number > 0),
                reason,
            }),
        }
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
        let made_up = shown(written.case.as_deref())
            .map(|case| unquoted(&case).to_string())
            .filter(|case| !case.is_empty());
        if visible_text(&written.text).is_empty() || made_up.is_some() != self.run.first {
            return Err(LineRefusal::Shape);
        }
        if holds_mask(&written.text) {
            return Err(LineRefusal::Blank);
        }
        let used = self.given(written.used.unwrap_or_default())?;
        let mut without_entry = blank_names(&written.text)?;
        self.keeps_blanks(number, &without_entry, written.settled.unwrap_or_default())?;
        let mut blanks = Vec::with_capacity(written.blanks.len());
        let mut questions = Vec::new();
        for blank in written.blanks {
            let name = squash(&blank.name);
            let is_name =
                !visible_text(&name).is_empty() && name.chars().count() <= HAND_TITLE_MAX_CHARS;
            if !is_name || !without_entry.remove(&name) {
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
                    let question = shown(blank.question.as_deref())
                        .filter(|question| question.chars().count() <= QUESTION_MAX_CHARS)
                        .ok_or(LineRefusal::Shape)?;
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

    /// Whether `now` still has every blank the case had, but for those the line says a rule or the
    /// person's note settled.
    fn keeps_blanks(
        &self,
        number: u32,
        now: &BTreeSet<String>,
        settled: Vec<WrittenSettled>,
    ) -> Result<(), LineRefusal> {
        let settled: BTreeSet<String> = settled
            .into_iter()
            .map(|blank| {
                self.given(blank.rule.into_iter().collect())?;
                Ok(fact_name_key(&blank.name))
            })
            .collect::<Result<_, LineRefusal>>()?;
        let now: BTreeSet<String> = now.iter().map(|name| fact_name_key(name)).collect();
        let is_kept = |name: &String| {
            let key = fact_name_key(name);
            now.contains(&key) || settled.contains(&key)
        };
        let held = self.run.held.get(&number);
        if held.is_none_or(|held| held.iter().all(is_kept)) {
            Ok(())
        } else {
            Err(LineRefusal::Blank)
        }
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::cases::read_cases;
    use crate::job_request::{cases_request, first_request};
    use crate::rules_file::RulesFile;

    const JOB: &str = r#"{"id":"m-0","name":"Quotes","stop":null,"instead":null,"needs":null}"#;

    fn first() -> JobRun {
        first_request("Writing quotes", "m").unwrap().run
    }

    /// Three cases of a job whose rules 1 and 3 stand.
    fn given() -> JobRun {
        let entry = |number: u32, more: &str| {
            format!(
                "\n## {number}. A\n\n> yes\n\n- decided by: O\n- typed by: O\n- day: 2026-12-24\n{more}"
            )
        };
        let text = format!(
            "---\ntype: rules\ntitle: Quotes\n---\n{}{}{}",
            entry(1, ""),
            entry(2, ""),
            entry(3, "- replaces: 2\n")
        );
        let job = RulesFile::read(&text).unwrap();
        cases_request(
            &job,
            &read_cases("a\n\nb\n\nc").taken,
            &BTreeMap::new(),
            &[],
            "m",
        )
        .run
    }

    fn reasons(run: &JobRun, lines: &[&str]) -> Vec<(Option<u32>, LineRefusal)> {
        let answer = judge_answer(run, lines.iter().copied());
        answer
            .refused_lines
            .into_iter()
            .map(|refused| (refused.case, refused.reason))
            .collect()
    }

    fn case(number: u32, fields: &str) -> String {
        format!(r#"{{"id":"m-{number}","text":"a","blanks":[],"used":[],"doubt":null{fields}}}"#)
    }

    #[test]
    fn a_line_is_refused_whole_for_each_thing_that_was_not_given() {
        use LineRefusal::{Blank, NotAsked, RuleNotGiven, Shape};
        for (line, reason) in [
            ("", Shape),
            ("```json", Shape),
            ("[]", Shape),
            (r#"{"id":"m-1","text":"cut"#, Shape),
            (r#"{"id":1,"text":"a","blanks":[]}"#, Shape),
            (r#"{"id":"m-1","text":"a"}"#, Shape),
            (r#"{"id":"m-1","text":"a","blanks":[],"sent":true}"#, Shape),
            (r#"{"id":"m-1","text":" ","blanks":[]}"#, Shape),
            (r#"{"id":"m-1","text":null,"blanks":[]}"#, Shape),
            (
                r#"{"id":"m-1","case":"made up","text":"a","blanks":[]}"#,
                Shape,
            ),
            (r#"{"id":"m-1","text":"a","blanks":[],"used":["1"]}"#, Shape),
            (
                r#"{"id":"m-1","text":"[[b]]","blanks":[{"name":"b"}]}"#,
                Shape,
            ),
            (
                r#"{"id":"m-1","text":"[[b]]","blanks":[{"name":"b","end":"later"}]}"#,
                Shape,
            ),
            (
                r#"{"id":"m-1","text":"[[b]]","blanks":[{"name":"b","end":"decide","question":" "}]}"#,
                Shape,
            ),
            (
                r#"{"id":"m-1","text":"[[b]]","blanks":[{"name":"b","end":"decide","question":"q","disagree":[1]}]}"#,
                Shape,
            ),
            (
                r#"{"id":"m-1","text":"[[b]]","blanks":[{"name":"b","end":"decide","question":"q","disagree":[1,1]}]}"#,
                Shape,
            ),
            (
                r#"{"id":"m-1","text":"[[b]]","blanks":[{"name":"b","end":"fill","disagree":[1,3]}]}"#,
                Shape,
            ),
            (
                r#"{"id":"m-1","text":"[[b]]","blanks":[{"name":"b","end":"decide","question":"q","disagree":[1,2]}]}"#,
                RuleNotGiven,
            ),
            (
                r#"{"id":"m-1","text":"a","blanks":[],"used":[2]}"#,
                RuleNotGiven,
            ),
            (
                r#"{"id":"m-1","text":"a","blanks":[],"used":[0]}"#,
                RuleNotGiven,
            ),
            (r#"{"id":"m-1","text":"[[b]]","blanks":[]}"#, Blank),
            (r#"{"id":"m-1","text":"[[b","blanks":[]}"#, Blank),
            (r#"{"id":"m-1","text":"b]]","blanks":[]}"#, Blank),
            (
                r#"{"id":"m-1","text":"[[b]] ]]","blanks":[{"name":"b","end":"fill"}]}"#,
                Blank,
            ),
            (
                r#"{"id":"m-1","text":"[[a [[b]]","blanks":[{"name":"b","end":"fill"}]}"#,
                Blank,
            ),
            (
                r#"{"id":"m-1","text":"a","blanks":[{"name":"b","end":"fill"}]}"#,
                Blank,
            ),
            (r#"{"id":"m-4","text":"a","blanks":[]}"#, NotAsked),
            (r#"{"id":"m-01","text":"a","blanks":[]}"#, NotAsked),
            (r#"{"id":"m-0","text":"a","blanks":[]}"#, NotAsked),
            (r#"{"id":"n-1","text":"a","blanks":[]}"#, NotAsked),
            (r#"{"id":"1","text":"a","blanks":[]}"#, NotAsked),
        ] {
            let refused = reasons(&given(), &[line]);
            assert_eq!(refused.len(), 1, "{line}");
            assert_eq!(refused[0].1, reason, "{line}");
        }
    }

    #[test]
    fn a_refused_line_does_no_case_and_a_kept_one_is_the_only_one() {
        let bad = case(1, r#","more":1"#);
        let good = case(1, "");
        let lines = [&*bad, &good, &good];
        assert_eq!(
            reasons(&given(), &lines),
            [
                (Some(1), LineRefusal::Shape),
                (Some(1), LineRefusal::AlreadyAnswered)
            ]
        );
        assert!(judge_answer(&given(), [&*bad]).cases.is_empty());
        assert_eq!(judge_answer(&given(), lines).cases.len(), 1);
    }

    #[test]
    fn one_question_serves_every_case_that_has_its_blank() {
        let waits = |number: u32, name: &str, disagree: &str| {
            format!(
                r#"{{"id":"m-{number}","text":"[[{name}]] on [[Day]]","blanks":[{{"name":"{name}","end":"decide","question":"Is tax in it?","disagree":[{disagree}]}},{{"name":"Day","end":"fill","question":null}}],"used":[3,1,3],"doubt":" "}}"#
            )
        };
        let lines = [waits(2, "Tax", ""), waits(1, "tax", "3,1"), case(3, "")];
        let answer = judge_answer(&given(), lines.iter().map(String::as_str));
        assert_eq!(
            answer.questions,
            [JobQuestion {
                about: "Tax".into(),
                question: "Is tax in it?".into(),
                cases: vec![2, 1],
                disagree: vec![1, 3],
            }]
        );
        assert_eq!(answer.cases[0].used, [1, 3]);
        assert_eq!(answer.cases[0].doubt, None);
        assert!(answer.refused_lines.is_empty());
    }

    #[test]
    fn a_blank_s_name_and_question_are_as_long_as_the_file_and_the_page_take() {
        let asks = |name: usize, question: usize| {
            let (name, question) = ("n".repeat(name), "q".repeat(question));
            format!(
                r#"{{"id":"m-1","text":"[[{name}]]","blanks":[{{"name":"{name}","end":"decide","question":"{question}"}}]}}"#
            )
        };
        for (name, question, refused) in [
            (HAND_TITLE_MAX_CHARS, 300, None),
            (HAND_TITLE_MAX_CHARS + 1, 300, Some(LineRefusal::Blank)),
            (HAND_TITLE_MAX_CHARS, 301, Some(LineRefusal::Shape)),
        ] {
            let refusals = reasons(&given(), &[&*asks(name, question)]);
            let expected: Vec<_> = refused
                .map(|reason| (Some(1), reason))
                .into_iter()
                .collect();
            assert_eq!(refusals, expected);
        }
    }

    #[test]
    fn a_made_up_case_loses_one_pair_of_marks_around_all_of_it() {
        for (written, shown) in [
            ("\u{201C}Two wheels, please\u{201D}", "Two wheels, please"),
            ("\\\"Two wheels\\\"", "Two wheels"),
            ("'Two wheels'", "Two wheels"),
            ("\u{2018}Two wheels\u{2019}", "Two wheels"),
            ("\u{300C}Two wheels\u{300D}", "Two wheels"),
            (
                "\u{300E}\u{300C}Two\u{300D} wheels\u{300E}",
                "\u{300E}\u{300C}Two\u{300D} wheels\u{300E}",
            ),
            (
                "\u{300E}\u{300C}Two wheels\u{300D}\u{300F}",
                "\u{300C}Two wheels\u{300D}",
            ),
            (
                "\u{201C}Two\u{201D} or \u{201C}three\u{201D}",
                "\u{201C}Two\u{201D} or \u{201C}three\u{201D}",
            ),
            ("'Two' wheels", "'Two' wheels"),
        ] {
            let line = format!(r#"{{"id":"m-1","case":"{written}","text":"a","blanks":[]}}"#);
            let answer = judge_answer(&first(), [JOB, &*line]);
            assert_eq!(answer.cases[0].made_up.as_deref(), Some(shown));
        }
        let empty = r#"{"id":"m-1","case":"\"\"","text":"a","blanks":[]}"#;
        assert_eq!(
            reasons(&first(), &[JOB, empty]),
            [(Some(1), LineRefusal::Shape)]
        );
    }

    #[test]
    fn a_first_answer_says_what_the_job_is_before_any_case_counts() {
        let made_up = r#"{"id":"m-1","case":"200 cards","text":"15,000","blanks":[],"doubt":null}"#;
        let bare = r#"{"id":"m-2","text":"15,000","blanks":[],"doubt":null}"#;
        assert_eq!(
            reasons(&first(), &[made_up, JOB, made_up, bare, JOB]),
            [
                (Some(1), LineRefusal::OutOfPlace),
                (Some(2), LineRefusal::Shape),
                (None, LineRefusal::AlreadyAnswered),
            ]
        );
        let answer = judge_answer(&first(), [JOB, made_up]);
        assert_eq!(answer.cases[0].made_up.as_deref(), Some("200 cards"));
        assert_eq!(
            reasons(&first(), &[&JOB.replace("Quotes", " ")]),
            [(None, LineRefusal::Shape)]
        );
        for (word, ended) in [("stop", "It picks people."), ("needs", "A photo")] {
            let line = JOB.replace(
                &format!(r#""{word}":null"#),
                &format!(r#""{word}":"{ended}""#),
            );
            let answer = judge_answer(&first(), [&*line, made_up]);
            assert!(answer.cases.is_empty(), "{word}");
            assert_eq!(answer.refused_lines[0].reason, LineRefusal::OutOfPlace);
            let job = answer.job.unwrap();
            let told = job.stop.map(|stop| stop.why).or(job.needs);
            assert_eq!(told.as_deref(), Some(ended));
        }
    }
}
