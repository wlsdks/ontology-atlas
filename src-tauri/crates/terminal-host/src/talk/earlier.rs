//! What was said in a conversation before anybody here heard it, from the file Claude Code itself keeps of it.
//! The form of that file is Claude Code's own and may change with any version, so a record this does not
//! know says nothing, and a file without a known one says nothing at all.

use std::collections::{HashMap, HashSet};
use std::fs::File;
use std::io::{self, Read as _, Seek as _, SeekFrom};
use std::path::Path;
use std::sync::Arc;
use std::time::SystemTime;

use agent_talk::{
    Earlier, Ended, Heard, ItemKey, LastWords, Part, PartPlace, RunsOn, Said, SaidAt, SessionName,
    StepDetail, StepState, Written,
};
use atlas_contract::Moment;
use confined_files::ProbeFolder;
use serde::Deserialize;
use serde_json::Value;

use super::steps::{OfRun, Offers, step};
use crate::tool_words::wanted;
use crate::work_folder::WorkFolder;

/// More of its end than a conversation holds.
const READ_AT_MOST: u64 = 32 * 1024 * 1024;
const BEGINS_WITHIN: u64 = 256 * 1024;
/// These open what Claude Code wrote into the person's place itself.
const NOT_THE_PERSONS: [&str; 7] = [
    "<local-command-",
    "<task-notification>",
    "<system-reminder>",
    "<bash-input>",
    "<bash-stdout>",
    "<bash-stderr>",
    "<command-message>",
];
const COMMAND: &str = "<command-name>";
const INTERRUPTED: &str = "[Request interrupted by user";

/// Which conversation it was, and where.
pub struct EarlierTalk<'a> {
    /// As a hook named it.
    pub file: &'a Path,
    pub session: &'a SessionName,
    pub folder: &'a Path,
    /// The name Atlas's server had in it.
    pub atlas_server: &'a str,
}

/// By which a file that grew since is told from one that did not.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct FileState {
    length: u64,
    changed_at: SystemTime,
}

impl FileState {
    fn of(file: &File) -> Option<Self> {
        let found = file.metadata().ok()?;
        Some(Self {
            length: found.len(),
            changed_at: found.modified().ok()?,
        })
    }
}

impl EarlierTalk<'_> {
    /// Whether its file is there. Nobody opens a file with the name of another conversation, or one that a link
    /// below Claude Code's own folder leads to.
    pub fn is_there(&self) -> bool {
        self.open().is_some()
    }

    /// `None` where nobody can read it.
    pub fn file_state(&self) -> Option<FileState> {
        FileState::of(&self.open()?)
    }

    fn open(&self) -> Option<File> {
        let name = self.file.file_name()?.to_str()?;
        if !self.file.is_absolute() || name.strip_suffix(".jsonl")? != self.session.as_str() {
            return None;
        }
        // `<Claude Code's own folder>/projects/<that of the working folder>/<session>.jsonl`
        let own = self.file.ancestors().nth(3)?;
        let below = self.file.strip_prefix(own).ok()?.to_str()?;
        ProbeFolder::open(own).ok()?.open_file(below).ok()
    }

    /// What the person said first, and when. `None` where its beginning says neither.
    pub fn began(&self) -> Option<(String, SaidAt)> {
        let mut bytes = Vec::new();
        self.open()?
            .take(BEGINS_WITHIN)
            .read_to_end(&mut bytes)
            .ok()?;
        let records = bytes.split(|byte| *byte == b'\n');
        let records = records.filter_map(|line| serde_json::from_slice::<Record>(line).ok());
        let is_first = |record: &Record| record.is_said_in(self.session) && record.is_the_persons();
        let mut said = records.filter(is_first);
        said.find_map(|record| {
            let text = persons_text(&texts_of(&record.message.as_ref()?.content));
            Some((text?, record.at()?))
        })
    }

    /// All of it that is known, in the words of a conversation, or that something was said which is not.
    pub fn read(&self) -> (Vec<Heard>, Option<FileState>) {
        let file = self.open();
        // Before it is read, so that what comes meanwhile is read again.
        let state = file.as_ref().and_then(FileState::of);
        let records = file.and_then(|file| records_of(file, self.session).ok());
        let records = records.unwrap_or_default();
        let mut said = Telling::new(self);
        let kept = said.tell(&records);
        let began = said
            .heard
            .first()
            .map_or(SaidAt::epoch_micros(0), |first| first.at);
        let earlier = if kept == Kept::Whole && !said.heard.is_empty() {
            Earlier::Nothing
        } else {
            Earlier::NotHeard
        };
        said.heard.insert(
            0,
            Heard {
                at: began,
                said: Said::Open(earlier),
            },
        );
        (said.heard, state)
    }
}

