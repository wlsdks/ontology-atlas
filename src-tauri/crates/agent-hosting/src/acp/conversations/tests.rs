//! Conversations the app holds, asked and pressed as the page does it. The program is a stand-in; the
//! judge, the undo, the act log and the vault are the app's own.

use std::path::Path;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use confined_files::fault_points::{Fault, FaultRun};
use serde_json::{Value, json};
use turn_engine::{Asking, RefusedBecause, Standing};

use super::DocumentCheck;
use super::facts::CheckDocument;
use super::held::{MOST_AGENTS, locked};
use super::start::add_to;
use super::test_support::*;
use crate::acp::session::held_program::End;
use crate::acp::test_support::MINT;
use granted_vault::begin_turn;

impl App {
    fn new(name: &str) -> Self {
        Self::checking(name, Arc::new(|_, _| DocumentCheck::NotOne))
    }

    fn checking(name: &str, check: CheckDocument) -> Self {
        Self::asked_by(|| MINT.caller(), name, check)
    }
}

fn refused(code: &str) -> Done {
    Err(code.to_string())
}

#[test]
fn an_agent_is_opened_with_what_the_page_handed_over() {
    let mut app = App::new("opened");
    let started = app.act("agent_start", &app.start_asked()).unwrap();
    app.speaks = Some(app.listeners.recv_timeout(PATIENCE).unwrap());
    let info = app.answers("initialize", &json!({ "protocolVersion": 1 }));
    assert_eq!(info["clientInfo"]["title"], "Ontology Atlas");
    let opened = app.writes("the opening", |line| line["method"] == "session/new");
    let server = &opened["params"]["mcpServers"][0];
    assert_eq!(server["name"], "atlas");
    // The value goes in as the line leaves the app, never into the conversation.
    assert!(opened.to_string().contains("connector:one"), "{opened}");
    let vault = app.vault.to_string_lossy();
    assert_eq!(opened["params"]["cwd"], *vault);
    assert!(
        started["shown"]["conversation"]
            .as_str()
            .unwrap()
            .starts_with("talk-")
    );
    let log = app.log();
    assert!(log.contains("agent_start"), "{log}");
    assert!(
        !log.contains(&*vault),
        "a line of the log holds a path: {log}"
    );
}

#[test]
fn a_note_an_agent_writes_goes_unasked_leaves_its_line_and_can_be_undone() {
    let mut app = App::new("note");
    let talk = app.opens(&app.start_asked());
    app.asks(&talk, "Improve the note.").unwrap();
    let prompt = app.prompted();
    let note = app.vault.join("note.md");
    app.wants(7, "Write", &note);
    assert_eq!(app.answered(7), "allow");
    assert_eq!(app.cards(&talk), 0);
    std::fs::write(&note, "after\n").unwrap();
    app.updates(&json!({
        "sessionUpdate": "tool_call_update", "toolCallId": "call-7", "status": "completed",
    }));
    assert!(
        app.conversations.hold(SESSION),
        "a reload would end its undo"
    );
    app.turn_ends(&talk, &prompt);
    until("the change is in the undo", || {
        app.undoable(SESSION) == ["note.md"]
    });
    let log = app.log();
    assert!(
        log.contains("request_answer") && log.contains("applies"),
        "{log}"
    );
    assert!(
        !log.contains("note.md") && !log.contains("Improve"),
        "{log}"
    );
}

#[test]
fn no_write_goes_unasked_where_no_page_keeps_its_record() {
    let mut app = App::new("no-page");
    let talk = app.opens(&app.start_asked());
    app.asks(&talk, "Improve the note.").unwrap();
    app.prompted();
    let note = app.vault.join("note.md");
    app.conversations.page_gone("main");
    app.wants(7, "Write", &note);
    let card = app.card(&talk);

    assert_eq!(app.shown(&talk)["view"]["cards"][0]["id"], card);
    app.presses(&talk, card, "allow").unwrap();
    assert_eq!(app.answered(7), "allow");
    app.wants(8, "Write", &note);
    assert_eq!(app.answered(8), "allow", "a page shows it again");
    assert_eq!(app.cards(&talk), 0);
}

