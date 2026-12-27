use std::io::{BufRead as _, BufReader};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::time::Instant;

use hand_rules::names::AppCopy;
use hand_rules::wire::{Permission, Told, ToldOf};
use tokio::runtime::{Builder, Runtime};

use super::*;
use crate::atlas_hand::{NoAnswer, answered};
use crate::planted::{NOTES, installed};

const LONG: Duration = Duration::from_secs(20);

/// A helper program in a thread, which speaks over the socket as the real one does.
#[derive(Clone)]
struct Spoken {
    builds: Arc<Mutex<Vec<&'static str>>>,
    does: fn(&Ask, &mut UnixStream) -> bool,
    is_vouched: Arc<AtomicBool>,
    started: Arc<AtomicUsize>,
    ended: Arc<AtomicUsize>,
}

impl Spoken {
    fn of(builds: &[&'static str], does: fn(&Ask, &mut UnixStream) -> bool) -> Self {
        Self {
            builds: Arc::new(Mutex::new(builds.to_vec())),
            does,
            is_vouched: Arc::new(AtomicBool::new(true)),
            started: Arc::default(),
            ended: Arc::default(),
        }
    }
}

struct Peer(Arc<AtomicBool>);

impl Vouches for Peer {
    fn sent_this(&self, _: &UnixStream) -> bool {
        self.0.load(Ordering::SeqCst)
    }
}

struct Running(Arc<AtomicBool>, Arc<AtomicUsize>);

impl Program for Running {
    fn has_ended(&mut self) -> bool {
        let has = self.0.load(Ordering::SeqCst);
        self.1.fetch_add(usize::from(has), Ordering::SeqCst);
        has
    }

