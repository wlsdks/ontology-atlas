//! The hook as Claude Code runs it, a process of its own, against the thread that hears it.

use std::os::fd::OwnedFd;
use std::process::{Child, Command, Stdio};

use agent_talk::{Answers, Can, Heard, Leave, Wanted};
use serde_json::json;
use tempfile::TempDir;
use turn_engine::{Answerable, LineBody, OpenAsk, Talk};

use super::*;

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
        terminal: "one".into(),
        work: WorkFolder::of(Path::new("/work")),
        first_message: None,
    };
    let one = Arc::new(One(Arc::clone(talk)));
    desk.open(folder, of, one).unwrap()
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
    let entry = hooks(folder).unwrap()[&event][0]["hooks"][0].take();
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
    assert_eq!(told["hookSpecificOutput"]["decision"]["message"], reason);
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
    let noted = fs::read_to_string(folder.path().join(MISSED)).unwrap();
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
    assert!(!desk.folder.path().join(MISSED).exists());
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
