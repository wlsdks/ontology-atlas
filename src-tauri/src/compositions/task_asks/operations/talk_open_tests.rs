#![expect(clippy::unwrap_used, reason = "a test fails by panicking")]

use std::fs;
use std::path::{Path, PathBuf};
use std::thread;
use std::time::Duration;

use agent_talk::{Ended, FailedBy};
use serde_json::{Map, Value, json};
use turn_engine::{Hears, LineBody, TalkStanding, TalkView};
use uuid::Uuid;

use super::*;
use crate::compositions::task_asks::panel_run::OfTheApp;
use crate::compositions::task_asks::tests::panel::{PanelDesk, TOKEN, nothing_of_the_app};
use crate::compositions::task_asks::tests::{act, asked_of, one, until};
use crate::compositions::task_asks::unseen::Ceilings;
use crate::vault::{EnforcedScope, take_row_off};

type Change<'a> = &'a dyn Fn(&mut Value);

fn is_answered(view: &TalkView) -> bool {
    view.stands == TalkStanding::Answered
}

fn persons_words(view: &TalkView) -> Vec<String> {
    let lines = view.lines.iter().filter_map(|line| match &line.body {
        LineBody::Person { text, .. } => Some(text.clone()),
        _ => None,
    });
    lines.collect()
}

fn args(seen: &Value) -> Vec<&str> {
    let args = seen["args"].as_array().unwrap().iter();
    args.map(|one| one.as_str().unwrap()).collect()
}

fn after<'a>(seen: &'a Value, option: &str) -> Option<&'a str> {
    let args = args(seen);
    let at = args.iter().position(|one| *one == option)?;
    args.get(at + 1).copied()
}

fn asks_for(command: &str) -> Value {
    json!({
        "hook_event_name": "PermissionRequest", "tool_name": "Bash",
        "tool_input": { "command": command },
    })
}

#[test]
fn a_new_conversation_follows_the_person_and_asks_for_secrets_and_sources() {
    let desk = PanelDesk::new();
    let mut asked = desk.new_talk();
    asked["model"] = json!("opus");
    let told = desk.opens(&asked).unwrap();
    let seen = desk.seen(0);
    assert_eq!(args(&seen).last(), Some(&"one"));
    assert_eq!(after(&seen, "--permission-mode"), Some("default"));
    assert_eq!(after(&seen, "--model"), Some("opus"));
    assert!(!args(&seen).contains(&"--strict-mcp-config"), "theirs too");
    let rules = &seen["settings"]["permissions"];
    let is_in = |list: &str, rule: &str| rules[list].as_array().unwrap().contains(&json!(rule));
    for tool in ["Bash", "Edit", "Write", "WebFetch", "mcp__*"] {
        assert!(!is_in("ask", tool), "{tool}");
    }
    let sources = desk.vault().canonicalize().unwrap().join("sources");
    assert!(is_in("ask", "Read(//**/.env)"));
    assert!(is_in("ask", &format!("Edit(/{}/**)", sources.display())));
    assert!(!is_in("ask", "Bash(rm *)"), "there are none");
    let own = PathBuf::from(seen["folder"].as_str().unwrap());
    assert!(is_in(
        "deny",
        &format!("Read(/{}/**)", own.canonicalize().unwrap().display())
    ));
    assert_eq!(rules.get("disableBypassPermissionsMode"), None);
    assert_eq!(seen["servers"], json!({ "mcpServers": {} }));
    let terminal = &told["terminal"];
    desk.waits("an answer", terminal, is_answered);
    assert_eq!(desk.view(terminal, persons_words), ["one"]);
}

