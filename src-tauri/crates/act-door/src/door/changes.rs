use std::panic::{AssertUnwindSafe, catch_unwind};
use std::sync::Arc;

use atlas_contract::{Act, DoorCode, FailureCode, OperationFailure};
use serde::Serialize;
use serde_json::Value;

use super::{Door, OfferId};
use crate::act_log::Change;
use crate::{Became, Failure, Performs};

/// The proof an effect asks for: this target has its line on the disk, and was read again after that
/// and found as it was offered. Only the door makes one.
pub struct Cleared<'now, Target, Seen> {
    target: &'now Target,
    seen: &'now Seen,
    press: OfferId,
}

impl<Target, Seen> Cleared<'_, Target, Seen> {
    pub fn target(&self) -> &Target {
        self.target
    }

    /// As it was read just now.
    pub fn seen(&self) -> &Seen {
        self.seen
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
}

pub type OnStep = Box<dyn Fn(Step) + Send>;

struct Outcome {
    ended: Ended,
    /// How the log says it.
    word: &'static str,
    /// The code of every target after this one, where what stopped it holds for them too.
    stops_the_rest: Option<DoorCode>,
}

impl Outcome {
    fn not_done(failure: &impl FailureCode) -> Self {
        Self {
            ended: Ended::NotDone {
                failure: Failure::refused(failure).told(),
            },
            word: failure.code(),
            stops_the_rest: None,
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
        }
    }
}

fn caught<T>(work: impl FnOnce() -> T) -> Option<T> {
    catch_unwind(AssertUnwindSafe(work)).ok()
}

pub(super) fn make_changes<A: Act, P: Performs<A>>(
    door: &Door,
    performer: &P,
    offer: OfferId,
    targets: &[(P::Target, P::Seen)],
    on_step: &OnStep,
) -> Arc<[Ended]> {
    // Telling a step never decides what becomes of the changes.
    let tell = |n, became| caught(|| on_step(Step { n, became }));
    let mut stopped: Option<DoorCode> = None;
    let mut all = Vec::with_capacity(targets.len());
    for (n, (target, seen)) in targets.iter().enumerate() {
        tell(n, None);
        let outcome = match stopped.or_else(|| door.closing()) {
            Some(code) => Outcome::last(code),
            None => make_one::<A, P>(door, performer, Change { offer, n }, target, seen),
        };
        stopped = outcome.stops_the_rest;
        tell(n, Some(outcome.ended.clone()));
        all.push(outcome.ended);
    }
    all.into()
}

fn make_one<A: Act, P: Performs<A>>(
    door: &Door,
    performer: &P,
    change: Change,
    target: &P::Target,
    seen: &P::Seen,
) -> Outcome {
    let Some(will) = caught(|| P::recorded(target, seen)) else {
        return Outcome::last(DoorCode::AtlasDefect);
    };
    let written = door.with_log(|log| log.will(change, A::NAME, &will));
    let outcome = match written {
        Ok(()) => look_and_perform::<A, P>(door, performer, change, target, seen),
        Err(code) => Outcome::last(code),
    };
    // Nothing is taken back for an ending that cannot be written: the line then stands without one.
    let _ = door.with_log(|log| log.became(change, outcome.word));
    outcome
}

/// The line stands. Nothing else calls `perform`, and nothing comes between it and the second read
/// but the question whether Atlas closes.
fn look_and_perform<A: Act, P: Performs<A>>(
    door: &Door,
    performer: &P,
    change: Change,
    target: &P::Target,
    seen: &P::Seen,
) -> Outcome {
    let looked = caught(|| match performer.look(target) {
        Ok(now) if now == *seen => Ok(now),
        Ok(_) => Err(Outcome::not_done(&DoorCode::TargetChanged)),
        Err(failure) => Err(Outcome::not_done(&failure)),
    });
    let now = match looked {
        Some(Ok(now)) => now,
        Some(Err(outcome)) => return outcome,
        None => return Outcome::last(DoorCode::AtlasDefect),
    };
    if let Some(code) = door.closing() {
        return Outcome::last(code);
    }
    let cleared = Cleared {
        target,
        seen: &now,
        press: change.offer,
    };
    let made = caught(|| match performer.perform(cleared) {
        Became::Done(did) => {
            let word = P::word(&did);
            serde_json::to_value(did).ok().map(|did| Outcome {
                ended: Ended::Done { did },
                word,
                stops_the_rest: None,
            })
        }
        Became::NotDone(failure) => Some(Outcome::not_done(&failure)),
        Became::Unknown => Some(Outcome::unknown(None)),
    });
    made.flatten()
        .unwrap_or_else(|| Outcome::unknown(Some(DoorCode::AtlasDefect)))
}
