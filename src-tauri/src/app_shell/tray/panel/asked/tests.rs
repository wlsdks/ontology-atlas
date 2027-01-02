use std::cell::RefCell;
use std::collections::BTreeMap;
use std::sync::Arc;

use agent_talk::Field;

use super::*;
use crate::app_shell::outside_window::sessions::Wish;

pub(in super::super) fn wide(words: &str, style: Style) -> f64 {
    let letter = match style {
        Style::Name | Style::Worktree => 7.0,
        Style::Line | Style::Figures | Style::Button => 5.5,
        Style::Command => 7.4,
    };
    words.chars().map(|_| letter).sum()
}

pub(in super::super) fn runs(command: &str) -> Wanted {
    Wanted::Command {
        command: command.into(),
        description: Some("Runs it".into()),
        in_background: false,
        limit_ms: None,
        others: vec![],
    }
}

pub(in super::super) fn writes() -> Wanted {
    Wanted::Write {
        file: "a.txt".into(),
        text: "x".into(),
        others: vec![],
    }
}

/// What Atlas holds, by the id of each request.
#[derive(Default)]
pub(in super::super) struct Held {
    pub(in super::super) wants: BTreeMap<String, (Arc<Wanted>, Option<String>)>,
    pub(in super::super) earlier: BTreeMap<String, Earlier>,
    read: RefCell<Vec<String>>,
}

pub(in super::super) fn at_s(second: i64) -> Moment {
    Moment::at_epoch_ms(second * 1000).expect("a moment")
}

/// A task in terminal `t<number>` with these requests, each asked in the second after the last.
pub(in super::super) fn task(number: u32, asks: &[&str]) -> Session {
    let asks = asks.iter().zip(10..);
    let asks: Vec<_> = asks
        .map(|(id, second)| ((*id).to_owned(), Some(at_s(second))))
        .collect();
    Session {
        agent: format!("task t{number}"),
        project: "shop".into(),
        worktree: Some("Fix the login".into()),
        state: State::Waits(Wish::Leave),
        since_at: asks.first().and_then(|(_, at)| *at),
        is_in_background: false,
        lives: None,
        task: Some(OfTask {
            id: number.to_string(),
            terminal: format!("t{number}"),
            folder: "shop-fix".into(),
            repository: "/code/shop".into(),
            asks,
        }),
    }
}

/// The session of terminal `t<number>`, as the lists have it.
pub(in super::super) fn listed(number: u32, state: State) -> Session {
    Session {
        agent: format!("{number}-1"),
        project: "shop".into(),
        worktree: None,
        state,
        since_at: Some(at_s(5)),
        is_in_background: false,
        lives: None,
        task: None,
    }
}

/// The groups as `rows` answers them, with each session known by its terminal.
pub(in super::super) fn shown(sessions: Vec<Session>) -> Shown {
    let mut shown = Shown {
        waits: vec![],
        statement: None,
        others: vec![],
        works: vec![],
        idle: vec![],
        sessions: [("t1".into(), "1-1".into()), ("t2".into(), "2-1".into())].into(),
        leaves: false,
    };
    for one in sessions {
        match one.state {
            State::Waits(_) => shown.waits.push(one),
            State::Works => shown.works.push(one),
            _ => shown.others.push(one),
        }
    }
    shown
}

impl Held {
    pub(in super::super) fn of(wants: Vec<(&str, Wanted)>) -> Self {
        let wants = wants.into_iter();
        Self {
            wants: wants
                .map(|(id, what)| (id.to_owned(), (Arc::new(what), None)))
                .collect(),
            ..Self::default()
        }
    }

