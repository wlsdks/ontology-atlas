use std::io;
use std::sync::Arc;

use atlas_contract::{Act, DoorCode, FailureCode};
use serde::Serialize;
use serde_json::Value;

use super::caught::{caught, let_go};
use super::{Door, NoRecord, OfferId};
use crate::act_log::{BegunBy, Change, LineStands, UNKNOWN};
use crate::{Became, EffectOf, Failure, Performs, Record, ToldFailure, Turn};

/// The proof an effect asks for: this target has its line on the disk, and was read again after that
/// and found as it was offered. Only the door makes one. With `LineFollows` for its `Line` that
/// line could not be written: `Performs::perform` does not take it, only what `REMOVES_REMADE`,
/// `ONLY_TAKES_AWAY` or `NEEDS_NO_LOG` names does.
pub struct Cleared<'now, Target, Seen, Line = LineStands> {
    target: &'now Target,
    seen: &'now Seen,
    press: OfferId,
    turn: &'now Turn,
    line: Line,
    door: &'now Door,
    change: Change,
}

impl<Target, Seen> Cleared<'_, Target, Seen> {
    /// Adds what the act found out on the way to its line, before it goes on: a later start that finds
    /// the change without an ending tells it with the rest. It is on the disk when this answers `Ok`.
    pub fn also_recorded(&self, found: &Record) -> Result<(), DoorCode> {
        let written = self.door.with_log(|log| log.also(self.change, found));
        written.map_err(|NoRecord { code, .. }| code)
    }
}

impl<'now, Target, Seen, Line> Cleared<'now, Target, Seen, Line> {
    pub fn target(&self) -> &'now Target {
        self.target
    }

    /// As it was read just now.
    pub fn seen(&self) -> &'now Seen {
        self.seen
    }

    /// The turn its press holds, for a change that a command makes too.
    pub fn turn(&self) -> &Turn {
        self.turn
    }

    /// Runs the slow part of a change, on what no other change can reach any more, while others take
    /// their turn. Without the turn afterwards, the rest of the change is not made.
    pub fn out_of_turn<T>(self, work: impl FnOnce() -> T) -> (T, Result<Self, DoorCode>) {
        let (answer, held) = self.turn.step_aside(work);
        (answer, held.map(|()| self))
    }

    /// The proof of its line, for a change that is made where the door does not reach.
    pub fn into_line(self) -> Line {
        self.line
    }

    /// The offer that was pressed, by which a later act names what this one did.
    pub fn press(&self) -> OfferId {
        self.press
    }
}

/// How the change of one target ended, as its caller is told.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Ended {
    #[serde(flatten)]
    how: How,
    /// Its line could not be written before the change, nor afterwards.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    is_unrecorded: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "kebab-case")]
enum How {
    Done { did: Value },
    NotDone { failure: ToldFailure },
    Unknown,
}

/// What a caller hears while a press runs: the door turns to a target, and it ended.
#[derive(Debug, Clone, Serialize)]
pub struct Step {
    /// The offer's targets are counted from 0.
    n: usize,
    /// `null` as the door turns to it.
    became: Option<Ended>,
    #[serde(skip)]
    disk_error: Option<Arc<io::Error>>,
}

impl Step {
    /// What the disk answered where a line of this target could not be written. An error's text may
    /// name a path: a log takes its kind and number.
    pub fn disk_error(&self) -> Option<&io::Error> {
        self.disk_error.as_deref()
    }
}

pub type OnStep = Box<dyn Fn(Step) + Send>;

impl From<How> for Ended {
    fn from(how: How) -> Self {
        Self {
            how,
            is_unrecorded: false,
        }
    }
}

struct Outcome {
    ended: Ended,
    /// How the log says it.
    word: &'static str,
    after: Record,
    /// The code of every target after this one, where what stopped it holds for them too.
    stops_the_rest: Option<DoorCode>,
    disk_error: Option<io::Error>,
}

impl Outcome {
    /// The offer is spent, so the same press never can: only a new offer helps.
    fn not_done(offer: OfferId, failure: &impl FailureCode) -> Self {
        Self {
            ended: How::NotDone {
                failure: Failure::refused(failure).told_of(offer.into()).for_good(),
            }
            .into(),
            word: failure.code(),
            after: Record::default(),
            stops_the_rest: None,
            disk_error: None,
        }
    }

    fn last(offer: OfferId, code: DoorCode) -> Self {
        Self {
            stops_the_rest: Some(code),
            ..Self::not_done(offer, &code)
        }
    }

    fn unknown(stops_the_rest: Option<DoorCode>) -> Self {
        Self {
            ended: How::Unknown.into(),
            word: UNKNOWN,
            after: Record::default(),
            stops_the_rest,
            disk_error: None,
        }
    }
}

