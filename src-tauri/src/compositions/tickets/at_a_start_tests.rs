use std::fs;

use started_work::{TicketAsked, WorkToWriteDown, WritesTickets};
use work_tickets::{AskedIs, NewTicket, Plan, TicketNumber, TicketStore, WrittenBy};

use super::super::shop_tests::Shop;
use super::TicketsAtAStart;

const SENTENCE: &str = "the cart total is wrong when a coupon is used";

fn written() -> TicketAsked {
    TicketAsked::Written {
        asked: SENTENCE.into(),
    }
}

#[test]
fn a_started_task_has_its_ticket_with_the_persons_words() {
    let shop = Shop::new();
    shop.worktree("cart");
    let folder = shop.at("cart");
    TicketsAtAStart.work_starts(&WorkToWriteDown {
        folder: &folder,
        ticket: &written(),
        agent: Some("claude"),
    });
    let ticket = shop.ticket(TicketNumber::new(1).unwrap());
    assert_eq!(
        (ticket.written_by, ticket.asked_is, ticket.asked.as_str()),
        (WrittenBy::Start, AskedIs::TheirWords, SENTENCE)
    );
    assert_eq!(
        (ticket.agent.as_deref(), ticket.branch.as_deref()),
        (Some("claude-code"), Some("cart"))
    );
}

#[test]
fn a_ticket_a_person_wrote_is_taken_and_no_second_one_is_written() {
    let shop = Shop::new();
    shop.worktree("cart");
    let folder = shop.at("cart");
    let store = TicketStore::of(&folder).unwrap();
    let by_a_person = NewTicket {
        written_by: WrittenBy::Person,
        asked: SENTENCE.into(),
        asked_is: AskedIs::TheirWords,
        title: None,
        plan: Plan::default(),
        taker: None,
    };
    store.begin(&by_a_person).unwrap();
    let elsewhere = Shop::new();
    TicketsAtAStart.work_starts(&WorkToWriteDown {
        folder: &folder,
        ticket: &TicketAsked::Taken {
            number: "T-1".into(),
            repository: elsewhere.at("shop"),
        },
        agent: Some("claude"),
    });
    assert!(!shop.ticket(TicketNumber::new(1).unwrap()).is_taken());
    for number in ["T-1", "T-9", "no number"] {
        TicketsAtAStart.work_starts(&WorkToWriteDown {
            folder: &folder,
            ticket: &TicketAsked::Taken {
                number: number.into(),
                repository: shop.at("shop"),
            },
            agent: Some("claude"),
        });
    }
    let ticket = shop.ticket(TicketNumber::new(1).unwrap());
    assert_eq!(
        (ticket.agent.as_deref(), ticket.branch.as_deref()),
        (Some("claude-code"), Some("cart"))
    );
    assert_eq!(
        (ticket.written_by, ticket.asked.as_str()),
        (WrittenBy::Person, SENTENCE)
    );
    assert!(ticket.waits_for_a_plan());
    assert!(!shop.at("shop/.git/ontology-atlas/tickets/T-2.md").exists());
}

#[test]
fn a_start_goes_on_where_no_ticket_can_be_written() {
    let shop = Shop::new();
    shop.worktree("cart");
    let folder = shop.at("cart");
    let place = shop.at("shop/.git/ontology-atlas");
    fs::create_dir_all(&place).unwrap();
    fs::write(place.join("tickets"), "a file where the folder goes").unwrap();
    TicketsAtAStart.work_starts(&WorkToWriteDown {
        folder: &folder,
        ticket: &written(),
        agent: Some("claude"),
    });
    assert!(place.join("tickets").is_file());
}
