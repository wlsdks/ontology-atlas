#![expect(
    clippy::unwrap_used,
    clippy::indexing_slicing,
    reason = "a test fails by panicking"
)]

use std::fs;
use std::path::PathBuf;
use std::sync::Arc;

use agent_talk::{FirstQuestion, TurnLimit};
use atlas_contract::{Budget, Fetches};
use serde_json::{Value, json};
use turn_engine::{LineBody, TalkStanding, TalkView};
use uuid::Uuid;

use super::kept_talks::{KeptPanel, KeptTalk, folder_of_lines};
use super::operations::{PanelTalk, PanelTalks, TalkCommands, TalkFiles};
use super::panels::{LineStands, LinesFor, PanelTalk as TalkOfPanel, RunKind};
use super::tests::panel::PanelDesk;
use super::tests::{act, until};

impl PanelDesk {
    pub(super) fn of(&self, fix: Option<&str>) -> Value {
        json!({ "folder": self.vault(), "fix": fix })
    }

    pub(super) fn list(&self, of: &Value) -> Vec<Value> {
        let of = serde_json::from_value(of.clone()).unwrap();
        let budget = Budget::of(std::time::Duration::from_secs(5));
        let told = Fetches::<PanelTalks>::fetch(&self.reads, of, &budget).unwrap();
        let told = serde_json::to_value(told).unwrap();
        assert_eq!(told["unreadable"], 0);
        told["talks"].as_array().unwrap().clone()
    }

    pub(super) fn shows(&self, of: &Value, id: &Value) -> Option<Value> {
        let panel = json!({ "kind": "of-the-folder" });
        Some(self.shows_in(&panel, of, id)?["terminal"].clone())
    }

    fn shows_in(&self, panel: &Value, of: &Value, id: &Value) -> Option<Value> {
        let input = json!({ "of": of, "id": id, "panel": panel });
        let input = serde_json::from_value(input).unwrap();
        let budget = Budget::of(std::time::Duration::from_secs(5));
        let told = Fetches::<PanelTalk>::fetch(&self.reads, input, &budget).ok()?;
        Some(serde_json::to_value(told).unwrap())
    }

    /// Opened, answered, and at rest long enough for its line to stand.
    pub(super) fn said(&self, asked: &Value) -> Value {
        let terminal = self.opens(asked).unwrap()["terminal"].clone();
        self.waits("an answer", &terminal, |view| {
            view.stands == TalkStanding::Answered
        });
        terminal
    }

    fn commands(&self, of: &Value) -> Value {
        let of = serde_json::from_value(of.clone()).unwrap();
        let budget = Budget::of(std::time::Duration::from_secs(5));
        let told = Fetches::<TalkCommands>::fetch(&self.reads, of, &budget).unwrap();
        serde_json::to_value(told).unwrap()["commands"].clone()
    }

    fn files(&self, of: &Value, typed: &str) -> Value {
        let input = json!({ "of": of, "typed": typed });
        let input = serde_json::from_value(input).unwrap();
        let budget = Budget::of(std::time::Duration::from_secs(5));
        let told = Fetches::<TalkFiles>::fetch(&self.reads, input, &budget).unwrap();
        serde_json::to_value(told).unwrap()["names"].clone()
    }

