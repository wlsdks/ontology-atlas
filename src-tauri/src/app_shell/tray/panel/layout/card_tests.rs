use std::time::Instant;

use objc2_foundation::NSRect;

use super::super::super::asked::Cards;
use super::super::super::asked::tests::{Held, runs, shown, task, writes};
use super::super::tests::laid_out_with;
use super::super::{Layout, WIDTH};
use super::*;
use crate::app_shell::asks_of_tasks::Became;
use crate::app_shell::outside_window::sessions::{Session, Shown};

struct Open {
    shown: Shown,
    cards: Cards,
}

impl Open {
    fn with(session: Session, held: &Held) -> Self {
        let mut shown = shown(vec![session]);
        let cards = held.opens(&mut shown, Instant::now());
        Self { shown, cards }
    }

    fn one(command: &str) -> Self {
        Self::with(task(1, &["a"]), &Held::of(vec![("a", runs(command))]))
    }

    fn layout(&self) -> Layout {
        laid_out_with(&self.shown, &self.cards, 2000.0)
    }

    fn row(&self) -> Part {
        self.layout().rows.parts.remove(0)
    }

    fn becomes(mut self, became: Became) -> Self {
        let now = Instant::now();
        assert!(self.cards.sends("a", Answer::AllowOnce, now));
        self.cards.became("a", became, now);
        self
    }
}

fn has(card: &Part, piece: Piece) -> Option<&Part> {
    let mut parts = card.parts.iter();
    parts.find(|part| matches!(&part.name, Name::Of(_, of) if *of == piece))
}

fn words(part: &Part) -> Vec<&str> {
    let texts = part.texts.iter().chain(&part.button);
    texts.map(|text| text.words.as_str()).collect()
}

fn ends(frame: NSRect) -> (f64, f64) {
    (
        frame.origin.x + frame.size.width,
        frame.origin.y + frame.size.height,
    )
}

fn is_high(open: &Open, high: f64) {
    let card = open.row();
    assert!(
        (card.frame.size.height - high).abs() < 1e-9,
        "{} for {high}",
        card.frame.size.height
    );
}

#[test]
fn a_card_is_as_high_as_it_was_drawn() {
    is_high(&Open::one("pnpm checks:changed"), 161.0);
    let two_rows = format!("git push {}", "x".repeat(40));
    is_high(&Open::one(&two_rows), 179.0);
    let two = Held::of(vec![("a", runs("ls")), ("b", runs("pwd"))]);
    is_high(&Open::with(task(1, &["a", "b"]), &two), 281.0);
    let mut long = runs(&"ls\n".repeat(12));
    if let agent_talk::Wanted::Command { description, .. } = &mut long {
        *description = Some("words ".repeat(40));
    }
    let long = Held::of(vec![("a", long)]);
    is_high(&Open::with(task(1, &["a"]), &long), 376.0);
}

#[test]
fn both_answers_stand_under_the_task_its_folder_and_the_whole_command() {
    let card = Open::one("rm -rf target\nls").row();
    let says = |piece| words(has(&card, piece).expect("a piece")).join(" ");
    assert_eq!(says(Piece::Names), "shop Fix the login");
    let folder = Piece::Folder { is_settled: false };
    assert_eq!(says(folder), "Waiting 3 min, folder shop-fix");
    let command = Piece::Command {
        at: 0,
        is_settled: false,
    };
    assert_eq!(says(command), "1 rm -rf target 2 ls");
    assert_eq!(says(Piece::Note(0)), "“Runs it”");
    let top = |piece| has(&card, piece).expect("a piece").frame.origin.y;
    let order = [
        Piece::Names,
        folder,
        command,
        Piece::Note(0),
        Piece::Allow(0),
    ];
    let tops = order.map(top);
    assert!(tops.is_sorted(), "{tops:?}");
    assert!((top(Piece::Allow(0)) - top(Piece::Deny(0))).abs() < 1e-9);
    for (piece, answer) in [
        (Piece::Allow(0), Answer::AllowOnce),
        (Piece::Deny(0), Answer::Deny),
    ] {
        let press = has(&card, piece).expect("a button").press.clone();
        let ask = "a".to_owned();
        assert_eq!(press, Some(Press::Answer { ask, answer }));
    }
    assert_eq!(
        card.spoken,
        "shop, Fix the login, Waiting 3 min, folder shop-fix"
    );
    assert_eq!(card.press, None, "a pointer on the card does nothing");
}

