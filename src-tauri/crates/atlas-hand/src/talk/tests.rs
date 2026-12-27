use std::io::{BufReader, Lines};
use std::os::unix::net::UnixStream;
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread::JoinHandle;

use hand_rules::seen::{AsAsked, Outcome};

use super::*;
use crate::progress::Flags;

const SOON: Duration = Duration::from_secs(5);
const NOTES: &str = r#"{"id":"com.apple.notes","path":"/x"}"#;

/// What the scripted app does with an act, told by the test as the act runs.
#[derive(Clone, Copy)]
enum Step {
    /// It is about to be touched, unless the act was called off.
    GoesOut,
    /// It is done.
    Ends,
    /// The app gives an error for it.
    Fails,
}

struct Scripted {
    progress: Arc<Progress>,
    began: Sender<()>,
    steps: Receiver<Step>,
    is_in_front: Arc<AtomicBool>,
}

impl Apps for Scripted {
    fn permission(&mut self, app: Option<&BundleId>, prompts: bool) -> Permission {
        // Whoever is asked by macOS here says yes.
        if prompts {
            return Permission::Allowed;
        }
        app.map_or(Permission::Off, |_| Permission::ThisAppNot)
    }

    fn look(&mut self, _app: &AppCopy, _requirement: &str) -> Result<(String, LookSeen), Why> {
        Ok(("1 Button \"Save\"\n".to_owned(), LookSeen::default()))
    }

    fn act(
        &mut self,
        _app: &AppCopy,
        _requirement: &str,
        _act: &HandAct,
        while_in_front: bool,
    ) -> Result<(String, ActSeen), Why> {
        if self.is_in_front.load(Ordering::SeqCst) && !while_in_front {
            return Err(Why::InFront);
        }
        self.began.send(()).expect("the test listens");
        let Flags { halt, sent } = self.progress.flags();
        loop {
            match self.steps.recv() {
                // In the order of the hand.
                Ok(Step::GoesOut) => {
                    sent.store(true, Ordering::SeqCst);
                    if halt.load(Ordering::SeqCst) {
                        sent.store(false, Ordering::SeqCst);
                        return Err(Why::Stopped);
                    }
                }
                Ok(Step::Fails) => return Err(Why::Failed),
                Ok(Step::Ends) | Err(_) => break,
            }
        }
        let seen = ActSeen {
            outcome: Outcome::Changed,
            as_asked: AsAsked::NoEnd,
            part: None,
            new: Vec::new(),
            after: None,
            still_changing: false,
            came_forward: false,
            took_ms: 1,
        };
        Ok((String::new(), seen))
    }

    fn in_front(&mut self) -> Vec<(BundleId, bool)> {
        let id = BundleId::parse("com.apple.notes").expect("an identifier");
        vec![(id, self.is_in_front.load(Ordering::SeqCst))]
    }
}

fn is_set(flag: &AtomicBool, what: &str) {
    let began = Instant::now();
    while !flag.load(Ordering::SeqCst) {
        assert!(began.elapsed() < SOON, "it never came that {what}");
        std::thread::yield_now();
    }
}

/// Atlas's end of a talk with the scripted app.
struct Atlas {
    asks: UnixStream,
    told: Lines<BufReader<UnixStream>>,
    began: Receiver<()>,
    steps: Sender<Step>,
    still_writes: Arc<AtomicBool>,
    is_in_front: Arc<AtomicBool>,
    progress: Arc<Progress>,
    helper: JoinHandle<io::Result<()>>,
}

fn talk(rests_after: Duration) -> Atlas {
    begun(rests_after, false)
}

