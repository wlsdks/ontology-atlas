use super::*;

/// Each part is a letter.
const PARTS: usize = 128;
const SHOP: char = 'a';
const TILL: char = 'b';
const ELSEWHERE: char = 'z';

/// `B` lies in `C` and that in `D`, the top. Every other part lies in no folder.
struct Shop;

impl Folders for Shop {
    fn above(&self, part: PartId) -> Option<PartId> {
        match letter(part) {
            'B' => Some(part_id('C')),
            'C' => Some(part_id('D')),
            _ => None,
        }
    }

    fn may_lead(&self, from: PartId, to: PartId) -> bool {
        letter(to) != 'D' && (letter(from), letter(to)) != ('B', 'C')
    }
}

fn part_id(letter: char) -> PartId {
    letter as usize
}

fn letter(part: PartId) -> char {
    char::from(u8::try_from(part).unwrap())
}

fn ticket(meant_for: &[char], outside: &[char]) -> Parts {
    let ids = |letters: &[char]| letters.iter().map(|it| part_id(*it)).collect();
    Parts {
        meant_for: ids(meant_for),
        changed: ids(&[meant_for, outside].concat()),
        outside: ids(outside),
    }
}

/// `changed` of `of` tickets for the shop leave it for the till; of `all` tickets the till is changed by
/// `everywhere`.
fn planted(changed: usize, of: usize, everywhere: usize, all: usize) -> Vec<Parts> {
    let shop = (0..of).map(|at| {
        let outside: &[char] = if at < changed { &[TILL] } else { &[] };
        ticket(&[SHOP], outside)
    });
    let rest = (0..all - of).map(|at| {
        let is_till = at < everywhere - changed;
        ticket(&[if is_till { TILL } else { ELSEWHERE }], &[])
    });
    shop.chain(rest).collect()
}

fn lines(tickets: &[Parts]) -> Vec<Line> {
    Counted::of(PARTS, tickets.iter()).lines(&Shop)
}

#[test]
fn a_line_on_every_limit_is_told_and_one_under_a_single_limit_is_not() {
    for (what, (changed, of, everywhere, all), is_told) in [
        ("eight tickets", (5, 8, 5, 40), true),
        ("seven tickets", (5, 7, 5, 40), false),
        ("five that left", (5, 10, 5, 40), true),
        ("four that left", (4, 10, 4, 40), false),
        ("a third", (5, 15, 5, 40), true),
        ("less than a third", (5, 16, 5, 40), false),
        ("twice as common", (5, 15, 10, 60), true),
        ("not twice as common", (5, 15, 11, 60), false),
        ("a fifth of all", (8, 10, 8, 40), true),
        ("more than a fifth of all", (8, 10, 8, 39), false),
    ] {
        let told = lines(&planted(changed, of, everywhere, all));
        let line = Line {
            from: part_id(SHOP),
            to: part_id(TILL),
            changed,
            of,
        };
        let expected = if is_told { vec![line] } else { Vec::new() };
        assert_eq!(told, expected, "{what}");
    }
}

/// Of 60 tickets 16 are for `from`: `deep` of them left for `B`, `more` others for `C` beside it.
fn at_two_depths(from: char, deep: usize, more: usize) -> Vec<(char, char, usize)> {
    let own = (0..16).map(|at| match at {
        at if at < deep => ticket(&[from], &['B', 'C', 'D']),
        at if at < deep + more => ticket(&[from], &['C', 'D']),
        _ => ticket(&[from], &[]),
    });
    let rest = (0..44).map(|_| ticket(&[ELSEWHERE], &[]));
    let told = lines(&own.chain(rest).collect::<Vec<_>>());
    told.iter()
        .map(|line| (letter(line.from), letter(line.to), line.changed))
        .collect()
}

