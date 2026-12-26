//! A look, and the opening of an app that does not run. Opening one is an act: it can send mail or start a
//! call by itself, so it is written down like a press, and a turn that only reads does without it.

use std::time::{Duration, Instant};

use hand_rules::answers::Code;
use hand_rules::wire::{AskOf, ToldOf, Why};
use turn_door::Reach;

use crate::Desk;
use crate::agent_words::Answer;
use crate::calls::{Call, is_over};
use crate::desk::now_ms;
use crate::presses::began;

/// An app that was opened shows its window by then.
const SHOWS_WITHIN: Duration = Duration::from_secs(20);
const LOOKS_AGAIN: Duration = Duration::from_millis(500);

const NOT_READ: &str = "The app did not let itself be read. Look again.";
const NOT_OPENED: &str =
    "Nothing was done: the app does not run, and in this request you may not open it.";

impl Desk {
    pub(crate) fn looks(&self, call: &Call<'_>) -> Result<Answer, Answer> {
        if let Some(answer) = self.reads(call)? {
            return Ok(answer);
        }
        self.opens(call)?;
        let is_open = self.parts().computer.open_behind(&call.app.copy.path);
        let answer = if is_open {
            self.reads_once_shown(call)
        } else {
            Err(Code::NotRunning.into())
        };
        self.was_opened(call, answer.is_ok());
        answer
    }

    /// `None` while the app does not run.
    fn reads(&self, call: &Call<'_>) -> Result<Option<Answer>, Answer> {
        let what = AskOf::Look {
            app: call.app.copy.clone(),
            requirement: self.board().requirement_of(&call.app.copy),
        };
        match self.asks_again(&what) {
            Some((by, ToldOf::Look { text, look })) => {
                self.has_read(call, by, look);
                Ok(Some(
                    Answer::from(Code::Looked).with_words(&call.app.name, text),
                ))
            }
            Some((
                _,
                ToldOf::Refused {
                    why: Why::NotRunning,
                },
            )) => Ok(None),
            Some((_, ToldOf::Refused { why })) => Err(self.is_refused(call, why)),
            Some(_) => Err(Answer::saying(Code::LookFirst, NOT_READ)),
            None => Err(Code::RestartAtlas.into()),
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

    /// The line before it, and the last check.
    fn opens(&self, call: &Call<'_>) -> Result<(), Answer> {
        if call.turn.may == Reach::Look {
            return Err(Answer::saying(Code::NotRunning, NOT_OPENED));
        }
        let (of, id) = (call.turn.of, &call.app.copy.id);
        let mut held = self.board();
        let board = &mut *held;
        if let Some(code) = is_over(board, call.turn, call.cancelled) {
            return Err(code.into());
        }
        let work = board.works.of_mut(of, id).ok_or(Code::LookFirst)?;
        let began = began(work);
        let run = work.run.as_mut().ok_or(Code::LookFirst)?;
        let step = run.next_opening(&call.app.name);
        self.writes_before(&mut board.file, run, &began, &step)?;
        run.sent(step);
        work.last_act_ms = now_ms();
        board.tell_work(of, id);
        Ok(())
    }

    fn was_opened(&self, call: &Call<'_>, is_read: bool) {
        let (of, id) = (call.turn.of, &call.app.copy.id);
        let mut held = self.board();
        let board = &mut *held;
        let work = board.works.of_mut(of, id);
        let Some(run) = work.and_then(|work| work.run.as_mut()) else {
            return;
        };
        let run_id = run.id;
        if let Some((step, file)) = run.was_opened(is_read).zip(board.file.as_mut())
            && let Err(error) = file.step(run_id, step)
        {
            log::warn!("the opening of an app is not written down to its end: {error}");
            board.file = None;
        }
        board.tell_work(of, id);
    }
}
