use std::sync::Arc;
use std::time::Instant;

use agent_talk::{
    AnsweredAt, Answers, AskedQuestion, Brief, Does, Ended, FirstQuestion, LastWords, Lasts, Leave,
    LineCount, Order, PartPlace, RightToAnswer, Wanted,
};
use atlas_contract::Count;

use super::*;

/// A talk whose agent says one word a second, and a reader who only ever took the changes.
struct Scene {
    talk: Talk,
    begins: Instant,
    clock: u64,
    reader: TalkView,
}

const fn can() -> Can {
    Can {
        answers: Answers::HereOrElsewhere,
    }
}

fn key(name: &str) -> ItemKey {
    ItemKey::new(name)
}

fn scene() -> Scene {
    let talk = Talk::new(can());
    let reader = talk.view().clone();
    let mut scene = Scene {
        talk,
        begins: a_moment(),
        clock: 0,
        reader,
    };
    scene.hear(Said::Open(Earlier::Nothing));
    scene
}

impl Scene {
    fn hear(&mut self, said: Said) {
        self.clock += 1;
        self.hear_at(self.clock, said);
    }

    fn hear_at(&mut self, second: u64, said: Said) {
        let at = SaidAt::epoch_micros(second * 1_000_000);
        self.talk.hear(Heard { at, said }, self.begins);
        self.read_on();
    }

    fn read_on(&mut self) {
        for change in self.talk.changes() {
            self.reader.take(change);
        }
        assert!(
            self.reader == *self.talk.view(),
            "a reader saw another talk"
        );
    }

    fn last_words_never_come(&mut self) {
        let until = self
            .talk
            .waits_until()
            .expect("it waits for the last words");
        self.talk.pass_time(until);
        self.read_on();
    }

    /// The lines as text a test can compare. Only a test prints them.
    fn lines(&self) -> Vec<String> {
        let lines = self.talk.view().lines.iter();
        lines.map(|line| shown(&line.body)).collect()
    }

    fn stands(&self) -> TalkStanding {
        self.talk.view().stands
    }

    fn turn(&mut self, turn: &str) {
        self.hear(works(turn));
    }
}

fn shown(body: &LineBody) -> String {
    match body {
        LineBody::Person { text, .. } => format!("person: {text}"),
        LineBody::Words { text, heard, .. } => match heard {
            HowHeard::Growing => format!("agent…: {text}"),
            HowHeard::Whole => format!("agent: {text}"),
            HowHeard::NotWhole { behind } => format!("agent?: {text} | {}", behind.join(" | ")),
        },
        LineBody::Step { step, state, .. } => format!("step: {} {state:?}", step.tool),
        LineBody::Answer { answer, .. } => match answer {
            AnswerGiven::Allowed => "allowed".into(),
            AnswerGiven::AllowedAsOffered { .. } => "allowed as offered".into(),
            AnswerGiven::Refused { reason, .. } => format!("refused: {reason}"),
            AnswerGiven::Chose { picked, .. } => format!("chose: {picked:?}"),
            AnswerGiven::Elsewhere => "answered elsewhere".into(),
            AnswerGiven::Unknown => "answer unknown".into(),
        },
        LineBody::Gap { .. } => "gap".into(),
    }
}

fn works(turn: &str) -> Said {
    Said::Works { turn: key(turn) }
}

fn person(of: &str, text: &str) -> Said {
    Said::Person {
        of: key(of),
        turn: Some(key(of)),
        text: Some(text.into()),
        written: Written::Elsewhere,
    }
}

fn words(turn: &str, of: &str, number: u32, place: PartPlace, text: &str) -> Said {
    Said::Words {
        of: key(of),
        turn: key(turn),
        part: Part { number, place },
        text: text.into(),
    }
}

fn change(tool: &str, file: &str, lines: Option<(u64, u64)>) -> Step {
    Step {
        tool: tool.into(),
        is_atlas: false,
        does: Does::Change,
        files: vec![file.into()],
        command: None,
        description: None,
        is_cut: false,
        changed: lines.map(|(added, removed)| LineCount {
            added: Count::of(added),
            removed: Count::of(removed),
        }),
        helper: None,
    }
}

fn step(turn: &str, of: &str, what: Option<Step>, state: StepState) -> Said {
    Said::Step {
        of: key(of),
        turn: key(turn),
        what,
        state,
        detail: StepDetail {
            given: None,
            returned: is_told(state).then(|| "out".to_owned()),
            ..StepDetail::default()
        },
    }
}

