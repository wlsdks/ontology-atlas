//! A message and a stop from Atlas, against a stand-in whose drawing is made up.

use std::io::Write as _;
use std::os::unix::net::UnixStream;
use std::time::{SystemTime, UNIX_EPOCH};

use agent_programs::CLAUDE_WITH_A_LINE;
use agent_talk::{Answers, Can, WhyNotEntered};
use turn_engine::{LineBody, SentState, StopState, TalkStanding, TalkView};

use super::*;
use crate::talk::STANDS_FOR;
use crate::{EnteredBy, NotTyped, OwnMessage, Sent};

struct Folded(Mutex<turn_engine::Talk>);

impl HearsTalk for Folded {
    fn opened(&self, _: &str) {}

    fn hear(&self, _: &str, heard: Vec<Heard>, now: Instant) -> Option<Instant> {
        let mut talk = self.0.lock().unwrap();
        talk.pass_time(now);
        for one in heard {
            talk.hear(one, now);
        }
        talk.waits_until()
    }

    fn forgotten(&self, _: &str) {}
}

struct Scene {
    desk: Desk,
    id: String,
    screen: Screen,
    talk: Arc<Folded>,
}

impl Scene {
    /// Claude Code is heard and rests, its input line empty.
    fn resting() -> Self {
        let scene = Self::before_a_hook("");
        scene.does("starts");
        scene.until("heard", |talk| talk.hears == turn_engine::Hears::Yes);
        scene
    }

    fn before_a_hook(does: &str) -> Self {
        let mut desk = Desk::with("/bin/zsh");
        desk.draws_as("claude");
        desk.program("claude", CLAUDE_WITH_A_LINE);
        fs::write(desk.account.home.join("waits"), "").unwrap();
        if !does.is_empty() {
            fs::write(desk.account.home.join("does"), does).unwrap();
        }
        let answers = Answers::HereOrElsewhere;
        let talk = Arc::new(Folded(Mutex::new(turn_engine::Talk::new(Can { answers }))));
        desk.talk = Some(Arc::<Folded>::clone(&talk));
        let id = desk.open(Program::Talk(&ClaudeCode, a_start()));
        let screen = desk.watch(&id);
        let scene = Self {
            desk,
            id,
            screen,
            talk,
        };
        if does.is_empty() {
            scene.screen.wait_for("for shortcuts");
        } else {
            scene.wait_did(does);
        }
        scene
    }

    fn working() -> Self {
        let scene = Self::resting();
        assert_eq!(scene.send("WORKS"), Ok(Sent::Entered));
        scene.until("work", |talk| talk.stands == TalkStanding::Works);
        scene
    }

    /// Has the stand-in do it, and waits until it did and drew it.
    fn does(&self, word: &str) {
        let file = self.desk.account.home.join("does");
        fs::write(self.desk.account.home.join("doing"), word).unwrap();
        fs::rename(self.desk.account.home.join("doing"), file).unwrap();
        self.wait_did(word);
    }

    fn wait_did(&self, word: &str) {
        let has_done = || self.did().iter().any(|did| did == word);
        until(word, has_done, || self.screen.text());
        thread::sleep(Duration::from_millis(60));
    }

    fn did(&self) -> Vec<String> {
        let did = fs::read_to_string(self.desk.account.home.join("did"));
        did.unwrap_or_default().lines().map(str::to_owned).collect()
    }

    /// Every key of Atlas's that chose, entered or stopped something.
    fn keys(&self) -> Vec<String> {
        let mut did = self.did();
        let is_a_key = |did: &String| {
            [
                "entered", "chose", "escape", "a return", "dropped", "opened",
            ]
            .iter()
            .any(|key| did.starts_with(key))
        };
        did.retain(is_a_key);
        did
    }

    /// No less than the time from the words to the menu behind them, by the stand-in's own clock.
    fn menu_came_within(&self) -> Duration {
        let mut within = None;
        let is_told = || {
            within = self.did().iter().find_map(|did| {
                let told = did.strip_prefix("a menu within ")?.strip_suffix(" us")?;
                told.parse().ok().map(Duration::from_micros)
            });
            within.is_some()
        };
        until("menu", is_told, || self.screen.text());
        within.unwrap()
    }

    fn message(text: &str) -> OwnMessage {
        OwnMessage::new(Uuid::new_v4(), text).unwrap()
    }

    fn send(&self, text: &str) -> Result<Sent, NotTyped> {
        let before = self.keys().len();
        let sent = self.desk.terminals.send(&self.id, &Self::message(text));
        // The Return is typed then, and the agent has yet to read it.
        if matches!(sent, Ok(Sent::Entered | Sent::CommandEntered)) {
            let is_read = || self.keys().len() > before;
            until("its Return", is_read, || self.screen.text());
        }
        sent
    }

