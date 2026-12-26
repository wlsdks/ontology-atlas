//! Whether one conversation runs now, for whoever is about to go on with it. It is the same read on the same pace
//! as the pages': nothing is asked that they would not ask.

use agents_at_work::agent_processes::{self, AgentProcess};
use agents_at_work::running::Running;
use atlas_contract::{Budget, Fetch};

use super::{Folders, READER, Reader, SeenSession, claude_sessions, read_held, still_runs};
use crate::operations::WorkStatusAgentSessions;

/// `false` also where nobody can tell: the read is switched off or under way, or the list names no such session.
pub fn runs_now(running: &Running, session: &str) -> bool {
    if !super::list_is_on() {
        return false;
    }
    let budget = Budget::of(<WorkStatusAgentSessions as Fetch>::DEADLINE);
    let agents = running.agents_outside(&running.agent_pids(), &budget);
    let agents = agents.ok().and_then(agent_processes::of_now);
    let Some((agents, data_folder)) = agents.zip(running.data_folder.as_deref()) else {
        return false;
    };
    read_held(
        &Folders::default(),
        &agents,
        data_folder,
        None,
        false,
        false,
    );
    held(session, &agents)
}

fn held(session: &str, agents: &[AgentProcess]) -> bool {
    let reader = READER.try_lock();
    let reader = reader.as_ref().ok().and_then(|reader| reader.as_ref());
    reader.is_some_and(|reader| reader.runs(session, &claude_sessions(agents)))
}

impl Reader {
    fn runs(&self, session: &str, seen: &[SeenSession]) -> bool {
        self.held.sessions().into_iter().any(|listed| {
            let key = listed.key.as_ref();
            key.is_some_and(|key| key.file_stem() == session) && still_runs(listed, seen)
        })
    }
}

#[cfg(test)]
mod tests {
    use super::super::held_list::ListRead;
    use super::super::parse::parse_sessions;
    use super::*;

    #[test]
    fn a_conversation_runs_as_long_as_the_program_that_was_listed_with_it() {
        let listed = r#"[{ "pid": 41, "cwd": "/code", "kind": "interactive", "startedAt": 9000,
            "status": "idle", "sessionId": "s1" }]"#;
        let mut reader = Reader::switched_on();
        reader.take(ListRead::of_one_home(
            parse_sessions(listed, false).unwrap(),
        ));
        assert!(reader.runs("s1", &[(41, Some(9))]));
        assert!(!reader.runs("s2", &[(41, Some(9))]));
        assert!(!reader.runs("s1", &[]), "it has ended since");
        assert!(
            !reader.runs("s1", &[(41, Some(60))]),
            "another program has its number"
        );
        assert!(!reader.runs("s1", &[(41, None)]));
    }
}
