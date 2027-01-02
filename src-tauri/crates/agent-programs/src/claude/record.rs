//! What was said in a conversation before anybody here heard it, from the file Claude Code itself keeps of it.
//! The form of that file is Claude Code's own and may change with any version, so a record this does not
//! know says nothing, and a file without a known one says nothing at all.

use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::sync::Arc;

use agent_talk::program::{Record, ToolGiven};
use agent_talk::{
    Earlier, Ended, FailedBy, Heard, ItemKey, LastWords, Part, PartPlace, RunsOn, Said, SaidAt,
    SessionName, StepDetail, StepState, Written,
};
use atlas_contract::Moment;
use serde::Deserialize;
use serde_json::Value;

use super::answer::refused_by_the_person;
use super::report::failed_by;
use super::step::{is_tool_of, step};
use super::tool_words::wanted;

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
/// What Claude Code answers in the agent's place as a stopped conversation goes on. Its other lines of
/// this model say what went wrong.
const ANSWERED_BY_ITSELF: (&str, &str) = ("<synthetic>", "No response requested.");
const INTERRUPTED: &str = "[Request interrupted by user";

/// `<Claude Code's own folder>/projects/<that of the working folder>/<session>.jsonl`
pub(super) fn folder_of_records<'a>(file: &'a Path, session: &SessionName) -> Option<&'a Path> {
    let name = file.file_name()?.to_str()?;
    let is_of_it = name.strip_suffix(".jsonl")? == session.as_str();
    file.ancestors().nth(3).filter(|_| is_of_it)
}

pub(super) fn began(beginning: &[u8], session: &SessionName) -> Option<(String, SaidAt)> {
    let records = beginning.split(|byte| *byte == b'\n');
    let records = records.filter_map(|line| serde_json::from_slice::<Line>(line).ok());
    let is_first = |line: &Line| line.is_said_in(session) && line.is_the_persons();
    let mut said = records.filter(is_first);
    said.find_map(|line| {
        let text = persons_text(&texts_of(&line.message.as_ref()?.content));
        Some((text?, line.at()?))
    })
}

pub(super) fn ran_last(end: &[u8]) -> Option<String> {
    #[derive(Deserialize)]
    struct WrittenBy {
        version: String,
    }

    let mut lines = end.rsplit(|byte| *byte == b'\n');
    lines.find_map(|line| Some(serde_json::from_slice::<WrittenBy>(line).ok()?.version))
}

pub(super) fn said_before(record: &Record<'_>) -> Vec<Heard> {
    let lines = Lines::of(record);
    let mut said = Telling::new(record);
    let kept = said.tell(&lines);
    let began = said
        .heard
        .first()
        .map_or(SaidAt::epoch_micros(0), |first| first.at);
    let earlier = if kept == Kept::Whole && !said.heard.is_empty() {
        Earlier::Nothing
    } else {
        Earlier::NotHeard
    };
    let opens = Heard {
        at: began,
        said: Said::Open(earlier),
    };
    said.heard.insert(0, opens);
    said.heard
}

struct Lines {
    all: Vec<Line>,
    begins_later: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
#[expect(
    clippy::struct_excessive_bools,
    reason = "each is a mark of its own in Claude Code's file"
)]
struct Line {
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
    #[serde(default)]
    is_api_error_message: bool,
    /// The word that the hook of a failed turn has too.
    error: Option<String>,
    message: Option<Message>,
}

#[derive(Deserialize)]
struct Message {
    model: Option<String>,
    content: Value,
    stop_reason: Option<String>,
}