#[test]
fn a_token_is_in_the_servers_file_alone_and_goes_with_the_run() {
    let desk = PanelDesk::new();
    let mut asked = desk.new_talk();
    asked["atlasServer"] = json!({ "kind": "the-folder", "sourceRoot": null });
    asked["instructions"] = json!("Be brief.");
    asked["connectors"] = desk.has_connectors(&[
        json!({ "name": "notes", "command": "/bin/npx", "args": ["-y", "notes"], "env": [
            { "name": "KEY", "secretRef": "connector:c1:KEY" }, { "name": "PLAIN", "value": "a" },
        ] }),
        json!({ "name": "web", "transport": "http", "url": "http://localhost:9/mcp",
            "headers": [{ "name": "Authorization", "secretRef": "connector:c2:Authorization" }] }),
    ]);
    let told = desk.opens(&asked).unwrap();
    let seen = desk.seen(0);
    let servers = &seen["servers"]["mcpServers"];
    assert_eq!(
        servers["notes"]["env"],
        json!({ "KEY": TOKEN, "PLAIN": "a" })
    );
    assert_eq!(servers["web"]["headers"]["Authorization"], TOKEN);
    let name = told["atlasServer"].as_str().unwrap();
    assert!(name.starts_with("atlas-vault-") && name.len() == "atlas-vault-".len() + 20);
    let env = &servers[name]["env"];
    assert_eq!(env["OATLAS_VAULT"], json!(desk.vault()));
    let receipts = env["OATLAS_WRITE_RECEIPTS"].as_str().unwrap();
    assert!(!Path::new(receipts).starts_with(desk.vault()));
    assert_eq!(env.as_object().unwrap().len(), 2);
    let instructions = seen["instructions"].as_str().unwrap();
    assert!(instructions.starts_with("Be brief.\n\n") && instructions.contains(name));

    desk.waits("an answer", &told["terminal"], is_answered);
    for place in ["args", "env", "settings", "instructions"] {
        assert!(!seen[place].to_string().contains(TOKEN), "{place}");
    }
    let view = desk.view(&told["terminal"], |view| {
        serde_json::to_string(view).unwrap()
    });
    assert!(!view.contains(TOKEN) && !told.to_string().contains(TOKEN));
    let log: String = files_below(&desk.log())
        .iter()
        .map(|file| fs::read_to_string(file).unwrap())
        .collect();
    assert!(log.contains("notes, web"), "{log}");
    for word in [TOKEN, "npx", "localhost:9", "Be brief", "\"one\""] {
        assert!(!log.contains(word), "{word}");
    }
    let folder = PathBuf::from(seen["folder"].as_str().unwrap());
    assert!(folder.join("servers.json").exists());
    assert!(
        desk.reads
            .work
            .end_agent_of_a_panel(told["terminal"].as_str().unwrap())
    );
    until("no folder", || !folder.exists());
}

fn files_below(folder: &Path) -> Vec<PathBuf> {
    let entries = fs::read_dir(folder).unwrap().map(|one| one.unwrap().path());
    entries
        .flat_map(|path| {
            if path.is_dir() {
                files_below(&path)
            } else {
                vec![path]
            }
        })
        .collect()
}

#[test]
fn a_page_that_says_what_a_connector_starts_is_refused() {
    let desk = PanelDesk::new();
    let by_command =
        json!({ "kind": "by-command", "command": "/bin/planted", "args": [], "env": [] });
    let over_http = json!({ "kind": "over-http", "url": "http://localhost:9", "headers": [] });
    for reached in [by_command, over_http] {
        let mut asked = desk.new_talk();
        asked["connectors"] = json!([{ "name": "notes", "reached": reached }]);
        assert_eq!(desk.opens(&asked), Err("invalid-input".to_owned()));
    }
    assert!(desk.host.list().unwrap().is_empty());
}

