use std::fmt::Write as _;
use std::path::PathBuf;

use atlas_contract::Moment;
use control_tower::{Agent, AgentId, Doing, NotRead, ProjectId, Source, Tower};
use tower_watch::Projects;

use super::*;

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
        id: AgentId(number.to_string()),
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
        sessions: Vec::new(),
    }
}

fn not_asked(why: NotAsked) -> Standing {
    Standing {
        not_asked: Some(why),
        answer: Tower::default().answer(),
        projects: Projects::default(),
        sessions: Vec::new(),
    }
}

/// `text > where` can be pressed, `(text)` cannot, and what a line opens stands under it.
fn drawn(lines: &[Line], depth: usize) -> String {
    let mut text = String::new();
    for line in lines {
        let _ = write!(text, "{:depth$}", "", depth = depth * 2);
        let _ = match line {
            Line::Press(said, press) => writeln!(text, "{said} > {press:?}"),
            Line::Aside(said) => writeln!(text, "({said})"),
            Line::Separator => writeln!(text, "--"),
            Line::More(said, under) => write!(text, "{said}\n{}", drawn(under, depth + 1)),
        };
    }
    text
}

/// Without the two lasting lines, which every menu must end in.
fn menu(standing: &Standing, open: &str) -> String {
    let every = lines(
        standing,
        Some(Path::new(open)),
        false,
        Language::English,
        &clock,
    );
    let lasting = "Open Ontology Atlas > Window\n--\nQuit Ontology Atlas > Quit\n";
    let text = drawn(&every, 0);
    let known = text.strip_suffix(lasting).expect("the two lasting lines");
    known.strip_suffix("--\n").expect("a separator").to_string()
}

fn spoken(standing: &Standing) -> (Picture, Option<String>, String) {
    let item = item(standing, Language::English);
    (item.picture, item.number, item.spoken)
}

#[test]
fn a_wait_leads_to_needs_you_where_its_folder_is_open_and_says_where_to_answer_elsewhere() {
    let sessions = [
        (1, "/code/atlas", Doing::WaitsForLeave),
        (2, "/code/shop", Doing::WaitsForAnswer),
    ];
    let tower = tower(&[(0, &[]), (10, &sessions[..1]), (20, &sessions)]);
    let standing = standing(&tower);
    assert_eq!(
        menu(&standing, "/code/atlas/docs/ontology"),
        "atlas: waiting for approval since 10s > NeedsYou\n\
         shop: waiting for an answer since 20s\n  (Answer in the terminal or app it runs in)\n"
    );
    assert_eq!(
        menu(&standing, "/code/shop"),
        "atlas: waiting for approval since 10s\n  (Answer in the terminal or app it runs in)\n\
         shop: waiting for an answer since 20s > NeedsYou\n"
    );
    assert_eq!(
        spoken(&standing),
        (
            Picture::NeedsYou,
            Some("2".into()),
            "Ontology Atlas, 2 sessions need you".into()
        )
    );
}

#[test]
fn a_project_has_one_line_in_its_strongest_state_and_names_the_rest_under_it() {
    let tower = tower(&[
        (0, &[]),
        (
            10,
            &[
                (1, "/code/shop", Doing::Works),
                (2, "/code/shop", Doing::WaitsForLeave),
                (3, "/code/shop", Doing::WaitsForAnswer),
            ],
        ),
    ]);
    let standing = standing(&tower);
    assert_eq!(
        menu(&standing, "/code/atlas"),
        "shop: 2 sessions waiting for you\n  (Answer in the terminals or apps they run in)\n  --\n  \
         (Waiting for approval since 10s)\n  (Waiting for an answer since 10s)\n  \
         (Working since 10s)\n"
    );
}

#[test]
fn sessions_in_worktrees_are_told_apart_by_them_even_a_single_one() {
    let mut waits = agents(&[
        (1, "/code/shop", Doing::WaitsForAnswer),
        (2, "/code/shop", Doing::WaitsForLeave),
    ]);
    waits[1].place = "fix-login".into();
    let told = |sessions: Vec<Agent>| {
        let mut tower = Tower::default();
        tower.ask([source()]);
        tower.read(&source(), Ok(sessions), at(0));
        menu(&standing(&tower), "/code/atlas")
    };
    assert_eq!(
        told(waits.clone()),
        "shop: 2 sessions waiting for you\n  (Answer in the terminals or apps they run in)\n  --\n  \
         (shop: waiting for an answer)\n  (fix-login: waiting for approval)\n"
    );
    assert_eq!(
        told(waits.split_off(1)),
        "shop: waiting for approval\n  (Answer in the terminal or app it runs in)\n  --\n  \
         (fix-login: waiting for approval)\n"
    );
}

