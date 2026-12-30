use serde_json::json;
use work_tickets::SettledAs;

use super::*;
use crate::compositions::tickets::shop_tests::Shop;

#[test]
fn several_left_lines_become_one_ticket_that_settles_them() {
    let shop = Shop::new();
    for name in ["pay", "tax"] {
        shop.worktree(name);
    }
    let pay = shop.begin("pay", &["src/"]);
    let tax = shop.begin("tax", &["src/"]);
    shop.close(pay, &[("one", "dark mode"), ("two", "names")]);
    shop.close(tax, &[("three", "dark mode")]);
    let line = |ticket: &str, line: &str| json!({ "ticket": ticket, "line": line });
    let from = [line("T-1", "L1"), line("T-2", "L1"), line("T-2", "L9")];
    let asked = json!({ "asked": "  look at it in the dark  ", "from": from });
    let ended = shop.press("ticket_write", asked).unwrap();
    assert_eq!(
        ended["did"],
        json!({
            "number": "T-3",
            "notSettled": [{ "ticket": "T-2", "line": "L9", "why": "gone" }],
        }),
        "{ended}"
    );
    let written = shop.ticket(TicketNumber::new(3).unwrap());
    assert_eq!(written.asked, "look at it in the dark");
    assert_eq!(written.written_by, WrittenBy::Person);
    assert!(!written.is_taken());
    let settled = |number, line| shop.ticket(number).settled_as(LineId::new(line).unwrap());
    let by = SettledAs::Ticket(written.number);
    assert_eq!(settled(pay, 1), Some(by));
    assert_eq!(settled(tax, 1), Some(by));
    assert_eq!(settled(pay, 2), None);
}

#[test]
fn no_words_and_a_line_that_is_none_write_nothing() {
    let shop = Shop::new();
    let line = json!({ "ticket": "T-1; rm", "line": "L1" });
    for asked in [
        json!({ "asked": " \n", "from": [] }),
        json!({ "asked": "words", "from": [line] }),
    ] {
        assert_eq!(shop.press("ticket_write", asked), Err("ticket-empty"));
    }
    assert!(shop.store().numbers().unwrap().is_empty());
}

#[test]
fn a_ticket_for_work_that_goes_on_stands_on_its_branch_and_waits_for_the_plan() {
    let shop = Shop::new();
    shop.worktree("pay");
    let of = |folder: PathBuf| json!({ "asked": "pay in parts", "from": [], "worktree": folder });
    shop.press("ticket_write", of(shop.at("pay"))).unwrap();
    let written = shop.ticket(TicketNumber::new(1).unwrap());
    assert_eq!(written.branch.as_deref(), Some("pay"));
    assert_eq!(
        (written.written_by, written.agent.as_deref()),
        (WrittenBy::Person, None)
    );
    assert!(written.waits_for_a_plan());
    let elsewhere = shop.press("ticket_write", of(shop.at("nowhere"))).unwrap();
    assert_eq!(elsewhere["did"], json!(null), "{elsewhere}");
    assert_eq!(shop.store().numbers().unwrap().len(), 1);
}

#[test]
fn a_ticket_for_work_that_goes_on_has_the_commits_made_before_it() {
    let shop = Shop::new();
    shop.worktree("pay");
    let main = shop.store().place_of(&shop.at("pay")).unwrap().start;
    shop.commit("pay", "src/pay.rs", "pay");
    let asked = json!({ "asked": "pay in parts", "from": [], "worktree": shop.at("pay") });
    shop.press("ticket_write", asked).unwrap();
    let written = shop.ticket(TicketNumber::new(1).unwrap());
    assert_eq!(written.start, main);
    let store = shop.store();
    let made = GitNow::of(&store).unwrap().newest_made(&written).unwrap();
    assert_eq!(made, store.place_of(&shop.at("pay")).unwrap().start);
}
