//! Real consoles on Windows, each in a home of its own: no file of the person who runs the tests is read.

#![cfg(windows)]
#![expect(
    clippy::indexing_slicing,
    clippy::unwrap_used,
    reason = "a helper of a test fails it as the test does"
)]

use std::fs;
use std::io::{Read as _, Write as _};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use agent_programs::{ClaudeCode, Codex};
use agent_talk::program::{Attaches, Mode, Settings, Tools};
use agent_talk::{Answers, Can, Heard, Leave, Order, RightToAnswer, Said, TurnLimit};
use hook_relay::windows::Listener;
use serde_json::{Map, Value, json};
use tempfile::TempDir;
use terminal_host::{
    AccountFolder, Agent, Arrived, HearsTalk, Opening, OwnMessage, Program, Refusal, RuledRun,
    RuledStart, Sent, Servers, Size, State, TalkStart, Terminals,
};
use turn_engine::{Hears, Talk, TalkStanding};
use uuid::Uuid;

const PATIENCE: Duration = Duration::from_secs(40);
/// Each of these has another meaning to a shell of Windows, and none to a program that is given it.
const HARD_TO_CARRY: &str =
    "say \"hi\" & del %PATH% ^ | > out 'one' `two` $env:X \\\"end\\\\\n둘째 줄 한글 !x! \\";

fn stand_in() -> PathBuf {
    // Cargo puts it in `target/debug/examples`, and this test somewhere below `target/debug`.
    let test = std::env::current_exe().unwrap();
    let above = test
        .ancestors()
        .map(|folder| folder.join(r"examples\stand_in_agent.exe"));
    let mut built = above.filter(|program| program.is_file());
    built.next().expect("the stand-in agent is built")
}

struct HeardAlone(Mutex<Talk>);

impl HearsTalk for HeardAlone {
    fn opened(&self, _: &str) {}

    fn hear(&self, _: &str, heard: Vec<Heard>, now: Instant) -> Option<Instant> {
        let mut talk = self.0.lock().unwrap();
        talk.pass_time(now);
        for one in heard {
            if let Said::Gone = one.said {
                println!("the agent is gone");
            }
            talk.hear(one, now);
        }
        talk.waits_until()
    }

    fn forgotten(&self, _: &str) {}
}

struct Desk {
    folder: TempDir,
    terminals: Terminals,
    talk: Arc<HeardAlone>,
}

impl Drop for Desk {
    fn drop(&mut self) {
        self.terminals.end_all();
    }
}

#[derive(Clone, Default)]
struct Screen(Arc<Mutex<Vec<u8>>>);

impl Screen {
    fn text(&self) -> String {
        String::from_utf8_lossy(&self.0.lock().unwrap()).into_owned()
    }

    /// Without what only moves or colours.
    fn letters(&self) -> String {
        let mut letters = String::new();
        let text = self.text();
        let mut rest = text.chars().peekable();
        while let Some(letter) = rest.next() {
            if letter != '\x1b' {
                letters.push(letter);
                continue;
            }
            match rest.next() {
                Some('[') => while rest.next().is_some_and(|one| !('@'..='~').contains(&one)) {},
                Some(']') => while rest.next().is_some_and(|one| one != '\x07') {},
                _ => {}
            }
        }
        letters
    }
}

fn until(what: &str, is_so: impl Fn() -> bool, shows: impl Fn() -> String) {
    let limit = Instant::now() + PATIENCE;
    while !is_so() {
        assert!(Instant::now() < limit, "{what}: {}", shows());
        thread::sleep(Duration::from_millis(10));
    }
}

impl Desk {
    fn new() -> Self {
        let folder = tempfile::Builder::new()
            .prefix("it's 한 ")
            .tempdir()
            .unwrap();
        let home = folder.path().join("home");
        for made in [
            r"home\.local\bin",
            r"home\AppData\Roaming",
            r"home\AppData\Local",
            "work",
        ] {
            fs::create_dir_all(folder.path().join(made)).unwrap();
        }
        let root = std::env::var("SystemRoot").unwrap();
        let shell = Path::new(&root).join(r"System32\WindowsPowerShell\v1.0\powershell.exe");
        let talk = Talk::new(Can {
            answers: Answers::HereOrElsewhere,
        });
        Self {
            terminals: Terminals::for_account("sam", &home, &shell).reporting_by(&stand_in()),
            folder,
            talk: Arc::new(HeardAlone(Mutex::new(talk))),
        }
    }

