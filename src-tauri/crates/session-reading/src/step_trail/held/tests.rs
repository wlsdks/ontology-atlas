use std::collections::BTreeMap;
use std::path::Path;
use std::sync::Arc;

use super::{GONE_KEPT, Held, KnownHand, KnownStep};
use crate::step_trail::{HandKey, StepTrailRead, TrailLine, WINDOW_MS};
use agents_at_work::plain_text::PlainText;

const NOW: i64 = 1_800_000_000_000;
const LEAD: HandKey = HandKey {
    pid: 41,
    subagent: None,
};
const SUBAGENT: HandKey = HandKey {
    pid: 41,
    subagent: Some(1),
};

fn root() -> &'static Path {
    Path::new("/w")
}

fn step(started_at_ms: i64, ended_at_ms: Option<i64>, file: &str) -> Arc<KnownStep> {
    Arc::new(KnownStep {
        tool: PlainText::line("Read", 40).expect("a tool"),
        line: TrailLine {
            words: vec![file.to_string()],
            description: None,
            script_lines: None,
            kind: None,
        },
        started_at_ms,
        ended_at_ms,
        failed: false,
        behind: None,
        end_is_proof: false,
    })
}

fn hand(hand: HandKey, known_since_ms: i64, steps: &[(i64, Arc<KnownStep>)]) -> KnownHand {
    KnownHand {
        hand,
        trail: 0,
        known_since_ms,
        first_seq: steps.first().map_or(0, |(seq, _)| *seq),
        steps: steps.iter().cloned().collect::<BTreeMap<_, _>>(),
    }
}

/// Each hand answered with its steps' numbers, and the hands gone.
fn numbers(read: &StepTrailRead) -> (Vec<(HandKey, Vec<i64>)>, Vec<HandKey>) {
    let hands = read
        .hands
        .iter()
        .map(|hand| {
            let steps = hand.steps.iter().map(|step| step.seq).collect();
            (hand.hand, steps)
        })
        .collect();
    (hands, read.gone.clone())
}

#[test]
fn an_answer_carries_only_what_started_or_changed_since() {
    let mut held = Held::new();
    let (first, running) = (step(NOW, Some(NOW), "a"), step(NOW, None, "b"));
    held.publish(
        root(),
        vec![
            hand(LEAD, 0, &[(0, first.clone()), (1, running)]),
            hand(SUBAGENT, 0, &[(0, first.clone())]),
        ],
        NOW,
    );
    let whole = held.read(root(), None).expect("a trail");
    assert!(whole.whole);
    assert_eq!(
        numbers(&whole),
        (vec![(LEAD, vec![0, 1]), (SUBAGENT, vec![0])], vec![])
    );

    let ended = step(NOW, Some(NOW + 1000), "b");
    let earlier = step(NOW - 5000, Some(NOW - 4000), "c");
    let steps = [(-1, earlier), (0, first.clone()), (1, ended)];
    let later = || {
        vec![
            hand(LEAD, NOW - 5000, &steps),
            hand(SUBAGENT, 0, &[(0, first.clone())]),
        ]
    };
    held.publish(root(), later(), NOW);
    let since = held.read(root(), Some(whole.serial)).expect("a trail");
    assert!(!since.whole);
    assert_eq!(numbers(&since), (vec![(LEAD, vec![-1, 1])], vec![]));
    assert_eq!(since.hands[0].first_seq, -1);

    held.publish(root(), later(), NOW);
    let same = held.read(root(), Some(since.serial)).expect("a trail");
    assert_eq!(same.serial, since.serial, "nothing changed");
    assert_eq!(numbers(&same), (vec![], vec![]));
}

/// An opened row lists all 15 minutes of its session and subagents, and an ended session's row
/// stands there with its files not committed.
#[test]
fn a_hand_that_ended_keeps_its_steps_on_the_page_until_they_are_15_minutes_old() {
    let mut held = Held::new();
    let (first, second) = (
        step(NOW - 2000, Some(NOW - 2000), "a"),
        step(NOW - 1000, Some(NOW - 1000), "b"),
    );
    let lead = || hand(LEAD, 0, &[(0, first.clone())]);
    let sub = || hand(SUBAGENT, 0, &[(0, second.clone())]);
    let both = (vec![(LEAD, vec![0]), (SUBAGENT, vec![0])], vec![]);
    held.publish(root(), vec![lead(), sub()], NOW);
    let serial = held.read(root(), None).expect("a trail").serial;

    held.publish(root(), vec![], NOW);
    let read = held.read(root(), Some(serial)).expect("a trail");
    assert_eq!((read.serial, numbers(&read)), (serial, (vec![], vec![])));
    let whole = held.read(root(), None).expect("a trail");
    assert_eq!(numbers(&whole), both, "to a page that holds nothing");

    held.publish(root(), vec![lead(), sub()], NOW);
    let back = held.read(root(), Some(serial)).expect("a trail");
    assert_eq!(numbers(&back), (both.0, vec![LEAD, SUBAGENT]), "back whole");

    held.publish(root(), vec![lead()], NOW + WINDOW_MS);
    let late = held.read(root(), Some(back.serial)).expect("a trail");
    assert_eq!(numbers(&late), (vec![], vec![SUBAGENT]), "15 minutes on");
}

