#![expect(
    clippy::unwrap_used,
    clippy::indexing_slicing,
    reason = "a test fails by panicking"
)]

use std::fs;
use std::path::PathBuf;
use std::sync::Arc;

use atlas_contract::{Budget, Fetches};
use serde_json::{Value, json};
use turn_engine::{LineBody, TalkStanding, TalkView};
use uuid::Uuid;

use super::kept_talks::folder_of_lines;
use super::operations::{PanelTalk, PanelTalks};
use super::panels::{LinesFor, RunKind};
use super::tests::act;
use super::tests::panel::PanelDesk;

impl PanelDesk {
    fn of(&self, fix: Option<&str>) -> Value {
        json!({ "folder": self.vault(), "fix": fix })
    }

    fn list(&self, of: &Value) -> Vec<Value> {
        let of = serde_json::from_value(of.clone()).unwrap();
        let budget = Budget::of(std::time::Duration::from_secs(5));
        let told = Fetches::<PanelTalks>::fetch(&self.reads, of, &budget).unwrap();
        let told = serde_json::to_value(told).unwrap();
        assert_eq!(told["unreadable"], 0);
        told["talks"].as_array().unwrap().clone()
    }

    fn shows(&self, of: &Value, id: &Value) -> Option<Value> {
        let input = serde_json::from_value(json!({ "of": of, "id": id })).unwrap();
        let budget = Budget::of(std::time::Duration::from_secs(5));
        let told = Fetches::<PanelTalk>::fetch(&self.reads, input, &budget).ok()?;
        Some(serde_json::to_value(told).unwrap()["terminal"].clone())
    }

    /// Opened, answered, and at rest long enough for its line to stand.
    fn said(&self, asked: &Value) -> Value {
        let terminal = self.opens(asked).unwrap()["terminal"].clone();
        self.waits("an answer", &terminal, |view| {
            view.stands == TalkStanding::Answered
        });
        terminal
    }

    fn kept_file(&self) -> PathBuf {
        let kept = self.vault().with_file_name("home/kept");
        let mut files = fs::read_dir(kept).unwrap();
        files.next().unwrap().unwrap().path()
    }

    fn is_empty_of_agents(&self) -> bool {
        self.host.list().unwrap().is_empty()
    }
}

fn words(view: &TalkView) -> Vec<String> {
    let lines = view.lines.iter().filter_map(|line| match &line.body {
        LineBody::Person { text, .. } | LineBody::Words { text, .. } => Some(text.clone()),
        _ => None,
    });
    lines.collect()
}

#[test]
fn a_conversation_is_found_again_after_atlas_was_closed_and_goes_on_with_its_words() {
    let mut desk = PanelDesk::new();
    let mut first = desk.new_talk();
    first["keepsAsking"] = json!(true);
    first["message"] = json!("Fix the login. My key is sk-ant-REDACTED");
    desk.said(&first);
    desk.starts_again();

    let of = desk.of(None);
    let listed = desk.list(&of);
    assert_eq!(listed.len(), 1);
    let one = &listed[0];
    assert_eq!(one["id"], first["id"]);
    assert_eq!(one["words"], "Fix the login");
    assert_eq!(one["keepsAsking"], true);
    assert_eq!(
        (&one["terminal"], &one["goesOn"]),
        (&Value::Null, &json!("may-go-on"))
    );

    let held = desk.shows(&of, &one["id"]).unwrap();
    assert_eq!(
        desk.shows(&of, &one["id"]),
        Some(held.clone()),
        "it is read once"
    );
    let before = desk.view(&held, words);
    assert_eq!(before.len(), 2);
    assert_eq!(before[1], "answer 0");
    assert!(desk.is_empty_of_agents(), "a look starts nothing");

    let now = desk.said(&desk.going_on(&first));
    let session = |run: usize, option: &str| {
        let args = desk.seen(run)["args"].as_array().unwrap().clone();
        let at = args.iter().position(|one| one == option).unwrap();
        args[at + 1].clone()
    };
    assert_eq!(session(1, "--resume"), session(0, "--session-id"));
    desk.waits("the second answer", &now, |view| words(view).len() == 4);
    let after = desk.view(&now, words);
    assert_eq!(after[..2], before);
    assert_eq!(after[2..], ["two", "answer 1"]);
    assert_eq!(desk.list(&of).len(), 1, "it is the same one");
}

#[test]
fn a_conversation_that_claude_code_has_no_more_says_so_and_does_not_go_on() {
    let mut desk = PanelDesk::new();
    let first = desk.new_talk();
    desk.said(&first);
    desk.starts_again();
    fs::remove_file(desk.kept_file()).unwrap();
    let of = desk.of(None);
    let listed = desk.list(&of);
    assert_eq!(
        (&listed[0]["words"], &listed[0]["goesOn"]),
        (&json!("one"), &json!("gone"))
    );
    let refused = desk.opens(&desk.going_on(&first));
    assert_eq!(refused, Err("talk-open-cannot-go-on".to_owned()));
    assert!(desk.is_empty_of_agents());
    let held = desk.shows(&of, &first["id"]).unwrap();
    assert!(desk.view(&held, |view| words(view).is_empty()
        && view.has_unheard_past));
}

