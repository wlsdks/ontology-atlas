//! What agents of tasks changed, listed and taken back as the page asks for it.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use act_door::{CatalogueBuilder, Dispatched, Door, Turns};
use agent_accounts::Accounts;
use agent_steps::{CallWrites, Limits, Settings, StepDesk, WatchedTalk};
use serde_json::{Value, json};
use started_work::StartedWork;
use terminal_host::{SignIns, Terminals};
use test_acts::Acts;
use tokio::runtime::Builder;
use uuid::Uuid;
use work_tickets::{AskedIs, NewTicket, Plan, Taker, TicketStore, WrittenBy};

use super::super::register;
use crate::act_crash_tests::Scene;
use crate::compositions::agent_changes::reads::Reads;
use crate::test_folder::TestFolder;
use crate::transports::page::tests::MINT;

const TAKE_BACK: &str = "agent_changes_take_back";
const NOTE: &str = "one\ntwo\nthree\nfour\nfive\nsix\nseven\n";

/// A repository `shop` with a worktree `fixes` of its own branch.
struct Desk {
    root: TestFolder,
    work: StartedWork,
    steps: Arc<StepDesk>,
}

impl Desk {
    fn new() -> Self {
        let root = TestFolder::canonical("agent-changes");
        fs::create_dir(root.join("home")).unwrap();
        let shop = root.join("shop");
        test_git_settings::repository(&shop, &test_git_settings::TESTER);
        fs::write(shop.join("note.md"), NOTE).unwrap();
        git(&shop, &["add", "."]);
        git(&shop, &["commit", "-qm", "one"]);
        git(&shop, &["worktree", "add", "-q", "-b", "fixes", "../fixes"]);
        let host = Terminals::for_account("tester", &root.join("home"), Path::new("/bin/sh"));
        let environment = || std::env::vars_os().collect();
        let settings = started_work::Settings {
            is_granted: |folder| !folder.ends_with("not-granted"),
            environment,
            ..crate::STARTED_WORK
        };
        let work = StartedWork::new(settings, host, Accounts::default(), SignIns::default());
        let steps = Arc::new(StepDesk::new(Settings {
            folder: root.join("agent-steps"),
            indexes: root.join("indexes"),
            environment,
            is_withheld: crate::is_withheld,
            limits: Limits::default(),
        }));
        Self { root, work, steps }
    }

    fn at(&self, name: &str) -> PathBuf {
        self.root.join(name)
    }

    fn agent(&self, folder: &str) -> WatchedTalk {
        self.steps
            .watches(Uuid::new_v4(), "claude", &self.at(folder))
    }

    /// One command of a new request, which leaves `text` in `name`.
    fn writes(&self, talk: &mut WatchedTalk, name: &str, text: &str) -> String {
        let request = talk.asked(1_000);
        talk.before("call", &CallWrites::Anything);
        fs::write(self.root.join(name), text).unwrap();
        talk.ended("call");
        request.to_string()
    }

    fn catalogue(&self, door: Door) -> CatalogueBuilder {
        let mut catalogue = CatalogueBuilder::with_door(door);
        let reads = Reads::of(self.work.clone(), Some(Arc::clone(&self.steps)));
        register(&mut catalogue, &reads);
        catalogue
    }

    fn door(&self) -> Door {
        Door::with_log_in(self.root.join("log"), Turns::shared_with_nobody())
    }

    fn acts(&self) -> Acts {
        let catalogue = self.catalogue(self.door());
        Acts::of(catalogue, Builder::new_multi_thread(), || MINT.caller())
    }

    fn fetched(&self, name: &str, input: &Value) -> Result<Value, &'static str> {
        let catalogue = self.catalogue(self.door()).build().unwrap();
        let read = catalogue.dispatch(&MINT.caller(), name, input);
        let Ok(Dispatched::Pending(read)) = read else {
            panic!("it is a fetch");
        };
        let answer = tauri::async_runtime::block_on(read.run());
        let answer = answer.map_err(|failure| failure.code())?;
        Ok(serde_json::from_str(&answer.into_string()).unwrap())
    }

    fn listed(&self) -> Value {
        let input = json!({ "repositoryPath": self.at("shop") });
        self.fetched("agent_changes", &input).unwrap()
    }

    fn asked(&self, picked: &[&str], place: &str) -> Value {
        json!({ "repositoryPath": self.at("shop"), "picked": picked, "place": place })
    }

    fn text(&self, name: &str) -> String {
        fs::read_to_string(self.root.join(name)).unwrap()
    }
}

fn git(folder: &Path, args: &[&str]) -> String {
    let ended = std::process::Command::new("git")
        .args(args)
        .current_dir(folder)
        .output()
        .unwrap();
    assert!(ended.status.success(), "git {args:?}");
    String::from_utf8_lossy(&ended.stdout).into_owned()
}

