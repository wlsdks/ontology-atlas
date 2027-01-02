//! Whether one conversation runs now, for whoever is about to go on with it. It is the same read on the same pace
//! as the pages': nothing is asked that they would not ask.

use std::path::{Path, PathBuf};
use std::sync::{MutexGuard, TryLockError};
use std::time::{Duration, Instant};

use agents_at_work::agent_processes::{self, AgentProcess};
use agents_at_work::running::Running;
use atlas_contract::{Budget, Fetch};
use machine_calls::process_key::{KeyError, StartTime};
use machine_facts::AgentTool;
use uuid::Uuid;

use super::{
    Folders, READER, Reader, SeenSession, claude_sessions, read_held, read_list, still_runs,
};
use crate::operations::WorkStatusAgentSessions;

/// `false` also where nobody can tell: the read is switched off or under way, or the list names no such session.
pub fn runs_now(running: &Running, session: &str) -> bool {
    agents_after_a_read(running).is_some_and(|agents| held(session, &agents))
}

/// Whether an agent that `command` starts has `folder` as its own, for one that keeps no list of what it has open.
/// It may have the folder's conversation open. `false` also where nobody can tell.
pub fn stands_in_now(running: &Running, command: &str, folder: &Path) -> bool {
    let budget = Budget::of(<WorkStatusAgentSessions as Fetch>::DEADLINE);
    let agents = running.agents_anew(&budget);
    let agents = agents.ok().and_then(agent_processes::of_now);
    agents.is_some_and(|agents| agent_processes::stands_in(&agents, command, folder))
}

/// A conversation whose program ended while Atlas read the list.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct EndedSession {
    pub session: Uuid,
    /// The folder it ran in, by which Claude Code keeps it.
    pub folder: PathBuf,
    /// The config home it ran with. On another one it would go on with another account.
    pub home: PathBuf,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NotEnded {
    /// No session under this process was listed since the read was switched on.
    NotKnown,
    /// Its own program or another one has the conversation open.
    Runs,
    /// The read is switched off or did not reach every config home, so whether it runs cannot be told.
    NotTold,
    /// A Claude Code that no list tells of runs in that folder, so it may have the conversation open.
    AnotherThere,
}

/// The conversation of the session that ran as the process `pid`, for a person who goes on with it here.
/// Two programs in one conversation would write over each other, so it is given only once none has it.
pub fn ended_session(running: &Running, pid: u32) -> Result<EndedSession, NotEnded> {
    let budget = Budget::of(<WorkStatusAgentSessions as Fetch>::DEADLINE);
    // An older listing may still show the program that Atlas itself just asked who is signed in.
    let agents = super::list_is_on().then(|| running.agents_anew(&budget));
    let agents = agents.and_then(|agents| agents.ok().and_then(agent_processes::of_now));
    let agents = agents.ok_or(NotEnded::NotTold)?;
    let working_folder = running.data_folder.as_deref().ok_or(NotEnded::NotTold)?;
    let mut held = once_free(&budget).ok_or(NotEnded::NotTold)?;
    let reader = held.get_or_insert_with(Reader::default);
    let sessions = claude_sessions(&agents);
    let is_told = reader.list_for_press(Instant::now(), &sessions, |keep_names| {
        read_list(working_folder, keep_names)
    });
    let has_ended = |pid| matches!(StartTime::of(pid), Err(KeyError::Gone));
    let ended = reader.ended(pid, &agents, has_ended);
    ended.and_then(|ended| is_told.then_some(ended).ok_or(NotEnded::NotTold))
}

/// The reader once the read under way is over: a press waits where a page's ask comes again by itself.
fn once_free(budget: &Budget) -> Option<MutexGuard<'static, Option<Reader>>> {
    const LOOKS_AGAIN: Duration = Duration::from_millis(50);
    loop {
        match READER.try_lock() {
            Ok(held) => return Some(held),
            Err(TryLockError::Poisoned(held)) => return Some(held.into_inner()),
            Err(TryLockError::WouldBlock) => std::thread::sleep(budget.at_most(LOOKS_AGAIN).ok()?),
        }
    }
}