    /// Typed for the person to enter.
    fn leaves(&self, message: &OwnMessage) -> Result<Sent, NotTyped> {
        let message = message.clone().entered_by(EnteredBy::ThePerson);
        self.desk.terminals.send(&self.id, &message)
    }

    fn refuses_a_question(&self) {
        self.does("asks");
        self.until("a question", |talk| talk.stands == TalkStanding::Asks);
        let ask = self.view().asks[0].id.clone();
        let refusal: Order<()> = Order::Refuse {
            right: RightToAnswer::of(ask),
            reason: String::new(),
        };
        assert_eq!(self.desk.terminals.answer(refusal), Arrived::Sent);
    }

    fn stop(&self) -> Result<(), NotTyped> {
        self.desk.terminals.stop(&self.id)
    }

    fn types(&self, keys: &str) {
        self.desk.terminals.write(&self.id, keys).unwrap();
        thread::sleep(Duration::from_millis(600));
    }

    /// A report as a hook begins it, asked for at `at`; what follows it may still come.
    fn a_question_begins(&self, at: SystemTime, rest: &[u8]) -> UnixStream {
        let terminal = self.desk.terminals.find(&self.id).unwrap();
        let hooks = terminal.hooks().unwrap().hooks();
        let folder = hooks["PermissionRequest"][0]["hooks"][0]["args"][3].as_str();
        let socket = Path::new(folder.unwrap()).join("talk");
        let mut hook = UnixStream::connect(socket).unwrap();
        let at = at.duration_since(UNIX_EPOCH).unwrap();
        let head = format!("asks {}.{:06}\n", at.as_secs(), at.subsec_micros());
        hook.write_all(&[head.as_bytes(), rest].concat()).unwrap();
        hook
    }

    fn view(&self) -> TalkView {
        self.talk.0.lock().unwrap().view().clone()
    }

    #[track_caller]
    fn until(&self, what: &str, is_so: impl Fn(&TalkView) -> bool) {
        until(
            what,
            || is_so(&self.view()),
            || format!("{:?} {}", self.state(), self.screen.text()),
        );
    }

    fn state(&self) -> Option<SentState> {
        self.view().sending.map(|sent| sent.state)
    }

    #[track_caller]
    fn until_state(&self, state: Option<SentState>) {
        self.until(&format!("{state:?}"), |talk| {
            talk.sending.as_ref().map(|sent| sent.state) == state
        });
    }

    /// What the person wrote, as the talk has it.
    fn persons(&self) -> Vec<String> {
        let lines = self.view().lines.into_iter();
        let texts = lines.filter_map(|line| match line.body {
            LineBody::Person { text, .. } => Some(text),
            _ => None,
        });
        texts.collect()
    }
}

#[test]
fn a_message_is_typed_entered_and_said_back_once() {
    let scene = Scene::resting();
    let message = Scene::message("배송비 규칙을 고쳐 줘 & run it");
    let press = || scene.desk.terminals.send(&scene.id, &message);
    // Both presses at once, and one more afterwards.
    let sent = thread::scope(|scope| {
        let presses = [(); 2].map(|()| scope.spawn(press));
        presses.map(|press| press.join().unwrap().unwrap())
    });
    assert!(
        sent.contains(&Sent::Entered) && sent.contains(&Sent::Known),
        "{sent:?}"
    );
    scene.until_state(Some(SentState::Sent));
    assert_eq!(press(), Ok(Sent::Known));
    assert_eq!(scene.keys(), ["entered 배송비 규칙을 고쳐 줘 & run it"]);
    assert_eq!(scene.persons(), ["배송비 규칙을 고쳐 줘 & run it"]);
    let here = |body: &LineBody| matches!(body, LineBody::Person { written, .. } if *written == agent_talk::Written::Here);
    assert!(scene.view().lines.iter().any(|line| here(&line.body)));
}

#[test]
fn a_long_message_and_one_of_many_wide_letters_are_known_in_the_line() {
    let scene = Scene::resting();
    let wide = "한글로 길게 쓴 말이 여러 줄로 접혀도 그대로 읽힌다. ".repeat(12);
    for text in [
        &wide,
        "one\ntwo\nthree",
        &"a line\n".repeat(60),
        &"가나다 ".repeat(700),
    ] {
        assert_eq!(scene.send(text), Ok(Sent::Entered), "{text}");
        scene.until_state(Some(SentState::Sent));
    }
    assert_eq!(
        scene
            .keys()
            .iter()
            .filter(|key| key.starts_with("entered"))
            .count(),
        4
    );
}

/// Longer than the seven rows that are drawn of a message in the terminal of a scene.
fn a_message_of_many_rows() -> String {
    "한글로 길게 쓴 말이 여러 줄로 접힌다. ".repeat(18)
}

