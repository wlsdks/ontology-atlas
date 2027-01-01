//! `hand/record.jsonl`: a line before each act and one after it, so that an Atlas that dies in between says
//! afterwards that nobody can tell. The last line of one step stands for it. It holds the steps, the ending
//! and the text that was written, without what may be a secret; nothing else an app showed.

use std::collections::{HashMap, HashSet};
use std::io;
use std::path::Path;

use confined_files::{Durable, FormatStanding, OwnLog, format_standing};
use hand_rules::ending::{Ending, HandStep};
use hand_rules::names::AppCopy;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use turn_door::ConversationKey;
use uuid::Uuid;

use crate::kept_words::KeptWords;

const FILE: &str = "record.jsonl";
const LOCK: &str = "record.lock";
const FORMAT: u32 = 1;
const FORMAT_FIELD: &str = "v";
/// One that has grown past this is cut to its newest `KEPT_BYTES`.
const CUT_PAST_BYTES: usize = 1024 * 1024;
const KEPT_BYTES: usize = 768 * 1024;
pub(crate) const KEPT_FOR_MS: i64 = 30 * 24 * 60 * 60 * 1000;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub(crate) struct Began {
    pub(crate) conversation: ConversationKey,
    pub(crate) app: AppCopy,
    pub(crate) name: String,
    pub(crate) at_ms: i64,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub(crate) struct Ended {
    /// `ended` on the disk.
    #[serde(rename = "ended")]
    pub(crate) ending: Ending,
    pub(crate) at_ms: i64,
    /// When Atlas looked for the last time.
    pub(crate) read_at_ms: Option<i64>,
}

#[derive(Serialize, Deserialize)]
struct Line<Says> {
    #[serde(skip_serializing_if = "Option::is_none")]
    v: Option<u32>,
    r: Uuid,
    #[serde(flatten)]
    says: Says,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
enum Says {
    Began(Began),
    Step(HandStep),
    /// The step of this number never went out: the helper refused it.
    Unsent(u32),
    #[serde(untagged)]
    Ended(Ended),
}

/// One turn on one app, as the file tells it.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct KeptRun {
    pub(crate) id: Uuid,
    pub(crate) began: Began,
    pub(crate) steps: Vec<HandStep>,
    pub(crate) ended: Option<Ended>,
}

pub(crate) struct RecordFile {
    log: OwnLog,
    bytes: usize,
    oldest_ms: Option<i64>,
    is_of_a_newer_atlas: bool,
}

/// What was in the file as it was opened.
#[derive(Debug, Default)]
pub(crate) struct Found {
    /// The oldest first.
    pub(crate) runs: Vec<KeptRun>,
    /// Those it was too old or too long for, which are in it no more.
    pub(crate) gone: HashSet<Uuid>,
}

impl RecordFile {
    /// Without what is too much, and with the secrets masked that an older Atlas wrote down. A file of a newer
    /// Atlas is only added to.
    pub(crate) fn open(folder: &Path, now_ms: i64) -> io::Result<(Self, Found)> {
        std::fs::create_dir_all(folder)?;
        #[cfg(unix)]
        for_this_account_alone(folder)?;
        let mut found = Found::default();
        let mut bytes = 0;
        let mut is_of_a_newer_atlas = false;
        let log = OwnLog::lock_and_open(&folder.join(FILE), &folder.join(LOCK), |held| {
            let mut read = Read::of(held);
            let kept = read.kept(held.len(), now_ms);
            let is_to_be_cleared = read.masks() || read.has_a_lost_line;
            let is_whole = kept.len() == read.runs.len();
            let lines = match (read.is_of_a_newer_atlas, is_to_be_cleared, is_whole) {
                (true, _, _) | (_, false, true) => None,
                (_, true, _) => read.lines_anew(&kept),
                (_, false, false) => Some(read.lines_of(&kept)),
            };
            bytes = lines.as_ref().map_or(held.len(), Vec::len);
            is_of_a_newer_atlas = read.is_of_a_newer_atlas;
            let (runs, gone): (Vec<_>, Vec<_>) = read
                .runs
                .into_iter()
                .partition(|run| kept.contains(&run.id));
            found.runs = runs;
            found.gone = gone.into_iter().map(|run| run.id).collect();
            lines
        });
        let file = Self {
            log: log.map_err(io::Error::other)?,
            bytes,
            oldest_ms: found.runs.iter().map(|run| run.began.at_ms).min(),
            is_of_a_newer_atlas,
        };
        Ok((file, found))
    }

    /// Whether opening it anew would take something away.
    pub(crate) fn holds_too_much(&self, now_ms: i64) -> bool {
        let is_late = |at_ms| now_ms - at_ms > KEPT_FOR_MS;
        !self.is_of_a_newer_atlas
            && (self.bytes > CUT_PAST_BYTES || self.oldest_ms.is_some_and(is_late))
    }

    pub(crate) fn began(&mut self, run: Uuid, began: &Began) -> io::Result<()> {
        self.oldest_ms.get_or_insert(began.at_ms);
        self.add(Some(FORMAT), run, Says::Began(began.clone()), Durable::Yes)
    }

    /// On the disk when it returns: before the act goes out, or after it.
    pub(crate) fn step(&mut self, run: Uuid, step: &HandStep) -> io::Result<()> {
        self.add(None, run, Says::Step(step.clone()), Durable::Yes)
    }

    pub(crate) fn unsent(&mut self, run: Uuid, n: u32) -> io::Result<()> {
        self.add(None, run, Says::Unsent(n), Durable::No)
    }

    pub(crate) fn ended(&mut self, run: Uuid, ended: &Ended) -> io::Result<()> {
        self.add(None, run, Says::Ended(ended.clone()), Durable::No)
    }

    fn add(&mut self, v: Option<u32>, r: Uuid, says: Says, durable: Durable) -> io::Result<()> {
        let line = serde_json::to_vec(&Line { v, r, says })?;
        self.bytes += line.len() + 1;
        self.log.append(&line, durable)
    }
}

/// What a file holds, read once. O(lines).
struct Read<'a> {
    /// Each whole line with its run, from the oldest.
    lines: Vec<(Uuid, &'a [u8])>,
    runs: Vec<KeptRun>,
    is_of_a_newer_atlas: bool,
    /// A line that cannot be read, or is of no run, whose secret nobody can find.
    has_a_lost_line: bool,
}

impl<'a> Read<'a> {
    fn of(held: &'a [u8]) -> Self {
        let mut read = Self {
            lines: Vec::new(),
            runs: Vec::new(),
            is_of_a_newer_atlas: false,
            has_a_lost_line: false,
        };
        let mut places: HashMap<Uuid, usize> = HashMap::new();
        let lines = held.split(|byte| *byte == b'\n');
        for text in lines.filter(|line| !line.is_empty()) {
            let Ok(whole) = serde_json::from_slice::<Value>(text) else {
                read.has_a_lost_line = true;
                continue;
            };
            if format_standing(&whole, FORMAT_FIELD, FORMAT) == FormatStanding::Newer {
                read.is_of_a_newer_atlas = true;
                continue;
            }
            let Ok(Line { r, says, .. }) = serde_json::from_value::<Line<Says>>(whole) else {
                read.has_a_lost_line = true;
                continue;
            };
            read.lines.push((r, text));
            if let Some(run) = places.get(&r).and_then(|at| read.runs.get_mut(*at)) {
                run.hears(says);
            } else if let Says::Began(began) = says {
                places.insert(r, read.runs.len());
                read.runs.push(KeptRun {
                    id: r,
                    began,
                    steps: Vec::new(),
                    ended: None,
                });
            } else {
                read.has_a_lost_line = true;
            }
        }
        read
    }

    /// The runs of the last 30 days, and of those the newest that fit once the file is too long.
    fn kept(&self, bytes: usize, now_ms: i64) -> HashSet<Uuid> {
        let mut sizes: HashMap<Uuid, usize> = HashMap::new();
        for (run, line) in &self.lines {
            *sizes.entry(*run).or_default() += line.len() + 1;
        }
        let mut left = if bytes > CUT_PAST_BYTES {
            KEPT_BYTES
        } else {
            usize::MAX
        };
        let recent = self.runs.iter().rev();
        let recent = recent.filter(|run| now_ms - run.began.at_ms <= KEPT_FOR_MS);
        let fits = recent.map_while(|run| {
            left = left.checked_sub(*sizes.get(&run.id)?)?;
            Some(run.id)
        });
        fits.collect()
    }

    /// Whether one of the runs had a secret, which it has no more.
    fn masks(&mut self) -> bool {
        // A secret of one turn may stand in another of its conversation.
        let mut words: HashMap<ConversationKey, KeptWords> = HashMap::new();
        for run in &self.runs {
            let words = words.entry(run.began.conversation).or_default();
            for step in &run.steps {
                if let Some(text) = &step.text {
                    words.written(&step.part, text);
                }
            }
        }
        let mut had_one = false;
        // Each of them, also after the first that had one.
        for run in &mut self.runs {
            let words = words.entry(run.began.conversation).or_default();
            had_one |= run.masks(words);
        }
        had_one
    }

    /// The runs as they are now. `None` where one cannot be written, and then the file stays.
    fn lines_anew(&self, runs: &HashSet<Uuid>) -> Option<Vec<u8>> {
        let mut lines = Vec::new();
        for run in self.runs.iter().filter(|run| runs.contains(&run.id)) {
            let began = Says::Began(run.began.clone());
            let steps = run.steps.iter().cloned().map(Says::Step);
            let ended = run.ended.iter().cloned().map(Says::Ended);
            for says in std::iter::once(began).chain(steps).chain(ended) {
                let v = matches!(says, Says::Began(_)).then_some(FORMAT);
                let line = Line { v, r: run.id, says };
                lines.extend(serde_json::to_vec(&line).ok()?);
                lines.push(b'\n');
            }
        }
        Some(lines)
    }

    fn lines_of(&self, runs: &HashSet<Uuid>) -> Vec<u8> {
        let lines = self.lines.iter().filter(|(run, _)| runs.contains(run));
        lines
            .flat_map(|(_, line)| [line, &b"\n"[..]].concat())
            .collect()
    }
}

impl KeptRun {
    /// Whether it had a secret. All it says is masked in the same way, since an ending names a step by its words.
    fn masks(&mut self, words: &KeptWords) -> bool {
        let mut had_one = false;
        let mut becomes = |said: &mut String, told: String| {
            had_one |= told != *said;
            *said = told;
        };
        for step in &mut self.steps {
            if let Some(text) = &mut step.text {
                // By its field, which alone says how much of it is a secret.
                let told = words.written(&step.part, text);
                becomes(text, told);
            }
            for said in [Some(&mut step.part), step.what.as_mut()]
                .into_iter()
                .flatten()
            {
                let told = words.told(said);
                becomes(said, told);
            }
        }
        let ending = self.ended.as_mut().map(|ended| &mut ended.ending);
        let (one, other) = match ending {
            Some(Ending::Shown { what, within }) => (Some(what), within.as_mut()),
            Some(Ending::Changed { after, new }) => (Some(after), new.as_mut()),
            Some(Ending::NothingChanged { after } | Ending::Stopped { sent: Some(after) }) => {
                (Some(after), None)
            }
            _ => (None, None),
        };
        for said in [one, other].into_iter().flatten() {
            let told = words.told(said);
            becomes(said, told);
        }
        had_one
    }

    fn hears(&mut self, says: Says) {
        match says {
            // Written again after a disk that was full; the first one stands.
            Says::Began(_) => {}
            Says::Step(step) => match self.steps.iter_mut().find(|one| one.n == step.n) {
                Some(one) => *one = step,
                None => self.steps.push(step),
            },
            Says::Unsent(n) => self.steps.retain(|step| step.n != n),
            Says::Ended(ended) => self.ended = Some(ended),
        }
    }
}

#[cfg(unix)]
fn for_this_account_alone(folder: &Path) -> io::Result<()> {
    use std::os::unix::fs::PermissionsExt;
    std::fs::set_permissions(folder, std::fs::Permissions::from_mode(0o700))
}

#[cfg(test)]
mod tests;
