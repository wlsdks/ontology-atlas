use atlas_contract::Moment;
use serde_json::{Value, json};

use work_tickets::{Addition, NEWEST, Plan};

use super::*;
use crate::compositions::tickets::operations::TicketsList;
use crate::compositions::tickets::shop_tests::{Shop, held_map, scopes};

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

fn about(shop: &Shop, slug: &str, skip: u32) -> Value {
    let part = json!({ "kind": "concept", "slug": slug, "map": held_map() });
    shop.told::<TicketsSearch>(json!({ "text": "", "skip": skip, "part": part }))
}

fn numbers_of(told: &Value) -> Vec<&str> {
    let rows = told["rows"].as_array().unwrap().iter();
    let numbers = rows.map(|read| read["row"]["number"].as_str().unwrap());
    numbers.collect()
}

const PAY: &str = "capabilities/pay";

#[test]
fn a_part_has_the_tickets_whose_scope_names_it_or_its_code_and_no_others() {
    let shop = Shop::new();
    for name in ["file", "named", "top", "kept", "wider", "untold"] {
        shop.worktree(name);
    }
    let of_a_file = shop.begin("file", &["src/pay/till.ts"]);
    shop.begin("named", &[PAY]);
    shop.begin("top", &["src/"]);
    let must_not = Plan {
        must_not_change: scopes(&["src/pay/", PAY]),
        ..Plan::default()
    };
    shop.begin_with("kept", &["docs/"], must_not);
    let widened = shop.begin("wider", &["docs/"]);
    let more = Addition::Widen {
        may_change: scopes(&["src/pay/coins/"]),
        why: "coins are paid too".into(),
    };
    shop.store().add(widened, &[more]).unwrap();
    let merged_long_ago = |text: String| {
        let lands =
            "landed: 0123456789012345678901234567890123456789\nlanded_at: 2026-01-01T00:00:00Z";
        text.replacen("---\n#", &format!("{lands}\n---\n#"), 1)
    };
    shop.edit(of_a_file, merged_long_ago);

    let told = about(&shop, PAY, 0);
    assert_eq!(numbers_of(&told), ["T-5", "T-2", "T-1"]);
    assert_eq!(told["rows"][2]["row"]["state"], "merged");
    assert_eq!(numbers_of(&about(&shop, PAY, 2)), ["T-1"]);
    let words = json!({ "kind": "concept", "slug": PAY, "map": held_map() });
    let both = json!({ "text": "coins", "skip": 0, "part": words });
    assert_eq!(numbers_of(&shop.told::<TicketsSearch>(both)), ["T-5"]);

    let untold = "capabilities/no-code";
    shop.begin("untold", &[untold]);
    assert_eq!(numbers_of(&about(&shop, untold, 0)), ["T-6"]);

    let folder = json!({ "text": "", "skip": 0, "part": { "kind": "folder", "path": "src/pay" } });
    assert_eq!(
        numbers_of(&shop.told::<TicketsSearch>(folder)),
        ["T-5", "T-1"]
    );

    let moved = json!({ "openId": 1, "revision": 4, "look": 0 });
    let moved =
        json!({ "text": "", "skip": 0, "part": { "kind": "concept", "slug": PAY, "map": moved } });
    assert_eq!(shop.told::<TicketsSearch>(moved)["kind"], "map-moved");
}

#[test]
fn what_is_kept_of_an_old_ticket_goes_with_its_file_and_changes_with_it() {
    let shop = Shop::new();
    shop.worktree("work");
    let first = shop.begin("work", &["src/pay/till.ts"]);
    let text = shop.text(first);
    for number in 2..=NEWEST + 2 {
        let file = shop.store().folder().join(format!("T-{number}.md"));
        let text = text.replace("number: 1\n", &format!("number: {number}\n"));
        std::fs::write(file, text.replace("src/pay/till.ts", "docs/a.md")).unwrap();
    }
    assert_eq!(numbers_of(&about(&shop, PAY, 0)), ["T-1"]);
    assert_eq!(numbers_of(&about(&shop, PAY, 0)), ["T-1"], "from memory");
    shop.edit(first, |text| text.replace("src/pay/till.ts", "docs/pay.md"));
    assert_eq!(numbers_of(&about(&shop, PAY, 0)), [""; 0]);
    let second = TicketNumber::new(2).unwrap();
    shop.edit(second, |text| text.replace("docs/a.md", PAY));
    assert_eq!(numbers_of(&about(&shop, PAY, 0)), ["T-2"]);
    std::fs::remove_file(shop.store().file_of(second)).unwrap();
    assert_eq!(numbers_of(&about(&shop, PAY, 0)), [""; 0]);
}

#[test]
fn what_the_list_counts_as_older_is_told_without_a_word_and_nothing_else_is() {
    let shop = Shop::new();
    shop.worktree("old");
    shop.worktree("open");
    let first = shop.begin("old", &["src/"]);
    let commit = shop.git("shop", &["rev-parse", "HEAD"]);
    let now = Moment::at_epoch_ms(now_ms()).unwrap();
    let now = serde_json::to_value(now).unwrap();
    let now = now.as_str().unwrap();
    let landed = |at: &str| {
        let lands = format!("landed: {commit}\nlanded_at: {at}\n---\n#");
        shop.text(first).replacen("---\n#", &lands, 1)
    };
    let (long_ago, now) = (landed("2026-01-01T00:00:00Z"), landed(now));
    let writes = |number: usize, text: &str| {
        let text = text.replace("number: 1\n", &format!("number: {number}\n"));
        let file = shop.store().folder().join(format!("T-{number}.md"));
        std::fs::write(file, text).unwrap();
    };
    let last = NEWEST + 60;
    for number in 1..=last {
        writes(number, if number == last { &now } else { &long_ago });
    }
    shop.begin("open", &["docs/"]);
    let older = |skip: usize| {
        let asked = json!({ "text": "", "skip": skip, "among": "older" });
        shop.told::<TicketsSearch>(asked)
    };
    let before_the_look = older(0);
    assert_eq!(numbers_of(&before_the_look).len(), 50);
    shop.look();
    let listed = shop.told::<TicketsList>(json!({}));
    assert_eq!(listed["older"], last - 1);
    let mut told = Vec::new();
    loop {
        let page = older(told.len());
        assert_eq!(page["isStillReading"], false);
        told.extend(numbers_of(&page).into_iter().map(str::to_string));
        if page["hasMore"] == false {
            break;
        }
    }
    let every: Vec<String> = (1..last).rev().map(|at| format!("T-{at}")).collect();
    assert_eq!(told, every);
    assert_eq!(numbers_of(&before_the_look), every[..50]);
}
