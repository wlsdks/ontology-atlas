//! One entry of a list or of `relation_notes` is changed by its line. What the reader does not carry
//! (comments, block texts, lines under an item) is in the file afterwards, or the edit is refused.

use vault_document::Document;
use vault_edit::{EditRefusal, Emptied, Kept, edit_list, edit_notes, edit_text};

fn framed(lines: &str) -> String {
    format!("---\nkind: domain\n{lines}title: T\n---\n\nBody.\n")
}

fn same(_: &str) -> Kept {
    Kept::Same
}

/// `name` goes.
fn without(name: &str) -> impl Fn(&str) -> Kept {
    move |held| {
        if held == name { Kept::Gone } else { Kept::Same }
    }
}

/// `from` becomes `to`.
fn moving(from: &str, to: &str) -> impl Fn(&str) -> Kept {
    move |held| {
        if held == from {
            Kept::As(to.to_string())
        } else {
            Kept::Same
        }
    }
}

fn list(lines: &str, keep: &dyn Fn(&str) -> Kept, add: &[&str]) -> Result<String, EditRefusal> {
    let add: Vec<String> = add.iter().map(ToString::to_string).collect();
    edit_list(&framed(lines), "relates", keep, &add, Emptied::NoKey)
}

#[test]
fn an_item_is_added_renamed_or_removed_on_its_own_line() {
    let held = "relates:\n  # first things\n  - b\n  # why d\n  - d   \n";
    for (keep, add, after) in [
        (
            &same as &dyn Fn(&str) -> Kept,
            &["c"][..],
            "relates:\n  # first things\n  - b\n  - c\n  # why d\n  - d   \n",
        ),
        (
            &same,
            &["a", "e"],
            "relates:\n  - a\n  # first things\n  - b\n  # why d\n  - d   \n  - e\n",
        ),
        (
            &moving("d", "elements/z"),
            &[],
            "relates:\n  # first things\n  - b\n  # why d\n  - elements/z\n",
        ),
        (
            &moving("d", "b"),
            &[],
            "relates:\n  # first things\n  - b\n  # why d\n",
        ),
        (
            &without("b"),
            &[],
            "relates:\n  # first things\n  # why d\n  - d   \n",
        ),
        (&same, &["b"], held),
    ] {
        assert_eq!(list(held, keep, add), Ok(framed(after)), "{add:?}");
    }
}

#[test]
fn a_list_in_an_order_of_its_own_keeps_it_and_takes_a_new_item_last() {
    assert_eq!(
        list("relates:\n- z\n- a\n", &same, &["m"]),
        Ok(framed("relates:\n- z\n- a\n- m\n"))
    );
    // A list on one line holds nothing beside its names, and has one order.
    assert_eq!(
        list("relates: [z, a]\n", &same, &["m"]),
        Ok(framed("relates: [a, m, z]\n"))
    );
}

#[test]
fn the_last_item_leaves_the_comments_under_an_empty_list() {
    assert_eq!(
        list("relates:\n  # keep me\n  - b\n", &without("b"), &[]),
        Ok(framed("relates: []\n  # keep me\n"))
    );
    assert_eq!(
        list("relates:\n  - b\n", &without("b"), &[]),
        Ok(framed(""))
    );
    assert_eq!(
        list("relates: []\n  # keep me\n", &same, &["b"]),
        Ok(framed("relates: [b]\n  # keep me\n"))
    );
    assert_eq!(
        list("relates:\n  # keep me\n", &same, &["b"]),
        Ok(framed("relates: [b]\n  # keep me\n"))
    );
    // A removed key would bring the older line back.
    assert_eq!(
        list("relates: [old]\nrelates: [b]\n", &without("b"), &[]),
        Ok(framed("relates: [old]\nrelates: []\n"))
    );
}

#[test]
fn an_item_with_lines_under_it_is_renamed_and_never_removed() {
    let held = "relates:\n  - b\n    why: a person's words\n  - c\n";
    assert_eq!(
        list(held, &moving("b", "x"), &["d"]),
        Ok(framed(
            "relates:\n  - x\n    why: a person's words\n  - c\n  - d\n"
        ))
    );
    let refused = list(held, &without("b"), &[]).expect_err("the words would go");
    assert!(
        refused.to_string().starts_with("b in relates: has lines"),
        "{refused}"
    );
}

