use std::time::{Duration, Instant};

use hand_rules::answers::Code;
use hand_rules::names::AppCopy;
use hand_rules::wire::{AskOf, ToldOf, Why};

use crate::Desk;
use crate::agent_words::Answer;
use crate::calls::{Call, is_over};
use crate::desk::now_ms;
use crate::state::{HandPermission, HandWaits};

/// The person may switch it on while the call waits.
const ASKS_AGAIN: Duration = Duration::from_secs(1);

impl Desk {
    /// Whether macOS lets the helper use the app. A helper that was let once is taken at its word until it
    /// refuses.
    pub(crate) fn has_permission(&self, call: &Call<'_>) -> Result<(), Answer> {
        loop {
            let is = {
                let living = self.hand().living();
                self.board().allowed_by(&call.app.copy.id, living)
            };
            match is.or_else(|| self.asks_macos(Some(&call.app.copy))) {
                Some(HandPermission::Allowed) => return Ok(()),
                None => return Err(Code::RestartAtlas.into()),
                Some(_) => {}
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

    /// Without an app macOS puts the helper in its list, where the person switches it on. `None` when no
    /// helper was there to ask for it.
    pub(crate) fn asks_macos(&self, app: Option<&AppCopy>) -> Option<HandPermission> {
        let (life, told) = self.asks_again(&AskOf::Permission { app: app.cloned() })?;
        let is = match told {
            ToldOf::Permission { is } => is.into(),
            ToldOf::Refused {
                why: Why::PermissionOff,
            } => HandPermission::Off,
            _ => return None,
        };
        let mut board = self.board();
        match app {
            Some(app) => board.set_permission(&app.id, is, Some(life)),
            None => board.set_permission_at_all(is),
        }
        Some(is)
    }

    /// A word to a helper that nobody else asks anything, while a call waits. It is news as well.
    pub(crate) fn keeps_awake(&self, call: &Call<'_>) {
        let requirement = &call.signature.requirement;
        let may = self
            .board()
            .may_use(call.turn.of, &call.app.copy, requirement);
        if may && self.hand().living().is_some() {
            self.asks_macos(Some(&call.app.copy));
        }
    }
}
