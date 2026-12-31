use std::sync::Arc;

use atlas_contract::Moment;
use control_tower::{Agent, AgentId, NotRead, ProjectId, Source, Tower};
use tower_watch::{NotAsked, Projects};

use super::*;
use crate::app_shell::asks_of_tasks::{Request, Task};

const LEAVE: Doing = Doing::WaitsForLeave;

fn agent(id: &str, repository: &str, doing: Doing) -> Agent {
    Agent {
        id: AgentId(id.into()),
        project: ProjectId {
            name: repository.into(),
            key: format!("/code/{repository}"),
        },
        title: None,
        place: repository.into(),
        doing,
        is_in_background: false,
        is_from_before: false,
    }
}

fn source() -> Source {
    Source::Sessions {
        settings: "own".into(),
    }
}

fn tower(agents: Vec<Agent>) -> Tower {
    let mut tower = Tower::default();
    tower.ask([source()]);
    tower.read(&source(), Ok(agents), at(1000));
    tower
}

fn at(ms: i64) -> Moment {
    Moment::at_epoch_ms(ms).expect("a moment")
}

/// `notes` lies in no repository; the documents of `shop` were chosen beside it.
fn standing(tower: &Tower) -> Standing {
    let chosen = [
        "/code/shop",
        "/code/shop/docs/ontology",
        "/code/till",
        "/code/notes",
        "/code/quiet",
    ];
    let worktrees_of = |folder: &Path| match folder.to_str() {
        Some("/code/shop") => vec![folder.to_owned(), "/code/shop-fix".into()],
        Some("/code/till" | "/code/quiet") => vec![folder.to_owned()],
        _ => vec![],
    };
    Standing {
        not_asked: None,
        answer: tower.answer(),
        projects: Projects::of(&chosen.map(PathBuf::from), worktrees_of),
        sessions: None,
    }
}

fn counted(waits: &[WaitsHere]) -> Vec<(Vec<&str>, u32, Vec<&str>)> {
    waits
        .iter()
        .map(|here| {
            let folders = here.folders.iter().filter_map(|folder| folder.to_str());
            let tasks = here.tasks.iter().map(String::as_str);
            (folders.collect(), here.sessions, tasks.collect())
        })
        .collect()
}

fn how_many(standing: &Standing, asking: &Asking) -> u32 {
    let waits = waits_here(standing, asking);
    waits.iter().map(|here| here.sessions).sum()
}

#[test]
fn each_repository_has_the_sessions_that_wait_in_it() {
    let tower = tower(vec![
        agent("41-1", "shop", LEAVE),
        agent("42-1", "shop", Doing::WaitsForAnswer),
        agent("43-1", "shop", Doing::Works),
        agent("44-1", "shop", Doing::Unclear),
        agent("45-1", "till", LEAVE),
        agent("46-1", "notes", LEAVE),
    ]);
    let waits = waits_here(&standing(&tower), &Asking::default());
    let shop = vec!["/code/shop", "/code/shop-fix"];
    assert_eq!(
        counted(&waits),
        [
            (vec!["/code/quiet"], 0, vec![]),
            (shop, 2, vec![]),
            (vec!["/code/till"], 1, vec![]),
        ]
    );
}

#[test]
fn a_session_of_the_background_is_on_no_screen_and_is_not_counted() {
    let mut hidden = agent("41-1", "shop", LEAVE);
    hidden.is_in_background = true;
    let standing = standing(&tower(vec![hidden]));
    assert_eq!(how_many(&standing, &Asking::default()), 0);
}

#[test]
fn a_session_whose_question_atlas_heard_is_named_by_its_task_and_one_answered_is_gone() {
    let tower = tower(vec![
        agent("41-1", "shop", LEAVE),
        agent("42-1", "shop", LEAVE),
        agent("43-1", "shop", LEAVE),
    ]);
    let request = Request {
        id: "a".into(),
        terminal: "t1".into(),
        asked_at: None,
        task: Arc::new(Task {
            id: "7".into(),
            name: "Fix".into(),
            folder: "/code/shop-fix".into(),
            repository: "/code/shop".into(),
        }),
    };
    let mut asking = Asking {
        requests: vec![request],
        // The agent in `t2` asked before, and waits for something else now.
        sessions: [("t1", "41-1"), ("t2", "42-1")]
            .map(|(terminal, agent)| (terminal.into(), agent.into()))
            .into(),
        answered: ["43-1".to_owned()].into(),
    };
    let waits = waits_here(&standing(&tower), &asking);
    let shop = counted(&waits).remove(1);
    assert_eq!((shop.1, shop.2), (1, vec!["7"]));

    asking.requests.clear();
    assert_eq!(how_many(&standing(&tower), &asking), 2);
}

#[test]
fn nobody_is_counted_once_the_lists_are_lost_or_switched_off() {
    let mut tower = tower(vec![agent("41-1", "shop", LEAVE)]);
    let mut off = standing(&tower);
    off.not_asked = Some(NotAsked::SwitchedOff);
    assert_eq!(waits_here(&off, &Asking::default()), []);

    for _ in 0..3 {
        tower.read(&source(), Err(NotRead), at(2000));
    }
    assert_eq!(how_many(&standing(&tower), &Asking::default()), 0);
}