#[test]
fn a_message_longer_than_its_line_shows_is_entered_and_the_terminal_keeps_its_size() {
    let scene = Scene::resting();
    let size = || scene.desk.terminals.size(&scene.id).unwrap();
    let before = size();
    let message = a_message_of_many_rows();
    assert_eq!(scene.send(&message), Ok(Sent::Entered));
    scene.until_state(Some(SentState::Sent));
    assert_eq!(
        scene.keys(),
        [format!("entered {}", message.trim_end())],
        "whole and once"
    );
    assert_eq!(size(), before);
    let draws = |rows: &str| {
        scene
            .did()
            .iter()
            .rfind(|did| did.starts_with("draws"))
            .is_some_and(|did| did == rows)
    };
    until(
        "its own rows",
        || draws("draws 7 rows"),
        || scene.screen.text(),
    );
}

#[test]
fn a_long_message_that_lost_its_beginning_is_not_entered() {
    let scene = Scene::resting();
    scene.does("cuts a paste");
    let why = WhyNotEntered::NotThere;
    assert_eq!(
        scene.send(&a_message_of_many_rows()),
        Ok(Sent::NotEntered(why))
    );
    assert_eq!(scene.keys(), [""; 0]);
    let size = scene.desk.terminals.size(&scene.id).unwrap();
    assert_eq!(size, Size { cols: 80, rows: 24 });
}

#[test]
fn a_page_that_changes_its_size_while_a_long_message_is_sent_keeps_the_new_one() {
    let scene = Scene::resting();
    let message = Scene::message(&a_message_of_many_rows());
    let new = Size { cols: 80, rows: 20 };
    let sent = thread::scope(|scope| {
        let sends = scope.spawn(|| scene.desk.terminals.send(&scene.id, &message));
        let is_taller = || scene.did().iter().any(|did| did.starts_with("draws"));
        until("more rows", is_taller, || scene.screen.text());
        scene.desk.terminals.resize(&scene.id, new).unwrap();
        sends.join().unwrap()
    });
    assert_eq!(sent, Ok(Sent::Entered));
    assert_eq!(scene.desk.terminals.size(&scene.id).unwrap(), new);
}

#[test]
fn a_page_that_tells_its_size_again_while_a_long_message_is_sent_holds_it_back_no_longer() {
    let scene = Scene::resting();
    let message = Scene::message(&a_message_of_many_rows());
    let page = Size { cols: 80, rows: 24 };
    let sent = thread::scope(|scope| {
        let sends = scope.spawn(|| scene.desk.terminals.send(&scene.id, &message));
        let is_taller = || scene.did().iter().any(|did| did.starts_with("draws"));
        until("more rows", is_taller, || scene.screen.text());
        // As the box beside it does, which is empty again once the message is on its way.
        scene.desk.terminals.resize(&scene.id, page).unwrap();
        sends.join().unwrap()
    });
    assert_eq!(sent, Ok(Sent::Entered));
    assert_eq!(scene.desk.terminals.size(&scene.id).unwrap(), page);
}

#[test]
fn a_long_message_is_entered_in_a_terminal_too_low_for_both_its_rules() {
    let scene = Scene::resting();
    let low = Size { cols: 80, rows: 6 };
    scene.desk.terminals.resize(&scene.id, low).unwrap();
    until(
        "a low terminal",
        || scene.did().iter().any(|did| did == "draws 3 rows"),
        || scene.screen.text(),
    );
    assert_eq!(scene.send(&a_message_of_many_rows()), Ok(Sent::Entered));
    scene.until_state(Some(SentState::Sent));
    assert_eq!(scene.desk.terminals.size(&scene.id).unwrap(), low);
}

#[test]
fn a_terminal_too_low_for_the_input_line_takes_a_message_and_a_stop_but_no_return_at_a_menu() {
    let scene = Scene::resting();
    // Of the empty line and the rows around it the last three are left.
    let low = Size { cols: 80, rows: 3 };
    scene.desk.terminals.resize(&scene.id, low).unwrap();
    assert_eq!(scene.send("WORKS"), Ok(Sent::Entered));
    scene.until("work", |talk| talk.stands == TalkStanding::Works);
    assert_eq!(scene.stop(), Ok(()));
    scene.until("the stop", |talk| talk.stands == TalkStanding::Stopped);
    scene.does("menu");
    assert_eq!(scene.send("hello"), Err(NotTyped::MenuStands));
    assert_eq!(scene.keys(), ["entered WORKS", "escape"]);
    assert_eq!(scene.desk.terminals.size(&scene.id).unwrap(), low);
}

