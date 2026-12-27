//! What goes to the record on the disk, and when. A flush may take seconds, so no board is held over one: a
//! stop is through at once, and whoever has written looks at the board again before anything goes out.

use std::io;

use hand_rules::answers::Code;
use hand_rules::ending::HandStep;
use uuid::Uuid;

use crate::Desk;
use crate::agent_words::Answer;
use crate::board::Board;
use crate::calls::{Call, is_over};
use crate::desk::now_ms;
use crate::presses::began;
use crate::record_file::{Began, RecordFile};
use crate::run::Run;

const NOT_WRITTEN: &str =
    "Nothing was done: Atlas cannot write its record on the disk now, and acts only with one.";

/// An act that is decided on and has not gone out.
pub(crate) struct Planned {
    pub(crate) run: Uuid,
    /// Until the first line of the run is on the disk.
    began: Option<Began>,
    pub(crate) step: HandStep,
}

/// The run of this call, if it may still act. Asked again right before an act goes out.
pub(crate) fn may_act<'a>(board: &'a mut Board, call: &Call<'_>) -> Result<&'a mut Run, Answer> {
    if let Some(code) = is_over(board, call.turn, call.cancelled) {
        return Err(code.into());
    }
    if !board.may_use(call.turn.of, &call.app.copy, &call.signature.requirement) {
        return Err(Code::NotPicked.into());
    }
    let work = board.works.of_turn(call.turn, &call.app.copy.id);
    let run = work.and_then(|work| work.run.as_mut());
    run.ok_or_else(|| Code::LookFirst.into())
}

impl Desk {
    /// Lets `goes_out` have the board once the line before the act is on the disk. An act that is not
    /// written down is not done, and one that does not go out after all is written down as that.
    pub(crate) fn goes_out_written<T>(
        &self,
        call: &Call<'_>,
        plan: impl FnOnce(&Run) -> Result<HandStep, Answer>,
        goes_out: impl FnOnce(&mut Board, &HandStep) -> Result<T, Answer>,
    ) -> Result<T, Answer> {
        let Planned { run, began, step } = self.plans(call, plan)?;
        self.writes_before(run, began.as_ref(), &step)
            .map_err(|()| Answer::saying(Code::NothingChangedYet, NOT_WRITTEN))?;
        let went = {
            let mut board = self.board();
            if let Some(work) = board.works.of_turn(call.turn, &call.app.copy.id)
                && let Some(run) = work.run.as_mut()
            {
                run.is_kept = true;
            }
            let went = goes_out(&mut board, &step);
            if went.is_ok()
                && let Some(work) = board.works.of_turn(call.turn, &call.app.copy.id)
                && let Some(run) = work.run.as_mut()
            {
                run.sent(step.clone());
                work.acted_before_ms = work.last_act_ms;
                work.last_act_ms = now_ms();
                board.tell_work(call.turn.of, &call.app.copy.id);
            }
            went
        };
        if went.is_err() {
            self.writes(|file| file.unsent(run, step.n));
        }
        went
    }

    fn plans(
        &self,
        call: &Call<'_>,
        plan: impl FnOnce(&Run) -> Result<HandStep, Answer>,
    ) -> Result<Planned, Answer> {
        let mut board = self.board();
        let run = may_act(&mut board, call)?;
        let step = plan(run)?;
        let (run, is_kept) = (run.id, run.is_kept);
        let work = board.works.of_turn(call.turn, &call.app.copy.id);
        let began = work.filter(|_| !is_kept).map(|work| began(work));
        Ok(Planned { run, began, step })
    }

    fn writes_before(&self, run: Uuid, began: Option<&Began>, step: &HandStep) -> Result<(), ()> {
        let mut record = self.record();
        if record.is_none() {
            *record = self.open_record().map(|(file, _)| file);
        }
        let file = record.as_mut().ok_or(())?;
        let written = began.map_or(Ok(()), |began| file.began(run, began));
        written
            .and_then(|()| file.step(run, step))
            .map_err(|error| {
                log::warn!("an act of the hand is not written down, and not done: {error}");
                *record = None;
            })
    }

    /// What came after an act. Where it is not written, the line before it stands and says that nobody can
    /// tell.
    pub(crate) fn writes(&self, line: impl FnOnce(&mut RecordFile) -> io::Result<()>) {
        let mut record = self.record();
        if let Some(Err(error)) = record.as_mut().map(line) {
            log::warn!("what the hand did is not written down to its end: {error}");
            *record = None;
        }
    }

    /// Also while Atlas runs, which may be for months.
    pub(crate) fn trims_the_record(&self) {
        let now = now_ms();
        let gone = {
            let mut record = self.record();
            if record.as_ref().is_some_and(|file| file.holds_too_much(now)) {
                // It holds the lock of the file until it is gone.
                *record = None;
                let opened = self.open_record();
                opened.map(|(file, found)| {
                    *record = Some(file);
                    found.gone
                })
            } else {
                None
            }
        };
        self.board().forget_records(&gone.unwrap_or_default(), now);
    }
}