#[test]
fn the_deepest_folder_the_limits_hold_for_is_told_and_none_above_it() {
    assert_eq!(at_two_depths(SHOP, 6, 0), [(SHOP, 'B', 6)]);
    assert_eq!(at_two_depths(SHOP, 6, 5), [(SHOP, 'B', 6)]);
    assert_eq!(at_two_depths(SHOP, 4, 5), [(SHOP, 'C', 9)]);
    // The top is told of no part, and `C` of none that lies in it.
    assert_eq!(at_two_depths(SHOP, 2, 2), []);
    assert_eq!(at_two_depths('B', 0, 9), []);
}

#[test]
fn a_ticket_for_two_parts_counts_once_for_each() {
    let mut tickets = planted(4, 7, 4, 40);
    tickets.push(ticket(&[SHOP, 'c'], &[TILL]));
    let counted = Counted::of(PARTS, tickets.iter());
    assert_eq!(counted.meant_for.of(part_id(SHOP)), 8);
    assert_eq!(counted.meant_for.of(part_id('c')), 1);
    assert_eq!(counted.lines(&Shop).len(), 1);
}

#[test]
fn two_parts_that_left_for_the_same_one_are_counted_apart() {
    let mut tickets = planted(6, 10, 6, 40);
    tickets.extend((0..8).map(|at| ticket(&['c'], if at < 5 { &[TILL] } else { &[] })));
    tickets.extend((0..12).map(|_| ticket(&[ELSEWHERE], &[])));
    let told = lines(&tickets);
    let told: Vec<_> = told
        .iter()
        .map(|line| (letter(line.from), line.changed, line.of))
        .collect();
    assert_eq!(told, [('c', 5, 8), (SHOP, 6, 10)]);
}

#[test]
fn lines_stand_by_share_then_by_count_then_by_part_in_every_run() {
    let mut tickets: Vec<Parts> = Vec::new();
    for (from, to, changed, of) in [
        ('a', 'p', 5, 10),
        ('b', 'q', 10, 20),
        ('c', 'r', 9, 10),
        ('e', 't', 5, 10),
        ('d', 's', 5, 10),
    ] {
        tickets.extend((0..of).map(|at| {
            let outside = [to];
            ticket(&[from], outside.get(..usize::from(at < changed)).unwrap())
        }));
    }
    let order = |tickets: &[Parts]| -> String {
        lines(tickets)
            .iter()
            .map(|line| letter(line.from))
            .collect()
    };
    assert_eq!(order(&tickets), "cbade");
    tickets.reverse();
    assert_eq!(order(&tickets), "cbade");
}

#[test]
fn the_state_is_told_by_what_was_merged_first_and_by_the_lines_last() {
    let stands = |lately, without_scope, tickets: &[Parts]| {
        let merged = Merged {
            lately,
            without_scope,
            is_any_ever: true,
        };
        standing(merged, &Counted::of(PARTS, tickets.iter()), &Shop)
    };
    let none = Counted::of(PARTS, std::iter::empty());
    assert_eq!(
        standing(Merged::default(), &none, &Shop),
        Standing::NoneMerged
    );
    assert_eq!(stands(0, 0, &[]), Standing::NoneLately);
    assert_eq!(stands(7, 7, &[]), Standing::Few);
    assert_eq!(stands(8, 3, &[]), Standing::TooManyWithoutScope);
    let often = planted(8, 10, 8, 40);
    assert_eq!(stands(60, 20, &often), Standing::Lines(lines(&often)));
    assert_eq!(stands(60, 21, &often), Standing::TooManyWithoutScope);
    assert_eq!(stands(40, 0, &planted(0, 8, 0, 40)), Standing::NoLine);
    let small: Vec<Parts> = ('a'..='z').map(|part| ticket(&[part], &[])).collect();
    assert_eq!(stands(26, 0, &small), Standing::Few);
}

#[test]
fn a_ticket_counts_for_ninety_days() {
    let at = |ms| Moment::at_epoch_ms(ms).unwrap();
    let now = 100 * DAY_MS;
    assert!(is_lately(at(10 * DAY_MS), now));
    assert!(!is_lately(at(10 * DAY_MS - 1), now));
}