#[test]
fn a_low_terminal_keeps_its_size_while_a_short_message_is_sent_beside_what_is_drawn() {
    let scene = Scene::resting();
    let low = Size { cols: 80, rows: 16 };
    scene.desk.terminals.resize(&scene.id, low).unwrap();
    until(
        "a low terminal",
        || scene.did().iter().any(|did| did == "draws 3 rows"),
        || scene.screen.text(),
    );
    scene.does("goes on drawing");
    for _ in 0..5 {
        assert_eq!(scene.send("hello"), Ok(Sent::Entered));
        scene.until_state(Some(SentState::Sent));
    }
    let told = scene.did();
    let sizes = told.iter().filter(|did| did.starts_with("draws")).count();
    assert_eq!(sizes, 1, "{told:?}");
}

#[test]
fn half_typed_words_of_many_rows_hold_a_message_back_and_no_stop() {
    let scene = Scene::working();
    scene.types(&a_message_of_many_rows());
    assert_eq!(scene.send("hello"), Err(NotTyped::HalfTyped));
    assert_eq!(scene.stop(), Ok(()));
    scene.until("the stop", |talk| talk.stands == TalkStanding::Stopped);
}

#[test]
fn the_end_of_a_paste_inside_a_message_ends_nothing_and_presses_nothing() {
    let scene = Scene::resting();
    let planted = "read this\x1b[201~\x1b\x03 and\u{9b}201~ go on";
    assert_eq!(scene.send(planted), Ok(Sent::Entered));
    scene.until_state(Some(SentState::Sent));
    assert_eq!(scene.keys(), ["entered read this[201~ and201~ go on"]);
}

#[test]
fn nothing_is_typed_where_a_return_would_choose() {
    let scene = Scene::before_a_hook("trust");
    assert_eq!(scene.send("hello"), Err(NotTyped::NotHeard));
    scene.does("starts");
    scene.until("heard", |talk| talk.hears == turn_engine::Hears::Yes);
    for (shows, why) in [
        ("menu", NotTyped::MenuStands),
        ("trust", NotTyped::MenuStands),
        ("choices", NotTyped::MenuStands),
        ("new look", NotTyped::LineNotFound),
    ] {
        scene.does(shows);
        assert_eq!(scene.send("hello"), Err(why), "{shows}");
    }
    assert_eq!(scene.keys(), [""; 0]);
    assert!(scene.view().sending.is_none());
}

#[test]
fn what_was_said_before_is_no_menu_though_it_has_the_sign_of_one() {
    let scene = Scene::resting();
    let numbered = "1. fix the WORKS button\n2. run the tests";
    assert_eq!(scene.send(numbered), Ok(Sent::Entered));
    scene.until("work", |talk| talk.stands == TalkStanding::Works);
    scene.does("says   ⎿   ❯ src/a.test.ts (3 tests | 1 failed)");
    assert_eq!(scene.stop(), Ok(()));
    scene.until("the stop", |talk| talk.stands == TalkStanding::Stopped);
    assert_eq!(scene.send("hello"), Ok(Sent::Entered));
}

#[test]
fn a_stop_never_reaches_the_turn_after_the_one_it_was_pressed_in() {
    let scene = Scene::working();
    scene.does("forgets");
    scene.does("new look");
    let stopped = thread::scope(|scope| {
        let stop = scope.spawn(|| scene.stop());
        thread::sleep(Duration::from_millis(50));
        scene.does("goes on with the next");
        stop.join().unwrap()
    });
    // Between the two turns none runs.
    assert!(
        matches!(stopped, Err(NotTyped::Busy | NotTyped::NotWorking)),
        "{stopped:?}"
    );
    assert_eq!(scene.keys(), ["entered WORKS"]);
}

const LEFT: Option<SentState> = Some(SentState::NotEntered {
    why: WhyNotEntered::LeftToThePerson,
});

#[test]
fn words_left_to_the_person_stand_once_with_no_return_until_they_press_it() {
    let scene = Scene::resting();
    let passed = Scene::message("From \"the fee\"\nthe limit is\r\n50,000");
    let press = || scene.leaves(&passed);
    let sent = thread::scope(|scope| {
        let presses = [(); 2].map(|()| scope.spawn(press));
        presses.map(|press| press.join().unwrap().unwrap())
    });
    assert!(
        sent.contains(&Sent::TypedOnly) && sent.contains(&Sent::Known),
        "{sent:?}"
    );
    scene.screen.wait_for("50,000");
    scene.until_state(LEFT);
    thread::sleep(Duration::from_millis(700));
    assert_eq!(
        scene.leaves(&Scene::message("more")),
        Err(NotTyped::HalfTyped)
    );
    assert_eq!(scene.keys(), [""; 0]);
    scene.types("\r");
    scene.until("the person's Return", |talk| {
        talk.sending
            .as_ref()
            .is_none_or(|sent| sent.state == SentState::Sent)
    });
    assert_eq!(
        scene.did()[1..],
        ["entered From \"the fee\"", "the limit is", "50,000"]
    );
}

