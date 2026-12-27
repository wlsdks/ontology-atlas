use control_tower::{IconState, Kind, Row, Sentence};

use super::*;
use crate::watch::{Standing, Whereabouts};

/// A watch over two projects, on a clock the test holds.
struct Desk {
    began: Instant,
    post: Post,
}

const WAITS: Doing = Doing::WaitsForLeave;

impl Desk {
    #[expect(clippy::disallowed_methods, reason = "a time to count from")]
    fn new() -> Self {
        let began = Instant::now();
        Self {
            began,
            post: Post::new(&["/own".into()], began),
        }
    }

    fn at(&self, milliseconds: u64) -> Instant {
        self.began + Duration::from_millis(milliseconds)
    }

    fn look(&mut self, milliseconds: u64, homes: Vec<ToldHome>) -> Answer {
        self.asks(milliseconds, Ok(homes))
    }

    fn asks(&mut self, milliseconds: u64, homes: Result<Vec<ToldHome>, NotAsked>) -> Answer {
        let now = self.at(milliseconds);
        let chosen = ["/code/atlas", "/code/atlas/docs", "/code/shop"].map(PathBuf::from);
        let look = Look {
            homes,
            projects: Projects::of(&chosen, |folder| match folder.to_str() {
                Some("/code/atlas") => {
                    vec!["/code/atlas".into(), "/code/atlas-worktrees/fix".into()]
                }
                _ => vec![],
            }),
        };
        self.post.begins(now);
        self.post.looked(&look, moment(milliseconds), now, now);
        self.post.answer()
    }

    fn changes(&mut self, milliseconds: u64, process: u32) {
        self.post.session_changed(process, self.at(milliseconds));
    }

    fn next_after(&self, milliseconds: u64) -> Option<Duration> {
        let due = self.post.due_at()?;
        Some(due.saturating_duration_since(self.at(milliseconds)))
    }
}

fn moment(milliseconds: u64) -> Moment {
    let milliseconds = i64::try_from(milliseconds).expect("a small number");
    Moment::at_epoch_ms(1_798_000_000_000 + milliseconds).expect("a moment")
}

fn session(process: u32, folder: &str, doing: Doing) -> ToldSession {
    ToldSession {
        process,
        started_at_ms: 1,
        folder: folder.into(),
        doing,
        is_in_background: false,
    }
}

fn home(settings: &str, sessions: Option<Vec<ToldSession>>) -> ToldHome {
    let settings = settings.into();
    ToldHome { settings, sessions }
}

fn told(sessions: impl IntoIterator<Item = ToldSession>) -> Vec<ToldHome> {
    vec![home("/own", Some(sessions.into_iter().collect()))]
}

fn unread() -> Vec<ToldHome> {
    vec![home("/own", None)]
}

fn projects_of(answer: &Answer) -> Vec<(&str, usize)> {
    let projects = answer.projects.iter();
    projects
        .map(|project| (project.name.as_str(), project.rows.len()))
        .collect()
}

const SECOND: Duration = Duration::from_secs(1);

#[test]
fn a_wait_is_told_with_its_project_wherever_in_it_the_session_stands() {
    let mut desk = Desk::new();
    let answer = desk.look(
        0,
        told([
            session(1, "/code/atlas/docs/specs", Doing::Works),
            session(2, "/code/atlas-worktrees/fix/src", Doing::Replied),
            session(3, "/code/shop", WAITS),
            session(4, "/code/shop-two", WAITS),
        ]),
    );
    let one = atlas_contract::Count::of(1);
    assert_eq!(answer.icon, IconState::NeedsYou { waits: one });
    assert_eq!(projects_of(&answer), [("shop", 1), ("atlas", 2)]);
    let places = answer.projects[1].rows.iter().map(|row| row.place.as_str());
    assert_eq!(places.collect::<Vec<_>>(), ["atlas", "fix"]);
}

#[test]
fn a_wait_that_a_hook_answers_at_once_never_calls_the_person() {
    let mut desk = Desk::new();
    desk.look(0, told([]));
    desk.changes(20_000, 1);
    desk.changes(24_900, 1);
    let waits = || told([session(1, "/code/shop", WAITS)]);
    assert_eq!(desk.look(25_000, waits()).icon, IconState::Working);
    assert_eq!(desk.next_after(25_000), Some(10 * SECOND), "asked again");
    let answer = desk.look(35_000, waits());
    assert!(matches!(answer.icon, IconState::NeedsYou { .. }));
}

