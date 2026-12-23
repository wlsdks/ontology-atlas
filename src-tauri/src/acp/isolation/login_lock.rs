use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{
    Mutex, MutexGuard, PoisonError, RwLock, RwLockReadGuard, RwLockWriteGuard, TryLockError,
};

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

/// `claude` may store the login again while it is asked about it, so a question to a folder and the
/// deletion of its login exclude each other. Apart from [`hold_login`], or each start of a
/// conversation would wait for a question that runs.
static QUESTIONS: Mutex<Option<HashMap<PathBuf, &'static RwLock<()>>>> = Mutex::new(None);

fn questions_to(config_dir: &Path) -> &'static RwLock<()> {
    QUESTIONS
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .get_or_insert_default()
        .entry(config_dir.to_path_buf())
        // One for each agent's folder, for as long as the app runs.
        .or_insert_with(|| Box::leak(Box::default()))
}

/// Held while `claude` is asked about `config_dir`; `None` while its login is being deleted.
pub(super) fn ask_about(config_dir: &Path) -> Option<RwLockReadGuard<'static, ()>> {
    match questions_to(config_dir).try_read() {
        Ok(asking) => Some(asking),
        Err(TryLockError::Poisoned(asking)) => Some(asking.into_inner()),
        Err(TryLockError::WouldBlock) => None,
    }
}

/// Waits for the questions that run, each a few seconds at most, and lets none start until dropped.
/// Taken after [`hold_login`].
pub(crate) fn hold_questions(config_dir: &Path) -> RwLockWriteGuard<'static, ()> {
    questions_to(config_dir)
        .write()
        .unwrap_or_else(PoisonError::into_inner)
}
