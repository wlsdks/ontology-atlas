use super::*;

const SHOP: char = 'a';
const TILL: char = 'b';
const ELSEWHERE: char = 'z';

fn ticket(meant_for: &[char], outside: &[char]) -> Parts<char> {
    Parts {
        meant_for: meant_for.to_vec(),
        changed: [meant_for, outside].concat(),
        outside: outside.to_vec(),
    }
}

/// `changed` of `of` tickets for the shop leave it for the till; of `all` tickets the till is changed by
/// `everywhere`.
fn planted(changed: usize, of: usize, everywhere: usize, all: usize) -> Vec<Parts<char>> {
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

fn lines(tickets: &[Parts<char>]) -> Vec<Line<char>> {
    Counted::of(tickets.iter()).lines()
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
            from: SHOP,
            to: TILL,
            changed,
            of,
        };
        let expected = if is_told { vec![line] } else { Vec::new() };
        assert_eq!(told, expected, "{what}");
    }
}

#[test]
fn a_ticket_for_two_parts_counts_once_for_each() {
    let mut tickets = planted(4, 7, 4, 40);
    tickets.push(ticket(&[SHOP, 'c'], &[TILL]));
    let counted = Counted::of(tickets.iter());
    assert_eq!(counted.meant_for[&SHOP], 8);
    assert_eq!(counted.meant_for[&'c'], 1);
    assert_eq!(counted.lines().len(), 1);
}

#[test]
fn lines_stand_by_share_then_by_count_then_by_part_in_every_run() {
    let mut tickets: Vec<Parts<char>> = Vec::new();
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
    let order = |tickets: &[Parts<char>]| -> String {
        lines(tickets).iter().map(|line| line.from).collect()
    };
    assert_eq!(order(&tickets), "cbade");
    tickets.reverse();
    assert_eq!(order(&tickets), "cbade");
}

#[test]
fn the_state_is_told_by_what_was_merged_first_and_by_the_lines_last() {
    let stands = |lately, without_scope, tickets: &[Parts<char>]| {
        let merged = Merged {
            lately,
            without_scope,
            is_any_ever: true,
        };
        standing(merged, &Counted::of(tickets.iter()))
    };
    let none = Counted::<char>::of(std::iter::empty());
    assert_eq!(standing(Merged::default(), &none), Standing::NoneMerged);
    assert_eq!(stands(0, 0, &[]), Standing::NoneLately);
    assert_eq!(stands(7, 7, &[]), Standing::Few);
    assert_eq!(stands(8, 3, &[]), Standing::TooManyWithoutScope);
    let often = planted(8, 10, 8, 40);
    assert_eq!(stands(60, 20, &often), Standing::Lines(lines(&often)));
    assert_eq!(stands(60, 21, &often), Standing::TooManyWithoutScope);
    assert_eq!(stands(40, 0, &planted(0, 8, 0, 40)), Standing::NoLine);
    let small: Vec<Parts<char>> = ('a'..='z').map(|part| ticket(&[part], &[])).collect();
    assert_eq!(stands(26, 0, &small), Standing::Few);
}

#[test]
fn a_ticket_counts_for_ninety_days() {
    let at = |ms| Moment::at_epoch_ms(ms).unwrap();
    let now = 100 * DAY_MS;
    assert!(is_lately(at(10 * DAY_MS), now));
    assert!(!is_lately(at(10 * DAY_MS - 1), now));
}