#[test]
fn a_list_that_fails_twice_is_trouble_and_never_nothing_waits() {
    let mut desk = Desk::new();
    assert_eq!(desk.look(0, told([])).sentence, Sentence::Quiet);
    assert_eq!(desk.look(10_000, unread()).sentence, Sentence::Quiet);
    let answer = desk.look(20_000, unread());
    assert_eq!(answer.icon, IconState::Trouble);
    assert!(matches!(answer.sentence, Sentence::Lost { .. }));
}

#[test]
fn looks_that_never_once_succeed_are_trouble_too() {
    let mut desk = Desk::new();
    for milliseconds in [0, 20_000] {
        let now = desk.at(milliseconds);
        desk.post.begins(now);
        desk.post.failed(moment(milliseconds), now);
    }
    let lost = Sentence::Lost { last_read_at: None };
    assert_eq!(desk.post.answer().sentence, lost);
}

#[test]
fn reads_switched_off_keep_nothing_and_ask_nothing_until_they_are_on_again() {
    let mut desk = Desk::new();
    desk.look(0, told([session(1, "/code/shop", Doing::Works)]));
    let answer = desk.asks(10_000, Err(NotAsked::SwitchedOff));
    assert_eq!(answer.sentence, Sentence::NotReadYet);
    assert_eq!(answer.projects, []);
    assert_eq!(desk.post.due_at(), None);
    desk.changes(30_000, 1);
    assert_eq!(desk.post.due_at(), None, "a session's change asks nothing");
    let on = desk.at(60_000);
    desk.post.anything_changed(on);
    assert_eq!(desk.next_after(60_000), Some(Duration::ZERO));
}

#[test]
fn lists_that_fail_from_the_moment_they_are_switched_on_are_trouble() {
    let mut desk = Desk::new();
    desk.asks(0, Err(NotAsked::NotToldYet));
    let on = desk.at(5_000);
    desk.post.anything_changed(on);
    for milliseconds in [5_000, 30_000] {
        let now = desk.at(milliseconds);
        desk.post.begins(now);
        desk.post.failed(moment(milliseconds), now);
    }
    assert_eq!(desk.post.answer().icon, IconState::Trouble);
}

#[test]
fn a_press_is_followed_at_once_however_often_the_lists_failed() {
    let mut desk = Desk::new();
    for start in [0, 10_000, 20_000] {
        let now = desk.at(start);
        desk.post.begins(now);
        desk.post.failed(moment(start), now);
    }
    desk.changes(21_000, 1);
    assert!(desk.next_after(22_000) > Some(30 * SECOND), "it rests");
    let press = desk.at(22_000);
    desk.post.pressed(press);
    assert_eq!(desk.next_after(22_000), Some(Duration::ZERO));
    desk.look(22_000, told([session(1, "/code/shop", Doing::Works)]));
    assert!(
        desk.next_after(22_000) >= Some(10 * SECOND),
        "it is one look"
    );
}

#[test]
fn a_wait_in_a_folder_that_counts_from_now_on_has_no_time() {
    let mut desk = Desk::new();
    let all = || {
        told([
            session(1, "/code/shop", WAITS),
            session(2, "/code/late", WAITS),
        ])
    };
    desk.look(0, all());
    let chosen = ["/code/shop", "/code/late"].map(PathBuf::from);
    let now = desk.at(60_000);
    let look = Look {
        homes: Ok(all()),
        projects: Projects::of(&chosen, |_| vec![]),
    };
    desk.post.looked(&look, moment(60_000), now, now);
    let answer = desk.post.answer();
    let late = answer.projects.iter().find(|it| it.name == "late");
    assert_eq!(late.expect("the late one").rows[0].since_at, None);
}