#[test]
fn what_is_outside_the_vault_waits_for_the_person_and_one_press_answers_it() {
    let mut app = App::new("outside");
    let talk = app.opens(&app.start_asked());
    app.asks(&talk, "Go.").unwrap();
    app.wants(7, "Write", Path::new("/elsewhere/a.md"));
    let card = app.card(&talk);
    assert_eq!(
        app.presses(&talk, card, "made-up"),
        refused("request-not-offered")
    );
    assert_eq!(
        app.presses(&talk, card + 1, "allow"),
        refused("request-not-open")
    );
    app.presses(&talk, card, "allow").unwrap();
    assert_eq!(app.answered(7), "allow");
    assert_eq!(
        app.presses(&talk, card, "reject"),
        refused("request-not-open")
    );
    let log = app.log();
    assert!(
        !log.contains("elsewhere"),
        "a line of the log holds a path: {log}"
    );
}

#[test]
fn every_write_asks_from_the_moment_the_person_says_so_in_what_begins_later_too() {
    let mut app = App::new("asking");
    app.cue("agents_asking", &json!({ "everyWrite": true }));
    let talk = app.opens(&app.start_asked());
    app.asks(&talk, "Go.").unwrap();
    app.wants(7, "Write", &app.vault.join("note.md"));
    let card = app.card(&talk);
    app.presses(&talk, card, "reject").unwrap();
    assert_eq!(app.answered(7), "reject");
}

#[test]
fn the_setting_ends_the_agents_no_page_holds_as_it_goes_on() {
    let app = App::new("orphans");
    let ended = || app.programs.orphans_ended.load(Ordering::Relaxed);
    app.cue("agents_asking", &json!({ "everyWrite": false }));
    assert_eq!(ended(), 0, "one that works by the rule was ended");
    app.cue("agents_asking", &json!({ "everyWrite": true }));
    assert_eq!(ended(), 1);
}

#[test]
fn a_program_that_a_file_lets_write_is_ended_once_every_write_asks() {
    let mut app = App::new("kept-allow");
    app.programs.keeps_an_allow.store(true, Ordering::Relaxed);
    let talk = app.opens(&app.start_asked());
    app.asks(&talk, "Go.").unwrap();
    assert!(locked(&app.programs.ended).is_empty());

    app.cue("agents_asking", &json!({ "everyWrite": true }));
    app.stands(&talk, Standing::NoProgram);
    until("[R-TURN-14] the program is ended", || {
        *locked(&app.programs.ended) == ["program-1"]
    });
    assert_eq!(app.asks(&talk, "Go on."), refused("prompt-not-open"));

    // The next one is told, so it asks about what the file keeps.
    app.programs.keeps_an_allow.store(false, Ordering::Relaxed);
    let mut again = app.start_asked();
    again["conversation"] = json!(talk);
    assert_eq!(app.opens(&again), talk);
    assert_eq!(
        *locked(&app.programs.asking),
        [Asking::ByTheRule, Asking::EveryWrite]
    );
    app.asks(&talk, "Go on.").unwrap();

    // Another program may add one to the file at any time.
    let prompt = app.prompted();
    app.turn_ends(&talk, &prompt);
    app.programs.keeps_an_allow.store(true, Ordering::Relaxed);
    assert_eq!(app.asks(&talk, "And on."), refused("prompt-not-open"));
    app.stands(&talk, Standing::NoProgram);
}

