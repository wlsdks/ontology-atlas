//! What goes to the helper for a call that may, and what is written down of it: a line before an act goes
//! out and one after it, so nothing is done that the record does not know.

use std::time::{Duration, Instant};

use hand_rules::acts::HandAct;
use hand_rules::answers::Code;
use hand_rules::seen::{ActSeen, AsAsked, LookSeen, Outcome};
use hand_rules::wire::{AskOf, ToldOf, Why};

use crate::Desk;
use crate::agent_words::Answer;
use crate::at_work::Work;
use crate::atlas_hand::{Asked, Life, NoAnswer, answered};
use crate::calls::{Call, is_over};
use crate::desk::now_ms;
use crate::record_file::Began;
use crate::run::Run;
use crate::state::{AppName, HandPermission, HandWaits};
use crate::switch::Asker;
use crate::written::may_act;

/// The helper tells within a quarter of a second who is in front.
const KNOWS_THE_FRONT: Duration = Duration::from_secs(1);

const A_PASSWORD: &str =
    "Nothing was done. This is a field for a password, which you never fill in.";
const NOT_THIS_WAY: &str = "Nothing was done: this part cannot be used that way now, or it would \
                            bring the app in front of the person. Look again.";
const ANOTHER_WINDOW: &str = "Nothing was done: the app would do this in another of its windows than the one you worked in. \
     Bring that window forward with the app's Window menu, then look again.";
const NOT_TAKEN: &str = "Nothing was done: the app did not take it. Look again.";
const TOO_SLOW: &str = "Nothing was done: the app did not answer in time. It may be busy, or show more than can be read. \
     Look again once; if it is so again, tell the person and go on without it.";
const NOT_THE_PICKED: &str = "Nothing was done. The app that runs now is not the one the person allowed: it was replaced or \
     updated while it ran. They have to quit it and open it again. Do not reach it another way.";
const SEVERAL_PARTS: &str =
    "Nothing was done: more than one part has that name. Look again, and name its number as well.";

/// What a call is told that changed nothing and had no answer.
pub(crate) fn unanswered(why: NoAnswer) -> Answer {
    match why {
        NoAnswer::Gone => Code::RestartAtlas.into(),
        NoAnswer::Late => Answer::saying(Code::LookFirst, TOO_SLOW),
        NoAnswer::Never => Code::Never.into(),
        NoAnswer::TurnedOff => Code::TurnedOff.into(),
    }
}

/// An act that is out.
struct Sent {
    by: Life,
    asked: Asked,
}

impl Desk {
    /// For what changes nothing, so a helper that ended meanwhile is started and asked once more. One that was
    /// too slow would be too slow again.
    pub(crate) fn asks_again(&self, by: Asker, what: &AskOf) -> Result<(Life, ToldOf), NoAnswer> {
        for _ in 0..2 {
            if by == Asker::Agent && !self.board().switch.is_on() {
                return Err(NoAnswer::TurnedOff);
            }
            let living = self.hand().living();
            let life = self.hand().wake().ok_or(NoAnswer::Gone)?;
            let asked = self.sends_for(by, life, what.clone()).inspect_err(|_| {
                // Turned off while this call started it, when there was none yet to let go.
                if living != Some(life) {
                    self.hand().end(life);
                }
            })?;
            let Some(asked) = asked else {
                continue;
            };
            match answered(self.hand(), life, &asked, self.hand().answers_within()) {
                Ok(told) => return Ok((life, told)),
                Err(why @ (NoAnswer::Late | NoAnswer::Never | NoAnswer::TurnedOff)) => {
                    return Err(why);
                }
                Err(NoAnswer::Gone) => {}
            }
        }
        Err(NoAnswer::Gone)
    }

    /// A look whose turn is over is told to nobody, and counts for no other request.
    pub(crate) fn has_read(&self, call: &Call<'_>, by: Life, look: LookSeen) -> Result<(), Answer> {
        let mut board = self.board();
        if let Some(code) = is_over(&mut board, call.turn, call.cancelled) {
            return Err(code.into());
        }
        board.talk(call.turn.of).has_read(AppName::from(&call.app));
        let work = board.works.of_turn(call.turn, &call.app.copy.id);
        if let Some(run) = work.and_then(|work| work.run.as_mut()) {
            run.saw(by, look, now_ms());
        }
        Ok(())
    }

    pub(crate) fn acts(&self, call: &Call<'_>, act: &HandAct) -> Result<Answer, Answer> {
        // A stop in another conversation halts the one hand, so an act of this one that it kept from going
        // out goes out once more.
        for _ in 0..2 {
            let Sent { by, asked } = self.sends(call, act)?;
            let told = answered(self.hand(), by, &asked, self.hand().answers_within());
            let told = told.ok();
            self.writes_down(call, act, by, told.as_ref())?;
            match told {
                Some(ToldOf::Act { text, seen }) => {
                    return Ok(Answer::from(code_of(seen.outcome))
                        .with_words(&call.app.name, words(text, &seen)));
                }
                Some(ToldOf::Refused { why: Why::Stopped }) => {}
                Some(ToldOf::Refused { why }) => return Err(self.is_refused(call, why)),
                _ => return Err(Code::CannotTell.into()),
            }
        }
        Err(Code::LookFirst.into())
    }

