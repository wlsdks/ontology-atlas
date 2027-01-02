use std::sync::Arc;
use std::time::Duration;

use control_tower::{Agent, AgentId, Doing, NotRead, ProjectId, Source, Tower};
use tower_watch::Projects;

use super::*;
use crate::app_shell::asks_of_tasks::{Request, Task, TerminalWish};

/// What a list says, at that second: a session's number, its project's folder and what it does.
type Reading<'a> = (u32, &'a [(u32, &'a str, Doing)]);

fn at(second: u32) -> Moment {
    Moment::at_epoch_ms(i64::from(second) * 1000).expect("a moment")
}

fn clock(at: Moment) -> String {
    format!("{}s", at.epoch_ms() / 1000)
}

fn agents(sessions: &[(u32, &str, Doing)]) -> Vec<Agent> {
    let agent = |(number, folder, doing): &(u32, &str, Doing)| Agent {
        id: AgentId(format!("{number}-1")),
        project: ProjectId {
            name: folder.rsplit('/').next().unwrap_or_default().to_string(),
            key: (*folder).to_string(),
        },
        title: None,
        place: folder.rsplit('/').next().unwrap_or_default().to_string(),
        doing: *doing,
        is_in_background: false,
        is_from_before: false,
    };
    sessions.iter().map(agent).collect()
}

fn source() -> Source {
    Source::Sessions {
        settings: "own".into(),
    }
}

fn tower(readings: &[Reading<'_>]) -> Tower {
    let mut tower = Tower::default();
    tower.ask([source()]);
    for (second, sessions) in readings {
        tower.read(&source(), Ok(agents(sessions)), at(*second));
    }
    tower
}

fn standing(tower: &Tower) -> Standing {
    let chosen = ["/code/atlas", "/code/shop"].map(PathBuf::from);
    Standing {
        not_asked: None,
        answer: tower.answer(),
        projects: Projects::of(&chosen, |folder| vec![folder.to_path_buf()]),
        sessions: None,
    }
}

fn not_asked(why: NotAsked) -> Standing {
    Standing {
        not_asked: Some(why),
        answer: Tower::default().answer(),
        projects: Projects::default(),
        sessions: None,
    }
}

/// Each row as `project/worktree state since`, with a mark where Work shows its session.
fn drawn(group: &[Session]) -> Vec<String> {
    let row = |one: &Session| {
        let worktree = one.worktree.as_ref();
        let worktree = worktree.map_or(String::new(), |name| format!("/{name}"));
        let since = one
            .since_at
            .map_or(String::new(), |at| format!(" {}", clock(at)));
        let opens = if one.opens_in_work() { " >" } else { "" };
        format!("{}{worktree} {:?}{since}{opens}", one.project, one.state)
    };
    group.iter().map(row).collect()
}

fn known(tower: &Tower) -> Shown {
    shown(&standing(tower), &Asking::default(), false)
}

fn spoken(standing: &Standing) -> (Picture, Option<String>, String) {
    let shown = shown(standing, &Asking::default(), false);
    let item = item(standing, &shown, Language::English);
    (item.picture, item.number, item.spoken)
}

#[test]
fn the_longest_wait_stands_on_top_whichever_project_it_is_in() {
    let sessions = [
        (1, "/code/shop", Doing::WaitsForAnswer),
        (2, "/code/atlas", Doing::WaitsForLeave),
        (3, "/code/shop", Doing::WaitsForLeave),
    ];
    let tower = tower(&[
        (0, &[]),
        (10, &sessions[..1]),
        (20, &sessions[..2]),
        (30, &sessions),
    ]);
    let shown = known(&tower);
    assert_eq!(
        drawn(&shown.waits),
        [
            "shop Waits(Answer) 10s >",
            "atlas Waits(Leave) 20s >",
            "shop Waits(Leave) 30s >"
        ]
    );
    assert_eq!(shown.statement, None);
    assert_eq!(
        spoken(&standing(&tower)),
        (
            Picture::NeedsYou,
            Some("3".into()),
            "Ontology Atlas, 3 sessions need you".into()
        )
    );
}

#[test]
fn a_wait_that_nobody_saw_begin_has_no_time_and_stands_below_those_with_one() {
    let sessions = [
        (1, "/code/atlas", Doing::WaitsForLeave),
        (2, "/code/shop", Doing::WaitsForLeave),
    ];
    let tower = tower(&[(0, &sessions[..1]), (10, &sessions)]);
    assert_eq!(
        drawn(&known(&tower).waits),
        ["atlas Waits(Leave) >", "shop Waits(Leave) 10s >"]
    );
}

#[test]
fn a_session_in_a_worktree_names_it_and_one_in_the_project_itself_does_not() {
    let mut works = agents(&[
        (1, "/code/shop", Doing::Works),
        (2, "/code/shop", Doing::Works),
    ]);
    works[1].place = "fix-login".into();
    let mut tower = Tower::default();
    tower.ask([source()]);
    tower.read(&source(), Ok(works), at(0));
    assert_eq!(
        drawn(&known(&tower).works),
        ["shop Works >", "shop/fix-login Works >"]
    );
}

#[test]
fn what_may_wait_and_what_failed_stand_apart_from_what_works_and_rests() {
    let tower = tower(&[
        (0, &[]),
        (
            10,
            &[
                (1, "/code/shop", Doing::Replied),
                (2, "/code/atlas", Doing::Works),
                (3, "/code/shop", Doing::Failed),
                (4, "/code/shop", Doing::Unclear),
            ],
        ),
    ]);
    let shown = known(&tower);
    assert_eq!(
        drawn(&shown.others),
        ["shop MayWait 10s >", "shop Failed 10s >"]
    );
    assert_eq!(drawn(&shown.works), ["atlas Works 10s >"]);
    assert_eq!(drawn(&shown.idle), ["shop Idle 10s >"]);
    assert_eq!(shown.statement, None, "a failure is no calm");
    assert_eq!(
        spoken(&standing(&tower)).2,
        "Ontology Atlas, 1 session may be waiting for you"
    );
}

#[test]
fn what_works_stands_under_the_word_that_nobody_waits() {
    let tower = tower(&[(0, &[(1, "/code/atlas", Doing::Works)])]);
    assert_eq!(known(&tower).statement, Some(Statement::Calm));
}

#[test]
fn a_lost_list_is_never_told_as_calm() {
    let mut tower = tower(&[(
        5,
        &[
            (1, "/code/atlas", Doing::WaitsForLeave),
            (2, "/code/shop", Doing::Works),
        ],
    )]);
    for second in [10, 20] {
        tower.read(&source(), Err(NotRead), at(second));
    }
    let shown = known(&tower);
    let was = State::WasWaiting(Wish::Leave, at(5));
    assert_eq!(shown.others.first().map(|one| one.state), Some(was));
    let lost = Statement::Lost {
        some_wait: false,
        last_read_at: Some(at(5)),
    };
    assert_eq!(shown.statement, Some(lost));
    assert!(shown.works.is_empty(), "what it does now is not known");
    let (picture, _, said) = spoken(&standing(&tower));
    assert_eq!(picture, Picture::Trouble);
    assert_eq!(said, "Ontology Atlas, cannot tell whether a session waits");
}

#[test]
fn a_wait_beside_a_lost_list_says_that_more_may_wait() {
    let other = Source::Sessions {
        settings: "work".into(),
    };
    let mut tower = Tower::default();
    tower.ask([source(), other.clone()]);
    let waits = agents(&[(1, "/code/atlas", Doing::WaitsForLeave)]);
    tower.read(&source(), Ok(waits), at(0));
    for second in [10, 20] {
        tower.read(&other, Err(NotRead), at(second));
    }
    let shown = known(&tower);
    assert_eq!(drawn(&shown.waits), ["atlas Waits(Leave) >"]);
    let lost = Statement::Lost {
        some_wait: true,
        last_read_at: None,
    };
    assert_eq!(shown.statement, Some(lost));
}

#[test]
fn a_session_that_work_does_not_show_is_not_opened_there() {
    let mut waits = agents(&[
        (1, "/code/atlas", Doing::WaitsForLeave),
        (2, "/code/shop", Doing::WaitsForLeave),
    ]);
    waits[1].is_in_background = true;
    let mut tower = Tower::default();
    tower.ask([source()]);
    tower.read(&source(), Ok(waits), at(0));
    let mut standing = standing(&tower);
    standing.projects = Projects::of(
        &["/code/atlas", "/code/shop"].map(PathBuf::from),
        |folder| {
            let is_shop = folder.ends_with("shop");
            is_shop.then(|| folder.to_path_buf()).into_iter().collect()
        },
    );
    let shown = shown(&standing, &Asking::default(), false);
    let opens: Vec<_> = shown.waits.iter().map(Session::opens_in_work).collect();
    assert_eq!(opens, [false, false], "{:?}", drawn(&shown.waits));
}

#[test]
fn each_reason_to_know_nothing_has_its_own_statement_and_never_reads_as_calm() {
    for (why, statement, said) in [
        (
            NotAsked::NoFolder,
            Statement::NoFolder,
            "Ontology Atlas, no folder opened yet",
        ),
        (
            NotAsked::SwitchedOff,
            Statement::SwitchedOff,
            "Ontology Atlas, session status off",
        ),
        (
            NotAsked::NotToldYet,
            Statement::Reading,
            "Ontology Atlas, reading sessions",
        ),
    ] {
        let standing = not_asked(why);
        assert_eq!(
            shown(&standing, &Asking::default(), false).statement,
            Some(statement)
        );
        assert_eq!(
            spoken(&standing),
            (Picture::NothingKnown, None, said.to_string())
        );
    }
    let asked = standing(&tower(&[]));
    assert_eq!(
        shown(&asked, &Asking::default(), false).statement,
        Some(Statement::Reading)
    );
    assert_eq!(spoken(&asked).0, Picture::NothingKnown);
}

#[test]
fn while_it_stands_open_no_row_moves_and_a_wait_that_ended_says_so() {
    let sessions = [
        (1, "/code/shop", Doing::WaitsForAnswer),
        (2, "/code/atlas", Doing::WaitsForLeave),
        (3, "/code/shop", Doing::WaitsForLeave),
    ];
    let before = known(&tower(&[
        (0, &[]),
        (10, &sessions[..1]),
        (20, &sessions[..2]),
    ]));
    let mut now = sessions;
    now[0].2 = Doing::Works;
    // The new one waits without a time known, as the second does by now.
    let after = known(&tower(&[(0, &now)]));
    let opened_anew = drawn(&after.waits);
    let held = after.in_the_place_of(&before);
    assert_eq!(
        drawn(&held.waits),
        [
            "shop WaitsNoMore 10s >",
            "atlas Waits(Leave) >",
            "shop Waits(Leave) >"
        ]
    );
    assert_eq!(drawn(&held.works), ["shop Works >"], "it works again");
    assert_eq!(opened_anew.len(), 2, "gone once the panel is opened anew");
    let again = known(&tower(&[(0, &sessions)])).in_the_place_of(&held);
    assert_eq!(
        drawn(&again.waits)[0],
        "shop Waits(Answer) >",
        "it waits again"
    );
}

#[test]
fn a_wait_whose_end_nobody_saw_is_not_called_ended_and_stands_once() {
    let session = |agent: &str, state: State| Session {
        agent: agent.into(),
        project: "shop".into(),
        worktree: None,
        state,
        since_at: None,
        is_in_background: false,
        lives: None,
        task: None,
    };
    let panel = |waits: Vec<Session>, others: Vec<Session>, statement| Shown {
        waits,
        statement,
        others,
        works: vec![],
        idle: vec![],
        sessions: BTreeMap::new(),
        leaves: false,
    };
    let wait = || session("1-1", State::Waits(Wish::Leave));
    let before = panel(
        vec![wait(), session("2-1", State::WaitsNoMore)],
        vec![],
        None,
    );
    let lost = Some(Statement::Lost {
        some_wait: false,
        last_read_at: None,
    });
    for (became, statement) in [
        (State::WasWaiting(Wish::Leave, at(1)), lost),
        (State::MayWait, None),
        (State::Failed, None),
    ] {
        let after = panel(vec![], vec![session("1-1", became)], statement);
        let held = after.in_the_place_of(&before);
        assert_eq!(held.waits[0].state, became);
        assert_eq!(held.waits.len(), 2);
        assert_eq!(held.others, []);
    }
    for unplaced in [State::MayWait, State::Failed] {
        let before = panel(vec![session("3-1", unplaced)], vec![], None);
        let held = |statement| panel(vec![], vec![], statement).in_the_place_of(&before);
        assert_eq!(
            held(lost).waits[0].state,
            unplaced,
            "a lost list tells nothing of it"
        );
        assert_eq!(held(None).waits[0].state, State::WaitsNoMore);
    }
    for unread in [
        Statement::Reading,
        Statement::SwitchedOff,
        Statement::NoFolder,
    ] {
        let held = panel(vec![], vec![], Some(unread)).in_the_place_of(&before);
        assert_eq!(held.waits, [], "{unread:?}");
    }
}

#[test]
fn a_line_that_is_unfolded_keeps_its_order_and_takes_what_is_new_below() {
    let works = |agents: &[&str]| {
        let mut shown = known(&tower(&[]));
        shown.works = agents
            .iter()
            .map(|agent| Session {
                agent: (*agent).into(),
                project: "shop".into(),
                worktree: None,
                state: State::Works,
                since_at: None,
                is_in_background: false,
                lives: None,
                task: None,
            })
            .collect();
        shown
    };
    let held = works(&["new", "b", "a"]).in_the_place_of(&works(&["a", "gone", "b"]));
    let order: Vec<&str> = held.works.iter().map(|one| one.agent.as_str()).collect();
    assert_eq!(order, ["a", "b", "new"]);
}

#[test]
fn one_project_that_stands_above_already_is_told_by_its_worktrees() {
    let one = |project: &str, worktree: Option<&str>| Session {
        agent: "1-1".into(),
        project: project.into(),
        worktree: worktree.map(str::to_string),
        state: State::Works,
        since_at: None,
        is_in_background: false,
        lives: None,
        task: None,
    };
    let shop = [
        one("shop", None),
        one("shop", Some("fix")),
        one("shop", Some("a11y")),
    ];
    assert_eq!(
        named(&shop),
        Named::Worktrees {
            names: vec!["fix", "a11y"],
            unnamed: 1
        }
    );
    assert_eq!(named(&shop[..1]), Named::Projects(vec!["shop"]));
    let two = [
        one("shop", Some("fix")),
        one("atlas", None),
        one("shop", None),
    ];
    assert_eq!(named(&two), Named::Projects(vec!["shop", "atlas"]));
}

#[test]
fn a_name_keeps_both_ends_spells_out_hidden_signs_and_two_of_one_name_show_the_folder_above() {
    assert_eq!(short("shop"), "shop");
    let cut = short("customer-portal-backend-service");
    assert_eq!(cut, "customer-por…end-service");
    assert_eq!(cut.graphemes(true).count(), NAME_AT_MOST);
    assert_eq!(short("a\u{202e}b\nc"), "a\\u{202e}b c");
    // Korean from a Mac's file system comes as separate letters.
    let apart = "\u{1112}\u{1161}\u{11ab}".repeat(24);
    assert_eq!(short(&apart), apart);

    let far = [(1, "/a/x/web", Doing::Works), (2, "/b/x/web", Doing::Works)];
    let answer = tower(&[(0, &far)]).answer();
    let called = names(&answer.projects);
    let called: Vec<&str> = called.values().map(String::as_str).collect();
    assert_eq!(called, ["a/x/web", "b/x/web"]);

    let works = [
        (1, "/one/web", Doing::Works),
        (2, "/two/web", Doing::Works),
        (3, "/two/shop", Doing::Works),
    ];
    let answer = tower(&[(0, &works)]).answer();
    let called = names(&answer.projects);
    let called: Vec<&str> = called.values().map(String::as_str).collect();
    assert_eq!(called, ["one/web", "shop", "two/web"]);
}

#[test]
fn a_notice_names_the_project_and_where_to_answer() {
    let sessions = [
        (1, "/code/shop", Doing::WaitsForLeave),
        (2, "/code/atlas", Doing::Works),
    ];
    let standing = standing(&tower(&[(1, &[]), (5, &sessions)]));
    let notice = |project| notice(&standing, project, Language::English, &clock);
    let shop = notice("/code/shop").expect("a session waits there");
    assert_eq!(shop.title, "shop: waiting for approval since 5s");
    assert_eq!(shop.body, "Answer in the terminal or app it runs in");
    assert_eq!(notice("/code/atlas"), None);
    assert_eq!(notice("/code/gone"), None);
}

#[test]
fn a_notice_of_two_waits_counts_them() {
    let sessions = [
        (1, "/code/shop", Doing::WaitsForLeave),
        (2, "/code/shop", Doing::WaitsForAnswer),
    ];
    let standing = standing(&tower(&[(1, &sessions)]));
    let notice = notice(&standing, "/code/shop", Language::English, &clock);
    let notice = notice.expect("sessions wait there");
    assert_eq!(notice.title, "shop: 2 sessions waiting for you");
    assert_eq!(notice.body, "Answer in the terminals or apps they run in");
}

#[test]
fn a_notice_of_an_end_says_how_long_it_took_and_where() {
    let sessions = [(1, "/code/shop", Doing::Replied)];
    let standing = standing(&tower(&[(1, &sessions)]));
    let row = &standing.answer.projects[0].rows[0];
    let mut ended = Ended {
        project: "/code/shop".into(),
        agent: row.agent.clone(),
        took: Duration::from_secs(12 * 60 + 59),
    };
    let notice = |ended: &Ended| notice_of_end(&standing, ended, Language::English);
    let shop = notice(&ended).expect("the session is there");
    assert_eq!(shop.title, "shop: finished after 12 min");
    assert_eq!(shop.body, "Claude Code");
    ended.agent = "gone".into();
    assert_eq!(notice(&ended), None);
}

#[test]
fn the_notice_of_a_task_names_its_folders_and_not_what_the_person_typed() {
    let task = &asks("1", "t1", 0).task;
    let notice = |seconds| notice_of_task(task, Duration::from_secs(seconds), Language::English);
    assert_eq!(notice(8).title, "shop: finished");
    assert_eq!(notice(8).body, "shop-fix");
    assert_eq!(notice(3 * 60).title, "shop: finished after 3 min");
}

#[test]
fn a_task_that_waits_in_its_terminal_says_for_what_and_where() {
    let task = &asks("1", "t1", 0).task;
    let title = |wish| notice_of_waiting_task(task, wish, Language::English).title;
    assert!(title(TerminalWish::Leave).ends_with("waiting for approval"));
    assert!(title(TerminalWish::SignIn).ends_with("waiting for you to sign in"));
    assert!(title(TerminalWish::Unsaid).ends_with("waiting for you"));
}

#[test]
fn four_ends_of_one_look_are_one_notice_and_three_stay_three() {
    let notices = |count: usize| {
        let each = (1..=count).map(|number| Notice {
            title: "shop: finished".into(),
            body: format!("shop-{number}"),
        });
        told_together(each.collect(), Language::English)
    };
    assert_eq!(notices(3).len(), 3);
    let many = notices(4);
    let [one] = many.as_slice() else {
        panic!("{many:?}")
    };
    assert_eq!(one.title, "4 agents finished");
    assert_eq!(one.body, "shop-1, shop-2, shop-3…");
}

fn asks(id: &str, terminal: &str, second: u32) -> Request {
    Request {
        id: id.into(),
        terminal: terminal.into(),
        asked_at: Some(at(second)),
        task: Arc::new(Task {
            id: "7".into(),
            name: "Fix\nthe login".into(),
            folder: "/code/worktrees/shop-fix".into(),
            repository: "/code/shop".into(),
        }),
    }
}

/// The task's agent runs in terminal `t1`, as session 2.
fn asking(requests: Vec<Request>) -> Asking {
    Asking {
        requests,
        sessions: [("t1".to_string(), "2-1".to_string())].into(),
        ..Asking::default()
    }
}

#[test]
fn an_agent_of_a_task_that_asks_stands_once_and_the_icon_counts_it_once() {
    let sessions = [
        (1, "/code/atlas", Doing::WaitsForLeave),
        (2, "/code/shop", Doing::WaitsForLeave),
    ];
    let tower = tower(&[(0, &[]), (10, &sessions)]);
    let standing = standing(&tower);
    let asking = asking(vec![asks("a", "t1", 5), asks("b", "t1", 6)]);
    let shown = shown(&standing, &asking, false);
    assert_eq!(
        drawn(&shown.waits),
        [
            "shop/Fix the login Waits(Leave) 5s >",
            "atlas Waits(Leave) 10s >"
        ]
    );
    let task = shown.waits[0].task.as_ref().expect("a task");
    assert_eq!(task.folder, "shop-fix");
    let ids: Vec<&str> = task.asks.iter().map(|(id, _)| id.as_str()).collect();
    assert_eq!(ids, ["a", "b"]);
    let item = item(&standing, &shown, Language::English);
    assert_eq!(
        (item.picture, item.number),
        (Picture::NeedsYou, Some("2".into()))
    );
}

#[test]
fn a_request_shows_where_no_list_was_read_and_beside_what_that_says() {
    let asking = Asking {
        sessions: BTreeMap::new(),
        ..asking(vec![asks("a", "t1", 5)])
    };
    let off = not_asked(NotAsked::SwitchedOff);
    let shown = shown(&off, &asking, false);
    assert_eq!(
        drawn(&shown.waits),
        ["shop/Fix the login Waits(Leave) 5s >"]
    );
    assert_eq!(shown.statement, Some(Statement::SwitchedOff));
    let item = item(&off, &shown, Language::English);
    assert_eq!(item.picture, Picture::NeedsYou);
}

#[test]
fn a_session_that_got_its_answer_waits_no_more_in_the_panel_and_in_the_icon() {
    let sessions = [(2, "/code/shop", Doing::WaitsForLeave)];
    let tower = tower(&[(0, &sessions)]);
    let standing = standing(&tower);
    let asking = Asking {
        answered: ["2-1".to_string()].into(),
        ..asking(vec![])
    };
    let shown = shown(&standing, &asking, false);
    assert_eq!(drawn(&shown.waits), [""; 0]);
    assert_eq!(drawn(&shown.works), ["shop Works >"]);
    assert_eq!(shown.statement, Some(Statement::Calm), "all was read");
    let item = item(&standing, &shown, Language::English);
    assert_eq!(item.picture, Picture::Working);
    assert_eq!(item.spoken, "Ontology Atlas, 1 session working");
}

#[test]
fn an_answer_beside_a_lost_list_leaves_the_icon_to_tell_of_the_list() {
    let mut tower = tower(&[(0, &[(2, "/code/shop", Doing::WaitsForLeave)])]);
    let other = Source::Sessions {
        settings: "other".into(),
    };
    tower.ask([source(), other.clone()]);
    tower.read(&other, Err(NotRead), at(1));
    tower.read(&other, Err(NotRead), at(2));
    let standing = standing(&tower);
    let asking = Asking {
        answered: ["2-1".to_string()].into(),
        ..asking(vec![])
    };
    let shown = shown(&standing, &asking, false);
    assert!(matches!(shown.statement, Some(Statement::Lost { .. })));
    let item = item(&standing, &shown, Language::English);
    assert_eq!(item.picture, Picture::Trouble);
    assert!(!item.spoken.contains('0'), "{}", item.spoken);
}