    fn with_an_agent() -> Self {
        let desk = Self::new();
        fs::copy(stand_in(), desk.home().join(r".local\bin\claude.exe")).unwrap();
        desk
    }

    fn home(&self) -> PathBuf {
        self.folder.path().join("home")
    }

    fn opening(&self, program: Program) -> Opening {
        Opening {
            folder: self.folder.path().join("work"),
            size: Size { cols: 80, rows: 24 },
            program,
            account: None,
            status_line: None,
            talk: Some(Arc::<HeardAlone>::clone(&self.talk) as _),
            model: None,
            other_rules: None,
            judge: None,
        }
    }

    fn open(&self, program: Program) -> (String, Screen) {
        self.opened(self.opening(program))
    }

    fn opened(&self, opening: Opening) -> (String, Screen) {
        let id = self.terminals.open(opening).unwrap();
        let screen = Screen::default();
        let draws = screen.clone();
        let terminals = self.terminals.clone();
        let shown = id.clone();
        let page = Arc::new(move |bytes: Vec<u8>| {
            draws.0.lock().unwrap().extend(&bytes);
            // From another thread, as a page says it.
            let (terminals, shown) = (terminals.clone(), shown.clone());
            thread::spawn(move || terminals.drawn(&shown, bytes.len()));
            true
        });
        self.terminals.attach(&id, page).unwrap();
        (id, screen)
    }

    fn told(&self, name: &str) -> String {
        let file = self.home().join(name);
        until(name, || file.exists(), || self.did().join("\n"));
        // Its writer may not have closed it yet.
        until(name, || fs::read_to_string(&file).is_ok(), String::new);
        fs::read_to_string(file).unwrap()
    }

    fn seen(&self) -> Value {
        serde_json::from_str(&self.told("seen.json")).unwrap()
    }

    fn did(&self) -> Vec<String> {
        let did = fs::read_to_string(self.home().join("did")).unwrap_or_default();
        did.lines()
            .map(|line| serde_json::from_str(line).unwrap())
            .collect()
    }

    fn until_talk(&self, what: &str, is_so: impl Fn(&turn_engine::TalkView) -> bool) {
        until(
            what,
            || is_so(self.talk.0.lock().unwrap().view()),
            || self.did().join("\n"),
        );
    }

    fn state(&self, id: &str) -> (State, Option<Agent>, bool, bool) {
        let listed = self.terminals.list().unwrap();
        let one = listed.into_iter().find(|one| one.id == id).unwrap();
        (one.state, one.agent, one.began_anew, one.is_spare)
    }

    fn question(&self) -> RightToAnswer {
        self.until_talk("a question", |talk| talk.stands == TalkStanding::Asks);
        let talk = self.talk.0.lock().unwrap();
        RightToAnswer::of(talk.view().asks[0].id.clone())
    }
}

const fn is_over(talk: &turn_engine::TalkView) -> bool {
    matches!(talk.stands, TalkStanding::Answered | TalkStanding::Stopped)
}

fn args(seen: &Value) -> Vec<&str> {
    let args = seen["args"].as_array().unwrap().iter();
    args.map(|one| one.as_str().unwrap()).collect()
}

fn first(message: &str) -> TalkStart {
    TalkStart::First {
        session: Uuid::nil(),
        message: message.into(),
    }
}

fn run(message: &str) -> RuledRun {
    RuledRun {
        program: &ClaudeCode,
        start: RuledStart::Anew(Uuid::nil()),
        message: Some(message.into()),
        instructions: Some("Say \"yes\".\nThen stop.".into()),
        rules: Arc::new(|_| {
            let rules = json!({ "ask": ["Bash"] });
            Some(Map::from_iter([("permissions".to_owned(), rules)]))
        }),
        servers: Servers::default(),
        settings: Settings::ThePersons,
        tools: Tools::TheUsual,
        attaches: Attaches::WhatIsNamed,
        mode: Mode::Asks,
        model: None,
        effort: None,
        atlas_server: None,
        limit: TurnLimit::Follows,
        message_id: Uuid::nil(),
        written_by: None,
        limit_of_talk: TurnLimit::Follows,
        judge: None,
    }
}