#[test]
fn a_session_that_began_in_a_folder_made_since_the_last_look_has_its_time() {
    let began_at = |milliseconds: u64| ToldSession {
        started_at_ms: moment(milliseconds).epoch_ms(),
        ..session(2, "/code/shop-worktrees/fix", Doing::Replied)
    };
    for (began, since_at) in [(5_000, None), (15_000, Some(moment(20_000)))] {
        let mut desk = Desk::new();
        desk.look(10_000, told([session(1, "/code/shop", Doing::Works)]));
        let look = Look {
            homes: Ok(told([began_at(began)])),
            projects: Projects::of(&["/code/shop".into()], |_| {
                vec!["/code/shop".into(), "/code/shop-worktrees/fix".into()]
            }),
        };
        let now = desk.at(20_000);
        desk.post.looked(&look, moment(20_000), now, now);
        let row = &desk.post.answer().projects[0].rows[0];
        assert_eq!(row.since_at, since_at, "began at {began}");
    }
}

#[test]
fn with_no_session_a_look_is_taken_now_and_then() {
    let mut desk = Desk::new();
    desk.look(0, told([]));
    assert_eq!(desk.next_after(0), Some(NOW_AND_THEN));
}

#[test]
fn sessions_that_change_without_a_notice_twice_are_looked_at_every_minute() {
    let mut desk = Desk::new();
    desk.look(0, does(Doing::Works));
    desk.look(300_000, does(WAITS));
    desk.look(600_000, does(WAITS));
    assert_eq!(desk.next_after(600_000), Some(NOW_AND_THEN), "once");
    desk.look(900_000, does(Doing::Works));
    desk.look(1_200_000, does(Doing::Works));
    assert_eq!(desk.next_after(1_200_000), Some(EVERY_MINUTE), "twice");
    desk.changes(1_210_000, 1);
    desk.look(1_215_000, does(Doing::Works));
    assert_eq!(desk.next_after(1_215_000), Some(NOW_AND_THEN), "told again");
}

/// Goes through `round` four times, 1,000 s apart, and tells whether the looks still wait for notices.
fn still_trusts_notices(round: impl Fn(&mut Desk, u64)) -> bool {
    let mut desk = Desk::new();
    for start in [0, 1_000_000, 2_000_000, 3_000_000] {
        round(&mut desk, start);
    }
    // Two looks alike: the first settles what the round left open.
    for milliseconds in [4_000_000, 4_100_000] {
        desk.changes(milliseconds - 5_000, 1);
        desk.look(milliseconds, does(Doing::Works));
    }
    desk.next_after(4_100_000) == Some(NOW_AND_THEN)
}

fn does(doing: Doing) -> Vec<ToldHome> {
    told([session(1, "/code/shop", doing)])
}

#[test]
fn a_change_told_of_before_or_just_after_the_look_that_saw_it_is_a_notice() {
    assert!(still_trusts_notices(|desk, start| {
        desk.changes(start + 90_000, 1);
        desk.look(start + 100_000, does(Doing::Works));
        desk.look(start + 200_000, does(WAITS));
        desk.changes(start + 200_100, 1);
        desk.look(start + 300_000, does(WAITS));
    }));
}

#[test]
fn a_list_that_could_not_be_read_says_of_no_session_that_it_changed() {
    assert!(still_trusts_notices(|desk, start| {
        desk.changes(start + 90_000, 1);
        desk.look(start + 100_000, does(Doing::Works));
        desk.look(start + 200_000, unread());
        desk.look(start + 300_000, does(Doing::Works));
        desk.look(start + 400_000, does(Doing::Works));
    }));
}

#[test]
fn a_change_whose_notice_may_be_among_the_lost_ones_does_not_count() {
    assert!(still_trusts_notices(|desk, start| {
        desk.changes(start + 90_000, 1);
        desk.look(start + 100_000, does(Doing::Works));
        let lost = desk.at(start + 150_000);
        desk.post.anything_changed(lost);
        desk.look(start + 200_000, does(WAITS));
        desk.look(start + 300_000, does(WAITS));
    }));
}

#[test]
fn a_repository_inside_a_chosen_folder_is_a_project_of_its_own() {
    let chosen = ["/code", "/code/shop"].map(PathBuf::from);
    let projects = Projects::of(&chosen, |folder| match folder.to_str() {
        Some("/code/shop") => vec![folder.to_path_buf()],
        _ => vec![],
    });
    let name = |folder: &str| Some(projects.holding(folder.as_ref())?.name.clone());
    assert_eq!(name("/code/shop/src").as_deref(), Some("shop"));
    assert_eq!(name("/code/notes").as_deref(), Some("code"));
    assert_eq!(name("/elsewhere"), None);
    let shown = |folder: &str| projects.repository_holding(folder.as_ref()).is_some();
    assert!(shown("/code/shop/docs"));
    assert!(!shown("/code/notes"));
}

