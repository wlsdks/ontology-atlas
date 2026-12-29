//! The conversation of a session that ended in another app, gone on with as the page asks for it.

use std::fs;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::thread::sleep;
use std::time::{Duration, Instant};

use act_door::{CatalogueBuilder, Door, Turns};
use agent_accounts::{AccountId, Accounts};
use serde_json::{Value, json};
use session_reading::agent_sessions::{EndedSession, NotEnded};
use started_work::{Agent, StartedWork};
use terminal_host::{SignIns, Terminals};
use test_acts::Acts;
use tokio::runtime::Builder;
use uuid::Uuid;

use super::super::register;
use crate::act_crash_tests::Scene;
use crate::compositions::ended_sessions::failure::EndedSessionFailure;
use crate::compositions::ended_sessions::reads::Reads;
use crate::test_folder::TestFolder;
use crate::transports::page::tests::MINT;

const GO_ON: &str = "ended_session_go_on";
/// Every session but this one has ended.
const STILL_RUNS: u32 = 7;

/// Tells who is signed in out of `~/who`, writes what else it was started with into `~/calls`, and knows no
/// conversation where `~/forgot` is there.
const CLAUDE: &str = r#"#!/bin/sh
case "$1 $2" in
  "--version ") echo "2.1.358 (Claude Code)"; exit ;;
  "auth status") cat "$HOME/who"; [ -e "$HOME/slow" ] && : > "$HOME/opened-elsewhere"; exit 0 ;;
esac
echo "$*" >> "$HOME/calls"
[ -e "$HOME/forgot" ] && exit 1
read -r typed
"#;
const SIGNED_IN: &str = r#"{"loggedIn": true, "authMethod": "claude.ai", "email": "sam@x"}"#;
const A_KEY: &str =
    r#"{"loggedIn": true, "authMethod": "api_key", "apiKeySource": "ANTHROPIC_API_KEY"}"#;

/// A repository `shop` with a worktree where a session of another app ran, outside every folder that was opened.
struct Desk {
    root: TestFolder,
    work: StartedWork,
    conversation: Uuid,
    ran_in: PathBuf,
}

impl Desk {
    fn new() -> Self {
        let root = TestFolder::canonical("ended-sessions");
        for name in ["home/bin", "records"] {
            fs::create_dir_all(root.join(name)).unwrap();
        }
        let agent = root.join("home/bin/claude");
        fs::write(&agent, CLAUDE).unwrap();
        fs::set_permissions(&agent, fs::Permissions::from_mode(0o755)).unwrap();
        fs::write(root.join("home/who"), SIGNED_IN).unwrap();
        fs::write(root.join("home/.zshrc"), "PATH=$HOME/bin:/usr/bin:/bin\n").unwrap();
        let (shop, beside) = (root.join("shop"), root.join("not-granted"));
        test_git_settings::repository(&shop, &test_git_settings::TESTER);
        git(&shop, &["commit", "-qm", "one", "--allow-empty"]);
        let there = beside.to_str().unwrap();
        git(&shop, &["worktree", "add", "-qb", "fix/login", there]);
        let host = Terminals::for_account("tester", &root.join("home"), Path::new("/bin/zsh"));
        let sign_ins = SignIns::for_account("tester", &root.join("home"), Path::new("/bin/zsh"));
        let settings = started_work::Settings {
            is_granted: |folder| !folder.ends_with("not-granted"),
            environment: || std::env::vars_os().collect(),
            ..crate::STARTED_WORK
        };
        let work = StartedWork::new(settings, host, Accounts::default(), sign_ins);
        work.keep_in(&root.join("records"));
        Self {
            root,
            work,
            conversation: Uuid::new_v4(),
            ran_in: beside,
        }
    }

    fn catalogue(&self, door: Door) -> CatalogueBuilder {
        let mut catalogue = CatalogueBuilder::with_door(door);
        let ended = EndedSession {
            session: self.conversation,
            folder: self.ran_in.clone(),
            home: self.root.join("home/.claude"),
        };
        let opened_elsewhere = self.root.join("home/opened-elsewhere");
        let ended_of = move |pid| match pid {
            STILL_RUNS => Err(NotEnded::Runs),
            _ if opened_elsewhere.exists() => Err(NotEnded::Runs),
            _ => Ok(ended.clone()),
        };
        let account_of = |_: &EndedSession, worktree: &Path| {
            if worktree.join("other-account").exists() {
                return Err(EndedSessionFailure::OtherAccount);
            }
            Ok(AccountId::Terminal)
        };
        let reads = Reads::of(self.work.clone(), Arc::new(ended_of), account_of);
        register(&mut catalogue, &reads);
        catalogue
    }

    fn asked(&self, pid: u32, task: Uuid) -> Value {
        let shop = self.root.join("shop");
        json!({ "pid": pid, "repositoryPath": shop, "task": task, "cols": 80, "rows": 24 })
    }

    fn acts(&self) -> Acts {
        let door = Door::with_log_in(self.root.join("log"), Turns::shared_with_nobody());
        Acts::of(self.catalogue(door), Builder::new_multi_thread(), || {
            MINT.caller()
        })
    }
}

impl Drop for Desk {
    fn drop(&mut self) {
        self.work.stop();
    }
}

fn git(folder: &Path, args: &[&str]) {
    let mut git = std::process::Command::new("git");
    let ended = git.args(args).current_dir(folder).output().unwrap();
    assert!(ended.status.success(), "git {args:?}");
}

