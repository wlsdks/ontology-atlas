//! The ticket a person presses for, to settle a line between two parts of the code.

use work_tickets::{Begun, MOST_SEEN_IN, Mends, Scope, TicketNumber, WrittenBy};

use crate::shop::{Shop, number, ticket};

fn mends(from: &str, to: &str, seen_in: std::ops::Range<u32>) -> Mends {
    let [from, to] = [from, to].map(|place| Scope::of(place).expect("a place"));
    Mends {
        from,
        to,
        seen_in: seen_in.map(number).collect(),
    }
}

#[test]
fn it_waits_for_an_agent_and_names_the_two_places_and_the_newest_tickets_behind_them() {
    let shop = Shop::new();
    let store = shop.store();
    let line = mends("src/pay/", "api/", 1..31);
    let begun = store.begin_mending("say what it needs", &line, &[], None);
    assert!(matches!(begun, Ok(Begun::New(_))));
    let written = ticket(&store, 1);
    assert_eq!(written.asked, "say what it needs");
    assert_eq!(written.written_by, WrittenBy::Person);
    assert!(!written.is_taken());
    let read = written.mends.expect("a line");
    assert_eq!((read.from, read.to), (line.from, line.to));
    assert_eq!(read.seen_in, line.seen_in[..MOST_SEEN_IN]);
}

#[test]
fn of_two_presses_for_one_line_the_second_writes_nothing() {
    let shop = Shop::new();
    let store = shop.store();
    let press = |to: &str, known: Option<TicketNumber>| {
        let line = mends("src/pay/", to, 1..2);
        let begun = store.begin_mending("a", &line, &[], known).expect("read");
        (matches!(begun, Begun::New(_)), begun.ticket().number.get())
    };
    assert_eq!(press("api/", None), (true, 1));
    assert_eq!(press("api/", None), (false, 1));
    assert_eq!(press("lib/", None), (true, 2), "another line");
    assert_eq!(
        press("api/", Some(number(2))),
        (true, 3),
        "told of the first"
    );
}

#[test]
fn a_line_written_by_hand_counts_only_where_it_is_two_places() {
    let shop = Shop::new();
    let read = |list: &str, seen_in: &str| {
        shop.write(
            1,
            &format!(
                "---\nformat: ontology-atlas-ticket/v1\nnumber: 1\nid: a\nwritten: \
                 2026-12-28T09:12:44Z\nmends:\n{list}seen_in:\n{seen_in}---\n# a\n"
            ),
        );
        ticket(&shop.store(), 1).mends
    };
    let many: String = (1..=40).map(|of| format!("  - T-{of}\n")).collect();
    let told = read(
        "  - src/pay/**\n  - api\n",
        &format!("  - T-0\n  - rm\n{many}"),
    );
    let told = told.expect("a line");
    assert_eq!((told.from.text(), told.to.text()), ("src/pay/", "api"));
    assert_eq!(told.seen_in, mends("a", "b", 1..19).seen_in);
    let hidden = "  - src/pay/\n  - \"api\\u202e/\"\n";
    let endless = format!("  - src/pay/\n  - {}api/\n", "./".repeat(100));
    for none in [
        "",
        "  - src/pay/\n",
        "  - src/pay/\n  - ../out\n",
        "  - src/pay/\n  - api/\n  - lib/\n",
        "  - /etc/\n  - api/\n",
        "  - src/pay/\n  - api/\n  -\n",
        hidden,
        &endless,
    ] {
        assert_eq!(read(none, ""), None, "{none:?}");
    }
}
