//! Every write asks, whatever mode the program puts itself in.

use super::programs::{codex, opens_in, state_told};
use super::*;

fn set_modes(chat: &Chat) -> usize {
    let lines = chat.wrote.iter();
    lines
        .filter(|line| line.starts_with("session/set_mode"))
        .count()
}

fn cancels(chat: &Chat) -> usize {
    let lines = chat.wrote.iter();
    lines.filter(|line| *line == "session/cancel").count()
}

fn prompts(chat: &Chat) -> usize {
    let lines = chat.wrote.iter();
    lines.filter(|line| *line == "session/prompt").count()
}

fn set_back(from: &str) -> Remark {
    Remark::ModeSetBack {
        from: Some(mode(from)),
        to: mode("default"),
    }
}

fn stopped(from: &str) -> Remark {
    Remark::ModeStopped {
        from: Some(mode(from)),
    }
}

#[test]
fn a_running_turn_is_set_back_once_and_then_stopped() {
    let mut chat = resting(Asking::EveryWrite);
    chat.asks("Go.");
    chat.moves_to("acceptEdits");
    assert_eq!(chat.view().mode, Some(mode("acceptEdits")));
    let setting = Remark::ModeSettingBack {
        from: Some(mode("acceptEdits")),
        to: mode("default"),
    };
    assert_eq!(chat.remarks(), [&setting]);
    chat.takes_mode("default");
    assert_eq!(chat.remarks(), [&set_back("acceptEdits")]);
    assert_eq!(cancels(&chat), 0);

    chat.moves_to("acceptEdits");
    assert_eq!(
        chat.remarks(),
        [&set_back("acceptEdits"), &stopped("acceptEdits")]
    );
    assert_eq!((cancels(&chat), set_modes(&chat)), (1, 1));
}

#[test]
fn a_silent_program_is_stopped_after_five_seconds() {
    let mut chat = resting(Asking::EveryWrite);
    chat.asks("Go.");
    chat.moves_to("acceptEdits");
    chat.waits(Duration::from_millis(4_900));
    assert_eq!(cancels(&chat), 0);
    chat.waits(Duration::from_millis(200));
    assert_eq!(chat.remarks(), [&stopped("acceptEdits")]);
    assert_eq!(cancels(&chat), 1);
}

#[test]
fn a_program_that_moves_right_behind_its_own_word_is_stopped() {
    let mut chat = resting(Asking::EveryWrite);
    chat.asks("Go.");
    chat.moves_to("acceptEdits");
    chat.takes_mode("default");
    chat.moves_to("acceptEdits");
    assert_eq!(cancels(&chat), 1);
    assert_eq!(chat.view().mode, Some(mode("acceptEdits")));
}

#[test]
fn a_program_that_goes_on_unasked_is_stopped_though_it_took_the_mode() {
    let mut chat = Chat::new(codex());
    chat.opens_as = opens_in("workspace-write", &["read-only", "workspace-write"]);
    chat.begin(beginning(Resume::New, Asking::EveryWrite));
    chat.opens();
    assert_eq!(chat.view().mode, Some(mode("read-only")));
    chat.asks("Go.");
    chat.moves_to("workspace-write");
    chat.takes_mode("read-only");
    assert_eq!(chat.remarks(), [&stopped("workspace-write")]);
    assert_eq!(cancels(&chat), 1);
    chat.ends_turn("cancelled");
    chat.asks("Go on.");
    assert_eq!(prompts(&chat), 2);
}

#[test]
fn switching_the_setting_on_sets_a_running_turn_back() {
    let mut chat = resting(Asking::ByTheRule);
    chat.asks("Go.");
    chat.moves_to("acceptEdits");
    let moved = Remark::ModeMoved {
        from: Some(mode("default")),
        to: mode("acceptEdits"),
        into: MovedInto::NeverAsking,
    };
    assert_eq!(chat.remarks(), [&moved]);
    chat.conversation.ask(Asking::EveryWrite, chat.now);
    chat.take();
    chat.takes_mode("default");
    assert_eq!(chat.remarks(), [&moved, &set_back("acceptEdits")]);
}

