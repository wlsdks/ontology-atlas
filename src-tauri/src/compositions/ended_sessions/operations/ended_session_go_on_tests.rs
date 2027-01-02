//! The conversation of a session that ended in another app, gone on with as the page asks for it.

use std::fs;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::thread::sleep;
use std::time::{Duration, Instant};

use crate::agent_sessions::{EndedSession, NotEnded};
use act_door::{CatalogueBuilder, Door, Turns};
use agent_accounts::{AccountId, Accounts};
use serde_json::{Value, json};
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
/// conversation where `~/forgot` is there. A script that names the variable of the config home would decide it.
const CLAUDE: &str = r#"#!/bin/sh
case "$1 $2" in
  "--version ") echo "2.1.358 (Claude Code)"; exit ;;
  "auth status") cat "$HOME/who"; [ -e "$HOME/slow" ] && : > "$HOME/opened-elsewhere"; exit 0 ;;
esac
env | grep _CONFIG_DIR= >> "$HOME/homes"
echo "$*" >> "$HOME/calls"
[ -e "$HOME/forgot" ] && exit 1
read -r typed
"#;
const SIGNED_IN: &str = r#"{"loggedIn": true, "authMethod": "claude.ai", "email": "sam@x"}"#;
const A_KEY: &str =
    r#"{"loggedIn": true, "authMethod": "api_key", "apiKeySource": "ANTHROPIC_API_KEY"}"#;

/// A repository `shop` with a worktree where a session of another app ran, outside every folder that was opened.
pub(crate) struct Desk {
    pub(crate) root: TestFolder,
    pub(crate) work: StartedWork,
    pub(crate) conversation: Uuid,
    ran_in: PathBuf,
    ran_with: PathBuf,
}

impl Desk {
    pub(crate) fn new() -> Self {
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
        Self {
            work: Self::run_of_atlas(&root),
            ran_with: root.join("home/.claude"),
            root,
            conversation: Uuid::new_v4(),
            ran_in: beside,
        }
    }

    fn run_of_atlas(root: &Path) -> StartedWork {
        let host = Terminals::for_account("tester", &root.join("home"), Path::new("/bin/zsh"));
        let sign_ins = SignIns::for_account("tester", &root.join("home"), Path::new("/bin/zsh"));
        let settings = started_work::Settings {
            is_granted: |folder| !folder.ends_with("not-granted"),
            environment: || std::env::vars_os().collect(),
            ..crate::STARTED_WORK
        };
        let work = StartedWork::new(settings, host, Accounts::default(), sign_ins);
        work.keep_in(&root.join("records"));
        work
    }

    /// A task of it, whose agent Atlas ended as it was closed.
    pub(crate) fn cut_off(&mut self) -> Uuid {
        let task = Uuid::new_v4();
        let acts = self.acts();
        let offer = acts.offer(GO_ON, &self.asked(41, task)).unwrap();
        acts.pressed(&offer).unwrap();
        self.work.stop();
        self.work = Self::run_of_atlas(self.root.as_ref());
        task
    }

    pub(crate) fn catalogue(&self, door: Door) -> CatalogueBuilder {
        let mut catalogue = CatalogueBuilder::with_door(door);
        let ended = EndedSession {
            session: self.conversation,
            folder: self.ran_in.clone(),
            home: self.ran_with.clone(),
        };
        let opened_elsewhere = self.root.join("home/opened-elsewhere");
        let ended_of = move |pid| match pid {
            STILL_RUNS => Err(NotEnded::Runs),
            _ if opened_elsewhere.exists() => Err(NotEnded::Runs),
            _ => Ok(ended.clone()),
        };
        let account_of = |ended: &EndedSession, worktree: &Path| {
            if worktree.join("account-gone").exists() {
                return Err(EndedSessionFailure::AccountGone);
            }
            if ended.home.ends_with(".claude") {
                return Ok(AccountId::Terminal.into());
            }
            let its = Accounts::of_the_app().of_a_session(&ended.home);
            its.unwrap().ok_or(EndedSessionFailure::AccountGone)
        };
        let reads = Reads::of(self.work.clone(), Arc::new(ended_of), account_of);
        register(&mut catalogue, &reads);
        catalogue
    }

    fn asked(&self, pid: u32, task: Uuid) -> Value {
        let shop = self.root.join("shop");
        json!({ "pid": pid, "repositoryPath": shop, "task": task, "cols": 80, "rows": 24 })
    }

