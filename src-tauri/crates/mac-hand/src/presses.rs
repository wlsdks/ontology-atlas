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
use crate::atlas_hand::{Asked, Life, answered};
use crate::calls::{Call, is_over};
use crate::desk::now_ms;
use crate::record_file::Began;
use crate::state::{AppName, HandPermission, HandWaits};

/// A large app is read in some seconds. A helper that takes longer hangs, and is ended.
pub(crate) const ANSWERS_WITHIN: Duration = Duration::from_secs(30);
/// An app that was opened shows its window by then.
const SHOWS_WITHIN: Duration = Duration::from_secs(20);
const LOOKS_AGAIN: Duration = Duration::from_millis(500);
/// The helper tells within a quarter of a second who is in front.
const KNOWS_THE_FRONT: Duration = Duration::from_secs(1);

const NOT_WRITTEN: &str =
    "Nothing was done: Atlas cannot write its record on the disk now, and acts only with one.";
const A_PASSWORD: &str =
    "Nothing was done. This is a field for a password, which you never fill in.";
const NOT_THIS_WAY: &str = "Nothing was done: this part cannot be used that way now, or it would \
                            bring the app in front of the person. Look again.";
const NOT_TAKEN: &str = "Nothing was done: the app did not take it. Look again.";
const SEVERAL_PARTS: &str =
    "Nothing was done: more than one part has that name. Look again, and name its number as well.";
const NOT_READ: &str = "The app did not let itself be read. Look again.";

/// An act that is out.
struct Sent {
    by: Life,
    asked: Asked,
}

impl Desk {
    /// For what changes nothing, so a helper that ended meanwhile is started and asked once more.
    pub(crate) fn asks_again(&self, what: &AskOf) -> Option<(Life, ToldOf)> {
        (0..2).find_map(|_| {
            let life = self.hand().wake()?;
            let asked = self.hand().send(life, what.clone())?;
            let told = answered(self.hand(), life, &asked, ANSWERS_WITHIN)?;
            Some((life, told))
        })
    }

    pub(crate) fn looks(&self, call: &Call<'_>) -> Result<Answer, Answer> {
        let app = &call.app;
        let mut opened: Option<Instant> = None;
        loop {
            let what = AskOf::Look {
                app: app.copy.clone(),
                requirement: self.board().requirement_of(&app.copy),
            };
            match self.asks_again(&what) {
                Some((by, ToldOf::Look { text, look })) => {
                    self.has_read(call, by, look);
                    return Ok(Answer::from(Code::Looked).with_words(&app.name, text));
                }
                Some((
                    _,
                    ToldOf::Refused {
                        why: Why::NotRunning,
                    },
                )) => match opened {
                    None if self.parts().computer.open_behind(&app.copy.path) => {
                        opened = Some(Instant::now());
                    }
                    Some(at) if at.elapsed() < SHOWS_WITHIN => {}
                    _ => return Err(Code::NotRunning.into()),
                },
                Some((_, ToldOf::Refused { why })) => return Err(self.is_refused(call, why)),
                Some(_) => return Err(Answer::saying(Code::LookFirst, NOT_READ)),
                None => return Err(Code::RestartAtlas.into()),
            }
            let mut board = self.wait(self.board(), LOOKS_AGAIN);
            if let Some(code) = is_over(&mut board, call.turn, call.cancelled) {
                return Err(code.into());
            }
        }
    }

    fn has_read(&self, call: &Call<'_>, by: Life, look: LookSeen) {
        let mut board = self.board();
        board.talk(call.turn.of).has_read(AppName::from(&call.app));
        let work = board.works.of_mut(call.turn.of, &call.app.copy.id);
        if let Some(run) = work.and_then(|work| work.run.as_mut()) {
            run.saw(by, look, now_ms());
        }
    }

