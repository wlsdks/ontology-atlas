use control_tower::{IconState, Sentence};

use super::*;

/// A watch over two projects, on a clock the test holds.
struct Desk {
    began: Instant,
    post: Post,
    some_unwatched: bool,
}

const WAITS: Doing = Doing::WaitsForLeave;

impl Desk {
    #[expect(clippy::disallowed_methods, reason = "a time to count from")]
    fn new() -> Self {
        let began = Instant::now();
        Self {
            began,
            post: Post::new(&["/own".into()], began),
            some_unwatched: false,
        }
    }

    fn at(&self, milliseconds: u64) -> Instant {
        self.began + Duration::from_millis(milliseconds)
    }

    fn look(&mut self, milliseconds: u64, homes: impl Into<Option<Vec<ToldHome>>>) -> Answer {
        let now = self.at(milliseconds);
        let chosen = ["/code/atlas", "/code/atlas/docs", "/code/shop"].map(PathBuf::from);
        let look = Look {
            homes: homes.into(),
            projects: Projects::of(&chosen, |folder| match folder.to_str() {
                Some("/code/atlas") => {
                    vec!["/code/atlas".into(), "/code/atlas-worktrees/fix".into()]
                }
                _ => vec![],
            }),
            some_unwatched: self.some_unwatched,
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
    desk.some_unwatched = true;
    desk.look(0, told([session(1, "/code/shop", Doing::Works)]));
    let answer = desk.look(10_000, None);
    assert_eq!(answer.sentence, Sentence::NotReadYet);
    assert_eq!(answer.projects, []);
    assert_eq!(desk.post.due_at(), None);
    let on = desk.at(60_000);
    desk.post.anything_changed(on);
    assert_eq!(desk.next_after(60_000), Some(SECOND));
}

#[test]
fn a_settings_folder_with_no_sessions_yet_is_looked_at_now_and_then() {
    let mut desk = Desk::new();
    desk.look(0, told([]));
    assert_eq!(desk.post.due_at(), None, "every folder is watched");
    desk.some_unwatched = true;
    desk.look(10_000, told([]));
    assert_eq!(desk.next_after(10_000), Some(UNWATCHED_EVERY));
}

#[test]
fn sessions_that_change_without_a_notice_twice_are_looked_at_every_minute() {
    let mut desk = Desk::new();
    let does = |doing| told([session(1, "/code/shop", doing)]);
    desk.look(0, does(Doing::Works));
    desk.look(300_000, does(WAITS));
    desk.look(600_000, does(WAITS));
    assert_eq!(desk.next_after(600_000), Some(UNWATCHED_EVERY), "once");
    desk.look(900_000, does(Doing::Works));
    desk.look(1_200_000, does(Doing::Works));
    assert_eq!(desk.next_after(1_200_000), Some(EVERY_MINUTE), "twice");
}

#[test]
fn a_change_that_is_told_early_or_late_or_was_never_compared_is_no_change_without_a_notice() {
    let mut desk = Desk::new();
    let does = |doing| told([session(1, "/code/shop", doing)]);
    let mut now = 0;
    for round in 0..4 {
        now = round * 1_000_000;
        // Before the look that sees it.
        desk.look(now, does(Doing::Works));
        desk.changes(now + 100_000, 1);
        desk.look(now + 110_000, does(WAITS));
        // After it.
        desk.look(now + 200_000, does(Doing::Works));
        desk.changes(now + 200_100, 1);
        // During a list that could not be read, and while a notice may have been lost.
        desk.look(now + 300_000, unread());
        desk.look(now + 400_000, does(WAITS));
        let lost = desk.at(now + 450_000);
        desk.post.anything_changed(lost);
        desk.look(now + 500_000, does(Doing::Replied));
        desk.changes(now + 990_000, 1);
    }
    desk.look(now + 1_000_000, does(Doing::Replied));
    assert_eq!(desk.next_after(now + 1_000_000), Some(UNWATCHED_EVERY));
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
