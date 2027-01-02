//! The hook as Claude Code runs it, a process of its own, against the thread that hears it.

use std::io::Write as _;
use std::os::fd::OwnedFd;
use std::os::unix::net::{UnixListener, UnixStream};
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::process::{Child, Command, Stdio};

use agent_programs::ClaudeCode;
use agent_talk::{Answers, Can, Heard, Leave, Said, Wanted};
use serde_json::json;
use tempfile::TempDir;
use turn_engine::{Answerable, LineBody, OpenAsk, Talk};

use super::coming::{LONGEST_REPORT, REPORTS_BYTES};
use super::*;
use crate::talk::hook::{SHELL, SOCKET};
use crate::talk::steps::Offers;
use crate::work_folder::WorkFolder;

const PATIENCE: Duration = Duration::from_secs(20);
const TURN: &str = "t1";

struct Desk {
    folder: TempDir,
    hooks: HookDesk,
    door: Option<HookDoor>,
    talk: Arc<Mutex<Talk>>,
}

fn until(what: &str, mut is_so: impl FnMut() -> bool) {
    let limit = Instant::now() + PATIENCE;
    while !is_so() {
        assert!(Instant::now() < limit, "{what}");
        thread::sleep(Duration::from_millis(2));
    }
}

fn folder() -> TempDir {
    let mut named = tempfile::Builder::new();
    named.prefix("it's 한 ").tempdir().unwrap()
}

impl Desk {
    fn new() -> Self {
        let talk = Arc::new(Mutex::new(Talk::new(Can {
            answers: Answers::HereOrElsewhere,
        })));
        let (folder, hooks) = (folder(), HookDesk::new().unwrap());
        let door = Some(open(&hooks, folder.path(), &talk));
        Self {
            folder,
            hooks,
            door,
            talk,
        }
    }

    fn door(&self) -> &HookDoor {
        self.door.as_ref().unwrap()
    }

    fn talk(&self) -> MutexGuard<'_, Talk> {
        self.talk.lock().unwrap()
    }

    fn hook(&self, reported: &Value) -> Child {
        hook_in(self.folder.path(), &reported.to_string())
    }

    fn asked(&self, many: usize) -> Vec<OpenAsk> {
        until("as many questions", || self.asks_here().len() == many);
        self.asks_here()
    }

    fn asks_here(&self) -> Vec<OpenAsk> {
        let talk = self.talk();
        let asks = talk.view().asks.iter();
        let here = asks.filter(|ask| ask.answerable == Answerable::Here);
        here.cloned().collect()
    }

    fn answer(&self, ask: &OpenAsk, leave: Leave) -> Arrived {
        let order = self.talk().let_go(ask.id.as_str(), leave, ());
        order.map_or(Arrived::NotTaken, |order| self.door().answer(order))
    }

    fn refuse(&self, ask: &OpenAsk, reason: &str) -> Arrived {
        let order = self.talk().refuse::<()>(ask.id.as_str(), reason.into());
        order.map_or(Arrived::NotTaken, |order| self.door().answer(order))
    }

    fn gaps(&self) -> usize {
        let talk = self.talk();
        let lines = talk.view().lines.iter();
        let gaps = lines.filter(|line| matches!(line.body, LineBody::Gap { .. }));
        gaps.count()
    }

    fn text(&self) -> String {
        let talk = self.talk();
        let lines = talk.view().lines.iter();
        let texts = lines.filter_map(|line| match &line.body {
            LineBody::Words { text, .. } => Some(text.as_str()),
            _ => None,
        });
        texts.collect()
    }
}

fn open(desk: &HookDesk, folder: &Path, talk: &Arc<Mutex<Talk>>) -> HookDoor {
    let of = OfWhat {
        program: &ClaudeCode,
        terminal: "one".into(),
        work: WorkFolder::of(Path::new("/work")),
        atlas_server: None,
        first_message: None,
        first_written_by: None,
        begins: None,
        offers: Offers::AreLeftOut,
        limit_of_talk: agent_talk::TurnLimit::Follows,
        called_with: None,
        judge: None,
        before: crate::talk::HeardBefore::Nothing,
    };
    let one = Arc::new(One(Arc::clone(talk)));
    desk.open(folder, &Reporter::here(), of, one).unwrap()
}

