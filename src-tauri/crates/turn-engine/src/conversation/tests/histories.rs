//! A conversation the program tells again.

use super::programs::claude;
use super::*;

fn loading(remembered: Vec<Remembered>) -> Chat {
    let mut chat = Chat::new(claude());
    let session = SessionId::new(SESSION);
    let mut beginning = beginning(Resume::Session(session), Asking::ByTheRule);
    beginning.remembered = remembered;
    chat.begin(beginning);
    chat
}

fn message(kind: &str, id: &str, text: &str) -> Value {
    let mut update = chunk(kind, text);
    update["messageId"] = json!(id);
    update
}

fn ended(text: &str, repeat: usize, how: EndedEarly) -> Remembered {
    Remembered {
        session: SessionId::new(SESSION),
        what: Memory::EndedEarly(EndedRequest {
            text: text.to_string(),
            repeat,
            how,
            has_begun: false,
        }),
    }
}

#[test]
fn a_history_is_shown_whole_once_the_load_is_answered() {
    let mut chat = loading(Vec::new());
    chat.updates(message("user_message_chunk", "a", "Light"));
    chat.updates(message("user_message_chunk", "a", "the lamp."));
    chat.updates(message("agent_message_chunk", "b", "Li"));
    chat.updates(message("agent_message_chunk", "b", "t."));
    chat.updates(message("agent_message_chunk", "c", "It glows."));
    assert_eq!(chat.view().rows.last(), None);
    chat.opens();
    let rows = ["person: Light\nthe lamp.", "agent: Lit.\n\nIt glows."];
    assert_eq!(words(&chat), rows);
    let told = chat.published.iter().filter(|published| {
        matches!(
            published,
            Change::Row {
                change: RowChange::Told { .. }
            }
        )
    });
    assert_eq!(told.count(), 1);
}

#[test]
fn a_call_the_history_leaves_open_is_interrupted() {
    let mut chat = loading(Vec::new());
    chat.updates(chunk("user_message_chunk", "Go."));
    for (call, status) in [("a", "completed"), ("b", "in_progress"), ("c", "pending")] {
        chat.updates(json!({
            "sessionUpdate": "tool_call", "toolCallId": call, "title": call, "status": status,
        }));
    }
    chat.opens();
    let states: Vec<_> = chat
        .calls_shown()
        .iter()
        .map(|call| call.state.clone())
        .collect();
    let interrupted = CallState::Interrupted;
    assert_eq!(
        states,
        [CallState::Completed, interrupted.clone(), interrupted]
    );
    assert!(
        chat.calls_shown()
            .iter()
            .all(|call| call.told == Told::InHistory)
    );
}

#[test]
fn a_history_told_after_the_answer_reads_the_same_and_closes_at_the_next_request() {
    let mut chat = loading(Vec::new());
    chat.opens();
    chat.updates(chunk("user_message_chunk", "Go."));
    chat.updates(json!({ "sessionUpdate": "tool_call", "toolCallId": "a", "title": "Read" }));
    chat.updates(json!({ "sessionUpdate": "tool_call", "toolCallId": "a", "title": "Read it" }));
    assert_eq!(words(&chat), ["person: Go.", "call: Read it Pending"]);
    chat.asks("More.");
    assert_eq!(chat.calls_shown()[0].state, CallState::Interrupted);
    chat.updates(chunk("user_message_chunk", "nobody said this"));
    assert_eq!(chat.view().rows.iter().count(), 3);
}

#[test]
fn an_answer_that_ended_early_is_marked_again() {
    let mut chat = loading(vec![
        ended("Go.", 1, EndedEarly::Stopped),
        ended("More.", 0, EndedEarly::Stopped),
        ended("Go.", 0, EndedEarly::Failed),
    ]);
    for (request, answer) in [("Go.", "One."), ("Go.", "Two."), ("More.", "")] {
        chat.updates(chunk("user_message_chunk", request));
        chat.updates(chunk("agent_message_chunk", answer));
    }
    chat.opens();
    let mark = |how| format!("remark: {:?}", Remark::EndedEarly { how });
    let failed = mark(EndedEarly::Failed);
    let stopped = mark(EndedEarly::Stopped);
    let unanswered = mark(EndedEarly::StoppedBeforeAnswer);
    let rows = [
        "person: Go.",
        "agent: One.",
        &failed,
        "person: Go.",
        "agent: Two.",
        &stopped,
        "person: More.",
        &unanswered,
    ];
    assert_eq!(words(&chat), rows);
}

#[test]
fn a_turn_that_ended_early_is_remembered_by_its_words_and_repeat() {
    let mut chat = resting(Asking::ByTheRule);
    for _ in 0..2 {
        chat.asks("Go.");
        chat.stops();
        chat.ends_turn("cancelled");
    }
    let last = chat.effects.iter().rev().find_map(|effect| match effect {
        Effect::Remember(remembered) => Some(remembered.clone()),
        _ => None,
    });
    assert_eq!(last, Some(ended("Go.", 1, EndedEarly::Stopped)));
}

