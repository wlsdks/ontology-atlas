//! The file Codex keeps of a conversation: what was said before anybody here heard it, and, while a turn runs,
//! the words that no hook tells.

use std::collections::BTreeMap;
use std::path::Path;
use std::sync::Arc;

use agent_talk::program::{FollowsRecord, Record, Report, ToolGiven};
use agent_talk::{
    Earlier, Ended, Heard, ItemKey, LastWords, Part, PartPlace, RunsOn, Said, SaidAt, SessionName,
    StepDetail, StepState, Written,
};

use super::kept::{Call, Holds, Line, read};
use super::step::{is_tool_of, step, wanted};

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
            Holds::Person { .. } | Holds::Begins { .. } | Holds::WentBack { .. } => return None,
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
            Holds::Begins { session, is_whole } => {
                (session == record.session.as_str()).then_some(*is_whole)
            }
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
    let mut heard = vec![telling.opens()];
    heard.extend(telling.turns.into_values().flatten());
    heard
}

struct Telling<'a> {
    record: &'a Record<'a>,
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
            Holds::TurnOver { how, .. } => self.end_turn(Some(how)),
            Holds::WentBack { turns } => {
                self.end_turn(None);
                for _ in 0..turns {
                    // One of which only the end is known said more than stands here.
                    self.is_whole &= self.turns.pop_last().is_some();
                }
            }
        }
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
        let Some(turn) = self.open.take() else {
            return;
        };
        self.say(Said::Rests {
            turn,
            how: how.unwrap_or(Ended::NotTold),
            last: LastWords::NotTold,
            left_running: RunsOn::Nothing,
        });
    }

    fn call(&mut self, call: Call) {
        let turn = self.turn();
        let given = ToolGiven {
            tool: &call.tool,
            input: &call.input,
            places: self.record.places,
        };
        // Nobody else knew the name of ours.
        let is_atlas = is_tool_of(&call.tool, self.record.atlas_server);
        let what = Some(step(&given, is_atlas));
        let given = Some(Arc::new(wanted(&given)));
        let of = ItemKey::new(call.id);
        for (state, what, detail) in [
            (
                StepState::Runs,
                what,
                StepDetail {
                    given,
                    returned: None,
                },
            ),
            (
                call.state,
                None,
                StepDetail {
                    given: None,
                    returned: call.returned,
                },
            ),
        ] {
            self.say(Said::Step {
                of: of.clone(),
                turn: turn.clone(),
                what,
                state,
                detail,
            });
        }
    }
}

#[cfg(test)]
#[path = "record_tests.rs"]
mod tests;
