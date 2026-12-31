//! The tickets one ticket is linked with, by the lines one left and another took up.

use std::cell::RefCell;
use std::time::{Duration, Instant};

use work_tickets::{Found, LONGEST_WALK, Links, MOST_LINKED, Ticket, TicketNumber, Under, linked};

use crate::shop::{Shop, asked, number};

/// `T-{of}` with a line left as `L1` to each of `taken_by`, and made of the first line each of `from` left
/// to it.
fn write(shop: &Shop, of: u32, from: &[String], taken_by: &[u32]) {
    let from: String = from.iter().map(|line| format!("  - {line}\n")).collect();
    let from = match from.as_str() {
        "" => String::new(),
        lines => format!("from:\n{lines}"),
    };
    let lines = 1..=taken_by.len();
    let left: String = lines
        .clone()
        .map(|line| format!("- L{line} (names): left {line} of {of}\n"))
        .collect();
    let settled: String = lines
        .zip(taken_by)
        .map(|(line, by)| format!("- 2026-12-01T00:00:00Z L{line}: T-{by}\n"))
        .collect();
    let text = shop.text(1);
    let text = text.replacen("number: 1\n", &format!("number: {of}\n"), 1);
    let text = text.replacen("asked_is:", &format!("{from}asked_is:"), 1);
    let more = format!("\n## Left out\n\n{left}\n## Settled\n\n{settled}");
    shop.write(of, &format!("{text}{more}"));
}

/// The first ticket, which every other is made from.
fn shop() -> Shop {
    let shop = Shop::new();
    let first = shop.store().begin(&asked("see T-4", &["src/"]));
    first.expect("written");
    gave(&shop, 300);
    shop
}

/// Says that every number up to `last` was given, as the store writes it down.
fn gave(shop: &Shop, last: u32) {
    let file = shop.store().file_of(number(1)).with_file_name(".last");
    std::fs::write(file, format!("{last}\n")).expect("written");
}

fn add_word(shop: &Shop, of: u32, word: &str) {
    let text = format!("{}- 2026-12-02T00:00:00Z {word}\n", shop.text(of));
    shop.write(of, &text);
}

const fn ticket_in(found: &Found) -> Option<&Ticket> {
    match found {
        Found::Ticket(ticket) => Some(ticket),
        Found::Newer | Found::Damaged => None,
    }
}

fn walked(shop: &Shop, of: u32, until: Instant) -> (Links<Found>, Vec<TicketNumber>) {
    let store = shop.store();
    let asked_for = RefCell::new(Vec::new());
    let read = |number| store.read(number).ok();
    let opened = read(number(of)).expect("it is there");
    let links = linked(number(of), opened, until, ticket_in, |number| {
        asked_for.borrow_mut().push(number);
        match read(number) {
            Some(found) => Under::Here(found),
            None if store.never_gave(number) => Under::NeverWas,
            None => Under::Deleted,
        }
    });
    (links, asked_for.into_inner())
}

fn soon() -> Instant {
    Instant::now() + LONGEST_WALK
}

/// Each number with what it left and what it took up.
fn told(links: &Links<Found>) -> Vec<String> {
    let tickets = links.tickets.iter().map(|one| {
        let took = one.took_up.iter();
        let took: Vec<String> = took
            .map(|line| format!("{} from {}", line.text, line.from))
            .collect();
        let gone = if one.file.is_none() { " deleted" } else { "" };
        format!("{}{gone} {:?} {took:?}", one.number, one.left)
    });
    tickets.collect()
}

#[test]
fn what_it_came_from_and_what_came_of_it_and_nothing_else() {
    let shop = shop();
    // It only names T-4 in its words, as all of these do.
    write(&shop, 2, &[], &[]);
    write(&shop, 5, &["T-1 L2".into()], &[]);
    write(&shop, 4, &["T-1 L1".into()], &[9, 10]);
    write(&shop, 9, &["T-4 L1".into()], &[12]);
    write(&shop, 10, &["T-4 L2".into()], &[]);
    write(&shop, 1, &[], &[4, 5]);
    let (links, _) = walked(&shop, 4, soon());
    assert_eq!(
        told(&links),
        [
            r#"T-1 ["left 1 of 1"] []"#,
            "T-4 [] []",
            r#"T-9 [] ["left 1 of 4 from T-4"]"#,
            r#"T-10 [] ["left 2 of 4 from T-4"]"#,
            r#"T-12 deleted [] ["left 1 of 9 from T-9"]"#,
        ]
    );
    assert!(!links.goes_on);
}

#[test]
fn a_line_that_was_opened_again_leads_nowhere() {
    let shop = shop();
    write(&shop, 4, &[], &[9]);
    write(&shop, 9, &["T-4 L1".into()], &[]);
    add_word(&shop, 4, "L1: open again");
    let (links, _) = walked(&shop, 4, soon());
    assert_eq!(told(&links), ["T-4 [] []"]);
}