#[test]
fn one_folder_that_cannot_be_read_hides_nothing_of_the_others() {
    let mut desk = Desk::new();
    let both = || {
        let waits = vec![session(1, "/code/shop", WAITS)];
        vec![home("/own", None), home("/work", Some(waits))]
    };
    desk.look(0, both());
    let answer = desk.look(10_000, both());
    assert!(matches!(answer.sentence, Sentence::Waits { .. }));
    assert_eq!(answer.gaps.len(), 1);
    desk.look(20_000, both());
    desk.look(30_000, both());
    assert_eq!(desk.next_after(30_000), Some(EVERY_MINUTE), "asked again");
    desk.changes(41_000, 1);
    assert_eq!(desk.next_after(41_000), Some(SECOND), "no later for it");
}

/// Where a session of process 7 in `folder` is found, once the person chose `chosen` in that order.
/// `/code/atlas` is a repository with a worktree beside it, `/code/shop` one without.
fn found(chosen: &[&str], folder: &str) -> Option<Whereabouts> {
    let mut desk = Desk::new();
    let chosen: Vec<PathBuf> = chosen.iter().map(PathBuf::from).collect();
    let atlas = ["/code/atlas", "/code/atlas-worktrees/fix"];
    let projects = Projects::of(&chosen, |folder| match folder.to_str() {
        Some(top) if atlas.contains(&top) => atlas.map(PathBuf::from).to_vec(),
        Some("/code/shop") => vec![folder.to_path_buf()],
        _ => vec![],
    });
    let look = Look {
        homes: Ok(told([
            session(6, "/code/shop", WAITS),
            session(7, folder, WAITS),
        ])),
        projects: projects.clone(),
    };
    let now = desk.at(0);
    desk.post.begins(now);
    desk.post.looked(&look, moment(0), now, now);
    let standing = Standing {
        answer: desk.post.answer(),
        projects,
        ..Standing::before_any_look()
    };
    let mut rows = standing.answer.projects.iter().flat_map(|one| &one.rows);
    let row = rows.find(|row| row.agent == "7-1")?;
    let chat = Row {
        kind: Kind::Chat,
        ..row.clone()
    };
    assert_eq!(standing.whereabouts(&chat), None, "a chat is no session");
    let later = Row {
        agent: "7-2".into(),
        ..row.clone()
    };
    assert_eq!(
        standing.whereabouts(&later),
        None,
        "another run of its process"
    );
    standing.whereabouts(row)
}

fn atlas(folders: &[&str]) -> Whereabouts {
    Whereabouts {
        repository: "/code/atlas".into(),
        folders: folders.iter().map(PathBuf::from).collect(),
        process: 7,
        started_at_ms: 1,
    }
}

#[test]
fn a_session_is_found_in_every_chosen_folder_of_its_repository_and_of_no_other() {
    let fix = "/code/atlas-worktrees/fix";
    let map_first = ["/code/shop", "/code/atlas/docs", "/code/atlas", fix];
    for session in [
        "/code/atlas/src",
        "/code/atlas/docs",
        "/code/atlas-worktrees/fix",
    ] {
        // In the order they were chosen: the window opens the map, and not what was chosen for code.
        assert_eq!(
            found(&map_first, session),
            Some(atlas(&map_first[1..])),
            "{session}"
        );
        let whole_first = ["/code/atlas", "/code/atlas/docs"];
        assert_eq!(
            found(&whole_first, session),
            Some(atlas(&whole_first)),
            "{session}"
        );
    }
}

#[test]
fn a_project_chosen_by_a_worktree_alone_is_found_there() {
    let worktree = "/code/atlas-worktrees/fix";
    let found = found(&[worktree], "/code/atlas/src");
    assert_eq!(found, Some(atlas(&[worktree])));
}

#[test]
fn a_session_outside_git_or_outside_every_project_is_found_nowhere() {
    assert_eq!(found(&["/code/notes"], "/code/notes"), None);
    assert_eq!(found(&["/code", "/code/shop"], "/code/notes"), None);
    assert_eq!(found(&["/code/shop"], "/elsewhere"), None);
}