pub(super) fn make_changes<A: Act, P: Performs<A>>(
    door: &Door,
    turn: &Turn,
    performer: &P,
    (offer, by): (OfferId, BegunBy),
    targets: &[(P::Target, P::Seen)],
    on_step: &OnStep,
) -> Arc<[Ended]> {
    // Telling a step never decides what becomes of the changes.
    let tell = |step| caught(|| on_step(step));
    let mut stopped: Option<DoorCode> = None;
    let mut all = Vec::with_capacity(targets.len());
    for (n, (target, seen)) in targets.iter().enumerate() {
        tell(Step {
            n,
            became: None,
            disk_error: None,
        });
        // A change before this one may have let its turn go and not been given it again.
        let has_no_turn = || (!turn.is_held()).then_some(DoorCode::Busy);
        let outcome = match stopped.or_else(|| door.closing()).or_else(has_no_turn) {
            Some(code) => Outcome::last(offer, code),
            None => make_one::<A, P>(
                door,
                turn,
                performer,
                Change {
                    offer,
                    n,
                    of: targets.len(),
                    by,
                },
                target,
                seen,
            ),
        };
        stopped = outcome.stops_the_rest;
        tell(Step {
            n,
            became: Some(outcome.ended.clone()),
            disk_error: outcome.disk_error.map(Arc::new),
        });
        all.push(outcome.ended);
    }
    all.into()
}

fn make_one<A: Act, P: Performs<A>>(
    door: &Door,
    turn: &Turn,
    performer: &P,
    change: Change,
    target: &P::Target,
    seen: &P::Seen,
) -> Outcome {
    let Some(will) = caught(|| P::recorded(target, seen)) else {
        return Outcome::last(change.offer, DoorCode::AtlasDefect);
    };
    let written = door.with_log(|log| log.will(change, A::NAME, &will));
    let mut outcome = match written {
        Ok(stands) => look_and_perform::<A, P, _>(
            door,
            turn,
            performer,
            change,
            target,
            seen,
            (P::perform, stands),
        ),
        Err(no_record) => match no_record.allows::<A, P>() {
            Some(removes) => {
                let outcome = look_and_perform::<A, P, _>(
                    door, turn, performer, change, target, seen, removes,
                );
                return recorded_afterwards(door, change, A::NAME, &will, outcome);
            }
            None => Outcome {
                disk_error: no_record.cause,
                ..Outcome::last(change.offer, no_record.code)
            },
        },
    };
    // Nothing is taken back for an ending that cannot be written: the line then stands without one.
    let written = door.with_log(|log| log.became(change, outcome.word, &outcome.after));
    if let Err(NoRecord { cause, .. }) = written {
        outcome.disk_error = outcome.disk_error.or(cause);
    }
    outcome
}

/// The next target is still begun without this line: it asks for its own.
fn recorded_afterwards(
    door: &Door,
    change: Change,
    act: &'static str,
    will: &Record,
    mut outcome: Outcome,
) -> Outcome {
    let written =
        door.with_log(|log| log.afterwards(change, act, will, outcome.word, &outcome.after));
    if let Err(NoRecord { cause, .. }) = written {
        outcome.ended.is_unrecorded = true;
        outcome.disk_error = cause;
    }
    outcome
}

/// Nothing else makes a `Cleared`, and nothing comes between it and the second read but the question
/// whether Atlas closes.
fn look_and_perform<A: Act, P: Performs<A>, Line>(
    door: &Door,
    turn: &Turn,
    performer: &P,
    change: Change,
    target: &P::Target,
    seen: &P::Seen,
    (effect, line): (EffectOf<A, P, Line>, Line),
) -> Outcome {
    let now = match caught(|| performer.look(target)) {
        Some(Ok(now)) => now,
        Some(Err(failure)) => {
            return caught(move || Outcome::not_done(change.offer, &failure))
                .unwrap_or_else(|| Outcome::last(change.offer, DoorCode::AtlasDefect));
        }
        None => return Outcome::last(change.offer, DoorCode::AtlasDefect),
    };
    let outcome = match caught(|| now == *seen) {
        Some(true) => match door.closing() {
            Some(code) => Outcome::last(change.offer, code),
            None => perform::<A, P, _>(
                performer,
                effect,
                Cleared {
                    target,
                    seen: &now,
                    press: change.offer,
                    turn,
                    line,
                    door,
                    change,
                },
            ),
        },
        Some(false) => Outcome::not_done(change.offer, &DoorCode::TargetChanged),
        None => Outcome::last(change.offer, DoorCode::AtlasDefect),
    };
    let_go(now);
    outcome
}

fn perform<A: Act, P: Performs<A>, Line>(
    performer: &P,
    effect: EffectOf<A, P, Line>,
    cleared: Cleared<'_, P::Target, P::Seen, Line>,
) -> Outcome {
    let offer = cleared.press();
    let made = caught(|| match effect(performer, cleared) {
        Became::Done(did) => {
            let (word, after) = (P::word(&did), P::recorded_after(&did));
            serde_json::to_value(did).ok().map(|did| Outcome {
                ended: How::Done { did }.into(),
                word,
                after,
                stops_the_rest: None,
                disk_error: None,
            })
        }
        Became::NotDone(failure) => Some(Outcome::not_done(offer, &failure)),
        Became::Unknown => Some(Outcome::unknown(None)),
    });
    made.flatten()
        .unwrap_or_else(|| Outcome::unknown(Some(DoorCode::AtlasDefect)))
}