fn rests(turn: &str, reads: &str) -> Said {
    Said::Rests {
        turn: key(turn),
        how: Ended::Whole,
        last: LastWords::Read(reads.into()),
        left_running: RunsOn::Nothing,
    }
}

fn asks(id: &str) -> Said {
    Said::Asks(Ask {
        answered: AnsweredAt::Here(RightToAnswer::of(key(id))),
        step: Some(key("s1")),
        helper: None,
        elsewhere: None,
        tool: "ExitPlanMode".into(),
        is_atlas: false,
        what: Arc::new(Wanted::Plan { plan: "1.".into() }),
        offers: Vec::new(),
        brief: Brief::Plan { plan: "1.".into() },
    })
}

fn over(ask: &str, how: AskEnd) -> Said {
    Said::AskOver { ask: key(ask), how }
}

struct Noted;

#[expect(clippy::disallowed_methods, reason = "any moment, held still")]
fn a_moment() -> Instant {
    Instant::now()
}

#[test]
fn a_word_said_twice_changes_nothing() {
    let said: [fn() -> Said; 9] = [
        || works("t1"),
        || person("t1", "Count them"),
        || words("t1", "m1", 0, PartPlace::Within, "One "),
        || words("t1", "m1", 1, PartPlace::Last, "moment."),
        || {
            step(
                "t1",
                "s1",
                Some(change("Write", "a", Some((3, 1)))),
                StepState::Runs,
            )
        },
        || asks("a1"),
        || over("a1", AskEnd::Elsewhere),
        || step("t1", "s1", None, StepState::Done),
        || rests("t1", "One moment."),
    ];
    let mut once = scene();
    let mut twice = scene();
    for (second, word) in (2..).zip(said) {
        once.hear_at(second, word());
        twice.hear_at(second, word());
        let before = twice.talk.view().clone();
        twice.hear_at(second, word());
        let is_same = before == *twice.talk.view();
        assert!(is_same, "[R-TURN-16] word {second} said twice");
    }
    assert_eq!(once.lines(), twice.lines());
    assert_eq!(
        once.lines(),
        [
            "person: Count them",
            "agent: One moment.",
            "step: Write Done",
            "answered elsewhere",
        ]
    );
    assert_eq!(once.stands(), TalkStanding::Answered);
}

#[test]
fn parts_stand_in_their_order_and_a_missing_one_is_shown_as_missing() {
    let mut scene = scene();
    scene.turn("t1");
    scene.hear(words("t1", "m1", 0, PartPlace::Within, "a"));
    scene.hear(words("t1", "m1", 2, PartPlace::Within, "c"));
    assert_eq!(scene.lines(), ["agent…: a"]);
    scene.hear(words("t1", "m1", 4, PartPlace::Last, "e"));
    scene.hear(Said::Rests {
        turn: key("t1"),
        how: Ended::NotTold,
        last: LastWords::NotTold,
        left_running: RunsOn::Nothing,
    });
    assert_eq!(scene.lines(), ["agent?: a | c | e"]);
    scene.hear(words("t1", "m1", 1, PartPlace::Within, "b"));
    assert_eq!(scene.lines(), ["agent?: abc | e"]);
    scene.hear(words("t1", "m1", 3, PartPlace::Within, "d"));
    assert_eq!(scene.lines(), ["agent: abcde"]);
}

#[test]
fn a_failure_stands_whether_it_is_heard_before_or_after_the_word_that_it_is_done() {
    for ends in [
        [StepState::Done, StepState::Failed],
        [StepState::Failed, StepState::Done],
    ] {
        let mut scene = scene();
        scene.turn("t1");
        let what = change("Bash", "a", None);
        scene.hear(step("t1", "s1", Some(what), StepState::Runs));
        for state in ends {
            scene.hear(step("t1", "s1", None, state));
        }
        assert_eq!(scene.lines(), ["step: Bash Failed"]);
    }
}

