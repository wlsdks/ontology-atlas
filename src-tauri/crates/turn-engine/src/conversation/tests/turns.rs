//! A turn from its request to its end.

use super::programs::{claude, state_told};
use super::*;

#[test]
fn a_request_goes_out_once_the_turn_is_prepared() {
    let mut chat = resting(Asking::ByTheRule);
    let turn = chat.conversation.prompt(request("Go.")).expect("it opens");
    chat.take();
    let stage = TurnStage::Preparing;
    assert_eq!(chat.view().phase, Phase::Working { turn, stage });
    assert!(!chat.wrote.contains(&"session/prompt".to_string()));

    chat.conversation.turn_prepared(turn, chat.now);
    chat.take();
    assert_eq!(
        chat.wrote.last().map(String::as_str),
        Some("session/prompt")
    );
    chat.says("Lit");
    chat.says(" now.");
    chat.ends_turn("end_turn");
    assert_eq!(words(&chat), ["person: Go.", "agent: Lit now."]);
    assert_eq!(chat.view().phase, Phase::Ready);
    assert_eq!(chat.turn_ended(), Some(&TurnOutcome::Completed));
}

#[test]
fn a_request_is_taken_only_at_rest_and_only_with_words() {
    let mut chat = Chat::new(claude());
    assert_eq!(
        chat.conversation.prompt(request("Go.")),
        Err(NotSent::NotOpen)
    );
    chat.begin(beginning(Resume::New, Asking::ByTheRule));
    assert_eq!(
        chat.conversation.prompt(request("Go.")),
        Err(NotSent::NotOpen)
    );
    chat.opens();
    assert_eq!(
        chat.conversation.prompt(request(" \n")),
        Err(NotSent::Blank)
    );
    chat.asks("Go.");
    assert_eq!(
        chat.conversation.prompt(request("More.")),
        Err(NotSent::TurnOpen)
    );
}

#[test]
fn a_request_atlas_wrote_shows_its_line_and_sends_it_too() {
    let mut chat = resting(Asking::ByTheRule);
    let written = Request {
        text: "Read the lamps.".to_string(),
        shown: Some("Reading the lamps".to_string()),
        author: Some(Author::Atlas),
    };
    let sent = written.as_sent();
    assert_eq!(
        sent,
        "Ontology Atlas: `Reading the lamps`\n\nRead the lamps."
    );
    chat.conversation.prompt(written.clone()).expect("it opens");
    let row = &chat.conversation.view().rows.last().expect("a row").body;
    assert_eq!(
        *row,
        RowBody::Person {
            request: written.clone()
        }
    );
    let told = Request::told_again(&sent);
    assert_eq!((told.text, told.shown), (written.text, written.shown));
}

#[test]
fn a_stopped_turn_that_does_not_end_has_its_program_ended_once() {
    let mut chat = resting(Asking::ByTheRule);
    chat.asks("Go.");
    assert_eq!(chat.stops(), StopTaken::Yes);
    assert_eq!(chat.stops(), StopTaken::AlreadyStopping);
    let cancels = chat.wrote.iter().filter(|line| *line == "session/cancel");
    assert_eq!(cancels.count(), 1);
    assert_eq!(
        chat.conversation.next_deadline(),
        Some(chat.now + Duration::from_secs(5))
    );
    chat.waits(Duration::from_millis(4_900));
    assert_eq!(chat.ended_programs(), []);
    chat.waits(Duration::from_millis(100));
    chat.waits(Duration::from_secs(60));
    assert_eq!(chat.ended_programs(), [EndBecause::StopUnanswered]);

    chat.ends(ProgramEnd::Asked);
    assert_eq!(chat.turn_ended(), Some(&TurnOutcome::Stopped));
    assert_eq!(chat.view().phase, Phase::AtRest);
}

#[test]
fn a_stop_before_the_request_went_out_sends_nothing() {
    let mut chat = resting(Asking::ByTheRule);
    let turn = chat.conversation.prompt(request("Go.")).expect("it opens");
    let wrote = chat.wrote.len();
    assert_eq!(chat.stops(), StopTaken::Yes);
    assert_eq!(chat.view().phase, Phase::Ready);
    chat.conversation.turn_prepared(turn, chat.now);
    chat.take();
    assert_eq!(chat.wrote.len(), wrote);
    assert_eq!(chat.stops(), StopTaken::NoTurn);
}

