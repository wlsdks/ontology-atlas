//! Which sessions Atlas started are known to have begun their conversation. It opens no file and starts
//! nothing.

use std::path::Path;

use uuid::Uuid;

#[cfg(target_os = "macos")]
use super::READER;
#[cfg(target_os = "macos")]
use super::parse::SessionState;

/// Those of `sessions`, all in the folder `cwd`, that began: Claude Code's list is not read here, and it
/// writes a conversation's file with the first message. One in a folder that only the person's shell
/// names may have begun as well.
#[cfg(not(target_os = "macos"))]
pub(crate) fn begun_among(cwd: &Path, sessions: &[Uuid]) -> Vec<Uuid> {
    #[cfg(unix)]
    return super::homes::conversations_held(&super::homes::config_homes(), cwd, sessions);
    #[cfg(not(unix))]
    {
        let _ = (cwd, sessions);
        Vec::new()
    }
}

/// Those of `sessions` that began, out of what the last reads hold. One it does not name may have begun as well: the list is read
/// only while a screen asks for it and the person has the read switched on, up to ten seconds late.
#[cfg(target_os = "macos")]
pub(crate) fn begun_among(_: &Path, sessions: &[Uuid]) -> Vec<Uuid> {
    let Ok(guard) = READER.try_lock() else {
        return Vec::new();
    };
    let Some(reader) = guard.as_ref() else {
        return Vec::new();
    };
    let has_begun = |session: &&Uuid| {
        reader.held.sessions().iter().any(|entry| {
            let Some(key) = &entry.key else { return false };
            let answered = reader
                .follower
                .facts(key)
                .is_some_and(|facts| facts.model.is_some());
            key.file_stem() == session.to_string() && shows_a_conversation(entry.state, answered)
        })
    };
    sessions.iter().filter(has_begun).copied().collect()
}

/// `answered` says that the session's own file holds an answer of a model. Claude Code lists a
/// session once its folder is trusted, and as busy before anything of its first message is written,
/// so one cut off there has no conversation. A tool's question comes out of an answer.
#[cfg(target_os = "macos")]
const fn shows_a_conversation(state: SessionState, answered: bool) -> bool {
    match state {
        SessionState::WaitingApproval => true,
        SessionState::Working
        | SessionState::WaitingAnswer
        | SessionState::Replied
        | SessionState::Failed => answered,
    }
}

#[cfg(all(test, target_os = "macos"))]
mod tests {
    use super::*;

    #[test]
    fn an_answer_shows_a_conversation_and_a_name_or_work_in_the_list_does_not() {
        for (state, answered, begun) in [
            (SessionState::Working, false, false),
            (SessionState::Working, true, true),
            (SessionState::WaitingApproval, false, true),
            (SessionState::Replied, false, false),
            (SessionState::Replied, true, true),
            (SessionState::WaitingAnswer, false, false),
            (SessionState::Failed, false, false),
        ] {
            assert_eq!(shows_a_conversation(state, answered), begun, "{state:?}");
        }
    }
}
