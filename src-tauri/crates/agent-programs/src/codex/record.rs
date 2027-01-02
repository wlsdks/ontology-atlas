//! The file Codex keeps of a conversation: what was said before anybody here heard it, and, while a turn runs,
//! the words that no hook tells.

use std::collections::BTreeMap;
use std::path::Path;
use std::sync::Arc;

use agent_talk::program::{BegunIn, FollowsRecord, LastModel, Record, Report, ToolGiven};
use agent_talk::{
    Earlier, Ended, Heard, ItemKey, LastWords, Part, PartPlace, RunsOn, Said, SaidAt, SessionName,
    Step, StepDetail, StepState, Written,
};
use serde_json::{Map, Value};

use super::kept::{Call, Holds, Line, read};
use super::offered::OWN_MAKER;
use super::step::{is_tool_of, step, wanted};
use super::unended::{Name, Unended};

const PART: Part = Part {
    number: 0,
    place: PartPlace::Last,
};

/// `<Codex's own folder>/sessions/<year>/<month>/<day>/rollout-<when>-<session>.jsonl`, or with `_` and the
/// name of the file's own behind the session.
pub(super) fn folder_of_records<'a>(file: &'a Path, session: &SessionName) -> Option<&'a Path> {
    let name = file.file_name()?.to_str()?;
    let name = name.strip_prefix("rollout-")?.strip_suffix(".jsonl")?;
    let session = session.as_str();
    let is_of_it = name.strip_suffix(session).is_some_and(ends_a_part)
        || name
            .rsplit_once('_')
            .and_then(|(name, _)| name.strip_suffix(session))
            .is_some_and(ends_a_part);
    let sessions = file.ancestors().nth(4)?;
    let is_there = sessions.file_name()? == "sessions" && is_of_it;
    sessions.parent().filter(|_| is_there)
}

fn ends_a_part(before: &str) -> bool {
    before.ends_with('-')
}

pub(super) fn began(beginning: &[u8], session: &SessionName) -> Option<(String, SaidAt)> {
    let mut lines = beginning.split(|byte| *byte == b'\n').filter_map(read);
    let is_it = |line: &Line| matches!(&line.holds, Holds::Begins { session: named, .. } if named == session.as_str());
    lines.next().filter(is_it)?;
    lines.find_map(|line| match line.holds {
        Holds::Person { text } => Some((text, line.at)),
        _ => None,
    })
}

/// An agent that another one started has that one's conversation as its parent.
pub(super) fn begun_in(beginning: &[u8]) -> Option<BegunIn> {
    let first = read(beginning.split(|byte| *byte == b'\n').next()?)?;
    let Holds::Begins {
        session,
        folder: Some(folder),
        is_a_persons: true,
        ..
    } = first.holds
    else {
        return None;
    };
    Some(BegunIn {
        session: SessionName::read(&session)?,
        folder,
        at: first.at,
    })
}

/// Codex writes what a turn is to run with before each, and goes on with that.
pub(super) fn model_last(end: &[u8]) -> Option<LastModel> {
    let mut lines = end.rsplit(|byte| *byte == b'\n');
    lines.find_map(|line| {
        let line = serde_json::from_slice::<Value>(line).ok()?;
        let payload = line.get("payload")?;
        let of_payload = |name: &str| payload.get(name).and_then(Value::as_str);
        if of_payload("type") != Some("thread_settings_applied") {
            return None;
        }
        let settings = payload.get("thread_settings")?;
        let maker = settings.get("model_provider_id").and_then(Value::as_str);
        Some(LastModel {
            model: settings.get("model")?.as_str()?.to_owned(),
            is_of_another_maker: maker.is_some_and(|maker| maker != OWN_MAKER),
        })
    })
}

/// Of one conversation as it grows.
#[derive(Default)]
pub(super) struct Following {
    turn: Option<String>,
    /// How many messages came that had no name.
    unnamed: u32,
}

impl FollowsRecord for Following {
    fn told_by(&mut self, line: &[u8]) -> Option<(SaidAt, Report)> {
        let Line { at, holds } = read(line)?;
        let report = match holds {
            Holds::TurnBegins { turn } => {
                self.turn = Some(turn);
                return None;
            }
            Holds::Words {
                turn,
                message,
                text,
            } => {
                let turn = turn.or_else(|| self.turn.clone())?;
                let message = message.unwrap_or_else(|| {
                    self.unnamed += 1;
                    format!("{turn}-{}-{}", at.as_epoch_micros(), self.unnamed)
                });
                Report::Words {
                    turn,
                    message,
                    number: PART.number,
                    place: PART.place,
                    text,
                }
            }
            Holds::Call(call) => Report::CallOver {
                id: call.id,
                state: call.state,
                returned: call.returned,
            },
            Holds::TurnOver { turn, how } => Report::TurnOver {
                turn: turn.or_else(|| self.turn.take()),
                how,
            },
            // The hook of a message tells of it, and a person who goes back begins with a message.
            Holds::Person { .. }
            | Holds::Begins { .. }
            | Holds::WentBack { .. }
            | Holds::CommandBegins { .. }
            | Holds::ScriptBegins { .. }
            | Holds::Answered { .. } => return None,
        };
        Some((at, report))
    }
}

