//! The four operations as the page asks them, over a screen that notes what reaches it.

use std::sync::{Arc, Mutex};

use act_door::{CatalogueBuilder, Dispatched};
use serde_json::{Value, json};
use tauri::UserAttentionType;

use super::super::{AttentionFailure, Needs, PersonsScreen};
use super::register;
use crate::transports::page::tests::MINT;

#[derive(Default)]
struct NotedScreen {
    has_no_plugin: bool,
    window_says: Option<bool>,
    reached: Mutex<Vec<String>>,
}

impl PersonsScreen for NotedScreen {
    fn can_notify(&self) -> bool {
        !self.has_no_plugin
    }

    fn notify(&self, title: String, body: String, sounds: bool) -> Result<(), AttentionFailure> {
        if self.has_no_plugin {
            return Err(AttentionFailure::Refused);
        }
        self.reached
            .lock()
            .unwrap()
            .push(format!("{title} | {body} | {sounds}"));
        Ok(())
    }

    fn ask_for_attention(&self, how: UserAttentionType) -> Result<(), AttentionFailure> {
        self.reached.lock().unwrap().push(format!("{how:?}"));
        Ok(())
    }

    fn is_window_focused(&self) -> Option<bool> {
        self.window_says
    }
}

fn asked(screen: &Arc<NotedScreen>, name: &str, input: &Value) -> Result<String, &'static str> {
    let mut catalogue = CatalogueBuilder::default();
    register(
        &mut catalogue,
        &Needs(Arc::clone(screen) as Arc<dyn PersonsScreen>),
    );
    let catalogue = catalogue.build().expect("no name twice");
    match catalogue.dispatch(&MINT.caller(), name, input) {
        Ok(Dispatched::Answered(answer)) => Ok(answer.into_string()),
        Ok(_) => panic!("{name} was left waiting"),
        Err(failure) => Err(failure.code()),
    }
}

#[test]
fn a_notice_reaches_the_screen_as_two_cleaned_lines() {
    let screen = Arc::default();
    let notice = json!({ "title": "Codex\u{202E}\nneeds you", "body": " atlas ", "sounds": true });
    assert_eq!(
        asked(&screen, "attention_notify", &notice),
        Ok("null".into())
    );
    let blank = json!({ "title": "\u{200B}\n", "body": "atlas", "sounds": false });
    assert_eq!(
        asked(&screen, "attention_notify", &blank),
        Err("attention-refused")
    );
    assert_eq!(
        *screen.reached.lock().unwrap(),
        ["Codex needs you | atlas | true"]
    );
}

#[test]
fn a_waiting_agent_keeps_asking_and_an_ended_one_asks_once() {
    let screen = Arc::default();
    for is_waiting in [true, false] {
        let input = json!({ "isWaiting": is_waiting });
        asked(&screen, "attention_request", &input).unwrap();
    }
    assert_eq!(
        *screen.reached.lock().unwrap(),
        ["Critical", "Informational"]
    );
}

#[test]
fn a_plugin_that_did_not_load_is_said_and_not_guessed() {
    let screen = Arc::new(NotedScreen {
        has_no_plugin: true,
        ..NotedScreen::default()
    });
    let readiness = asked(&screen, "attention_readiness", &json!({})).unwrap();
    assert!(
        readiness.contains(r#""notifications":"unavailable""#),
        "{readiness}"
    );
    let notice = json!({ "title": "Codex", "body": "atlas", "sounds": true });
    assert_eq!(
        asked(&screen, "attention_notify", &notice),
        Err("attention-refused")
    );
}

#[test]
fn a_window_that_cannot_say_counts_as_focused() {
    for (window_says, told) in [(None, "true"), (Some(true), "true"), (Some(false), "false")] {
        let screen = Arc::new(NotedScreen {
            window_says,
            ..NotedScreen::default()
        });
        let answer = asked(&screen, "attention_window_focused", &json!({}));
        assert_eq!(answer, Ok(told.into()));
    }
}