/// Once every write asks, a file that cannot be read counts as one that allows, for the next program too.
#[test]
fn a_new_program_that_may_still_write_unasked_ends_and_the_conversation_says_why() {
    let mut app = App::new("allows-unknown");
    app.cue("agents_asking", &json!({ "everyWrite": true }));
    app.programs.keeps_an_allow.store(true, Ordering::Relaxed);
    let started = app.act("agent_start", &app.start_asked()).unwrap();
    let talk = started["shown"]["conversation"].as_str().unwrap();
    assert_eq!(
        app.shown(talk)["view"]["phase"],
        json!({ "kind": "broken", "trouble": { "kind": "allows-unknown" } }),
        "a screen that wants an agent takes one that only rests for one to start again, without end"
    );
    until("[R-TURN-14] the program is ended", || {
        *locked(&app.programs.ended) == ["program-1"]
    });
    app.writes("the greeting", |line| line["method"] == "initialize");
    drop(app.listeners.recv_timeout(PATIENCE).unwrap());

    // The person repaired the file and tries again.
    app.programs.keeps_an_allow.store(false, Ordering::Relaxed);
    let mut again = app.start_asked();
    again["conversation"] = json!(talk);
    app.opens(&again);
    app.asks(talk, "Go.").unwrap();
}

#[test]
fn no_agent_starts_while_the_one_before_it_is_being_ended() {
    let mut app = App::new("still-ending");
    app.programs.keeps_an_allow.store(true, Ordering::Relaxed);
    let talk = app.opens(&app.start_asked());
    app.programs
        .takes_long_to_end
        .store(true, Ordering::Relaxed);
    app.cue("agents_asking", &json!({ "everyWrite": true }));
    app.stands(&talk, Standing::NoProgram);
    app.programs.keeps_an_allow.store(false, Ordering::Relaxed);

    let mut again = app.start_asked();
    again["conversation"] = json!(talk);
    let offer = app.acts.offer("agent_start", &again).unwrap();
    let started = || app.programs.started.load(Ordering::SeqCst);
    std::thread::scope(|scope| {
        let press = json!({ "act": "agent_start", "id": offer["id"] });
        let acts = &app.acts;
        let pressed = scope.spawn(move || acts.pressed(&press).unwrap());
        until("the start waits for the end or is over", || {
            locked(&app.programs.ways).len() == 2 || started() == 2
        });
        assert_eq!(
            started(),
            1,
            "[S17] an agent started beside one still being ended"
        );
        app.programs
            .takes_long_to_end
            .store(false, Ordering::Relaxed);
        assert_eq!(pressed.join().unwrap()[0]["kind"], "done");
    });
    assert_eq!(started(), 2);
}

/// [R-LIFE-8] An End that was offered for the agent before asks again, and reaches the one that runs.
#[test]
fn an_end_offered_before_a_start_ends_the_new_agent_only_once_it_is_offered_again() {
    let mut app = App::new("end-waits-for-a-start");
    let talk = app.opens(&app.start_asked());
    let beside = app.opens(&app.start_asked());
    let _speaks_beside = app.speaks.take();
    let end = json!({ "conversation": talk, "keeps": "nothing", "how": "asked" });
    let offered = app.acts.offer("agent_end", &end).unwrap();
    app.programs.reads_nothing.store(true, Ordering::Relaxed);
    app.told("agent_prompt", &asked_for(&talk, "Go.")).unwrap();
    app.stands(&talk, Standing::NoProgram);
    app.programs.reads_nothing.store(false, Ordering::Relaxed);
    let mut again = app.start_asked();
    again["conversation"] = json!(talk);
    app.opens(&again);
    locked(&app.programs.ended).clear();

    let press = json!({ "act": "agent_end", "id": offered["id"] });
    let ends = app.acts.pressed(&press).unwrap();
    assert_eq!(ends[0]["failure"]["code"], "target-changed");
    assert!(locked(&app.programs.ended).is_empty());
    app.act("agent_end", &end).unwrap();
    let mut ended = locked(&app.programs.ended).clone();
    ended.dedup();
    assert_eq!(ended, ["program-3"], "another agent was ended");
    assert_eq!(app.listed(), [json!(beside)]);
}