impl Message {
    fn is_of_no_agent(&self) -> bool {
        let (model, text) = ANSWERED_BY_ITSELF;
        self.model.as_deref() == Some(model) && texts_of(&self.content) == [text]
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Kept {
    Whole,
    NotWhole,
}

impl Lines {
    fn of(record: &Record<'_>) -> Self {
        let lines = record.bytes.split(|byte| *byte == b'\n');
        // The first is a part of one.
        let whole = lines.skip(usize::from(record.begins_later));
        Self {
            all: whole
                .filter_map(|line| serde_json::from_slice(line).ok())
                .filter(|line: &Line| !line.is_said() || line.is_said_in(record.session))
                .collect(),
            begins_later: record.begins_later,
        }
    }

    /// Those that lead to the last word: a person who went back left the others behind.
    fn that_stand(&self) -> (HashSet<&str>, Kept) {
        let by_id: HashMap<&str, &Line> = self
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

impl Line {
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

    fn failed(&self) -> Option<Ended> {
        let by = self.error.as_deref().map_or(FailedBy::Unknown, failed_by);
        self.is_api_error_message.then_some(Ended::Failed { by })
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
    /// Of the last that belongs to it: only the next message, maybe days later, shows that it is over.
    last_at: SaidAt,
}

struct Telling<'a> {
    record: &'a Record<'a>,
    turn: Option<OpenTurn>,
    open_steps: HashMap<String, ItemKey>,
    at: SaidAt,
    heard: Vec<Heard>,
}

impl<'a> Telling<'a> {
    fn new(record: &'a Record<'a>) -> Self {
        Self {
            record,
            turn: None,
            open_steps: HashMap::new(),
            at: SaidAt::epoch_micros(0),
            heard: Vec::new(),
        }
    }

    fn say(&mut self, said: Said) {
        self.heard.push(Heard { at: self.at, said });
    }

    fn tell(&mut self, lines: &Lines) -> Kept {
        let (standing, kept) = lines.that_stand();
        for record in lines.all.iter().filter(|record| record.is_said()) {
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
            } else if stands && !message.is_of_no_agent() {
                self.agent(id, message, record.failed());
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
        self.heard.push(Heard {
            at: turn.last_at,
            said: Said::Rests {
                turn: turn.key,
                how: turn.how,
                last: LastWords::NotTold,
                left_running: RunsOn::Nothing,
            },
        });
    }

    fn person(&mut self, id: &str, message: &Message) {
        let texts = texts_of(&message.content);
        if texts.iter().any(|text| text.starts_with(INTERRUPTED)) {
            if let Some(turn) = &mut self.turn {
                turn.how = Ended::Stopped;
                turn.last_at = self.at;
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
            last_at: self.at,
        });
        self.say(Said::Person {
            of: ItemKey::new(id),
            turn: Some(turn),
            text: Some(text),
            written: Written::Elsewhere,
        });
    }

    fn agent(&mut self, id: &str, message: &Message, failed: Option<Ended>) {
        let how = failed.unwrap_or(match message.stop_reason.as_deref() {
            Some("end_turn" | "stop_sequence") => Ended::Whole,
            _ => Ended::NotTold,
        });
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
            last_at: self.at,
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
        let given = ToolGiven {
            tool,
            input,
            places: self.record.places,
        };
        // The file does not say where a server is from. Nobody else knew the name of ours.
        let is_atlas = is_tool_of(tool, self.record.atlas_server);
        self.open_steps.insert(id.to_owned(), turn.clone());
        self.say(Said::Step {
            of: ItemKey::new(id),
            turn: turn.clone(),
            what: Some(step(&given, is_atlas)),
            state: StepState::Runs,
            detail: StepDetail {
                given: wanted(&given).map(Arc::new),
                ..StepDetail::default()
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
            if let Some(open) = &mut self.turn {
                open.last_at = self.at;
            }
            let has_failed = part.get("is_error").and_then(Value::as_bool) == Some(true);
            let returned = part
                .get("content")
                .map(|content| texts_of(content).join("\n"));
            let refused = returned.as_deref().filter(|_| has_failed);
            let refused = refused.and_then(refused_by_the_person);
            let why = refused.and_then(|no| no.reason).map(|reason| Said::Person {
                of: ItemKey::new(format!("{id}-refused")),
                turn: Some(turn.clone()),
                text: Some(reason.to_owned()),
                written: Written::Here,
            });
            self.say(Said::Step {
                of: ItemKey::new(id),
                turn,
                what: None,
                state: match (has_failed, refused) {
                    (_, Some(_)) => StepState::Refused,
                    (true, None) => StepState::Failed,
                    (false, None) => StepState::Done,
                },
                detail: StepDetail {
                    returned,
                    ..StepDetail::default()
                },
            });
            if let Some(why) = why {
                self.say(why);
            }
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
