use std::time::{Duration, Instant};

use actor_kit::blocking::run_blocking;
use hand_rules::answers::Code;
use hand_rules::names::AppCopy;
use hand_rules::wire::{AskOf, ToldOf, Why};

use crate::Desk;
use crate::agent_words::Answer;
use crate::atlas_hand::NoAnswer;
use crate::calls::{Call, is_over};
use crate::desk::now_ms;
use crate::presses::unanswered;
use crate::state::{HandPermission, HandWaits};

/// The person may switch it on while the call waits.
const ASKS_AGAIN: Duration = Duration::from_secs(1);

/// How the desk looks whether the person has switched the hand on, in the page that was opened for it.
#[derive(Clone, Copy)]
pub(crate) struct SwitchWatch {
    every: Duration,
    at_most: Duration,
}

impl Default for SwitchWatch {
    fn default() -> Self {
        Self {
            every: Duration::from_secs(2),
            at_most: Duration::from_mins(3),
        }
    }
}

#[cfg(any(test, feature = "test-hooks"))]
impl SwitchWatch {
    pub(crate) const PLANTED: Self = Self {
        every: Duration::from_millis(2),
        at_most: Duration::from_millis(400),
    };
}

impl Desk {
    /// Whether macOS lets the helper use the app. A helper that was let once is taken at its word until it
    /// refuses.
    pub(crate) fn has_permission(&self, call: &Call<'_>) -> Result<(), Answer> {
        loop {
            let is = {
                let living = self.hand().living();
                self.board().allowed_by(&call.app.copy.id, living)
            };
            let is = is.map_or_else(|| self.asks_macos(Some(&call.app.copy)), Ok);
            if is.map_err(unanswered)? == HandPermission::Allowed {
                return Ok(());
            }
            let mut board = self.board();
            let waits = match board.permission(&call.app.copy.id) {
                HandPermission::ThisAppNot => HandWaits::AppPermission,
                _ => HandWaits::Permission,
            };
            board.waits(call.turn, &call.app, waits, now_ms());
            let mut board = self.wait(board, ASKS_AGAIN);
            if let Some(code) = is_over(&mut board, call.turn, call.cancelled) {
                return Err(code.into());
            }
            if Instant::now() >= call.until {
                return Err(Code::PermissionOff.into());
            }
        }
    }

    /// Without an app macOS puts the helper in its list, where the person switches it on.
    pub(crate) fn asks_macos(&self, app: Option<&AppCopy>) -> Result<HandPermission, NoAnswer> {
        let (life, told) = self.asks_again(&AskOf::Permission { app: app.cloned() })?;
        let is = match told {
            ToldOf::Permission { is } => is.into(),
            ToldOf::Refused {
                why: Why::PermissionOff,
            } => HandPermission::Off,
            _ => return Err(NoAnswer::Gone),
        };
        let mut board = self.board();
        match app {
            Some(app) => board.set_permission(&app.id, is, Some(life)),
            None => board.set_permission_at_all(is),
        }
        Ok(is)
    }

    /// As the person picks an app, so that its row says whether the hand reaches it.
    pub(crate) fn asks_macos_later(&self, app: AppCopy) {
        self.later(move |desk| {
            // Without an answer the row goes on saying that it was not checked.
            let _ = desk.asks_macos(Some(&app));
        });
    }

    /// Until it is on, for a while. One pressed again looks for longer, and one looks for all. Nothing runs
    /// in the pauses, so a quit waits for none.
    pub(crate) fn looks_for_the_switch(&self) {
        let Some(runtime) = &self.parts().later else {
            return;
        };
        let SwitchWatch { every, at_most } = self.parts().switch;
        let until = Instant::now() + at_most;
        let looks_already = self.board().looks_for_the_switch_until.replace(until);
        if looks_already.is_some() {
            return;
        }
        let (desk, blocking) = (self.clone(), runtime.clone());
        runtime.spawn(async move {
            loop {
                tokio::time::sleep(every).await;
                let one = desk.clone();
                let is_over = move || Ok(one.has_the_switch_or_gives_up());
                // An error is a quit.
                if run_blocking(blocking.clone(), is_over).await != Ok(false) {
                    return;
                }
            }
        });
    }

    fn has_the_switch_or_gives_up(&self) -> bool {
        let is = self.asks_macos(None);
        let not_checked: Vec<AppCopy> = {
            let mut board = self.board();
            let is_late = board
                .looks_for_the_switch_until
                .is_none_or(|until| Instant::now() >= until);
            if is == Ok(HandPermission::Off) && !is_late {
                return false;
            }
            board.looks_for_the_switch_until = None;
            if is != Ok(HandPermission::Allowed) {
                return true;
            }
            let apps = board.picks.all().iter().map(|picked| picked.app.clone());
            apps.filter(|app| board.permission(&app.id) == HandPermission::Unknown)
                .collect()
        };
        for app in not_checked {
            let _ = self.asks_macos(Some(&app));
        }
        true
    }

    /// A word to a helper that nobody else asks anything, while a call waits. It is news as well.
    pub(crate) fn keeps_awake(&self, call: &Call<'_>) {
        let requirement = &call.signature.requirement;
        let may = self
            .board()
            .may_use(call.turn.of, &call.app.copy, requirement);
        if may && self.hand().living().is_some() {
            // The call goes on waiting whatever comes of it.
            let _ = self.asks_macos(Some(&call.app.copy));
        }
    }
}

#[cfg(test)]
#[path = "permission_tests.rs"]
mod tests;