#[test]
fn no_agent_starts_beside_one_that_took_no_line_and_could_not_be_ended() {
    let mut app = App::new("cannot-be-ended");
    let talk = app.opens(&app.start_asked());
    app.programs.reads_nothing.store(true, Ordering::Relaxed);
    app.programs.cannot_be_ended.store(true, Ordering::Relaxed);
    app.told("agent_prompt", &asked_for(&talk, "Go.")).unwrap();
    app.stands(&talk, Standing::NoProgram);

    let mut again = app.start_asked();
    again["conversation"] = json!(talk);
    assert_eq!(
        app.act("agent_start", &again),
        refused("agent-still-runs"),
        "[S17] nobody knows that the one before has ended"
    );
    assert_eq!(app.programs.started.load(Ordering::SeqCst), 1);
    let places: Vec<_> = (0..MOST_AGENTS)
        .map_while(|_| app.conversations.take_a_place())
        .collect();
    assert_eq!(places.len(), MOST_AGENTS - 1, "[Q16] it has a place still");
    drop(places);

    app.programs.reads_nothing.store(false, Ordering::Relaxed);
    app.programs.cannot_be_ended.store(false, Ordering::Relaxed);
    app.opens(&again);
}

#[test]
fn asking_before_every_write_reaches_each_turn_that_is_open() {
    let mut app = App::new("asking-each");
    let note = app.vault.join("note.md");
    let one = app.opens(&app.start_asked());
    app.asks(&one, "Go.").unwrap();
    app.wants(5, "Write", &note);
    assert_eq!(app.answered(5), "allow");
    let first = app.speaks.take();
    app.session = "of-the-other";
    // Two open turns of one vault share no undo, so the second would ask anyway.
    let vault = app.vault.join("inner");
    std::fs::create_dir(&vault).unwrap();
    let mut elsewhere = app.start_asked();
    elsewhere["vaultPath"] = json!(vault);
    let another = app.opens(&elsewhere);
    app.asks(&another, "Go.").unwrap();
    let its_note = vault.join("note.md");
    app.wants(6, "Write", &its_note);
    assert_eq!(app.answered(6), "allow");

    app.cue("agents_asking", &json!({ "everyWrite": true }));
    app.wants(7, "Write", &its_note);
    app.card(&another);
    // Kept: a program nobody listens to has ended.
    let _second = std::mem::replace(&mut app.speaks, first);
    app.session = SESSION;
    app.wants(8, "Write", &note);
    app.card(&one);
    assert_eq!(
        [app.cards(&one), app.cards(&another)],
        [1, 1],
        "[R-TURN-14] an open turn still writes without asking: tell every live conversation"
    );
}

#[test]
fn a_conversation_whose_task_fails_is_let_go_and_its_program_ended() {
    let mut app = App::new("failed-task");
    let talk = app.opens(&app.start_asked());
    let fails = async { panic!("planted") };
    let failing = tauri::async_runtime::handle().inner().spawn(fails);
    app.conversations.watch(talk.clone(), failing);
    until("its program ended", || {
        let ended = app.programs.ended.lock().unwrap();
        ended.iter().any(|session| session == "program-1")
    });
    assert!(
        app.conversations.get(&talk).is_none(),
        "[R-TURN-2] a conversation outlived its task: let it go and end its agent"
    );
}

#[test]
fn a_document_atlas_refuses_goes_back_to_the_agent_without_a_card() {
    let problems = agent_protocol::Json::written(&json!([{ "code": "ruling-changed" }])).unwrap();
    let refused = RefusedBecause::Problems { problems };
    let check: CheckDocument = Arc::new(move |_, _| DocumentCheck::Refused(refused.clone()));
    let mut app = App::checking("document", check);
    let talk = app.opens(&app.start_asked());
    app.asks(&talk, "Go.").unwrap();
    app.wants(7, "Write", &app.vault.join("organization/roles/lead.md"));
    assert_eq!(app.answered(7), "reject");
    assert_eq!(app.cards(&talk), 0);
}