#[test]
fn what_works_stands_under_the_word_that_nobody_waits() {
    let tower = tower(&[(0, &[(1, "/code/atlas", Doing::Works)])]);
    assert_eq!(
        menu(&standing(&tower), "/code/atlas"),
        "No session needs you > Work\n(Checked: Claude Code in folders opened in Atlas)\n--\n\
         atlas: working > Work\n"
    );
}

#[test]
fn a_change_nobody_saw_is_told_without_a_time() {
    let tower = tower(&[(0, &[(1, "/code/atlas", Doing::WaitsForLeave)])]);
    let standing = standing(&tower);
    assert_eq!(
        menu(&standing, "/code/atlas"),
        "atlas: waiting for approval > NeedsYou\n"
    );
    assert_eq!(spoken(&standing).1, None, "one wait needs no number");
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
    let standing = standing(&tower);
    assert_eq!(
        menu(&standing, "/code/atlas"),
        "Atlas cannot tell whether a session waits for you > Work\n\
         (A Claude Code session list was last read at 5s)\n\
         atlas: was waiting for you at 5s > Work\n"
    );
    let (picture, _, said) = spoken(&standing);
    assert_eq!(picture, Picture::Trouble);
    assert_eq!(said, "Ontology Atlas, cannot tell whether a session waits");
}

#[test]
fn a_wait_is_told_before_the_list_that_is_lost_beside_it() {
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
    assert_eq!(
        menu(&standing(&tower), "/code/atlas"),
        "atlas: waiting for approval > NeedsYou\n\
         Atlas cannot tell whether another session waits for you > Work\n\
         (A Claude Code session list could not be read)\n"
    );
}

#[test]
fn what_may_wait_and_what_failed_stand_apart_from_what_works_and_rests() {
    let tower = tower(&[
        (0, &[]),
        (
            10,
            &[
                (1, "/code/a", Doing::Replied),
                (2, "/code/atlas", Doing::Works),
                (3, "/code/c", Doing::Failed),
                (4, "/code/d", Doing::Unclear),
            ],
        ),
    ]);
    let standing = standing(&tower);
    assert_eq!(
        menu(&standing, "/code/atlas"),
        "d: may be waiting for you\n  (Check it in the terminal or app it runs in)\n\
         c: failed at 10s\n  (Check it in the terminal or app it runs in)\n--\n\
         atlas: working since 10s > Work\n\
         1 project finished or idle\n  (a: since 10s)\n"
    );
    assert_eq!(
        spoken(&standing).2,
        "Ontology Atlas, 1 session may be waiting for you"
    );
}

#[test]
fn a_wait_outside_a_repository_is_not_sent_to_a_screen_that_does_not_show_it() {
    let tower = tower(&[(0, &[(1, "/code/atlas", Doing::WaitsForLeave)])]);
    let mut standing = standing(&tower);
    standing.projects = Projects::of(&["/code/atlas".into()], |_| vec![]);
    assert_eq!(
        menu(&standing, "/code/atlas"),
        "atlas: waiting for approval\n  (Answer in the terminal or app it runs in)\n"
    );
}

#[test]
fn a_wait_in_the_background_is_not_sent_to_a_screen_that_does_not_show_it() {
    let mut waits = agents(&[(1, "/code/atlas", Doing::WaitsForLeave)]);
    waits[0].is_in_background = true;
    let mut tower = Tower::default();
    tower.ask([source()]);
    tower.read(&source(), Ok(waits), at(0));
    assert_eq!(
        menu(&standing(&tower), "/code/atlas"),
        "atlas: waiting for approval\n  (Runs in the background: open claude agents in a terminal)\n"
    );
}

