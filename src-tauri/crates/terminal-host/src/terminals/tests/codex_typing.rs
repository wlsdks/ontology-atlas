//! A message and a stop from Atlas in Codex's own terminal, against the stand-in for it.

use agent_talk::{Ended, TurnLimit};
use serde_json::{Value, json};
use turn_engine::{LineBody, SentState, StopState, TalkStanding, TalkView};

use super::codex::{of_codex, panel, reported};
use super::ruled::{LeavesAll, Panel};
use super::*;
use crate::{HeldFrom, NotTyped, OwnMessage, Sent};

struct Scene {
    panel: Panel,
    id: String,
    screen: Screen,
}

impl Scene {
    fn resting() -> Self {
        Self::of(of_codex("look"))
    }

    fn of(asked: RuledRun) -> Self {
        let first = json!({ "turn_id": "t0", "prompt": "look" });
        let over = json!({ "turn_id": "t0", "last_assistant_message": "" });
        let scene = Self::opened(
            asked,
            &[
                reported("SessionStart", &json!({ "source": "startup" })),
                reported("UserPromptSubmit", &first),
                reported("Stop", &over),
            ],
        );
        scene.until("rest", |talk| talk.stands == TalkStanding::Answered);
        scene
    }

    fn opened(asked: RuledRun, reports: &[Value]) -> Self {
        let panel = panel("/bin/zsh");
        fs::write(panel.home().join("answers"), "trust").unwrap();
        fs::write(panel.home().join("draws"), "").unwrap();
        panel.reports(reports);
        let id = panel.open(asked);
        let screen = panel.desk.watch(&id);
        panel.told("draws-now");
        Self { panel, id, screen }
    }

    fn working() -> Self {
        let scene = Self::resting();
        assert_eq!(scene.send("WORKS"), Ok(Sent::Entered));
        scene.until("work", |talk| talk.stands == TalkStanding::Works);
        scene
    }

    fn does(&self, word: &str) {
        fs::write(self.panel.home().join("doing"), word).unwrap();
        fs::rename(
            self.panel.home().join("doing"),
            self.panel.home().join("does"),
        )
        .unwrap();
        until(
            word,
            || self.did().contains(&word.to_owned()),
            || self.screen.text(),
        );
        thread::sleep(Duration::from_millis(60));
    }

    fn did(&self) -> Vec<String> {
        let did = fs::read_to_string(self.panel.home().join("did"));
        did.unwrap_or_default().lines().map(str::to_owned).collect()
    }

    fn send(&self, text: &str) -> Result<Sent, NotTyped> {
        let message = OwnMessage::new(Uuid::new_v4(), text).unwrap();
        self.panel.desk.terminals.send(&self.id, &message)
    }

    fn stop(&self) -> Result<(), NotTyped> {
        self.panel.desk.terminals.stop(&self.id)
    }

    fn view(&self) -> TalkView {
        self.panel.heard.talk.lock().unwrap().view().clone()
    }

    #[track_caller]
    fn until(&self, what: &str, is_so: impl Fn(&TalkView) -> bool) {
        until(
            what,
            || is_so(&self.view()),
            || format!("{:?} {}", self.did(), self.screen.text()),
        );
    }

    fn is_said_back(&self, text: &str) {
        self.until(text, |talk| {
            let said = talk.lines.iter().filter(
                |line| matches!(&line.body, LineBody::Person { text: said, .. } if said == text),
            );
            let is_sent = talk
                .sending
                .as_ref()
                .is_some_and(|sent| sent.state == SentState::Sent);
            said.count() == 1 && is_sent
        });
    }
}

#[test]
fn a_message_goes_into_codex_s_line_and_is_entered_and_said_back_once() {
    let scene = Scene::resting();
    let message = OwnMessage::new(Uuid::new_v4(), "one\n두 번째").unwrap();
    let send = || scene.panel.desk.terminals.send(&scene.id, &message);
    assert_eq!(send(), Ok(Sent::Entered));
    assert_eq!(send(), Ok(Sent::Known));
    scene.is_said_back("one\n두 번째");
    assert_eq!(scene.did(), ["entered one", "두 번째"]);
}

/// In its call Codex would hand it to the model as words, and it tells nothing before its first turn.
#[test]
fn a_command_that_opens_codex_is_typed_and_a_message_goes_in_behind_it() {
    let scene = Scene::opened(of_codex("/status"), &[]);
    let is_entered = |talk: &TalkView| {
        let sent = talk.sending.as_ref();
        sent.is_some_and(|sent| sent.state == SentState::CommandEntered)
    };
    scene.until("a command", is_entered);
    scene.until("its Return", |_| !scene.did().is_empty());
    let args = &scene.panel.seen()["args"];
    assert!(!args.as_array().unwrap().contains(&json!("/status")));
    assert_eq!(scene.did(), ["entered /status"]);
    assert_eq!(scene.send("one"), Ok(Sent::Entered));
    scene.is_said_back("one");
}