fn begun(rests_after: Duration, listens_for_signals: bool) -> Atlas {
    let (asks, theirs) = UnixStream::pair().expect("a pair");
    asks.set_read_timeout(Some(SOON)).expect("a time");
    let told = BufReader::new(asks.try_clone().expect("a clone")).lines();
    let ((tell_began, began), (steps, take_steps)) = (channel(), channel());
    let still_writes = Arc::new(AtomicBool::new(true));
    let is_in_front = Arc::new(AtomicBool::new(false));
    let (writes, in_front) = (Arc::clone(&still_writes), Arc::clone(&is_in_front));
    let progress = Arc::new(Progress::default());
    let of_the_helper = Arc::clone(&progress);
    let helper = std::thread::spawn(move || {
        let progress = of_the_helper;
        let mut apps = Scripted {
            progress: Arc::clone(&progress),
            began: tell_began,
            steps: take_steps,
            is_in_front: in_front,
        };
        let input = BufReader::new(theirs.try_clone()?);
        let came_from_atlas = move || writes.load(Ordering::SeqCst);
        let mut talk = Talk::begin(input, theirs, progress, came_from_atlas)?;
        if listens_for_signals {
            talk.ends_on_a_signal()?;
        }
        talk.answer_all(&mut apps, rests_after)
    });
    let mut atlas = Atlas {
        asks,
        told,
        began,
        steps,
        still_writes,
        is_in_front,
        progress,
        helper,
    };
    assert!(atlas.next().starts_with(r#"{"v":1,"hello":"atlas-hand""#));
    atlas
}

impl Atlas {
    fn ask(&mut self, id: u64, rest: &str) {
        writeln!(self.asks, r#"{{"id":{id},"ask":{rest}}}"#).expect("the helper listens");
    }

    fn press(&mut self, id: u64) {
        self.ask(
            id,
            &format!(
                r#""act","app":{NOTES},"requirement":"x","act":{{"act":"press","part":{{"name":"Save"}}}},"while_in_front":false"#
            ),
        );
    }

    fn began(&self) {
        self.began.recv_timeout(SOON).expect("the act began");
    }

    fn step(&self, step: Step) {
        self.steps.send(step).expect("the act runs");
    }

    fn goes_out(&self) {
        self.step(Step::GoesOut);
        is_set(&self.progress.flags().sent, "the act went out");
    }

    /// The helper has heard that nothing more is to start.
    fn is_halted(&self) {
        is_set(&self.progress.flags().halt, "the act is called off");
    }

    fn next(&mut self) -> String {
        self.told.next().expect("a line").expect("in time")
    }

    /// Nothing more was told, and the helper has ended by itself.
    fn has_ended(mut self) {
        assert!(self.told.next().is_none(), "the helper has closed");
        self.helper.join().expect("no panic").expect("a clean end");
    }
}

#[test]
fn the_hello_names_the_build_of_the_app_and_not_of_this_crate() {
    #[expect(
        clippy::disallowed_methods,
        reason = "the test reads the manifest that states the version"
    )]
    let manifest =
        std::fs::read_to_string(concat!(env!("CARGO_MANIFEST_DIR"), "/../../Cargo.toml"))
            .expect("the app's manifest");
    let package = manifest
        .split("\n[")
        .find(|table| table.trim_start_matches('[').starts_with("package]"))
        .expect("the app is a package");
    let (asks, theirs) = UnixStream::pair().expect("a pair");
    let input = BufReader::new(theirs.try_clone().expect("a clone"));
    let _talk = Talk::begin(input, theirs, Arc::default(), || true).expect("says hello");
    let mut line = String::new();
    BufReader::new(asks).read_line(&mut line).expect("a line");
    let hello: Hello = serde_json::from_str(&line).expect("a hello");
    assert!(
        package.contains(&format!("\nversion = \"{}\"\n", hello.build)),
        "{line}"
    );
}

#[test]
fn each_ask_is_answered_by_its_number() {
    let mut atlas = talk(SOON);
    atlas.ask(1, &format!(r#""permission","app":{NOTES},"prompts":false"#));
    assert_eq!(
        atlas.next(),
        r#"{"id":1,"told":"permission","is":"this_app_not"}"#
    );
    atlas.ask(2, &format!(r#""permission","app":{NOTES},"prompts":true"#));
    assert_eq!(
        atlas.next(),
        r#"{"id":2,"told":"permission","is":"allowed"}"#,
        "macOS was let ask"
    );
    atlas.ask(4, r#""permission","app":null,"prompts":false"#);
    assert_eq!(atlas.next(), r#"{"id":4,"told":"permission","is":"off"}"#);
    atlas.ask(5, &format!(r#""look","app":{NOTES},"requirement":"x""#));
    assert!(
        atlas
            .next()
            .starts_with(r#"{"id":5,"told":"look","text":"1"#)
    );
    atlas.press(6);
    atlas.began();
    atlas.step(Step::GoesOut);
    atlas.step(Step::Ends);
    assert!(atlas.next().starts_with(r#"{"id":6,"told":"act""#));
}

#[test]
fn an_app_that_stays_shut_is_refused_whatever_is_asked_of_it() {
    let mut atlas = talk(SOON);
    let mut id = 0;
    for app in [
        "com.apple.Terminal",
        "com.apple.Safari",
        "com.apple.finder",
        "dev.jinan.one",
    ] {
        let app = format!(r#""app":{{"id":"{app}","path":"/x"}}"#);
        for ask in [
            format!(r#""permission","prompts":false,{app}"#),
            format!(r#""look",{app},"requirement":"x""#),
            format!(
                r#""act",{app},"requirement":"x","act":{{"act":"key","key":"enter"}},"while_in_front":true"#
            ),
        ] {
            id += 1;
            atlas.ask(id, &ask);
            assert_eq!(
                atlas.next(),
                format!(r#"{{"id":{id},"told":"refused","why":"never"}}"#)
            );
        }
    }
}

#[test]
fn a_stop_names_the_act_that_had_gone_out_and_no_act_below_it_starts() {
    let mut atlas = talk(SOON);
    atlas.press(1);
    atlas.began();
    atlas.goes_out();
    atlas.press(2);
    atlas.press(3);
    atlas.ask(4, r#""stop""#);
    // The act is still under way as this is answered.
    assert_eq!(atlas.next(), r#"{"id":4,"told":"stopped","sent":1}"#);
    atlas.step(Step::Ends);
    assert!(atlas.next().starts_with(r#"{"id":1,"told":"act""#));
    assert_eq!(atlas.next(), r#"{"id":2,"told":"refused","why":"stopped"}"#);
    assert_eq!(atlas.next(), r#"{"id":3,"told":"refused","why":"stopped"}"#);
    assert!(atlas.began.try_recv().is_err(), "neither of them began");

    atlas.press(5);
    atlas.began();
    atlas.goes_out();
    atlas.step(Step::Ends);
    assert!(
        atlas.next().starts_with(r#"{"id":5,"told":"act""#),
        "a later one may start"
    );
}

/// One belongs to a turn that has ended, and the others to conversations that go on.
#[test]
fn an_act_that_is_called_back_does_not_start_and_the_others_do() {
    let mut atlas = talk(SOON);
    atlas.press(1);
    atlas.began();
    atlas.press(2);
    atlas.press(3);
    atlas.ask(4, r#""call_back","act":2"#);
    // The first is still under way as both are answered.
    assert_eq!(atlas.next(), r#"{"id":2,"told":"refused","why":"stopped"}"#);
    assert_eq!(atlas.next(), r#"{"id":4,"told":"stopped","sent":null}"#);
    atlas.goes_out();
    atlas.step(Step::Ends);
    assert!(atlas.next().starts_with(r#"{"id":1,"told":"act""#));
    atlas.began();
    // Its turn is long over, so nothing is left to call back.
    atlas.ask(5, r#""call_back","act":1"#);
    assert_eq!(atlas.next(), r#"{"id":5,"told":"stopped","sent":null}"#);
    atlas.goes_out();
    atlas.step(Step::Ends);
    assert!(atlas.next().starts_with(r#"{"id":3,"told":"act""#));
}

#[test]
fn an_act_under_way_is_called_back_before_it_went_out_and_named_after_that() {
    let mut atlas = talk(SOON);
    atlas.press(1);
    atlas.began();
    atlas.ask(2, r#""call_back","act":1"#);
    assert_eq!(atlas.next(), r#"{"id":2,"told":"stopped","sent":null}"#);
    atlas.step(Step::GoesOut);
    assert_eq!(atlas.next(), r#"{"id":1,"told":"refused","why":"stopped"}"#);
    atlas.press(3);
    atlas.began();
    atlas.goes_out();
    atlas.ask(4, r#""call_back","act":3"#);
    assert_eq!(atlas.next(), r#"{"id":4,"told":"stopped","sent":3}"#);
    atlas.step(Step::Ends);
    assert!(atlas.next().starts_with(r#"{"id":3,"told":"act""#));
}

/// An app may do what a press asks for and give an error all the same.
#[test]
fn an_act_that_failed_after_it_went_out_is_not_called_refused() {
    let mut atlas = talk(SOON);
    atlas.press(1);
    atlas.began();
    atlas.step(Step::GoesOut);
    atlas.step(Step::Fails);
    let told = atlas.next();
    assert!(told.starts_with(r#"{"id":1,"told":"act""#), "{told}");
    assert!(told.contains(r#""outcome":"unknown""#), "{told}");
    assert!(told.contains(r#""after":{"#), "it looks once more: {told}");

    atlas.press(2);
    atlas.began();
    atlas.step(Step::Fails);
    assert_eq!(atlas.next(), r#"{"id":2,"told":"refused","why":"failed"}"#);
}

#[test]
fn an_act_that_had_not_gone_out_does_not_go_out_after_a_stop() {
    let mut atlas = talk(SOON);
    atlas.press(1);
    atlas.began();
    atlas.ask(2, r#""stop""#);
    assert_eq!(atlas.next(), r#"{"id":2,"told":"stopped","sent":null}"#);
    atlas.step(Step::GoesOut);
    assert_eq!(atlas.next(), r#"{"id":1,"told":"refused","why":"stopped"}"#);
}

/// The hand comes to its flag only after it has begun, and would still have it from the act before.
#[test]
fn a_stop_does_not_take_the_act_before_for_the_one_it_stops() {
    let mut atlas = talk(SOON);
    atlas.press(1);
    atlas.began();
    atlas.goes_out();
    atlas.step(Step::Ends);
    assert!(atlas.next().starts_with(r#"{"id":1,"told":"act""#));
    atlas.press(2);
    atlas.began();
    atlas.ask(3, r#""stop""#);
    assert_eq!(atlas.next(), r#"{"id":3,"told":"stopped","sent":null}"#);
    atlas.step(Step::GoesOut);
    assert_eq!(atlas.next(), r#"{"id":2,"told":"refused","why":"stopped"}"#);
}

#[test]
fn when_atlas_is_gone_the_act_under_way_ends_and_no_other_starts() {
    let mut atlas = talk(SOON);
    atlas.press(1);
    atlas.began();
    atlas.press(2);
    atlas
        .asks
        .shutdown(std::net::Shutdown::Write)
        .expect("closed");
    atlas.is_halted();
    atlas.step(Step::GoesOut);
    assert_eq!(atlas.next(), r#"{"id":1,"told":"refused","why":"stopped"}"#);
    assert_eq!(atlas.next(), r#"{"id":2,"told":"refused","why":"stopped"}"#);
    atlas.has_ended();
}

/// The signal is caught from here on in this process, and no other talk of these tests listens for it.
#[test]
fn asked_by_macos_to_end_it_ends_the_act_under_way_and_starts_no_other() {
    let mut atlas = begun(SOON, true);
    atlas.press(1);
    atlas.began();
    atlas.step(Step::GoesOut);
    atlas.press(2);
    #[expect(
        clippy::disallowed_methods,
        clippy::disallowed_types,
        reason = "the test sends itself what macOS sends the helper"
    )]
    let sent = std::process::Command::new("/bin/kill")
        .arg(std::process::id().to_string())
        .status();
    assert!(sent.expect("sent").success());
    atlas.is_halted();
    atlas.step(Step::Ends);
    assert!(atlas.next().starts_with(r#"{"id":1,"told":"act""#));
    let ended = atlas.helper.join().expect("no panic");
    ended.expect("a clean end");
    assert!(atlas.began.try_recv().is_err(), "the second did not begin");
}

#[test]
fn a_line_that_atlas_did_not_write_is_not_answered_and_ends_the_talk() {
    let mut atlas = talk(SOON);
    atlas.still_writes.store(false, Ordering::SeqCst);
    atlas.press(1);
    assert!(atlas.told.next().is_none());
    assert!(atlas.began.try_recv().is_err());
    atlas.has_ended();
}

#[test]
fn a_line_that_is_no_ask_or_not_numbered_higher_ends_the_talk() {
    for last in [
        "{}\n",
        "{\"id\":7,\"ask\":\"permission\",\"app\":null,\"prompts\":false}\n",
        "{\"id\":6,\"ask\":\"stop\"}\n",
    ] {
        let mut atlas = talk(SOON);
        atlas.ask(7, r#""permission","app":null,"prompts":false"#);
        atlas.next();
        atlas.asks.write_all(last.as_bytes()).expect("written");
        atlas.has_ended();
    }
}

#[test]
fn a_line_without_an_end_is_not_taken_into_memory() {
    let mut endless = BufReader::new(io::repeat(b'a'));
    assert!(next_ask(&mut endless, &mut None).is_none());
}

#[test]
fn a_helper_nobody_asks_anything_ends() {
    let began = Instant::now();
    let mut atlas = talk(Duration::from_millis(600));
    std::thread::sleep(Duration::from_millis(300));
    atlas.ask(1, r#""permission","app":null,"prompts":false"#);
    atlas.next();
    let ended = atlas.helper.join().expect("no panic");
    ended.expect("a clean end");
    assert!(
        began.elapsed() >= Duration::from_millis(900),
        "each ask counts anew"
    );
}

#[test]
fn atlas_is_told_when_the_person_comes_to_the_app_and_when_they_leave_it() {
    let mut atlas = talk(SOON);
    atlas.is_in_front.store(true, Ordering::SeqCst);
    atlas.press(1);
    let mut both = [atlas.next(), atlas.next()];
    both.sort();
    assert_eq!(
        both,
        [
            r#"{"id":1,"told":"refused","why":"in_front"}"#,
            r#"{"note":"in_front","app":"com.apple.notes","is":true}"#,
        ]
    );
    atlas.is_in_front.store(false, Ordering::SeqCst);
    assert_eq!(
        atlas.next(),
        r#"{"note":"in_front","app":"com.apple.notes","is":false}"#
    );
}