#[test]
fn a_stop_that_arrives_too_late_still_reads_as_a_stop() {
    let mut chat = resting(Asking::ByTheRule);
    chat.asks("Go.");
    chat.says("Half of it");
    chat.stops();
    chat.refuses("session/prompt", "aborted");
    assert_eq!(chat.turn_ended(), Some(&TurnOutcome::Stopped));
    chat.asks("And now?");
    let mark = RowBody::Remark {
        remark: Remark::EndedEarly {
            how: EndedEarly::Stopped,
        },
    };
    assert_eq!(
        chat.view().rows.iter().nth(2).map(|row| &row.body),
        Some(&mark)
    );
}

#[test]
fn the_next_request_says_that_nothing_was_answered() {
    let mut chat = resting(Asking::ByTheRule);
    chat.asks("Go.");
    chat.updates(chunk("agent_thought_chunk", "Hm."));
    chat.stops();
    chat.ends_turn("cancelled");
    assert_eq!(chat.remarks(), Vec::<&Remark>::new());
    chat.asks("And now?");
    let mark = Remark::EndedEarly {
        how: EndedEarly::StoppedBeforeAnswer,
    };
    assert_eq!(chat.remarks(), [&mark]);
}

#[test]
fn a_program_that_ends_the_turn_over_a_refusal_says_so_at_once() {
    let mut chat = resting(Asking::ByTheRule);
    chat.asks("Go.");
    chat.ends_turn("cancelled");
    assert_eq!(chat.turn_ended(), Some(&TurnOutcome::OnRefusal));
    assert_eq!(
        chat.remarks(),
        [&Remark::EndedEarly {
            how: EndedEarly::OnRefusal
        }]
    );
    chat.asks("Elsewhere.");
    assert_eq!(chat.remarks().len(), 1);
}

#[test]
fn an_answer_cut_short_says_why_and_rests() {
    let mut chat = resting(Asking::ByTheRule);
    chat.asks("Go.");
    chat.ends_turn("max_tokens");
    let Some(TurnOutcome::CutShort { reason }) = chat.turn_ended() else {
        panic!("{:?}", chat.turn_ended());
    };
    assert_eq!(*reason, agent_protocol::StopReason::MaxTokens);
    assert_eq!(chat.view().phase, Phase::Ready);
}

#[test]
fn a_failure_is_said_once_and_the_next_request_goes_out() {
    let mut chat = resting(Asking::ByTheRule);
    chat.asks("Go.");
    chat.says("You have reached  your usage limit.");
    chat.refuses(
        "session/prompt",
        "Internal error: You have reached your usage limit.",
    );
    assert_eq!(words(&chat), ["person: Go."]);
    assert!(matches!(
        chat.view().phase,
        Phase::Failed {
            trouble: Trouble::Refused { .. }
        }
    ));
    chat.asks("Again.");
    assert!(matches!(chat.view().phase, Phase::Working { .. }));
}

#[test]
fn a_short_answer_that_an_error_happens_to_hold_stays() {
    let mut chat = resting(Asking::ByTheRule);
    chat.asks("Go.");
    chat.says("Lamp one.");
    chat.refuses("session/prompt", "Lamp one. is not a lamp");
    assert_eq!(words(&chat), ["person: Go.", "agent: Lamp one."]);
}

#[test]
fn a_turn_goes_on_while_the_program_says_it_works() {
    let mut chat = resting(Asking::ByTheRule);
    chat.asks("Go.");
    chat.hear(state_told("running"));
    chat.ends_turn("end_turn");
    assert_eq!(chat.turn_ended(), None);
    chat.says("More.");
    chat.hear(state_told("idle"));
    assert_eq!(chat.turn_ended(), Some(&TurnOutcome::Completed));
}