/// Codex offers skills and files above the line, and Return would take the one that is chosen there.
#[test]
fn a_last_word_that_names_a_skill_and_a_long_message_are_entered_whole() {
    let scene = Scene::resting();
    let long = format!("{} $goog", "가".repeat(1200));
    for text in ["use $goog", "read @src/a.rs", &long] {
        assert_eq!(scene.send(text), Ok(Sent::Entered), "{text}");
        scene.is_said_back(text);
    }
    assert!(!scene.did().iter().any(|did| did.starts_with("chose")));
}

#[test]
fn a_question_of_codex_takes_neither_a_message_nor_a_stop() {
    let scene = Scene::working();
    scene.does("question");
    assert_eq!(scene.send("two"), Err(NotTyped::MenuStands));
    assert_eq!(scene.stop(), Err(NotTyped::MenuStands));
    assert_eq!(scene.did(), ["entered WORKS", "question"]);
}

#[test]
fn a_message_while_codex_works_goes_into_the_turn_that_runs() {
    let scene = Scene::working();
    assert_eq!(scene.send("and count"), Ok(Sent::Entered));
    scene.is_said_back("and count");
    let talk = scene.view();
    let [.., first, second] = &talk.lines[..] else {
        panic!("two lines");
    };
    assert!(first.turn.is_some() && first.turn == second.turn);
    assert_eq!(talk.stands, TalkStanding::Works);
}

#[test]
fn a_stop_is_one_escape_and_only_while_a_turn_runs() {
    let scene = Scene::working();
    assert_eq!(scene.stop(), Ok(()));
    scene.until("stopped", |talk| talk.stands == TalkStanding::Stopped);
    assert_eq!(
        scene.view().turns.last().unwrap().ended,
        Some(Ended::Stopped)
    );
    assert_eq!(scene.view().stopping, None::<StopState>);
    assert_eq!(scene.stop(), Err(NotTyped::NotWorking));
    assert_eq!(scene.did(), ["entered WORKS", "stopped"]);
}

/// With the keys of vi the first Escape leaves a mode of the line, and the turn would go on unnoticed.
#[test]
fn a_stop_that_may_do_something_else_is_left_to_the_terminal() {
    let scene = Scene::working();
    scene.does("vi");
    assert_eq!(scene.stop(), Err(NotTyped::LineNotFound));
    assert_eq!(scene.did(), ["entered WORKS", "vi"]);
}

#[test]
fn words_that_the_person_began_hold_a_message_back() {
    let scene = Scene::resting();
    scene.panel.desk.terminals.write(&scene.id, "half").unwrap();
    thread::sleep(Duration::from_millis(600));
    assert_eq!(scene.send("whole"), Err(NotTyped::HalfTyped));
    assert!(scene.did().is_empty());
}

#[test]
fn a_message_with_another_limit_waits_for_the_turn_that_runs() {
    let mut asked = of_codex("look");
    asked.judge = Some(Arc::new(LeavesAll));
    let scene = Scene::of(asked);
    assert_eq!(scene.send("WORKS"), Ok(Sent::Entered));
    scene.until("work", |talk| talk.stands == TalkStanding::Works);
    let message = OwnMessage::new(Uuid::new_v4(), "and look").unwrap();
    let message = message.held_to(TurnLimit::ReadsOnly);
    let send = || scene.panel.desk.terminals.send(&scene.id, &message);
    assert_eq!(send(), Err(NotTyped::OtherLimitInTurn));
    scene.does("finishes");
    scene.until("rest", |talk| talk.stands == TalkStanding::Answered);
    assert_eq!(send(), Ok(Sent::NeedsNewStart));
}

/// Its sandbox stays as it was started, so the panel has to begin it again for another limit.
#[test]
fn a_message_with_another_limit_than_codex_runs_with_is_not_typed() {
    let mut asked = of_codex("look");
    asked.judge = Some(Arc::new(LeavesAll));
    let scene = Scene::of(asked);
    let send = |limit| {
        let message = OwnMessage::new(Uuid::new_v4(), "go on").unwrap();
        let terminals = &scene.panel.desk.terminals;
        terminals.send(&scene.id, &message.held_to(limit))
    };
    let holds = |limit| scene.panel.desk.terminals.hold(&scene.id, limit);
    for limit in [TurnLimit::AsksEachWrite, TurnLimit::ReadsOnly] {
        assert_eq!(send(limit), Ok(Sent::NeedsNewStart));
        assert_eq!(holds(limit), Some(HeldFrom::ItsNextStart));
        assert_eq!(send(TurnLimit::Follows), Ok(Sent::NeedsNewStart));
        assert_eq!(holds(TurnLimit::Follows), Some(HeldFrom::Now));
    }
    let talk = || scene.panel.heard.talk.lock().unwrap();
    assert!(talk().view().sending.is_none(), "it goes another way");
    assert_eq!(send(TurnLimit::Follows), Ok(Sent::Entered));
    scene.is_said_back("go on");
    assert_eq!(scene.did(), ["entered go on"]);

    let terminals = &scene.panel.desk.terminals;
    terminals.write(&scene.id, "half").unwrap();
    thread::sleep(Duration::from_millis(600));
    assert_eq!(send(TurnLimit::ReadsOnly), Err(NotTyped::HalfTyped));
}