fn runs(pid: u32) -> bool {
    let asked = Command::new("tasklist.exe")
        .args(["/NH", "/FI", &format!("PID eq {pid}")])
        .output()
        .unwrap();
    String::from_utf8_lossy(&asked.stdout).contains(&format!(" {pid} "))
}

#[test]
fn a_shell_echoes_korean_keeps_its_size_and_ends_with_all_it_started() {
    let desk = Desk::new();
    let (id, screen) = desk.open(Program::Shell);
    let types = |line: &str| desk.terminals.write(&id, line).unwrap();
    until(
        "a prompt",
        || screen.letters().contains("PS "),
        || screen.text(),
    );
    types("[Console]::OutputEncoding = [Text.Encoding]::UTF8; 'an' + 'swer: 한글'\r");
    let has = |text: &str| screen.letters().contains(text);
    until("an echo", || has("answer: 한글"), || screen.text());
    let size = Size {
        cols: 111,
        rows: 31,
    };
    desk.terminals.resize(&id, size).unwrap();
    types("'w=' + [Console]::WindowWidth + ' h=' + [Console]::WindowHeight\r");
    until("the new size", || has("w=111 h=31"), || screen.text());
    assert_eq!(desk.terminals.runs_a_program(&id).unwrap(), Some(false));
    types("'pid=' + (Start-Process ping '-n','600','127.0.0.1' -NoNewWindow -PassThru).Id + '='\r");
    let told = || {
        let text = screen.letters();
        let pid = text.rsplit("pid=").next()?.split('=').next()?;
        pid.parse::<u32>().ok()
    };
    until("a program", || told().is_some_and(runs), || screen.text());
    let pid = told().unwrap();
    assert_eq!(desk.terminals.runs_a_program(&id).unwrap(), Some(true));
    assert!(desk.terminals.programs_in(&id).contains(&pid));
    assert_eq!(desk.terminals.end(&id).unwrap(), Some(0));
    assert!(!runs(pid), "what the shell started runs on");
    assert_eq!(desk.state(&id).0, State::Ended);
}

#[test]
fn a_shell_that_the_person_leaves_ends_its_terminal() {
    let desk = Desk::new();
    let (id, screen) = desk.open(Program::Shell);
    until(
        "a prompt",
        || screen.letters().contains("PS "),
        || screen.text(),
    );
    desk.terminals
        .write(&id, "'the ' + 'last'; exit\r")
        .unwrap();
    until(
        "the end",
        || desk.state(&id).0 == State::Ended,
        || screen.text(),
    );
    assert!(screen.letters().contains("the last"), "{}", screen.text());
}

#[test]
fn an_agent_gets_the_message_letter_for_letter_and_leaves_the_person_a_shell() {
    let desk = Desk::with_an_agent();
    let (id, screen) = desk.open(Program::Talk(&ClaudeCode, first(HARD_TO_CARRY)));
    let seen = desk.seen();
    let args = args(&seen);
    assert_eq!(args[..2], ["--session-id", &Uuid::nil().to_string()]);
    assert!(args[2].starts_with("--settings="), "{args:?}");
    assert_eq!(args[3..], ["--", HARD_TO_CARRY]);
    assert_eq!(seen["term"], "xterm-256color");
    let work = desk.folder.path().join("work");
    assert_eq!(Path::new(seen["folder"].as_str().unwrap()), work);
    desk.until_talk("heard", |talk| talk.hears == Hears::Yes && is_over(talk));
    assert_eq!(desk.state(&id).1, Some(Agent::Running));
    let leaves = OwnMessage::new(Uuid::new_v4(), "LEAVE 3").unwrap();
    until(
        "the input line",
        || screen.text().contains("shortcuts"),
        || screen.text(),
    );
    assert_eq!(desk.terminals.send(&id, &leaves), Ok(Sent::Entered));
    let left = || desk.state(&id).1 == Some(Agent::Left(3));
    until("the end of the agent", left, || screen.text());
    until(
        "their shell",
        || screen.letters().contains("PS "),
        || screen.text(),
    );
    assert_eq!(desk.state(&id).0, State::Running);
}