pub(crate) fn go_on_scene(door: Door) -> Scene {
    let desk = Desk::new();
    let line = format!("records/{}.json", desk.conversation);
    Scene {
        catalogue: desk.catalogue(door),
        input: desk.asked(41, Uuid::new_v4()),
        flips: desk.root.join(&line),
        keeps: Box::new(desk),
    }
}

#[test]
fn a_press_opens_the_same_conversation_in_a_task_of_that_worktree() {
    let (desk, task) = (Desk::new(), Uuid::new_v4());
    let acts = desk.acts();
    let offer = acts.offer(GO_ON, &desk.asked(41, task)).unwrap();
    let told = offer.to_string();
    let conversation = desk.conversation.to_string();
    assert!(
        !told.contains(&conversation),
        "the page hears no id: {told}"
    );
    let ended = acts.pressed(&offer).unwrap();
    assert_eq!(ended[0]["did"], "in-a-terminal", "{ended}");
    let rows = desk.work.list().unwrap();
    assert_eq!(rows.len(), 1);
    assert_eq!((rows[0].id, &rows[0].folder), (task, &desk.ran_in));

    let again = acts.offer(GO_ON, &desk.asked(41, Uuid::new_v4())).unwrap();
    let ended = acts.pressed(&again).unwrap();
    let why = &ended[0]["failure"]["code"];
    assert_eq!(why, "ended-session-has-task", "{ended}");
    let log = fs::read_to_string(desk.root.join("log/acts.log")).unwrap();
    assert!(!log.contains(&conversation), "the log holds no id: {log}");
}

#[test]
fn nothing_opens_while_it_runs_or_where_it_cannot_be_found() {
    let mut desk = Desk::new();
    let refused = |desk: &Desk, pid| {
        let offer = desk.acts().offer(GO_ON, &desk.asked(pid, Uuid::new_v4()));
        offer.unwrap_err().to_string()
    };
    assert_eq!(refused(&desk, STILL_RUNS), "ended-session-runs");
    fs::write(desk.ran_in.join("other-account"), "").unwrap();
    assert_eq!(refused(&desk, 41), "ended-session-other-account");
    git(&desk.ran_in, &["checkout", "-q", "--detach"]);
    assert_eq!(refused(&desk, 41), "ended-session-worktree-gone");
    desk.ran_in = desk.root.join("shop");
    assert_eq!(refused(&desk, 41), "ended-session-main-checkout");
    assert_eq!(desk.work.list().unwrap().len(), 0);
}

#[test]
fn nothing_opens_with_another_sign_in_than_the_session_s() {
    let desk = Desk::new();
    let acts = desk.acts();
    let refused = || {
        let offer = acts.offer(GO_ON, &desk.asked(41, Uuid::new_v4())).unwrap();
        let ended = acts.pressed(&offer).unwrap();
        ended[0]["failure"]["code"].as_str().unwrap().to_owned()
    };
    let home = |name: &str| desk.root.join("home").join(name);
    fs::write(home("who"), A_KEY).unwrap();
    assert_eq!(refused(), "ended-session-other-sign-in");
    fs::write(home("who"), r#"{"loggedIn": false}"#).unwrap();
    assert_eq!(refused(), "ended-session-signed-out");
    fs::write(home("who"), "no answer").unwrap();
    assert_eq!(refused(), "ended-session-sign-in-not-told");
    fs::write(home("who"), SIGNED_IN).unwrap();
    fs::write(home("slow"), "").unwrap();
    assert_eq!(refused(), "ended-session-runs", "opened while it was asked");
    fs::remove_file(home("slow")).unwrap();
    fs::remove_file(home("opened-elsewhere")).unwrap();
    let path = "PATH=$HOME/bin:/usr/bin:/bin\nexport CLAUDE_CONFIG_DIR=$HOME/work\n";
    fs::write(home(".zshrc"), path).unwrap();
    assert_eq!(refused(), "ended-session-other-sign-in");
    assert_eq!(desk.work.list().unwrap().len(), 0);
    assert!(!home("calls").exists(), "Claude Code was never opened");
}

#[test]
fn no_empty_conversation_takes_the_place_of_one_that_claude_code_does_not_find() {
    let desk = Desk::new();
    fs::write(desk.root.join("home/forgot"), "").unwrap();
    let (acts, task) = (desk.acts(), Uuid::new_v4());
    let offer = acts.offer(GO_ON, &desk.asked(41, task)).unwrap();
    acts.pressed(&offer).unwrap();
    let ends = |times: usize| {
        let until = Instant::now() + Duration::from_secs(20);
        let has_ended = || {
            let rows = desk.work.list().unwrap();
            let agents = rows[0].terminals.iter().filter_map(|one| one.agent);
            let ended = agents.filter(|agent| matches!(agent, Agent::Ended { .. }));
            ended.count() == times
        };
        while !has_ended() {
            assert!(Instant::now() < until, "Claude Code ends");
            sleep(Duration::from_millis(20));
        }
        let resumed = format!("--resume {}\n", desk.conversation).repeat(times);
        assert_eq!(
            fs::read_to_string(desk.root.join("home/calls")).unwrap(),
            resumed
        );
    };
    ends(1);
    let size = terminal_host::Size { cols: 80, rows: 24 };
    desk.work.continue_with(task, "", size).unwrap();
    ends(2);
}
