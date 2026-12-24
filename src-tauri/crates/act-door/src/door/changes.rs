use std::io;
use std::sync::Arc;

use atlas_contract::{Act, DoorCode, FailureCode, OperationFailure, Retry};
use serde::Serialize;
use serde_json::Value;

use super::caught::{caught, let_go};
use super::{Door, NoRecord, OfferId};
use crate::act_log::Change;
use crate::{Became, Failure, Performs, Turn};

/// The proof an effect asks for: this target has its line on the disk, and was read again after that
/// and found as it was offered. Only the door makes one.
pub struct Cleared<'now, Target, Seen> {
    target: &'now Target,
    seen: &'now Seen,
    press: OfferId,
    turn: &'now Turn,
}

impl<'now, Target, Seen> Cleared<'now, Target, Seen> {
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

    /// The offer that was pressed, by which a later act names what this one did.
    pub fn press(&self) -> OfferId {
        self.press
    }
}

/// How the change of one target ended, as its caller is told.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "kebab-case")]
pub(crate) enum Ended {
    Done { did: Value },
    NotDone { failure: OperationFailure },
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

struct Outcome {
    ended: Ended,
    /// How the log says it.
    word: &'static str,
    /// The code of every target after this one, where what stopped it holds for them too.
    stops_the_rest: Option<DoorCode>,
    disk_error: Option<io::Error>,
}

impl Outcome {
    /// The offer is spent, so the same press never can: only a new offer helps.
    fn not_done(failure: &impl FailureCode) -> Self {
        Self {
            ended: Ended::NotDone {
                failure: OperationFailure {
                    retry: Retry::Never,
                    ..Failure::refused(failure).told()
                },
            },
            word: failure.code(),
            stops_the_rest: None,
            disk_error: None,
        }
    }

    fn last(code: DoorCode) -> Self {
        Self {
            stops_the_rest: Some(code),
            ..Self::not_done(&code)
        }
    }

    const fn unknown(stops_the_rest: Option<DoorCode>) -> Self {
        Self {
            ended: Ended::Unknown,
            word: "unknown",
            stops_the_rest,
            disk_error: None,
        }
    }
}

pub(super) fn make_changes<A: Act, P: Performs<A>>(
    door: &Door,
    turn: &Turn,
    performer: &P,
    offer: OfferId,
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
            Some(code) => Outcome::last(code),
            None => make_one::<A, P>(door, turn, performer, Change { offer, n }, target, seen),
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
        return Outcome::last(DoorCode::AtlasDefect);
    };
    let written = door.with_log(|log| log.will(change, A::NAME, &will));
    let mut outcome = match written {
        Ok(()) => look_and_perform::<A, P>(door, turn, performer, change, target, seen),
        Err(NoRecord { code, cause }) => Outcome {
            disk_error: cause,
            ..Outcome::last(code)
        },
    };
    // Nothing is taken back for an ending that cannot be written: the line then stands without one.
    if let Err(NoRecord { cause, .. }) = door.with_log(|log| log.became(change, outcome.word)) {
        outcome.disk_error = outcome.disk_error.or(cause);
    }
    outcome
}

/// The line stands. Nothing else makes a `Cleared`, and nothing comes between it and the second read
/// but the question whether Atlas closes.
fn look_and_perform<A: Act, P: Performs<A>>(
    door: &Door,
    turn: &Turn,
    performer: &P,
    change: Change,
    target: &P::Target,
    seen: &P::Seen,
) -> Outcome {
    let now = match caught(|| performer.look(target)) {
        Some(Ok(now)) => now,
        Some(Err(failure)) => {
            return caught(move || Outcome::not_done(&failure))
                .unwrap_or_else(|| Outcome::last(DoorCode::AtlasDefect));
        }
        None => return Outcome::last(DoorCode::AtlasDefect),
    };
    let outcome = match caught(|| now == *seen) {
        Some(true) => match door.closing() {
            Some(code) => Outcome::last(code),
            None => perform::<A, P>(
                performer,
                Cleared {
                    target,
                    seen: &now,
                    press: change.offer,
                    turn,
                },
            ),
        },
        Some(false) => Outcome::not_done(&DoorCode::TargetChanged),
        None => Outcome::last(DoorCode::AtlasDefect),
    };
    let_go(now);
    outcome
}

fn perform<A: Act, P: Performs<A>>(
    performer: &P,
    cleared: Cleared<'_, P::Target, P::Seen>,
) -> Outcome {
    let made = caught(|| match performer.perform(cleared) {
        Became::Done(did) => {
            let word = P::word(&did);
            serde_json::to_value(did).ok().map(|did| Outcome {
                ended: Ended::Done { did },
                word,
                stops_the_rest: None,
                disk_error: None,
            })
        }
        Became::NotDone(failure) => Some(Outcome::not_done(&failure)),
        Became::Unknown => Some(Outcome::unknown(None)),
    });
    made.flatten()
        .unwrap_or_else(|| Outcome::unknown(Some(DoorCode::AtlasDefect)))
}
