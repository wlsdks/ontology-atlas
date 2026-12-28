use serde_json::{Value, json};

use super::*;
use crate::compositions::tickets::shop_tests::Shop;

fn found(shop: &Shop, text: &str, skip: u32) -> (Vec<String>, bool) {
    let told = shop.told::<TicketsSearch>(json!({ "text": text, "skip": skip }));
    let rows = told["rows"].as_array().unwrap().iter();
    let number = |row: &Value| {
        let number = row["row"]["number"]
            .as_str()
            .or_else(|| row["number"].as_str());
        number.unwrap().to_string()
    };
    (rows.map(number).collect(), told["hasMore"] == true)
}

#[test]
fn every_word_is_looked_for_in_all_a_ticket_says_and_a_damaged_one_by_its_number() {
    let shop = Shop::new();
    for name in ["pay", "tax"] {
        shop.worktree(name);
    }
    let pay = shop.begin("pay", &["src/pay/"]);
    let tax = shop.begin("tax", &["src/tax/"]);
    shop.close(pay, &[("Dark mode was not seen", "dark mode")]);
    let is = |text: &str, numbers: &[&str]| assert_eq!(found(&shop, text, 0).0, numbers, "{text}");
    is("DARK  seen", &["T-1"]);
    is("dark tax", &[]);
    is("src/tax", &["T-2"]);
    is("claude-code", &["T-2", "T-1"]);
    is("", &["T-2", "T-1"]);
    shop.edit(tax, |_| "no ticket".into());
    is("t-2", &["T-2"]);
    is("src/tax", &[]);
}

#[test]
fn rows_past_the_first_fifty_are_asked_for_by_how_many_the_page_has() {
    let shop = Shop::new();
    shop.worktree("pay");
    let first = shop.begin("pay", &["src/"]);
    let text = shop.text(first);
    for number in 2..=60 {
        let file = shop.store().folder().join(format!("T-{number}.md"));
        let text = text.replace("number: 1\n", &format!("number: {number}\n"));
        std::fs::write(file, text).unwrap();
    }
    let (rows, has_more) = found(&shop, "pay", 0);
    assert_eq!((rows.len(), rows[0].as_str(), has_more), (50, "T-60", true));
    let (rows, has_more) = found(&shop, "pay", 50);
    assert_eq!((rows.len(), rows[9].as_str(), has_more), (10, "T-1", false));
}
