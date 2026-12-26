//! A question from the program's word to its one answer.

use super::*;
use agent_programs::{NamedIn, Tool};

fn asking_turn() -> (Chat, AskId) {
    let mut chat = resting(Asking::ByTheRule);
    chat.asks("Go.");
    let ask = chat.wants_to_write(7, "one.txt");
    (chat, ask)
}

fn answers(chat: &Chat) -> Vec<&str> {
    let lines = chat.wrote.iter().map(String::as_str);
    lines.filter(|line| line.starts_with("answer ")).collect()
}

fn subject() -> Subject {
    Subject {
        target: "one.txt".to_string(),
        concept: None,
    }
}

#[test]
fn a_question_goes_to_the_judge_with_what_it_was_asked_under() {
    let (chat, ask) = asking_turn();
    let asked = chat.asked().expect("a question");
    assert_eq!(asked.id, ask);
    assert!(asked.turn.is_some());
    assert_eq!(asked.mode, Some(mode("default")));
    assert!(chat.view().cards.is_empty());
}

#[test]
fn a_card_stays_until_the_first_answer_and_a_second_is_told() {
    let (mut chat, ask) = asking_turn();
    assert_eq!(chat.answers_card(ask, "allow"), Answered::NotAsked);
    chat.shows_card(ask);
    chat.says("Meanwhile.");
    chat.waits(Duration::from_secs(3600));
    assert_eq!(chat.view().cards.len(), 1);
    assert_eq!(chat.answers_card(ask, "other"), Answered::NotOffered);
    assert_eq!(chat.answers_card(ask, "allow"), Answered::Taken);
    let already = Answered::AlreadySo(Closing::Allowed);
    assert_eq!(
        chat.answers_card(ask, "reject"),
        already,
        "[R-TURN-9] a card was answered twice: the first answer stands"
    );
    assert_eq!(chat.judges(ask, Ruling::Refuse(None)), already);
    assert_eq!(answers(&chat), ["answer 7 allow"]);
    assert!(chat.view().cards.is_empty());
}

#[test]
fn a_person_can_refuse_where_the_program_offers_no_such_answer() {
    let mut chat = resting(Asking::ByTheRule);
    chat.asks("Go.");
    chat.hear(json!({
        "jsonrpc": "2.0", "id": 7, "method": "session/request_permission",
        "params": {
            "sessionId": SESSION, "toolCall": { "toolCallId": "call-7", "title": "Write" },
            "options": [{ "optionId": "allow", "kind": "allow_once", "name": "Allow" }],
        },
    }));
    let ask = chat.asked().expect("a question").id;
    chat.shows_card(ask);
    assert_eq!(chat.conversation.answer(ask, None), Answered::Taken);
    chat.take();
    assert_eq!(answers(&chat), ["answer 7 cancelled"]);
    assert!(chat.view().cards.is_empty());
}

#[test]
fn a_card_names_the_tool_of_a_server_only_as_its_program_told_it() {
    let tool = |named_in| Tool {
        name: "mcp__atlas-vault__patch_concept".to_string(),
        named_in,
        server: Some("atlas-vault".to_string()),
    };
    let told = ToldTool {
        server: "atlas-vault".to_string(),
        tool: "patch_concept".to_string(),
    };
    assert_eq!(ToldTool::of(&tool(NamedIn::ToldCall)), Some(told));
    assert_eq!(ToldTool::of(&tool(NamedIn::ATitle)), None);
}

#[test]
fn a_person_may_choose_the_option_that_allows_more_and_atlas_never_does() {
    let (mut chat, ask) = asking_turn();
    chat.judges(ask, Ruling::Allow(AllowedBy::Rule));
    assert_eq!(answers(&chat), ["answer 7 allow"]);
    assert_eq!(
        chat.remarks(),
        [&Remark::AllowedByRule { subject: subject() }]
    );
    let ask = chat.wants_to_write(8, "two.txt");
    chat.shows_card(ask);
    chat.answers_card(ask, "always");
    assert_eq!(answers(&chat).last(), Some(&"answer 8 always"));
}