#[test]
fn a_stop_needs_no_offer_and_stops_the_turn_that_was_seen_alone() {
    let mut app = App::new("stop");
    let talk = app.opens(&app.start_asked());
    let sent = app.asks(&talk, "Go.").unwrap();
    let turn = &sent["did"]["turn"];
    assert_eq!(app.asks(&talk, "And more."), refused("prompt-turn-open"));
    let stop = |turn: u64| json!({ "conversation": talk, "turn": turn });
    let running = turn.as_u64().expect("the turn");
    app.cue("agent_turn_stop", &stop(running + 1));
    app.wants(7, "Write", &app.vault.join("note.md"));
    assert_eq!(app.answered(7), "allow");
    app.cue("agent_turn_stop", &stop(running));
    app.writes("the stop", |line| line["method"] == "session/cancel");
}

#[test]
fn a_program_that_did_not_start_or_ended_leaves_the_conversation_to_be_started_again() {
    let mut app = App::new("again");
    app.programs.refuses_to_start.store(true, Ordering::Relaxed);
    let (shown, end) = app.told("agent_start", &app.start_asked()).unwrap();
    assert_eq!(end["failure"]["code"], "agent-program-failed", "{end}");
    let talk = shown["conversation"].clone();
    app.programs
        .refuses_to_start
        .store(false, Ordering::Relaxed);

    let mut again = app.start_asked();
    again["conversation"] = talk.clone();
    assert_eq!(app.opens(&again), talk);
    let talk = talk.as_str().unwrap();
    let twice = app.act("agent_start", &again);
    assert_eq!(twice, refused("agent-already-runs"));

    app.ends_by_itself();
    app.stands(talk, Standing::NoProgram);
    assert_eq!(app.asks(talk, "Go."), refused("prompt-not-open"));
    app.opens(&again);
    let program = app.conversations.get(talk).unwrap().program.get().unwrap();
    assert_eq!(program.session, "program-2");

    again["runtime"] = json!("codex-acp");
    let other = app.act("agent_start", &again);
    assert_eq!(other, refused("agent-another-conversation"));
}

#[test]
fn an_end_keeps_what_was_said_or_nothing_and_a_closed_window_keeps_nothing() {
    let mut app = App::new("end");
    let talk = app.opens(&app.start_asked());
    let end = |keeps: &str| json!({ "conversation": talk, "keeps": keeps, "how": "asked" });
    app.act("agent_end", &end("what-was-said")).unwrap();
    assert_eq!(*app.programs.ended.lock().unwrap(), ["program-1"]);
    assert!(app.conversations.get(&talk).is_some());
    app.act("agent_end", &end("nothing")).unwrap();
    assert!(app.conversations.get(&talk).is_none());
    assert_eq!(
        app.act("agent_end", &end("nothing")),
        refused("conversation-gone")
    );

    let another = app.opens(&app.start_asked());
    app.conversations.window_closed("another-window");
    assert!(app.conversations.get(&another).is_some());
    app.conversations.window_closed("main");
    assert!(app.conversations.get(&another).is_none());
    assert!(!app.conversations.hold(SESSION));
}

/// [Q16] Each agent is some hundred megabytes, so one past the limit is refused by name.
#[test]
fn no_more_agents_start_than_may_run_and_one_that_ended_makes_room() {
    let mut app = App::new("too-many");
    let talk = app.opens(&app.start_asked());
    let places: Vec<_> = (1..MOST_AGENTS)
        .map(|_| app.conversations.take_a_place().unwrap())
        .collect();
    let asked = app.start_asked();
    assert_eq!(app.act("agent_start", &asked), refused("agent-too-many"));
    assert_eq!(app.conversations.all().len(), 1, "it left a conversation");
    assert_eq!(app.programs.started.load(Ordering::SeqCst), 1);
    let end = json!({ "conversation": talk, "keeps": "nothing", "how": "asked" });
    app.act("agent_end", &end).unwrap();
    app.opens(&asked);
    drop(places);
}