#[test]
fn a_lost_end_never_reads_as_finished() {
    let mut scene = scene();
    scene.turn("t1");
    scene.hear(step(
        "t1",
        "s1",
        Some(change("Write", "a", None)),
        StepState::Runs,
    ));
    scene.hear(works("t2"));
    scene.hear(words("t2", "m2", 0, PartPlace::Within, "Then"));
    let first = &scene.talk.view().turns[0];
    assert_eq!(first.ended, Some(Ended::NotTold));
    assert_eq!(scene.stands(), TalkStanding::Works);
    scene.hear(Said::Gone);
    assert_eq!(scene.stands(), TalkStanding::Ended);
    assert_eq!(scene.lines(), ["step: Write NotTold", "agent?: Then | "]);
    let last = scene.talk.view().turns.last().expect("a turn");
    assert_eq!(last.ended, Some(Ended::NotTold));
}

#[test]
fn what_was_heard_at_once_tells_only_how_it_stands_after_it() {
    let mut scene = scene();
    let before = [works("t1"), rests("t1", "Written."), Said::Gone];
    for said in before.into_iter().chain([Said::Open(Earlier::NotHeard)]) {
        let at = SaidAt::epoch_micros(2_000_000);
        scene.talk.hear(Heard { at, said }, scene.begins);
    }
    let told = scene.talk.changes().into_iter();
    let told: Vec<TalkStanding> = told
        .filter_map(|change| match change {
            TalkChange::Stands { stands } => Some(stands),
            _ => None,
        })
        .collect();
    assert_eq!(
        told,
        [scene.stands()],
        "nobody takes the agent before for this one"
    );
    assert_ne!(scene.stands(), TalkStanding::Ended);
}

#[test]
fn the_last_words_may_come_after_the_end_and_stand_once() {
    let mut scene = scene();
    scene.turn("t1");
    scene.hear(words("t1", "m1", 0, PartPlace::Within, "Three.\n"));
    scene.hear(rests("t1", "Three.\nWritten."));
    assert_eq!(scene.stands(), TalkStanding::Works);
    scene.hear(words("t1", "m1", 1, PartPlace::Last, "Written."));
    assert_eq!(scene.lines(), ["agent: Three.\nWritten."]);
    assert_eq!(scene.stands(), TalkStanding::Answered);
}

#[test]
fn last_words_that_never_come_read_as_the_end_told_them() {
    for begun in [None, Some("Three.\n")] {
        let mut scene = scene();
        scene.turn("t1");
        if let Some(begun) = begun {
            scene.hear(words("t1", "m1", 0, PartPlace::Within, begun));
        }
        scene.hear(rests("t1", "Three.\nWritten."));
        scene.last_words_never_come();
        assert_eq!(scene.lines(), ["agent: Three.\nWritten."]);
        assert_eq!(scene.stands(), TalkStanding::Answered);
        scene.hear(words("t1", "m1", 1, PartPlace::Last, "Written."));
        assert_eq!(scene.lines(), ["agent: Three.\nWritten."], "{begun:?}");
    }
}

#[test]
fn a_line_heard_late_stands_where_it_was_said() {
    let mut scene = scene();
    scene.turn("t1");
    scene.hear_at(10, words("t1", "m1", 0, PartPlace::Last, "Three."));
    scene.hear_at(5, person("t1", "How many?"));
    scene.hear_at(
        8,
        step("t1", "s1", Some(change("Edit", "a", None)), StepState::Done),
    );
    assert_eq!(
        scene.lines(),
        ["person: How many?", "step: Edit Done", "agent: Three."]
    );
}

#[test]
fn a_lost_report_leaves_one_gap_that_what_was_missed_may_fill() {
    let missed = |of: &str| Said::Missed {
        of: key(of),
        why: WhyMissed::Lost,
    };
    let mut scene = scene();
    scene.turn("t1");
    scene.hear(missed("t1"));
    scene.hear(missed("x"));
    assert_eq!(scene.lines(), ["gap"]);
    scene.hear(person("t1", "How many?"));
    assert_eq!(scene.lines(), ["person: How many?"]);
    assert_eq!(scene.talk.view().hears, Hears::Yes);
    scene.hear(Said::Missed {
        of: key("y"),
        why: WhyMissed::Unreadable,
    });
    scene.turn("t2");
    assert_eq!(scene.talk.view().hears, Hears::Unreadable);
    scene.hear(Said::Open(Earlier::NotHeard));
    assert_eq!(scene.talk.view().hears, Hears::Yes);
}