/// One conversation, whichever terminal it is of.
struct One(Arc<Mutex<Talk>>);

impl HearsTalk for One {
    fn opened(&self, _: &str) {}

    fn hear(&self, _: &str, said: Vec<Heard>, now: Instant) -> Option<Instant> {
        let mut talk = self.0.lock().unwrap();
        talk.pass_time(now);
        for heard in said {
            talk.hear(heard, now);
        }
        talk.waits_until()
    }

    fn forgotten(&self, _: &str) {}
}

/// Starts the hook as Claude Code starts one.
fn hook_in(folder: &Path, reported: &str) -> Child {
    let event: Option<Value> = serde_json::from_str(reported).ok();
    let event = event.and_then(|report| report["hook_event_name"].as_str().map(str::to_owned));
    let event = event.unwrap_or_else(|| "PermissionRequest".into());
    let entry =
        hooks(&ClaudeCode, &Reporter::here(), folder, IsJudged::No).unwrap()[&event][0]["hooks"][0]
            .take();
    let arguments = entry["args"].as_array().unwrap().iter();
    // Claude Code's runtime gives a program a socket as its input, which Linux opens by no name.
    let (input, mut reports) = UnixStream::pair().unwrap();
    let child = Command::new(entry["command"].as_str().unwrap())
        .args(arguments.map(|one| one.as_str().unwrap()))
        .stdin(OwnedFd::from(input))
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    // One that says nothing may end before it read all.
    let _ = reports.write_all(reported.as_bytes());
    child
}

/// What the hook printed, and nothing else may be: Claude Code shows what stands on the second output.
fn printed(hook: Child) -> String {
    let output = hook.wait_with_output().unwrap();
    assert!(output.status.success());
    assert_eq!(output.stderr, b"");
    String::from_utf8(output.stdout).unwrap()
}

fn leave(command: &str) -> Value {
    json!({
        "hook_event_name": "PermissionRequest", "tool_name": "Bash", "cwd": "/work",
        "tool_input": { "command": command }
    })
}

fn words(index: u32, is_final: bool, delta: &str) -> Value {
    json!({
        "hook_event_name": "MessageDisplay", "turn_id": TURN, "message_id": "m",
        "index": index, "final": is_final, "delta": delta
    })
}

fn command_of(ask: &OpenAsk) -> &str {
    match &*ask.what {
        Wanted::Command { command, .. } => command,
        _ => panic!("a command"),
    }
}

