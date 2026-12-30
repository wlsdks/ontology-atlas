use std::fs;

use started_work::{WorkToWriteDown, WritesTickets};
use work_tickets::{AskedIs, TicketNumber, WrittenBy};

use super::super::shop_tests::Shop;
use super::TicketsAtAStart;

const SENTENCE: &str = "the cart total is wrong when a coupon is used";

#[test]
fn a_started_task_has_its_ticket_with_the_persons_words() {
    let shop = Shop::new();
    shop.worktree("cart");
    let folder = shop.at("cart");
    TicketsAtAStart.work_starts(&WorkToWriteDown {
        folder: &folder,
        asked: SENTENCE,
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
fn a_start_goes_on_where_no_ticket_can_be_written() {
    let shop = Shop::new();
    shop.worktree("cart");
    let folder = shop.at("cart");
    let place = shop.at("shop/.git/ontology-atlas");
    fs::create_dir_all(&place).unwrap();
    fs::write(place.join("tickets"), "a file where the folder goes").unwrap();
    TicketsAtAStart.work_starts(&WorkToWriteDown {
        folder: &folder,
        asked: SENTENCE,
        agent: Some("claude"),
    });
    assert!(place.join("tickets").is_file());
}
