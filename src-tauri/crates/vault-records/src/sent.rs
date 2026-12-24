//! `llm-audit.jsonl`: what left the computer for a model, one line for each request. The app writes a
//! request's line before it sends and its outcome after (`src-tauri/src/llm_audit.rs`).

use std::collections::{HashSet, VecDeque};
use std::io::{self, Read};

use atlas_contract::{Count, Moment, wire};
use confined_files::{FormatStanding, number_standing};
use serde::Deserialize;
use serde_json::Value;

use crate::log::{LogLine, Pass, each_line, fields_of};

pub const SENT_LOG: &str = "llm-audit.jsonl";
/// As many requests as the list shows.
pub const ROWS_SHOWN: usize = 5;
/// The `v` this build's app writes.
const FORMAT: u32 = 1;
/// The longest name the app sends (`MAX_NAME_BYTES` of its agent turn).
const NAME_MAX_BYTES: usize = 4 * 1024;

/// The requests of one vault's log; by default, those of a vault that sent nothing. The counts are of
/// the whole file, not of the rows alone.
#[wire(output)]
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct SentLog {
    /// The last ones, the newest at the end.
    pub rows: Vec<SentRow>,
    /// Every request; a run of many counts once, also when only its end is in the file.
    pub total: Count,
    /// Lines a newer Atlas wrote. They are in no other number here.
    pub newer: Count,
    /// Lines that do not read. They are in no other number here.
    pub damaged: Count,
}

/// One request, or one run of them.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SentRow {
    pub sent_at: Moment,
    /// The host, or the provider's name on a line from before hosts were written.
    pub to: String,
    pub purpose: SentPurpose,
    pub what: SentWhat,
    pub ended: SentEnded,
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SentPurpose {
    /// A check of a key or an address.
    Verify,
    /// A question, and every purpose this build does not know.
    Ask,
    Judgment,
    EmbedBuild,
    EmbedQuery,
    ModelDownload,
}

/// What left.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SentWhat {
    /// Characters of the vault.
    Vault { chars: Count },
    /// Passages of the vault: those sent once the run closed, those planned before.
    Passages { passages: Count, chars: Count },
    /// Characters of the person's own question.
    Question { chars: Count },
    /// Characters the person pasted.
    Pasted { chars: Count },
    /// A model's name and nothing else.
    Download { model: String },
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SentEnded {
    Ok,
    Denied,
    Error,
    /// A run without its closing line: it is under way, or was cut off.
    Open,
    /// The line says nothing of how it ended.
    Unknown,
}

/// How the file ended.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LastLine {
    Whole,
    /// Cut mid-line: a write is under way, or was cut off. Counted as damaged.
    Cut,
}

impl SentLog {
    /// Reads a whole log and keeps the last `most` rows. O(bytes) time, O(`most` + longest line + the
    /// ids of the runs left open) memory; an answer holds at most two names of [`NAME_MAX_BYTES`] for each row.
    pub fn read(
        from: impl Read,
        most: usize,
        is_out_of_time: impl FnMut() -> bool,
    ) -> io::Result<Pass<(Self, LastLine)>> {
        let mut requests = Requests {
            kept: VecDeque::with_capacity(most),
            most,
            open: HashSet::new(),
            total: 0,
        };
        let (mut newer, mut damaged) = (0_u64, 0_u64);
        let mut last_line = LastLine::Whole;
        let pass = each_line(from, is_out_of_time, |line| {
            let read = match line {
                LogLine::Whole(line) => parse(line),
                LogLine::TooLong => Parsed::Damaged,
                LogLine::Unended(line) => {
                    let read = parse(line);
                    if matches!(read, Parsed::Damaged) {
                        last_line = LastLine::Cut;
                    }
                    read
                }
            };
            match read {
                Parsed::Request(row, run) => requests.push(row, run),
                Parsed::Newer => newer += 1,
                Parsed::Damaged => damaged += 1,
            }
        })?;
        Ok(match pass {
            Pass::OutOfTime => Pass::OutOfTime,
            Pass::ToTheEnd(()) => Pass::ToTheEnd((
                Self {
                    rows: requests.kept.into_iter().map(|(row, _)| row).collect(),
                    total: Count::of(requests.total),
                    newer: Count::of(newer),
                    damaged: Count::of(damaged),
                },
                last_line,
            )),
        })
    }
}

/// The requests a pass has met.
struct Requests {
    /// The last rows, each with the run it opened.
    kept: VecDeque<(SentRow, Option<String>)>,
    most: usize,
    /// The runs without an end so far, in the whole file.
    open: HashSet<String>,
    total: u64,
}