/// Each line is a command of PowerShell, as one of a message may be. There are more of them than are on their way at
/// once, so the agent ends while some still are.
#[test]
fn their_shell_runs_nothing_that_was_typed_for_an_agent_that_had_just_ended() {
    let desk = Desk::with_an_agent();
    let (id, screen) = desk.open(Program::Talk(&ClaudeCode, first("DEAF")));
    let is_deaf = || desk.did().iter().any(|one| one == "deaf");
    until("it reads no more", is_deaf, || screen.text());
    let line = |name: &str| format!("Set-Content -LiteralPath \"$HOME\\{name}\" -Value 1\r");
    desk.terminals
        .write(&id, &line("ran").repeat(40_000))
        .unwrap();
    fs::write(desk.home().join("leaves"), "").unwrap();
    let is_theirs = || desk.state(&id).1 == Some(Agent::Left(0));
    until("their shell", is_theirs, || screen.text());
    let has_begun = || screen.letters().contains("PS ");
    until("its prompt", has_begun, || screen.letters());
    desk.terminals.write(&id, &line("typed for it")).unwrap();
    let is_run = || {
        assert!(!desk.home().join("ran").exists(), "{}", screen.letters());
        desk.home().join("typed for it").exists()
    };
    until("what is typed for it", is_run, || screen.letters());
}

#[test]
fn a_question_is_answered_both_ways_and_a_turn_is_stopped() {
    let desk = Desk::with_an_agent();
    let (id, screen) = desk.open(Program::Ruled(Box::new(run("ASK \"first\""))));
    let args = desk.seen();
    let args = self::args(&args);
    assert_eq!(args.last(), Some(&"ASK \"first\""));
    let allow: Order<()> = Order::LetGo {
        right: desk.question(),
        leave: Leave::Once,
        noted: (),
    };
    assert_eq!(desk.terminals.answer(allow), Arrived::Sent);
    let answer = desk.told("answer-1");
    assert!(answer.contains("\"allow\""), "{answer}");
    until(
        "the input line",
        || screen.text().contains("shortcuts"),
        || screen.text(),
    );
    desk.until_talk("a rest", is_over);

    let send = |text: &str| {
        let message = OwnMessage::new(Uuid::new_v4(), text).unwrap();
        desk.terminals.send(&id, &message)
    };
    assert_eq!(send("ASK 둘째 & \"again\""), Ok(Sent::Entered));
    let refuse: Order<()> = Order::Refuse {
        right: desk.question(),
        reason: "not \"this\"".into(),
    };
    assert_eq!(desk.terminals.answer(refuse), Arrived::Sent);
    let answer = desk.told("answer-2");
    assert!(
        answer.contains("\"deny\"") && answer.contains("not \\\"this\\\""),
        "{answer}"
    );
    assert!(
        desk.did()
            .contains(&"entered ASK 둘째 & \"again\"".to_owned())
    );

    desk.until_talk("a rest", is_over);
    thread::sleep(Duration::from_millis(300));
    assert_eq!(send("WORK"), Ok(Sent::Entered));
    desk.until_talk("work", |talk| talk.stands == TalkStanding::Works);
    thread::sleep(Duration::from_millis(300));
    assert_eq!(desk.terminals.stop(&id), Ok(()), "{}", screen.text());
    desk.until_talk("a stop", is_over);
    assert!(desk.did().contains(&"escape".to_owned()));

    let folder = args
        .iter()
        .find_map(|one| one.strip_prefix("--settings="))
        .and_then(|file| Path::new(file).parent())
        .unwrap()
        .to_path_buf();
    assert!(folder.is_dir());
    assert_eq!(desk.terminals.end(&id).unwrap(), Some(0));
    until(
        "the folder of the run to go",
        || !folder.exists(),
        String::new,
    );
    assert_eq!(desk.state(&id).0, State::Ended);
}