#[test]
fn an_agent_that_went_on_and_ended_later_makes_room() {
    let mut app = App::new("ended-later");
    let talk = app.opens(&app.start_asked());
    let places = |app: &App| {
        let places = (0..MOST_AGENTS).map_while(|_| app.conversations.take_a_place());
        places.collect::<Vec<_>>().len()
    };
    app.programs.does_not_listen.store(true, Ordering::Relaxed);
    let end = json!({ "conversation": talk, "keeps": "nothing", "how": "asked" });
    let (_, told) = app.told("agent_end", &end).unwrap();
    assert_eq!(told["kind"], "unknown");
    assert_eq!(places(&app), MOST_AGENTS - 1, "[Q16] it runs still");
    app.ends_by_itself();
    app.stands(&talk, Standing::NoProgram);
    assert_eq!(places(&app), MOST_AGENTS, "[Q16] it has a place for ever");
}

#[test]
fn a_page_that_was_loaded_again_is_told_how_long_the_turn_has_gone_on() {
    let mut app = App::new("goes-on-for");
    let talk = app.opens(&app.start_asked());
    let works_for = |app: &App| app.held()[0]["worksForMs"].clone();
    assert_eq!(works_for(&app), Value::Null, "no turn is open");
    app.asks(&talk, "Improve the note.").unwrap();
    app.prompted();
    let held = app.conversations.get(&talk).unwrap();
    until("a turn is open", || locked(&held.known).open_turn.is_some());
    let long_ago = Instant::now().checked_sub(Duration::from_secs(20)).unwrap();
    locked(&held.known).open_turn.as_mut().unwrap().began = long_ago;
    app.wants(7, "Write", &std::env::temp_dir().join("outside.md"));
    app.card(&talk);
    let told = works_for(&app).as_u64().unwrap();
    assert!(told >= 20_000, "a card began the turn anew: {told}");
}

/// [R-LIFE-8] The person's End asks. By force it ends only what was asked, still runs, and is ended again.
#[test]
fn an_agent_that_does_not_listen_is_told_to_run_still_and_ends_at_once_only_when_asked_again() {
    let mut app = App::new("does-not-listen");
    let talk = app.opens(&app.start_asked());
    let end = |how: &str| json!({ "conversation": talk, "keeps": "nothing", "how": how });
    assert_eq!(
        app.act("agent_end", &end("at-once")),
        refused("agent-not-asked-yet")
    );
    app.programs.does_not_listen.store(true, Ordering::Relaxed);
    let (_, told) = app.told("agent_end", &end("asked")).unwrap();
    assert_eq!(
        told["kind"], "unknown",
        "[R-LIFE-8] an agent that still runs was told as ended"
    );
    let held = app.conversations.get(&talk);
    assert!(held.is_some(), "nobody could end it again");
    assert_eq!(*locked(&app.programs.ways), [End::Asked]);

    let (_, told) = app.told("agent_end", &end("at-once")).unwrap();
    assert_eq!(told["kind"], "done");
    assert_eq!(locked(&app.programs.ways)[..2], [End::Asked, End::AtOnce]);
    assert!(app.conversations.get(&talk).is_none());
}

/// [R-LIFE-8] Between the two requests of an End, and while either of them runs.
#[test]
fn a_conversation_that_is_ending_is_held_and_nothing_goes_on_in_it_without_a_person() {
    let mut app = App::new("ending");
    let talk = app.opens(&app.start_asked());
    assert_eq!(app.listed(), [json!(talk)]);
    app.asks(&talk, "Improve the note.").unwrap();
    let prompt = app.prompted();
    app.programs.does_not_listen.store(true, Ordering::Relaxed);
    let was_held = Arc::new(AtomicBool::new(false));
    let (conversations, name, seen) = (
        app.conversations.clone(),
        talk.clone(),
        Arc::clone(&was_held),
    );
    *locked(&app.programs.meanwhile) = Some(Box::new(move || {
        let is_held = conversations.get(&name).is_some_and(|it| it.is_ending());
        seen.store(is_held, Ordering::Relaxed);
    }));
    let end = json!({ "conversation": talk, "keeps": "nothing", "how": "asked" });
    let (_, told) = app.told("agent_end", &end).unwrap();
    assert_eq!(told["kind"], "unknown");
    assert!(
        was_held.load(Ordering::Relaxed),
        "[R-LIFE-8] no setting and no reload reached it while it was asked to end"
    );

    assert!(app.listed().is_empty(), "a reload would take it back");
    app.wants(7, "Write", &app.vault.join("note.md"));
    let card = app.card(&talk);
    app.presses(&talk, card, "reject").unwrap();
    assert_eq!(app.answered(7), "reject");
    app.turn_ends(&talk, &prompt);
    assert_eq!(app.asks(&talk, "Go on."), refused("prompt-not-open"));
}