    pub(in super::super) fn sees<T>(&self, now: Instant, does: impl FnOnce(&Sees<'_>) -> T) -> T {
        let words = |id: &str| {
            self.read.borrow_mut().push(id.to_owned());
            let (what, elsewhere) = self.wants.get(id)?;
            Some(Words {
                what: Arc::clone(what),
                elsewhere: elsewhere.clone(),
            })
        };
        does(&Sees {
            words: &words,
            earlier: &|id| self.earlier.get(id).copied(),
            width: &wide,
            now,
        })
    }

    pub(in super::super) fn opens(&self, shown: &mut Shown, now: Instant) -> Cards {
        self.sees(now, |sees| Cards::opens(shown, sees))
    }

    /// The panel as it goes on after `before`.
    fn follow(&self, cards: &mut Cards, before: &Shown, mut next: Shown, now: Instant) -> Shown {
        self.sees(now, |sees| cards.follow(&mut next, before, sees));
        next.in_the_place_of(before)
    }
}

fn agents(shown: &Shown) -> Vec<&str> {
    shown.waits.iter().map(|one| one.agent.as_str()).collect()
}

fn stands(cards: &Cards, agent: &str) -> Vec<Stands> {
    let card = cards.of(agent).expect("a card");
    card.asks.iter().map(|ask| ask.stands).collect()
}

fn command(cards: &Cards, agent: &str) -> Option<String> {
    let ask = cards.of(agent)?.asks.first()?;
    ask.command().map(|command| command.whole.clone())
}

fn kind(session: &Session, what: Wanted, elsewhere: Option<&str>) -> Option<Kind> {
    let words = Words {
        what: Arc::new(what),
        elsewhere: elsewhere.map(str::to_owned),
    };
    match drawn(session, &words, &wide) {
        Drawn::Command(_) => None,
        Drawn::Other(kind) => Some(kind),
    }
}

fn given(others: &[(&str, &str)]) -> Wanted {
    let field = |(name, value): &(&str, &str)| Field {
        name: (*name).into(),
        value: (*value).into(),
    };
    Wanted::Command {
        command: "ls".into(),
        description: None,
        in_background: false,
        limit_ms: None,
        others: others.iter().map(field).collect(),
    }
}

#[test]
fn only_a_whole_command_of_which_nothing_is_left_out_is_drawn() {
    let one = task(1, &["a"]);
    let of = |what| kind(&one, what, None);
    assert_eq!(of(runs("ls")), None);
    assert_eq!(of(given(&[("dangerouslyDisableSandbox", "true")])), None);
    assert_eq!(of(given(&[("runAs", "root")])), Some(Kind::Command));
    assert_eq!(of(runs(&"ls\n".repeat(12))), None);
    assert_eq!(of(runs(&"ls\n".repeat(13))), Some(Kind::LongCommand));
    assert_eq!(of(runs(&"x".repeat(2000))), Some(Kind::LongCommand));
    assert_eq!(of(runs(" \n ")), Some(Kind::Command), "nothing to see");
    assert_eq!(of(writes()), Some(Kind::Write));
    let deep = "/a-folder".repeat(20);
    assert_eq!(kind(&one, runs("ls"), Some("/tmp")), None);
    assert_eq!(kind(&one, runs("ls"), Some(&deep)), Some(Kind::Command));
}

#[test]
fn a_right_to_left_letter_anywhere_on_the_card_leaves_only_the_kind() {
    let one = task(1, &["a"]);
    assert_eq!(kind(&one, runs("echo שלום"), None), Some(Kind::Command));
    assert_eq!(
        kind(&one, runs("ls"), Some("/tmp/عربي")),
        Some(Kind::Command)
    );
    let mut said = runs("ls");
    if let Wanted::Command { description, .. } = &mut said {
        *description = Some("שלום".into());
    }
    assert_eq!(kind(&one, said, None), Some(Kind::Command));
    let named = Session {
        worktree: Some("שלום".into()),
        ..one
    };
    assert_eq!(kind(&named, runs("ls"), None), Some(Kind::Command));
}

#[test]
fn hidden_signs_are_spelled_out_before_anything_is_measured() {
    let one = task(1, &["a"]);
    // Each is six letters once it is written, so what fitted unwritten does not.
    let hidden = "\u{200b}".repeat(80);
    assert_eq!(kind(&one, runs(&hidden), None), Some(Kind::LongCommand));
    let words = Words {
        what: Arc::new(Wanted::Command {
            command: "echo \u{202e}x\r".into(),
            description: Some("All “fine”\n\u{202e}now".into()),
            in_background: false,
            limit_ms: None,
            others: vec![],
        }),
        elsewhere: Some("/tmp/a\u{200b}b".into()),
    };
    let Drawn::Command(command) = drawn(&one, &words, &wide) else {
        panic!("a command");
    };
    assert_eq!(command.rows[0].words, "echo \\u{202e}x\\u{d}");
    assert_eq!(command.whole, command.rows[0].words);
    let (_, lines) = command.note.expect("a note");
    assert_eq!(lines, ["“All 'fine' \\u{202e}now”"]);
    let outside = command.outside.expect("a folder");
    assert_eq!(outside[0].words, "/tmp/a\\u{200b}b");
}

#[test]
fn a_card_reads_its_words_once_and_never_takes_those_of_another() {
    let now = Instant::now();
    let mut held = Held::of(vec![("a", runs("first"))]);
    let mut before = shown(vec![task(1, &["a"])]);
    let mut cards = held.opens(&mut before, now);
    let other = Held::of(vec![("a", runs("other")), ("b", runs("second"))]);
    held.wants = other.wants;
    let after = held.follow(&mut cards, &before, shown(vec![task(1, &["a", "b"])]), now);
    assert_eq!(agents(&after), ["task t1", "task t1 b"], "it joins below");
    assert_eq!(command(&cards, "task t1").as_deref(), Some("first"));
    assert_eq!(command(&cards, "task t1 b").as_deref(), Some("second"));
    let gone = held.follow(&mut cards, &after, shown(vec![task(1, &["b"])]), now);
    assert_eq!(agents(&gone), agents(&after), "none moves");
    assert_eq!(command(&cards, "task t1").as_deref(), Some("first"));
    assert_eq!(*held.read.borrow(), ["a", "b"]);
}

#[test]
fn nothing_keeps_the_words_of_a_request_but_its_card() {
    let held = Held::of(vec![("a", runs("ls")), ("b", writes())]);
    let mut shown = shown(vec![task(1, &["a", "b"])]);
    let cards = held.opens(&mut shown, Instant::now());
    assert_eq!(cards.of("task t1").expect("a card").asks.len(), 2);
    for (what, _) in held.wants.values() {
        assert_eq!(Arc::strong_count(what), 1);
    }
}

#[test]
fn a_request_takes_one_answer_and_the_first_word_on_it_holds() {
    let now = Instant::now();
    let held = Held::of(vec![("a", runs("ls")), ("w", writes())]);
    let mut shown = shown(vec![task(1, &["a", "w"])]);
    let mut cards = held.opens(&mut shown, now);
    assert!(
        !cards.sends("w", Answer::AllowOnce, now),
        "its words are not drawn"
    );
    assert!(!cards.sends("?", Answer::AllowOnce, now));
    assert!(cards.sends("a", Answer::AllowOnce, now));
    assert!(!cards.sends("a", Answer::Deny, now), "one is under way");
    cards.became("a", Became::Sent, now);
    cards.became("a", Became::TooLate, now);
    assert_eq!(
        stands(&cards, "task t1")[0],
        Stands::Settled(Status::Allowed)
    );
    assert!(!cards.sends("a", Answer::Deny, now));
    assert_eq!(
        cards.news(),
        [("Fix the login".to_owned(), Status::Allowed)]
    );
    assert_eq!(cards.news(), []);
}

#[test]
fn an_answer_that_takes_long_says_so_long_enough_to_be_read() {
    let now = Instant::now();
    let later = |ms| now + Duration::from_millis(ms);
    let held = Held::of(vec![("a", runs("ls"))]);
    let mut shown = shown(vec![task(1, &["a"])]);
    let mut cards = held.opens(&mut shown, now);
    assert!(cards.sends("a", Answer::Deny, now));
    assert!(!cards.time_passes(later(199)));
    assert!(cards.time_passes(later(200)), "it says that it sends");
    assert!(!cards.time_passes(later(30_000)), "however long that takes");
    assert!(cards.is_under_way());
    assert_eq!(cards.news(), [], "which is not read aloud");

    let mut quick = held.opens(&mut shown, now);
    assert!(quick.sends("a", Answer::Deny, now));
    quick.time_passes(later(200));
    quick.became("a", Became::Sent, later(210));
    assert!(quick.is_under_way());
    quick.time_passes(later(600));
    assert_eq!(stands(&quick, "task t1"), [Stands::Settled(Status::Denied)]);
}

#[test]
fn what_was_not_sent_can_be_pressed_again_and_what_nobody_can_tell_cannot() {
    let now = Instant::now();
    for (became, status, again) in [
        (Became::NotSent, Status::NotSent, true),
        (Became::NotNoted, Status::NotNoted, true),
        (Became::TooLate, Status::TooLate, false),
        (Became::CannotTell, Status::CannotTell, false),
    ] {
        let held = Held::of(vec![("a", runs("ls"))]);
        let mut shown = shown(vec![task(1, &["a"])]);
        let mut cards = held.opens(&mut shown, now);
        cards.sends("a", Answer::AllowOnce, now);
        cards.became("a", became, now);
        let now_stands = if again {
            Stands::Waits {
                after: Some(status),
            }
        } else {
            Stands::Settled(status)
        };
        assert_eq!(stands(&cards, "task t1"), [now_stands]);
        assert_eq!(cards.sends("a", Answer::Deny, now), again, "{became:?}");
    }
}

/// How the card of `t1` looks once its request is gone and the lists say `listed`.
fn after_it_went(pressed: Option<Became>, listed: Option<Session>) -> (Mood, Vec<String>) {
    let now = Instant::now();
    let held = Held::of(vec![("a", runs("ls"))]);
    let mut before = shown(vec![task(1, &["a"])]);
    let mut cards = held.opens(&mut before, now);
    if let Some(became) = pressed {
        cards.sends("a", Answer::AllowOnce, now);
        cards.became("a", became, now);
    }
    let next = shown(listed.into_iter().collect());
    let later = now + LISTS_FOLLOW;
    let after = held.follow(&mut cards, &before, next, later);
    let mood = cards.of("task t1").expect("a card").mood();
    (
        mood,
        agents(&after).into_iter().map(str::to_owned).collect(),
    )
}

#[test]
fn a_request_that_went_leaves_what_the_lists_know_of_its_session() {
    let waits = || Some(listed(1, State::Waits(Wish::Leave)));
    let works = || Some(listed(1, State::Works));
    let raised = Mood::Waits {
        since_at: Some(at_s(10)),
    };
    for pressed in [None, Some(Became::TooLate)] {
        let one = vec!["task t1".to_owned()];
        assert_eq!(after_it_went(pressed, waits()), (raised, one.clone()));
        assert_eq!(after_it_went(pressed, works()), (Mood::Quiet, one.clone()));
        assert_eq!(after_it_went(pressed, None), (Mood::NotKnown, one));
    }
    let (mood, _) = after_it_went(Some(Became::CannotTell), None);
    assert_eq!(mood, Mood::InDoubt);
    // It got its answer, so what waits now is something else.
    let (mood, rows) = after_it_went(Some(Became::Sent), waits());
    assert_eq!(
        (mood, rows),
        (Mood::Quiet, vec!["task t1".into(), "1-1".into()])
    );
}

#[test]
fn a_list_from_before_an_answer_brings_no_row_beside_its_card() {
    let now = Instant::now();
    let held = Held::of(vec![("a", runs("ls"))]);
    let mut before = shown(vec![task(1, &["a"])]);
    let mut cards = held.opens(&mut before, now);
    cards.sends("a", Answer::AllowOnce, now);
    let waits = || shown(vec![listed(1, State::Waits(Wish::Leave))]);
    let under_way = held.follow(&mut cards, &before, waits(), now);
    assert_eq!(agents(&under_way), ["task t1"]);
    cards.became("a", Became::Sent, now);
    let after = held.follow(&mut cards, &under_way, waits(), now);
    assert_eq!(agents(&after), ["task t1"]);
}

#[test]
fn a_row_that_stands_already_becomes_no_card_under_the_hand() {
    let now = Instant::now();
    let held = Held::of(vec![("a", runs("ls"))]);
    let mut before = shown(vec![listed(1, State::Waits(Wish::Leave))]);
    let mut cards = held.opens(&mut before, now);
    let asks = || shown(vec![task(1, &["a"])]);
    let after = held.follow(&mut cards, &before, asks(), now);
    assert_eq!(agents(&after), ["1-1"]);
    let after = held.follow(&mut cards, &after, asks(), now);
    assert_eq!(agents(&after), ["1-1"]);
    assert_eq!(after.waits[0].state, State::Waits(Wish::Leave));
}

#[test]
fn an_earlier_answer_is_known_at_the_next_opening() {
    let now = Instant::now();
    let mut held = Held::of(vec![("a", runs("ls")), ("b", runs("ls"))]);
    let under_way = Earlier::UnderWay {
        answer: Answer::Deny,
        since: now,
    };
    held.earlier = [("a".into(), under_way), ("b".into(), Earlier::InDoubt)].into();
    let mut shown = shown(vec![task(1, &["a"]), task(2, &["b"])]);
    let mut cards = held.opens(&mut shown, now);
    assert!(cards.is_under_way());
    assert!(!cards.sends("a", Answer::AllowOnce, now));
    cards.became("a", Became::Sent, now);
    assert_eq!(stands(&cards, "task t1"), [Stands::Settled(Status::Denied)]);
    assert_eq!(command(&cards, "task t2"), None, "only the way to Work");
}

#[test]
fn a_request_that_ended_as_the_panel_opened_has_no_card() {
    let held = Held::of(vec![]);
    let mut shown = shown(vec![task(1, &["a"]), listed(2, State::Waits(Wish::Leave))]);
    held.opens(&mut shown, Instant::now());
    assert_eq!(agents(&shown), ["2-1"]);
}