    fn kept_file(&self) -> PathBuf {
        let projects = self.vault().with_file_name("home/.claude/projects");
        let first = |folder: PathBuf| {
            fs::read_dir(folder)
                .unwrap()
                .next()
                .unwrap()
                .unwrap()
                .path()
        };
        first(first(projects))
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
        (&one["terminal"], &one["runs"], &one["goesOn"]),
        (&Value::Null, &json!(false), &json!("may-go-on"))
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
    assert_eq!(desk.list(&of)[0]["runs"], false, "it is held and only read");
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
fn a_turn_that_atlas_was_closed_in_is_found_cut_off_with_all_that_was_said() {
    let mut desk = PanelDesk::new();
    let first = desk.new_talk();
    let terminal = desk.said(&first);
    desk.reports(
        0,
        &[json!({ "hook_event_name": "UserPromptSubmit", "prompt": "tidy" })],
    );
    desk.waits("the turn", &terminal, |view| {
        view.stands == TalkStanding::Works
    });
    let begun = json!({
        "type": "assistant", "uuid": "w-9", "parentUuid": "w-2", "isSidechain": false,
        "timestamp": "2026-12-26T01:00:01.000Z", "sessionId": desk.kept_file().file_stem().unwrap().to_str(),
        "message": { "role": "assistant", "stop_reason": "tool_use",
            "content": [{ "type": "text", "text": "I begin" }] },
    });
    let mut kept = fs::read_to_string(desk.kept_file()).unwrap();
    kept.push_str(&format!("{begun}\n"));
    fs::write(desk.kept_file(), kept).unwrap();
    desk.starts_again();

    let of = desk.of(None);
    let held = desk.shows(&of, &first["id"]).unwrap();
    let all = ["one", "answer 0", "tidy", "I begin"];
    assert_eq!(desk.view(&held, words), all);
    let ended = desk.view(&held, |view| {
        let ends = view.turns.iter().map(|turn| turn.ended);
        ends.collect::<Vec<_>>()
    });
    assert_eq!(serde_json::to_value(ended).unwrap()[1]["kind"], "not-told");
    assert!(desk.is_empty_of_agents(), "a look starts nothing");
    let now = desk.said(&desk.going_on(&first));
    let after = desk.view(&now, words);
    assert_eq!(after[..4], all);
    assert_eq!(after[4..], ["two", "answer 1"]);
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
    let mut of_a_round = desk.new_talk();
    of_a_round["run"] = json!({ "kind": "of-a-round", "mayChange": "pages" });
    desk.opens(&of_a_round).unwrap();
    let of = desk.of(None);
    let listed = desk.list(&of);
    assert_eq!(listed.len(), 1, "what no panel shows is on no list");
    assert_eq!(
        (&listed[0]["terminal"], &listed[0]["runs"]),
        (&terminal, &json!(true))
    );
    assert_eq!(listed[0]["panel"], of_a_job["panel"]);
    assert_eq!(desk.shows(&of, &of_a_job["id"]), None);
    let shown = desk.shows_in(&of_a_job["panel"], &of, &of_a_job["id"]);
    assert_eq!(shown.unwrap()["terminal"], terminal);
    let refused = desk.opens(&desk.going_on(&of_a_job));
    assert_eq!(refused, Err("talk-open-goes-on-elsewhere".to_owned()));
    let mut its_own = desk.going_on(&of_a_job);
    its_own["panel"] = of_a_job["panel"].clone();
    desk.opens(&its_own).unwrap();
    assert_eq!(desk.shows(&of, &json!(Uuid::nil())), None);
}

/// The panel ends it there where the person presses Stop.
#[test]
fn a_talk_that_ends_at_the_first_question_is_as_it_was_before_it_was_opened() {
    let desk = PanelDesk::new();
    let of = desk.of(None);
    let waits_first = |terminal: &Value| {
        desk.waits("the first question", terminal, |view| {
            view.asks_first == Some(FirstQuestion::TrustsTheFolder)
        });
    };
    let ends = |terminal: &Value| {
        desk.host.end(terminal.as_str().unwrap()).unwrap();
        desk.waits("its end", terminal, |view| {
            view.stands == TalkStanding::Ended && view.asks_first.is_none()
        });
    };
    desk.knows_the_folder(false);
    let never_begun = desk.new_talk();
    let terminal = desk.opens(&never_begun).unwrap()["terminal"].clone();
    waits_first(&terminal);
    assert_eq!(desk.list(&of).len(), 1, "it runs");
    ends(&terminal);
    assert_eq!(desk.list(&of), [json!(null); 0]);
    let terminal = desk.opens(&desk.going_on(&never_begun)).unwrap()["terminal"].clone();
    waits_first(&terminal);
    let call = desk.seen(1)["args"].to_string();
    assert!(!call.contains("--resume"), "it begins anew");
    ends(&terminal);

    desk.knows_the_folder(true);
    let first = desk.new_talk();
    desk.said(&first);
    let before = desk.list(&of);
    desk.knows_the_folder(false);
    let terminal = desk.opens(&desk.going_on(&first)).unwrap()["terminal"].clone();
    waits_first(&terminal);
    ends(&terminal);
    let after = desk.list(&of);
    for field in ["id", "words", "goesOn", "lastAt", "plans"] {
        assert_eq!(before[0][field], after[0][field], "{field}");
    }
    assert_eq!(after[0]["runs"], false);
    desk.view(&terminal, |view| assert_eq!(view.turns.len(), 1));
    desk.knows_the_folder(true);
    let again = desk.opens(&desk.going_on_in(&first, &terminal)).unwrap();
    desk.waits("the second answer", &again["terminal"], |view| {
        view.turns.len() == 2 && view.stands == TalkStanding::Answered
    });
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
    let said = json!({ "type": "user", "uuid": "a", "parentUuid": null, "timestamp": "2026-12-01T01:00:00Z", "sessionId": id,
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
    next["conversation"] =
        json!({ "kind": "goes-on", "opened": id, "shownIn": null, "alsoElsewhere": false });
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

#[test]
fn what_is_said_after_a_clear_is_a_conversation_of_its_own_and_both_are_reached() {
    let mut desk = PanelDesk::new();
    let first = desk.new_talk();
    let terminal = desk.said(&first);
    let clears =
        json!({ "hook_event_name": "SessionStart", "source": "clear", "session_id": "s-2" });
    desk.reports(0, &[json!({ "hook_event_name": "SessionEnd" }), clears]);
    let of = desk.of(None);
    let free = || {
        let listed = desk.list(&of);
        listed.len() == 1 && listed[0]["terminal"].is_null()
    };
    until("the first one is left in its file", free);
    let anew = json!({ "hook_event_name": "UserPromptSubmit", "prompt": "Name the parts" });
    let ends = json!({ "hook_event_name": "Stop", "last_assistant_message": "They are two." });
    desk.reports(0, &[anew, ends]);
    until("a second line", || {
        let listed = desk.list(&of);
        listed.len() == 2 && listed[0]["words"] == "Name the parts"
    });
    let listed = desk.list(&of);
    let (second, before) = (&listed[0], &listed[1]);
    assert_eq!(
        (&second["words"], &second["terminal"]),
        (&json!("Name the parts"), &terminal)
    );
    assert_eq!(
        (&before["id"], &before["words"]),
        (&first["id"], &json!("one"))
    );

    let held = desk.shows(&of, &first["id"]).unwrap();
    assert_ne!(held, terminal);
    assert_eq!(desk.view(&held, words), ["one", "answer 0"]);
    let session = |run: usize| {
        let args = desk.seen(run)["args"].as_array().unwrap().clone();
        let at = args.iter().position(|one| one == "--resume").unwrap();
        args[at + 1].clone()
    };
    desk.said(&desk.going_on(&first));
    assert_ne!(session(1), "s-2");
    desk.said(&desk.going_on_in(&first, &terminal));
    assert_eq!(session(2), "s-2", "the panel goes on with what it shows");

    let second = second["id"].clone();
    desk.starts_again();
    let of = desk.of(None);
    let words_of = |id: &Value| desk.view(&desk.shows(&of, id).unwrap(), words);
    assert_eq!(words_of(&first["id"])[..2], ["one", "answer 0"]);
    assert_eq!(words_of(&second)[..2], ["Name the parts", "They are two."]);
}

#[test]
fn what_went_on_somewhere_else_is_read_again() {
    let mut desk = PanelDesk::new();
    let first = desk.new_talk();
    desk.said(&first);
    desk.starts_again();
    let of = desk.of(None);
    let held = desk.shows(&of, &first["id"]).unwrap();
    assert_eq!(desk.view(&held, words), ["one", "answer 0"]);

    let file = desk.kept_file();
    let session = file.file_stem().unwrap().to_str().unwrap();
    let elsewhere = json!({ "type": "user", "uuid": "e", "parentUuid": "w-1", "sessionId": session,
        "timestamp": "2026-12-26T02:00:00Z", "message": { "role": "user", "content": "elsewhere" } });
    let text = fs::read_to_string(&file).unwrap();
    fs::write(&file, format!("{text}{elsewhere}\n")).unwrap();
    let again = desk.shows(&of, &first["id"]).unwrap();
    assert_eq!(desk.view(&again, words), ["one", "answer 0", "elsewhere"]);
    assert_eq!(
        desk.shows(&of, &first["id"]),
        Some(again),
        "it is read once"
    );

    fs::write(&file, format!("{text}{elsewhere}\n\n")).unwrap();
    let now = desk.opens(&desk.going_on(&first)).unwrap()["terminal"].clone();
    assert_eq!(
        desk.view(&now, words)[..3],
        ["one", "answer 0", "elsewhere"]
    );
}

#[test]
fn one_that_runs_in_another_terminal_goes_on_here_only_where_the_person_wants_it() {
    let mut desk = PanelDesk::new();
    let first = desk.new_talk();
    desk.said(&first);
    let file = desk.kept_file();
    desk.runs_elsewhere(file.file_stem().unwrap().to_str().unwrap());
    let its_own = desk.said(&desk.going_on(&first));
    assert!(desk.runs(&its_own), "its own agent is not another one");
    desk.starts_again();
    let mut next = desk.going_on(&first);
    let refused = desk.opens(&next);
    assert_eq!(refused, Err("talk-open-runs-elsewhere".to_owned()));
    assert!(desk.is_empty_of_agents());
    next["conversation"]["alsoElsewhere"] = json!(true);
    desk.opens(&next).unwrap();
}

#[test]
fn a_conversation_is_never_forgotten_while_its_agent_runs() {
    let desk = PanelDesk::new();
    let first = desk.new_talk();
    desk.said(&first);
    let id = first["id"].as_str().unwrap().parse().unwrap();
    for n in 0..70 {
        let line = KeptTalk::new(
            Uuid::new_v4(),
            n.to_string(),
            KeptPanel::OfTheFolder,
            "a".into(),
        );
        let talk = TalkOfPanel::new(desk.vault(), RunKind::InTheFolder, line, Box::new(|_| None));
        desk.reads.remembers(&Arc::new(talk));
    }
    assert!(desk.reads.panels.of(id).is_some());
    assert_eq!(desk.reads.panels.all().len(), 64);
}

#[test]
fn a_line_that_cannot_be_written_is_said() {
    let desk = PanelDesk::new();
    let first = desk.new_talk();
    let terminal = desk.said(&first);
    let of = desk.of(None);
    assert_eq!(desk.list(&of)[0]["isKept"], true);
    let lines = desk.vault().with_file_name("app-data");
    let lines = folder_of_lines(
        &lines,
        &RunKind::InTheFolder,
        &desk.vault(),
        LinesFor::Reading,
    );
    let line = lines
        .unwrap()
        .join(format!("{}.json", first["id"].as_str().unwrap()));
    fs::remove_file(&line).unwrap();
    fs::create_dir(&line).unwrap();
    let says = |text: &str| {
        let ends = json!({ "hook_event_name": "Stop", "last_assistant_message": text });
        let begins = json!({ "hook_event_name": "UserPromptSubmit", "prompt": text });
        desk.reports(0, &[begins, ends]);
        desk.waits(text, &terminal, |view| {
            words(view).iter().any(|one| one == text)
        });
    };
    says("again");
    until("it is said", || {
        desk.reads.panels.all()[0].line_stands() != LineStands::AsItShould
    });
}

#[test]
fn the_line_says_whether_the_agent_planned_when_it_last_said_so() {
    let mut desk = PanelDesk::new();
    let first = desk.new_talk();
    desk.said(&first);
    let of = desk.of(None);
    assert_eq!(desk.list(&of)[0]["plans"], Value::Null);
    let plans = json!({ "hook_event_name": "Notification", "permission_mode": "plan" });
    desk.reports(0, &[plans]);
    until("it plans", || desk.list(&of)[0]["plans"] == true);
    desk.starts_again();
    assert_eq!(desk.list(&desk.of(None))[0]["plans"], true);
}

#[test]
fn a_page_that_opens_again_learns_what_the_turn_may_do() {
    let desk = PanelDesk::new();
    let mut first = desk.new_talk();
    first["limit"] = json!("reads-only");
    first["limitOfTalk"] = json!("asks-each-write");
    let terminal = desk.said(&first);
    let of = desk.of(None);
    let limit = || {
        let panel = json!({ "kind": "of-the-folder" });
        desk.shows_in(&panel, &of, &first["id"]).unwrap()["limit"].clone()
    };
    assert_eq!(limit(), "reads-only");
    desk.reads
        .talks
        .takes_message(terminal.as_str().unwrap(), TurnLimit::Follows);
    assert_eq!(
        limit(),
        "asks-each-write",
        "at rest the next message sets it"
    );
}

#[test]
fn the_persons_own_commands_are_told_from_the_newest_conversation_that_has_them() {
    let desk = PanelDesk::new();
    let of = desk.of(None);
    assert_eq!(desk.commands(&of), json!([]), "nothing was said yet");
    desk.said(&desk.new_talk());
    assert_eq!(desk.commands(&of), json!([]), "it tells none");
    let listing = json!({ "type": "attachment", "attachment": {
        "type": "skill_listing", "names": ["merge"], "content": "- merge: Land a branch.",
    } });
    let file = desk.kept_file();
    let kept = fs::read_to_string(&file).unwrap();
    fs::write(&file, format!("{listing}\n{kept}")).unwrap();
    let merge = json!([{ "name": "merge", "what": "Land a branch." }]);
    assert_eq!(desk.commands(&of), merge);
    assert_eq!(desk.commands(&desk.of(Some("another"))), json!([]));
}

#[test]
fn the_files_are_those_of_the_folder_the_conversation_runs_in() {
    let desk = PanelDesk::new();
    let there = json!([desk.vault().join("note")]);
    // The worktree of this fix is the same folder here.
    for of in [desk.of(None), desk.of(Some("f1"))] {
        assert_eq!(desk.files(&of, "note"), there);
    }
    let of_none = desk.of(Some("another"));
    assert_eq!(desk.files(&of_none, "note"), json!([]));
}
