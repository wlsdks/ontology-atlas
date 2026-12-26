//! The watch as Atlas runs it: on its own, with whoever draws the answer only following.
#![expect(
    clippy::disallowed_methods,
    reason = "a test holds the clock, and writes the files Claude Code writes"
)]

use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicU32, Ordering};
use std::time::{Duration, Instant};

use atlas_contract::Moment;
use control_tower::{Answer, Doing, IconState, Sentence};
use tokio::runtime::Handle;
use tokio::sync::watch;
use tokio::time::{sleep, timeout};
use tower_watch::{NotAsked, Standing, Surroundings, ToldHome, ToldSession, TowerWatch};

/// One settings folder whose list says what the test says, or takes as long as it says.
#[derive(Clone)]
struct Claude {
    settings: PathBuf,
    does: Arc<watch::Sender<Option<Doing>>>,
    takes: Duration,
    lists: Arc<AtomicU32>,
    chosen: Arc<watch::Sender<Vec<PathBuf>>>,
    switch: Arc<watch::Sender<Result<(), NotAsked>>>,
}

impl Claude {
    fn in_folder(settings: &Path) -> Self {
        Self {
            settings: settings.into(),
            does: Arc::default(),
            takes: Duration::ZERO,
            lists: Arc::default(),
            chosen: Arc::new(watch::Sender::new(vec!["/code/shop".into()])),
            switch: Arc::new(watch::Sender::new(Ok(()))),
        }
    }

    fn now_does(&self, doing: Doing) {
        self.does.send_replace(Some(doing));
    }

    fn asked(&self) -> u32 {
        self.lists.load(Ordering::SeqCst)
    }

    fn watched(&self) -> TowerWatch {
        let settings = [self.settings.clone()];
        TowerWatch::start(&Handle::current(), &settings, self.clone())
    }
}

impl Surroundings for Claude {
    fn settings(&self) -> Vec<PathBuf> {
        vec![self.settings.clone()]
    }

    fn may_ask(&self) -> Result<(), NotAsked> {
        *self.switch.borrow()
    }

    fn lists(&self) -> Result<Vec<ToldHome>, NotAsked> {
        self.lists.fetch_add(1, Ordering::SeqCst);
        std::thread::sleep(self.takes);
        let session = |doing| ToldSession {
            process: 7,
            started_at_ms: 1,
            folder: "/code/shop/src".into(),
            doing,
            is_in_background: false,
        };
        let doing = *self.does.borrow();
        Ok(vec![ToldHome {
            settings: self.settings.clone(),
            sessions: Some(doing.map(session).into_iter().collect()),
        }])
    }

    fn lies_at(&self, folder: &Path) -> Option<PathBuf> {
        std::fs::canonicalize(folder).ok()
    }

    fn chosen(&self) -> Vec<PathBuf> {
        self.chosen.borrow().clone()
    }

    fn worktrees_of(&self, _: &Path) -> Vec<PathBuf> {
        vec![]
    }

    fn now(&self) -> Instant {
        tokio::time::Instant::now().into_std()
    }

    fn moment(&self) -> Moment {
        Moment::at_epoch_ms(1_798_000_000_000).expect("a moment")
    }
}

fn in_real_time(test: impl Future<Output = ()>) {
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_time()
        .build();
    runtime.expect("a runtime").block_on(test);
}

/// The clock jumps to the next thing due whenever nothing runs.
fn on_a_held_clock(test: impl Future<Output = ()>) {
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_time()
        .start_paused(true)
        .build();
    runtime.expect("a runtime").block_on(test);
}

async fn until(watch: &TowerWatch, limit: Duration, is_it: impl Fn(&Answer) -> bool) -> bool {
    let mut standings = watch.standings();
    let is_it = |told: &Standing| told.not_asked.is_none() && is_it(&told.answer);
    let found = timeout(limit, standings.wait_for(is_it)).await;
    matches!(found, Ok(Ok(_)))
}

#[test]
fn a_wait_shows_soon_after_claude_code_writes_it_down() {
    in_real_time(async {
        let settings = tempfile::tempdir().unwrap();
        let sessions = settings.path().join("sessions");
        std::fs::create_dir(&sessions).unwrap();
        let claude = Claude::in_folder(settings.path());
        let watch = claude.watched();
        let is_quiet = |answer: &Answer| answer.sentence == Sentence::Quiet;
        assert!(until(&watch, Duration::from_secs(5), is_quiet).await);

        claude.now_does(Doing::WaitsForLeave);
        let since = Instant::now();
        std::fs::write(sessions.join("7.json"), "{}").unwrap();
        let is_called = |answer: &Answer| matches!(answer.icon, IconState::NeedsYou { .. });
        assert!(until(&watch, Duration::from_secs(12), is_called).await);
        assert!(since.elapsed() >= Duration::from_secs(1), "it had to stand");
        assert_eq!(claude.asked(), 2);
    });
}