    /// Under the lock a stop takes, so none can come between the last check and the line that goes out.
    fn sends(&self, call: &Call<'_>, act: &HandAct) -> Result<Sent, Answer> {
        let (of, id) = (call.turn.of, &call.app.copy.id);
        let looked_by = |run: &Run| {
            let living = self.hand().living().filter(|life| run.has_looked(*life));
            living.ok_or_else(|| Answer::from(Code::LookFirst))
        };
        self.goes_out_written(
            call,
            |run| looked_by(run).map(|_| run.next(act)),
            |board, _| {
                let by = looked_by(may_act(board, call)?)?;
                let what = AskOf::Act {
                    app: call.app.copy.clone(),
                    requirement: call.signature.requirement.clone(),
                    act: act.clone(),
                    while_in_front: board.talk(of).acts_in_front(id),
                };
                let asked = self.hand().send(by, what).ok_or(Code::LookFirst)?;
                if let Some(work) = board.works.of_turn(call.turn, id) {
                    work.sent = Some((by, asked.id));
                }
                Ok(Sent { by, asked })
            },
        )
    }

    /// What became of the act that went out, also when the person has pressed Stop since.
    fn writes_down(
        &self,
        call: &Call<'_>,
        act: &HandAct,
        by: Life,
        told: Option<&ToldOf>,
    ) -> Result<(), Answer> {
        let id = &call.app.copy.id;
        let (run, step) = {
            let mut board = self.board();
            let work = board.works.of_turn(call.turn, id).ok_or(Code::CannotTell)?;
            work.sent = None;
            if matches!(told, Some(ToldOf::Refused { .. })) {
                work.last_act_ms = work.acted_before_ms;
            }
            let run = work.run.as_mut().ok_or(Code::CannotTell)?;
            let step = match told {
                Some(ToldOf::Refused { .. }) => run.was_not_sent().map(Err),
                told => {
                    let seen = match told {
                        Some(ToldOf::Act { seen, .. }) => Some(seen.clone()),
                        _ => None,
                    };
                    run.became(act, by, seen, now_ms());
                    run.steps.last().cloned().map(Ok)
                }
            };
            let run = run.id;
            board.tell_work(call.turn.of, id);
            if matches!(step, Some(Err(_))) {
                board.was_kept_back(call.turn.of, id);
            }
            self.lets_the_helper_go(&board);
            (run, step)
        };
        match step {
            Some(Ok(step)) => self.writes(|file| file.step(run, &step)),
            Some(Err(unsent)) => self.writes(|file| file.unsent(run, unsent)),
            None => {}
        }
        Ok(())
    }

    /// The helper has sent nothing.
    pub(crate) fn is_refused(&self, call: &Call<'_>, why: Why) -> Answer {
        match why {
            Why::Never => Code::Never.into(),
            Why::NotRunning => {
                self.looks_anew(call, HandWaits::Nothing);
                Code::NotRunning.into()
            }
            Why::PermissionOff => {
                let mut board = self.board();
                board.set_permission(&call.app.copy.id, HandPermission::Off, None);
                board.waits(call.turn, &call.app, HandWaits::Permission, now_ms());
                Code::PermissionOff.into()
            }
            Why::InFront => self.waits_for_the_front(call),
            Why::NotThePicked => Answer::saying(Code::NotPicked, NOT_THE_PICKED),
            Why::Gone | Why::Stopped => Code::LookFirst.into(),
            Why::Ambiguous => Answer::saying(Code::LookFirst, SEVERAL_PARTS),
            Why::Secret => Answer::saying(Code::NothingChangedYet, A_PASSWORD),
            Why::NotOffered => Answer::saying(Code::NothingChangedYet, NOT_THIS_WAY),
            Why::OtherWindow => Answer::saying(Code::NothingChangedYet, ANOTHER_WINDOW),
            Why::Failed => Answer::saying(Code::NothingChangedYet, NOT_TAKEN),
        }
    }

    /// Whatever the person did in the app meanwhile, the agent has not seen it.
    fn waits_for_the_front(&self, call: &Call<'_>) -> Answer {
        self.looks_anew(call, HandWaits::Front);
        let began = Instant::now();
        let id = &call.app.copy.id;
        let left = self.held(call, Code::InFront, |board| {
            let may = board.talk(call.turn.of).acts_in_front(id);
            let has_left =
                began.elapsed() >= KNOWS_THE_FRONT && self.hand().is_in_front(id) != Some(true);
            (may || has_left).then_some(Ok(()))
        });
        match left {
            Ok(()) => {
                self.looks_anew(call, HandWaits::Nothing);
                Code::LookFirst.into()
            }
            Err(answer) => answer,
        }
    }

    fn looks_anew(&self, call: &Call<'_>, waits: HandWaits) {
        let mut board = self.board();
        let work = board.works.of_turn(call.turn, &call.app.copy.id);
        if let Some(run) = work.and_then(|work| work.run.as_mut()) {
            run.forget_the_look();
        }
        board.waits(call.turn, &call.app, waits, now_ms());
    }
}

pub(crate) fn began(work: &Work) -> Began {
    Began {
        conversation: work.of,
        app: work.app.copy.clone(),
        name: work.app.name.clone(),
        at_ms: work.run.as_ref().map_or(work.began_ms, |run| run.began_ms),
    }
}

const fn code_of(outcome: Outcome) -> Code {
    match outcome {
        Outcome::Changed => Code::Changed,
        Outcome::NothingChanged => Code::NothingChangedYet,
        Outcome::Unknown => Code::CannotTell,
    }
}

fn words(text: String, seen: &ActSeen) -> String {
    match &seen.as_asked {
        AsAsked::NotSo { now } => format!("{text}\nThe part now reads {now:?}")
            .trim()
            .to_owned(),
        _ => text,
    }
}

#[cfg(test)]
#[path = "presses_tests.rs"]
mod tests;