#[test]
fn looks_that_never_succeeded_read_as_reading_and_not_as_calm() {
    let mut standing = not_asked(NotAsked::NotToldYet);
    standing.not_asked = None;
    assert_eq!(
        menu(&standing, "/code/atlas"),
        "(Reading Claude Code's session list…)\n"
    );
}

#[test]
fn calm_says_what_was_looked_at() {
    let tower = tower(&[(0, &[]), (10, &[(1, "/code/atlas", Doing::Replied)])]);
    let standing = standing(&tower);
    assert_eq!(
        menu(&standing, "/code/atlas"),
        "No session needs you > Work\n(Checked: Claude Code in folders opened in Atlas)\n--\n\
         1 project finished or idle\n  atlas: since 10s > Work\n"
    );
    assert_eq!(spoken(&standing).0, Picture::Quiet);
}

#[test]
fn each_reason_to_know_nothing_has_its_own_line_and_never_reads_as_calm() {
    for (why, line, said) in [
        (
            NotAsked::NoFolder,
            "Open a folder to see what needs you > Window\n",
            "Ontology Atlas, no folder open",
        ),
        (
            NotAsked::SwitchedOff,
            "Turn on session status to see what needs you… > SessionStatus\n",
            "Ontology Atlas, session status off",
        ),
        (
            NotAsked::NotToldYet,
            "(Reading Claude Code's session list…)\n",
            "Ontology Atlas, reading sessions",
        ),
    ] {
        let standing = not_asked(why);
        assert_eq!(menu(&standing, "/code/atlas"), line);
        assert_eq!(
            spoken(&standing),
            (Picture::NothingKnown, None, said.to_string())
        );
    }
    let asked = standing(&tower(&[]));
    assert_eq!(
        menu(&asked, "/code/atlas"),
        "(Reading Claude Code's session list…)\n"
    );
    assert_eq!(spoken(&asked).0, Picture::NothingKnown);
}

#[test]
fn eight_rows_stand_and_the_rest_of_what_works_folds_but_no_wait_does() {
    let folders: Vec<String> = (10..22).map(|number| format!("/code/p{number}")).collect();
    let rows = |doing: Doing, count: usize| {
        let sessions: Vec<_> = folders[..count]
            .iter()
            .zip(1..)
            .map(|(folder, number)| (number, folder.as_str(), doing))
            .collect();
        let tower = tower(&[(0, &sessions)]);
        let every = lines(&standing(&tower), None, false, Language::English, &clock);
        let mut parts = every.split(|line| *line == Line::Separator);
        let first = parts.next().expect("what needs the person, or calm");
        let known = if doing == Doing::Works {
            parts.next()
        } else {
            Some(first)
        };
        known.expect("the rows").to_vec()
    };
    assert_eq!(rows(Doing::Works, 8).len(), 8);
    let folded = rows(Doing::Works, 12);
    assert_eq!(folded.len(), 8);
    let Some(Line::More(said, under)) = folded.last() else {
        panic!("the rest is not folded: {folded:?}");
    };
    assert_eq!((said.as_str(), under.len()), ("5 more projects", 5));
    assert_eq!(rows(Doing::WaitsForLeave, 12).len(), 12);
}

#[test]
fn a_name_keeps_both_ends_loses_hidden_signs_and_two_of_one_name_show_the_folder_above() {
    assert_eq!(short("shop"), "shop");
    let cut = short("customer-portal-backend-service");
    assert_eq!(cut, "customer-por…end-service");
    assert_eq!(cut.graphemes(true).count(), NAME_AT_MOST);
    assert_eq!(short("a\u{202e}b\nc"), "abc");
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
fn a_plan_to_end_once_no_agent_works_can_be_taken_back_beside_quit() {
    let last_of = |leaves| {
        let standing = standing(&tower(&[]));
        let every = lines(&standing, None, leaves, Language::English, &|_| {
            String::new()
        });
        let presses = every.into_iter().filter_map(|line| match line {
            Line::Press(_, press) => Some(press),
            _ => None,
        });
        presses
            .skip_while(|press| *press != Press::Window)
            .collect::<Vec<_>>()
    };
    assert_eq!(last_of(false).last(), Some(&Press::Quit));
    assert!(!last_of(false).contains(&Press::Stay));
    assert!(last_of(true).ends_with(&[Press::Stay, Press::Quit]));
}