pub(crate) fn take_back_scene(door: Door) -> Scene {
    let desk = Desk::new();
    let request = desk.writes(&mut desk.agent("fixes"), "fixes/new.md", "new\n");
    Scene {
        catalogue: desk.catalogue(door),
        input: desk.asked(&[&request], "where-it-worked"),
        flips: desk.at("fixes/new.md"),
        keeps: Box::new(desk),
    }
}

#[test]
fn each_request_is_listed_with_its_files_and_its_ticket() {
    let desk = Desk::new();
    let store = TicketStore::of(&desk.at("shop")).unwrap();
    let new = NewTicket {
        written_by: WrittenBy::Agent,
        asked: "Say it in the second line".into(),
        asked_is: AskedIs::MySummary,
        title: None,
        plan: Plan::default(),
        taker: Some(Taker {
            began: None,
            agent: Some("claude-code".into()),
            place: store.place_of(&desk.at("fixes")).unwrap(),
        }),
    };
    store.begin(&new).unwrap();
    let mut agent = desk.agent("fixes");
    let first = desk.writes(&mut agent, "fixes/note.md", &NOTE.replace("two", "2"));
    let second = desk.writes(&mut agent, "fixes/new.md", "new\n");

    let listed = desk.listed();
    let requests = listed["requests"].as_array().unwrap();
    let ids: Vec<_> = requests.iter().map(|one| &one["id"]).collect();
    assert_eq!(ids, [&json!(second), &json!(first)], "the newest first");
    let request = &requests[1];
    assert_eq!(request["agent"], "claude");
    assert_eq!(request["branch"], "fixes");
    assert_eq!(request["folder"], json!(desk.at("fixes")));
    assert_eq!(
        request["ticket"],
        json!({ "number": "T-1", "title": "Say it in the second line" })
    );
    assert_eq!(
        request["files"],
        json!([{ "path": "note.md", "how": "changed", "isTakenBack": false, "isKept": true }])
    );
    assert_eq!(requests[0]["files"][0]["how"], "added");

    let input = json!({ "repositoryPath": desk.at("shop"), "request": first, "path": "note.md" });
    let file = desk.fetched("agent_changes_file", &input).unwrap();
    assert_eq!(file["shows"]["added"], 1, "{file}");
    assert_eq!(file["shows"]["removed"], 1, "{file}");
}

#[test]
fn one_request_goes_and_comes_back_and_the_person_s_lines_stay() {
    let desk = Desk::new();
    let acts = desk.acts();
    let request = desk.writes(
        &mut desk.agent("fixes"),
        "fixes/note.md",
        &NOTE.replace("two", "2"),
    );
    let mine = desk.text("fixes/note.md").replace("seven", "mine");
    fs::write(desk.at("fixes/note.md"), &mine).unwrap();

    let offer = acts
        .offer(TAKE_BACK, &desk.asked(&[&request], "where-it-worked"))
        .unwrap();
    let folder = &offer["shown"]["folders"][0];
    assert_eq!(folder["folder"], json!(desk.at("fixes")), "{offer}");
    assert_eq!(folder["isHere"], false);
    let becomes = &folder["files"][0]["becomes"];
    assert_eq!(becomes["kind"], "taken-back");
    assert_eq!(becomes["shows"]["added"], 1, "{offer}");
    let ended = acts.pressed(&offer).unwrap();
    assert_eq!(ended[0]["did"]["files"], 1, "{ended}");
    assert_eq!(
        desk.text("fixes/note.md"),
        NOTE.replace("seven", "mine"),
        "the agent's line alone went"
    );
    let listed = desk.listed();
    assert_eq!(listed["requests"][0]["files"][0]["isTakenBack"], true);
    let once = &listed["takenBack"][0];
    assert_eq!(once["id"], ended[0]["did"]["id"]);
    assert_eq!(once["requests"], json!([request]));
    assert_eq!(once["bringsBack"], false);

    let id = once["id"].as_str().unwrap();
    let offer = acts
        .offer(TAKE_BACK, &desk.asked(&[id], "where-it-worked"))
        .unwrap();
    acts.pressed(&offer).unwrap();
    assert_eq!(desk.text("fixes/note.md"), mine);
    let listed = desk.listed();
    assert_eq!(listed["requests"][0]["files"][0]["isTakenBack"], false);
    assert_eq!(listed["takenBack"][0]["bringsBack"], true);
    assert_eq!(listed["takenBack"][1]["isTakenBack"], true);
}

#[test]
fn a_file_changed_again_since_stays_and_says_by_which_request() {
    let desk = Desk::new();
    let mut agent = desk.agent("fixes");
    let first = desk.writes(&mut agent, "fixes/note.md", &NOTE.replace("two", "2"));
    let later = desk.writes(&mut agent, "fixes/note.md", &NOTE.replace("two", "II"));
    let offer = desk
        .acts()
        .offer(TAKE_BACK, &desk.asked(&[&first], "where-it-worked"))
        .unwrap();
    assert_eq!(
        offer["shown"]["folders"][0]["files"],
        json!([{
            "path": "note.md",
            "becomes": { "kind": "stays", "why": { "kind": "changed-since", "by": [later] } },
        }])
    );
}

