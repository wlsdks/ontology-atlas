use std::sync::Arc;

use atlas_contract::Moment;
use control_tower::{Agent, AgentId, Doing, ProjectId, Source, Tower};
use tower_watch::Projects;

use super::*;
use crate::app_shell::asks_of_tasks::Task;

fn standing(agents: &[&str]) -> Standing {
    let mut tower = Tower::default();
    let source = Source::Sessions {
        settings: "own".into(),
    };
    tower.ask([source.clone()]);
    let agent = |id: &&str| Agent {
        id: AgentId((*id).into()),
        project: ProjectId {
            name: "shop".into(),
            key: "/code/shop".into(),
        },
        title: None,
        place: "shop".into(),
        doing: Doing::WaitsForLeave,
        is_in_background: false,
        is_from_before: false,
    };
    let now = Moment::at_epoch_ms(1000).expect("a moment");
    tower.read(&source, Ok(agents.iter().map(agent).collect()), now);
    Standing {
        not_asked: None,
        answer: tower.answer(),
        projects: Projects::default(),
        sessions: None,
    }
}

fn request(id: &str, terminal: &str) -> Request {
    Request {
        id: id.into(),
        terminal: terminal.into(),
        asked_at: None,
        task: Arc::new(Task {
            id: "7".into(),
            name: "Fix".into(),
            folder: "/code/shop-fix".into(),
            repository: "/code/shop".into(),
        }),
    }
}

/// Two sessions of one folder are told apart, which their folder could not do.
#[test]
fn a_session_is_that_of_the_terminal_its_program_runs_in() {
    let mut who = WhoAsks::default();
    who.hears(vec![request("a", "t1")]);
    let known = who.known(&standing(&["41-1", "42-1"]), None, |_| vec![40, 42]);
    assert_eq!(known.sessions, [("t1".into(), "42-1".into())].into());
    let unlisted = who.known(&standing(&["41-1"]), None, |_| vec![40, 42]);
    assert_eq!(unlisted.sessions, BTreeMap::new());
    assert_eq!(unlisted.requests.len(), 1, "it is held all the same");
}

#[test]
fn of_two_sessions_in_one_terminal_none_is_taken_for_the_one_that_asks() {
    let mut who = WhoAsks::default();
    who.hears(vec![request("a", "t1")]);
    let both = standing(&["41-1", "42-1"]);
    let known = who.known(&both, None, |_| vec![41, 42]);
    assert_eq!(known.sessions, BTreeMap::new());
    assert_eq!(known.requests.len(), 1);
    who.was_answered("t1".into(), Instant::now());
    let known = who.known(&both, None, |_| vec![41, 42]);
    assert_eq!(known.answered, BTreeSet::new(), "neither is said to work");
}

#[test]
fn a_terminal_is_forgotten_once_nothing_runs_in_it_and_nobody_asks() {
    let mut who = WhoAsks::default();
    who.hears(vec![request("a", "t1")]);
    who.known(&standing(&[]), None, |_| vec![]);
    who.hears(vec![]);
    let known = who.known(&standing(&["41-1"]), None, |_| vec![41]);
    assert_eq!(known.sessions.len(), 1, "it asked before");
    who.known(&standing(&[]), None, |_| vec![]);
    let known = who.known(&standing(&["41-1"]), None, |_| vec![41]);
    assert_eq!(known.sessions.len(), 0);
}

#[test]
fn an_answer_holds_until_a_list_was_read_after_it() {
    let mut who = WhoAsks::default();
    who.hears(vec![request("a", "t1")]);
    who.hears(vec![]);
    let before = Instant::now();
    let now = before + LOOKS_AGAIN;
    assert_eq!(who.due_at(now), None, "at rest nothing is asked again");
    who.was_answered("t1".into(), now);
    let sessions = standing(&["41-1"]);
    let mut answered = |began| who.known(&sessions, Some(began), |_| vec![41]).answered;
    assert_eq!(answered(before).len(), 1);
    assert_eq!(answered(now + LIST_FOLLOWS_WITHIN / 2).len(), 1);
    assert_eq!(answered(now + LIST_FOLLOWS_WITHIN).len(), 0);
    assert_eq!(who.due_at(now), None);
}