#[test]
fn what_cannot_be_opened_says_why_and_starts_nothing() {
    let desk = PanelDesk::new();
    let changed = |change: &dyn Fn(&mut Value)| {
        let mut asked = desk.new_talk();
        change(&mut asked);
        asked
    };
    let named = desk.has_connectors(&[
        json!({ "name": "Atlas_Vault-1" }),
        json!({ "name": "a b" }),
        json!({ "name": "A_b" }),
        json!({ "name": "twice" }),
        json!({ "name": "twice" }),
        json!({ "name": "keyless", "env": [{ "name": "OTHER", "secretRef": "connector:c6:OTHER" }] }),
    ]);
    let changed_line = json!([{ "folder": desk.vault(), "name": "a b", "line": "another" }]);
    let not_there = json!([{ "folder": desk.vault(), "name": "gone", "line": named[1]["line"] }]);
    let elsewhere =
        json!([{ "folder": "/nowhere/at/all", "name": "a b", "line": named[1]["line"] }]);
    let cases: [(Change<'_>, &str); 15] = [
        (&|one| one["id"] = json!("x"), "talk-open-no-id"),
        (
            &|one| one["folder"] = json!("/nowhere/at/all"),
            "talk-open-no-folder",
        ),
        (&|one| one["message"] = json!(" \n"), "talk-open-no-message"),
        (&|one| one["message"] = json!("a\0b"), "talk-open-too-long"),
        (
            &|one| one["model"] = json!("--x"),
            "talk-open-no-such-model",
        ),
        (
            &|one| one["connectors"] = json!([named[0]]),
            "talk-open-connector-name-taken",
        ),
        (
            &|one| one["connectors"] = json!([named[1], named[2]]),
            "talk-open-connector-name-taken",
        ),
        (
            &|one| one["connectors"] = json!([named[3]]),
            "talk-open-connector-name-taken",
        ),
        (
            &|one| one["connectors"] = not_there.clone(),
            "talk-open-connector-changed",
        ),
        (
            &|one| one["connectors"] = changed_line.clone(),
            "talk-open-connector-changed",
        ),
        (
            &|one| one["connectors"] = elsewhere.clone(),
            "talk-open-no-folder",
        ),
        (
            &|one| one["connectors"] = json!([named[5]]),
            "talk-open-connector-secret-missing",
        ),
        (
            &|one| one["run"] = json!({ "kind": "on-a-fix", "fix": "f" }),
            "talk-open-fix-gone",
        ),
        (
            &|one| one["conversation"] = json!({ "kind": "goes-on", "opened": Uuid::nil(), "shownIn": null, "alsoElsewhere": false }),
            "talk-open-cannot-go-on",
        ),
        (
            &|one| one["conversation"] = json!({ "kind": "goes-on", "opened": "x", "shownIn": null, "alsoElsewhere": false }),
            "talk-open-cannot-go-on",
        ),
    ];
    for (change, code) in cases {
        assert_eq!(desk.opens(&changed(change)), Err(code.to_owned()));
    }
    assert!(desk.host.list().unwrap().is_empty());
}

#[test]
fn a_folder_nobody_opened_is_refused_and_so_is_a_code_folder_nobody_picked() {
    let desk = PanelDesk::new();
    let _grants = EnforcedScope::as_the_app(&desk.vault(), &[]);
    let looked = |folder: PathBuf, code: Option<PathBuf>| {
        let mut asked = desk.new_talk();
        asked["folder"] = json!(folder);
        if let Some(code) = code {
            asked["atlasServer"] = json!({ "kind": "the-folder", "sourceRoot": code });
        }
        let target = TalkOpenTarget {
            id: Uuid::new_v4(),
            asked: serde_json::from_value(asked).unwrap(),
        };
        Performs::<TalkOpen>::look(&desk.reads, &target).map(|_| ())
    };
    let other = desk.vault().with_file_name("other");
    assert_eq!(looked(desk.vault(), None), Ok(()));
    assert_eq!(looked(other.clone(), None), Err(TalkOpenFailure::NoFolder));
    assert_eq!(
        looked(desk.vault(), Some(other)),
        Err(TalkOpenFailure::NoFolder)
    );
}

#[test]
fn nothing_opens_in_a_folder_that_left_the_list_until_it_is_picked_again() {
    let desk = PanelDesk::new();
    let code = desk.vault().with_file_name("other");
    let _grants = EnforcedScope::granting(&[desk.vault(), code.clone()]);
    let looked = |with_code: bool| {
        let mut asked = desk.new_talk();
        if with_code {
            asked["atlasServer"] = json!({ "kind": "the-folder", "sourceRoot": code });
        }
        let target = TalkOpenTarget {
            id: Uuid::new_v4(),
            asked: serde_json::from_value(asked).unwrap(),
        };
        Performs::<TalkOpen>::look(&desk.reads, &target).map(|_| ())
    };
    let take_off = |folder: &Path, staying: PathBuf| {
        let rows = [staying.to_string_lossy().into_owned()];
        take_row_off(&folder.to_string_lossy(), &rows, |_| Ok(())).unwrap();
    };
    assert_eq!(looked(true), Ok(()));
    take_off(&code, desk.vault());
    assert_eq!(looked(true), Err(TalkOpenFailure::CodeNotOpen));
    assert_eq!(looked(false), Ok(()), "the map itself stays open");
    take_off(&desk.vault(), code.clone());
    assert_eq!(looked(false), Err(TalkOpenFailure::NoFolder));
    crate::vault::allow_as_one(&desk.vault());
    assert_eq!(looked(false), Ok(()));
}

#[test]
fn a_talk_ends_at_once_with_its_folder_and_says_why_and_another_folder_s_goes_on() {
    let desk = PanelDesk::new();
    let other = desk.vault().with_file_name("other");
    let _grants = EnforcedScope::granting(&[desk.vault(), other.clone()]);
    desk.has_agents_work_on();
    let in_the_folder = desk.opens(&desk.new_talk()).unwrap();
    let mut asked = desk.new_talk();
    asked["folder"] = json!(other);
    let in_the_other = desk.opens(&asked).unwrap();
    let [terminal, other_terminal] = [&in_the_folder, &in_the_other].map(|told| &told["terminal"]);
    let works = |view: &TalkView| view.stands == TalkStanding::Works;
    desk.waits("both work", terminal, works);
    desk.waits("both work", other_terminal, works);
    desk.reads.end_off_the_list();
    assert!(desk.runs(terminal), "nothing left the list yet");

    let staying = [other.to_string_lossy().into_owned()];
    take_row_off(&desk.vault().to_string_lossy(), &staying, |_| Ok(())).unwrap();
    desk.reads.end_off_the_list();
    until("its agent is gone", || !desk.runs(terminal));
    desk.waits("it ended", terminal, |view| {
        view.stands == TalkStanding::Ended
    });
    let ended = desk.view(terminal, |view| view.turns.last().unwrap().ended);
    let by = FailedBy::FolderLeftTheList;
    assert_eq!(ended, Some(Ended::Failed { by }));
    assert!(desk.runs(other_terminal) && desk.view(other_terminal, works));
}

#[test]
fn one_id_opens_once() {
    let desk = PanelDesk::new();
    let asked = desk.new_talk();
    let told = desk.opens(&asked).unwrap();
    assert_eq!(desk.opens(&asked).unwrap(), told);
    assert_eq!(desk.host.list().unwrap().len(), 1);
}

/// The page asks again where the answer to the first was lost.
#[test]
fn an_opening_asked_again_while_the_first_is_under_way_is_the_same_one() {
    let desk = PanelDesk::new();
    let acts = desk.acts();
    let opened_twice = |asked: &Value| {
        let offer = || {
            asked_of(
                &acts,
                "talk_open",
                &json!({ "ask": "offer", "input": asked }),
            )
        };
        let offers = [offer().unwrap(), offer().unwrap()];
        let told = thread::scope(|scope| {
            let press = |offer: &Value| {
                let press = json!({ "ask": "press", "id": offer["id"] });
                asked_of(&acts, "talk_open", &press).unwrap()[0]["did"].clone()
            };
            let [one, two] = offers.each_ref().map(|one| scope.spawn(move || press(one)));
            [one.join().unwrap(), two.join().unwrap()]
        });
        assert!(told[0].is_object());
        assert_eq!(told[0], told[1]);
        let terminal = told[0]["terminal"].clone();
        desk.waits("an answer", &terminal, is_answered);
        terminal
    };
    let first = desk.new_talk();
    opened_twice(&first);
    assert_eq!(desk.host.list().unwrap().len(), 1);
    let second = opened_twice(&desk.going_on(&first));
    assert!(desk.runs(&second) && !desk.has(2, "seen"));
}

#[test]
fn an_opening_that_failed_begins_anew_under_the_same_id() {
    let desk = PanelDesk::new();
    let others: Vec<Value> = (0..terminal_host::MOST_TERMINALS)
        .map(|_| desk.opens(&desk.new_talk()).unwrap()["terminal"].clone())
        .collect();
    let asked = desk.new_talk();
    for _ in 0..2 {
        assert_eq!(desk.opens(&asked), Err("talk-open-no-room".to_owned()));
    }
    desk.host.end(others[0].as_str().unwrap()).unwrap();
    let terminal = desk.opens(&asked).unwrap()["terminal"].clone();
    desk.waits("an answer", &terminal, is_answered);
    assert_eq!(desk.view(&terminal, persons_words), ["one"]);
}

#[test]
fn two_panels_hear_their_own_agent_alone() {
    let desk = PanelDesk::new();
    let open = |message: &str| {
        let mut asked = desk.new_talk();
        asked["message"] = json!(message);
        let terminal = desk.opens(&asked).unwrap()["terminal"].clone();
        desk.waits("an answer", &terminal, is_answered);
        terminal
    };
    let (one, two) = (open("of the first"), open("of the second"));
    desk.reports(1, &[asks_for("rm b")]);
    desk.waits("a question", &two, |view| view.asks.len() == 1);
    assert_eq!(desk.view(&one, persons_words), ["of the first"]);
    assert_eq!(desk.view(&two, persons_words), ["of the second"]);
    assert!(desk.view(&one, |view| view.asks.is_empty()));
}

#[test]
fn an_agent_with_nothing_to_do_ends_and_the_next_message_goes_on_with_it() {
    let desk = PanelDesk::ending_idle_after(Duration::from_millis(300));
    let first = desk.new_talk();
    let before = desk.opens(&first).unwrap()["terminal"].clone();
    until("the end", || !desk.runs(&before));
    desk.waits("to be told", &before, |view| {
        view.stands == TalkStanding::Ended
    });
    let sent = json!({ "terminal": before, "id": Uuid::new_v4().to_string(), "text": "late", "limit": "follows" });
    let sent = act(&desk.acts(), "talk_send", &sent).unwrap();
    assert_eq!(one(&sent), "talk-send-agent-gone");

    let next = desk.going_on(&first);
    let now = desk.opens(&next).unwrap()["terminal"].clone();
    let (was, is) = (desk.seen(0), desk.seen(1));
    assert_eq!(after(&is, "--resume"), after(&was, "--session-id"));
    assert_ne!(was["folder"], is["folder"]);
    desk.waits("the second answer", &now, |view| {
        persons_words(view) == ["one", "two"]
    });
    // One goes on with the first opening as well as with the last.
    until("the second end", || !desk.runs(&now));
    desk.opens(&desk.going_on(&first)).unwrap();
    desk.seen(2);
}

#[test]
fn what_waits_for_the_person_or_still_runs_is_not_ended_however_long_it_takes() {
    let goes_on = json!([{ "id": "b", "type": "bash", "status": "running" }]);
    let stops = |running: &Value| json!({ "hook_event_name": "Stop", "background_tasks": running });
    let helper = json!([{ "id": "h", "type": "subagent", "status": "running" }]);
    let prompt = json!({ "hook_event_name": "UserPromptSubmit", "prompt": "more" });
    let reads = json!({ "hook_event_name": "PreToolUse", "tool_name": "Read", "tool_use_id": "r",
        "tool_input": { "file_path": "/a" } });
    let in_the_folder = json!({ "kind": "in-the-folder" });
    let without_tools = json!({ "kind": "without-tools" });
    for (run, reports) in [
        (&in_the_folder, vec![asks_for("rm a")]),
        (&in_the_folder, vec![prompt.clone(), reads]),
        (&in_the_folder, vec![prompt.clone(), stops(&goes_on)]),
        (&in_the_folder, vec![prompt.clone(), stops(&helper)]),
        (&without_tools, vec![prompt]),
    ] {
        let desk = PanelDesk::ending_idle_after(Duration::from_millis(700));
        let mut asked = desk.new_talk();
        asked["run"] = run.clone();
        let terminal = desk.opens(&asked).unwrap()["terminal"].clone();
        desk.reports(0, &reports);
        thread::sleep(Duration::from_millis(1_600));
        assert!(desk.runs(&terminal), "{reports:?}");
    }
}

#[test]
fn after_a_clear_the_conversation_goes_on_as_the_one_that_was_begun_then() {
    let desk = PanelDesk::new();
    let first = desk.new_talk();
    let terminal = desk.opens(&first).unwrap()["terminal"].clone();
    desk.waits("an answer", &terminal, is_answered);
    let clears = [
        json!({ "hook_event_name": "SessionEnd" }),
        json!({ "hook_event_name": "SessionStart", "source": "clear", "session_id": "s-2" }),
    ];
    desk.reports(0, &clears);
    desk.told(0, "did");
    thread::sleep(Duration::from_millis(150));
    let mut next = desk.going_on_in(&first, &terminal);
    next["message"] = Value::Null;
    let terminal = desk.opens(&next).unwrap()["terminal"].clone();
    assert_eq!(after(&desk.seen(1), "--resume"), None, "s-2 holds no word");

    desk.reports(
        1,
        &[json!({ "hook_event_name": "UserPromptSubmit", "prompt": "anew" })],
    );
    desk.waits("the words", &terminal, |view| {
        persons_words(view) == ["one", "anew"]
    });
    desk.opens(&desk.going_on_in(&first, &terminal)).unwrap();
    let begun = desk.seen(1);
    let begun = after(&begun, "--session-id").unwrap();
    assert_eq!(after(&desk.seen(2), "--resume"), Some(begun));
}

fn stands_unasked(view: &TalkView) -> bool {
    view.hears == Hears::Yes && view.stands == TalkStanding::NoTurn
}

#[test]
fn a_talk_in_which_nothing_was_said_begins_anew_and_is_on_no_list_until_something_is() {
    let mut desk = PanelDesk::new();
    let of = desk.of(None);
    let mut first = desk.new_talk();
    first["message"] = Value::Null;
    let terminal = desk.opens(&first).unwrap()["terminal"].clone();
    desk.waits("its line", &terminal, stands_unasked);
    let begun = desk.seen(0);
    assert!(!args(&begun).contains(&"--"), "{begun}");
    assert!(desk.list(&of).is_empty());

    let mut planned = desk.going_on_in(&first, &terminal);
    planned["message"] = Value::Null;
    planned["mode"] = json!("plans");
    let terminal = desk.opens(&planned).unwrap()["terminal"].clone();
    desk.waits("its line", &terminal, stands_unasked);
    let mut next = desk.going_on_in(&first, &terminal);
    next["mode"] = json!("the-persons");
    let terminal = desk.opens(&next).unwrap()["terminal"].clone();
    desk.waits("an answer", &terminal, is_answered);
    let runs = [begun, desk.seen(1), desk.seen(2)];
    let sessions = runs
        .each_ref()
        .map(|run| after(run, "--session-id").unwrap());
    assert!(sessions[0] != sessions[1] && sessions[1] != sessions[2]);
    assert_eq!(after(&runs[2], "--permission-mode"), None);
    assert_eq!(args(&runs[2]).last(), Some(&"two"));

    desk.starts_again();
    let listed = desk.list(&of);
    assert_eq!(listed.len(), 1);
    assert_eq!(listed[0]["words"], "two");
    let shown = desk.shows(&of, &first["id"]).unwrap();
    let mut again = desk.going_on_in(&first, &shown);
    again["message"] = Value::Null;
    let terminal = desk.opens(&again).unwrap()["terminal"].clone();
    let last = desk.seen(3);
    assert_eq!(after(&last, "--resume"), Some(sessions[2]));
    assert!(!args(&last).contains(&"--"));
    desk.waits("what was said", &terminal, |view| {
        view.hears == Hears::Yes && persons_words(view) == ["two"]
    });
    assert_eq!(desk.list(&of)[0]["words"], "two");
}

#[test]
fn an_agent_that_still_runs_is_ended_first_and_its_question_goes_unanswered() {
    let desk = PanelDesk::new();
    let first = desk.new_talk();
    let before = desk.opens(&first).unwrap()["terminal"].clone();
    desk.reports(0, &[asks_for("rm a")]);
    desk.waits("a question", &before, |view| view.asks.len() == 1);
    let mut next = desk.going_on(&first);
    next["mode"] = json!("plans");
    let now = desk.opens(&next).unwrap()["terminal"].clone();
    assert!(!desk.runs(&before) && desk.runs(&now));
    assert_eq!(after(&desk.seen(1), "--permission-mode"), Some("plan"));
    assert!(!desk.has(0, "answer-0"));
    desk.waits("the next", &now, |view| {
        view.asks.is_empty() && view.hears == Hears::Yes && persons_words(view) == ["one", "two"]
    });
}

#[test]
fn a_conversation_goes_on_only_where_it_was_and_as_what_it_was() {
    let desk = PanelDesk::new();
    let first = desk.new_talk();
    let terminal = desk.opens(&first).unwrap()["terminal"].clone();
    desk.waits("an answer", &terminal, is_answered);
    let mut elsewhere = desk.going_on(&first);
    elsewhere["folder"] = json!(desk.vault().with_file_name("other"));
    let mut otherwise = desk.going_on(&first);
    otherwise["run"] = json!({ "kind": "without-tools" });
    for asked in [elsewhere, otherwise] {
        assert_eq!(
            desk.opens(&asked),
            Err("talk-open-goes-on-elsewhere".to_owned())
        );
    }
    assert!(desk.runs(&terminal));
}

#[test]
fn the_tools_of_atlas_keep_their_name_as_a_conversation_goes_on_and_no_two_share_one() {
    let desk = PanelDesk::new();
    let with_atlas = |mut asked: Value| {
        asked["atlasServer"] = json!({ "kind": "the-folder", "sourceRoot": null });
        let told = desk.opens(&asked).unwrap();
        desk.waits("an answer", &told["terminal"], is_answered);
        (asked, told["atlasServer"].clone())
    };
    let (first, name) = with_atlas(desk.new_talk());
    let (_, later) = with_atlas(desk.going_on(&first));
    let (_, other) = with_atlas(desk.new_talk());
    assert_eq!(name, later);
    assert_ne!(name, other);
}

#[test]
fn a_mode_that_nobody_picked_is_not_named() {
    let desk = PanelDesk::new();
    let mut asked = desk.new_talk();
    asked["mode"] = json!("the-persons");
    desk.opens(&asked).unwrap();
    assert_eq!(after(&desk.seen(0), "--permission-mode"), None);
}

/// Claude Code brings plan mode back by itself as a conversation goes on.
#[test]
fn a_talk_that_planned_goes_on_in_the_person_s_own_mode_where_they_left_planning() {
    let mut desk = PanelDesk::new();
    let mut first = desk.new_talk();
    first["mode"] = json!("the-persons");
    let terminal = desk.opens(&first).unwrap()["terminal"].clone();
    let in_mode = |mode: &str| json!({ "hook_event_name": "UserPromptSubmit", "prompt": mode, "permission_mode": mode });
    let goes_on = |desk: &PanelDesk| {
        let mut next = desk.going_on(&first);
        next["mode"] = json!("the-persons");
        desk.opens(&next).unwrap()["terminal"].clone()
    };
    desk.reports(0, &[in_mode("plan")]);
    desk.waits("plan", &terminal, |view| {
        view.runs_with.mode.as_deref() == Some("plan")
    });
    let own = desk.vault().with_file_name("home").join(".claude/own-mode");
    fs::write(own, "auto").unwrap();
    desk.starts_again();
    let terminal = goes_on(&desk);
    assert_eq!(after(&desk.seen(1), "--permission-mode"), Some("auto"));

    // Left by the card or in the terminal: Claude Code knows, so nothing is named.
    desk.reports(1, &[in_mode("default")]);
    desk.waits("left", &terminal, |view| {
        view.runs_with.mode.as_deref() == Some("default")
    });
    goes_on(&desk);
    assert_eq!(after(&desk.seen(2), "--permission-mode"), None);
}

#[test]
fn a_program_that_does_not_resume_says_so_and_begins_nothing_new() {
    let desk = PanelDesk::new();
    let first = desk.new_talk();
    let before = desk.opens(&first).unwrap()["terminal"].clone();
    desk.waits("an answer", &before, is_answered);
    fs::write(
        desk.vault().with_file_name("home").join("resumes-nothing"),
        "",
    )
    .unwrap();
    let now = desk.opens(&desk.going_on(&first)).unwrap()["terminal"].clone();
    desk.waits("why", &now, |view| {
        serde_json::to_value(view).unwrap()["notBegun"] == "did-not-go-on"
    });
    assert_eq!(
        desk.view(&now, persons_words),
        ["one"],
        "what was read stays"
    );
    assert_eq!(desk.host.list().unwrap().len(), 2);
}

#[test]
fn a_run_without_tools_has_none() {
    let desk = PanelDesk::new();
    let mut quiet = desk.new_talk();
    quiet["run"] = json!({ "kind": "without-tools" });
    desk.opens(&quiet).unwrap();
    let seen = desk.seen(0);
    assert_eq!(after(&seen, "--tools"), Some(""));
    assert_eq!(after(&seen, "--disallowedTools"), Some("mcp__*"));
    assert_eq!(after(&seen, "--setting-sources"), Some(""));
    assert!(args(&seen).contains(&"--strict-mcp-config"));
    for says in [
        "DISABLE_ATTACHMENTS",
        "DISABLE_CLAUDE_MDS",
        "SKIP_PROMPT_HISTORY",
    ] {
        assert_eq!(seen["env"][format!("CLAUDE_CODE_{says}")], "1", "{says}");
    }
    assert!(
        seen["settings"]["permissions"]["deny"]
            .as_array()
            .unwrap()
            .contains(&json!("*"))
    );
}

#[test]
fn a_fix_that_is_discarded_takes_its_conversation_with_it() {
    let desk = PanelDesk::new();
    let mut first = desk.new_talk();
    first["run"] = json!({ "kind": "on-a-fix", "fix": "f1" });
    first["mode"] = json!("accepts-edits");
    let told = desk.opens(&first).unwrap();
    assert_eq!(told["fixCommands"], "in-a-sandbox");
    let of_it = told["terminal"].clone();
    desk.waits("an answer", &of_it, is_answered);
    let other = desk.opens(&desk.new_talk()).unwrap()["terminal"].clone();
    let seen = desk.seen(0);
    let rules = &seen["settings"]["permissions"];
    assert_eq!(rules["blockWritesOutsideWorkingDirectories"], true);
    let sandbox = &seen["settings"]["sandbox"];
    assert_eq!(sandbox["failIfUnavailable"], true);
    let closed = json!([desk.vault().join(".git")]);
    assert_eq!(sandbox["filesystem"]["denyWrite"], closed);
    let args = seen["args"].to_string();
    assert!(args.contains(r#""--setting-sources","""#), "{args}");
    assert!(args.contains(r#""--permission-mode","default""#), "{args}");
    assert_eq!(desk.reads.end_of_fix("f2"), Ok(()));
    assert!(desk.runs(&of_it));
    assert_eq!(desk.reads.end_of_fix("f1"), Ok(()));
    assert!(!desk.runs(&of_it) && desk.runs(&other));
}

#[test]
fn an_agent_is_not_ended_while_the_person_s_words_stand_in_its_terminal() {
    let desk = PanelDesk::ending_idle_after(Duration::from_millis(300));
    fs::write(
        desk.vault().with_file_name("home").join("bin/claude"),
        agent_programs::CLAUDE_WITH_A_LINE,
    )
    .unwrap();
    let terminal = desk.opens(&desk.new_talk()).unwrap()["terminal"].clone();
    let id = terminal.as_str().unwrap();
    desk.waits("a word", &terminal, |view| view.hears == Hears::Yes);
    desk.host.write(id, "half a sentence").unwrap();
    thread::sleep(Duration::from_millis(100));
    // It answers, and has nothing to do from here on.
    fs::write(
        desk.vault().with_file_name("home").join("does"),
        "goes on with the next\nfinishes\n",
    )
    .unwrap();
    desk.waits("an answer", &terminal, is_answered);
    thread::sleep(Duration::from_millis(900));
    assert!(desk.runs(&terminal));
    desk.host
        .write(id, &"\u{7f}".repeat("half a sentence".len()))
        .unwrap();
    until("the end", || !desk.runs(&terminal));
}

fn unseen(desk: &PanelDesk, run: &Value) -> Value {
    let asked = desk.new_talk();
    let run = Map::from_iter([("run".to_owned(), run.clone())]);
    let asked: Map<_, _> = asked
        .as_object()
        .unwrap()
        .clone()
        .into_iter()
        .chain(run)
        .collect();
    let told = desk.opens(&Value::Object(asked)).unwrap();
    told.get("terminal").cloned().unwrap()
}

/// It says nothing and asks nothing, so nothing but an end from here ends it.
const SILENT: &str = "#!/usr/bin/env node
sleep 1 while 1;
";

fn that_waits_for_ever(mut desk: PanelDesk) -> PanelDesk {
    desk.reads.ceilings = Ceilings {
        answer: Duration::from_secs(3600),
        round: Duration::from_secs(3600),
    };
    let claude = desk.vault().with_file_name("home").join("bin/claude");
    fs::write(claude, SILENT).unwrap();
    desk
}

#[test]
fn a_run_that_no_panel_shows_ends_at_its_own_ceiling_whatever_it_does() {
    let answers = json!({ "kind": "without-tools" });
    let round = json!({ "kind": "of-a-round", "mayChange": "pages" });
    for (ends, goes_on) in [(&answers, &round), (&round, &answers)] {
        let mut desk = that_waits_for_ever(PanelDesk::new());
        let ceiling = if ends == &answers {
            &mut desk.reads.ceilings.answer
        } else {
            &mut desk.reads.ceilings.round
        };
        *ceiling = Duration::from_millis(300);
        let shown = desk.opens(&desk.new_talk()).unwrap()["terminal"].clone();
        let other = unseen(&desk, goes_on);
        let it = unseen(&desk, ends);
        until("the end", || !desk.runs(&it));
        assert!(desk.runs(&shown) && desk.runs(&other));
    }
}

#[test]
fn a_page_that_goes_leaves_no_run_behind_that_no_panel_shows() {
    let desk = that_waits_for_ever(PanelDesk::new());
    let shown = desk.opens(&desk.new_talk()).unwrap()["terminal"].clone();
    let round = unseen(
        &desk,
        &json!({ "kind": "of-a-round", "mayChange": "pages" }),
    );
    assert!(desk.runs(&round));
    desk.reads.page_is_gone();
    until("the end", || !desk.runs(&round));
    assert!(desk.runs(&shown));
}

#[test]
fn a_page_that_goes_while_a_run_opens_leaves_none_behind() {
    let mut desk = that_waits_for_ever(PanelDesk::new());
    let pages = desk.reads.pages.clone();
    // The opening asks for Atlas's own server, and the page goes at that moment.
    desk.reads.app = Arc::new(OfTheApp {
        atlas_server: Box::new(move || {
            pages.one_goes();
            Some("/Atlas/mcp".into())
        }),
        ..nothing_of_the_app()
    });
    let opens = |run: Value| {
        let mut asked = desk.new_talk();
        asked["atlasServer"] = json!({ "kind": "the-folder", "sourceRoot": null });
        asked["run"] = run;
        desk.opens(&asked).unwrap()["terminal"].clone()
    };
    let shown = opens(json!({ "kind": "in-the-folder" }));
    let round = opens(json!({ "kind": "of-a-round", "mayChange": "pages" }));
    until("the end", || !desk.runs(&round));
    assert!(desk.runs(&shown));
}

#[test]
fn an_agent_is_not_ended_while_a_command_it_started_runs_or_nobody_can_tell() {
    let desk = PanelDesk::ending_idle_after(Duration::from_millis(300));
    let left = |terminal: &str| serde_json::to_value(desk.reads.left_running(terminal)).unwrap();
    desk.left_running(Some("vite"));
    let terminal = desk.opens(&desk.new_talk()).unwrap()["terminal"].clone();
    let id = terminal.as_str().unwrap();
    desk.waits("an answer", &terminal, is_answered);
    for (named, told) in [
        ("vite", json!({ "kind": "commands", "names": ["vite"] })),
        ("", json!({ "kind": "not-known" })),
    ] {
        desk.left_running(Some(named));
        thread::sleep(Duration::from_millis(900));
        assert!(desk.runs(&terminal), "{told}");
        assert_eq!(left(id), told);
    }
    desk.left_running(None);
    until("the end", || !desk.runs(&terminal));
    assert_eq!(left(id), json!({ "kind": "nothing" }));
}

#[test]
fn what_only_the_agent_says_goes_on_is_told_as_not_known() {
    let desk = PanelDesk::new();
    let terminal = desk.opens(&desk.new_talk()).unwrap()["terminal"].clone();
    let id = terminal.as_str().unwrap();
    desk.waits("an answer", &terminal, is_answered);
    assert_eq!(desk.reads.left_running(id), LeftRunning::Nothing {});
    let helper = json!([{ "id": "h", "type": "subagent", "status": "running" }]);
    desk.reports(
        0,
        &[
            json!({ "hook_event_name": "UserPromptSubmit", "prompt": "more" }),
            json!({ "hook_event_name": "Stop", "background_tasks": helper }),
        ],
    );
    until("it says so", || {
        desk.reads.left_running(id) == LeftRunning::NotKnown {}
    });
}