#[test]
fn an_answer_is_taken_once_and_stays_where_it_was_asked() {
    let mut scene = scene();
    scene.turn("t1");
    scene.hear(asks("a1"));
    assert_eq!(scene.stands(), TalkStanding::Asks);
    let wrong = Leave::Choice { picked: vec![] };
    let refused = scene.talk.let_go("a1", wrong, Noted).err();
    assert_eq!(refused, Some(NotAnswered::DoesNotFit));
    let order = scene.talk.let_go("a1", Leave::Once, Noted);
    let Ok(Order::LetGo { right, .. }) = order else {
        panic!("the leave was not taken");
    };
    assert_eq!(right.ask().as_str(), "a1");
    let again = scene.talk.let_go("a1", Leave::Once, Noted).err();
    assert_eq!(again, Some(NotAnswered::NotWaiting));
    let refusal = scene.talk.refuse::<Noted>("a1", "no".into()).err();
    assert_eq!(refusal, Some(NotAnswered::NotWaiting));
    scene.read_on();
    assert_eq!(scene.stands(), TalkStanding::Works);
    scene.hear(words("t1", "m1", 0, PartPlace::Last, "Going on."));
    scene.hear(over("a1", AskEnd::Answered));
    assert_eq!(scene.lines(), ["allowed", "agent: Going on."]);
    scene.hear(asks("a1"));
    assert!(scene.talk.view().asks.is_empty());
}

#[test]
fn a_question_answered_elsewhere_never_says_how() {
    let mut scene = scene();
    scene.turn("t1");
    scene.hear(asks("a1"));
    let sent = scene.talk.refuse::<Noted>("a1", "no".into());
    assert!(sent.is_ok());
    scene.hear(over("a1", AskEnd::Elsewhere));
    scene.hear(asks("a2"));
    scene.hear(rests("t1", ""));
    assert_eq!(scene.lines(), ["answered elsewhere", "answered elsewhere"]);
    scene.turn("t2");
    scene.hear(asks("a3"));
    let sent = scene.talk.refuse::<Noted>("a3", "no".into());
    assert!(sent.is_ok());
    scene.hear(over("a3", AskEnd::Unknown));
    assert_eq!(
        scene.lines().last().map(String::as_str),
        Some("answer unknown")
    );
}

#[test]
fn a_question_that_only_the_agents_place_can_answer_takes_none_here() {
    let mut scene = scene();
    scene.turn("t1");
    let Said::Asks(ask) = asks("a1") else {
        return;
    };
    scene.hear(Said::Asks(Ask {
        answered: AnsweredAt::Elsewhere(key("a1")),
        ..ask
    }));
    assert_eq!(scene.stands(), TalkStanding::AsksElsewhere);
    let answer = scene.talk.let_go("a1", Leave::Once, Noted).err();
    assert_eq!(answer, Some(NotAnswered::NotWaiting));
}

#[test]
fn a_turn_counts_what_its_finished_changes_say() {
    let mut scene = scene();
    scene.turn("t1");
    let all = [
        ("s1", change("Edit", "a", Some((3, 1))), StepState::Done),
        ("s2", change("Edit", "a", Some((2, 0))), StepState::Done),
        ("s3", change("Notebook", "b", None), StepState::Done),
        ("s4", change("Edit", "c", Some((9, 9))), StepState::Failed),
    ];
    for (of, what, state) in all {
        scene.hear(step("t1", of, Some(what), StepState::Runs));
        scene.hear(step("t1", of, None, state));
    }
    let turn = &scene.talk.view().turns[0];
    let counts = [turn.files, turn.added, turn.removed, turn.uncounted].map(Count::get);
    assert_eq!(counts, [2, 5, 1, 1]);
}

#[test]
fn the_oldest_lines_go_and_their_number_stays() {
    use crate::limits::{TALK_LINES, TALK_LINES_LET_GO};
    let mut scene = scene();
    for number in 0..TALK_LINES + TALK_LINES_LET_GO {
        let of = format!("t{number}");
        scene.hear(person(&of, &of));
    }
    let view = scene.talk.view();
    assert_eq!(view.lines.len(), TALK_LINES);
    assert_eq!(view.let_go.get(), TALK_LINES_LET_GO as u64);
    scene.hear_at(2, person("late", "late"));
    assert_eq!(scene.talk.view().lines.len(), TALK_LINES);
}

