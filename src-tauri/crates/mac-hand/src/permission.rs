use std::time::{Duration, Instant};

use hand_rules::answers::Code;
use hand_rules::names::AppCopy;
use hand_rules::wire::{AskOf, ToldOf, Why};
use uuid::Uuid;

use crate::Desk;
use crate::agent_words::Answer;
use crate::atlas_hand::NoAnswer;
use crate::calls::{Call, is_over};
use crate::desk::now_ms;
use crate::presses::unanswered;
use crate::state::{HandPermission, HandWaits};
use crate::switch::Asker;

/// The person may switch it on while the call waits.
const ASKS_AGAIN: Duration = Duration::from_secs(1);

impl Desk {
    /// Whether macOS lets the helper use the app. A helper that was let once is taken at its word until it
    /// refuses.
    pub(crate) fn has_permission(&self, call: &Call<'_>) -> Result<(), Answer> {
        let mut held = None;
        let has = self.waits_for_permission(call, &mut held);
        if let Some(held) = held {
            let mut board = self.board();
            board.guide.call_waits_no_more(held, has.is_ok());
        }
        has
    }

    fn waits_for_permission(&self, call: &Call<'_>, held: &mut Option<Uuid>) -> Result<(), Answer> {
        let mut is_late = false;
        loop {
            let is = {
                let living = self.hand().living();
                self.board().allowed_by(&call.app.copy.id, living)
            };
            if is.is_none() && is_late {
                return Err(Code::PermissionOff.into());
            }
            let is = is.map_or_else(|| self.asks_macos(Asker::Agent, Some(&call.app.copy)), Ok);
            if is.map_err(unanswered)? == HandPermission::Allowed {
                return Ok(());
            }
            let mut board = self.board();
            held.get_or_insert_with(|| board.guide.call_waits(call.turn, call.cancelled));
            let waits = match board.permission(&call.app.copy.id) {
                HandPermission::ThisAppNot => HandWaits::AppPermission,
                _ => HandWaits::Permission,
            };
            board.waits(call.turn, &call.app, waits, now_ms());
            let mut board = self.wait(board, ASKS_AGAIN);
            if let Some(code) = is_over(&mut board, call.turn, call.cancelled) {
                return Err(code.into());
            }
            // The desk may have seen the permission in this last moment.
            is_late = Instant::now() >= call.until;
        }
    }

    /// macOS may ask the person about the app. Without one it puts the helper in its list, where they switch
    /// it on.
    pub(crate) fn asks_macos(
        &self,
        by: Asker,
        app: Option<&AppCopy>,
    ) -> Result<HandPermission, NoAnswer> {
        self.permission_in_macos(by, app, true)
    }

    /// The person sees nothing of it.
    pub(crate) fn sees_in_macos(&self, app: Option<&AppCopy>) -> Result<HandPermission, NoAnswer> {
        self.permission_in_macos(Asker::Person, app, false)
    }

    fn permission_in_macos(
        &self,
        by: Asker,
        app: Option<&AppCopy>,
        prompts: bool,
    ) -> Result<HandPermission, NoAnswer> {
        let app_asked = app.cloned();
        let (life, told) = self.asks_again(
            by,
            &AskOf::Permission {
                app: app_asked,
                prompts,
            },
        )?;
        let is = match told {
            ToldOf::Permission { is } => is.into(),
            ToldOf::Refused {
                why: Why::PermissionOff,
            } => HandPermission::Off,
            ToldOf::Refused { why: Why::Never } => return Err(NoAnswer::Never),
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
            let _ = desk.asks_macos(Asker::Person, Some(&app));
        });
    }

    /// A word to a helper that nobody else asks anything, while a call waits. It is news as well.
    pub(crate) fn keeps_awake(&self, call: &Call<'_>) {
        let requirement = &call.signature.requirement;
        let may = self
            .board()
            .may_use(call.turn.of, &call.app.copy, requirement);
        if may && self.hand().living().is_some() {
            // The call goes on waiting whatever comes of it.
            let _ = self.asks_macos(Asker::Agent, Some(&call.app.copy));
        }
    }
}

#[cfg(test)]
#[path = "permission_tests.rs"]
mod tests;
