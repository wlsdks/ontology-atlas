//! Which conversation opens, and in what.

use super::programs::{claude, codex, opens_in};
use super::*;

fn seen(id: &str) -> Remembered {
    Remembered {
        session: SessionId::new(SESSION),
        what: Memory::SeenMode(mode(id)),
    }
}

fn loads(opens_as: &str, asking: Asking, remembered: Vec<Remembered>) -> Chat {
    let mut chat = Chat::new(claude());
    chat.opens_as = opens_in(opens_as, &["default", "plan", "turbo", "bypassPermissions"]);
    let session = SessionId::new(SESSION);
    let mut beginning = beginning(Resume::Session(session), asking);
    beginning.remembered = remembered;
    chat.begin(beginning);
    chat
}

fn set_modes(chat: &Chat) -> Vec<&str> {
    let lines = chat.wrote.iter();
    let modes = lines.filter_map(|line| line.strip_prefix("session/set_mode "));
    modes.collect()
}

#[test]
fn a_loaded_conversation_is_set_to_the_mode_last_seen() {
    let mut chat = loads(
        "default",
        Asking::ByTheRule,
        vec![seen("default"), seen("plan")],
    );
    chat.opens();
    assert_eq!(set_modes(&chat), ["plan"]);
    assert_eq!(chat.view().phase, Phase::Ready);
    assert!(chat.remarks().is_empty());
}

#[test]
fn a_loaded_conversation_never_opens_where_it_would_not_ask() {
    let mut chat = loads("bypassPermissions", Asking::ByTheRule, Vec::new());
    chat.opens();
    assert_eq!(set_modes(&chat), ["default"]);

    let mut chat = loads("default", Asking::EveryWrite, vec![seen("turbo")]);
    chat.opens();
    let told = Remark::ModeSetBack {
        from: Some(mode("turbo")),
        to: mode("default"),
    };
    assert_eq!(chat.remarks(), [&told]);
}

#[test]
fn a_mode_that_is_not_taken_opens_nothing_and_ends_the_program() {
    for is_refused in [true, false] {
        let mut chat = loads("bypassPermissions", Asking::EveryWrite, Vec::new());
        let opened = chat.opens_as.clone();
        chat.answers("session/load", opened);
        if is_refused {
            chat.refuses("session/set_mode", "no");
        } else {
            chat.waits(Duration::from_millis(4_900));
            assert_eq!(chat.view().phase, Phase::Starting);
            chat.waits(Duration::from_millis(200));
        }
        let trouble = Trouble::ModeNotTaken {
            mode: Some(mode("default")),
            advice: ModeAdvice::TryAgain,
        };
        assert_eq!(
            chat.view().phase,
            Phase::Broken {
                trouble: trouble.clone()
            }
        );
        assert_eq!(chat.ended_programs(), [EndBecause::NotOpened]);
        chat.ends(ProgramEnd::Asked);
        assert_eq!(chat.view().phase, Phase::Broken { trouble });
        assert_eq!(
            chat.conversation.prompt(request("Go.")),
            Err(NotSent::NotOpen)
        );
    }
}

#[test]
fn a_program_already_in_the_asking_mode_opens_though_it_refuses_to_be_set() {
    let mut chat = loads("default", Asking::ByTheRule, Vec::new());
    let opened = chat.opens_as.clone();
    chat.answers("session/load", opened);
    chat.refuses("session/set_mode", "no");
    assert_eq!(chat.view().phase, Phase::Ready);
}

#[test]
fn a_new_conversation_is_set_only_where_it_must_ask_and_does_not() {
    for (opens_as, asking, wanted) in [
        ("default", Asking::EveryWrite, &[][..]),
        ("acceptEdits", Asking::ByTheRule, &[]),
        ("acceptEdits", Asking::EveryWrite, &["default"]),
    ] {
        let mut chat = Chat::new(claude());
        chat.opens_as = programs::claude_opens_in(opens_as);
        chat.begin(beginning(Resume::New, asking));
        chat.opens();
        assert_eq!(set_modes(&chat), wanted, "{opens_as} {asking:?}");
        assert_eq!(chat.view().phase, Phase::Ready);
    }
}