#[test]
fn a_request_that_is_not_drawn_whole_has_a_row_with_no_word_of_it_and_no_answer() {
    for (what, says) in [
        (
            runs(&"echo secret\n".repeat(13)),
            "Waiting 3 min to run a long command",
        ),
        (runs("echo secret שלום"), "Waiting 3 min to run a command"),
        (writes(), "Waiting 3 min to write a file"),
    ] {
        let layout = Open::with(task(1, &["a"]), &Held::of(vec![("a", what)])).layout();
        let row = &layout.rows.parts[0];
        assert_eq!(words(row), ["shop", "Fix the login", says, "Open"]);
        assert!((row.frame.size.height - TWO_LINES).abs() < 1e-9);
        assert_eq!(row.press, Some(Press::Session("task t1".into())));
        assert!(row.parts.is_empty());
        assert!(!format!("{layout:?}").contains("secret"));
    }
}

#[test]
fn what_stands_beside_a_command_is_told_by_its_kind_and_has_open_alone() {
    let held = Held::of(vec![("a", runs("ls")), ("b", writes())]);
    let card = Open::with(task(1, &["a", "b"]), &held).row();
    let others = has(&card, Piece::Others).expect("a line");
    assert_eq!(words(others), ["It also wants to write a file"]);
    assert!(has(&card, Piece::Allow(1)).is_none());
    let open = has(&card, Piece::Open).expect("a button").frame;
    assert!((open.origin.y + RING_AROUND - others.frame.origin.y).abs() < 1e-9);

    let held = Held::of(vec![("a", runs("ls")), ("b", writes()), ("c", writes())]);
    let card = Open::with(task(1, &["a", "b", "c"]), &held).row();
    let others = has(&card, Piece::Others).expect("a line");
    assert_eq!(words(others), ["2 more requests"]);
}

#[test]
fn a_card_keeps_its_height_and_its_words_whatever_becomes_of_its_request() {
    let height = Open::one("ls").row().frame.size.height;
    let raised = |card: &Part| has(card, Piece::Ground { is_raised: true }).is_some();
    for (became, compass, is_raised, status, answers) in [
        (Became::Sent, Compass::Quiet, false, Status::Allowed, false),
        (
            Became::TooLate,
            Compass::NothingKnown,
            true,
            Status::TooLate,
            false,
        ),
        (
            Became::NotSent,
            Compass::NeedsYou,
            true,
            Status::NotSent,
            true,
        ),
        (
            Became::NotNoted,
            Compass::NeedsYou,
            true,
            Status::NotNoted,
            true,
        ),
        // Atlas holds it still, as the menu bar's own dot says.
        (
            Became::CannotTell,
            Compass::NeedsYou,
            true,
            Status::CannotTell,
            false,
        ),
    ] {
        let card = Open::one("ls").becomes(became).row();
        assert!((card.frame.size.height - height).abs() < 1e-9, "{became:?}");
        let moru = has(&card, Piece::Compass(compass)).and_then(|part| part.moru);
        assert!(moru.is_some(), "{became:?}");
        assert_eq!(raised(&card), is_raised, "{became:?}");
        assert!(has(&card, Piece::Status(0, status)).is_some(), "{became:?}");
        assert_eq!(has(&card, Piece::Allow(0)).is_some(), answers, "{became:?}");
        assert!(has(&card, Piece::Open).is_some(), "{became:?}");
        let command = |part: &Part| words(part).contains(&"ls");
        assert!(card.parts.iter().any(command), "{became:?}");
    }
}

