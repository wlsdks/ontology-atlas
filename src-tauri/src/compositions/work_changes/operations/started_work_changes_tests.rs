use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Arc;

use agent_accounts::Accounts;
use atlas_contract::{Budget, Fetch, Fetches};
#[cfg(unix)]
use folder_answers::evidence::Placing;
use serde_json::{Value, json};
use started_work::{BaseLine, OwnStatusLine, Settings, StartedWork};
use terminal_host::{SignIns, Terminals};

use super::{StartedWorkChanges, StartedWorkChangesInput};
use crate::compositions::work_changes::reads::{FindPlaces, Reads};
use crate::test_folder::TestFolder;

const SETTINGS: Settings = Settings {
    program: &agent_programs::ClaudeCode,
    others: &[&agent_programs::Codex],
    other_agents: &agent_programs::PLAIN_AGENTS,
    is_granted: |folder| !folder.ends_with("not-granted"),
    environment: || std::env::vars_os().collect(),
    base_line: |_| {
        Some(BaseLine {
            branch: "main".into(),
            reference: "refs/heads/main".into(),
        })
    },
    have_begun: |_, _| Vec::new(),
    holds_conversation: |_, _, _| false,
    own_status_line: |_, _| OwnStatusLine::None,
    denied_reads: |_, _| Ok(Vec::new()),
};

/// A repository `shop` and what an earlier Atlas kept of two tasks started in it.
struct Desk {
    root: TestFolder,
    reads: Reads,
}

impl Desk {
    fn new(places: Arc<FindPlaces>) -> Self {
        let root = TestFolder::plain("work-changes");
        let home = root.join("home");
        let kept = home.join("started-work");
        fs::create_dir_all(&kept).unwrap();
        let shop = root.join("shop");
        test_git_settings::repository(&shop, &test_git_settings::TESTER);
        fs::create_dir(shop.join("src")).unwrap();
        for name in ["src/pay.ts", "src/card.ts"] {
            fs::write(shop.join(name), "one\n").unwrap();
        }
        git(&shop, &["add", "-A"]);
        git(&shop, &["commit", "-qm", "one"]);
        let keeps = |branch: &str, at: u8| {
            let folder = root.join(branch);
            git(
                &shop,
                &[
                    "worktree",
                    "add",
                    "-q",
                    "-b",
                    branch,
                    folder.to_str().unwrap(),
                ],
            );
            let line = json!({
                "format": 1, "repository": shop, "worktree": folder, "branch": branch,
                "work": branch, "tool": "claude", "conversations": [id(at)], "startedAt": at,
            });
            fs::write(kept.join(format!("{}.json", id(at))), line.to_string()).unwrap();
        };
        keeps("pays", 1);
        keeps("cards", 2);
        let host = Terminals::for_account("tester", &home, Path::new("/bin/sh"));
        let work = StartedWork::new(SETTINGS, host, Accounts::default(), SignIns::default());
        work.keep_in(&kept);
        let reads = Reads::of(
            work,
            places,
            Arc::new(|_, _, _| None),
            crate::WHAT_IS_SECRET,
            crate::is_picture,
            SETTINGS.environment,
        );
        Self { root, reads }
    }

    fn told(&self, folder: &str, map: &Value) -> Value {
        let asked = json!({ "repositoryPath": self.at(folder), "map": map });
        let input: StartedWorkChangesInput = serde_json::from_value(asked).unwrap();
        let budget = Budget::of(StartedWorkChanges::DEADLINE);
        let answer = Fetches::<StartedWorkChanges>::fetch(&self.reads, input, &budget);
        serde_json::to_value(answer.unwrap_or_else(|_| panic!("it was late"))).unwrap()
    }

    fn at(&self, name: &str) -> PathBuf {
        self.root.join(name)
    }
}

fn id(task: u8) -> String {
    format!("00000000-0000-4000-8000-00000000000{task}")
}

fn git(folder: &Path, args: &[&str]) {
    let ended = Command::new("git").args(args).current_dir(folder).status();
    assert!(ended.unwrap().success(), "git {args:?}");
}

#[cfg(unix)]
#[test]
fn started_work_changes_joins_each_task_with_the_part_of_the_map_it_changes() {
    let of_the_map: Arc<FindPlaces> = Arc::new(|map, files| {
        let place = |names: &Vec<String>| {
            assert!(names[0].contains("/shop/src/"), "{names:?}");
            Placing::Concept {
                concept: "capability:pay".into(),
                note: "capabilities/pay".into(),
            }
        };
        (map.revision == 3).then(|| files.iter().map(place).collect())
    });
    let desk = Desk::new(of_the_map);
    fs::write(desk.at("pays/src/pay.ts"), "one\ntwo\n").unwrap();
    fs::write(desk.at("cards/src/card.ts"), "").unwrap();

    let held = json!({ "openId": 1, "revision": 3, "look": 0 });
    let mut told = desk.told("shop", &held);
    assert_eq!(
        (&told["kind"], &told["map"]),
        (&json!("read"), &json!("read"))
    );
    let pays = &mut told["tasks"][0];
    let changed_at = pays["read"]["files"][0]["changedAt"].take();
    assert!(changed_at.is_string(), "{changed_at}");
    let since = pays["read"]["since"].take();
    assert!(since.is_string(), "{since}");
    assert_eq!(
        *pays,
        json!({
            "task": id(1),
            "read": {
                "kind": "read",
                "landed": "not-seen",
                "uncommitted": 1,
                "since": null,
                "total": { "files": 1, "added": 1, "removed": 0, "extent": "whole" },
                "files": [{
                    "path": "src/pay.ts",
                    "how": { "kind": "edited" },
                    "lines": { "kind": "counted", "added": 1, "removed": 0 },
                    "kind": "code",
                    "changedAt": null,
                    "place": 0,
                }],
                "places": [{
                    "of": { "kind": "concept", "concept": "capability:pay", "note": "capabilities/pay" },
                    "sharedWith": [{ "task": id(2), "shares": { "kind": "part" } }],
                }],
            },
        })
    );

    // Without the map, or with one the window no longer holds, two files in `src` share nothing.
    let moved_on = json!({ "openId": 1, "revision": 4, "look": 0 });
    for (map, says) in [(json!(null), "not-asked"), (moved_on, "unread")] {
        let told = desk.told("shop", &map);
        assert_eq!(told["map"], says);
        let place = json!({ "of": { "kind": "folder", "folder": "src" }, "sharedWith": [] });
        assert_eq!(told["tasks"][0]["read"]["places"], json!([place]));
    }
}

#[test]
fn started_work_changes_says_why_it_read_nothing() {
    let desk = Desk::new(Arc::new(|_, _| None));
    fs::create_dir(desk.at("not-granted")).unwrap();
    let why = |folder| desk.told(folder, &json!(null));
    let unread = |why: &str| json!({ "kind": "unread", "why": why });
    assert_eq!(why("not-granted"), unread("not-granted"));
    assert_eq!(why("home"), unread("no-repository"));
}