#[test]
fn a_program_that_goes_on_by_itself_opens_a_turn_a_stop_ends() {
    let mut chat = resting(Asking::ByTheRule);
    chat.asks("Go.");
    chat.ends_turn("end_turn");
    chat.hear(state_told("running"));
    let opened = chat.effects.iter().rev().find_map(|effect| match effect {
        Effect::TurnOpened { by, .. } => Some(*by),
        _ => None,
    });
    assert_eq!(opened, Some(OpenedBy::Program));
    assert_eq!(
        chat.conversation.prompt(request("More.")),
        Err(NotSent::TurnOpen)
    );
    assert_eq!(chat.stops(), StopTaken::Yes);
    assert_eq!(
        chat.wrote.last().map(String::as_str),
        Some("session/cancel")
    );
    chat.hear(state_told("idle"));
    assert_eq!(chat.turn_ended(), Some(&TurnOutcome::Stopped));
    assert_eq!(chat.view().phase, Phase::Ready);
}

#[test]
fn a_failure_still_stands_after_a_turn_of_the_programs_own() {
    let mut chat = resting(Asking::ByTheRule);
    chat.asks("Go.");
    chat.refuses("session/prompt", "no");
    let failed = chat.view().phase.clone();
    chat.hear(state_told("running"));
    chat.hear(state_told("idle"));
    assert_eq!(chat.view().phase, failed);
}

#[test]
fn a_program_that_ends_by_itself_breaks_a_turn_and_not_a_rest() {
    let mut chat = resting(Asking::ByTheRule);
    chat.ends(ProgramEnd::ByItself);
    assert_eq!(chat.view().phase, Phase::AtRest);

    let mut chat = resting(Asking::ByTheRule);
    chat.asks("Go.");
    chat.updates(json!({ "sessionUpdate": "tool_call", "toolCallId": "a", "title": "Read" }));
    chat.ends(ProgramEnd::ByItself);
    assert_eq!(
        chat.view().phase,
        Phase::Broken {
            trouble: Trouble::ProgramEnded
        }
    );
    assert_eq!(chat.calls_shown()[0].state, CallState::Interrupted);
    let ended = TurnOutcome::Failed {
        trouble: Trouble::ProgramEnded,
    };
    assert_eq!(chat.turn_ended(), Some(&ended));
}

#[test]
fn the_rows_stay_when_the_program_starts_again() {
    let mut chat = resting(Asking::ByTheRule);
    chat.asks("Go.");
    chat.says("Lit.");
    chat.ends_turn("end_turn");
    chat.ends(ProgramEnd::Asked);
    let session = SessionId::new(SESSION);
    chat.begin(beginning(Resume::Session(session), Asking::ByTheRule));
    chat.updates(chunk("user_message_chunk", "Go."));
    chat.updates(chunk("agent_message_chunk", "Lit."));
    chat.opens();
    assert_eq!(words(&chat), ["person: Go.", "agent: Lit."]);
    chat.asks("More.");
    chat.says("Dark.");
    assert_eq!(
        words(&chat).last().map(String::as_str),
        Some("agent: Dark.")
    );
}

#[test]
fn a_request_that_was_not_written_ends_the_program_that_may_still_read_it() {
    let mut chat = resting(Asking::ByTheRule);
    chat.asks("Go.");
    let written = chat.effects.iter().rev().find_map(|effect| match effect {
        Effect::Write(AtlasSaid::Calls { id, .. }) => Some(*id),
        _ => None,
    });
    let call = written.expect("a call");
    chat.conversation.not_written(call, chat.now);
    chat.take();
    assert_eq!(
        chat.view().phase,
        Phase::Broken {
            trouble: Trouble::NotWritten
        }
    );
    let end = Effect::EndProgram(EndBecause::NotWritten);
    assert!(chat.effects.contains(&end), "{:?}", chat.effects);
}

#[test]
fn a_request_stopped_before_it_was_written_ends_as_stopped() {
    let mut chat = resting(Asking::ByTheRule);
    chat.asks("Go.");
    let written = chat.effects.iter().rev().find_map(|effect| match effect {
        Effect::Write(AtlasSaid::Calls { id, .. }) => Some(*id),
        _ => None,
    });
    let call = written.expect("a call");
    chat.conversation.stop_turn(chat.now);
    chat.conversation.not_written(call, chat.now);
    chat.take();
    assert_eq!(chat.view().phase, Phase::AtRest);
    let end = Effect::EndProgram(EndBecause::NotWritten);
    assert!(chat.effects.contains(&end), "{:?}", chat.effects);
}
