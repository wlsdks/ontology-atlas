//! A task on Windows from its sentence to its end: a real repository with a set-up of its own, a real console,
//! and the stand-in agent of `terminal-host`, which a run of that crate's tests builds.
#![cfg(windows)]
#![expect(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    clippy::unwrap_used,
    reason = "the tests plant repositories and programs, and a helper of one fails it as the test does"
)]

use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::thread;
use std::time::{Duration, Instant};

use act_door::Turns;
use agent_accounts::{AccountId, Accounts};
use serde_json::Value;
use started_work::{
    Agent, Ask, BaseLine, EndAnswer, ForThisTask, OwnStatusLine, ReportAsked, SetUpEnd, Settings,
    Size, StartAnswer, StartedTask, StartedWork, UnopenedAgent,
};
use tempfile::TempDir;
use terminal_host::{SignIns, Terminals};
use uuid::Uuid;

const PATIENCE: Duration = Duration::from_secs(60);
const SIZE: Size = Size { cols: 80, rows: 24 };
const SENTENCE: &str = "fix the \"login\" & %PATH% ^\n둘째 줄 한글";

fn base_line(read: &dyn Fn(&[&str]) -> Option<String>) -> Option<BaseLine> {
    let reference = "refs/heads/main";
    read(&["rev-parse", "--verify", "--quiet", reference]).map(|_| BaseLine {
        branch: "main".into(),
        reference: reference.into(),
    })
}

const SETTINGS: Settings = Settings {
    program: &agent_programs::ClaudeCode,
    others: &[&agent_programs::Codex],
    is_granted: |_| true,
    environment: || std::env::vars_os().collect(),
    base_line,
    have_begun: |_, _| Vec::new(),
    holds_conversation: |_, _, _| true,
    own_status_line: |_, _| OwnStatusLine::Unknown,
    denied_reads: |_, _| Ok(Vec::new()),
};

struct Desk {
    folder: TempDir,
    host: Terminals,
    work: StartedWork,
}

impl Drop for Desk {
    fn drop(&mut self) {
        self.host.end_all();
    }
}

fn git(folder: &Path, args: &[&str]) -> String {
    let done = Command::new("git")
        .args(args)
        .current_dir(folder)
        .output()
        .unwrap();
    let said = String::from_utf8_lossy(&done.stderr);
    assert!(done.status.success(), "{args:?}: {said}");
    String::from_utf8_lossy(&done.stdout).trim().to_owned()
}

fn until(what: &str, is_so: impl Fn() -> bool) {
    let limit = Instant::now() + PATIENCE;
    while !is_so() {
        assert!(Instant::now() < limit, "{what}");
        thread::sleep(Duration::from_millis(20));
    }
}

fn stand_in() -> PathBuf {
    let test = std::env::current_exe().unwrap();
    let above = test
        .ancestors()
        .map(|folder| folder.join(r"examples\stand_in_agent.exe"));
    let mut built = above.filter(|program| program.is_file());
    built.next().expect("run with the tests of terminal-host")
}

impl Desk {
    fn with_a_set_up(set_up: &str) -> Self {
        let folder = tempfile::tempdir().unwrap();
        let home = folder.path().join("home");
        for made in [
            r".local\bin",
            r"AppData\Roaming",
            r"AppData\Local",
            "tasks",
            "settings",
        ] {
            fs::create_dir_all(home.join(made)).unwrap();
        }
        fs::copy(stand_in(), home.join(r".local\bin\claude.exe")).unwrap();
        let shop = folder.path().join("shop");
        test_git_settings::repository(&shop, &test_git_settings::TESTER);
        fs::write(shop.join("note.md"), "one\n").unwrap();
        git(&shop, &["add", "note.md"]);
        git(&shop, &["commit", "-qm", "one"]);
        fs::create_dir_all(shop.join(r".git\hooks")).unwrap();
        let hook = format!("#!/bin/sh\n{set_up}\n");
        fs::write(shop.join(r".git\hooks\post-checkout"), hook).unwrap();
        let root = std::env::var("SystemRoot").unwrap();
        let shell = Path::new(&root).join(r"System32\WindowsPowerShell\v1.0\powershell.exe");
        let host = Terminals::for_account("sam", &home, &shell).reporting_by(&stand_in());
        let (accounts, sign_ins) = (Accounts::default(), SignIns::default());
        let work = StartedWork::new(SETTINGS, host.clone(), accounts, sign_ins);
        work.keep_in(&home.join("tasks"));
        work.keep_settings_in(&home.join("settings"));
        Self { folder, host, work }
    }