#[test]
fn words_left_to_the_person_wait_beside_a_turn_and_go_from_the_view_once_the_line_is_cleared() {
    let scene = Scene::working();
    assert_eq!(scene.leaves(&Scene::message("ab")), Ok(Sent::TypedOnly));
    scene.until_state(LEFT);
    assert_eq!(scene.view().stands, TalkStanding::Works);
    scene.types("\x7f\x7f");
    scene.until_state(None);
    assert_eq!(scene.keys(), ["entered WORKS"]);
}

#[test]
fn words_left_to_the_person_are_told_as_never_entered_when_the_agent_leaves_with_them() {
    let scene = Scene::resting();
    assert_eq!(scene.leaves(&Scene::message("hello")), Ok(Sent::TypedOnly));
    scene.does("asks");
    scene.until("a question", |talk| talk.stands == TalkStanding::Asks);
    scene.until_state(LEFT);
    fs::write(scene.desk.account.home.join("does"), "leaves").unwrap();
    scene.until("the end", |talk| talk.stands == TalkStanding::Ended);
    scene.until_state(LEFT);
    assert_eq!(scene.keys(), [""; 0]);
}

#[test]
fn no_control_character_of_words_left_to_the_person_reaches_the_program() {
    let scene = Scene::resting();
    let planted = "read\x1b[201~\r/quit\r\x1b\x03\x04\u{9b}201~\x1b]0;x\x07 this";
    assert_eq!(scene.leaves(&Scene::message(planted)), Ok(Sent::TypedOnly));
    scene.screen.wait_for("/quit");
    scene.until_state(LEFT);
    assert_eq!(scene.keys(), [""; 0]);
    scene.types("\r");
    scene.until("sent", |talk| talk.stands == TalkStanding::Answered);
    assert_eq!(
        scene.did()[1..],
        ["entered read[201~", "/quit", "201~]0;x this"]
    );
}

#[test]
fn words_are_left_to_the_person_only_in_an_empty_line_that_nothing_stands_before() {
    let scene = Scene::resting();
    let passed = Scene::message("hello");
    scene.types("half a w");
    assert_eq!(scene.leaves(&passed), Err(NotTyped::HalfTyped));
    scene.does("clears");
    for (shows, why) in [
        ("menu", NotTyped::MenuStands),
        ("new look", NotTyped::LineNotFound),
    ] {
        scene.does(shows);
        assert_eq!(scene.leaves(&passed), Err(why), "{shows}");
    }
    scene.does("asks");
    scene.until("a question", |talk| talk.stands == TalkStanding::Asks);
    assert_eq!(scene.leaves(&passed), Err(NotTyped::Asks));
    fs::write(scene.desk.account.home.join("does"), "leaves").unwrap();
    scene.until("the end", |talk| talk.stands == TalkStanding::Ended);
    assert_eq!(scene.leaves(&passed), Err(NotTyped::Gone));
    assert_eq!(scene.keys(), [""; 0]);
    assert!(scene.view().sending.is_none());
}

#[test]
fn a_question_takes_neither_a_message_nor_a_stop() {
    let scene = Scene::working();
    scene.does("asks");
    scene.until("a question", |talk| talk.stands == TalkStanding::Asks);
    assert_eq!(scene.send("hello"), Err(NotTyped::Asks));
    assert_eq!(scene.stop(), Err(NotTyped::Asks));
    assert_eq!(scene.keys(), ["entered WORKS"]);
}

#[test]
fn a_question_whose_report_is_on_its_way_holds_a_message_back() {
    let scene = Scene::resting();
    let _hook = scene.a_question_begins(SystemTime::now(), b"");
    thread::sleep(Duration::from_millis(100));
    assert_eq!(scene.send("hello"), Err(NotTyped::Asks));
    assert_eq!(scene.keys(), [""; 0]);
}

/// The answer is heard before the menu it answered is drawn away.
#[test]
fn a_stop_waits_for_the_menu_that_was_answered_from_here() {
    let scene = Scene::working();
    scene.refuses_a_question();
    thread::scope(|scope| {
        let stopped = scope.spawn(|| scene.stop());
        thread::sleep(Duration::from_millis(700));
        assert_eq!(scene.keys(), ["entered WORKS"]);
        scene.does("line");
        assert_eq!(stopped.join().unwrap(), Ok(()));
    });
    scene.until("the stop", |talk| talk.stands == TalkStanding::Stopped);
    assert_eq!(scene.keys(), ["entered WORKS", "escape"]);
}

#[test]
fn a_stop_is_done_where_the_turn_ends_by_the_answer_itself() {
    let scene = Scene::working();
    scene.refuses_a_question();
    thread::scope(|scope| {
        let stopped = scope.spawn(|| scene.stop());
        scene.does("finishes");
        assert_eq!(stopped.join().unwrap(), Ok(()));
    });
    assert_eq!(scene.keys(), ["entered WORKS"]);
}