#[test]
fn a_choice_takes_a_pick_for_each_question() {
    let question = AskedQuestion {
        text: "Which?".into(),
        takes_several: false,
        options: Vec::new(),
    };
    let questions = vec![question];
    let mut scene = scene();
    scene.turn("t1");
    let Said::Asks(ask) = asks("a1") else {
        return;
    };
    scene.hear(Said::Asks(Ask {
        what: Arc::new(Wanted::Choice {
            questions: questions.clone(),
        }),
        brief: Brief::Choice { questions },
        ..ask
    }));
    let once = scene.talk.let_go("a1", Leave::Once, Noted).err();
    assert_eq!(once, Some(NotAnswered::DoesNotFit));
    let picked = vec![vec!["Red".to_owned()]];
    assert!(
        scene
            .talk
            .let_go("a1", Leave::Choice { picked }, Noted)
            .is_ok()
    );
    scene.hear(over("a1", AskEnd::Answered));
    assert_eq!(scene.lines(), [r#"chose: [["Red"]]"#]);
}

#[test]
fn it_waits_only_for_last_words() {
    let mut scene = scene();
    scene.turn("t1");
    assert!(scene.talk.waits_until().is_none());
    scene.hear(rests("t1", "Done."));
    assert!(scene.talk.waits_until().is_some());
    scene.talk.pass_time(scene.begins);
    assert_eq!(scene.stands(), TalkStanding::Works);
}

#[test]
fn an_end_heard_after_the_next_turn_began_still_tells_how() {
    let mut scene = scene();
    scene.turn("t1");
    scene.turn("t2");
    scene.hear_at(2, rests("t1", ""));
    assert_eq!(scene.talk.view().turns[0].ended, Some(Ended::Whole));
    assert_eq!(scene.stands(), TalkStanding::Works);
}

#[test]
fn a_page_is_told_the_newest_lines_and_asks_for_those_before() {
    let mut scene = scene();
    for number in 0..500 {
        let of = format!("t{number}");
        scene.hear(person(&of, &of));
        scene.hear(works(&of));
    }
    let mut page = scene.talk.view().clone();
    page.keep_newest();
    assert_eq!((page.lines.len(), page.earlier.get()), (200, 300));
    assert_eq!(page.turns.len(), 200);
    let first = page.lines[0].id.as_str();
    let before = scene.talk.view().before(first).expect("it is held");
    assert_eq!((before.lines.len(), before.earlier.get()), (200, 100));
    assert_eq!(before.lines[199].id.as_str(), "t299");
    assert_eq!(before.turns[0].id.as_str(), "t100");
    // What changes among the lines it has not is counted and shown nowhere.
    scene.hear_at(3, person("late", "late"));
    scene.talk.changes();
    page.take(TalkChange::Added {
        before: Some(key("t1")),
        line: page.lines[0].clone(),
    });
    assert_eq!((page.lines.len(), page.earlier.get()), (200, 301));
    let many = Count::of(302);
    page.take(TalkChange::LetGo { many });
    assert_eq!((page.lines.len(), page.earlier.get()), (199, 0));
}

#[test]
fn what_a_step_gave_back_is_kept_within_a_bound_and_says_what_it_lacks() {
    use crate::limits::{STEP_DETAIL_BYTES, STEP_OUTPUT_BYTES};
    let ended = |of: &str, returned: String| Said::Step {
        of: key(of),
        turn: key("t1"),
        what: Some(change("Edit", "a", None)),
        state: StepState::Done,
        detail: StepDetail {
            given: None,
            returned: Some(returned),
            ..StepDetail::default()
        },
    };
    let mut scene = scene();
    scene.turn("t1");
    scene.hear(ended("s0", "short".into()));
    let output = |talk: &Talk, of: &str| talk.detail(of).and_then(|kept| kept.returned.clone());
    let short = output(&scene.talk, "s0").expect("kept");
    assert!(short.shows == OutputShows::All && short.text == "short");
    for number in 1..=STEP_DETAIL_BYTES / STEP_OUTPUT_BYTES {
        let long = "한글 line\n".repeat(STEP_OUTPUT_BYTES / 10);
        scene.hear(ended(&format!("s{number}"), long));
    }
    let long = output(&scene.talk, "s2").expect("kept");
    assert!(long.text.len() <= STEP_OUTPUT_BYTES && long.text.ends_with("line\n"));
    let OutputShows::End { lines, of } = long.shows else {
        panic!("it reads as whole");
    };
    assert_eq!(lines.get(), long.text.lines().count() as u64);
    assert!(lines < of);
    assert!(scene.talk.detail("s0").is_none());
    let first = &scene.talk.view().lines[0].body;
    let returned = Returned::LetGo;
    assert!(matches!(first, LineBody::Step { returned: now, .. } if *now == returned));
}

#[test]
fn a_page_hears_of_the_last_report_once_a_second() {
    let mut scene = scene();
    scene.turn("t1");
    for part in 0..100 {
        let at = SaidAt::epoch_micros(5_000_000 + u64::from(part));
        let said = words("t1", "m1", part, PartPlace::Within, "a");
        scene.talk.hear(Heard { at, said }, scene.begins);
    }
    let changes = scene.talk.changes();
    let heard = changes
        .iter()
        .filter(|one| matches!(one, TalkChange::Heard { .. }));
    assert_eq!(heard.count(), 1);
}

#[test]
fn a_refusal_that_lost_to_the_agents_own_place_does_not_stand() {
    for (state, answer) in [
        (StepState::Done, "answered elsewhere"),
        (StepState::Failed, "answer unknown"),
    ] {
        let mut scene = scene();
        scene.turn("t1");
        scene.hear(step(
            "t1",
            "s1",
            Some(change("Edit", "a", Some((1, 0)))),
            StepState::Runs,
        ));
        scene.hear(asks("a1"));
        assert!(scene.talk.refuse::<Noted>("a1", "no".into()).is_ok());
        scene.hear(over("a1", AskEnd::Answered));
        scene.hear(step("t1", "s1", None, StepState::Refused));
        assert_eq!(scene.lines(), ["step: Edit Refused", "refused: no"]);
        scene.hear(step("t1", "s1", None, state));
        let ran = format!("step: Edit {state:?}");
        assert_eq!(scene.lines(), [ran.as_str(), answer]);
        scene.hear(step("t1", "s1", None, StepState::Refused));
        assert_eq!(scene.lines(), [ran.as_str(), answer]);
    }
}

/// What a talk holds, counted from outside it.
fn held(talk: &Talk, steps: usize) -> usize {
    let view = serde_json::to_string(talk.view()).expect("it writes");
    let details = (0..steps).filter_map(|step| talk.detail(&format!("s{step}")));
    let details = details.map(|kept| {
        let given = kept.given.as_ref().map_or(0, |given| given.bytes());
        given + kept.returned.as_ref().map_or(0, |out| out.text.len())
    });
    let early = talk.messages.iter().map(Message::bytes);
    view.len() + details.sum::<usize>() + early.sum::<usize>()
}

#[test]
fn all_that_one_talk_holds_stays_within_one_number() {
    use crate::limits::TALK_BYTES;
    const MIB: usize = 1024 * 1024;
    let mut scene = scene();
    scene.turn("t1");
    let given = |text: String| StepDetail {
        given: Some(Arc::new(Wanted::Plan { plan: text })),
        returned: Some("o".repeat(MIB / 4)),
        ..StepDetail::default()
    };
    let mut most = 0;
    for number in 0..40_u32 {
        let of = format!("p{number}");
        scene.hear(person(&of, &"p".repeat(MIB)));
        // Its first part never comes.
        let early = "e".repeat(MIB);
        scene.hear(words("t1", "m1", number + 1, PartPlace::Within, &early));
        let mut what = change("Edit", "a", None);
        what.command = Some("c".repeat(MIB));
        scene.hear(Said::Step {
            of: key(&format!("s{number}")),
            turn: key("t1"),
            what: Some(what),
            state: StepState::Done,
            detail: given("g".repeat(MIB / 2)),
        });
        most = most.max(held(&scene.talk, 40));
    }
    assert!(most <= TALK_BYTES, "{most} of {TALK_BYTES}");
    assert!(most > TALK_BYTES / 2, "{most} of {TALK_BYTES}");
}

#[test]
fn a_line_longer_than_all_goes_and_what_follows_it_is_told() {
    use crate::limits::TALK_BYTES;
    let mut scene = scene();
    scene.turn("t1");
    scene.hear(person("p1", &"p".repeat(TALK_BYTES + 1)));
    assert_eq!(scene.lines(), [""; 0]);
    assert_eq!(scene.talk.view().let_go.get(), 1);
    scene.hear(person("p2", "And now?"));
    assert_eq!(scene.lines(), ["person: And now?"]);
}

mod sending;

#[test]
fn what_the_agent_runs_with_stands_until_it_names_another() {
    let mut scene = scene();
    assert!(scene.talk.view().runs_with == RunsWith::default());
    let named = |mode: Option<&str>, model: Option<&str>| {
        let (mode, model) = (mode.map(str::to_owned), model.map(str::to_owned));
        Said::RunsWith { mode, model }
    };
    scene.hear(named(Some("default"), Some("opus")));
    scene.hear(named(Some("plan"), None));
    let runs_with = &scene.talk.view().runs_with;
    assert_eq!(runs_with.mode.as_deref(), Some("plan"));
    assert_eq!(runs_with.model.as_deref(), Some("opus"));
}

#[test]
fn an_agent_that_is_heard_no_more_asks_nothing_here_and_is_not_said_to_work_or_to_have_ended() {
    let mut scene = scene();
    scene.turn("t1");
    scene.hear(asks("a1"));
    scene.hear(Said::HeardNoMore);
    let view = scene.talk.view();
    assert_eq!(view.hears, Hears::NoMore);
    assert!(view.asks.is_empty());
    assert_eq!(view.stands, TalkStanding::Unknown);
}

/// A question about a write, beside which the agent offers to ask less.
fn asks_to_write(id: &str) -> Said {
    let Said::Asks(ask) = asks(id) else {
        unreachable!("it asks")
    };
    Said::Asks(Ask {
        what: Arc::new(Wanted::Write {
            file: "a.md".into(),
            text: String::new(),
            others: Vec::new(),
        }),
        offers: vec![accepts_edits()],
        ..ask
    })
}

fn accepts_edits() -> Offer {
    Offer::Mode {
        mode: "acceptEdits".into(),
        lasts: Lasts::ThisSession,
    }
}

#[test]
fn a_leave_given_with_an_offer_says_which_and_none_that_was_not_made_is_taken() {
    let mut scene = scene();
    scene.turn("t1");
    scene.hear(asks_to_write("a1"));
    let with = |offer| Leave::AsOffered { offer };
    let other = scene.talk.let_go("a1", with(1), Noted).err();
    assert_eq!(other, Some(NotAnswered::DoesNotFit));
    assert!(scene.talk.let_go("a1", with(0), Noted).is_ok());
    scene.hear(over("a1", AskEnd::Answered));
    let is_said = scene.talk.view().lines.iter().any(|line| {
        let offer = accepts_edits();
        matches!(&line.body, LineBody::Answer { answer, .. } if *answer == AnswerGiven::AllowedAsOffered { offer })
    });
    assert!(is_said);
}

#[test]
fn a_step_says_why_atlas_held_it_back_and_what_does_not_fit_in_what_it_wrote() {
    let mut scene = scene();
    scene.turn("t1");
    scene.hear(step(
        "t1",
        "s1",
        Some(change("Write", "a.md", None)),
        StepState::Runs,
    ));
    let bytes = scene.talk.rows.bytes();
    let why = WhyHeldBack::ReadsOnly;
    let of = key("s1");
    scene.hear(Said::HeldBack { step: of, why });
    let note = WriteNote {
        place: "organization/people/kim".into(),
        code: "quote-not-found".into(),
        detail: "no such words".into(),
    };
    let notes = vec![note.clone()];
    let of = key("s1");
    scene.hear(Said::Noted { step: of, notes });
    scene.read_on();
    let [line] = &scene.reader.lines[..] else {
        panic!("one line")
    };
    let LineBody::Step {
        held_back, notes, ..
    } = &line.body
    else {
        panic!("a step")
    };
    assert_eq!(
        (held_back.as_ref(), &notes[..]),
        (Some(&WhyHeldBack::ReadsOnly), &[note.clone()][..])
    );
    assert_eq!(scene.talk.rows.bytes(), bytes + note.bytes());
}

#[test]
fn a_turn_says_whether_it_can_be_undone_and_keeps_it_past_its_end() {
    let mut scene = scene();
    scene.turn("t1");
    let undo = TurnUndo::Ready { turn: "7".into() };
    scene.hear(Said::Undo {
        turn: key("t1"),
        undo: undo.clone(),
    });
    scene.hear(rests("t1", "Done."));
    scene.turn("t2");
    let turns = &scene.talk.view().turns;
    let undone: Vec<_> = turns.iter().map(|turn| turn.undo.clone()).collect();
    assert_eq!(undone, [Some(undo), None]);
}

#[test]
fn an_agent_that_tells_nothing_is_said_so_until_it_tells_something() {
    let mut scene = Scene {
        talk: Talk::new(can()),
        reader: Talk::new(can()).view().clone(),
        ..scene()
    };
    scene.hear(Said::TellsNothing);
    assert_eq!(scene.talk.view().hears, Hears::Nothing);
    scene.turn("t1");
    scene.hear(Said::TellsNothing);
    assert_eq!(scene.talk.view().hears, Hears::Yes);
}

#[test]
fn a_first_question_stands_until_the_program_is_heard_or_tells_nothing() {
    let asks = || Said::AsksFirst(Some(FirstQuestion::TrustsTheFolder));
    let begins = || Scene {
        talk: Talk::new(can()),
        reader: Talk::new(can()).view().clone(),
        ..scene()
    };
    for over in [Said::AsksFirst(None), Said::TellsNothing, Said::Gone] {
        let mut scene = begins();
        scene.hear(asks());
        let view = scene.talk.view();
        assert_eq!(view.asks_first, Some(FirstQuestion::TrustsTheFolder));
        assert_eq!(view.hears, Hears::NotYet);
        scene.hear(over);
        assert_eq!(scene.talk.view().asks_first, None);
    }
    let mut scene = begins();
    scene.turn("t1");
    scene.hear(asks());
    assert_eq!(scene.talk.view().asks_first, None, "it began before");
}

#[test]
fn an_agent_is_at_rest_only_where_nothing_waits_runs_or_may_go_on() {
    let left = |turn: &str, how: Ended, left_running: RunsOn| Said::Rests {
        turn: key(turn),
        how,
        last: LastWords::NotTold,
        left_running,
    };
    let mut scene = scene();
    assert!(!scene.talk.is_at_rest(), "nothing was heard of a turn");
    scene.turn("t1");
    assert!(!scene.talk.is_at_rest());
    scene.hear(asks("a1"));
    assert!(!scene.talk.is_at_rest());
    scene.hear(over("a1", AskEnd::Elsewhere));
    scene.hear(left("t1", Ended::Whole, RunsOn::Nothing));
    assert!(scene.talk.is_at_rest());
    scene.turn("t2");
    scene.hear(left("t2", Ended::Whole, RunsOn::MayBe));
    assert!(!scene.talk.is_at_rest(), "a helper may go on");
    scene.turn("t3");
    scene.hear(left("t3", Ended::Stopped, RunsOn::Nothing));
    assert!(!scene.talk.is_at_rest(), "it may still, after a stop");
    scene.turn("t4");
    scene.hear(left("t4", Ended::Whole, RunsOn::Nothing));
    assert!(scene.talk.is_at_rest());
    scene.hear(Said::AsksElsewhere);
    assert!(!scene.talk.is_at_rest());
    scene.turn("t5");
    scene.hear(left("t5", Ended::Whole, RunsOn::Nothing));
    scene.hear(Said::Gone);
    assert!(!scene.talk.is_at_rest(), "nothing is there to end");
}

#[test]
fn what_was_read_stays_and_what_stood_open_goes_where_another_agent_goes_on() {
    let mut before = scene();
    before.hear(person("t1", "one"));
    before.turn("t1");
    before.hear(asks("a1"));
    before.hear(Said::NotBegun {
        why: agent_talk::WhyNotBegun::DidNotGoOn,
    });
    before.hear(Said::Gone);
    let read = before.lines();
    let ids = |talk: &Talk| {
        let view = talk.view();
        let lines = view.lines.iter().map(|line| line.id.clone());
        let turns = view.turns.iter().map(|turn| turn.id.clone());
        (lines.collect::<Vec<_>>(), turns.collect::<Vec<_>>())
    };
    let mut talk = before.talk.going_on();
    assert_eq!(ids(&talk), ids(&before.talk));
    assert!(talk.view().asks.is_empty() && talk.view().not_begun.is_none());
    assert_eq!(talk.view().hears, Hears::NotYet);
    assert_ne!(talk.view().stands, TalkStanding::Ended);
    assert!(talk.changes().is_empty() && !talk.is_at_rest());
    let mut next = Scene {
        reader: talk.view().clone(),
        talk,
        ..before
    };
    assert_eq!(next.lines(), read);
    next.hear(Said::Open(Earlier::NotHeard));
    assert!(
        !next.talk.view().has_unheard_past,
        "its past was heard here"
    );
    next.hear(asks("a1"));
    assert!(next.talk.view().asks.is_empty(), "it was over before");
}
