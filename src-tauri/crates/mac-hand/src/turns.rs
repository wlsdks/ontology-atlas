use std::time::{Duration, Instant};

use hand_rules::ending::HowItEnded;
use hand_rules::names::BundleId;
use hand_rules::seen::LookSeen;
use hand_rules::wire::{AskOf, ToldOf};
use turn_door::{AskedBy, Turn};

use crate::Desk;
use crate::atlas_hand::Life;
use crate::conversation::Grant;
use crate::desk::now_ms;
use crate::kept_words::KeptWords;
use crate::presses::began;
use crate::record_file::Ended;
use crate::records::record;
use crate::run::{Run, RunEnded};
use crate::state::HandWaits;
use crate::switch::Asker;

const LOOKS_AGAIN: Duration = Duration::from_millis(200);

/// What let a turn into an app as it ended, and how often every app had been turned off by then.
pub(crate) type GrantThen<'a> = (Option<&'a Grant>, u64);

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
            // They have passed over what stood there, and are asked anew where the agent still needs it.
            board.close_asks(|ask| ask.of == turn.of);
        }
        // What waited goes on in this turn, or not at all. A question stands through the lines Atlas writes.
        board.drop_answered(turn.of);
        self.has_changed();
    }

    /// Lets go of the turn at once; the last look is taken afterwards. An act of it that the helper has not
    /// sent is called back, and no act of another conversation.
    pub(crate) fn is_over(&self, turn: Turn) {
        let mut board = self.board();
        let talk = board.talk(turn.of);
        let is_stopped = talk.stopped_in().is_some();
        talk.end(turn.id);
        let (mut apps, mut out) = (Vec::new(), Vec::new());
        for work in board.works.all_mut() {
            if work.of == turn.of && work.turn == turn.id {
                work.is_turn_open = false;
                work.is_stopped = is_stopped;
                apps.push(work.app.copy.id.clone());
                out.extend(work.sent);
            }
        }
        for app in &apps {
            board.tell_work(turn.of, app);
        }
        // Its last look is still the turn's own, though its agent may have ended with it.
        let granted = |app: BundleId| {
            let grant = board.talk(turn.of).grant_of(&app);
            (app, grant)
        };
        let apps: Vec<_> = apps.into_iter().map(granted).collect();
        let ended = board.every_app.ended();
        drop(board);
        for (life, act) in out {
            // Whoever waits for the act hears what became of it.
            let _ = self.hand().send(life, AskOf::CallBack { act });
        }
        self.has_changed();
        if !apps.is_empty() {
            self.later(move |desk| {
                for (app, grant) in &apps {
                    desk.ends(turn, app, (grant.as_ref(), ended));
                }
            });
        }
    }

    /// Writes down what the turn came to in one app.
    fn ends(&self, turn: Turn, app: &BundleId, grant: GrantThen<'_>) {
        let Some(how) = self.settles(turn, app) else {
            return;
        };
        let last = (how == HowItEnded::TurnOver).then(|| self.last_look(turn, app, grant));
        let last = last.flatten();
        let mut held = self.board();
        let board = &mut *held;
        // Where another turn has begun meanwhile, only a question still waits for the person.
        let may_wait = board.talk(turn.of).is_last(turn.id) || board.asks.waits_for(turn.of, app);
        let Some(work) = board.works.of_turn(&turn, app) else {
            return;
        };
        let began = began(work);
        let run = work.run.take();
        work.is_busy = false;
        // Of a turn that waits for macOS's switch the person is told, though it has come to nothing.
        let run = run.or_else(|| {
            (how == HowItEnded::PermissionOff)
                .then(|| Run::begin(work.began_ms, KeptWords::default()))
        });
        let mut ends_with = None;
        let still_waits = may_wait && work.waits != HandWaits::Nothing && !work.is_stopped;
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
            ends_with = Some((run.id, (!run.is_kept).then(|| began.clone()), ended.clone()));
            let record = record(run.id, &began, run.steps, ended, seen);
            board.add_record(app, record);
        }
        if still_waits {
            board.tell_work(turn.of, app);
        } else {
            board.drop_works(|work| {
                work.of == turn.of && work.turn == turn.id && work.app.copy.id == *app
            });
        }
        drop(held);
        self.has_changed();
        if let Some((run, began, ended)) = ends_with {
            self.writes(|file| {
                began.map_or(Ok(()), |began| file.began(run, &began))?;
                file.ended(run, &ended)
            });
            self.trims_the_record();
        }
    }

    /// Once no call is under way. `None` where the next turn has taken over what waited.
    fn settles(&self, turn: Turn, app: &BundleId) -> Option<HowItEnded> {
        // An act that is out answers, or its helper is ended.
        let until = Instant::now() + self.hand().answers_within() + LOOKS_AGAIN;
        let mut board = self.board();
        loop {
            let work = board.works.of_mut(turn.of, app)?;
            if work.turn != turn.id {
                return None;
            }
            if !work.is_busy || Instant::now() >= until {
                work.is_busy = true;
                return Some(match work.waits {
                    _ if work.is_stopped => HowItEnded::Stopped,
                    HandWaits::Front => HowItEnded::WaitsForFront,
                    HandWaits::Permission | HandWaits::AppPermission => HowItEnded::PermissionOff,
                    HandWaits::Nothing | HandWaits::Person => HowItEnded::TurnOver,
                });
            }
            board = self.wait(board, LOOKS_AGAIN);
        }
    }

    /// Nothing is said of what an act came to before this. Only a turn that acted needs it.
    pub(crate) fn last_look(
        &self,
        turn: Turn,
        app: &BundleId,
        (grant, ended): GrantThen<'_>,
    ) -> Option<(Life, LookSeen)> {
        let app = {
            let board = self.board();
            let work = board.works.of(turn.of, app)?;
            let has_acted = !work.run.as_ref()?.steps.is_empty();
            has_acted.then(|| work.app.copy.clone())?
        };
        let signature = self.parts().computer.signature(&app.path)?;
        let is_granted =
            grant.is_some_and(|(one, said)| *one == app && *said == signature.requirement);
        {
            let mut board = self.board();
            // The agent's end takes its grants back, and this look still goes by them; a no of the person since
            // ends it.
            let holds = is_granted
                && board.every_app.ended() == ended
                && !board.talk(turn.of).needs_new_yes(&app.id);
            if !holds && !board.may_use(turn.of, &app, &signature) {
                return None;
            }
        }
        let requirement = signature.requirement;
        match self
            .asks_again(Asker::Agent, &AskOf::Look { app, requirement })
            .ok()?
        {
            (life, ToldOf::Look { look, .. }) => Some((life, look)),
            _ => None,
        }
    }
}