    pub(crate) fn acts(&self, call: &Call<'_>, act: &HandAct) -> Result<Answer, Answer> {
        // A stop in another conversation halts the one hand, so an act of this one that it kept from going
        // out goes out once more.
        for _ in 0..2 {
            let Sent { by, asked } = self.sends(call, act)?;
            let told = answered(self.hand(), by, &asked, ANSWERS_WITHIN);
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
        let mut held = self.board();
        let board = &mut *held;
        if let Some(code) = is_over(board, call.turn, call.cancelled) {
            return Err(code.into());
        }
        if !board.may_use(of, &call.app.copy) {
            return Err(Code::NotPicked.into());
        }
        let while_in_front = board.talk(of).acts_in_front(id);
        let requirement = board.requirement_of(&call.app.copy);
        let work = board.works.of_mut(of, id).ok_or(Code::LookFirst)?;
        let began = began(work);
        let run = work.run.as_mut().ok_or(Code::LookFirst)?;
        let by = self.hand().living().filter(|life| run.has_looked(*life));
        let by = by.ok_or(Code::LookFirst)?;

        let step = run.next(act);
        if board.file.is_none() {
            board.file = self.open_records().map(|(file, _)| file);
        }
        let not_written = || Answer::saying(Code::NothingChangedYet, NOT_WRITTEN);
        let file = board.file.as_mut().ok_or_else(not_written)?;
        let written = if run.is_kept {
            Ok(())
        } else {
            file.began(run.id, &began)
        };
        if let Err(error) = written.and_then(|()| file.step(run.id, &step)) {
            log::warn!("an act of the hand is not written down, and not done: {error}");
            board.file = None;
            return Err(not_written());
        }
        run.is_kept = true;
        let what = AskOf::Act {
            app: call.app.copy.clone(),
            requirement,
            act: act.clone(),
            while_in_front,
        };
        let Some(asked) = self.hand().send(by, what) else {
            let _ = file.unsent(run.id, step.n);
            return Err(Code::LookFirst.into());
        };
        run.sent(step);
        work.sent = Some(asked.id);
        work.last_act_ms = now_ms();
        board.tell_work(of, id);
        Ok(Sent { by, asked })
    }

    /// What became of the act that went out, also when the person has pressed Stop since.
    fn writes_down(
        &self,
        call: &Call<'_>,
        act: &HandAct,
        by: Life,
        told: Option<&ToldOf>,
    ) -> Result<(), Answer> {
        let (of, id) = (call.turn.of, &call.app.copy.id);
        let mut held = self.board();
        let board = &mut *held;
        let work = board.works.of_mut(of, id).ok_or(Code::CannotTell)?;
        work.sent = None;
        let run = work.run.as_mut().ok_or(Code::CannotTell)?;
        let file = board.file.as_mut();
        let written = match told {
            Some(ToldOf::Refused { .. }) => {
                let unsent = run.was_not_sent();
                file.zip(unsent).map(|(file, n)| file.unsent(run.id, n))
            }
            told => {
                let seen = match told {
                    Some(ToldOf::Act { seen, .. }) => Some(seen.clone()),
                    _ => None,
                };
                run.became(act, by, seen, now_ms());
                let step = run.steps.last();
                file.zip(step).map(|(file, step)| file.step(run.id, step))
            }
        };
        if let Some(Err(error)) = written {
            // The line before it stands, and says that nobody can tell.
            log::warn!("what became of an act of the hand is not written down: {error}");
            board.file = None;
        }
        board.tell_work(of, id);
        Ok(())
    }

    /// The helper has sent nothing.
    fn is_refused(&self, call: &Call<'_>, why: Why) -> Answer {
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
            Why::NotThePicked | Why::Gone | Why::Stopped => Code::LookFirst.into(),
            Why::Ambiguous => Answer::saying(Code::LookFirst, SEVERAL_PARTS),
            Why::Secret => Answer::saying(Code::NothingChangedYet, A_PASSWORD),
            Why::NotOffered => Answer::saying(Code::NothingChangedYet, NOT_THIS_WAY),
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
        let work = board.works.of_mut(call.turn.of, &call.app.copy.id);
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
