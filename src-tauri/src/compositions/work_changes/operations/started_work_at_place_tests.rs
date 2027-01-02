//! Both questions about a place before a task begins there, against real worktrees and a played map.

#![expect(
    clippy::unwrap_used,
    clippy::needless_pass_by_value,
    reason = "a test fails by panicking and gives its question away"
)]

use std::fs;
use std::path::Path;
use std::process::Command;
use std::sync::Arc;

use agent_accounts::Accounts;
use atlas_contract::{Budget, Fetch, Fetches};
use folder_answers::evidence::{Belonging, Placing};
use serde_json::{Value, json};
use started_work::{BaseLine, OwnStatusLine, Settings, StartedWork};
use terminal_host::{SignIns, Terminals};

use super::StartedWorkAtPlace;
use crate::compositions::work_changes::operations::started_work_places::StartedWorkPlaces;
use crate::compositions::work_changes::reads::Reads;
use crate::open_vault::FilesAndCode;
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

const PAY: &str = "capabilities/pay";
const CITED: [&str; 2] = ["src/pay/till.ts", "docs/pay.md"];

/// A map of `shop` whose one concept with code cites two files; one beside them only lies near it.
fn belongings(top: &Path, names: &[String]) -> Belonging {
    let has = |cited: &str| names.iter().any(|name| name.ends_with(cited));
    let is_cited = CITED.iter().any(|cited| has(cited));
    let is_near = !is_cited && names.iter().any(|name| name.contains("pay"));
    assert!(names.iter().all(|name| Path::new(name).starts_with(top)));
    let pay = |is: bool| is.then(|| PAY.to_string()).into_iter().collect();
    Belonging {
        place: Placing::Nowhere,
        lies_in: pay(is_cited),
        lies_near: pay(is_near),
    }
}

struct Desk {
    root: TestFolder,
    reads: Reads,
}

impl Desk {
    fn new() -> Self {
        let root = TestFolder::plain("work-at-place");
        let home = root.join("home");
        let kept = home.join("started-work");
        fs::create_dir_all(&kept).unwrap();
        let shop = root.join("shop");
        test_git_settings::repository(&shop, &test_git_settings::TESTER);
        write(&shop, "src/pay/till.ts");
        write(&shop, "docs/pay.md");
        git(&shop, &["add", "-A"]);
        git(&shop, &["commit", "-qm", "one"]);
        for (at, branch) in ["one", "two"].iter().enumerate() {
            let folder = root.join(branch);
            let place = folder.to_str().unwrap();
            git(&shop, &["worktree", "add", "-q", "-b", branch, place]);
            let line = json!({
                "format": 1, "repository": shop, "worktree": folder, "branch": branch,
                "work": branch, "tool": "claude", "conversations": [id(at)], "startedAt": at,
            });
            fs::write(kept.join(format!("{}.json", id(at))), line.to_string()).unwrap();
        }
        let host = Terminals::for_account("tester", &home, Path::new("/bin/sh"));
        let work = StartedWork::new(SETTINGS, host, Accounts::default(), SignIns::default());
        work.keep_in(&kept);
        let top = confined_files::real_path(&shop).unwrap();
        let reads = Reads::of(
            work,
            Arc::new(|_, _| None),
            Arc::new(move |map, files, concepts| {
                (map.revision == 3).then(|| FilesAndCode {
                    files: files.iter().map(|names| belongings(&top, names)).collect(),
                    code_of: concepts
                        .iter()
                        .filter(|slug| *slug == PAY)
                        .map(|slug| (slug.clone(), CITED.map(|cited| top.join(cited)).into()))
                        .collect(),
                    ..FilesAndCode::default()
                })
            }),
            crate::WHAT_IS_SECRET,
            crate::is_picture,
            SETTINGS.environment,
        );
        Self { root, reads }
    }

    fn ask<F>(&self, folder: &str, revision: u32, asked: (&str, Value)) -> Value
    where
        F: Fetch,
        Reads: Fetches<F>,
        F::Input: serde::de::DeserializeOwned,
        F::Output: serde::Serialize,
        F::Failure: std::fmt::Debug,
    {
        let input = json!({
            "repositoryPath": self.root.join(folder),
            "map": { "openId": 1, "revision": revision, "look": 0 },
            asked.0: asked.1,
        });
        let input = serde_json::from_value(input).unwrap();
        let answer = self.reads.fetch(input, &Budget::of(F::DEADLINE));
        serde_json::to_value(answer.unwrap()).unwrap()
    }

    fn at(&self, concept: &str) -> Value {
        self.ask::<StartedWorkAtPlace>("shop", 3, ("concept", json!(concept)))
    }
}

fn id(at: usize) -> String {
    format!("00000000-0000-4000-8000-00000000000{at}")
}

fn write(folder: &Path, name: &str) {
    let file = folder.join(name);
    fs::create_dir_all(file.parent().unwrap()).unwrap();
    let before = fs::read_to_string(&file).unwrap_or_default();
    fs::write(file, before + "one\n").unwrap();
}

fn git(folder: &Path, args: &[&str]) {
    let ended = Command::new("git").args(args).current_dir(folder).status();
    assert!(ended.unwrap().success(), "git {args:?}");
}

#[test]
fn a_place_tells_who_changes_it_before_another_task_begins() {
    let desk = Desk::new();
    let read = |tasks: Value| json!({ "kind": "read", "folder": "src/pay", "now": { "tasks": tasks, "untold": 0 } });
    assert_eq!(desk.at(PAY), read(json!([])));
    write(&desk.root.join("one"), "docs/pay.md");
    write(&desk.root.join("two"), "docs/pay.md");
    write(&desk.root.join("two"), "src/pay/beside.ts");
    // Near the concept's code and outside the folder that is shown: a likeness alone is not told.
    write(&desk.root.join("one"), "lib/pay-too.ts");
    let both = json!([{ "task": id(1), "files": 2 }, { "task": id(0), "files": 1 }]);
    assert_eq!(desk.at(PAY), read(both));
}

#[test]
fn what_cannot_be_told_of_a_place_is_never_that_nobody_is_there() {
    let desk = Desk::new();
    assert_eq!(
        desk.at("capabilities/gone"),
        json!({ "kind": "no-such-place" })
    );
    let at = |folder, revision| {
        desk.ask::<StartedWorkAtPlace>(folder, revision, ("concept", json!(PAY)))
    };
    assert_eq!(at("shop", 2), json!({ "kind": "map-moved" }));
    fs::create_dir(desk.root.join("not-granted")).unwrap();
    let refused = json!({ "kind": "unread", "why": "not-granted" });
    assert_eq!(at("not-granted", 3), refused);
}

#[test]
fn only_concepts_with_code_here_can_be_chosen() {
    let desk = Desk::new();
    let ask = |folder, revision| {
        let concepts = json!(["capabilities/idea", PAY]);
        desk.ask::<StartedWorkPlaces>(folder, revision, ("concepts", concepts))
    };
    let pay = json!([{ "slug": PAY, "folder": "src/pay" }]);
    assert_eq!(ask("shop", 3), json!({ "kind": "read", "places": pay }));
    assert_eq!(ask("shop", 2), json!({ "kind": "map-moved" }));
    assert_eq!(
        ask("home", 3),
        json!({ "kind": "unread", "why": "no-repository" })
    );
}
