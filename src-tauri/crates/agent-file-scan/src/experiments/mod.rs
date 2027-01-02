//! Experiment records: the `experiment-record/v1` files in a repository's `docs/experiments`
//! (`docs/contracts/experiment-records.md`), read into the list Harness › Experiments draws.
//! Only a file that declares `doc_type: experiment` sends anything; nothing here writes.

mod record;
#[cfg(test)]
mod tests;

use std::collections::{BTreeMap, BTreeSet};

use serde::Serialize;

use crate::read_scope::is_denied_name;
use record::{Outcome, head_declares_a_record, read_record};

/// The one folder records are read from, at the repository's root.
pub const EXPERIMENTS_FOLDER: &str = "docs/experiments";
/// A record larger than this is named, not read. The longest post written so far is about 6 KiB.
pub const RECORD_MAX_BYTES: u64 = 256 * 1024;
/// The greatest names a reading keeps; names start with their date, so these are the newest.
pub const RECORDS_READ_MAX: usize = 2_000;
/// How much of a file over [`RECORD_MAX_BYTES`] is read to see whether its info block declares it.
pub const TOO_LARGE_HEAD_BYTES: usize = 64 * 1024;

/// Whether a name in `docs/experiments` may be a record: a Markdown file other than the folder's
/// `README.md`, with no dot or secret name. O(name).
pub fn is_candidate_name(name: &str) -> bool {
    name.len() > 3
        && name.ends_with(".md")
        && !name.starts_with('.')
        && !name.contains(['/', '\\', '\0'])
        && !name.eq_ignore_ascii_case("README.md")
        && !is_denied_name(name)
}

/// What a reading could get of one candidate file.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum CandidateText {
    /// The whole file, at most [`RECORD_MAX_BYTES`].
    Text(String),
    /// Its first [`TOO_LARGE_HEAD_BYTES`]; the rest is never read.
    TooLarge { head: String },
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Candidate {
    pub name: String,
    pub text: CandidateText,
}

/// A record's verdict as its file writes it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Verdict {
    Adopted,
    Rejected,
    Inconclusive,
    Fixed,
    /// No `verdict` key.
    None,
    /// A value the format does not name, as written.
    Unknown {
        value: String,
    },
}

/// One entry of a record's `metrics`, as its line writes it. `number` is false for text, a list or
/// a map: the record still shows, and only this row says so.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Metric {
    pub name: String,
    pub written: String,
    pub number: bool,
}

/// A record's own `Follow-up (YYYY-MM-DD): …` line, quoted whole, and the record file it names.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct FollowUp {
    pub date: String,
    pub line: String,
    pub target: Option<String>,
}

/// One record in the list: its fields, never its text.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct ExperimentRecord {
    /// Its file name in `docs/experiments`.
    pub file: String,
    pub title: String,
    /// `YYYY-MM-DD`: its `date`, or else its file name's prefix.
    pub date: String,
    pub verdict: Verdict,
    pub subjects: Vec<String>,
    pub metrics: Vec<Metric>,
    pub links: Vec<String>,
    /// The date of its last own Follow-up line; only such a line marks a record.
    pub followed_up: Option<String>,
    /// Other records its links or body name, by file name. Claims no change of result.
    pub cites: Vec<String>,
    pub cited_by: Vec<String>,
}

/// Why a declared record was not read.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub enum NotReadReason {
    Unparsed,
    NoDate,
    NewerFormat,
    TooLarge,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct RecordNotRead {
    pub file: String,
    pub reason: NotReadReason,
    /// The `experiment_schema` value of a newer format.
    pub value: Option<String>,
}

/// The list Harness › Experiments draws: records newest first (date, then file name, both
/// descending), the declared files not read, how many candidates past the newest
/// [`RECORDS_READ_MAX`] were not read at all, and how many are only in the cloud. Those last two are
/// counts alone: no text says that one of them is a record.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct ExperimentRecords {
    pub records: Vec<ExperimentRecord>,
    pub not_read: Vec<RecordNotRead>,
    pub more_not_read: usize,
    pub in_the_cloud: usize,
}

/// One selected record's whole text, with its Follow-up lines read from it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct ExperimentText {
    pub file: String,
    pub text: String,
    pub bytes: u64,
    pub follow_ups: Vec<FollowUp>,
}

/// The list from what a reading got of each candidate, newest name first. Each candidate is read
/// and parsed in turn and its text dropped before the next is read, so the peak holds one text.
/// O(the candidates' bytes).
pub fn project_records(
    candidates: impl IntoIterator<Item = Candidate>,
    more_not_read: usize,
) -> ExperimentRecords {
    let mut parsed = Vec::new();
    let mut not_read = Vec::new();
    for Candidate { name, text } in candidates {
        let read = match text {
            CandidateText::Text(text) => read_record(&name, &text),
            CandidateText::TooLarge { head } if head_declares_a_record(&head) => Outcome::NotRead {
                reason: NotReadReason::TooLarge,
                value: None,
            },
            CandidateText::TooLarge { .. } => Outcome::Undeclared,
        };
        match read {
            Outcome::Undeclared => {}
            Outcome::NotRead { reason, value } => not_read.push(RecordNotRead {
                file: name,
                reason,
                value,
            }),
            Outcome::Record(fields) => parsed.push((name, *fields)),
        }
    }

    let names: BTreeSet<&str> = parsed.iter().map(|(name, _)| name.as_str()).collect();
    let mut cites: BTreeMap<&str, BTreeSet<&str>> = BTreeMap::new();
    let mut cited_by: BTreeMap<&str, BTreeSet<&str>> = BTreeMap::new();
    for (name, fields) in &parsed {
        let linked = fields
            .links
            .iter()
            .filter_map(|link| record::file_name_of(link));
        for named in linked.chain(fields.named_files.iter().cloned()) {
            let Some(&other) = names.get(named.as_str()) else {
                continue;
            };
            if other != name.as_str() {
                cites.entry(name.as_str()).or_default().insert(other);
                cited_by.entry(other).or_default().insert(name.as_str());
            }
        }
    }
    let listed = |of: &BTreeMap<&str, BTreeSet<&str>>, name: &str| -> Vec<String> {
        of.get(name)
            .map_or_default(|set| set.iter().map(|other| (*other).to_string()).collect())
    };
    let mut records: Vec<ExperimentRecord> = parsed
        .iter()
        .map(|(name, fields)| ExperimentRecord {
            file: name.clone(),
            title: fields.title.clone(),
            date: fields.date.clone(),
            verdict: fields.verdict.clone(),
            subjects: fields.subjects.clone(),
            metrics: fields.metrics.clone(),
            links: fields.links.clone(),
            followed_up: fields.follow_ups.last().map(|line| line.date.clone()),
            cites: listed(&cites, name),
            cited_by: listed(&cited_by, name),
        })
        .collect();
    records.sort_by(|a, b| b.date.cmp(&a.date).then_with(|| b.file.cmp(&a.file)));
    not_read.sort_by(|a, b| b.file.cmp(&a.file));
    ExperimentRecords {
        records,
        not_read,
        more_not_read,
        in_the_cloud: 0,
    }
}

/// The selected record's text, or `None` when the file is not a record that reads: an undeclared
/// file's text never leaves. O(the text).
pub fn record_text(file: &str, text: String, bytes: u64) -> Option<ExperimentText> {
    let Outcome::Record(fields) = read_record(file, &text) else {
        return None;
    };
    Some(ExperimentText {
        file: file.to_string(),
        text,
        bytes,
        follow_ups: fields.follow_ups,
    })
}
