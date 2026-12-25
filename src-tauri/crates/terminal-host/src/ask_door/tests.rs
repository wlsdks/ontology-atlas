use std::os::fd::OwnedFd;
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::Instant;

use tempfile::TempDir;

use super::*;
use crate::asks::Asked;

const PATIENCE: Duration = Duration::from_secs(20);

struct Desk {
    folder: TempDir,
    door: Option<AskDoor>,
    changes: Arc<AtomicUsize>,
}

fn until(what: &str, mut is_so: impl FnMut() -> bool) {
    let limit = Instant::now() + PATIENCE;
    while !is_so() {
        assert!(Instant::now() < limit, "{what}");
        thread::sleep(Duration::from_millis(5));
    }
}

impl Desk {
    fn new() -> Self {
        let folder = tempfile::Builder::new()
            .prefix("it's 한 ")
            .tempdir()
            .unwrap();
        let changes = Arc::new(AtomicUsize::new(0));
        let counts = Arc::clone(&changes);
        let tell: AsksChanged = Arc::new(move || {
            counts.fetch_add(1, Ordering::SeqCst);
        });
        let door = Some(AskDoor::open(folder.path(), tell).unwrap());
        Self {
            folder,
            door,
            changes,
        }
    }

    fn door(&self) -> &AskDoor {
        self.door.as_ref().unwrap()
    }

    /// Starts the hook as Claude Code starts one.
    fn hook(&self, reported: &Value) -> Child {
        self.hook_with(&reported.to_string())
    }