/// Every agent program that runs now, once the list was read on its pace. `None` where that cannot be told.
fn agents_after_a_read(running: &Running) -> Option<Vec<AgentProcess>> {
    if !super::list_is_on() {
        return None;
    }
    let budget = Budget::of(<WorkStatusAgentSessions as Fetch>::DEADLINE);
    let agents = running.agents(&budget);
    let agents = agents.ok().and_then(agent_processes::of_now)?;
    read_held(
        &Folders::default(),
        &agents,
        running.data_folder.as_deref()?,
        None,
        false,
        false,
    );
    Some(agents)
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

    fn ended(
        &self,
        pid: u32,
        agents: &[AgentProcess],
        has_ended: impl Fn(u32) -> bool,
    ) -> Result<EndedSession, NotEnded> {
        let mut before = self.listed_before.iter();
        let before = before
            .find(|before| before.pid == pid)
            .ok_or(NotEnded::NotKnown)?;
        let listed = self.held.sessions().into_iter();
        let mut in_it = listed.filter(|listed| listed.key.as_ref() == Some(&before.key));
        // Another program may have a number by now. Its session is told as running until that ends too.
        if !has_ended(pid) || in_it.any(|listed| !has_ended(listed.pid)) {
            return Err(NotEnded::Runs);
        }
        let is_listed = |pid| self.held.sessions().iter().any(|listed| listed.pid == pid);
        let is_new_there = |agent: &AgentProcess| {
            agent.tool == AgentTool::ClaudeCode
                && agent.folder == before.folder
                && !is_listed(agent.pid)
        };
        if agents.iter().any(is_new_there) {
            return Err(NotEnded::AnotherThere);
        }
        Ok(EndedSession {
            session: before
                .key
                .file_stem()
                .parse()
                .map_err(|_| NotEnded::NotKnown)?,
            folder: before.folder.clone(),
            home: before.home.clone(),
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

    #[test]
    fn a_conversation_is_given_only_once_no_program_has_it() {
        const ID: &str = "0b8f7c1e-2222-4333-8444-555566667777";
        let list = |pid: u32| {
            format!(
                r#"[{{ "pid": {pid}, "cwd": "/code", "kind": "interactive", "startedAt": 9000,
                "status": "idle", "sessionId": "{ID}" }}]"#
            )
        };
        let takes = |reader: &mut Reader, listed: &str| {
            reader.take(ListRead::of_one_home(
                parse_sessions(listed, false).unwrap(),
            ));
        };
        let mut reader = Reader::switched_on();
        assert_eq!(reader.ended(41, &[], |_| true), Err(NotEnded::NotKnown));
        takes(&mut reader, &list(41));
        assert_eq!(reader.ended(41, &[], |pid| pid != 41), Err(NotEnded::Runs));
        takes(&mut reader, "[]");
        let ended = EndedSession {
            session: ID.parse().unwrap(),
            folder: "/code".into(),
            home: "/home".into(),
        };
        assert_eq!(reader.ended(41, &[], |_| true), Ok(ended));
        let begins = AgentProcess {
            pid: 52,
            tool: AgentTool::ClaudeCode,
            started_at: Some(60),
            folder: "/code".into(),
            stands_here: true,
            terminal: None,
        };
        let not_listed_yet = reader.ended(41, &[begins], |pid| pid != 52);
        assert_eq!(not_listed_yet, Err(NotEnded::AnotherThere));
        takes(&mut reader, &list(52));
        let elsewhere = reader.ended(41, &[], |pid| pid != 52);
        assert_eq!(elsewhere, Err(NotEnded::Runs), "it is open in another app");
    }

    #[test]
    fn a_press_goes_by_no_list_older_than_a_second_and_by_none_that_a_home_did_not_give() {
        let now = Instant::now();
        let seen = [(41, Some(9))];
        let list = || ListRead::of_one_home(parse_sessions("[]", false).unwrap());
        let mut reader = Reader::switched_on();
        let mut reads = 0;
        let mut press = |reader: &mut Reader, at: Instant, gives: ListRead| {
            reader.list_for_press(at, &seen, |_| {
                reads += 1;
                gives
            })
        };
        assert!(press(&mut reader, now, list()));
        assert!(press(&mut reader, now, list()), "the press after its offer");
        let later = Instant::now() + Duration::from_secs(1);
        assert!(press(&mut reader, later, list()));
        let mut half = list();
        half.homes.push(crate::agent_sessions::held_list::HomeRead {
            home: "/other".into(),
            sessions: Err(crate::agent_sessions::ReadStatus::Failed),
        });
        let after = Instant::now() + Duration::from_secs(2);
        assert!(!press(&mut reader, after, half));
        assert!(!press(&mut reader, after, list()), "still the half one");
        assert_eq!(reads, 3);
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn what_was_said_last_is_read_after_its_program_has_gone() {
        use crate::last_words::LastWords;
        const ID: &str = "0b8f7c1e-2222-4333-8444-555566667777";
        let home = crate::test_folder::TestFolder::canonical("words-after-the-end");
        let projects = home.join("projects/-code-shop");
        std::fs::create_dir_all(&projects).unwrap();
        let said = r#"{"type":"user","origin":{"kind":"human"},"message":{"role":"user","content":"make it faster"}}"#;
        std::fs::write(projects.join(format!("{ID}.jsonl")), format!("{said}\n")).unwrap();
        let listed = format!(
            r#"[{{ "pid": 41, "cwd": "/code/shop", "kind": "interactive", "startedAt": 9000,
            "status": "idle", "sessionId": "{ID}" }}]"#
        );
        let read = |sessions: &str| ListRead {
            homes: vec![super::super::held_list::HomeRead {
                home: home.to_path_buf(),
                sessions: Ok(parse_sessions(sessions, false).unwrap()),
            }],
            ..ListRead::of_one_home(vec![])
        };
        let mut reader = Reader::switched_on();
        reader.take(read(&listed));
        let here = [("/code/shop".into(), "shop".to_string())];
        // Running, its file is read once it is known to be its own, and never by its name.
        assert_eq!(reader.last_words(41, &here), LastWords::NotRead);
        reader.take(read("[]"));
        let LastWords::Read {
            request: Some(request),
            ..
        } = reader.last_words(41, &here)
        else {
            panic!("it is read")
        };
        assert_eq!(request.text, "make it faster");
        let elsewhere = [("/code/other".into(), "other".to_string())];
        assert_eq!(reader.last_words(41, &elsewhere), LastWords::NotRead);
        assert_eq!(reader.last_words(42, &here), LastWords::NotRead);
    }
}
