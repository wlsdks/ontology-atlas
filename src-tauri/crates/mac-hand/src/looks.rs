//! A look, and the opening of an app that does not run. Opening one is an act: it can send mail or start a
//! call by itself, so it is written down like a press and held to all a press is. Only a turn whose acts
//! need no allow of their own opens one: what the person let go there was a look.

use std::time::{Duration, Instant};

use hand_rules::answers::Code;
use hand_rules::wire::{AskOf, ToldOf, Why};
use turn_door::Reach;

use crate::Desk;
use crate::agent_words::Answer;
use crate::calls::{Call, is_over};
use crate::desk::now_ms;
use crate::presses::unanswered;
use crate::state::HandWaits;
use crate::switch::Asker;
use crate::written::may_act;

/// An app that was opened shows its window by then.
const SHOWS_WITHIN: Duration = Duration::from_secs(20);
const LOOKS_AGAIN: Duration = Duration::from_millis(500);

const NOT_READ: &str = "The app did not let itself be read. Look again.";
const NOT_OPENED: &str = "Nothing was done: the app does not run, and in this request you may not open it. Ask the \
     person to open it, then look again.";

impl Desk {
    pub(crate) fn looks(&self, call: &Call<'_>) -> Result<Answer, Answer> {
        if let Some(answer) = self.reads(call)? {
            return Ok(answer);
        }
        self.opens(call)?;
        let is_over = is_over(&mut self.board(), call.turn, call.cancelled);
        // Off never waits for macOS, so an app may still open a moment after it, and its step says unknown.
        let answer = match is_over {
            Some(code) => Err(code.into()),
            None if self.parts().computer.open_behind(&call.app.copy.path) => {
                self.reads_once_shown(call)
            }
            None => Err(Code::NotRunning.into()),
        };
        self.was_opened(call, answer.is_ok());
        answer
    }

    /// `None` while the app does not run.
    fn reads(&self, call: &Call<'_>) -> Result<Option<Answer>, Answer> {
        let what = AskOf::Look {
            app: call.app.copy.clone(),
            requirement: call.signature.requirement.clone(),
        };
        match self.asks_again(Asker::Agent, &what) {
            Ok((by, ToldOf::Look { text, look })) => {
                self.has_read(call, by, look)?;
                Ok(Some(
                    Answer::from(Code::Looked).with_words(&call.app.name, text),
                ))
            }
            Ok((
                _,
                ToldOf::Refused {
                    why: Why::NotRunning,
                },
            )) => Ok(None),
            Ok((_, ToldOf::Refused { why })) => Err(self.is_refused(call, why)),
            Ok(_) => Err(Answer::saying(Code::LookFirst, NOT_READ)),
            Err(why) => Err(unanswered(why)),
        }
    }

    fn reads_once_shown(&self, call: &Call<'_>) -> Result<Answer, Answer> {
        let opened = Instant::now();
        loop {
            if let Some(answer) = self.reads(call)? {
                return Ok(answer);
            }
            if opened.elapsed() >= SHOWS_WITHIN {
                return Err(Code::NotRunning.into());
            }
            let mut board = self.wait(self.board(), LOOKS_AGAIN);
            if let Some(code) = is_over(&mut board, call.turn, call.cancelled) {
                return Err(code.into());
            }
        }
    }

    /// The line before it.
    fn opens(&self, call: &Call<'_>) -> Result<(), Answer> {
        if call.turn.may != Reach::Act {
            return Err(Answer::saying(Code::NotRunning, NOT_OPENED));
        }
        self.may_act_beside(call)?;
        self.board()
            .waits(call.turn, &call.app, HandWaits::Nothing, now_ms());
        self.goes_out_written(
            call,
            |run| Ok(run.next_opening(&call.app.name)),
            |board, _| may_act(board, call).map(|_| ()),
        )
    }

    fn was_opened(&self, call: &Call<'_>, is_read: bool) {
        let id = &call.app.copy.id;
        let step = {
            let mut board = self.board();
            let work = board.works.of_turn(call.turn, id);
            let run = work.and_then(|work| work.run.as_mut());
            let step = run.and_then(|run| Some((run.id, run.was_opened(is_read)?.clone())));
            board.tell_work(call.turn.of, id);
            step
        };
        if let Some((run, step)) = step {
            self.writes(|file| file.step(run, &step));
        }
    }
}