#[test]
fn a_value_that_is_no_list_takes_no_item() {
    for (held, holds) in [
        ("relates: b, c\n", "holds text, not"),
        ("relates: [b,\n  c]\n", "holds text, not"),
        ("relates: 5\n", "holds a number, not"),
        ("relates:\n  b: why\n", "holds a map, not"),
        ("relates: |\n  b\n  c\n", "holds text, not"),
    ] {
        let refused = list(held, &same, &["d"]).expect_err(held).to_string();
        assert!(
            refused.contains(&holds.replace(", not", ", so")) && refused.contains("as a list"),
            "{held:?}: {refused}"
        );
        assert_eq!(list(held, &without("b"), &[]), Ok(framed(held)));
    }
}

fn notes(
    lines: &str,
    keep: &dyn Fn(&str) -> Kept,
    set: Option<(&str, &str)>,
) -> Result<String, EditRefusal> {
    edit_notes(&framed(lines), keep, set).map(|after| after.text)
}

#[test]
fn a_note_is_changed_on_its_own_line_and_a_block_text_stays_whole() {
    let held = "relation_notes:\n  # not before March\n  b: |\n    Two lines\n    of reasons.\n  c: short\n";
    assert_eq!(
        notes(held, &same, Some(("d", "new: why"))),
        Ok(framed(&format!("{held}  d: \"new: why\"\n")))
    );
    assert_eq!(
        notes(held, &same, Some(("c", "longer"))),
        Ok(framed(&held.replace("c: short", "c: longer")))
    );
    assert_eq!(
        notes(held, &moving("b", "x"), None),
        Ok(framed(&held.replace("b: |", "x: |")))
    );
    assert_eq!(
        notes(held, &without("b"), None),
        Ok(framed(
            "relation_notes:\n  # not before March\n  c: short\n"
        ))
    );
    let refused = notes(held, &same, Some(("b", "one line"))).expect_err("two lines would go");
    assert_eq!(
        refused,
        EditRefusal::NoteOfSeveralLines { name: "b".into() }
    );
    assert_eq!(
        notes(held, &same, Some(("b", "Two lines\nof reasons."))),
        Ok(framed(held)),
        "the same words change nothing"
    );
}

#[test]
fn a_note_that_goes_gives_back_the_comment_that_cannot_stay() {
    let after = |lines: &str, name: &str| {
        let after = edit_notes(&framed(lines), &without(name), None).expect(lines);
        let taken: Vec<(usize, String)> = after
            .taken
            .into_iter()
            .map(|taken| (taken.line, taken.text))
            .collect();
        (after.text, taken)
    };
    let held =
        "relation_notes:\n  b: |\n      words\n      # text\n    # bo\n  c: short\n    # ana\n";
    assert_eq!(
        after(held, "c"),
        (
            framed(&held.replace("  c: short\n    # ana\n", "")),
            vec![(9, "# ana".to_string())]
        )
    );
    // A block text takes the comment under it along, and no line of its own is a comment.
    assert_eq!(
        after(held, "b"),
        (
            framed("relation_notes:\n  c: short\n    # ana\n"),
            vec![(7, "# bo".to_string())]
        )
    );
}

#[test]
fn a_note_line_keeps_what_is_no_note_and_how_the_others_are_written() {
    let held = "relation_notes: { b: 'it''s', loose words, c: 1.0 }\n";
    assert_eq!(
        notes(held, &same, Some(("d", "why"))),
        Ok(framed(
            "relation_notes: { b: 'it''s', loose words, c: 1.0, d: why }\n"
        ))
    );
    assert_eq!(
        notes(held, &moving("c", "x"), None),
        Ok(framed(
            "relation_notes: { b: 'it''s', loose words, x: 1.0 }\n"
        ))
    );
}

#[test]
fn two_different_notes_never_become_one() {
    for held in [
        "relation_notes: { b: about b, c: about c }\n",
        "relation_notes:\n  b: about b\n  c: about c\n",
    ] {
        let refused = notes(held, &moving("c", "b"), None).expect_err("one would go");
        assert_eq!(
            refused,
            EditRefusal::NotesMeet {
                first: "b".into(),
                second: "c".into()
            }
        );
    }
    assert_eq!(
        notes(
            "relation_notes: { b: same, c: same }\n",
            &moving("c", "b"),
            None
        ),
        Ok(framed("relation_notes: { b: same }\n"))
    );
}