#[test]
fn a_request_waits_for_the_mode_and_is_not_sent_without_it() {
    let mut chat = resting(Asking::ByTheRule);
    chat.moves_to("acceptEdits");
    chat.conversation.ask(Asking::EveryWrite, chat.now);
    chat.take();
    chat.asks("Go.");
    assert_eq!(prompts(&chat), 0);
    chat.takes_mode("default");
    assert_eq!(prompts(&chat), 1);
    chat.ends_turn("end_turn");

    chat.moves_to("acceptEdits");
    chat.asks("Go on.");
    chat.refuses("session/set_mode", "no");
    assert_eq!(prompts(&chat), 1);
    let trouble = Trouble::ModeNotTaken {
        mode: Some(mode("default")),
        advice: ModeAdvice::TryAgain,
    };
    assert_eq!(chat.view().phase, Phase::Failed { trouble });
}

#[test]
fn a_new_chat_points_to_the_setting_once_the_mode_failed_before() {
    for (before, advice) in [
        (ModesBefore::Held, ModeAdvice::TryAgain),
        (ModesBefore::Failed, ModeAdvice::ChangeTheSetting),
    ] {
        let mut chat = Chat::new(programs::claude());
        let mut beginning = beginning(Resume::New, Asking::EveryWrite);
        beginning.modes_before = before;
        chat.begin(beginning);
        chat.opens();
        chat.moves_to("acceptEdits");
        chat.refuses("session/set_mode", "no");
        chat.asks("Go.");
        chat.refuses("session/set_mode", "no");
        let mode = Some(mode("default"));
        let trouble = Trouble::ModeNotTaken { mode, advice };
        assert_eq!(chat.view().phase, Phase::Failed { trouble });
    }
}

#[test]
fn a_program_that_left_at_rest_is_stopped_when_it_goes_on_by_itself() {
    let mut chat = resting(Asking::EveryWrite);
    chat.moves_to("acceptEdits");
    chat.takes_mode("default");
    chat.moves_to("acceptEdits");
    assert_eq!(cancels(&chat), 0);
    chat.hear(state_told("running"));
    assert_eq!(chat.remarks().last(), Some(&&stopped("acceptEdits")));
    assert_eq!(cancels(&chat), 1);
}

#[test]
fn every_move_is_told_once_where_writes_need_not_ask() {
    for (to, into) in [
        ("acceptEdits", MovedInto::NeverAsking),
        ("plan", MovedInto::Asking),
        ("dontAsk", MovedInto::Unchecked),
        ("permission-profile:mine", MovedInto::Profile),
    ] {
        let mut chat = resting(Asking::ByTheRule);
        chat.moves_to(to);
        chat.moves_to(to);
        let (from, to) = (Some(mode("default")), mode(to));
        assert_eq!(chat.remarks(), [&Remark::ModeMoved { from, to, into }]);
    }
}

#[test]
fn a_mode_nobody_listed_is_offered_as_unchecked_unless_it_never_asks() {
    let mut chat = resting(Asking::ByTheRule);
    chat.moves_to("turbo");
    let offers = &chat.view().offers;
    let ids = offers.modes.iter().map(|mode| mode.id.as_str());
    assert_eq!(ids.collect::<Vec<_>>(), ["default", "plan", "turbo"]);
    assert_eq!(offers.unchecked_modes, [mode("turbo")]);
}