#[test]
fn what_the_judge_says_is_written_and_told() {
    let (mut chat, ask) = asking_turn();
    chat.judges(ask, Ruling::Allow(AllowedBy::Reading));
    assert!(chat.remarks().is_empty());
    let ask = chat.wants_to_write(8, "two.txt");
    chat.judges(ask, Ruling::Allow(AllowedBy::Setting));
    assert_eq!(
        chat.remarks(),
        [&Remark::AppliedUnasked { subject: subject() }]
    );
    let went_unasked = chat.published.iter().filter_map(|change| match change {
        Change::AppliedUnasked { question } => Some((question.id, question.arguments.is_some())),
        _ => None,
    });
    assert_eq!(
        went_unasked.collect::<Vec<_>>(),
        [(ask, true)],
        "a write with no card needs a record, and a read none"
    );
    let refusal = Refusal {
        subject: subject(),
        because: Some(RefusedBecause::OnlyFolder {
            folder: "notes".to_string(),
        }),
    };
    let ask = chat.wants_to_write(9, "three.txt");
    chat.judges(ask, Ruling::Refuse(Some(refusal.clone())));
    assert_eq!(
        chat.remarks().last(),
        Some(&&Remark::RefusedByRule { refusal })
    );
    assert_eq!(answers(&chat).last(), Some(&"answer 9 reject"));
}

#[test]
fn an_allow_of_the_setting_is_a_card_once_every_write_asks() {
    let (mut chat, ask) = asking_turn();
    chat.conversation.ask(Asking::EveryWrite, chat.now);
    let judged = chat.judges(ask, Ruling::Allow(AllowedBy::Setting));
    assert_eq!(judged, Answered::LeftToPerson);
    assert_eq!(chat.view().cards.len(), 1);
    assert!(answers(&chat).is_empty());
}

#[test]
fn two_cards_are_open_at_once_and_each_has_its_own_answer() {
    let (mut chat, one) = asking_turn();
    let two = chat.wants_to_write(8, "two.txt");
    chat.shows_card(two);
    chat.shows_card(one);
    assert_eq!(
        chat.judges(one, Ruling::Refuse(None)),
        Answered::LeftToPerson
    );
    chat.answers_card(two, "reject");
    let open: Vec<AskId> = chat.view().cards.iter().map(|card| card.id).collect();
    assert_eq!(open, [one]);
}

#[test]
fn a_question_taken_back_closes_its_card_and_a_late_allow_writes_nothing() {
    let (mut chat, ask) = asking_turn();
    let unseen = chat.wants_to_write(8, "two.txt");
    chat.shows_card(ask);
    for id in [7, 8] {
        chat.hear(json!({
            "jsonrpc": "2.0", "method": "$/cancel_request", "params": { "requestId": id },
        }));
    }
    assert!(chat.view().cards.is_empty());
    assert_eq!(
        chat.remarks(),
        [&Remark::QuestionWithdrawn { subject: subject() }]
    );
    let already = Answered::AlreadySo(Closing::TakenBack);
    assert_eq!(chat.answers_card(ask, "allow"), already);
    assert_eq!(chat.judges(unseen, Ruling::Allow(AllowedBy::Rule)), already);
    assert!(answers(&chat).is_empty());
}

#[test]
fn a_stop_is_written_before_it_answers_every_question_cancelled() {
    let (mut chat, one) = asking_turn();
    let judged = chat.wants_to_write(8, "two.txt");
    chat.shows_card(one);
    chat.stops();
    let from = chat.wrote.iter().position(|line| line == "session/cancel");
    let after = &chat.wrote[from.expect("a cancel")..];
    assert_eq!(
        after,
        ["session/cancel", "answer 7 cancelled", "answer 8 cancelled"]
    );
    assert!(chat.view().cards.is_empty());
    let at = |holds: fn(&Effect) -> bool| chat.effects.iter().position(holds).expect("told");
    let written = at(|effect| matches!(effect, Effect::Write(AtlasSaid::Cancels(_))));
    let closed = at(|effect| {
        let Effect::Publish(published) = effect else {
            return false;
        };
        matches!(published, Change::CardClosed { .. })
    });
    assert!(
        written < closed,
        "the page is told what the program was told"
    );
    let already = Answered::AlreadySo(Closing::Stopped);
    assert_eq!(chat.judges(judged, Ruling::Allow(AllowedBy::Rule)), already);

    let late =
        json!({ "sessionUpdate": "tool_call_update", "toolCallId": "call-7", "status": "failed" });
    chat.updates(late);
    assert_eq!(chat.calls_shown()[0].state, CallState::Cancelled);
}

#[test]
fn a_question_after_the_stop_is_cancelled_too() {
    let (mut chat, _) = asking_turn();
    chat.stops();
    let judged = chat
        .effects
        .iter()
        .filter(|effect| matches!(effect, Effect::Judge(_)));
    let judged = judged.count();
    chat.wants_to_write(9, "three.txt");
    assert_eq!(answers(&chat), ["answer 7 cancelled", "answer 9 cancelled"]);
    let still = chat
        .effects
        .iter()
        .filter(|effect| matches!(effect, Effect::Judge(_)));
    assert_eq!(still.count(), judged);
}

