//! Which sessions Atlas started are known to have begun their conversation, out of what the last
//! reads hold. It reads nothing and starts nothing.

use uuid::Uuid;

use super::READER;
use super::parse::SessionState;

/// Those of `sessions` that began. One it does not name may have begun as well: the list is read
/// only while a screen asks for it and the person has the read switched on, up to ten seconds late.
pub(crate) fn begun_among(sessions: &[Uuid]) -> Vec<Uuid> {
    let Ok(guard) = READER.try_lock() else {
        return Vec::new();
    };
    let Some(reader) = guard.as_ref() else {
        return Vec::new();
    };
    let has_begun = |session: &&Uuid| {
        reader.listed.iter().any(|entry| {
            let Some(key) = &entry.key else { return false };
            #[cfg(target_os = "macos")]
            let answered = reader
                .follower
                .facts(key)
                .is_some_and(|facts| facts.model.is_some());
            #[cfg(not(target_os = "macos"))]
            let answered = false;
            key.file_stem() == session.to_string() && shows_a_conversation(entry.state, answered)
        })
    };
    sessions.iter().filter(has_begun).copied().collect()
}

/// `answered` says that the session's own file holds an answer of a model. Claude Code lists a
/// session once its folder is trusted, a moment before it sends the first message, so one that is
/// only listed, or waits at some other question of Claude Code's own, proves nothing yet.
const fn shows_a_conversation(state: SessionState, answered: bool) -> bool {
    match state {
        SessionState::Working | SessionState::WaitingApproval => true,
        SessionState::WaitingAnswer | SessionState::Replied | SessionState::Failed => answered,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn work_or_an_answer_shows_a_conversation_and_a_name_in_the_list_does_not() {
        for (state, answered, begun) in [
            (SessionState::Working, false, true),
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