    fn end_now(&mut self) {
        self.1.fetch_add(100, Ordering::SeqCst);
    }
}

impl Starts for Spoken {
    fn start(&self) -> Option<Started> {
        self.started.fetch_add(1, Ordering::SeqCst);
        let build = self.builds.lock().expect("whole").pop()?;
        let (ours, mut theirs) = UnixStream::pair().expect("a pair");
        let is_gone = Arc::new(AtomicBool::new(false));
        let (goes, does) = (Arc::clone(&is_gone), self.does);
        thread::spawn(move || {
            let hello = HelperLine::Hello(Hello {
                v: VERSION,
                hello: SERVER.into(),
                build: build.into(),
            });
            let mut asks = BufReader::new(theirs.try_clone().expect("a second end"));
            if tell(&mut theirs, &hello) {
                let mut line = String::new();
                while asks.read_line(&mut line).is_ok_and(|read| read > 0) {
                    let ask = serde_json::from_str(&line).expect("an ask");
                    line.clear();
                    if !does(&ask, &mut theirs) {
                        break;
                    }
                }
            }
            goes.store(true, Ordering::SeqCst);
        });
        Some(Started {
            socket: ours,
            peer: Box::new(Peer(Arc::clone(&self.is_vouched))),
            program: Box::new(Running(is_gone, Arc::clone(&self.ended))),
        })
    }
}

fn tell(to: &mut UnixStream, line: &HelperLine) -> bool {
    let mut text = serde_json::to_vec(line).expect("writes");
    text.push(b'\n');
    to.write_all(&text).is_ok()
}

fn allows(ask: &Ask, to: &mut UnixStream) -> bool {
    let what = ToldOf::Permission {
        is: Permission::Allowed,
    };
    tell(to, &HelperLine::Told(Told { id: ask.id, what }))
}

/// The seat goes before its runtime, which waits for the thread that hears the helper.
fn seat(spoken: &Spoken) -> (Runtime, Seat) {
    let runtime = Builder::new_multi_thread().build().expect("a runtime");
    let seat = Seat::new(Box::new(spoken.clone()), "2.18.0", runtime.handle().clone());
    (runtime, seat)
}

const fn may() -> AskOf {
    AskOf::Permission {
        app: None,
        prompts: true,
    }
}

fn notes() -> AppCopy {
    installed(NOTES, "Notes").copy
}

fn waits_until(is_so: impl Fn() -> bool) {
    let until = Instant::now() + LONG;
    while !is_so() {
        assert!(Instant::now() < until, "it never came");
        thread::sleep(Duration::from_millis(5));
    }
}

#[test]
fn one_helper_is_started_for_all_and_answers_each_ask_by_its_number() {
    let spoken = Spoken::of(&["2.18.0"], allows);
    let (_runtime, seat) = seat(&spoken);
    assert_eq!(seat.living(), None);
    let life = seat.wake().expect("it starts");
    assert_eq!(seat.wake(), Some(life));
    assert_eq!(spoken.started.load(Ordering::SeqCst), 1);
    let (first, second) = (seat.send(life, may()), seat.send(life, may()));
    let (first, second) = (first.expect("it goes out"), second.expect("it goes out"));
    assert!(second.id > first.id);
    for asked in [second, first] {
        let told = answered(&seat, life, &asked, LONG);
        assert!(matches!(told, Ok(ToldOf::Permission { .. })));
    }
}

#[test]
fn a_helper_of_another_build_is_ended_and_started_once_more() {
    // The last of the list is the first that starts.
    let spoken = Spoken::of(&["2.18.0", "2.17.0"], allows);
    let (_runtime, seat) = seat(&spoken);
    assert!(seat.wake().is_some());
    waits_until(|| spoken.ended.load(Ordering::SeqCst) == 1);

    let spoken = Spoken::of(&["2.18.0", "2.17.0", "2.17.0"], allows);
    let (_runtime, seat) = super::tests::seat(&spoken);
    assert_eq!(seat.wake(), None);
    assert_eq!(spoken.started.load(Ordering::SeqCst), STARTS);
}

#[test]
fn whoever_waits_for_a_helper_that_dies_hears_that_nobody_can_tell() {
    let spoken = Spoken::of(&["2.18.0", "2.18.0"], |_, _| false);
    let (_runtime, seat) = seat(&spoken);
    let life = seat.wake().expect("it starts");
    let asked = seat.send(life, may()).expect("it goes out");
    assert_eq!(answered(&seat, life, &asked, LONG), Err(NoAnswer::Gone));
    waits_until(|| seat.living().is_none());
    assert!(seat.send(life, may()).is_none());
    assert_ne!(seat.wake(), Some(life), "the next one counts anew");
}

#[test]
fn a_helper_that_hangs_over_an_ask_is_ended() {
    let spoken = Spoken::of(&["2.18.0"], |_, _| true);
    let (_runtime, seat) = seat(&spoken);
    let life = seat.wake().expect("it starts");
    let asked = seat.send(life, may()).expect("it goes out");
    let told = answered(&seat, life, &asked, Duration::from_millis(20));
    assert_eq!((told, seat.living()), (Err(NoAnswer::Late), None));
    waits_until(|| spoken.ended.load(Ordering::SeqCst) == 1);
}

/// Another conversation's large app is read first.
#[test]
fn an_ask_that_waits_behind_a_slow_one_is_not_late_for_that() {
    const PATIENCE: Duration = Duration::from_millis(500);
    let spoken = Spoken::of(&["2.18.0"], |ask, to| {
        if matches!(ask.what, AskOf::Permission { app: Some(_), .. }) {
            thread::sleep(PATIENCE + Duration::from_millis(200));
        }
        allows(ask, to)
    });
    let (_runtime, seat) = seat(&spoken);
    let life = seat.wake().expect("it starts");
    let slow = AskOf::Permission {
        app: Some(notes()),
        prompts: true,
    };
    let slow = seat.send(life, slow).expect("it goes out");
    let behind = seat.send(life, may()).expect("it goes out");
    let behind = answered(&seat, life, &behind, PATIENCE);
    assert!(matches!(behind, Ok(ToldOf::Permission { .. })));
    assert!(answered(&seat, life, &slow, LONG).is_ok());
    assert_eq!(seat.living(), Some(life));
}

/// It reads nothing any more, so its socket fills up.
#[test]
fn whoever_asks_a_helper_that_hangs_does_not_wait_for_it() {
    let spoken = Spoken::of(&["2.18.0"], |_, _| {
        thread::sleep(Duration::from_secs(3));
        false
    });
    let (_runtime, seat) = seat(&spoken);
    let life = seat.wake().expect("it starts");
    let long = AskOf::Act {
        app: notes(),
        requirement: "a".repeat(256 * 1024),
        act: hand_rules::acts::HandAct::Key { key: "up".into() },
        while_in_front: false,
    };
    let began = Instant::now();
    let asked: Vec<_> = (0..4).map(|_| seat.send(life, long.clone())).collect();
    assert!(began.elapsed() < Duration::from_secs(1), "it waited");
    // Each of them may have gone out, so nobody can tell.
    for asked in asked.iter().flatten() {
        assert_eq!(answered(&seat, life, asked, LONG), Err(NoAnswer::Gone));
    }
    assert_eq!(seat.living(), None);
}

#[test]
fn a_line_that_somebody_else_wrote_ends_the_talk_unread() {
    let spoken = Spoken::of(&["2.18.0"], allows);
    let (_runtime, seat) = seat(&spoken);
    let life = seat.wake().expect("it starts");
    spoken.is_vouched.store(false, Ordering::SeqCst);
    let asked = seat.send(life, may()).expect("it goes out");
    assert_eq!(answered(&seat, life, &asked, LONG), Err(NoAnswer::Gone));
    waits_until(|| seat.living().is_none());
}

#[test]
fn a_stranger_is_not_heard_at_all() {
    let spoken = Spoken::of(&["2.18.0", "2.18.0"], allows);
    spoken.is_vouched.store(false, Ordering::SeqCst);
    let (_runtime, seat) = seat(&spoken);
    assert_eq!(seat.wake(), None);
}

#[test]
fn a_note_tells_which_app_the_person_uses() {
    let spoken = Spoken::of(&["2.18.0"], |ask, to| {
        let app = installed(NOTES, "Notes").copy.id;
        tell(to, &HelperLine::Note(Note::InFront { app, is: true })) && allows(ask, to)
    });
    let (_runtime, seat) = seat(&spoken);
    let life = seat.wake().expect("it starts");
    assert_eq!(seat.is_in_front(&notes().id), None);
    let asked = seat.send(life, may()).expect("it goes out");
    answered(&seat, life, &asked, LONG).expect("it answers");
    assert_eq!(seat.is_in_front(&notes().id), Some(true));
}