#[test]
fn a_stop_on_the_heels_of_an_allow_never_reads_as_a_failure() {
    for is_late in [false, true] {
        let (mut chat, ask) = asking_turn();
        chat.shows_card(ask);
        chat.answers_card(ask, "allow");
        chat.stops();
        let told = Remark::StoppedAfterAllow {
            subject: subject(),
            may: CallDoes::Writes,
        };
        assert_eq!(chat.remarks(), [&told]);
        if is_late {
            chat.ends_turn("cancelled");
            assert_eq!(chat.calls_shown()[0].state, CallState::Interrupted);
        }
        chat.updates(json!({
            "sessionUpdate": "tool_call_update", "toolCallId": "call-7", "status": "failed",
        }));
        assert_eq!(chat.calls_shown()[0].state, CallState::Cancelled);
        assert_eq!(chat.remarks().len(), 1);
    }
}

#[test]
fn a_stop_says_nothing_of_a_write_that_had_ended() {
    let (mut chat, ask) = asking_turn();
    chat.shows_card(ask);
    chat.answers_card(ask, "allow");
    chat.updates(json!({
        "sessionUpdate": "tool_call_update", "toolCallId": "call-7", "status": "completed",
    }));
    chat.stops();
    chat.ends_turn("cancelled");
    assert!(chat.remarks().is_empty());
    assert_eq!(chat.calls_shown()[0].state, CallState::Completed);
}

#[test]
fn a_program_that_ends_without_a_word_of_an_allowed_write_leaves_it_unknown() {
    let (mut chat, ask) = asking_turn();
    chat.shows_card(ask);
    chat.answers_card(ask, "allow");
    let open = chat.wants_to_write(8, "two.txt");
    chat.shows_card(open);
    chat.ends(ProgramEnd::ByItself);
    assert!(matches!(
        chat.remarks()[..],
        [Remark::StoppedAfterAllow { .. }]
    ));
    assert_eq!(
        chat.answers_card(open, "allow"),
        Answered::AlreadySo(Closing::ProgramEnded)
    );
    assert!(chat.view().cards.is_empty());
}

#[test]
fn a_card_goes_with_its_turn_and_one_with_no_turn_stays() {
    let (mut chat, ask) = asking_turn();
    chat.shows_card(ask);
    chat.ends_turn("end_turn");
    assert!(chat.view().cards.is_empty());
    assert_eq!(answers(&chat), ["answer 7 reject"]);

    let after = chat.wants_to_write(8, "after.txt");
    assert_eq!(chat.asked().expect("a question").turn, None);
    chat.shows_card(after);
    let waits = Standing::WaitsForPerson {
        card: after,
        turn: None,
    };
    let stands = chat.effects.iter().rev().find_map(|effect| match effect {
        Effect::Stands(standing) => Some(*standing),
        _ => None,
    });
    assert_eq!(stands, Some(waits));
    chat.asks("More.");
    chat.ends_turn("end_turn");
    assert_eq!(chat.view().cards.len(), 1);
    chat.answers_card(after, "reject");
    assert_eq!(answers(&chat).last(), Some(&"answer 8 reject"));
}

#[test]
fn a_question_that_offers_no_answer_is_refused_and_not_left_open() {
    let (mut chat, _) = asking_turn();
    chat.hear(json!({
        "jsonrpc": "2.0", "id": 8, "method": "session/request_permission",
        "params": { "sessionId": SESSION, "toolCall": { "title": "Go?" }, "options": [] },
    }));
    let ask = chat.asked().expect("a question").id;
    chat.shows_card(ask);
    assert!(chat.view().cards.is_empty());
    assert_eq!(answers(&chat), ["answer 8 cancelled"]);
    assert!(matches!(chat.remarks()[..], [Remark::RefusedByRule { .. }]));
}

#[test]
fn a_question_after_a_stop_of_the_programs_own_turn_repeats_the_stop() {
    let mut chat = resting(Asking::ByTheRule);
    chat.hear(programs::state_told("running"));
    chat.stops();
    chat.hear(json!({
        "jsonrpc": "2.0", "id": 9, "method": "session/request_permission",
        "params": {
            "sessionId": SESSION, "toolCall": { "title": "Write one.txt" },
            "options": [{ "optionId": "allow", "kind": "allow_once", "name": "Allow" }],
        },
    }));
    let after = &chat.wrote[chat.wrote.len() - 3..];
    assert_eq!(
        after,
        ["session/cancel", "session/cancel", "answer 9 cancelled"]
    );
    assert!(chat.asked().is_none());
}