#[test]
fn a_choice_of_a_mode_shows_once_the_program_took_it() {
    let mut chat = resting(Asking::ByTheRule);
    let choose = |chat: &mut Chat, id: &str| {
        let chosen = chat.conversation.choose_mode(mode(id), chat.now);
        chat.take();
        chosen
    };
    assert_eq!(choose(&mut chat, "acceptEdits"), Err(NotChosen::MayNotAsk));
    assert_eq!(choose(&mut chat, "plan"), Ok(()));
    assert_eq!(chat.view().mode, Some(mode("default")));
    chat.takes_mode("plan");
    assert_eq!(chat.view().mode, Some(mode("plan")));
    assert!(chat.remarks().is_empty());
    let seen = Effect::Remember(Remembered {
        session: SessionId::new(SESSION),
        what: Memory::SeenMode(mode("plan")),
    });
    assert!(chat.effects.contains(&seen));

    choose(&mut chat, "default").expect("offered");
    chat.refuses("session/set_mode", "no");
    assert_eq!(chat.view().mode, Some(mode("plan")));
}

#[test]
fn a_choice_waits_until_the_program_is_set_back() {
    let mut chat = resting(Asking::EveryWrite);
    chat.moves_to("acceptEdits");
    chat.conversation
        .choose_mode(mode("plan"), chat.now)
        .expect("plan asks");
    chat.take();
    assert_eq!(set_modes(&chat), 1);
    chat.takes_mode("default");
    assert_eq!(
        chat.wrote.last().map(String::as_str),
        Some("session/set_mode plan")
    );
    chat.takes_mode("plan");
    assert_eq!(chat.view().mode, Some(mode("plan")));
    assert_eq!(chat.remarks(), [&set_back("acceptEdits")]);
}

#[test]
fn a_choice_that_may_not_ask_is_undone_when_every_write_must_meanwhile() {
    let mut chat = Chat::new(programs::claude());
    chat.opens_as = opens_in("default", &["default", "turbo"]);
    chat.begin(beginning(Resume::New, Asking::ByTheRule));
    chat.opens();
    chat.conversation
        .choose_mode(mode("turbo"), chat.now)
        .expect("nobody checked it");
    chat.conversation.ask(Asking::EveryWrite, chat.now);
    chat.take();
    chat.takes_mode("turbo");
    chat.takes_mode("default");
    assert_eq!(chat.view().mode, Some(mode("default")));
}

#[test]
fn a_request_waits_for_a_chosen_mode_while_every_write_asks() {
    let mut chat = Chat::new(programs::claude());
    chat.opens_as = opens_in("default", &["default", "turbo"]);
    chat.begin(beginning(Resume::New, Asking::ByTheRule));
    chat.opens();
    chat.conversation
        .choose_mode(mode("turbo"), chat.now)
        .expect("nobody checked it");
    chat.conversation.ask(Asking::EveryWrite, chat.now);
    chat.take();
    chat.asks("Go.");
    assert_eq!(prompts(&chat), 0, "it may be in turbo by now");
    chat.takes_mode("turbo");
    assert_eq!(prompts(&chat), 0, "it is set back first");
    chat.takes_mode("default");
    assert_eq!(prompts(&chat), 1);
}

#[test]
fn the_word_of_another_conversation_moves_nothing() {
    let mut chat = resting(Asking::EveryWrite);
    chat.updates_in(
        "session-2",
        json!({ "sessionUpdate": "current_mode_update", "currentModeId": "acceptEdits" }),
    );
    assert_eq!(chat.view().mode, Some(mode("default")));
    assert!(chat.remarks().is_empty());
}

#[test]
fn a_chosen_model_shows_and_is_remembered_once_it_is_taken() {
    let mut chat = resting(Asking::ByTheRule);
    let large = ModelId::new("large");
    for is_taken in [false, true] {
        let chosen = chat.conversation.choose_model(large.clone(), chat.now);
        assert_eq!(chosen, Ok(()));
        chat.take();
        assert_eq!(chat.view().model, None);
        if is_taken {
            chat.answers("session/set_model", json!({}));
        } else {
            chat.refuses("session/set_model", "no");
        }
    }
    assert_eq!(chat.view().model, Some(large.clone()));
    assert!(chat.effects.contains(&Effect::RememberModel(large)));
}