#[test]
fn a_refused_conversation_begins_anew_with_the_message() {
    let desk = Desk::with_an_agent();
    fs::write(desk.home().join("refuses"), "").unwrap();
    let session = Uuid::new_v4();
    let goes_on = TalkStart::Continue {
        session,
        message: "hello".into(),
    };
    let (id, _) = desk.open(Program::Talk(&ClaudeCode, goes_on));
    let seen = desk.seen();
    assert_eq!(args(&seen)[..2], ["--session-id", &session.to_string()]);
    assert_eq!(args(&seen).last(), Some(&"hello"));
    let (_, agent, began_anew, is_spare) = desk.state(&id);
    assert_eq!(
        (agent, began_anew, is_spare),
        (Some(Agent::Running), true, false)
    );
}

#[test]
fn an_agent_that_is_not_there_is_told_so_and_a_file_of_no_known_form_is_never_run() {
    let desk = Desk::new();
    let (id, screen) = desk.open(Program::Talk(&ClaudeCode, first("hello")));
    let is_told = || desk.state(&id).1 == Some(Agent::Left(127));
    until("its leave", is_told, || format!("{:?}", desk.state(&id)));
    until(
        "their shell",
        || screen.letters().contains("PS "),
        || screen.text(),
    );
    let (id, _) = desk.open(Program::Ruled(Box::new(run("hello"))));
    until("the end", || desk.state(&id).0 == State::Ended, String::new);
    assert_eq!(desk.state(&id).1, Some(Agent::Left(127)));
    let shim = desk.home().join(r".local\bin\claude.cmd");
    fs::write(&shim, "@echo %* > \"%USERPROFILE%\\ran\"\r\n").unwrap();
    let refused = desk
        .terminals
        .open(desk.opening(Program::Talk(&ClaudeCode, first("hi"))));
    let Err(Refusal::UnknownProgramFile(file)) = refused else {
        panic!("{refused:?}")
    };
    assert_eq!(file, shim);
    assert!(!desk.home().join("ran").exists());
}

#[test]
fn a_message_longer_than_windows_carries_is_refused_and_an_account_is_named() {
    let desk = Desk::with_an_agent();
    let long = first(&"\"".repeat(20_000));
    let refused = desk
        .terminals
        .open(desk.opening(Program::Talk(&ClaudeCode, long)));
    assert!(
        matches!(refused, Err(Refusal::MessageNotCarried)),
        "{refused:?}"
    );
    let account = desk.home().join("of work");
    let mut opening = desk.opening(Program::Talk(&ClaudeCode, first("hi")));
    opening.account = Some(AccountFolder {
        of: &ClaudeCode,
        folder: account.clone(),
    });
    desk.opened(opening);
    assert_eq!(desk.seen()["account"], account.to_str().unwrap());
}

/// What Codex is given for `event`: it hands that text to cmd or to PowerShell, whichever the person has for a shell.
fn text_of_the_hook(event: &str) -> String {
    use agent_talk::program::{HookLine, HookWay, IsJudged, ReportsBy, TalkProgram as _};
    let line = |way: HookWay| HookLine {
        by: ReportsBy::OfAtlas {
            program: stand_in().to_str().unwrap().to_owned(),
            option: hook_relay::WITH_ITS_FOLDER,
            option_of_the_run: hook_relay::IN_THE_FOLDER_NAMED,
            in_plain_letters: hook_relay::in_plain_letters,
        },
        folder: String::new(),
        way: match way {
            HookWay::Says => "says",
            HookWay::Asks => "asks",
            HookWay::Judges => "judges",
        },
        refusal: REFUSED.into(),
    };
    let hooks = Codex.hooks(&line, IsJudged::Yes);
    let text = hooks[event][0]["hooks"][0]["command"].as_str();
    text.unwrap().to_owned()
}

const REFUSED: &str = r#"{"no":"%PATH% & 한"}"#;