#[test]
fn a_lasting_allow_is_not_taken_while_every_write_asks() {
    let mut chat = resting(Asking::ByTheRule);
    chat.asks("Go.");
    let ask = chat.wants_to_write(7, "one.txt");
    chat.shows_card(ask);
    chat.conversation.ask(Asking::EveryWrite, chat.now);
    chat.take();
    assert_eq!(
        chat.answers_card(ask, "always"),
        Answered::NotOffered,
        "[R-TURN-14] a lasting allow went to a program that is to ask every time"
    );
    assert!(answers(&chat).is_empty());
    assert_eq!(chat.answers_card(ask, "allow"), Answered::Taken);

    let next = chat.wants_to_write(8, "two.txt");
    chat.shows_card(next);
    let card = chat.view().cards.first().expect("a card");
    assert_eq!(card.allowing, [OptionId::new("allow")]);
}

#[test]
fn switched_to_asking_a_program_with_a_lasting_allow_ends_at_once() {
    let mut chat = resting(Asking::ByTheRule);
    chat.asks("Go.");
    let ask = chat.wants_to_write(7, "one.txt");
    chat.shows_card(ask);
    assert_eq!(chat.answers_card(ask, "always"), Answered::Taken);
    let open = chat.wants_to_write(8, "two.txt");
    chat.shows_card(open);

    chat.conversation.ask(Asking::EveryWrite, chat.now);
    chat.take();
    assert_eq!(chat.ended_programs(), [EndBecause::KeepsAnAllow]);
    assert_eq!(chat.view().phase, Phase::AtRest);
    assert_eq!(chat.turn_ended(), Some(&TurnOutcome::Stopped));
    let may_have_written = Remark::StoppedAfterAllow {
        subject: subject(),
        may: CallDoes::Writes,
    };
    assert_eq!(chat.remarks(), [&may_have_written, &Remark::AllowTakenBack]);
    assert!(chat.view().cards.is_empty());
    let sent = chat.conversation.prompt(request("Go on."));
    assert_eq!(sent, Err(NotSent::NotOpen), "it went to the ending program");

    chat.ends(ProgramEnd::Asked);
    assert_eq!(chat.view().phase, Phase::AtRest);
    let session = agent_protocol::SessionId::new(SESSION);
    chat.begin(beginning(Resume::Session(session), Asking::EveryWrite));
    chat.opens();
    chat.asks("Go on.");
    assert_eq!(chat.ended_programs().len(), 1, "the new one was given none");
}

#[test]
fn switched_to_asking_a_program_without_a_lasting_allow_goes_on() {
    let mut chat = resting(Asking::ByTheRule);
    chat.asks("Go.");
    let ask = chat.wants_to_write(7, "one.txt");
    chat.shows_card(ask);
    assert_eq!(chat.answers_card(ask, "allow"), Answered::Taken);
    chat.conversation.ask(Asking::EveryWrite, chat.now);
    chat.take();
    assert!(chat.ended_programs().is_empty());
}

/// As Codex 2.18.0 tells it: at once while it works, and in its history the call first and its exit in an
/// update without a status.
#[test]
fn a_refused_command_is_told_from_one_that_failed_or_was_stopped() {
    let codex = programs::codex();
    let unmeasured = agent_programs::adapter_of("lantern-acp");
    let exits = [
        (codex, json!(null), CallState::Refused),
        (codex, json!(1), CallState::Failed),
        (codex, json!(-1), CallState::Failed),
        (unmeasured, json!(null), CallState::Failed),
    ];
    let call = |members: Value| {
        let mut call = json!({ "toolCallId": "command" });
        let told = members.as_object().cloned().unwrap_or_default();
        call.as_object_mut().expect("an object").extend(told);
        call.to_string()
    };
    for (adapter, code, expected) in exits {
        let exit = json!({ "terminal_exit": { "exit_code": code, "signal": null } });
        let told = [
            [
                call(json!({ "title": "ls", "status": "pending" })),
                call(json!({ "status": "failed", "_meta": exit })),
            ],
            [
                call(json!({ "title": "ls", "status": "failed" })),
                call(json!({ "_meta": exit })),
            ],
        ];
        for [first, then] in told {
            let read = |text: &str| {
                serde_json::from_str::<agent_protocol::ToolCall>(text).expect("a call")
            };
            let mut row = CallRow::read(Told::InHistory, &read(&first), &adapter);
            row.take(&CallPatch::between(&row, &read(&then), &adapter));
            assert_eq!(row.state, expected, "{first} {then}");
        }
    }
}