#[test]
fn an_answer_under_way_keeps_its_button_pressed_and_takes_no_other() {
    let mut open = Open::one("ls");
    let now = Instant::now();
    assert!(open.cards.sends("a", Answer::Deny, now));
    let card = open.row();
    let [allow, deny] = [Piece::Allow(0), Piece::Deny(0)].map(|one| has(&card, one).unwrap());
    assert_eq!((allow.is_held, &allow.press), (false, &None));
    assert_eq!((deny.is_held, &deny.press), (true, &None));
}

#[test]
fn what_a_command_alone_does_not_say_stands_between_it_and_its_answers() {
    let mut what = runs("ls");
    if let agent_talk::Wanted::Command {
        in_background,
        others,
        ..
    } = &mut what
    {
        *in_background = true;
        others.push(agent_talk::Field {
            name: "dangerouslyDisableSandbox".into(),
            value: "true".into(),
        });
    }
    let mut held = Held::of(vec![("a", what)]);
    held.wants.get_mut("a").unwrap().1 = Some("/tmp/other".into());
    let card = Open::with(task(1, &["a"]), &held).row();
    let unusual = has(&card, Piece::Unusual(0)).expect("lines");
    assert_eq!(
        words(unusual),
        [
            "Starts outside this task's folder:",
            "Runs outside the sandbox, in the background",
            "/tmp/other",
        ]
    );
    let styles = unusual.texts.iter().map(|text| text.style);
    let styles: Vec<_> = styles.collect();
    assert_eq!(styles, [Style::Button, Style::Button, Style::Command]);
    let (_, command) = ends(has(&card, Piece::Box(0)).unwrap().frame);
    let answers = has(&card, Piece::Allow(0)).unwrap().frame.origin.y;
    assert!(command < unusual.frame.origin.y && ends(unusual.frame).1 < answers);
}

/// The ring around a button is drawn and not pressed.
#[test]
fn a_pointer_counts_on_the_drawn_button_alone() {
    let card = Open::one("ls").row();
    for piece in [Piece::Allow(0), Piece::Deny(0), Piece::Open] {
        let part = has(&card, piece).expect("a button");
        let takes = part.takes().expect("a place");
        assert_eq!(takes, part.button.as_ref().unwrap().frame);
        assert!((takes.origin.x - RING_AROUND).abs() < 1e-9);
        assert!((part.frame.size.height - takes.size.height - 2.0 * RING_AROUND).abs() < 1e-9);
    }
}

#[test]
fn what_leaves_a_card_takes_its_words_with_it_and_answers_nothing() {
    let card = Open::one("ls").row();
    let leaves = has(&card, Piece::Allow(0)).unwrap().without_words();
    assert_eq!(words(&leaves), [""]);
    assert_eq!(leaves.press, None);
    let compass = Piece::Compass(Compass::NeedsYou);
    assert_eq!(has(&card, compass).unwrap().without_words().compass, None);
}

#[test]
fn a_card_has_no_word_under_it_that_nobody_waits_or_that_lists_are_read() {
    use crate::app_shell::outside_window::sessions::Statement;
    let says = |statement| {
        let mut open = Open::one("ls").becomes(Became::Sent);
        open.shown.statement = Some(statement);
        let parts = open.layout().rows.parts;
        parts.iter().any(|part| part.name == Name::Statement)
    };
    assert!(!says(Statement::Calm) && !says(Statement::Reading));
    assert!(says(Statement::SwitchedOff) && says(Statement::NoFolder));
    assert!(says(Statement::Lost {
        some_wait: false,
        last_read_at: None,
    }));
}

#[test]
fn a_leave_asks_that_all_of_its_card_is_in_sight_or_of_a_high_one_its_own_part() {
    let held = Held::of(vec![("a", runs("ls")), ("b", runs("pwd"))]);
    let layout = Open::with(task(1, &["a", "b"]), &held).layout();
    let card = &layout.rows.parts[0];
    let (name, whole) = layout.asked_in("b", 900.0).unwrap();
    assert_eq!(*name, card.name);
    assert_eq!(whole.size, card.frame.size);
    let (_, own) = layout.asked_in("b", 200.0).unwrap();
    let place = |piece| has(card, piece).unwrap().frame;
    assert!((own.origin.y - place(Piece::Box(1)).origin.y).abs() < 1e-9);
    assert!((ends(own).1 - ends(place(Piece::Allow(1))).1).abs() < 1e-9);
    assert_eq!(layout.asked_in("c", 900.0), None);
}