#[test]
fn a_line_that_was_taken_back_links_from_neither_side() {
    for word in ["L1: open again", "L1: T-8", "L1: not needed"] {
        let shop = shop();
        write(&shop, 3, &[], &[4]);
        write(&shop, 4, &["T-3 L1".into()], &[9, 9]);
        write(&shop, 9, &["T-4 L1".into(), "T-4 L2".into()], &[]);
        add_word(&shop, 4, word);
        let (links, _) = walked(&shop, 9, soon());
        let left = r#"T-4 ["left 2 of 4"] []"#;
        let chain = [r#"T-3 ["left 1 of 3"] []"#, left, "T-9 [] []"];
        assert_eq!(told(&links), chain, "{word}");

        write(&shop, 9, &["T-4 L1".into()], &[]);
        let (links, _) = walked(&shop, 9, soon());
        assert_eq!(told(&links), ["T-9 [] []"], "{word}");
        assert_eq!(links.not_linked, [number(4)]);
    }
}

#[test]
fn a_line_that_was_never_settled_still_links() {
    let shop = shop();
    write(&shop, 4, &[], &[9]);
    let text = shop.text(4);
    let (unsettled, _) = text.split_once("## Settled").expect("it is there");
    shop.write(4, unsettled);
    write(&shop, 9, &["T-4 L1".into()], &[]);
    let (links, _) = walked(&shop, 9, soon());
    assert_eq!(told(&links), [r#"T-4 ["left 1 of 4"] []"#, "T-9 [] []"]);
}

#[test]
fn one_whose_line_was_taken_back_is_followed_once_another_line_links_it() {
    let shop = shop();
    // `L1` was T-9's and was taken back; `L2` is T-6's, which T-9 comes to later.
    write(&shop, 5, &["T-1 L1".into()], &[9, 6]);
    add_word(&shop, 5, "L1: open again");
    write(&shop, 6, &["T-5 L2".into()], &[7]);
    write(&shop, 7, &["T-6 L1".into()], &[9]);
    write(&shop, 9, &["T-7 L1".into(), "T-5 L1".into()], &[]);
    write(&shop, 1, &[], &[5]);
    let (links, _) = walked(&shop, 9, soon());
    let numbers: Vec<u32> = links.tickets.iter().map(|one| one.number.get()).collect();
    assert_eq!(numbers, [1, 5, 6, 7, 9]);
    assert_eq!(links.not_linked, []);
}

#[test]
fn a_number_no_ticket_ever_had_is_not_called_deleted() {
    let shop = shop();
    gave(&shop, 12);
    let from = ["T-7 L1".into(), "T-40 L1".into()];
    write(&shop, 9, &from, &[12, 41]);
    let (links, _) = walked(&shop, 9, soon());
    let taken = r#"T-12 deleted [] ["left 1 of 9 from T-9"]"#;
    assert_eq!(told(&links), ["T-7 deleted [] []", "T-9 [] []", taken]);
    assert_eq!(links.not_linked, [number(40), number(41)]);

    let last = shop.store().file_of(number(1)).with_file_name(".last");
    std::fs::remove_file(last).expect("it was there");
    let (links, _) = walked(&shop, 9, soon());
    let unknown = "nothing says how far the numbers went";
    assert_eq!(links.not_linked, [], "{unknown}");
}

#[test]
fn two_that_name_each_other_are_told_once() {
    let shop = shop();
    write(&shop, 2, &["T-3 L1".into()], &[3]);
    write(&shop, 3, &["T-2 L1".into()], &[2]);
    let (links, read) = walked(&shop, 2, soon());
    let numbers: Vec<u32> = links.tickets.iter().map(|one| one.number.get()).collect();
    assert_eq!((numbers, read), (vec![2, 3], vec![number(3)]));
    assert!(!links.goes_on);
}

#[test]
fn a_long_chain_ends_at_the_nearest_on_both_sides() {
    let shop = shop();
    for of in 2..=200 {
        let from = format!("T-{} L1", of - 1);
        write(&shop, of, &[from], &[of + 1]);
    }
    let began = Instant::now();
    let (links, read) = walked(&shop, 100, soon());
    assert!(began.elapsed() < LONGEST_WALK + Duration::from_millis(50));
    let numbers: Vec<u32> = links.tickets.iter().map(|one| one.number.get()).collect();
    assert_eq!(numbers, (80..=120).collect::<Vec<_>>());
    assert_eq!(read.len(), MOST_LINKED);
    assert!(links.goes_on);

    let (links, read) = walked(&shop, 100, Instant::now());
    assert_eq!((links.tickets.len(), read.len()), (1, 0));
    assert!(links.goes_on, "it says that it had no more time");
}

#[test]
fn one_made_of_many_still_shows_what_took_it_up() {
    let shop = shop();
    let from: Vec<String> = (2..=61).map(|of| format!("T-{of} L1")).collect();
    for of in 2..=61 {
        write(&shop, of, &[], &[70]);
    }
    write(&shop, 70, &from, &[80]);
    write(&shop, 80, &["T-70 L1".into()], &[]);
    let (links, _) = walked(&shop, 70, soon());
    let numbers: Vec<u32> = links.tickets.iter().map(|one| one.number.get()).collect();
    let nearest = (23..=61).chain([70, 80]);
    assert_eq!(numbers, nearest.collect::<Vec<_>>());
    assert!(links.goes_on);
}

#[test]
fn a_line_that_was_taken_back_and_is_named_by_the_thousand_costs_one_look() {
    let shop = shop();
    write(&shop, 4, &[], &[9]);
    let words = "- 2026-12-02T00:00:00Z L2: T-5\n".repeat(3_000);
    add_word(&shop, 4, &format!("L1: open again\n{}", words.trim_end()));
    write(&shop, 9, &vec!["T-4 L1".to_string(); 1_000], &[]);
    let began = Instant::now();
    let (links, read) = walked(&shop, 9, began + Duration::from_secs(60));
    assert!(began.elapsed() < Duration::from_secs(5));
    assert_eq!(links.not_linked, [number(4)]);
    assert_eq!((links.tickets.len(), read), (1, vec![number(4)]));
}