#[test]
fn an_answer_reaches_the_hook_that_asked_and_no_other() {
    let desk = Desk::new();
    let odd = "echo \"\\n %s \\\"agent_id\\\": $(id) `id`\"\n\t한글 \u{1b}[2J";
    let (first, second) = (desk.hook(&leave(odd)), desk.hook(&leave("two")));
    let asks = desk.asked(2);
    let of = |command: &str| {
        let mut asks = asks.iter();
        asks.find(|one| command_of(one) == command).unwrap()
    };
    let reason = "아니요 \\ \"no\"";
    assert_eq!(desk.refuse(of("two"), reason), Arrived::Sent);
    let told: Value = serde_json::from_str(&printed(second)).unwrap();
    let message = &told["hookSpecificOutput"]["decision"]["message"];
    assert_eq!(message, &format!("The person refused this: {reason}"));
    assert_eq!(desk.asked(1)[0].id, of(odd).id);
    assert_eq!(desk.answer(of(odd), Leave::Once), Arrived::Sent);
    assert!(printed(first).contains(r#""behavior":"allow""#));
    assert_eq!(desk.answer(of(odd), Leave::Once), Arrived::NotTaken);
}

#[test]
fn a_hook_that_claude_code_ended_takes_its_question_along() {
    let desk = Desk::new();
    let mut hook = desk.hook(&leave("one"));
    let ask = desk.asked(1).remove(0);
    hook.kill().unwrap();
    hook.wait().unwrap();
    desk.asked(0);
    assert_eq!(desk.answer(&ask, Leave::Once), Arrived::NotTaken);
}

#[test]
fn without_an_answer_the_hook_says_nothing_and_ends() {
    let mut desk = Desk::new();
    let hook = desk.hook(&leave("one"));
    desk.asked(1);
    desk.door().leave_to_the_terminal();
    assert_eq!(printed(hook), "");
    desk.asked(0);
    let hook = desk.hook(&leave("two"));
    desk.asked(1);
    desk.door = None;
    assert_eq!(printed(hook), "");
    // The door is gone, as after a crash of Atlas, and then its folder.
    until("the socket closed", || {
        UnixStream::connect(desk.folder.path().join(SOCKET)).is_err()
    });
    assert_eq!(printed(desk.hook(&leave("three"))), "");
    fs::remove_file(desk.folder.path().join(SOCKET)).unwrap();
    assert_eq!(printed(desk.hook(&leave("four"))), "");
    let gone = hook_in(Path::new("/no such folder"), &leave("five").to_string());
    assert_eq!(printed(gone), "");
}

#[test]
fn an_agent_beside_the_conversation_never_waits() {
    let desk = Desk::new();
    let mut of_an_agent = leave("one");
    of_an_agent["agent_id"] = json!("a1");
    assert_eq!(printed(desk.hook(&of_an_agent)), "");
    until("it is told", || !desk.talk().view().asks.is_empty());
    assert!(desk.asks_here().is_empty());
}

#[test]
fn a_report_goes_on_beside_an_atlas_that_hangs() {
    let folder = folder();
    let _listens_and_never_takes = UnixListener::bind(folder.path().join(SOCKET)).unwrap();
    // More than a socket holds, so the hook has to wait for room.
    let long = words(0, true, &"한글\n".repeat(200_000)).to_string();
    let began = Instant::now();
    assert_eq!(printed(hook_in(folder.path(), &long)), "");
    let took = began.elapsed();
    assert!(took < Duration::from_secs(3), "{took:?}");
    let noted = fs::read_to_string(folder.path().join(NOT_HEARD)).unwrap();
    assert_eq!(noted.lines().filter_map(read_time).count(), 1);
    assert!(!noted.contains("한글"));
}

#[test]
fn what_did_not_reach_atlas_shows_as_a_gap() {
    let desk = Desk::new();
    let socket = desk.folder.path().join(SOCKET);
    let away = desk.folder.path().join("away");
    fs::rename(&socket, &away).unwrap();
    assert_eq!(printed(desk.hook(&words(0, false, "one\n"))), "");
    fs::rename(&away, &socket).unwrap();
    printed(desk.hook(&words(1, true, "two")));
    until("a gap", || desk.gaps() > 0);
    assert!(!desk.folder.path().join(NOT_HEARD).exists());
}

#[test]
fn what_is_no_report_ends_at_once_and_shows_as_a_gap() {
    let desk = Desk::new();
    for reported in ["[1]", "{\"a\":1}", "not json"] {
        assert_eq!(printed(hook_in(desk.folder.path(), reported)), "");
    }
    until("a gap", || desk.gaps() > 0);
    assert!(desk.asks_here().is_empty());
}

#[test]
fn a_whole_file_fits_and_a_longer_one_is_left_to_the_terminal() {
    let desk = Desk::new();
    let long = "한글 abc\n".repeat(200_000);
    let hook = desk.hook(&leave(&long));
    let ask = desk.asked(1).remove(0);
    assert_eq!(command_of(&ask), long);
    assert_eq!(desk.answer(&ask, Leave::Once), Arrived::Sent);
    printed(hook);
    let too_long = "x".repeat(LONGEST_REPORT + 1);
    assert_eq!(printed(desk.hook(&leave(&too_long))), "");
}

#[test]
fn words_that_are_told_at_once_come_in_their_order() {
    let desk = Desk::new();
    let parts = 0..12_u32;
    let part = |index| words(index, index == 11, &format!("{index} 한\n"));
    let hooks: Vec<Child> = parts.clone().map(|index| desk.hook(&part(index))).collect();
    for hook in hooks {
        assert_eq!(printed(hook), "");
    }
    let whole: String = parts.map(|index| format!("{index} 한\n")).collect();
    until("all words", || desk.text() == whole);
}

#[test]
fn no_more_wait_than_are_heard_at_once_and_a_place_is_free_again() {
    let desk = Desk::new();
    let mut hooks: Vec<Child> = Vec::new();
    for number in 0..MOST_ASKS {
        hooks.push(desk.hook(&leave(&number.to_string())));
    }
    let asks = desk.asked(MOST_ASKS);
    assert_eq!(printed(desk.hook(&leave("one too many"))), "");
    assert_eq!(desk.answer(&asks[0], Leave::Once), Arrived::Sent);
    desk.asked(MOST_ASKS - 1);
    until("its hook is let go", || {
        hooks
            .iter_mut()
            .any(|hook| hook.try_wait().unwrap().is_some())
    });
    let another = desk.hook(&leave("another"));
    desk.asked(MOST_ASKS);
    desk.door().leave_to_the_terminal();
    hooks.into_iter().chain([another]).for_each(|hook| {
        printed(hook);
    });
}

#[test]
fn what_is_said_and_asked_is_in_no_file() {
    let desk = Desk::new();
    let hook = desk.hook(&leave("s3cret"));
    printed(desk.hook(&words(0, true, "s3cret")));
    desk.asked(1);
    until("the words", || desk.text() == "s3cret");
    let mut files = fs::read_dir(desk.folder.path()).unwrap();
    assert!(files.all(|file| file.unwrap().file_name() == SOCKET));
    desk.door().leave_to_the_terminal();
    printed(hook);
}

#[test]
fn a_hook_that_still_reports_is_left_to_the_terminal_too() {
    let desk = Desk::new();
    let mut hook = UnixStream::connect(desk.folder.path().join(SOCKET)).unwrap();
    hook.write_all(b"asks 1.000000\n{").unwrap();
    // The thread has it once a later report is told.
    thread::sleep(Duration::from_millis(100));
    desk.door().leave_to_the_terminal();
    thread::sleep(Duration::from_millis(100));
    hook.write_all(&leave("one").to_string().as_bytes()[1..])
        .unwrap();
    hook.write_all(&[0]).unwrap();
    assert_eq!(hook.read(&mut [0]).unwrap(), 0);
    assert!(desk.asks_here().is_empty());
}

#[test]
fn a_hook_that_does_not_read_holds_an_answer_up_no_longer_than_the_limit() {
    let desk = Desk::new();
    let mut hook = UnixStream::connect(desk.folder.path().join(SOCKET)).unwrap();
    let plan = "한글 plan\n".repeat(20_000);
    let asked = json!({
        "hook_event_name": "PermissionRequest", "tool_name": "ExitPlanMode",
        "tool_input": { "plan": plan }
    });
    let report = format!("asks 1.000000\n{asked}\0");
    hook.write_all(report.as_bytes()).unwrap();
    let ask = desk.asked(1).remove(0);
    let began = Instant::now();
    assert_eq!(desk.answer(&ask, Leave::Once), Arrived::NotTaken);
    assert!(began.elapsed() < TAKEN_BY * 3 / 2, "{:?}", began.elapsed());
}

#[test]
fn one_thread_hears_every_terminal_and_ends_with_the_desk() {
    let desk = Desk::new();
    let (other, talk) = (folder(), Arc::clone(&desk.talk));
    let second = open(&desk.hooks, other.path(), &talk);
    printed(hook_in(
        other.path(),
        &leave("one")
            .to_string()
            .replace("Bash\"", "Bash\",\"agent_id\":\"a\""),
    ));
    until("both are heard", || !desk.talk().view().asks.is_empty());
    let left = Arc::downgrade(&desk.hooks.shared);
    drop((desk, second));
    until("no thread", || left.upgrade().is_none());
}

/// A hook made by hand, whose report began at `at`.
fn by_hand(desk: &Desk, way: &str, at: &str) -> UnixStream {
    let mut hook = UnixStream::connect(desk.folder.path().join(SOCKET)).unwrap();
    hook.write_all(format!("{way} {at}\n").as_bytes()).unwrap();
    hook
}

fn report(mut hook: &UnixStream, reported: &Value) {
    hook.write_all(format!("{reported}\0").as_bytes()).unwrap();
}

#[test]
fn a_step_that_ended_closes_the_hook_of_its_question() {
    let desk = Desk::new();
    let hook = desk.hook(&leave("one"));
    let ask = desk.asked(1).remove(0);
    let ended = json!({
        "hook_event_name": "PostToolUse", "tool_name": "Bash", "tool_use_id": "u1",
        "tool_input": { "command": "one" }, "tool_response": { "stdout": "" }
    });
    printed(desk.hook(&ended));
    desk.asked(0);
    assert_eq!(desk.refuse(&ask, "no"), Arrived::NotTaken);
    assert_eq!(printed(hook), "");
}

#[test]
fn a_key_takes_back_a_question_whose_hook_had_begun_and_was_not_heard_yet() {
    let desk = Desk::new();
    desk.door().leave_to_the_terminal();
    let mut hook = by_hand(&desk, "asks", "1.000000");
    report(&hook, &leave("one"));
    assert_eq!(hook.read(&mut [0]).unwrap(), 0);
    assert!(desk.asks_here().is_empty());
    let later = desk.hook(&leave("two"));
    desk.asked(1);
    desk.door().leave_to_the_terminal();
    printed(later);
}

#[test]
fn connections_that_say_nothing_hold_no_report_back_for_longer_than_a_second() {
    let desk = Desk::new();
    let mut silent = vec![by_hand(&desk, "says", "1.000000")];
    thread::sleep(Duration::from_millis(20));
    printed(desk.hook(&words(0, true, "one")));
    let began = Instant::now();
    while desk.text() != "one" {
        assert!(began.elapsed() < PATIENCE);
        silent.push(by_hand(&desk, "says", "1.000000"));
        thread::sleep(Duration::from_millis(100));
        if began.elapsed() > Duration::from_secs(3) {
            break;
        }
    }
    let took = began.elapsed();
    assert!(took < Duration::from_millis(1_500), "{took:?}");
}

/// The hook with `named` in its environment, and whether all of the report was read.
fn hook_with(folder: &Path, reported: &str, named: &[(&str, &str)]) -> (String, io::Result<()>) {
    let mut entry = hooks(&ClaudeCode, &Reporter::here(), folder, IsJudged::No).unwrap()["Stop"][0]
        ["hooks"][0]
        .take();
    let arguments: Vec<String> = serde_json::from_value(entry["args"].take()).unwrap();
    let (input, mut reports) = UnixStream::pair().unwrap();
    let child = Command::new(entry["command"].as_str().unwrap())
        .args(arguments)
        .envs(named.iter().copied())
        .stdin(OwnedFd::from(input))
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    let written = reports.write_all(reported.as_bytes());
    drop(reports);
    (printed(child), written)
}

#[test]
fn no_name_in_the_environment_silences_a_hook() {
    for name in [
        "EPOCHREALTIME",
        "EPOCHSECONDS",
        "epochtime",
        "sysparams",
        "errnos",
        "reply",
        "REPLY",
    ] {
        let desk = Desk::new();
        let said = words(0, true, name).to_string();
        let (printed, _) = hook_with(desk.folder.path(), &said, &[(name, "1")]);
        assert_eq!(printed, "");
        until(name, || desk.text() == name);
        assert!(!desk.folder.path().join(NOT_HEARD).exists(), "{name}");
    }
}

#[test]
fn a_hook_whose_modules_do_not_load_notes_what_it_missed() {
    let folder = folder();
    let whole = hooks(&ClaudeCode, &Reporter::here(), folder.path(), IsJudged::No)
        .unwrap()
        .get("Stop")
        .cloned()
        .unwrap();
    let mut arguments: Vec<String> =
        serde_json::from_value(whole[0]["hooks"][0]["args"].clone()).unwrap();
    let line = arguments[1].replace("zmodload ", "zmodload zsh/nosuch ");
    assert_ne!(line, arguments[1]);
    arguments[1] = line;
    let before = SaidAt::from(SystemTime::now()).as_epoch_micros();
    let ended = Command::new(SHELL)
        .args(arguments)
        .stdin(Stdio::null())
        .output()
        .unwrap();
    assert!(ended.status.success());
    let noted = fs::read_to_string(folder.path().join(NOT_HEARD)).unwrap();
    let noted = read_time(noted.trim()).unwrap().as_epoch_micros();
    assert!(noted.abs_diff(before) < 5_000_000, "{noted} {before}");
}

#[test]
fn a_hook_that_gives_up_reads_its_input_to_the_end() {
    let long = "x".repeat(4 * 1024 * 1024);
    let nobody_listens = folder();
    let no_folder = Path::new("/no such folder");
    for folder in [nobody_listens.path(), no_folder] {
        let (printed, written) = hook_with(folder, &long, &[]);
        assert_eq!(printed, "");
        assert!(written.is_ok(), "{written:?}");
    }
}

#[test]
fn reports_of_all_terminals_are_held_within_one_number() {
    const MIB: usize = 1024 * 1024;
    let is_let_go = |held: usize| {
        let (hook, mut writes) = UnixStream::pair().unwrap();
        hook.set_nonblocking(true).unwrap();
        let mut coming = Coming::new(&ClaudeCode, hook);
        let room = vec![0; READ_AT_ONCE];
        let mut reading = Reading { room, held };
        writes.write_all(b"says 1.000000\n12345").unwrap();
        matches!(coming.read_on(&mut reading), Progress::Whole(_))
    };
    assert!(!is_let_go(REPORTS_BYTES - 100));
    assert!(is_let_go(REPORTS_BYTES));
    // What two terminals hold counts for both.
    let desk = Desk::new();
    let other = folder();
    let _second = open(&desk.hooks, other.path(), &desk.talk);
    let part = vec![b'x'; 7 * MIB];
    let sends = |place: &Path| {
        let mut hook = UnixStream::connect(place.join(SOCKET)).unwrap();
        hook.write_all(b"says 1.000000\n").unwrap();
        let _ = hook.write_all(&part);
        hook
    };
    thread::scope(|scope| {
        for place in [desk.folder.path(), other.path()] {
            for _ in 0..4 {
                scope.spawn(|| sends(place));
            }
        }
    });
    until("a gap", || desk.gaps() > 0);
    printed(desk.hook(&words(0, true, "after")));
    until("the next report", || desk.text() == "after");
}

#[test]
fn as_many_silent_connections_as_are_heard_at_once_leave_soon() {
    let desk = Desk::new();
    let _silent: Vec<UnixStream> = (0..MOST_COMING)
        .map(|_| by_hand(&desk, "says", "1.000000"))
        .collect();
    let began = Instant::now();
    printed(desk.hook(&words(0, true, "one")));
    until("the words", || desk.text() == "one");
    let took = began.elapsed();
    assert!(took < Duration::from_millis(2_500), "{took:?}");
}

/// Faults as often as it is told anything.
struct Faults;

impl HearsTalk for Faults {
    fn opened(&self, _: &str) {}

    fn hear(&self, _: &str, _: Vec<Heard>, _: Instant) -> Option<Instant> {
        panic!("planted")
    }

    fn forgotten(&self, _: &str) {}
}

#[test]
fn a_fault_at_one_terminal_leaves_every_other_heard() {
    let desk = Desk::new();
    let beside = folder();
    let of = OfWhat {
        program: &ClaudeCode,
        terminal: "two".into(),
        work: WorkFolder::of(Path::new("/work")),
        atlas_server: None,
        first_message: None,
        first_written_by: None,
        begins: None,
        offers: Offers::AreLeftOut,
        limit_of_talk: agent_talk::TurnLimit::Follows,
        called_with: None,
        judge: None,
        before: crate::talk::HeardBefore::Nothing,
    };
    let faulty = desk
        .hooks
        .open(beside.path(), &Reporter::here(), of, Arc::new(Faults));
    let faulty = faulty.unwrap();
    let one = json!({ "hook_event_name": "SessionStart", "source": "startup" });
    printed(hook_in(beside.path(), &one.to_string()));
    until("its end", || !beside_is_heard(beside.path()));
    printed(desk.hook(&words(0, true, "still heard")));
    until("the words", || desk.text() == "still heard");
    assert!(desk.hooks.shared.to_do().is_heard);
    assert_eq!(locked(&faulty.door).waiting.len(), 0);
}

fn beside_is_heard(folder: &Path) -> bool {
    UnixStream::connect(folder.join(SOCKET)).is_ok()
}

#[test]
fn a_thread_that_ends_by_a_fault_is_started_again_for_the_next_terminal() {
    let shared = HookDesk::new().unwrap().shared.clone();
    shared.to_do().is_heard = true;
    let ended = catch_unwind(AssertUnwindSafe(|| {
        let _is_heard = IsHeard(&shared);
        panic!("planted")
    }));
    assert!(ended.is_err());
    assert!(!shared.to_do().is_heard);
}

/// Faults as often as `many` in the hearing of what `faults` picks, and has a conversation of the rest.
struct FaultsAt {
    talk: One,
    faults: fn(&Said) -> bool,
    many: Mutex<usize>,
}

impl HearsTalk for FaultsAt {
    fn opened(&self, _: &str) {}

    fn hear(&self, terminal: &str, said: Vec<Heard>, now: Instant) -> Option<Instant> {
        if said.iter().any(|heard| (self.faults)(&heard.said)) {
            let mut many = self.many.lock().unwrap();
            if let Some(fewer) = many.checked_sub(1) {
                *many = fewer;
                drop(many);
                panic!("planted");
            }
        }
        self.talk.hear(terminal, said, now)
    }

    fn forgotten(&self, _: &str) {}
}

struct Faulting {
    folder: TempDir,
    door: HookDoor,
    heard: Desk,
}

fn faulting(desk: &Desk, many: usize, faults: fn(&Said) -> bool) -> Faulting {
    let folder = folder();
    let heard = Desk::new();
    let of = OfWhat {
        program: &ClaudeCode,
        terminal: "two".into(),
        work: WorkFolder::of(Path::new("/work")),
        atlas_server: None,
        first_message: None,
        first_written_by: None,
        begins: None,
        offers: Offers::AreLeftOut,
        limit_of_talk: agent_talk::TurnLimit::Follows,
        called_with: None,
        judge: None,
        before: crate::talk::HeardBefore::Nothing,
    };
    let talk = Arc::new(FaultsAt {
        talk: One(Arc::clone(&heard.talk)),
        faults,
        many: Mutex::new(many),
    });
    let door = desk
        .hooks
        .open(folder.path(), &Reporter::here(), of, talk)
        .unwrap();
    Faulting {
        folder,
        door,
        heard,
    }
}

#[test]
fn a_terminal_that_is_heard_no_more_says_so_and_asks_nothing_here() {
    let desk = Desk::new();
    let later = |said: &Said| matches!(said, Said::Words { .. });
    let of = faulting(&desk, usize::MAX, later);
    let asks = hook_in(of.folder.path(), &leave("ls").to_string());
    let ask = of.heard.asked(1).remove(0);
    until("that it is heard no more", || {
        if beside_is_heard(of.folder.path()) {
            printed(hook_in(of.folder.path(), &words(0, true, "a").to_string()));
        }
        of.heard.talk().view().hears == turn_engine::Hears::NoMore
    });
    assert!(of.heard.talk().view().asks.is_empty());
    assert!(!of.door.waits(&ItemKey::new(ask.id.as_str())));
    assert_eq!(printed(asks), "", "the terminal asks it");
}

#[test]
fn an_end_that_falls_together_with_a_fault_is_still_an_end() {
    let desk = Desk::new();
    let gone = |said: &Said| matches!(said, Said::Gone);
    let left = faulting(&desk, 1, gone);
    left.door.agent_left(None);
    until("the end", || {
        left.heard.talk().view().stands == turn_engine::TalkStanding::Ended
    });
    let closed = faulting(&desk, 1, gone);
    closed.door.close();
    until("that nobody listens", || {
        !beside_is_heard(closed.folder.path())
    });
}