pub(super) fn said_before(record: &Record<'_>) -> Vec<Heard> {
    let lines = record.bytes.split(|byte| *byte == b'\n');
    // The first is a part of one.
    let mut lines = lines
        .skip(usize::from(record.begins_later))
        .filter_map(read);
    let mut telling = Telling::new(record);
    if !record.begins_later {
        let is_it = |line: &Line| match &line.holds {
            Holds::Begins {
                session, is_whole, ..
            } => (session == record.session.as_str()).then_some(*is_whole),
            _ => None,
        };
        match lines.next().and_then(|line| is_it(&line)) {
            Some(is_whole) => telling.is_whole = is_whole,
            None => return vec![telling.opens()],
        }
    }
    for line in lines {
        telling.tell(line);
    }
    telling.end_turn(None);
    telling.end_of_those_left();
    let mut heard = vec![telling.opens()];
    heard.extend(telling.turns.into_values().flatten());
    heard
}

/// Whose end the file does not say, as Codex writes of a command only once it is over.
struct Begun {
    id: String,
    names: Vec<Name>,
    command: String,
    at: SaidAt,
}

/// One that its turn left behind.
struct LeftBehind {
    id: ItemKey,
    turn: ItemKey,
    began: usize,
    is_stopped: bool,
}

struct Telling<'a> {
    record: &'a Record<'a>,
    begun: Unended<Begun>,
    left: Unended<LeftBehind>,
    /// By their number.
    turns: BTreeMap<usize, Vec<Heard>>,
    open: Option<ItemKey>,
    began: usize,
    at: SaidAt,
    is_whole: bool,
}

impl<'a> Telling<'a> {
    fn new(record: &'a Record<'a>) -> Self {
        Self {
            record,
            begun: Unended::new(),
            left: Unended::new(),
            turns: BTreeMap::new(),
            open: None,
            began: 0,
            at: SaidAt::epoch_micros(0),
            is_whole: false,
        }
    }

    fn opens(&self) -> Heard {
        let first = self.turns.values().flatten().next();
        let earlier = if self.is_whole && first.is_some() {
            Earlier::Nothing
        } else {
            Earlier::NotHeard
        };
        Heard {
            at: first.map_or(SaidAt::epoch_micros(0), |first| first.at),
            said: Said::Open(earlier),
        }
    }

    fn say(&mut self, said: Said) {
        let heard = Heard { at: self.at, said };
        self.turns.entry(self.began).or_default().push(heard);
    }

    fn tell(&mut self, line: Line) {
        self.at = line.at.max(self.at);
        match line.holds {
            Holds::Begins { .. } => {}
            Holds::TurnBegins { .. } => self.end_turn(None),
            Holds::Person { text } => {
                let turn = self.turn();
                let of = self.key("said");
                self.say(Said::Person {
                    of,
                    turn: Some(turn),
                    text: Some(text),
                    written: Written::Elsewhere,
                });
            }
            Holds::Words { message, text, .. } => {
                let turn = self.turn();
                let of = message.map_or_else(|| self.key("words"), ItemKey::new);
                self.say(Said::Words {
                    of,
                    turn,
                    part: PART,
                    text,
                });
            }
            Holds::Call(call) => self.call(*call),
            Holds::CommandBegins { id, command } => {
                let names = vec![Name::Call(id.clone())];
                self.begin(id, names, command);
            }
            Holds::ScriptBegins { id, commands } => {
                for (number, command) in commands.into_iter().enumerate() {
                    let names = vec![Name::Call(id.clone()), Name::of_a_command(&command)];
                    self.begin(format!("{id}-{number}"), names, command);
                }
            }
            Holds::Answered { id } => {
                let call = Name::Call(id);
                while self.begun.take(&call).is_some() {}
            }
            Holds::TurnOver { how, .. } => self.end_turn(Some(how)),
            Holds::WentBack { turns } => {
                self.end_turn(None);
                // One of which only the end is known said more than stands here.
                self.is_whole &= turns <= self.turns.len();
                for _ in 0..turns.min(self.turns.len()) {
                    self.turns.pop_last();
                }
            }
        }
    }