#[test]
fn what_a_page_was_ending_ends_for_good_when_that_page_goes_wherever_the_end_stood() {
    let mut app = App::new("page-gone");
    app.programs.does_not_listen.store(true, Ordering::Relaxed);
    let end = |talk: &str| json!({ "conversation": talk, "keeps": "nothing", "how": "asked" });
    let ended_for_good = |app: &App, ways: usize| {
        until("nobody is left to end it, so Atlas does", || {
            let told = locked(&app.programs.ways);
            told.len() == ways && told.last() == Some(&End::ForGood)
        });
    };
    let between = app.opens(&app.start_asked());
    app.told("agent_end", &end(&between)).unwrap();
    app.conversations.page_gone("another-window");
    assert!(app.conversations.get(&between).is_some());
    app.conversations.page_gone("main");
    assert!(app.conversations.get(&between).is_none());
    ended_for_good(&app, 2);

    let during = app.opens(&app.start_asked());
    let conversations = app.conversations.clone();
    let goes: Meanwhile = Box::new(move || conversations.page_gone("main"));
    *locked(&app.programs.meanwhile) = Some(goes);
    app.told("agent_end", &end(&during)).unwrap();
    assert!(app.conversations.get(&during).is_none());
    ended_for_good(&app, 4);

    let before = app.opens(&app.start_asked());
    let offered = app.acts.offer("agent_end", &end(&before)).unwrap();
    app.conversations.page_gone("main");
    let kept = app.conversations.get(&before).is_some();
    assert!(kept, "nobody had begun to end it");
    let press = json!({ "act": "agent_end", "id": offered["id"] });
    app.acts.pressed(&press).unwrap();
    assert!(app.conversations.get(&before).is_none());
    ended_for_good(&app, 6);
}

/// macOS answers `EPERM` for a group of which only exited programs are left, and Windows ends no other way.
#[test]
fn an_agent_whose_end_failed_can_be_ended_by_force() {
    let mut app = App::new("ask-fails");
    let talk = app.opens(&app.start_asked());
    app.programs.asks_fail.store(true, Ordering::Relaxed);
    let end = |how: &str| json!({ "conversation": talk, "keeps": "nothing", "how": how });
    let (_, told) = app.told("agent_end", &end("asked")).unwrap();
    assert_eq!(told["kind"], "unknown");
    let forced = app.act("agent_end", &end("at-once"));
    assert!(forced.is_ok(), "[R-LIFE-8] nobody could end it: {forced:?}");
    assert!(app.conversations.get(&talk).is_none());
}

/// [Q16] The one that starts is seen by a count that began before and ends after.
#[test]
fn an_agent_that_starts_to_run_while_the_places_are_counted_is_not_missed() {
    let mut app = App::new("counted");
    app.opens(&app.start_asked());
    // Without this end of it the first program is gone.
    let _first_runs = app.speaks.take();
    app.session = "the-name-of-the-second";
    app.opens(&app.start_asked());
    let mut places: Vec<_> = (2..MOST_AGENTS)
        .map(|_| app.conversations.take_a_place().unwrap())
        .collect();
    let [counted_first, counted_last]: [_; 2] = app.conversations.all().try_into().ok().unwrap();
    // It has its place still, and no program yet.
    locked(&counted_first.known).standing = Standing::NoProgram;
    places.push(app.conversations.take_a_place().unwrap());
    let is_at_the_last = locked(&counted_last.known);
    let conversations = app.conversations.clone();
    let asks = std::thread::spawn(move || conversations.take_a_place().is_some());
    std::thread::sleep(Duration::from_millis(300));
    locked(&counted_first.known).standing = Standing::Starting;
    drop(places.pop());
    drop(is_at_the_last);
    assert!(!asks.join().unwrap(), "[Q16] one more than may run started");
}

