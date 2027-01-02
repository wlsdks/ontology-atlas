use std::time::Instant;

use super::super::asked::tests::{Held, listed, runs, shown, task};
use super::super::layout::tests::laid_out_with;
use super::super::layout::{Group, Layout, Piece};
use super::*;
use crate::app_shell::outside_window::sessions::{State, Wish};

/// A row, a card with two commands and a group that unfolds.
fn layout() -> Layout {
    let held = Held::of(vec![("a", runs("ls")), ("b", runs("pwd"))]);
    let mut shown = shown(vec![
        listed(3, State::Waits(Wish::Leave)),
        task(1, &["a", "b"]),
        listed(4, State::Works),
        listed(5, State::Works),
    ]);
    let cards = held.opens(&mut shown, Instant::now());
    laid_out_with(&shown, &cards, 900.0)
}

fn card() -> Name {
    Name::Card("task t1".into())
}

fn of(piece: Piece) -> Name {
    Name::Of("task t1".into(), piece)
}

/// Where the same key leads, again and again, from nowhere.
fn way(layout: &Layout, key: Key) -> Vec<Name> {
    let stops = layout.stops();
    let mut way: Vec<Name> = vec![];
    while let Some(Leads::To(name)) = leads(&stops, way.last(), key) {
        way.push(name);
        assert!(way.len() < 30, "it ends");
    }
    way
}

#[test]
fn up_and_down_never_come_to_an_answer_and_tab_comes_to_each_in_order() {
    let layout = layout();
    let rows = [card(), Name::Group(Group::Works), Name::Window, Name::Quit];
    assert_eq!(
        way(&layout, Key::Down),
        rows,
        "the row has nothing to press"
    );
    let through = [
        card(),
        of(Piece::Allow(0)),
        of(Piece::Deny(0)),
        of(Piece::Allow(1)),
        of(Piece::Deny(1)),
        of(Piece::Open),
        Name::Group(Group::Works),
        Name::Window,
        Name::Quit,
    ];
    assert_eq!(way(&layout, Key::Tab), through);
    let stops = layout.stops();
    let from = |name: &Name, key| leads(&stops, Some(name), key);
    assert_eq!(from(&of(Piece::Deny(1)), Key::Up), Some(Leads::To(card())));
    let below = Name::Group(Group::Works);
    assert_eq!(
        from(&of(Piece::Allow(0)), Key::Down),
        Some(Leads::To(below))
    );
    assert_eq!(
        from(&of(Piece::Allow(0)), Key::BackTab),
        Some(Leads::To(card()))
    );
}

#[test]
fn return_never_answers_and_space_does_only_on_an_answer() {
    let layout = layout();
    let stops = layout.stops();
    let from = |name: &Name, key| leads(&stops, Some(name), key);
    for piece in [
        Piece::Allow(0),
        Piece::Deny(0),
        Piece::Allow(1),
        Piece::Deny(1),
    ] {
        assert_eq!(from(&of(piece), Key::Return), None);
        let pressed = from(&of(piece), Key::Space);
        let Some(Leads::Presses(_, Press::Answer { ask, .. })) = pressed else {
            panic!("{pressed:?}");
        };
        let is_first = matches!(piece, Piece::Allow(0) | Piece::Deny(0));
        assert_eq!(ask, if is_first { "a" } else { "b" });
    }
    let opens = Press::Session("task t1".into());
    let opened = Some(Leads::Presses(card(), opens));
    assert_eq!(from(&card(), Key::Return), opened);
    assert_eq!(from(&card(), Key::Space), None);
    for key in [Key::Return, Key::Space, Key::Unfold] {
        assert_eq!(
            leads(&stops, None, key),
            None,
            "nothing has the keyboard yet"
        );
    }
}