    fn begin(&mut self, id: String, names: Vec<Name>, command: String) {
        let begun = Begun {
            id,
            names: names.clone(),
            command,
            at: self.at,
        };
        self.begun.hold(names, begun);
    }

    fn key(&self, of: &str) -> ItemKey {
        let known = self.turns.get(&self.began).map_or(0, Vec::len);
        ItemKey::new(format!("{of}-{}-{known}", self.began))
    }

    /// The open one, which begins where none is.
    fn turn(&mut self) -> ItemKey {
        if let Some(turn) = &self.open {
            return turn.clone();
        }
        self.began += 1;
        let turn = ItemKey::new(format!("turn-{}", self.began));
        self.open = Some(turn.clone());
        self.say(Said::Works { turn: turn.clone() });
        turn
    }

    fn end_turn(&mut self, how: Option<Ended>) {
        let begun = self.begun.take_all();
        let Some(turn) = self.open.take() else {
            return;
        };
        for one in begun {
            self.leave_behind(one, &turn, how == Some(Ended::Stopped));
        }
        // Each stands where it began, behind what was said by then.
        let said = self.turns.entry(self.began).or_default();
        said.sort_by_key(|heard| heard.at);
        self.say(Said::Rests {
            turn,
            how: how.unwrap_or(Ended::NotTold),
            last: LastWords::NotTold,
            left_running: RunsOn::Nothing,
        });
    }

    fn leave_behind(&mut self, one: Begun, turn: &ItemKey, is_stopped: bool) {
        let input = Map::from_iter([("command".to_owned(), Value::String(one.command))]);
        let (what, given) = self.given("Bash", &input);
        let id = ItemKey::new(one.id);
        let began = self.began;
        let heard = Heard {
            at: one.at,
            said: Said::Step {
                of: id.clone(),
                turn: turn.clone(),
                what,
                state: StepState::Runs,
                detail: given,
            },
        };
        self.turns.entry(began).or_default().push(heard);
        let left = LeftBehind {
            id,
            turn: turn.clone(),
            began,
            is_stopped,
        };
        self.left.hold(one.names, left);
    }

    /// The program that ran them is gone, and they with it.
    fn end_of_those_left(&mut self) {
        for one in self.left.take_all() {
            if self.turns.contains_key(&one.began) {
                let nothing = StepDetail::default();
                self.say_step(&one.id, &one.turn, None, StepState::Stopped, nothing);
            }
        }
    }

    fn given(&self, tool: &str, input: &Map<String, Value>) -> (Option<Step>, StepDetail) {
        let given = ToolGiven {
            tool,
            input,
            places: self.record.places,
        };
        // Nobody else knew the name of ours.
        let is_atlas = is_tool_of(tool, self.record.atlas_server);
        let detail = StepDetail {
            given: Some(Arc::new(wanted(&given))),
            ..StepDetail::default()
        };
        (Some(step(&given, is_atlas)), detail)
    }

    fn say_step(
        &mut self,
        of: &ItemKey,
        turn: &ItemKey,
        what: Option<Step>,
        state: StepState,
        detail: StepDetail,
    ) {
        self.say(Said::Step {
            of: of.clone(),
            turn: turn.clone(),
            what,
            state,
            detail,
        });
    }

    /// Whether that call ends one that its turn left behind. One that began in this turn is known no longer.
    fn end_of_a_left(&mut self, call: &Call) -> Option<LeftBehind> {
        let command = call.input.get("command").and_then(Value::as_str);
        let command = command.filter(|_| call.tool == "Bash");
        let names = [
            Some(Name::Call(call.id.clone())),
            command.map(Name::of_a_command),
        ];
        for name in names.iter().flatten() {
            if self.begun.take(name).is_some() {
                return None;
            }
            if let Some(left) = self.left.take(name) {
                return self.turns.contains_key(&left.began).then_some(left);
            }
        }
        None
    }

    fn call(&mut self, call: Call) {
        let left = self.end_of_a_left(&call);
        let of = ItemKey::new(call.id);
        let returned = StepDetail {
            returned: call.returned,
            ..StepDetail::default()
        };
        if let Some(left) = left {
            let state = call.state.after_a_stop(left.is_stopped);
            return self.say_step(&left.id, &left.turn, None, state, returned);
        }
        let turn = self.turn();
        let (what, given) = self.given(&call.tool, &call.input);
        self.say_step(&of, &turn, what, StepState::Runs, given);
        self.say_step(&of, &turn, None, call.state, returned);
    }
}
#[cfg(test)]
#[path = "record_tests.rs"]
mod tests;