#[test]
fn a_stop_says_that_a_menu_stands_where_it_outlasts_its_answer_or_is_the_person_s_own() {
    let scene = Scene::working();
    scene.refuses_a_question();
    assert_eq!(scene.stop(), Err(NotTyped::MenuStands));
    scene.refuses_a_question();
    scene.does("line");
    scene.types("/model\r");
    let begun = Instant::now();
    assert_eq!(scene.stop(), Err(NotTyped::MenuStands));
    assert!(begun.elapsed() < Duration::from_secs(1));
    assert_eq!(scene.keys(), ["entered WORKS", "opened a menu"]);
}

/// Its answer may have been the Return.
#[test]
fn a_question_that_began_before_return_was_pressed_is_left_to_the_terminal() {
    let scene = Scene::working();
    let before = SystemTime::now();
    assert_eq!(scene.send("hello"), Ok(Sent::Entered));
    let request = br#"{"hook_event_name":"PermissionRequest","tool_name":"Bash","tool_input":{"command":"one"}}"#;
    let _hook = scene.a_question_begins(before, &[request.as_slice(), &[0]].concat());
    scene.until("a question there", |talk| {
        talk.stands == TalkStanding::AsksElsewhere
    });
}

#[test]
fn a_program_that_marks_no_paste_is_typed_nothing() {
    let scene = Scene::resting();
    scene.does("takes no pastes");
    assert_eq!(scene.send("hello"), Err(NotTyped::LineNotFound));
    assert_eq!(scene.keys(), [""; 0]);
}

#[test]
fn a_menu_that_opens_a_moment_after_the_words_are_drawn_gets_no_return() {
    let limit = Instant::now() + PATIENCE;
    let (scene, sent) = loop {
        let scene = Scene::resting();
        scene.does("opens a menu behind words");
        let sent = scene.send("hello");
        if scene.menu_came_within() < STANDS_FOR {
            break (scene, sent);
        }
        // A busy computer held the stand-in up, and nobody can know of a menu that is not drawn yet.
        assert!(Instant::now() < limit, "no menu came in time");
    };
    let why = WhyNotEntered::MenuStands;
    assert_eq!(sent, Ok(Sent::NotEntered(why)));
    assert_eq!(scene.keys(), [""; 0]);
    scene.until_state(Some(SentState::NotEntered { why }));
}

#[test]
fn a_message_of_which_only_the_end_stands_there_is_not_entered() {
    let scene = Scene::resting();
    scene.does("cuts a paste");
    let why = WhyNotEntered::NotThere;
    assert_eq!(scene.send("do not delete it"), Ok(Sent::NotEntered(why)));
    assert_eq!(scene.keys(), [""; 0]);
}

#[test]
fn half_typed_words_hold_a_message_back_until_the_line_is_empty_again() {
    let scene = Scene::resting();
    scene.types("half");
    assert_eq!(scene.send("hello"), Err(NotTyped::HalfTyped));
    scene.types("\x7f\x7f\x7f\x7f");
    assert_eq!(scene.send("hello"), Ok(Sent::Entered));
    scene.until_state(Some(SentState::Sent));
    // An arrow brings earlier words back, and a key that is not drawn yet may have done anything.
    scene.desk.terminals.write(&scene.id, "\x1b[A").unwrap();
    assert_eq!(scene.send("again"), Err(NotTyped::JustTyped));
    thread::sleep(Duration::from_millis(600));
    assert_eq!(scene.send("again"), Err(NotTyped::HalfTyped));
    assert_eq!(scene.keys(), ["entered hello"]);
}

#[test]
fn a_command_typed_in_the_terminal_locks_nothing_once_its_menu_is_closed() {
    let scene = Scene::resting();
    scene.types("/model\r");
    assert_eq!(scene.send("hello"), Err(NotTyped::MenuStands));
    scene.types("\x1b");
    assert_eq!(scene.send("hello"), Ok(Sent::Entered));
}

#[test]
fn a_command_is_entered_and_nothing_waits_for_it_to_be_said_back() {
    let scene = Scene::resting();
    assert_eq!(scene.send("/model"), Ok(Sent::CommandEntered));
    scene.until_state(Some(SentState::CommandEntered));
    // Its menu is the person's, and no message chooses in it.
    assert_eq!(scene.keys(), ["opened a menu"]);
    assert_eq!(scene.send("hello"), Err(NotTyped::MenuStands));
    scene.types("\x1b");
    assert_eq!(scene.send("hello"), Ok(Sent::Entered));
    scene.until_state(Some(SentState::Sent));
}

#[test]
fn a_command_of_which_only_the_end_stands_there_is_not_entered() {
    let scene = Scene::resting();
    scene.does("cuts a paste");
    let why = WhyNotEntered::NotThere;
    assert_eq!(scene.send("/model"), Ok(Sent::NotEntered(why)));
    assert_eq!(scene.keys(), [""; 0]);
}