    fn hook_with(&self, reported: &str) -> Child {
        let entry = hooks(self.folder.path()).unwrap()["PermissionRequest"][0]["hooks"][0].take();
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

    fn asked(&self, many: usize) -> Vec<Ask> {
        until("as many asks", || self.door().asks().len() == many);
        self.door().asks()
    }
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

fn command_of(ask: &Ask) -> &str {
    match &ask.what {
        Asked::Leave { input, .. } => input["command"].as_str().unwrap(),
        _ => panic!("leave"),
    }
}

#[test]
fn an_answer_reaches_the_hook_that_asked_and_no_other() {
    let desk = Desk::new();
    let odd = "echo \"\\n %s \\\"agent_id\\\": $(id) `id`\"\n\t한글 \u{1b}[2J";
    let (first, second) = (desk.hook(&leave(odd)), desk.hook(&leave("two")));
    let asks = desk.asked(2);
    let id_of = |command: &str| {
        asks.iter()
            .find(|one| command_of(one) == command)
            .unwrap()
            .id
    };
    let reason = "아니요 \\ \"no\"".to_owned();
    let refuse = Answer::Refuse {
        reason: reason.clone(),
    };
    assert_eq!(desk.door().answer(id_of("two"), &refuse), Answered::Sent);
    let told: Value = serde_json::from_str(&printed(second)).unwrap();
    assert_eq!(told["hookSpecificOutput"]["decision"]["message"], reason);
    assert_eq!(desk.asked(1)[0].id, id_of(odd));
    assert_eq!(
        desk.door().answer(id_of(odd), &Answer::AllowOnce),
        Answered::Sent
    );
    assert!(printed(first).contains(r#""behavior":"allow""#));
    assert_eq!(
        desk.door().answer(id_of(odd), &Answer::AllowOnce),
        Answered::NotWaiting
    );
    until("all changes told", || {
        desk.changes.load(Ordering::SeqCst) == 4
    });
}

#[test]
fn an_answer_that_does_not_fit_leaves_the_request_waiting() {
    let desk = Desk::new();
    let mut hook = desk.hook(&leave("one"));
    let id = desk.asked(1)[0].id;
    let choose = Answer::Choose {
        picked: vec![vec!["one".into()]],
    };
    assert_eq!(desk.door().answer(id, &choose), Answered::DoesNotFit);
    assert!(hook.try_wait().unwrap().is_none());
    assert_eq!(desk.door().answer(id, &Answer::AllowOnce), Answered::Sent);
    printed(hook);
}

#[test]
fn a_hook_that_claude_code_ended_takes_its_request_along() {
    let desk = Desk::new();
    let mut hook = desk.hook(&leave("one"));
    let id = desk.asked(1)[0].id;
    hook.kill().unwrap();
    hook.wait().unwrap();
    desk.asked(0);
    until("both changes told", || {
        desk.changes.load(Ordering::SeqCst) == 2
    });
    assert_eq!(
        desk.door().answer(id, &Answer::AllowOnce),
        Answered::NotWaiting
    );
}

#[test]
fn without_an_answer_the_hook_says_nothing_and_ends() {
    let mut desk = Desk::new();
    let hook = desk.hook(&leave("one"));
    desk.asked(1);
    desk.door().leave_to_the_terminal();
    assert_eq!(printed(hook), "");
    assert!(desk.door().asks().is_empty());
    let hook = desk.hook(&leave("two"));
    desk.asked(1);
    desk.door = None;
    assert_eq!(printed(hook), "");
    // The door is gone, as after a crash of Atlas, and then its folder.
    assert_eq!(printed(desk.hook(&leave("three"))), "");
    std::fs::remove_file(desk.folder.path().join(SOCKET)).unwrap();
    assert_eq!(printed(desk.hook(&leave("four"))), "");
}

#[test]
fn an_agent_beside_the_conversation_never_waits_even_for_an_atlas_that_hangs() {
    let desk = Desk::new();
    let mut of_an_agent = leave("one");
    of_an_agent["agent_id"] = json!("a1");
    assert_eq!(printed(desk.hook(&of_an_agent)), "");
    let hung = tempfile::tempdir().unwrap();
    let _listens_and_never_takes = UnixListener::bind(hung.path().join(SOCKET)).unwrap();
    let desk = Desk {
        folder: hung,
        ..desk
    };
    assert_eq!(printed(desk.hook(&of_an_agent)), "");
    assert!(desk.door().asks().is_empty());
}

#[test]
fn what_is_no_request_ends_at_once() {
    let desk = Desk::new();
    for reported in ["[1]", "{\"a\":1}", "not json"] {
        assert_eq!(printed(desk.hook_with(reported)), "", "{reported}");
    }
    assert!(desk.door().asks().is_empty());
}

#[test]
fn a_whole_file_fits_and_a_longer_one_is_left_to_the_terminal() {
    let desk = Desk::new();
    let long = "한글 abc\n".repeat(200_000);
    let hook = desk.hook(&leave(&long));
    let ask = desk.asked(1).remove(0);
    assert_eq!(command_of(&ask), long);
    assert_eq!(
        desk.door().answer(ask.id, &Answer::AllowOnce),
        Answered::Sent
    );
    printed(hook);
    let too_long = "x".repeat(usize::try_from(LONGEST_REPORT).unwrap() + 1);
    assert_eq!(printed(desk.hook(&leave(&too_long))), "");
}

#[test]
fn no_more_wait_than_are_heard_at_once_and_a_place_is_free_again() {
    let desk = Desk::new();
    let hooks: Vec<Child> = (0..MOST_ASKS)
        .map(|at| desk.hook(&leave(&at.to_string())))
        .collect();
    let asks = desk.asked(MOST_ASKS);
    assert_eq!(printed(desk.hook(&leave("one too many"))), "");
    assert_eq!(
        desk.door().answer(asks[0].id, &Answer::AllowOnce),
        Answered::Sent
    );
    until("a free place", || desk.door().door.held().heard < MOST_ASKS);
    let another = desk.hook(&leave("another"));
    desk.asked(MOST_ASKS);
    desk.door().leave_to_the_terminal();
    for hook in hooks.into_iter().chain([another]) {
        printed(hook);
    }
}

#[test]
fn what_is_asked_is_in_no_file_and_no_text_for_a_log() {
    let desk = Desk::new();
    let hook = desk.hook(&leave("s3cret"));
    let ask = desk.asked(1).remove(0);
    assert!(!format!("{ask:?}").contains("s3cret"));
    let refuse = Answer::Refuse {
        reason: "s3cret".into(),
    };
    assert_eq!(format!("{refuse:?}"), "Refuse");
    let mut files = std::fs::read_dir(desk.folder.path()).unwrap();
    assert!(files.all(|file| file.unwrap().file_name() == SOCKET));
    desk.door().leave_to_the_terminal();
    printed(hook);
}

/// What still holds the door once nobody has it: a thread that listens or hears.
fn until_no_thread_is_left(desk: &mut Desk) {
    let left = Arc::downgrade(&desk.door().door);
    desk.door = None;
    until("no thread", || left.upgrade().is_none());
}

#[test]
fn the_listening_ends_even_after_a_program_removed_the_socket() {
    let mut desk = Desk::new();
    let hook = desk.hook(&leave("one"));
    desk.asked(1);
    std::fs::remove_file(desk.folder.path().join(SOCKET)).unwrap();
    until_no_thread_is_left(&mut desk);
    assert_eq!(printed(hook), "");
}

#[test]
fn a_hook_that_still_reports_is_left_to_the_terminal_too() {
    let mut desk = Desk::new();
    let mut hook = UnixStream::connect(desk.folder.path().join(SOCKET)).unwrap();
    hook.write_all(b"{\"hook_event_name\":").unwrap();
    until("it is heard", || desk.door().door.held().hooks.len() == 1);
    assert!(desk.door().asks().is_empty());
    desk.door().leave_to_the_terminal();
    assert_eq!(hook.read(&mut [0]).unwrap(), 0);
    until_no_thread_is_left(&mut desk);
    assert_eq!(desk.changes.load(Ordering::SeqCst), 0);
}

#[test]
fn a_hook_that_does_not_read_holds_an_answer_up_no_longer_than_the_limit() {
    let mut desk = Desk::new();
    let mut hook = UnixStream::connect(desk.folder.path().join(SOCKET)).unwrap();
    let plan = "한글 plan\n".repeat(20_000);
    let asked = json!({
        "hook_event_name": "PermissionRequest", "tool_name": "ExitPlanMode",
        "tool_input": { "plan": plan }
    });
    hook.write_all(asked.to_string().as_bytes()).unwrap();
    let id = desk.asked(1)[0].id;
    let began = Instant::now();
    let answered = desk.door().answer(id, &Answer::AllowOnce);
    assert_eq!(answered, Answered::NotWaiting);
    assert!(began.elapsed() < TAKEN_BY * 3 / 2, "{:?}", began.elapsed());
    until_no_thread_is_left(&mut desk);
}