#[test]
fn a_task_loses_the_end_of_its_name_and_a_folder_its_middle() {
    let mut session = task(1, &["a"]);
    session.worktree = Some("Make the sign in form say what went wrong and why".into());
    if let Some(task) = &mut session.task {
        task.folder = "a-worktree-with-a-long-name-made-of-what-was-asked-7".into();
    }
    let card = Open::with(session, &Held::of(vec![("a", runs("ls"))])).row();
    let names = words(has(&card, Piece::Names).unwrap());
    assert!(names[1].starts_with("Make the sign") && names[1].ends_with('…'));
    let folder = has(&card, Piece::Folder { is_settled: false }).unwrap();
    let line = words(folder)[0];
    assert!(line.starts_with("Waiting 3 min, folder a-") && line.ends_with("asked-7"));
    assert!(line.contains('…') && card.spoken.contains("made-of-what-was-asked-7"));
    for part in &card.parts {
        assert!(
            ends(part.frame).0 <= WIDTH - 2.0 * PADDING + 1e-9,
            "{part:?}"
        );
    }
}

/// Measured in the Mac's own fonts, with the longest times there are.
#[test]
fn every_sentence_fits_beside_its_buttons_in_every_language() {
    use super::super::super::drawing::width;
    use super::super::super::words::{Length, Waited};
    use super::super::BESIDE_BUTTON;
    use crate::app_shell::outside_window::words::Language;

    let kinds = [
        Kind::LongCommand,
        Kind::Command,
        Kind::Edit,
        Kind::Write,
        Kind::Tool,
        Kind::Plan,
        Kind::Choice,
    ];
    let every = [
        Status::Sending,
        Status::Allowed,
        Status::Denied,
        Status::TooLate,
        Status::Gone,
        Status::NotSent,
        Status::NotNoted,
        Status::CannotTell,
    ];
    let waited = [
        Waited::Unseen,
        Waited::JustNow,
        Waited::For(Length::Minutes(59)),
        Waited::For(Length::Hours(47)),
        Waited::For(Length::Days(99)),
    ];
    for language in [
        Language::English,
        Language::Korean,
        Language::Japanese,
        Language::Chinese,
    ] {
        let button = |word: &str| width(word, Style::Button).ceil() + 2.0 * BESIDE_BUTTON_WORD;
        let open = button(&Said::OpenSession.in_(language));
        let allow = button(&Asked::AllowOnce.in_(language));
        let deny = button(&Asked::Deny.in_(language));
        let fits = |asked: Asked<'_>, room: f64| {
            let words = asked.in_(language);
            let wide = width(&words, Style::Figures).ceil();
            assert!(wide <= room, "{words}: {wide} of {room}");
        };
        let row = TEXT_RIGHT - open - BESIDE_BUTTON - TEXT_LEFT;
        let alone = TEXT_RIGHT - open - BESIDE_STATUS - LEFT;
        let beside = alone - allow - BETWEEN_BUTTONS - deny - BESIDE_STATUS;
        for kind in kinds {
            for waited in waited {
                fits(Asked::Waits(kind, waited), row);
            }
            fits(Asked::Also(kind), alone);
        }
        fits(Asked::More(99), alone);
        for status in every {
            let has_buttons =
                matches!(status, Status::Sending | Status::NotSent | Status::NotNoted);
            fits(
                Asked::Stands(status),
                if has_buttons { beside } else { alone },
            );
        }
        for line in [
            Asked::OutsideFolder,
            Asked::OutsideSandbox,
            Asked::InBackground,
            Asked::OutsideSandboxInBackground,
        ] {
            let words = line.in_(language);
            assert!(width(&words, style_of(line)).ceil() <= WIDE, "{words}");
        }
    }
}