#[test]
fn a_line_for_the_shell_is_typed_and_left_for_the_person_to_enter() {
    let scene = Scene::resting();
    assert_eq!(scene.send("!rm a"), Ok(Sent::TypedOnly));
    thread::sleep(Duration::from_millis(600));
    assert_eq!(scene.keys(), [""; 0]);
    assert_eq!(scene.send("hello"), Err(NotTyped::HalfTyped));
}

#[test]
fn a_key_of_the_person_s_between_the_words_and_return_keeps_return_back() {
    let scene = Scene::resting();
    scene.does("slow");
    let message = Scene::message("hello");
    let sent = thread::scope(|scope| {
        let sends = scope.spawn(|| scene.desk.terminals.send(&scene.id, &message));
        thread::sleep(Duration::from_millis(100));
        scene.desk.terminals.write(&scene.id, "x").unwrap();
        sends.join().unwrap()
    });
    assert_eq!(sent, Ok(Sent::NotEntered(WhyNotEntered::PersonTyped)));
    let why = WhyNotEntered::PersonTyped;
    scene.until_state(Some(SentState::NotEntered { why }));
    assert_eq!(scene.view().sending.unwrap().text, "hello");
    thread::sleep(Duration::from_millis(600));
    assert_eq!(scene.send("more"), Err(NotTyped::HalfTyped));
    // The person takes the words out there, and with them the state goes by itself.
    scene.types(&"\x7f".repeat(6));
    scene.until_state(None);
    assert_eq!(scene.keys(), [""; 0]);
    assert_eq!(scene.send("more"), Ok(Sent::Entered));
}

#[test]
fn words_that_were_not_entered_are_sent_once_the_person_enters_them() {
    let scene = Scene::resting();
    scene.does("new look");
    scene.does("line");
    scene.does("slow");
    let message = Scene::message("hello");
    thread::scope(|scope| {
        let sends = scope.spawn(|| scene.desk.terminals.send(&scene.id, &message));
        thread::sleep(Duration::from_millis(100));
        scene.desk.terminals.write(&scene.id, "\x1b[C").unwrap();
        let became = sends.join().unwrap();
        assert_eq!(became, Ok(Sent::NotEntered(WhyNotEntered::PersonTyped)));
    });
    scene.types("\r");
    scene.until_state(Some(SentState::Sent));
    assert_eq!(scene.keys(), ["entered hello"]);
}

#[test]
fn a_return_or_its_report_that_is_lost_is_told_as_not_confirmed() {
    for loses in ["deaf", "loses UserPromptSubmit"] {
        let scene = Scene::resting();
        scene.does(loses);
        assert_eq!(scene.send("hello"), Ok(Sent::Entered));
        scene.until_state(Some(SentState::NotTold));
        assert_eq!(
            scene.keys().len(),
            1,
            "never a second Return: {:?}",
            scene.keys()
        );
        assert_eq!(scene.persons(), [""; 0]);
    }
}

#[test]
fn a_second_message_while_it_works_waits_for_its_turn() {
    let scene = Scene::working();
    assert_eq!(scene.send("and then this"), Ok(Sent::Entered));
    scene.until_state(Some(SentState::Sent));
    let lines = scene.view().lines;
    let last = lines.last().unwrap();
    assert!(last.turn.is_none(), "it is of no turn yet");
    assert_eq!(scene.view().stands, TalkStanding::Works);
}

#[test]
fn a_message_sent_right_after_another_waits_until_the_line_has_let_that_one_go() {
    let scene = Scene::resting();
    scene.does("keeps entered words a while");
    let first = Scene::message("one");
    let sent = scene.desk.terminals.send(&scene.id, &first);
    assert_eq!(sent, Ok(Sent::Entered));
    assert_eq!(scene.keys(), [""; 0], "its words still stand in the line");
    let second = Scene::message("two");
    let sent = scene.desk.terminals.send(&scene.id, &second);
    assert_eq!(sent, Ok(Sent::Entered));
    until("both", || scene.keys().len() == 2, || scene.screen.text());
    assert_eq!(scene.keys(), ["entered one", "entered two"]);
}

#[test]
fn a_terminal_that_ends_meanwhile_takes_no_message_and_says_so() {
    let scene = Scene::resting();
    scene.does("slow");
    let message = Scene::message("hello");
    let sent = thread::scope(|scope| {
        let sends = scope.spawn(|| scene.desk.terminals.send(&scene.id, &message));
        thread::sleep(Duration::from_millis(50));
        scene.desk.terminals.end(&scene.id).unwrap();
        sends.join().unwrap()
    });
    assert_eq!(sent, Ok(Sent::NotEntered(WhyNotEntered::Gone)));
    assert_eq!(scene.send("more"), Err(NotTyped::Gone));
    assert_eq!(scene.stop(), Err(NotTyped::Gone));
}