impl Requests {
    /// A run's end takes its start's place: the end says what was sent and how it ended. An end
    /// without a start is a request like any other.
    fn push(&mut self, row: SentRow, run: Option<Run>) {
        let mut is_counted = false;
        let opened = match run {
            Some(Run::Opens(id)) => {
                self.open.insert(id.clone());
                Some(id)
            }
            Some(Run::Closes(id)) => {
                is_counted = self.open.remove(&id);
                self.kept.retain(|(_, opened)| opened.as_ref() != Some(&id));
                None
            }
            None => None,
        };
        self.total += u64::from(!is_counted);
        self.kept.push_back((row, opened));
        if self.kept.len() > self.most {
            self.kept.pop_front();
        }
    }
}

enum Parsed {
    Request(SentRow, Option<Run>),
    Newer,
    Damaged,
}

/// Which end of a run of many requests a line is, by the run's id.
enum Run {
    Opens(String),
    Closes(String),
}

/// The fields of a line that a row is made of, whatever each holds.
#[derive(Deserialize, Default)]
#[serde(default)]
struct Line {
    v: Option<Value>,
    at: Value,
    provider: Value,
    host: Value,
    model: Value,
    purpose: Value,
    scope: Value,
    embed: Value,
    download: Value,
    outcome: Value,
}

fn parse(line: &[u8]) -> Parsed {
    let Some(line) = fields_of::<Line>(line) else {
        return Parsed::Damaged;
    };
    match number_standing(line.v.as_ref(), FORMAT) {
        FormatStanding::Own => {
            request(&line).map_or(Parsed::Damaged, |(row, run)| Parsed::Request(row, run))
        }
        FormatStanding::Newer => Parsed::Newer,
        FormatStanding::Absent | FormatStanding::Older | FormatStanding::NotANumber => {
            Parsed::Damaged
        }
    }
}

fn request(line: &Line) -> Option<(SentRow, Option<Run>)> {
    let provider = line.provider.as_str()?;
    let to = line
        .host
        .as_str()
        .filter(|host| !host.is_empty())
        .unwrap_or(provider);
    let purpose = match line.purpose.as_str().unwrap_or_default() {
        "verify" => SentPurpose::Verify,
        "judgment" => SentPurpose::Judgment,
        "embed-build" => SentPurpose::EmbedBuild,
        "embed-query" => SentPurpose::EmbedQuery,
        "model-download" => SentPurpose::ModelDownload,
        _ => SentPurpose::Ask,
    };
    let embed = run_of(&line.embed);
    let download = run_of(&line.download);
    let what = if let Some(run) = &embed {
        let (passages, chars) = match run {
            Run::Opens(_) => ("passagesPlanned", "charsPlanned"),
            Run::Closes(_) => ("passagesSent", "charsSent"),
        };
        SentWhat::Passages {
            passages: count(&line.embed, passages)?,
            chars: count(&line.embed, chars)?,
        }
    } else if download.is_some() || purpose == SentPurpose::ModelDownload {
        SentWhat::Download {
            model: line.model.as_str()?.to_string(),
        }
    } else {
        match purpose {
            SentPurpose::EmbedQuery => SentWhat::Question {
                chars: count(&line.scope, "promptChars")?,
            },
            SentPurpose::Judgment => SentWhat::Pasted {
                chars: count(&line.scope, "promptChars")?,
            },
            _ => SentWhat::Vault {
                chars: count(&line.scope, "vaultChars")?,
            },
        }
    };
    let run = embed.or(download);
    let ended = match line.outcome.as_str() {
        Some("ok") => SentEnded::Ok,
        Some("denied") => SentEnded::Denied,
        Some("error") => SentEnded::Error,
        _ if matches!(run, Some(Run::Opens(_))) => SentEnded::Open,
        _ => SentEnded::Unknown,
    };
    let is_within_names = to.len() <= NAME_MAX_BYTES
        && !matches!(&what, SentWhat::Download { model } if model.len() > NAME_MAX_BYTES);
    let row = SentRow {
        sent_at: line.at.as_str().and_then(Moment::parse)?,
        to: to.to_string(),
        purpose,
        what,
        ended,
    };
    is_within_names.then_some((row, run))
}

fn run_of(run: &Value) -> Option<Run> {
    let id = run.get("run")?.as_str()?.to_string();
    match run.get("phase")?.as_str()? {
        "start" => Some(Run::Opens(id)),
        "close" => Some(Run::Closes(id)),
        _ => None,
    }
}

/// Every build wrote every amount a row says, so one that is missing is not zero but damage.
fn count(of: &Value, name: &str) -> Option<Count> {
    of.get(name)?.as_u64().map(Count::of)
}

#[cfg(test)]
mod tests;