    pub(crate) fn acts(&self) -> Acts {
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

fn git(folder: &Path, args: &[&str]) -> String {
    let mut git = std::process::Command::new("git");
    let ended = git.args(args).current_dir(folder).output().unwrap();
    let said = String::from_utf8_lossy(&ended.stderr);
    assert!(ended.status.success(), "git {args:?}: {said}");
    String::from_utf8(ended.stdout).unwrap().trim_end().into()
}

/// One file changed, one of it staged, and a new one; what Git says of them.
fn with_uncommitted_files(folder: &Path) -> impl Fn() -> [String; 4] {
    fs::write(folder.join("staged"), "one").unwrap();
    git(folder, &["add", "staged"]);
    fs::write(folder.join("staged"), "two").unwrap();
    fs::write(folder.join("new"), "three").unwrap();
    let folder = folder.to_path_buf();
    move || {
        [
            git(&folder, &["status", "--porcelain"]),
            git(&folder, &["diff", "HEAD"]),
            git(&folder, &["rev-parse", "HEAD"]),
            fs::read_to_string(folder.join("new")).unwrap(),
        ]
    }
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
    assert_eq!(ended[0]["did"]["kind"], "in-a-terminal", "{ended}");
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
    fs::write(desk.ran_in.join("account-gone"), "").unwrap();
    assert_eq!(refused(&desk, 41), "ended-session-account-gone");
    fs::remove_file(desk.ran_in.join("account-gone")).unwrap();
    for name in ["a", "b"] {
        git(&desk.ran_in, &["commit", "-qm", name, "--allow-empty"]);
    }
    git(&desk.ran_in, &["bisect", "start", "HEAD", "HEAD~2"]);
    assert_eq!(refused(&desk, 41), "ended-session-unfinished");
    desk.ran_in = desk.root.join("gone");
    assert_eq!(refused(&desk, 41), "ended-session-worktree-gone");
    assert_eq!(desk.work.list().unwrap().len(), 0);
}

#[test]
fn a_worktree_without_a_branch_gets_one_and_keeps_every_file() {
    let desk = Desk::new();
    let shop = desk.root.join("shop");
    git(&desk.ran_in, &["checkout", "-q", "--detach"]);
    // The name of its folder, which is free only behind a number.
    git(&shop, &["branch", "not-granted"]);
    let files = with_uncommitted_files(&desk.ran_in);
    let before = files();
    let (acts, task) = (desk.acts(), Uuid::new_v4());
    let offer = acts.offer(GO_ON, &desk.asked(41, task)).unwrap();
    assert_eq!(git(&desk.ran_in, &["branch", "--show-current"]), "");
    let ended = acts.pressed(&offer).unwrap();
    assert_eq!(ended[0]["did"]["kind"], "in-a-terminal", "{ended}");
    assert_eq!(files(), before);
    let branch = git(&desk.ran_in, &["branch", "--show-current"]);
    assert_eq!(branch, "not-granted-2");
    let row = desk.work.list().unwrap().pop().unwrap();
    assert_eq!((row.id, row.branch), (task, branch));
}

#[test]
fn a_press_that_opens_nothing_leaves_no_branch() {
    let desk = Desk::new();
    git(&desk.ran_in, &["checkout", "-q", "--detach"]);
    let branches = || git(&desk.ran_in, &["branch", "--format=%(refname)"]);
    let before = branches();
    let acts = desk.acts();
    let offer = acts.offer(GO_ON, &desk.asked(41, Uuid::new_v4())).unwrap();
    desk.work.stop();
    let ended = acts.pressed(&offer).unwrap();
    assert!(ended[0]["failure"]["code"].is_string(), "{ended}");
    assert_eq!(branches(), before);
}

#[test]
fn one_of_the_project_s_own_folder_opens_in_a_terminal_there_and_not_twice() {
    let mut desk = Desk::new();
    desk.ran_in = desk.root.join("shop");
    let files = with_uncommitted_files(&desk.ran_in);
    let before = files();
    let acts = desk.acts();
    let press = || {
        let offer = acts.offer(GO_ON, &desk.asked(41, Uuid::new_v4())).unwrap();
        acts.pressed(&offer).unwrap()
    };
    let ended = press();
    let did = &ended[0]["did"];
    assert_eq!(did["kind"], "in-own-folder", "{ended}");
    assert_eq!(did["folder"], desk.ran_in.to_str().unwrap());
    let own = desk.work.project_folder(&desk.ran_in).unwrap();
    assert_eq!(own.terminals[0].id, did["terminal"].as_str().unwrap());
    let calls = || fs::read_to_string(desk.root.join("home/calls")).unwrap_or_default();
    let until = Instant::now() + Duration::from_secs(20);
    while calls().is_empty() {
        assert!(Instant::now() < until, "Claude Code opens");
        sleep(Duration::from_millis(20));
    }
    assert_eq!(calls(), format!("--resume {}\n", desk.conversation));
    assert!(desk.work.list().unwrap().is_empty(), "it is no task");
    assert_eq!(files(), before);
    let again = press();
    assert_eq!(again[0]["failure"]["code"], "ended-session-runs", "{again}");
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
fn a_session_of_a_home_on_no_list_goes_on_in_that_home() {
    let mut desk = Desk::new();
    desk.ran_with = desk.root.join("profile/home");
    fs::create_dir_all(&desk.ran_with).unwrap();
    fs::write(desk.ran_with.join(".claude.json"), "{}").unwrap();
    let acts = desk.acts();
    let press = || {
        let offer = acts.offer(GO_ON, &desk.asked(41, Uuid::new_v4())).unwrap();
        acts.pressed(&offer).unwrap()
    };
    // Without an address nothing would tell another person who signs in there later.
    let signed_in = |address: Value| {
        let home = desk.ran_with.to_str().unwrap();
        let told = json!({ "loggedIn": true, "authMethod": "claude.ai", "email": address, "configDirectory": home });
        fs::write(desk.root.join("home/who"), told.to_string()).unwrap();
    };
    signed_in(Value::Null);
    let refused = press();
    let why = &refused[0]["failure"]["code"];
    assert_eq!(why, "ended-session-sign-in-not-told", "{refused}");
    signed_in("sam@x".into());
    let ended = press();
    assert_eq!(ended[0]["did"]["kind"], "in-a-terminal", "{ended}");
    let calls = || fs::read_to_string(desk.root.join("home/calls")).unwrap_or_default();
    let until = Instant::now() + Duration::from_secs(20);
    while calls().is_empty() {
        assert!(Instant::now() < until, "Claude Code opens");
        sleep(Duration::from_millis(20));
    }
    assert!(calls().contains(&desk.conversation.to_string()));
    let homes = fs::read_to_string(desk.root.join("home/homes")).unwrap();
    let told = format!("CLAUDE_CONFIG_DIR={}", desk.ran_with.display());
    assert_eq!(homes.trim_end(), told);
    let account = desk.work.list().unwrap().remove(0).account.unwrap();
    assert_eq!(account.name, "sam@x", "its row names who is signed in");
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
