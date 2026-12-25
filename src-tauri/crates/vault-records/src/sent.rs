//! `llm-audit.jsonl`: what left the computer for a model. The app writes a request's line before it
//! sends, and when the request ends one more line that names it (`model-calls`' `llm_audit.rs`). Builds
//! up to 2.17.13 wrote the outcome into the request's own line, and those lines read as they did.

use std::collections::{HashMap, VecDeque};
use std::hash::{BuildHasher, RandomState};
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
    /// Every request that left, also one of which only the end is in the file; a run of many counts
    /// once.
    pub total: Count,
    /// Lines a newer Atlas wrote. They are in no other number here.
    pub newer: Count,
    /// Lines that do not read. They are in no other number here.
    pub damaged: Count,
}

/// One request, or one run of them. A request whose own line is gone is told by its end.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SentRow {
    /// When it was sent, or ended when only its end is in the file.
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
    /// The request's own line is gone, and its end does not say it.
    Unknown,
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
    /// The request's own line is gone, and its end does not say it.
    Unknown,
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SentEnded {
    Ok,
    Denied,
    Error,
    /// The app refused it after its line was written: nothing left.
    NotSent,
    /// A run without its closing line: it is under way, or was cut off.
    Open,
    /// No line says how it ended.
    Unknown,
}

impl SentEnded {
    /// Whether anything can have left, so that the request counts as a transfer.
    fn has_left(self) -> bool {
        match self {
            Self::NotSent => false,
            Self::Ok | Self::Denied | Self::Error | Self::Open | Self::Unknown => true,
        }
    }
}

/// How the file ended.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LastLine {
    Whole,
    /// Cut mid-line: a write is under way, or was cut off. Counted as damaged.
    Cut,
}