#[test]
fn a_file_that_two_tasks_left_with_one_text_says_who_else_did() {
    let desk = Desk::new();
    let first = desk.writes(&mut desk.agent("fixes"), "fixes/new.md", "new\n");
    let second = desk.writes(&mut desk.agent("shop"), "shop/new.md", "new\n");
    let offer = desk
        .acts()
        .offer(TAKE_BACK, &desk.asked(&[&first], "where-it-worked"))
        .unwrap();
    assert_eq!(
        offer["shown"]["folders"][0]["files"],
        json!([{
            "path": "new.md",
            "becomes": { "kind": "stays", "why": { "kind": "also-written", "by": [second] } },
        }])
    );
    let listed = desk.listed();
    let left_out = &listed["requests"][0]["notToldApart"];
    assert_eq!(
        left_out["alsoWritten"],
        json!([{ "path": "new.md", "by": [first] }])
    );
    assert_eq!(left_out["unsure"], json!([]), "it is named once");
}

#[test]
fn work_that_came_in_is_taken_back_here_once_its_folder_is_gone() {
    let desk = Desk::new();
    let acts = desk.acts();
    let mut agent = desk.agent("fixes");
    let request = desk.writes(&mut agent, "fixes/note.md", &NOTE.replace("two", "2"));
    drop(agent);
    git(&desk.at("fixes"), &["commit", "-qam", "two"]);
    let shop = desk.at("shop");
    git(&shop, &["merge", "-q", "--squash", "fixes"]);
    git(&shop, &["commit", "-qm", "in"]);
    git(&shop, &["worktree", "remove", "../fixes"]);
    assert_eq!(desk.listed()["requests"][0]["folder"], Value::Null);
    let offer = acts
        .offer(TAKE_BACK, &desk.asked(&[&request], "where-it-worked"))
        .unwrap();
    assert_eq!(offer["shown"]["folders"][0]["isHere"], true, "{offer}");
    acts.pressed(&offer).unwrap();
    assert_eq!(desk.text("shop/note.md"), NOTE);
}

#[test]
fn agent_changes_take_back_changes_nothing_that_changed_since_the_offer() {
    let desk = Desk::new();
    let acts = desk.acts();
    let request = desk.writes(
        &mut desk.agent("fixes"),
        "fixes/note.md",
        &NOTE.replace("two", "2"),
    );
    let offer = acts
        .offer(TAKE_BACK, &desk.asked(&[&request], "where-it-worked"))
        .unwrap();
    let later = NOTE.replace("two", "2").replace("six", "6");
    fs::write(desk.at("fixes/note.md"), &later).unwrap();
    let told = acts.pressed(&offer);
    assert!(!format!("{told:?}").contains("\"done\""), "{told:?}");
    assert_eq!(desk.text("fixes/note.md"), later);
}

#[test]
fn an_agent_at_work_and_a_name_nobody_knows_are_refused() {
    let desk = Desk::new();
    let acts = desk.acts();
    let mut agent = desk.agent("fixes");
    let request = desk.writes(&mut agent, "fixes/new.md", "new\n");
    agent.before("runs", &CallWrites::Anything);
    let offer = acts
        .offer(TAKE_BACK, &desk.asked(&[&request], "where-it-worked"))
        .unwrap();
    let ended = acts.pressed(&offer).unwrap();
    assert_eq!(ended[0]["kind"], "not-done", "{ended}");
    assert_eq!(ended[0]["failure"]["code"], "agent-changes-agent-works");
    assert!(desk.at("fixes/new.md").exists());
    let nobody = Uuid::new_v4().to_string();
    let offer = acts.offer(TAKE_BACK, &desk.asked(&[&nobody], "here"));
    assert_eq!(offer, Err("agent-changes-not-kept"));
    let elsewhere = json!({ "repositoryPath": desk.at("not-granted") });
    let read = desk.fetched("agent_changes", &elsewhere);
    assert_eq!(read, Err("agent-changes-not-granted"));
}

#[test]
fn what_is_kept_of_a_repository_goes_with_it() {
    let desk = Desk::new();
    desk.writes(&mut desk.agent("fixes"), "fixes/new.md", "new\n");
    desk.steps.forget(&desk.at("shop"), &|_| false).unwrap();
    assert_eq!(fs::read_dir(desk.at("agent-steps")).unwrap().count(), 0);
    assert_eq!(desk.listed()["requests"], json!([]));
    desk.writes(&mut desk.agent("fixes"), "fixes/new.md", "newer\n");
    assert_eq!(desk.listed()["requests"].as_array().unwrap().len(), 1);
    desk.steps.forget_all().unwrap();
    assert_eq!(desk.listed()["requests"], json!([]));
}