#[derive(Default)]
struct Records {
    all: Vec<Record>,
    begins_later: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Record {
    r#type: String,
    uuid: Option<String>,
    parent_uuid: Option<String>,
    /// Across a summary of what was before.
    logical_parent_uuid: Option<String>,
    session_id: Option<String>,
    timestamp: Option<String>,
    #[serde(default)]
    is_sidechain: bool,
    #[serde(default)]
    is_meta: bool,
    #[serde(default)]
    is_compact_summary: bool,
    message: Option<Message>,
}

#[derive(Deserialize)]
struct Message {
    content: Value,
    stop_reason: Option<String>,
}

fn records_of(mut file: File, session: &SessionName) -> io::Result<Records> {
    let length = file.metadata()?.len();
    let from = length.saturating_sub(READ_AT_MOST);
    file.seek(SeekFrom::Start(from))?;
    let mut bytes = Vec::new();
    file.take(READ_AT_MOST).read_to_end(&mut bytes)?;
    let lines = bytes.split(|byte| *byte == b'\n');
    // The first is a part of one.
    let whole = lines.skip(usize::from(from > 0));
    Ok(Records {
        all: whole
            .filter_map(|line| serde_json::from_slice(line).ok())
            .filter(|record: &Record| !record.is_said() || record.is_said_in(session))
            .collect(),
        begins_later: from > 0,
    })
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Kept {
    Whole,
    NotWhole,
}

impl Records {
    /// Those that lead to the last word: a person who went back left the others behind.
    fn that_stand(&self) -> (HashSet<&str>, Kept) {
        let by_id: HashMap<&str, &Record> = self
            .all
            .iter()
            .filter_map(|record| Some((record.uuid.as_deref()?, record)))
            .collect();
        let mut standing = HashSet::new();
        let mut next = self
            .all
            .iter()
            .rfind(|record| record.is_said())
            .and_then(|record| record.uuid.as_deref());
        while let Some(id) = next {
            let Some(record) = by_id.get(id) else {
                return (standing, Kept::NotWhole);
            };
            if !standing.insert(id) {
                break;
            }
            next = record
                .parent_uuid
                .as_deref()
                .or(record.logical_parent_uuid.as_deref());
        }
        let kept = if self.begins_later {
            Kept::NotWhole
        } else {
            Kept::Whole
        };
        (standing, kept)
    }
}

impl Record {
    fn is_said(&self) -> bool {
        !self.is_sidechain && matches!(self.r#type.as_str(), "user" | "assistant")
    }

    /// A word of another conversation is none of this one, whichever file it stands in.
    fn is_said_in(&self, session: &SessionName) -> bool {
        self.is_said() && self.session_id.as_deref() == Some(session.as_str())
    }

    fn is_the_persons(&self) -> bool {
        self.r#type == "user" && !self.is_meta && !self.is_compact_summary
    }

    fn at(&self) -> Option<SaidAt> {
        let at = Moment::parse(self.timestamp.as_deref()?)?;
        let micros = u64::try_from(at.epoch_ms()).ok()?.checked_mul(1_000)?;
        Some(SaidAt::epoch_micros(micros))
    }
}

struct OpenTurn {
    key: ItemKey,
    how: Ended,
}

struct Telling {
    run: OfRun,
    turn: Option<OpenTurn>,
    open_steps: HashMap<String, ItemKey>,
    at: SaidAt,
    heard: Vec<Heard>,
}

impl Telling {
    fn new(of: &EarlierTalk) -> Self {
        Self {
            run: OfRun {
                folder: WorkFolder::of(of.folder),
                atlas_server: Some(of.atlas_server.to_owned()),
                begins: None,
                offers: Offers::AreLeftOut,
            },
            turn: None,
            open_steps: HashMap::new(),
            at: SaidAt::epoch_micros(0),
            heard: Vec::new(),
        }
    }

    fn say(&mut self, said: Said) {
        self.heard.push(Heard { at: self.at, said });
    }

    fn tell(&mut self, records: &Records) -> Kept {
        let (standing, kept) = records.that_stand();
        for record in records.all.iter().filter(|record| record.is_said()) {
            let Some(id) = record.uuid.as_deref() else {
                continue;
            };
            let Some(message) = &record.message else {
                continue;
            };
            // Claude Code hangs what several calls gave back onto one another in any order.
            let stands = standing.contains(id);
            self.at = record.at().map_or(self.at, |at| at.max(self.at));
            if record.r#type == "user" {
                self.gave_back(message);
                if stands && record.is_the_persons() {
                    self.person(id, message);
                }
            } else if stands {
                self.agent(id, message);
            }
        }
        self.end_turn();
        kept
    }

    fn end_turn(&mut self) {
        let Some(turn) = self.turn.take() else {
            return;
        };
        self.open_steps.clear();
        self.say(Said::Rests {
            turn: turn.key,
            how: turn.how,
            last: LastWords::NotTold,
            left_running: RunsOn::Nothing,
        });
    }

    fn person(&mut self, id: &str, message: &Message) {
        let texts = texts_of(&message.content);
        if texts.iter().any(|text| text.starts_with(INTERRUPTED)) {
            if let Some(turn) = &mut self.turn {
                turn.how = Ended::Stopped;
            }
            return;
        }
        let Some(text) = persons_text(&texts) else {
            return;
        };
        self.end_turn();
        let turn = ItemKey::new(format!("{id}-turn"));
        self.say(Said::Works { turn: turn.clone() });
        self.turn = Some(OpenTurn {
            key: turn.clone(),
            how: Ended::NotTold,
        });
        self.say(Said::Person {
            of: ItemKey::new(id),
            turn: Some(turn),
            text: Some(text),
            written: Written::Elsewhere,
        });
    }

    fn agent(&mut self, id: &str, message: &Message) {
        let how = match message.stop_reason.as_deref() {
            Some("end_turn" | "stop_sequence") => Ended::Whole,
            _ => Ended::NotTold,
        };
        // Without one it began by itself, as when a command that was left running ended.
        let turn = self.turn.take().map(|turn| turn.key);
        let turn = turn.unwrap_or_else(|| {
            let turn = ItemKey::new(format!("{id}-turn"));
            self.say(Said::Works { turn: turn.clone() });
            turn
        });
        self.turn = Some(OpenTurn {
            key: turn.clone(),
            how,
        });
        let parts = message.content.as_array().map_or(&[][..], Vec::as_slice);
        for (number, part) in parts.iter().enumerate() {
            match part.get("type").and_then(Value::as_str) {
                Some("text") => {
                    let text = part.get("text").and_then(Value::as_str).unwrap_or_default();
                    if text.trim().is_empty() {
                        continue;
                    }
                    self.say(Said::Words {
                        of: ItemKey::new(format!("{id}-{number}")),
                        turn: turn.clone(),
                        part: Part {
                            number: 0,
                            place: PartPlace::Last,
                        },
                        text: text.to_owned(),
                    });
                }
                Some("tool_use") => self.calls(&turn, part),
                _ => {}
            }
        }
    }

    fn calls(&mut self, turn: &ItemKey, part: &Value) {
        let named = |name: &str| part.get(name).and_then(Value::as_str);
        let (Some(id), Some(tool), Some(input)) = (
            named("id"),
            named("name"),
            part.get("input").and_then(Value::as_object),
        ) else {
            return;
        };
        let mut what = step(tool, input, None, &self.run, None);
        // The file does not say where a server is from. Nobody else knew the name of ours.
        what.is_atlas = self.run.is_named_as_atlas(tool);
        self.open_steps.insert(id.to_owned(), turn.clone());
        self.say(Said::Step {
            of: ItemKey::new(id),
            turn: turn.clone(),
            what: Some(what),
            state: StepState::Runs,
            detail: StepDetail {
                given: wanted(tool, input, &self.run.folder).map(Arc::new),
                returned: None,
            },
        });
    }

    fn gave_back(&mut self, message: &Message) {
        let parts = message.content.as_array().map_or(&[][..], Vec::as_slice);
        for part in parts {
            let id = part.get("tool_use_id").and_then(Value::as_str);
            let Some((id, turn)) = id.and_then(|id| self.open_steps.remove_entry(id)) else {
                continue;
            };
            let has_failed = part.get("is_error").and_then(Value::as_bool) == Some(true);
            let returned = part
                .get("content")
                .map(|content| texts_of(content).join("\n"));
            self.say(Said::Step {
                of: ItemKey::new(id),
                turn,
                what: None,
                state: if has_failed {
                    StepState::Failed
                } else {
                    StepState::Done
                },
                detail: StepDetail {
                    given: None,
                    returned,
                },
            });
        }
    }
}

fn texts_of(content: &Value) -> Vec<&str> {
    match content {
        Value::String(text) => vec![text],
        Value::Array(parts) => parts
            .iter()
            .filter(|part| part.get("type").and_then(Value::as_str) == Some("text"))
            .filter_map(|part| part.get("text")?.as_str())
            .collect(),
        _ => Vec::new(),
    }
}

/// `None` where all of it is Claude Code's.
fn persons_text(texts: &[&str]) -> Option<String> {
    let own = texts.iter().filter_map(|text| persons_own(text));
    let text = own.collect::<Vec<_>>().join("\n");
    (!text.trim().is_empty()).then_some(text)
}

/// `None` for what Claude Code wrote there. A command of its own reads as the person typed it.
fn persons_own(text: &str) -> Option<String> {
    let begins = text.trim_start();
    if begins.contains(COMMAND) && begins.starts_with('<') {
        let name = between(begins, COMMAND, "</command-name>")?;
        let given = between(begins, "<command-args>", "</command-args>").unwrap_or_default();
        return Some(format!("{name} {given}").trim().to_owned());
    }
    let is_theirs = !NOT_THE_PERSONS.iter().any(|mark| begins.starts_with(mark));
    is_theirs.then(|| text.to_owned())
}

fn between<'a>(text: &'a str, from: &str, to: &str) -> Option<&'a str> {
    let (_, rest) = text.split_once(from)?;
    Some(rest.split_once(to)?.0.trim())
}

#[cfg(test)]
#[path = "earlier_tests.rs"]
mod tests;
