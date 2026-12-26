use std::time::{Duration, Instant};

use hand_rules::ending::HowItEnded;
use hand_rules::names::BundleId;
use hand_rules::seen::LookSeen;
use hand_rules::wire::{AskOf, ToldOf};
use turn_door::{AskedBy, Turn};

use crate::Desk;
use crate::atlas_hand::Life;
use crate::desk::now_ms;
use crate::presses::{ANSWERS_WITHIN, began};
use crate::record_file::Ended;
use crate::records::record;
use crate::run::{Run, RunEnded};
use crate::state::HandWaits;

const LOOKS_AGAIN: Duration = Duration::from_millis(200);

impl Desk {
    pub(crate) fn begins(&self, turn: Turn) {
        // Whoever holds the conversation may have lost the end of the turn before.
        let unended = self.board().talk(turn.of).open_turn();
        if let Some(unended) = unended.filter(|open| open.id != turn.id) {
            self.is_over(unended);
        }
        let mut board = self.board();
        board.talk(turn.of).begin(turn);
        if turn.by == AskedBy::Person {
            // It asked about the request before.
            board.close_asks(|ask| ask.of == turn.of && ask.also_read.is_some());
        }
        // What waited goes on in this turn, or not at all; a question stands until it is answered.
        board.drop_answered(turn.of);
        self.has_changed();
    }

    /// Lets go of the turn at once; the last look is taken afterwards.
    pub(crate) fn is_over(&self, turn: Turn) {
        let mut board = self.board();
        let talk = board.talk(turn.of);
        let is_stopped = talk.stopped_in().is_some();
        talk.end(turn.id);
        let mut apps = Vec::new();
        for work in board.works.all_mut() {
            if work.of == turn.of && work.turn == turn.id {
                work.is_turn_open = false;
                work.was_stopped = is_stopped;
                apps.push(work.app.copy.id.clone());
            }
        }
        for app in &apps {
            board.tell_work(turn.of, app);
        }
        drop(board);
        self.has_changed();
        if !apps.is_empty() {
            self.later(move |desk| apps.iter().for_each(|app| desk.ends(turn, app)));
        }
    }

    /// Writes down what the turn came to in one app.
    fn ends(&self, turn: Turn, app: &BundleId) {
        let Some(how) = self.settles(turn, app) else {
            return;
        };
        let last = (how == HowItEnded::TurnOver).then(|| self.last_look(turn, app));
        let last = last.flatten();
        let mut held = self.board();
        let board = &mut *held;
        let Some(work) = board.works.of_mut(turn.of, app) else {
            return;
        };
        let began = began(work);
        let run = work.run.take();
        work.is_busy = false;
        // Of a turn that waits for macOS's switch the person is told, though it has come to nothing.
        let run =
            run.or_else(|| (how == HowItEnded::PermissionOff).then(|| Run::begin(work.began_ms)));
        let still_waits = work.waits != HandWaits::Nothing && !work.was_stopped;
        if let Some(run) = run.filter(|run| {
            !run.steps.is_empty() || run.read_at_ms.is_some() || how == HowItEnded::PermissionOff
        }) {
            let RunEnded { ending, seen } = run.ended(last.as_ref(), how);
            let at_ms = now_ms();
            let ended = Ended {
                ending,
                at_ms,
                read_at_ms: last.as_ref().map_or(run.read_at_ms, |_| Some(at_ms)),
            };
            if let Some(file) = &mut board.file {
                let began = if run.is_kept {
                    Ok(())
                } else {
                    file.began(run.id, &began)
                };
                if let Err(error) = began.and_then(|()| file.ended(run.id, &ended)) {
                    log::warn!("the end of a turn of the hand is not written down: {error}");
                    board.file = None;
                }
            }
            let record = record(run.id, &began, run.steps, ended, seen);
            board.add_record(app, record, at_ms);
        }
        if still_waits {
            board.tell_work(turn.of, app);
        } else {
            board.drop_works(|work| {
                work.of == turn.of && work.turn == turn.id && work.app.copy.id == *app
            });
        }
        self.has_changed();
    }

    /// Once no call is under way. `None` where the next turn has taken over what waited.
    fn settles(&self, turn: Turn, app: &BundleId) -> Option<HowItEnded> {
        // An act that is out answers, or its helper is ended.
        let until = Instant::now() + ANSWERS_WITHIN + LOOKS_AGAIN;
        let mut board = self.board();
        loop {
            let work = board.works.of_mut(turn.of, app)?;
            if work.turn != turn.id {
                return None;
            }
            if !work.is_busy || Instant::now() >= until {
                work.is_busy = true;
                return Some(match work.waits {
                    _ if work.was_stopped => HowItEnded::Stopped,
                    HandWaits::Front => HowItEnded::WaitsForFront,
                    HandWaits::Permission => HowItEnded::PermissionOff,
                    HandWaits::Nothing | HandWaits::Person => HowItEnded::TurnOver,
                });
            }
            board = self.wait(board, LOOKS_AGAIN);
        }
    }

    /// Nothing is said of what an act came to before this. Only a turn that acted needs it.
    fn last_look(&self, turn: Turn, app: &BundleId) -> Option<(Life, LookSeen)> {
        let (app, requirement) = {
            let mut board = self.board();
            let work = board.works.of(turn.of, app)?;
            let run = work.run.as_ref()?;
            let copy = work.app.copy.clone();
            let has_acted = !run.steps.is_empty();
            let may = has_acted && board.may_use(turn.of, &copy);
            may.then(|| (copy.clone(), board.requirement_of(&copy)))?
        };
        match self.asks_again(&AskOf::Look { app, requirement })? {
            (life, ToldOf::Look { look, .. }) => Some((life, look)),
            _ => None,
        }
    }
}
