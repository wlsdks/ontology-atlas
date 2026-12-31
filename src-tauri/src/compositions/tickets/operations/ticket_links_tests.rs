use serde_json::{Value, json};
use work_tickets::{AskedIs, LeftLine, LineId, NewTicket, Plan, Taker, TicketNumber, WrittenBy};

use super::*;
use crate::compositions::tickets::shop_tests::Shop;

fn links(shop: &Shop, number: &str) -> Value {
    shop.told::<TicketLinks>(json!({ "number": number }))
}

/// Number, state, what it left and what it took up of each.
fn lines(told: &Value) -> Vec<String> {
    let tickets = told["tickets"].as_array().unwrap();
    let line = |one: &Value| {
        let read = &one["read"];
        let state = match read["kind"].as_str() {
            Some("ticket") => read["row"]["state"].as_str().unwrap(),
            Some(other) => other,
            None => "deleted",
        };
        let number = one["number"].as_str().unwrap();
        format!("{number} {state} {} {}", one["left"], one["tookUp"])
    };
    tickets.iter().map(line).collect()
}

fn number(of: u32) -> TicketNumber {
    TicketNumber::new(of).unwrap()
}

/// An agent begins a ticket in a new worktree, made of the line `line` of `ticket`.
fn made_of(shop: &Shop, name: &str, ticket: u32, line: u32) -> TicketNumber {
    shop.worktree(name);
    let store = shop.store();
    let new = NewTicket {
        written_by: WrittenBy::Agent,
        asked: name.into(),
        asked_is: AskedIs::MySummary,
        title: None,
        plan: Plan::default(),
        taker: Some(Taker {
            began: None,
            agent: None,
            place: store.place_of(&shop.at(name)).unwrap(),
        }),
    };
    let from = LeftLine {
        ticket: number(ticket),
        line: LineId::new(line).unwrap(),
    };
    let (begun, refused) = store.begin_from(&new, &[from]).unwrap();
    assert_eq!(refused, []);
    begun.ticket().number
}

fn took(text: &str, from: &str) -> String {
    json!([{ "from": from, "text": text }]).to_string()
}

#[test]
fn a_ticket_shows_what_it_came_from_and_what_came_of_it_with_their_states() {
    let shop = Shop::new();
    shop.worktree("pay");
    let first = shop.begin("pay", &["src/pay/"]);
    shop.close(first, &[("dark mode", "dark mode")]);
    let commit = shop.git("shop", &["rev-parse", "HEAD"]);
    let lands = format!("landed: {commit}\nlanded_at: 2026-01-01T00:00:00Z\n---\n#");
    shop.edit(first, |text| text.replacen("---\n#", &lands, 1));
    let second = made_of(&shop, "dark", 1, 1);
    assert_eq!(second, number(2));
    shop.close(second, &[("the print", "print"), ("the mail", "mail")]);
    made_of(&shop, "print", 2, 1);
    made_of(&shop, "mail", 2, 2);
    shop.worktree("other");
    let plan = Plan {
        must_not: vec!["see T-2, it is linked with T-2 L1".into()],
        ..Plan::default()
    };
    shop.begin_with("other", &["src/"], plan);
    let told = links(&shop, "T-2");
    assert_eq!(
        lines(&told),
        [
            r#"T-1 merged ["dark mode"] []"#.to_string(),
            "T-2 at-rest [] []".into(),
            format!("T-3 not-begun [] {}", took("the print", "T-2")),
            format!("T-4 not-begun [] {}", took("the mail", "T-2")),
        ]
    );
    assert_eq!(told["goesOn"], false);

    // The words of a deleted ticket's line stand where the other side has them.
    shop.store().remove(number(3)).unwrap();
    shop.edit(number(4), |text| text.replace("ticket/v1", "ticket/v9"));
    let told = links(&shop, "T-1");
    assert_eq!(
        lines(&told)[2..],
        [
            format!("T-3 deleted [] {}", took("the print", "T-2")),
            format!("T-4 newer [] {}", took("the mail", "T-2")),
        ]
    );
}

#[test]
fn one_without_a_link_is_alone_and_one_that_is_not_there_has_none() {
    let shop = Shop::new();
    shop.worktree("pay");
    shop.begin("pay", &["src/"]);
    assert_eq!(lines(&links(&shop, "T-1")), ["T-1 not-begun [] []"]);
    for number in ["T-7", "seven"] {
        assert_eq!(
            links(&shop, number),
            json!({ "kind": "read", "tickets": [], "notLinked": [], "goesOn": false })
        );
    }
}