#[test]
fn a_new_conversation_whose_asking_mode_is_unsure_points_to_the_setting() {
    let mut chat = Chat::new(claude());
    chat.opens_as = opens_in("default", &["default", "default"]);
    chat.begin(beginning(Resume::New, Asking::EveryWrite));
    chat.opens();
    let trouble = Trouble::ModeNotTaken {
        mode: Some(mode("default")),
        advice: ModeAdvice::ChangeTheSetting,
    };
    assert_eq!(chat.view().phase, Phase::Broken { trouble });
}

#[test]
fn a_program_held_only_by_its_mode_opens_in_it_whatever_was_seen() {
    let mut chat = Chat::new(codex());
    chat.opens_as = opens_in("agent", &["read-only", "agent"]);
    chat.begin(beginning(Resume::New, Asking::ByTheRule));
    let opened = chat.opens_as.clone();
    chat.answers("session/new", opened);
    // Its bare answer is taken: no recording says that it tells its mode.
    chat.answers("session/set_mode", Value::Null);
    assert_eq!(chat.view().phase, Phase::Ready);
    assert_eq!(chat.view().mode, Some(mode("read-only")));
}

#[test]
fn the_newest_conversation_opens_unless_the_one_wanted_is_listed() {
    let rows = json!({ "sessions": [
        { "sessionId": "undated", "cwd": "/work/lamps" },
        { "sessionId": "old", "cwd": "/work/lamps", "updatedAt": "2026-09-08T00:00:00Z" },
        { "sessionId": "new", "cwd": "/work/lamps", "updatedAt": "2026-09-09T00:00:00Z" },
    ] });
    for (first, apart, opened) in [
        (None, "", "new"),
        (Some("old"), "", "old"),
        (Some("gone"), "", "new"),
        (None, "new", "old"),
        (Some("new"), "new", "new"),
    ] {
        let mut chat = Chat::new(claude());
        let resume = Resume::Latest {
            first: first.map(SessionId::new),
            apart: vec![SessionId::new(apart)],
        };
        chat.begin(beginning(resume, Asking::ByTheRule));
        chat.answers("session/list", rows.clone());
        let mut answer = chat.opens_as.clone();
        answer["sessionId"] = json!(opened);
        chat.answers("session/load", answer);
        assert_eq!(chat.view().session, Some(SessionId::new(opened)));
        let Past::Listed {
            conversations: past,
        } = &chat.view().past
        else {
            panic!("{:?}", chat.view().past);
        };
        let order: Vec<&str> = past.iter().map(|row| row.session.as_str()).collect();
        assert_eq!(order, ["new", "old", "undated"]);
    }
}

#[test]
fn a_program_that_cannot_list_opens_a_new_conversation() {
    let mut chat = Chat::new(claude());
    chat.begin(beginning(
        Resume::Latest {
            first: None,
            apart: Vec::new(),
        },
        Asking::ByTheRule,
    ));
    chat.refuses("session/list", "no such method");
    let opened = chat.opens_as.clone();
    chat.answers("session/new", opened);
    assert_eq!(chat.view().phase, Phase::Ready);
    assert_eq!(chat.view().past, Past::Unreadable);
}

#[test]
fn the_kept_model_is_set_where_it_is_offered_and_its_failure_opens_all_the_same() {
    for (kept, is_set) in [("large", true), ("small", false), ("gone", false)] {
        let mut chat = Chat::new(claude());
        chat.opens_as["models"] = json!({
            "currentModelId": "small",
            "availableModels": [{ "modelId": "small" }, { "modelId": "large", "name": "Large" }],
        });
        let mut beginning = beginning(Resume::New, Asking::ByTheRule);
        beginning.kept_model = Some(ModelId::new(kept));
        chat.begin(beginning);
        let opened = chat.opens_as.clone();
        chat.answers("session/new", opened);
        if is_set {
            assert_eq!(chat.view().phase, Phase::Starting);
            chat.refuses("session/set_model", "no");
        }
        assert_eq!(chat.view().phase, Phase::Ready, "{kept}");
        assert_eq!(chat.view().model, Some(ModelId::new("small")));
    }
}

