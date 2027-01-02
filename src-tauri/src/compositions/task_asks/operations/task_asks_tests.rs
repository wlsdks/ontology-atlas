#![expect(clippy::unwrap_used, reason = "a test fails by panicking")]

use std::path::Path;
use std::sync::Arc;
use std::time::Instant;

use act_door::{Attachment, Opens, Position};
use agent_talk::{
    AnsweredAt, Ask, AskEnd, Brief, Heard, ItemKey, RightToAnswer, Said, SaidAt, Wanted,
};
use serde_json::{Value, json};
use started_work::Talks as _;
use terminal_host::HearsTalk as _;
use uuid::Uuid;

use super::{TaskAsks, TaskAsksInput};
use crate::compositions::task_asks::kept_talks::{KeptPanel, KeptTalk};
use crate::compositions::task_asks::panels::{PanelTalk, RunKind};
use crate::compositions::task_asks::talks::{HeldTalks, OfPanel, OfTalk, Whose};
use crate::compositions::task_asks::tests::{Desk, TASK, offer, press};

/// What a page is told next.
fn told(attachment: &Attachment) -> Value {
    let runtime = tokio::runtime::Builder::new_current_thread()
        .build()
        .unwrap();
    let frame = runtime.block_on(attachment.next()).unwrap().unwrap();
    serde_json::from_str(&frame).unwrap()
}

#[test]
fn a_page_is_told_what_waits_now_and_each_change_after_it() {
    let desk = Desk::asking(&[
        ("Bash", json!({ "command": "one" })),
        (
            "Edit",
            json!({ "file_path": "/elsewhere", "old_string": "a", "new_string": "b" }),
        ),
    ]);
    let open = || {
        let attached = Opens::<TaskAsks>::open(&desk.reads, TaskAsksInput {});
        Attachment::from(attached.unwrap_or_else(|never| match never {}))
    };
    let page = open();
    let present = told(&page);
    let asks = present["body"]["asks"].as_array().unwrap();
    assert_eq!(
        (&present["kind"], asks.len()),
        (&json!("snapshot"), 2),
        "{present}"
    );
    assert!(
        asks.iter()
            .all(|ask| ask["task"] == TASK && ask["elsewhere"].is_null())
    );
    let id = desk.id_of("one");
    let acts = desk.acts();
    let offered = offer(&acts, &id, &json!({ "kind": "allow-once" })).unwrap();
    assert_eq!(press(&acts, &offered), "done");
    let went = told(&page);
    assert_eq!(went["body"], json!({ "kind": "went", "id": id }), "{went}");
    let anew = told(&open());
    assert_eq!(anew["body"]["asks"].as_array().unwrap().len(), 1, "{anew}");
}

fn asks(id: &str, text: &str) -> Vec<Heard> {
    let plan = || text.to_owned();
    let ask = Ask {
        answered: AnsweredAt::Here(RightToAnswer::of(ItemKey::new(id))),
        step: None,
        helper: None,
        elsewhere: None,
        tool: "ExitPlanMode".into(),
        is_atlas: false,
        what: Arc::new(Wanted::Plan { plan: plan() }),
        offers: Vec::new(),
        brief: Brief::Plan { plan: plan() },
    };
    let at = SaidAt::epoch_micros(1_000_000);
    let said = Said::Asks(ask);
    vec![Heard { at, said }]
}

#[test]
fn a_question_that_went_is_in_nothing_a_reader_is_told() {
    let (talks, task) = (HeldTalks::new(), Uuid::nil());
    let ends: [&dyn Fn(); 2] = [
        &|| {
            let how = AskEnd::Elsewhere;
            let ask = ItemKey::new("a2");
            let at = SaidAt::epoch_micros(2_000_000);
            let said = Said::AskOver { ask, how };
            let over = vec![Heard { at, said }];
            talks.hear(task, "one", over, Instant::now());
        },
        &|| talks.forgotten(task, "one"),
    ];
    talks.opened(task, "two", "claude", Path::new("/task"));
    talks.hear(task, "two", asks("a1", "stays"), Instant::now());
    for end in ends {
        talks.opened(task, "one", "claude", Path::new("/task"));
        let page = Attachment::from(talks.attach_asks());
        let first = told(&page);
        assert_eq!(first["kind"], "snapshot");
        page.acknowledge(Position::at(first["at"].as_u64().unwrap()));
        talks.hear(task, "one", asks("a2", "s3cret"), Instant::now());
        end();
        let next = told(&page);
        assert!(!next.to_string().contains("s3cret"), "{next}");
        assert_eq!(next["body"]["asks"].as_array().unwrap().len(), 1, "{next}");
    }
}

/// Each panel shows what its own agent asks, and no list of the work has it.
#[test]
fn what_a_panel_s_agent_says_is_in_its_own_conversation_alone() {
    let talks = Arc::new(HeldTalks::new());
    let of = |server: &str| OfPanel {
        talks: Arc::clone(&talks),
        ends: Arc::new(|_, _| {}),
        state_of_file: Arc::new(|_| None),
        ceiling: None,
        talk: Arc::new(PanelTalk::new(
            "/vault".into(),
            RunKind::InTheFolder,
            KeptTalk::new(
                Uuid::new_v4(),
                "one".into(),
                KeptPanel::OfTheFolder,
                server.to_owned(),
            ),
            Box::new(|_| None),
        )),
    };
    let (one, two) = (of("atlas-vault-1"), of("atlas-vault-2"));
    let list = Attachment::from(talks.attach_asks());
    told(&list);
    for (panel, terminal) in [(&one, "one"), (&two, "two")] {
        panel.opened(terminal);
        panel.hear(
            terminal,
            asks(&format!("of-{terminal}"), terminal),
            Instant::now(),
        );
    }
    talks.opened(Uuid::nil(), "a task's", "claude", Path::new("/task"));
    let next = told(&list);
    assert_eq!(next["body"]["standing"]["terminal"], "a task's", "{next}");

    let asks_in = |terminal: &str| {
        let of = OfTalk::new(Whose::Panel, terminal);
        let asks = talks.of(&of, |talk| Some(talk.view().asks.len()));
        asks.unwrap_or_default()
    };
    assert_eq!((asks_in("one"), asks_in("two")), (1, 1));
    two.forgotten("two");
    assert_eq!((asks_in("one"), asks_in("two")), (1, 0));
}