fn through_each_shell(text: &str, run: &Path) -> [Command; 2] {
    use std::os::windows::process::CommandExt as _;
    let mut cmd = Command::new("cmd.exe");
    cmd.arg("/C").raw_arg(format!("\"{text}\""));
    let mut powershell = Command::new("powershell.exe");
    let text = format!("{text}\nif ($?) {{ exit 0 }} else {{ exit 1 }}");
    powershell.args(["-NoProfile", "-Command", &text]);
    let program = format!("\"{}\"", stand_in().display());
    for shell in [&mut cmd, &mut powershell] {
        shell.env("ATLAS_RUN_FOLDER", run);
        shell.env("ATLAS_HOOK_PROGRAM", &program);
        shell.stdin(Stdio::piped()).stdout(Stdio::piped());
    }
    [cmd, powershell]
}

fn told_by(hook: Child) -> String {
    let ended = hook.wait_with_output().unwrap();
    assert!(ended.status.success());
    String::from_utf8(ended.stdout).unwrap().trim().to_owned()
}

/// A folder of a run, below one that no other test has.
fn a_run() -> (TempDir, PathBuf) {
    let above = tempfile::tempdir().unwrap();
    let own = above.path().file_name().unwrap().to_str().unwrap();
    let run = above.path().join(format!("atlas-run-한 글 {own}"));
    fs::create_dir(&run).unwrap();
    (above, run)
}

#[test]
fn a_hook_of_codex_refuses_through_each_shell_where_atlas_is_gone() {
    let (_above, run) = a_run();
    fs::write(run.join(hook_relay::LIMIT), "").unwrap();
    for mut shell in through_each_shell(&text_of_the_hook("PreToolUse"), &run) {
        let mut hook = shell.spawn().unwrap();
        drop(hook.stdin.take());
        assert_eq!(told_by(hook), REFUSED, "{shell:?}");
    }
}

#[test]
fn a_question_of_codex_is_answered_through_each_shell() {
    let (_above, run) = a_run();
    let listener = Listener::bind(&run, Arc::new(|| {})).unwrap();
    let report = json!({ "hook_event_name": "PermissionRequest", "tool_input": { "command": "echo \"한\" %PATH% & $HOME\n\\" } });
    let report = report.to_string();
    let whole = format!("{report}\0");
    let answer = r#"{"said":"예 & \"no\" %PATH%"}"#;
    for mut shell in through_each_shell(&text_of_the_hook("PermissionRequest"), &run) {
        let mut hook = shell.spawn().unwrap();
        let mut input = hook.stdin.take().unwrap();
        input.write_all(report.as_bytes()).unwrap();
        drop(input);
        let mut atlas = None;
        let mut came = Vec::new();
        let limit = Instant::now() + PATIENCE;
        while !came.ends_with(whole.as_bytes()) {
            let said = String::from_utf8_lossy(&came);
            assert!(Instant::now() < limit, "{shell:?} {said}");
            atlas = atlas.or_else(|| listener.accept().ok());
            let mut room = [0; 4096];
            let read = atlas.as_ref().map_or(Ok(0), |mut one| one.read(&mut room));
            came.extend(&room[..read.unwrap_or(0)]);
            thread::sleep(Duration::from_millis(5));
        }
        let head = &came[..came.len() - whole.len()];
        assert!(head.starts_with(b"asks ") && head.ends_with(b"\n"));
        let until = Instant::now() + Duration::from_secs(5);
        let said = format!("{answer}\n");
        let is_written = atlas.unwrap().write_by(until, said.as_bytes());
        assert_eq!(is_written, Some(()));
        assert_eq!(told_by(hook), answer, "{shell:?}");
    }
}

/// Signed in nowhere, as far as its first screen.
#[test]
#[ignore = "needs the real Claude Code, installed from npm: run it with --run-ignored only"]
fn the_real_claude_code_draws_its_first_screen() {
    let desk = Desk::new();
    let start = TalkStart::First {
        session: Uuid::new_v4(),
        message: String::new(),
    };
    let (id, screen) = desk.open(Program::Talk(&ClaudeCode, start));
    until(
        "a first screen",
        || screen.letters().contains("Claude"),
        || screen.text(),
    );
    thread::sleep(Duration::from_secs(6));
    println!("it stands as {:?}", desk.state(&id));
    println!(
        "--- letters\n{}\n--- as it came\n{:?}",
        screen.letters(),
        screen.text()
    );
    assert_eq!(desk.state(&id).1, Some(Agent::Running));
    assert_eq!(desk.terminals.end(&id).unwrap(), Some(0));
}