#[test]
fn the_mode_of_atlas_own_work_is_set_or_its_commands_ask() {
    let mut chat = Chat::new(codex());
    chat.opens_as = opens_in("read-only", &["read-only", "workspace-write"]);
    let mut work = beginning(Resume::New, Asking::ByTheRule);
    work.work_mode = Some(mode("workspace-write"));
    chat.begin(work.clone());
    let opened = chat.opens_as.clone();
    chat.answers("session/new", opened);
    chat.takes_mode("read-only");
    chat.refuses("session/set_mode", "no");
    assert_eq!(chat.view().phase, Phase::Ready);
    assert_eq!(chat.remarks(), [&Remark::CommandsAsk]);

    let mut chat = Chat::new(codex());
    chat.opens_as = opens_in("read-only", &["read-only", "workspace-write"]);
    chat.begin(work);
    chat.opens();
    assert_eq!(set_modes(&chat), ["read-only", "workspace-write"]);
    assert_eq!(chat.view().phase, Phase::Ready);
    assert!(chat.remarks().is_empty());
}

#[test]
fn a_program_that_ends_as_it_starts_is_broken_and_can_be_opened_again() {
    let mut chat = Chat::new(claude());
    chat.begin(beginning(Resume::New, Asking::ByTheRule));
    chat.ends(ProgramEnd::ByItself);
    assert_eq!(
        chat.view().phase,
        Phase::Broken {
            trouble: Trouble::ProgramEnded
        }
    );
    chat.begin(beginning(Resume::New, Asking::ByTheRule));
    chat.opens();
    assert_eq!(chat.view().phase, Phase::Ready);
    let again = beginning(Resume::New, Asking::ByTheRule);
    assert_eq!(chat.conversation.open(again, chat.now), Err(AlreadyRuns));
}

#[test]
fn only_a_recorded_program_may_ask_without_a_mode() {
    let unknown = agent_programs::adapter_of("lantern-acp");
    for (adapter, asking, is_sent) in [
        (unknown, Asking::EveryWrite, false),
        (unknown, Asking::ByTheRule, true),
        (claude(), Asking::EveryWrite, true),
    ] {
        let mut chat = Chat::new(adapter);
        chat.opens_as = json!({ "sessionId": SESSION });
        chat.begin(beginning(Resume::New, asking));
        chat.opens();
        chat.asks("Go.");
        assert_eq!(chat.wrote.contains(&"session/prompt".to_string()), is_sent);
    }
}

#[test]
fn a_program_with_no_recording_gets_no_request_while_every_write_asks() {
    let unknown = agent_programs::adapter_of("lantern-acp");
    for (asking, is_sent) in [(Asking::EveryWrite, false), (Asking::ByTheRule, true)] {
        let mut chat = Chat::new(unknown);
        chat.opens_as = opens_in("default", &["default", "plan"]);
        chat.begin(beginning(Resume::New, asking));
        chat.opens();
        chat.asks("Go.");
        assert_eq!(set_modes(&chat), [""; 0], "no mode of it is known to ask");
        assert_eq!(chat.wrote.contains(&"session/prompt".to_string()), is_sent);
    }
}

#[test]
fn a_program_told_in_vain_to_ask_ends_as_a_failure_and_no_late_answer_opens_it() {
    let mut chat = Chat::new(claude());
    chat.begin(beginning(Resume::New, Asking::EveryWrite));
    chat.conversation
        .end_for_kept_allow(NextProgram::DoesTheSame, chat.now);
    chat.take();
    let broken = Phase::Broken {
        trouble: Trouble::AllowsUnknown,
    };
    assert_eq!(chat.view().phase, broken);
    assert_eq!(chat.ended_programs().len(), 1);
    assert!(chat.remarks().is_empty(), "no next one is told to ask");
    chat.opens();
    chat.ends(ProgramEnd::Asked);
    assert_eq!(chat.view().phase, broken);
}