#[test]
fn notes_that_are_no_map_are_refused_or_left() {
    let held = "relation_notes: see the design doc\n";
    let refused = notes(held, &same, Some(("b", "why"))).expect_err("the words would go");
    assert!(refused.to_string().contains("holds text"), "{refused}");
    assert_eq!(notes(held, &without("b"), None), Ok(framed(held)));
}

#[test]
fn a_one_line_value_goes_without_the_comments_under_it() {
    let edit = |lines: &str, value| edit_text(&framed(lines), "domain", value);
    assert_eq!(
        edit("domain: a\n  # decided in May\n", None),
        Ok(framed("  # decided in May\n"))
    );
    assert_eq!(
        edit("domain:\n  # decided in May\n", Some("b")),
        Ok(framed("domain: b\n  # decided in May\n"))
    );
    for held in ["domain: a\n  and more\n", "domain: a\ndomain: b\n"] {
        assert!(edit(held, None).is_err(), "{held:?}");
    }
    assert!(edit("domain:\n  - a\n  - b\n", Some("c")).is_err());
}

/// Every order of these lines under a key, edited every way: each line that is not the entry's own
/// is in the file afterwards, or is a comment given back under its line, and no other key reads
/// differently.
#[test]
fn no_line_of_another_entry_is_ever_lost() {
    const LINES: [&str; 9] = [
        "  - b",
        "  - c",
        "  # a comment",
        "    # a deeper comment",
        "    nested: words",
        "- b",
        "  b: one line",
        "  c: |",
        "    block words",
    ];
    let mut edited = 0;
    for picks in 0..LINES.len().pow(4) {
        let picked: Vec<&str> = (0..4)
            .filter_map(|place| LINES.get(picks / LINES.len().pow(place) % LINES.len()))
            .copied()
            .collect();
        let under = picked.join("\n");
        for (key, raw) in [
            ("relates", framed(&format!("relates:\n{under}\n"))),
            (
                "relation_notes",
                framed(&format!("relation_notes:\n{under}\n")),
            ),
        ] {
            let is_list = key == "relates";
            let outcomes = if is_list {
                let add = ["bb".to_string()];
                [
                    edit_list(&raw, key, &same, &add, Emptied::NoKey)
                        .map(|after| (after, Vec::new())),
                    edit_list(&raw, key, &moving("b", "x"), &[], Emptied::NoKey)
                        .map(|after| (after, Vec::new())),
                    edit_list(&raw, key, &without("b"), &[], Emptied::NoKey)
                        .map(|after| (after, Vec::new())),
                ]
            } else {
                [
                    edit_notes(&raw, &same, Some(("bb", "why")))
                        .map(|after| (after.text, after.taken)),
                    edit_notes(&raw, &moving("b", "x"), None)
                        .map(|after| (after.text, after.taken)),
                    edit_notes(&raw, &without("b"), None).map(|after| (after.text, after.taken)),
                ]
            };
            for (way, outcome) in outcomes.into_iter().enumerate() {
                let Ok((after, taken)) = outcome else {
                    continue;
                };
                edited += 1;
                for line in picked.iter().filter(|line| {
                    // The entry itself goes, or takes another name.
                    !(way > 0 && ["- b", "b: one line"].contains(&line.trim()))
                }) {
                    let count = |text: &str| text.lines().filter(|held| held == line).count();
                    let given_back = taken.iter().filter(|held| {
                        raw.lines().nth(held.line - 1) == Some(*line) && held.text == line.trim()
                    });
                    assert_eq!(
                        count(&after) + given_back.count(),
                        count(&raw),
                        "{line:?} of\n{raw}\nafter edit {way}:\n{after}"
                    );
                }
                let others = |text: &str| {
                    let document = Document::from_text(text);
                    (
                        document.frontmatter().get("title").cloned(),
                        document.frontmatter().get("kind").cloned(),
                        document.body().into_owned(),
                    )
                };
                assert_eq!(others(&after), others(&raw), "{raw}\n{after}");
            }
        }
    }
    assert!(edited > 10_000, "most orders can be edited: {edited}");
}