impl SentLog {
    /// Reads a whole log and keeps the last `most` rows. O(bytes) time, O(`most` + longest line)
    /// memory and a few bytes for each request that has an id; an answer holds at most two names of [`NAME_MAX_BYTES`] for each row.
    pub fn read(
        from: impl Read,
        most: usize,
        is_out_of_time: impl FnMut() -> bool,
    ) -> io::Result<Pass<(Self, LastLine)>> {
        let mut requests = Requests {
            kept: VecDeque::with_capacity(most),
            most,
            standing: HashMap::new(),
            hasher: RandomState::new(),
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
                Parsed::Request(row, link) => requests.push(row, link),
                Parsed::End(end) => damaged += u64::from(!requests.end(end)),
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
    /// The last rows, each with the key of the request or run it began.
    kept: VecDeque<(SentRow, Option<u64>)>,
    most: usize,
    /// Every request and run with an id, in the whole file, by the hash of the id.
    standing: HashMap<u64, Standing>,
    hasher: RandomState,
    total: u64,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Standing {
    Begun,
    Ended,
    /// Only the end is above.
    EndOnly,
}

impl Requests {
    /// A run's end takes its start's place: the end says what was sent and how it ended. One without a
    /// start is a request like any other.
    fn push(&mut self, row: SentRow, link: Option<Link>) {
        let Some(link) = link else {
            return self.count(row, None);
        };
        let key = self.hasher.hash_one(link.id());
        let standing = self.standing.get(&key).copied();
        match (link, standing) {
            (Link::Begins(_), Some(Standing::EndOnly)) => self.fill(key, row),
            // The same line twice.
            (Link::Begins(_), Some(Standing::Begun | Standing::Ended)) => {}
            (Link::Begins(_), None) | (Link::Opens(_), _) => {
                // One that says itself that it never left has no end to wait for.
                let standing = if row.ended.has_left() {
                    Standing::Begun
                } else {
                    Standing::Ended
                };
                self.standing.insert(key, standing);
                self.count(row, Some(key));
            }
            (Link::Closes(_), Some(Standing::Begun)) => {
                self.standing.insert(key, Standing::Ended);
                self.total -= u64::from(!row.ended.has_left());
                self.kept.retain(|(_, begun)| *begun != Some(key));
                self.keep(row, None);
            }
            (Link::Closes(_), _) => self.count(row, None),
        }
    }

    /// The request's own line after its end: the row the end made takes what the line says.
    fn fill(&mut self, key: u64, start: SentRow) {
        self.standing.insert(key, Standing::Ended);
        if let Some((row, _)) = self.kept.iter_mut().find(|(_, begun)| *begun == Some(key)) {
            let ended = row.ended;
            *row = SentRow { ended, ..start };
        }
    }

    fn count(&mut self, row: SentRow, begun: Option<u64>) {
        self.total += u64::from(row.ended.has_left());
        self.keep(row, begun);
    }

    fn keep(&mut self, row: SentRow, begun: Option<u64>) {
        self.kept.push_back((row, begun));
        if self.kept.len() > self.most {
            self.kept.pop_front();
        }
    }

    /// Says how a request ended, in its row while that is kept; the first end holds. One that no line
    /// above began makes a row, which the request's own line fills if it comes below. `false` when it does not say enough for one.
    fn end(&mut self, end: End) -> bool {
        let key = self.hasher.hash_one((LinkKind::Request, &end.of));
        match self.standing.get(&key) {
            Some(Standing::Ended | Standing::EndOnly) => {}
            Some(Standing::Begun) => {
                self.standing.insert(key, Standing::Ended);
                self.total -= u64::from(!end.ended.has_left());
                for (row, _) in self
                    .kept
                    .iter_mut()
                    .filter(|(_, begun)| *begun == Some(key))
                {
                    row.ended = end.ended;
                }
            }
            None => {
                let Some(row) = end.alone else {
                    return false;
                };
                self.standing.insert(key, Standing::EndOnly);
                self.count(row, Some(key));
            }
        }
        true
    }
}

/// The line a request's end is written as.
struct End {
    of: String,
    ended: SentEnded,
    /// The row it makes when the request's own line is not in the file.
    alone: Option<SentRow>,
}

enum Parsed {
    Request(SentRow, Option<Link>),
    End(End),
    Newer,
    Damaged,
}

/// What another line can name a request's line by.
enum Link {
    /// The request's own id.
    Begins(String),
    /// The id of a run of many requests, at its start.
    Opens(String),
    /// The same, at its end.
    Closes(String),
}

#[derive(Hash)]
enum LinkKind {
    Request,
    Run,
}

impl Link {
    fn id(&self) -> (LinkKind, &str) {
        match self {
            Self::Begins(id) => (LinkKind::Request, id),
            Self::Opens(id) | Self::Closes(id) => (LinkKind::Run, id),
        }
    }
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
    id: Value,
    closes: Value,
}

fn parse(line: &[u8]) -> Parsed {
    let Some(line) = fields_of::<Line>(line) else {
        return Parsed::Damaged;
    };
    match number_standing(line.v.as_ref(), FORMAT) {
        FormatStanding::Own => match line.closes.as_str() {
            Some(of) => Parsed::End(end(&line, of)),
            None => {
                request(&line).map_or(Parsed::Damaged, |(row, link)| Parsed::Request(row, link))
            }
        },
        FormatStanding::Newer => Parsed::Newer,
        FormatStanding::Absent | FormatStanding::Older | FormatStanding::NotANumber => {
            Parsed::Damaged
        }
    }
}

fn end(line: &Line, of: &str) -> End {
    let ended = outcome(line).unwrap_or(SentEnded::Unknown);
    let alone = || {
        let to = line.host.as_str().filter(|host| !host.is_empty())?;
        (to.len() <= NAME_MAX_BYTES).then_some(SentRow {
            sent_at: line.at.as_str().and_then(Moment::parse)?,
            to: to.to_string(),
            purpose: SentPurpose::Unknown,
            what: SentWhat::Unknown,
            ended,
        })
    };
    End {
        of: of.to_string(),
        ended,
        alone: alone(),
    }
}

fn outcome(line: &Line) -> Option<SentEnded> {
    match line.outcome.as_str()? {
        "ok" => Some(SentEnded::Ok),
        "denied" => Some(SentEnded::Denied),
        "error" => Some(SentEnded::Error),
        "not-sent" => Some(SentEnded::NotSent),
        _ => None,
    }
}

fn request(line: &Line) -> Option<(SentRow, Option<Link>)> {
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
            Link::Closes(_) => ("passagesSent", "charsSent"),
            Link::Opens(_) | Link::Begins(_) => ("passagesPlanned", "charsPlanned"),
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
    let named = embed
        .or(download)
        .or_else(|| Some(Link::Begins(line.id.as_str()?.to_string())));
    let ended = outcome(line).unwrap_or(if matches!(named, Some(Link::Opens(_))) {
        SentEnded::Open
    } else {
        SentEnded::Unknown
    });
    let is_within_names = to.len() <= NAME_MAX_BYTES
        && !matches!(&what, SentWhat::Download { model } if model.len() > NAME_MAX_BYTES);
    let row = SentRow {
        sent_at: line.at.as_str().and_then(Moment::parse)?,
        to: to.to_string(),
        purpose,
        what,
        ended,
    };
    is_within_names.then_some((row, named))
}

fn run_of(run: &Value) -> Option<Link> {
    let id = run.get("run")?.as_str()?.to_string();
    match run.get("phase")?.as_str()? {
        "start" => Some(Link::Opens(id)),
        "close" => Some(Link::Closes(id)),
        _ => None,
    }
}

/// Every build wrote every amount a row says, so one that is missing is not zero but damage.
fn count(of: &Value, name: &str) -> Option<Count> {
    of.get(name)?.as_u64().map(Count::of)
}

#[cfg(test)]
mod tests;
