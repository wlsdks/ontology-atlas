use std::sync::{Mutex, MutexGuard, PoisonError};

/// One at a time brings, makes or deletes Claude's sign-in in Atlas's folder. Without it a start's
/// copy, or a browser sign-in, could land between a deletion and the word that it is gone.
static CLAUDE_LOGIN: Mutex<()> = Mutex::new(());

/// Taken after the hold on the runtime's conversations, never before it.
#[must_use]
pub(crate) struct LoginHeld {
    _claude: Option<MutexGuard<'static, ()>>,
}

pub(crate) fn hold_login(runtime_id: &str) -> LoginHeld {
    LoginHeld {
        _claude: (runtime_id == "claude-acp")
            .then(|| CLAUDE_LOGIN.lock().unwrap_or_else(PoisonError::into_inner)),
    }
}
