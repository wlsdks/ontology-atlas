//! The conversation of a session that ended in another app, gone on with as the page asks for it.

use std::fs;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use act_door::{CatalogueBuilder, Door, Turns};
use agent_accounts::{AccountId, Accounts};
use serde_json::{Value, json};
use session_reading::agent_sessions::{EndedSession, NotEnded};
use started_work::StartedWork;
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

/// A repository `shop` with a worktree `beside`, where a session of another app ran.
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
        fs::write(&agent, "#!/bin/sh\necho \"$*\" >> \"$HOME/calls\"\nread -r typed\n").unwrap();
        fs::set_permissions(&agent, fs::Permissions::from_mode(0o755)).unwrap();
        fs::write(root.join("home/.zshrc"), "PATH=$HOME/bin:/usr/bin:/bin\n").unwrap();
        let (shop, beside) = (root.join("shop"), root.join("beside"));
        test_git_settings::repository(&shop, &test_git_settings::TESTER);
        git(&shop, &["commit", "-qm", "one", "--allow-empty"]);
        let there = beside.to_str().unwrap();
        git(&shop, &["worktree", "add", "-qb", "fix/login", there]);
        let host = Terminals::for_account("tester", &root.join("home"), Path::new("/bin/zsh"));
        let settings = started_work::Settings {
            is_granted: |folder| !folder.ends_with("not-granted"),
            environment: || std::env::vars_os().collect(),
            ..crate::STARTED_WORK
        };
        let work = StartedWork::new(settings, host, Accounts::default(), SignIns::default());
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
        let ended_of = move |pid| match pid {
            STILL_RUNS => Err(NotEnded::Runs),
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

fn asked(pid: u32, task: Uuid) -> Value {
    json!({ "pid": pid, "task": task, "cols": 80, "rows": 24 })
}

pub(crate) fn go_on_scene(door: Door) -> Scene {
    let desk = Desk::new();
    let line = format!("records/{}.json", desk.conversation);
    Scene {
        catalogue: desk.catalogue(door),
        input: asked(41, Uuid::new_v4()),
        flips: desk.root.join(&line),
        keeps: Box::new(desk),
    }
}

#[test]
fn a_press_opens_the_same_conversation_in_a_task_of_that_worktree() {
    let (desk, task) = (Desk::new(), Uuid::new_v4());
    let acts = desk.acts();
    let offer = acts.offer(GO_ON, &asked(41, task)).unwrap();
    let told = offer.to_string();
    let conversation = desk.conversation.to_string();
    assert!(!told.contains(&conversation), "the page hears no id: {told}");
    let ended = acts.pressed(&offer).unwrap();
    assert_eq!(ended[0]["did"], "in-a-terminal", "{ended}");
    let rows = desk.work.list().unwrap();
    assert_eq!(rows.len(), 1);
    assert_eq!((rows[0].id, &rows[0].folder), (task, &desk.ran_in));

    let again = acts.offer(GO_ON, &asked(41, Uuid::new_v4())).unwrap();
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
        let offer = desk.acts().offer(GO_ON, &asked(pid, Uuid::new_v4()));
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
