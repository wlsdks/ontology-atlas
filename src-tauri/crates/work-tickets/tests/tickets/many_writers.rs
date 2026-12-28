//! Many programs write tickets of one repository at once.

use std::path::Path;
use std::process::Command;

use work_tickets::{Addition, Begun, TicketNumber, TicketStore};

use crate::shop::{Shop, asked, number, ticket};

const PROGRAMS: usize = 8;
const LINES: usize = 100;
const SHOP: &str = "ATLAS_TEST_TICKETS_OF";
const WRITER: &str = "ATLAS_TEST_TICKET_WRITER";

/// Starts this test program `PROGRAMS` times to do `test` alone, all at once.
fn at_once(shop: &Path, test: &str) {
    let programs: Vec<_> = (0..PROGRAMS)
        .map(|writer| {
            Command::new(std::env::current_exe().expect("this program"))
                .args(["--exact", &format!("many_writers::{test}"), "--ignored"])
                .env(SHOP, shop)
                .env(WRITER, writer.to_string())
                .spawn()
                .expect("it starts")
        })
        .collect();
    for mut program in programs {
        assert!(program.wait().expect("it ends").success());
    }
}

fn told() -> (TicketStore, usize) {
    let shop = std::env::var_os(SHOP).expect("started by the test");
    let writer = std::env::var(WRITER)
        .expect("which one")
        .parse()
        .expect("a number");
    (TicketStore::of(Path::new(&shop)).expect("a store"), writer)
}

/// So many programs may keep one waiting past its two seconds. It asks again, as an agent may.
fn until_its_turn<T>(mut ask: impl FnMut() -> Result<T, work_tickets::NotWritten>) -> T {
    loop {
        match ask() {
            Err(work_tickets::NotWritten::Busy) => {}
            answered => return answered.expect("written"),
        }
    }
}

#[test]
#[ignore = "a program of the test below"]
fn adds_its_lines() {
    let (store, writer) = told();
    for line in 0..LINES {
        let found = Addition::Found(vec![format!("{writer} found {line}")]);
        // Eight tickets of a hundred lines: one alone holds no more.
        let ticket = u32::try_from((writer + line) % PROGRAMS + 1).expect("small");
        until_its_turn(|| store.add(number(ticket), std::slice::from_ref(&found)));
    }
}

#[test]
fn eight_programs_add_eight_hundred_lines_and_none_is_lost() {
    let shop = Shop::new();
    let store = shop.store();
    for _ in 0..PROGRAMS {
        store.begin(&asked("a", &["src/"])).expect("written");
    }
    at_once(&shop.main(), "adds_its_lines");
    let mut lines: Vec<String> = (1..=PROGRAMS)
        .flat_map(|of| ticket(&store, u32::try_from(of).expect("small")).found)
        .map(|found| found.text)
        .collect();
    lines.sort_unstable();
    let mut all: Vec<String> = (0..PROGRAMS)
        .flat_map(|writer| (0..LINES).map(move |line| format!("{writer} found {line}")))
        .collect();
    all.sort_unstable();
    assert_eq!(lines.len(), 800);
    assert_eq!(lines, all);
}

#[test]
#[ignore = "a program of the test below"]
fn begins_its_tickets() {
    let (store, writer) = told();
    for line in 0..5 {
        let new = asked(&format!("{writer} asks {line}"), &["src/"]);
        let begun = until_its_turn(|| store.begin(&new));
        assert!(matches!(begun, Begun::New(_)));
    }
}

#[test]
fn eight_programs_begin_tickets_and_no_number_is_given_twice() {
    let shop = Shop::new();
    at_once(&shop.main(), "begins_its_tickets");
    let store = shop.store();
    let numbers = store.numbers().expect("listed");
    let all: Vec<TicketNumber> = (1..=40).rev().map(number).collect();
    assert_eq!(numbers, all);
    let mut words: Vec<String> = (1..=40).map(|of| ticket(&store, of).asked).collect();
    words.sort_unstable();
    words.dedup();
    assert_eq!(words.len(), 40, "none was written over");
}