#[test]
fn a_stop_is_one_escape_and_is_done_when_the_agent_says_so() {
    let scene = Scene::working();
    assert_eq!(scene.stop(), Ok(()));
    let again = scene.stop();
    assert!(
        matches!(again, Err(NotTyped::Busy | NotTyped::NotWorking)),
        "{again:?}"
    );
    scene.until("the stop", |talk| talk.stands == TalkStanding::Stopped);
    assert_eq!(scene.view().stopping, None);
    assert_eq!(scene.stop(), Err(NotTyped::NotWorking));
    assert_eq!(scene.keys(), ["entered WORKS", "escape"]);
}

#[test]
fn a_stop_that_nothing_confirms_is_told_so_and_is_not_pressed_again() {
    let scene = Scene::working();
    scene.does("loses Interrupt");
    assert_eq!(scene.stop(), Ok(()));
    assert_eq!(scene.stop(), Err(NotTyped::Busy));
    scene.until("not told", |talk| talk.stopping == Some(StopState::NotTold));
    assert_eq!(scene.view().stands, TalkStanding::Works);
    assert_eq!(scene.keys(), ["entered WORKS", "escape"]);
}

#[test]
fn a_turn_that_ends_by_itself_as_it_is_stopped_is_told_as_it_ended() {
    let scene = Scene::working();
    scene.does("loses Interrupt");
    assert_eq!(scene.stop(), Ok(()));
    scene.does("finishes");
    scene.until("the end", |talk| talk.stands == TalkStanding::Answered);
    assert_eq!(scene.view().stopping, None);
}

#[test]
fn a_stop_goes_to_no_menu_that_the_person_opened() {
    let scene = Scene::working();
    scene.types("/model\r");
    assert_eq!(scene.stop(), Err(NotTyped::MenuStands));
    assert_eq!(scene.keys(), ["entered WORKS", "opened a menu"]);
}

#[test]
fn a_stop_goes_nowhere_that_the_line_is_not_seen_and_the_person_s_own_escape_does() {
    let scene = Scene::working();
    // What was said before stands under the sign of a menu.
    scene.does("forgets");
    for (shows, why) in [
        ("choices", NotTyped::MenuStands),
        ("new look", NotTyped::LineNotFound),
    ] {
        scene.does(shows);
        assert_eq!(scene.stop(), Err(why), "{shows}");
    }
    assert_eq!(scene.keys(), ["entered WORKS"]);
    scene.types("\x1b");
    scene.until("the stop", |talk| talk.stands == TalkStanding::Stopped);
}

#[test]
fn a_last_word_that_names_a_file_chooses_none_of_those_that_are_offered() {
    let scene = Scene::resting();
    assert_eq!(scene.send("see @src/app"), Ok(Sent::Entered));
    scene.until_state(Some(SentState::Sent));
    assert_eq!(scene.keys(), ["entered see @src/app"]);
    scene.does("offers files always");
    let entered = scene.send("see it");
    assert_eq!(entered, Ok(Sent::NotEntered(WhyNotEntered::MenuStands)));
    assert_eq!(scene.keys(), ["entered see @src/app"]);
}

/// Prints how long the way from the press to the words said back takes with the stand-in.
#[test]
#[ignore = "a figure, not a rule"]
fn how_long_a_message_takes() {
    let scene = Scene::resting();
    let mut took: Vec<(Duration, Duration)> = Vec::new();
    for n in 0..20 {
        let begun = Instant::now();
        assert_eq!(scene.send(&format!("message {n}")), Ok(Sent::Entered));
        let entered = begun.elapsed();
        while scene.state() != Some(SentState::Sent) {
            thread::sleep(Duration::from_millis(1));
        }
        took.push((entered, begun.elapsed()));
        thread::sleep(Duration::from_millis(100));
    }
    took.sort_by_key(|one| one.1);
    println!(
        "entered and said back, the middle and the longest: {:?} {:?}",
        took[10], took[19]
    );
}

/// Prints what this program spends in ten seconds on two terminals that wait for a message.
#[test]
#[ignore = "a figure, not a rule"]
fn what_two_waiting_terminals_cost() {
    let scenes = [Scene::resting(), Scene::resting()];
    thread::sleep(Duration::from_secs(1));
    let spent = || {
        let of = std::process::id().to_string();
        let mut ps = std::process::Command::new("/bin/ps");
        let told = ps.args(["-o", "time=", "-p", &of]).output().unwrap();
        String::from_utf8(told.stdout).unwrap().trim().to_owned()
    };
    let before = spent();
    thread::sleep(Duration::from_secs(10));
    println!(
        "{} terminals: {before} before, {} after",
        scenes.len(),
        spent()
    );
}