#[test]
fn a_change_of_a_document_nobody_could_check_waits_for_the_person() {
    let mut app = App::checking("unread", Arc::new(|_, _| DocumentCheck::Unread));
    let talk = app.opens(&app.start_asked());
    app.asks(&talk, "Go.").unwrap();
    app.wants(7, "MultiEdit", &app.vault.join("note.md"));
    let card = app.card(&talk);
    app.presses(&talk, card, "reject").unwrap();
    assert_eq!(app.answered(7), "reject");
}

#[test]
fn a_write_whose_undo_was_closed_by_another_waits_for_the_person() {
    let mut app = App::new("undo-taken");
    let talk = app.opens(&app.start_asked());
    app.asks(&talk, "Go.").unwrap();
    app.prompted();
    // As a second program on the same conversation does.
    begin_turn(&app.vault.to_string_lossy(), SESSION, false).unwrap();
    let note = app.vault.join("note.md");
    app.wants(7, "Write", &note);
    let card = app.card(&talk);
    app.presses(&talk, card, "allow").unwrap();
    assert_eq!(app.answered(7), "allow");
}

#[test]
fn no_word_a_program_chose_reaches_the_log() {
    let mut app = App::new("words");
    let talk = app.opens(&app.start_asked());
    app.asks(&talk, "Go.").unwrap();
    app.wants(7, "Write", Path::new("/elsewhere/a.md"));
    let card = app.card(&talk);
    let of_the_program = "/Users/someone/salary.md";
    let pressed = app.presses(&talk, card, of_the_program);
    assert_eq!(pressed, refused("request-not-offered"));
    let model = json!({ "kind": "model", "model": of_the_program });
    let chosen = json!({ "conversation": talk, "of": model });
    drop(app.act("agent_choice", &chosen));
    let log = app.log();
    assert!(
        log.contains("agent_choice") && !log.contains("salary"),
        "{log}"
    );
}

#[test]
fn a_press_offered_to_a_window_that_was_closed_starts_nothing() {
    let app = App::new("closed-window");
    let offer = app.acts.offer("agent_start", &app.start_asked()).unwrap();
    app.conversations.window_closed("main");
    let pressed = app
        .acts
        .pressed(&json!({ "act": "agent_start", "id": offer["id"] }));
    assert!(app.conversations.all().is_empty(), "{pressed:?}");
    assert_eq!(app.programs.started.load(Ordering::SeqCst), 0);
}

#[test]
fn an_agent_can_be_ended_on_a_disk_without_room_for_the_line() {
    let mut app = App::new("full-disk");
    let talk = app.opens(&app.start_asked());
    let _full = FaultRun::under(app.data.path(), 0, Fault::DiskFull);
    app.act("agent_prompt", &json!({ "conversation": talk, "text": "Go.", "shown": null, "author": "person", "readsOnly": false, "isOnTheOrganization": false, "wantsLargeAnswers": false }))
        .unwrap_err();
    app.act(
        "agent_end",
        &json!({ "conversation": talk, "keeps": "what-was-said", "how": "asked" }),
    )
    .unwrap();
    assert_eq!(*app.programs.ended.lock().unwrap(), ["program-1"]);
}

#[test]
fn what_starts_the_agent_of_a_fix_keeps_what_the_page_asked_it_to_tell() {
    let object = |value: Value| value.as_object().unwrap().clone();
    let mut told = object(json!({ "claudeCode": { "emitRawSDKMessages": [] }, "other": 1 }));
    let of_the_fix = json!({ "claudeCode": { "options": { "sandbox": true } } });
    add_to(&mut told, object(of_the_fix));
    let both = json!({
        "claudeCode": { "emitRawSDKMessages": [], "options": { "sandbox": true } }, "other": 1,
    });
    assert_eq!(Value::from(told), both);
}