#[test]
fn a_stop_after_an_allow_never_reads_as_nothing_written() {
    let mut chat = resting(Asking::ByTheRule);
    chat.asks("Go.");
    let ask = chat.wants_to_write(7, "one.txt");
    chat.shows_card(ask);
    chat.answers_card(ask, "allow");
    chat.stops();
    chat.ends_turn("cancelled");
    let remembered = chat.effects.iter().filter_map(|effect| match effect {
        Effect::Remember(remembered) => Some(remembered.clone()),
        _ => None,
    });
    // The program tells the request again, and nothing of the call that never ended.
    let mut again = loading(remembered.collect());
    again.updates(chunk("user_message_chunk", "Go."));
    again.opens();
    let how = EndedEarly::Stopped;
    let stopped = format!("remark: {:?}", Remark::EndedEarly { how });
    assert_eq!(words(&again), ["person: Go.", &stopped]);
}

#[test]
fn rows_on_the_screen_stay_as_they_were_until_the_next_request_marks_the_one_before() {
    let mut chat = resting(Asking::ByTheRule);
    chat.asks("Go.");
    chat.ends(ProgramEnd::ByItself);
    let remembered: Vec<Remembered> = chat
        .effects
        .iter()
        .filter_map(|effect| match effect {
            Effect::Remember(remembered) => Some(remembered.clone()),
            _ => None,
        })
        .collect();
    let failed = ended("Go.", 0, EndedEarly::Failed);
    assert_eq!(remembered.last(), Some(&failed));
    let mut again = beginning(Resume::Session(SessionId::new(SESSION)), Asking::ByTheRule);
    again.remembered = remembered;
    chat.begin(again);
    chat.updates(chunk("user_message_chunk", "Go."));
    chat.opens();
    let how = EndedEarly::Failed;
    let failed = format!("remark: {:?}", Remark::EndedEarly { how });
    assert_eq!(words(&chat), ["person: Go."]);
    chat.asks("Go on.");
    assert_eq!(words(&chat), ["person: Go.", &failed, "person: Go on."]);
}

#[test]
fn a_stop_mark_of_the_program_is_nobodys_words() {
    let mut chat = loading(Vec::new());
    chat.updates(chunk("user_message_chunk", "Go."));
    chat.updates(chunk("user_message_chunk", "[Request interrupted by user]"));
    chat.updates(chunk("user_message_chunk", "Go on."));
    chat.opens();
    assert_eq!(words(&chat), ["person: Go.", "person: Go on."]);
}

#[test]
fn a_request_atlas_wrote_reads_by_its_line_and_does_not_swallow_the_next() {
    let mut chat = loading(Vec::new());
    chat.updates(chunk(
        "user_message_chunk",
        "Ontology Atlas: `Reading the lamps`\n\nRead the lamps.",
    ));
    chat.updates(chunk("user_message_chunk", "And light them."));
    chat.opens();
    assert_eq!(
        words(&chat),
        ["person: Read the lamps.", "person: And light them."]
    );
    let RowBody::Person { request: first } = &chat.view().rows.iter().next().expect("a row").body
    else {
        panic!("a request");
    };
    assert_eq!(first.shown.as_deref(), Some("Reading the lamps"));
    assert_eq!(first.author, None);
}

#[test]
fn a_load_that_fails_keeps_what_it_told_and_opens_a_new_one() {
    let mut chat = loading(Vec::new());
    chat.updates(chunk("user_message_chunk", "Go."));
    chat.updates(json!({ "sessionUpdate": "tool_call", "toolCallId": "a", "title": "Read" }));
    chat.refuses("session/load", "the file is torn");
    chat.opens();
    let cut_short = format!("remark: {:?}", Remark::HistoryCutShort);
    assert_eq!(
        words(&chat),
        ["person: Go.", "call: Read Interrupted", &cut_short]
    );
    assert_eq!(chat.view().phase, Phase::Ready);
}

#[test]
fn a_load_that_told_nothing_says_that_a_new_one_opened() {
    let mut chat = loading(Vec::new());
    chat.refuses("session/load", "not found");
    chat.opens();
    assert_eq!(chat.remarks(), [&Remark::NotReopened]);
}

#[test]
fn a_long_history_is_no_silence() {
    let mut chat = loading(Vec::new());
    for _ in 0..100 {
        chat.waits(Duration::from_secs(10));
        chat.updates(chunk("agent_message_chunk", "word "));
    }
    assert_eq!(chat.view().phase, Phase::Starting);
    chat.opens();
    assert_eq!(chat.view().phase, Phase::Ready);
}