    fn at(&self, name: &str) -> PathBuf {
        self.folder.path().join(name)
    }

    fn ask(&self) -> Ask {
        Ask {
            id: Uuid::new_v4(),
            repository: self.at("shop"),
            message: SENTENCE.into(),
            branch: Some("fix-login".into()),
            own: ForThisTask::default(),
            conversation: None,
            report: ReportAsked::No,
            ticket: None,
            account: AccountId::Terminal.into(),
            size: SIZE,
        }
    }

    fn task(&self, id: Uuid) -> StartedTask {
        let mut listed = self.work.list().unwrap();
        listed.retain(|task| task.id == id);
        listed.pop().unwrap()
    }

    /// What the agent says of how it was started, once it does.
    fn seen(&self) -> Value {
        let file = self.at(r"home\seen.json");
        until("the agent starts", || file.is_file());
        let seen = serde_json::from_str(&fs::read_to_string(&file).unwrap()).unwrap();
        fs::remove_file(&file).unwrap();
        seen
    }
}

fn is_running(task: &StartedTask) -> bool {
    let mut terminals = task.terminals.iter();
    terminals.any(|terminal| terminal.is_running && terminal.agent == Some(Agent::Running))
}

#[test]
fn a_sentence_starts_the_agent_in_a_branch_and_folder_of_its_own_and_goes_on_after_its_end() {
    let desk = Desk::with_a_set_up("echo ready > prepared");
    let ask = desk.ask();
    let answer = desk.work.start(&Turns::of_the_app(), &ask);
    let StartAnswer::Started { task } = answer else {
        panic!("{answer:?}")
    };
    let seen = desk.seen();
    let args = seen["args"].as_array().unwrap();
    assert_eq!(args.last().and_then(Value::as_str), Some(SENTENCE));
    let works_in = Path::new(seen["folder"].as_str().unwrap());
    assert_eq!(
        works_in.canonicalize().unwrap(),
        task.folder.canonicalize().unwrap()
    );
    assert_eq!(
        git(&task.folder, &["branch", "--show-current"]),
        "fix-login"
    );
    assert!(task.folder.join("prepared").is_file(), "{:?}", task.set_up);
    until("it runs", || is_running(&desk.task(ask.id)));

    let ended = desk.work.end(&Turns::of_the_app(), ask.id).unwrap();
    assert_eq!(ended, EndAnswer::Over { still_run: Some(0) });
    assert!(!is_running(&desk.task(ask.id)));
    assert!(task.folder.join("note.md").is_file());

    desk.work.continue_with(ask.id, "", SIZE).unwrap();
    let again = desk.seen();
    let again = again["args"].as_array().unwrap();
    let session = task.session.to_string();
    let goes_on = again.iter().any(|one| one.as_str() == Some(&session));
    assert!(goes_on, "{again:?}");
    until("it runs again", || is_running(&desk.task(ask.id)));
}

/// Windows removes no folder that a program works in, so one that is left running shows.
#[test]
fn a_stopped_set_up_ends_with_all_it_started() {
    let desk = Desk::with_a_set_up("echo > ../../begun\nsleep 300 &\nsleep 300");
    let ask = desk.ask();
    let answer = thread::scope(|scope| {
        let start = scope.spawn(|| desk.work.start(&Turns::of_the_app(), &ask));
        until("the set-up", || desk.at("begun").is_file());
        desk.work.end(&Turns::of_the_app(), ask.id).unwrap();
        start.join().unwrap()
    });
    let StartAnswer::WithoutAgent { task, .. } = answer else {
        panic!("{answer:?}")
    };
    assert_eq!(task.set_up.unwrap().ended, SetUpEnd::Stopped);
    fs::remove_dir_all(&task.folder).unwrap();
}

#[test]
fn a_task_says_which_file_it_cannot_start_the_agent_from_and_keeps_its_folder() {
    let desk = Desk::with_a_set_up("");
    let programs = desk.at(r"home\.local\bin");
    fs::remove_file(programs.join("claude.exe")).unwrap();
    let shim = programs.join("claude.cmd");
    fs::write(&shim, "@my-own-claude %*\r\n").unwrap();
    let answer = desk.work.start(&Turns::of_the_app(), &desk.ask());
    let StartAnswer::WithoutAgent { task, why } = answer else {
        panic!("{answer:?}")
    };
    assert_eq!(why, UnopenedAgent::UnknownProgramFile { file: shim });
    assert!(task.folder.join("note.md").is_file());
}