#[test]
fn with_no_session_it_looks_every_five_minutes_or_when_it_is_told_to() {
    on_a_held_clock(async {
        // Without its `sessions`: the system may tell late that one was made, and that is one look more.
        let settings = tempfile::tempdir().unwrap();
        let claude = Claude::in_folder(settings.path());
        let watch = claude.watched();
        sleep(Duration::from_mins(61)).await;
        assert_eq!(claude.asked(), 13);

        claude.now_does(Doing::Works);
        watch.look_again(claude.now());
        let works = |answer: &Answer| answer.icon == IconState::Working;
        assert!(until(&watch, Duration::from_secs(2), works).await);
    });
}

#[test]
fn a_folder_that_gets_its_sessions_later_is_watched_from_then_on() {
    on_a_held_clock(async {
        let settings = tempfile::tempdir().expect("a folder");
        let claude = Claude::in_folder(settings.path());
        let watch = claude.watched();
        sleep(Duration::from_mins(1)).await;
        assert_eq!(claude.asked(), 1);
        let sessions = settings.path().join("sessions");
        std::fs::create_dir(&sessions).expect("its sessions");
        sleep(Duration::from_mins(5)).await;
        assert_eq!(claude.asked(), 2, "nothing told of the folder itself");

        // The system tells of a write in its own time.
        tokio::time::resume();
        claude.now_does(Doing::Works);
        std::fs::write(sessions.join("7.json"), "{}").expect("a session's file");
        let works = |answer: &Answer| answer.icon == IconState::Working;
        assert!(until(&watch, Duration::from_secs(8), works).await);
    });
}

#[test]
fn whoever_follows_is_woken_only_by_another_answer() {
    on_a_held_clock(async {
        let settings = tempfile::tempdir().unwrap();
        let claude = Claude::in_folder(settings.path());
        claude.now_does(Doing::Works);
        let watch = claude.watched();
        let mut answers = watch.standings();
        answers.changed().await.unwrap();
        let more = timeout(Duration::from_hours(2), answers.changed()).await;
        assert!(more.is_err(), "the same answer was told again");
        assert!(claude.asked() > 10);
    });
}

#[test]
fn dropped_it_asks_no_more() {
    on_a_held_clock(async {
        let settings = tempfile::tempdir().unwrap();
        let claude = Claude::in_folder(settings.path());
        claude.now_does(Doing::Works);
        drop(claude.watched());
        sleep(Duration::from_hours(1)).await;
        assert!(claude.asked() <= 1);
    });
}

#[test]
fn with_no_folder_open_no_list_is_asked_for_and_the_reason_is_told() {
    on_a_held_clock(async {
        let settings = tempfile::tempdir().expect("a folder");
        let claude = Claude::in_folder(settings.path());
        claude.now_does(Doing::Works);
        let folders = claude.chosen.send_replace(vec![]);
        let watch = claude.watched();
        sleep(Duration::from_mins(30)).await;
        let told = watch.standings().borrow().clone();
        assert_eq!(told.not_asked, Some(NotAsked::NoFolder));
        assert_eq!(claude.asked(), 0);

        claude.chosen.send_replace(folders);
        watch.look_again(claude.now());
        let works = |answer: &Answer| answer.icon == IconState::Working;
        assert!(until(&watch, Duration::from_secs(2), works).await);
        let told = watch.standings().borrow().clone();
        let project = told.projects.holding(Path::new("/code/shop/docs"));
        assert_eq!(project.expect("the open project").name, "shop");
    });
}

#[test]
fn switched_off_it_tells_nothing_at_once_and_switched_on_it_looks_at_once() {
    on_a_held_clock(async {
        let settings = tempfile::tempdir().expect("a folder");
        let claude = Claude::in_folder(settings.path());
        claude.now_does(Doing::WaitsForLeave);
        let turn = |to| {
            claude.switch.send_modify(|switch| *switch = to);
        };
        turn(Err(NotAsked::NotToldYet));
        let watch = claude.watched();
        sleep(Duration::from_secs(2)).await;
        assert_eq!(claude.asked(), 0);

        turn(Ok(()));
        watch.look_again(claude.now());
        let waits = |answer: &Answer| matches!(answer.icon, IconState::NeedsYou { .. });
        assert!(until(&watch, Duration::from_secs(1), waits).await);

        turn(Err(NotAsked::SwitchedOff));
        watch.look_again(claude.now());
        let told = watch.standings().borrow().clone();
        assert_eq!(told.not_asked, Some(NotAsked::SwitchedOff));
        assert_eq!(told.answer.projects, []);
        let asked = claude.asked();
        sleep(Duration::from_hours(1)).await;
        let told = watch.standings().borrow().clone();
        assert_eq!(told.not_asked, Some(NotAsked::SwitchedOff));
        assert_eq!(claude.asked(), asked);
    });
}