#[test]
fn the_list_has_what_runs_now_under_its_terminal_and_the_job_of_each() {
    let desk = PanelDesk::new();
    let mut of_a_job = desk.new_talk();
    of_a_job["panel"] = json!({ "kind": "of-a-job", "job": "teach" });
    let terminal = desk.said(&of_a_job);
    let mut without_tools = desk.new_talk();
    without_tools["run"] = json!({ "kind": "without-tools" });
    desk.said(&without_tools);
    let of = desk.of(None);
    let listed = desk.list(&of);
    assert_eq!(listed.len(), 1, "what no panel shows is on no list");
    assert_eq!(listed[0]["terminal"], terminal);
    assert_eq!(listed[0]["panel"], of_a_job["panel"]);
    assert_eq!(desk.shows(&of, &of_a_job["id"]), Some(terminal));
    assert_eq!(desk.shows(&of, &json!(Uuid::nil())), None);
}

#[test]
fn a_question_that_waits_is_there_for_the_page_that_opens_again() {
    let desk = PanelDesk::new();
    let first = desk.new_talk();
    let terminal = desk.said(&first);
    desk.reports(
        0,
        &[
            json!({ "hook_event_name": "PermissionRequest", "tool_name": "Bash",
            "tool_input": { "command": "rm a" } }),
        ],
    );
    desk.waits("a question", &terminal, |view| view.asks.len() == 1);
    let shown = desk.shows(&desk.of(None), &first["id"]).unwrap();
    assert_eq!(shown, terminal);
    assert_eq!(desk.view(&shown, |view| view.asks.len()), 1);
}

#[test]
fn a_chat_of_the_adapter_is_read_and_never_gone_on_with() {
    let desk = PanelDesk::new();
    let id = Uuid::new_v4();
    let project = desk.vault().with_file_name("adapter");
    fs::create_dir_all(&project).unwrap();
    let said = json!({ "type": "user", "uuid": "a", "parentUuid": null, "timestamp": "2026-12-01T01:00:00Z",
        "message": { "role": "user", "content": "What is this map?" } });
    fs::write(project.join(format!("{id}.jsonl")), format!("{said}\n")).unwrap();
    let of = desk.of(None);
    let listed = desk.list(&of);
    assert_eq!(listed.len(), 1);
    assert_eq!(
        (&listed[0]["id"], &listed[0]["goesOn"]),
        (&json!(id), &json!("only-read"))
    );
    let held = desk.shows(&of, &json!(id)).unwrap();
    assert_eq!(desk.view(&held, words), ["What is this map?"]);
    assert_eq!(desk.list(&of)[0]["goesOn"], "only-read");
    let mut next = desk.new_talk();
    next["conversation"] = json!({ "kind": "goes-on", "opened": id });
    assert_eq!(desk.opens(&next), Err("talk-open-cannot-go-on".to_owned()));
}

#[test]
fn the_lines_of_a_fix_stand_apart_and_go_with_it() {
    let mut desk = PanelDesk::new();
    let mut asked = desk.new_talk();
    asked["run"] = json!({ "kind": "on-a-fix", "fix": "f1" });
    desk.said(&asked);
    desk.starts_again();
    let of_fix = desk.of(Some("f1"));
    assert_eq!(desk.list(&of_fix).len(), 1);
    assert!(desk.list(&desk.of(None)).is_empty());
    desk.reads.end_of_fix("f1").unwrap();
    assert!(desk.list(&of_fix).is_empty());
    desk.reads.end_of_fix("f1").unwrap();
}

#[test]
fn a_conversation_kept_to_asking_is_kept_so_when_it_goes_on() {
    let desk = PanelDesk::new();
    let first = desk.new_talk();
    let terminal = desk.said(&first);
    let hold =
        json!({ "terminal": terminal, "limitOfTalk": "asks-each-write", "keepsAsking": true });
    act(&desk.acts(), "talk_hold", &hold).unwrap();
    assert_eq!(desk.list(&desk.of(None))[0]["keepsAsking"], true);
}

#[test]
fn the_lines_of_a_folder_stand_in_its_undo_store_which_says_whose_it_is() {
    let desk = PanelDesk::new();
    let vault = desk.vault();
    let folder = |lines_for| folder_of_lines(&vault, &RunKind::InTheFolder, &vault, lines_for);
    let lines = folder(LinesFor::Reading).unwrap();
    assert!(!lines.exists());
    assert_eq!(folder(LinesFor::Writing).unwrap(), lines);
    assert!(lines.is_dir() && lines.parent().unwrap().join("vault-root").exists());
}

#[test]
fn two_pages_that_show_one_conversation_at_once_share_what_was_read() {
    let mut desk = PanelDesk::new();
    let first = desk.new_talk();
    desk.said(&first);
    desk.starts_again();
    let desk = Arc::new(desk);
    let of = desk.of(None);
    let shown = std::thread::scope(|scope| {
        let show = || desk.shows(&of, &first["id"]);
        let [one, two] = [scope.spawn(show), scope.spawn(show)];
        [one.join().unwrap(), two.join().unwrap()]
    });
    assert!(shown[0].is_some() && shown[0] == shown[1]);
}
