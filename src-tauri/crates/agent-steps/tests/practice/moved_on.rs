//! A file that an agent moved may be the last place of what somebody else wrote, however often it was moved.

use crate::last_copy::has_the_persons;
use crate::stand_in::{Practice, left, runs, sh};

/// The person's words in a file that Git does not know, and each script a step of the agent.
fn moved_by(steps: &[&str]) -> Practice {
    let practice = Practice::new();
    let shop = practice.shop();
    sh(&shop, "echo PERSON > own.txt");
    let agent = practice.agent("claude", &shop);
    for step in steps {
        runs(&agent, &shop, step);
    }
    drop(agent);
    practice
}

const MOVED_ON: [&[&str]; 6] = [
    &["mv own.txt a.txt", "mv a.txt last.txt"],
    &[
        "mv own.txt once.txt",
        "mv once.txt last.txt",
        "echo agent > once.txt",
    ],
    &[
        "mv own.txt a.txt",
        "echo agent >> a.txt",
        "mv a.txt last.txt",
    ],
    &[
        "echo agent >> own.txt",
        "mv own.txt once.txt",
        "mv once.txt last.txt",
    ],
    &[
        "mv own.txt once.txt",
        "mv once.txt b.txt",
        "mv b.txt last.txt",
    ],
    &[
        "mv own.txt once.txt",
        "mv once.txt last.txt",
        "mv b.txt once.txt",
    ],
];

#[test]
fn what_was_moved_on_stays_where_its_first_place_was_written_anew() {
    for steps in MOVED_ON {
        let practice = moved_by(steps);
        let shop = practice.shop();
        sh(&shop, "echo other > own.txt");
        practice.take(&practice.of("claude"));
        assert!(has_the_persons(&practice), "{steps:?}");
        assert_eq!(practice.text("own.txt"), "other\n");
        for file in ["a.txt", "b.txt"] {
            assert_eq!(
                sh(&shop, &format!("git status --porcelain {file}")),
                "",
                "{steps:?}"
            );
        }
        assert!(!shop.join("once.txt").exists(), "{steps:?}");
    }
}

#[test]
fn what_was_moved_on_goes_back_where_its_first_place_is_free() {
    for steps in MOVED_ON {
        let practice = moved_by(steps);
        let plan = practice.plan(&practice.of("claude"));
        assert_eq!(left(&plan), []);
        practice.desk.take_back(&plan).unwrap();
        assert_eq!(practice.status(), "?? own.txt\n", "{steps:?}");
        assert_eq!(practice.text("own.txt"), "PERSON\n");
    }
}

#[test]
fn what_was_moved_on_stays_where_a_place_was_taken_since_the_undo_was_shown() {
    for steps in MOVED_ON {
        let practice = moved_by(steps);
        let shown = practice.plan(&practice.of("claude"));
        sh(&practice.shop(), "echo other > own.txt");
        practice.desk.take_back(&shown).unwrap();
        assert!(has_the_persons(&practice), "{steps:?}");
        assert_eq!(practice.text("own.txt"), "other\n");
    }
}

/// What the person wrote between two moves stands in the last file alone.
#[test]
fn what_the_person_added_on_the_way_stays_where_it_cannot_go_back() {
    let practice = Practice::new();
    let shop = practice.shop();
    let agent = practice.agent("claude", &shop);
    runs(&agent, &shop, "echo agent > once.txt");
    sh(&shop, "echo PERSON >> once.txt");
    runs(&agent, &shop, "mv once.txt twice.txt");
    runs(&agent, &shop, "mv twice.txt last.txt");
    drop(agent);
    practice.take(&practice.of("claude"));
    assert!(has_the_persons(&practice), "{:#?}", practice.steps());
}

#[test]
fn two_files_that_changed_places_in_three_steps_change_back() {
    let steps = [
        "mv own.txt t.txt",
        "mv mine.txt own.txt",
        "mv t.txt mine.txt",
    ];
    for is_changed_since in [false, true] {
        let practice = Practice::new();
        let shop = practice.shop();
        sh(&shop, "echo PERSON > own.txt; echo mine > mine.txt");
        let agent = practice.agent("claude", &shop);
        for step in steps {
            runs(&agent, &shop, step);
        }
        drop(agent);
        let plan = practice.plan(&practice.of("claude"));
        assert_eq!(left(&plan), []);
        if is_changed_since {
            sh(&shop, "echo more >> own.txt");
        }
        practice.desk.take_back(&plan).unwrap();
        let (own, mine) = (practice.text("own.txt"), practice.text("mine.txt"));
        let stand = if is_changed_since {
            ("mine\nmore\n", "PERSON\n")
        } else {
            ("PERSON\n", "mine\n")
        };
        assert_eq!((&*own, &*mine), stand);
    }
}

#[test]
fn what_was_brought_back_moves_on_again() {
    let practice = moved_by(&["mv own.txt once.txt", "mv once.txt last.txt"]);
    let undone = practice.take(&practice.of("claude"));
    assert_eq!(practice.status(), "?? own.txt\n");
    practice.take(&undone.step.into_iter().collect());
    assert_eq!(practice.status(), "?? last.txt\n");
    practice.take(&practice.of("claude"));
    assert_eq!(practice.status(), "?? own.txt\n");
    assert_eq!(practice.text("own.txt"), "PERSON\n");
}