/// Nobody reads the end of a step its session ended in, so the page never shows it running on.
#[test]
fn a_step_still_running_when_its_hand_ended_leaves_the_page() {
    let mut held = Held::new();
    let steps = [
        (0, step(NOW - 2000, Some(NOW - 1000), "a")),
        (1, step(NOW - 500, None, "b")),
    ];
    held.publish(root(), vec![hand(LEAD, 0, &steps)], NOW);
    let serial = held.read(root(), None).expect("a trail").serial;
    held.publish(root(), vec![], NOW);
    let read = held.read(root(), Some(serial)).expect("a trail");
    assert_eq!(numbers(&read), (vec![(LEAD, vec![0])], vec![LEAD]));
}

/// A running step whose end may have gone unread leaves from between others, which no lowest
/// number can say: the page gets its hand anew.
#[test]
fn a_running_step_no_longer_held_gives_the_hand_anew() {
    let mut held = Held::new();
    let (first, lost) = (step(NOW, Some(NOW), "a"), step(NOW, None, "b"));
    held.publish(
        root(),
        vec![hand(LEAD, 0, &[(0, first.clone()), (1, lost)])],
        NOW,
    );
    let serial = held.read(root(), None).expect("a trail").serial;
    let new = step(NOW + 9000, None, "c");
    held.publish(root(), vec![hand(LEAD, 0, &[(0, first), (9, new)])], NOW);
    let read = held.read(root(), Some(serial)).expect("a trail");
    assert_eq!(numbers(&read), (vec![(LEAD, vec![0, 9])], vec![LEAD]));
}

/// Review: another conversation in the same process numbers its steps from the start again.
#[test]
fn another_conversation_of_the_same_process_replaces_the_steps_of_the_one_before() {
    let mut held = Held::new();
    let old = [
        (0, step(NOW - 9, Some(NOW - 9), "a")),
        (1, step(NOW - 8, Some(NOW - 8), "a")),
    ];
    held.publish(root(), vec![hand(LEAD, 0, &old)], NOW);
    let serial = held.read(root(), None).expect("a trail").serial;
    let new = || KnownHand {
        trail: 1,
        ..hand(LEAD, 0, &[(0, step(NOW, Some(NOW), "b"))])
    };
    held.publish(root(), vec![new()], NOW);
    let read = held.read(root(), Some(serial)).expect("a trail");
    assert_eq!(numbers(&read), (vec![(LEAD, vec![0])], vec![LEAD]));

    held.publish(root(), vec![hand(LEAD, 0, &old)], NOW);
    let back = held.read(root(), Some(read.serial)).expect("a trail");
    assert_eq!(
        numbers(&back),
        (vec![(LEAD, vec![0, 1])], vec![LEAD]),
        "resumed"
    );
}

#[test]
fn a_serial_of_another_time_or_repository_is_answered_whole() {
    let mut held = Held::new();
    let lead = || vec![hand(LEAD, 0, &[(0, step(NOW, None, "a"))])];
    assert!(held.read(root(), None).is_none(), "nothing read yet");
    held.publish(root(), lead(), NOW);
    let serial = held.read(root(), None).expect("a trail").serial;
    let whole =
        |held: &mut Held, root: &Path, since| held.read(root, Some(since)).expect("a trail").whole;
    assert!(whole(&mut held, root(), serial + 1));
    assert!(held.read(Path::new("/other"), None).is_none());
    held.publish(Path::new("/other"), lead(), NOW);
    assert!(whole(&mut held, Path::new("/other"), serial));

    held.clear();
    assert!(held.read(Path::new("/other"), None).is_none());
    held.publish(root(), lead(), NOW);
    assert!(
        whole(&mut held, root(), serial),
        "from before it was cleared"
    );

    let serial = held.read(root(), None).expect("a trail").serial;
    for pid in (100..).take(GONE_KEPT + 1) {
        let short = HandKey {
            pid,
            subagent: None,
        };
        held.publish(root(), vec![hand(short, 0, &[])], NOW);
    }
    assert!(
        whole(&mut held, root(), serial),
        "older than a hand forgotten"
    );
}
