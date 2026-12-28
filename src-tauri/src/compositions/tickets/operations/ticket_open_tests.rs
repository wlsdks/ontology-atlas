use serde_json::{Value, json};
use work_tickets::{Addition, TicketNumber};

use super::*;
use crate::compositions::tickets::shop_tests::{Shop, held_map, scopes};

fn opened(shop: &Shop, number: TicketNumber) -> Value {
    let asked = json!({ "number": number.to_string(), "map": held_map() });
    shop.told::<TicketOpen>(asked)["ticket"].take()
}

/// The paths of each group, with `*` after one that waits for a commit.
fn groups(ticket: &Value) -> Vec<(String, Vec<String>)> {
    let places = ticket["changes"]["places"].as_array();
    let places = places.unwrap_or_else(|| panic!("{}", ticket["changes"]));
    let path = |file: &Value| {
        let is_committed = file["isCommitted"] == true;
        let path = file["path"].as_str().unwrap();
        format!("{path}{}", if is_committed { "" } else { "*" })
    };
    let group = |place: &Value| {
        let of = &place["of"]["place"];
        let name = ["path", "note", "concept", "folder"]
            .iter()
            .find_map(|key| of[key].as_str());
        let kind = place["of"]["kind"].as_str().unwrap();
        let files = place["files"].as_array().unwrap();
        (
            format!("{kind} {}", name.unwrap()),
            files.iter().map(path).collect(),
        )
    };
    places.iter().map(group).collect()
}

fn group(of: &str, files: &[&str]) -> (String, Vec<String>) {
    let files = files.iter().map(ToString::to_string);
    (of.to_string(), files.collect())
}

#[test]
fn the_files_stand_beside_the_places_that_were_set_at_the_start() {
    let shop = Shop::new();
    shop.worktree("pay");
    let plan = work_tickets::Plan {
        must_not_change: scopes(&["src/legacy/", "capabilities/pay", "capabilities/gone"]),
        must_not: vec!["the price".into()],
        ..work_tickets::Plan::default()
    };
    let number = shop.begin_with("pay", &["src/pay/", "tests/"], plan);
    shop.commit("pay", "src/pay/card.ts", "1\n2\n");
    shop.commit("pay", "src/legacy/old.ts", "1\n");
    shop.commit("pay", "docs/a.md", "1\n");
    shop.write("pay", "src/pay/card.ts", "1\n2\n3\n");
    shop.write("pay", "src/pay/new.ts", "1\n");
    let widen = Addition::Widen {
        may_change: scopes(&["docs/"]),
        why: "the page is wrong now".into(),
    };
    shop.store().add(number, &[widen]).unwrap();
    shop.look();
    let ticket = opened(&shop, number);
    assert_eq!(
        groups(&ticket),
        [
            group("scope src/pay/", &["src/pay/card.ts", "src/pay/new.ts*"]),
            group("scope tests/", &[]),
            group("scope docs/", &["docs/a.md"]),
            group("outside src/legacy", &["src/legacy/old.ts"]),
        ]
    );
    let changes = &ticket["changes"];
    assert_eq!(
        (&changes["total"], &changes["outside"]),
        (&json!(4), &json!(1))
    );
    assert_eq!(ticket["row"]["outside"], 1);
    let card = &changes["places"][0]["files"][0]["lines"];
    assert_eq!(
        card,
        &json!({ "added": 3, "removed": 0 }),
        "with what waits"
    );
    let place = |place: Value, changed: Value| json!({ "kind": "place", "place": place, "changed": changed });
    let concept = |concept: &str| json!({ "kind": "concept", "concept": concept });
    assert_eq!(
        ticket["mustNot"],
        json!([
            place(json!({ "kind": "path", "path": "src/legacy/" }), json!(1)),
            place(concept("capabilities/pay"), json!(2)),
            place(concept("capabilities/gone"), json!(null)),
            { "kind": "words", "words": "the price" },
        ])
    );
    assert_eq!(ticket["widened"][0]["why"], "the page is wrong now");
    assert!(ticket["markdown"].as_str().unwrap().contains("the price"));
}

#[test]
fn merged_work_shows_its_own_files_after_its_branch_is_gone() {
    let shop = Shop::new();
    shop.worktree("pay");
    let number = shop.begin("pay", &["src/"]);
    shop.commit("pay", "src/a.ts", "a\n");
    shop.commit("shop", "lib/b.ts", "b\n");
    shop.git("shop", &["merge", "-q", "--no-ff", "-m", "merge", "pay"]);
    shop.look();
    shop.remove_worktree("pay");
    let ticket = opened(&shop, number);
    assert_eq!(ticket["row"]["state"], "merged");
    assert_eq!(groups(&ticket), [group("scope src/", &["src/a.ts"])]);
    assert!(ticket["commits"]["newestAt"].is_string());
}

#[test]
fn what_cannot_be_read_says_why() {
    let shop = Shop::new();
    shop.worktree("pay");
    let number = shop.begin("pay", &["capabilities/pay"]);
    shop.commit("pay", "lib/a.ts", "a\n");
    shop.look();
    let asked = json!({ "number": number.to_string(), "map": null });
    let told = shop.told::<TicketOpen>(asked);
    assert_eq!(
        told["ticket"]["changes"],
        json!({ "kind": "not-read", "why": "needs-map" })
    );

    shop.worktree("empty");
    let never = shop.begin("empty", &["src/"]);
    shop.remove_worktree("empty");
    let gone = json!({ "kind": "not-read", "why": "gone" });
    assert_eq!(opened(&shop, never)["changes"], gone);

    let long = "가".repeat(30_000);
    shop.edit(never, |_| long.clone());
    let damaged = shop.told::<TicketOpen>(json!({ "number": never.to_string(), "map": null }));
    assert_eq!(
        (&damaged["kind"], &damaged["isCut"]),
        (&json!("damaged"), &json!(true))
    );
    let text = damaged["text"].as_str().unwrap();
    assert!(text.starts_with("가가") && text.len() <= 64 * 1024 + 3);
    for number in ["T-99", "T-0", "../T-1", "L1"] {
        let told = shop.told::<TicketOpen>(json!({ "number": number, "map": null }));
        assert_eq!(told, json!({ "kind": "gone" }), "{number}");
    }
}

#[test]
fn a_line_that_was_left_says_what_settled_it_and_who_else_left_it() {
    let shop = Shop::new();
    for name in ["pay", "tax"] {
        shop.worktree(name);
    }
    let pay = shop.begin("pay", &["src/"]);
    let tax = shop.begin("tax", &["src/"]);
    shop.close(pay, &[("not seen", "dark mode"), ("names differ", "names")]);
    shop.close(tax, &[("no dark icons", "Dark mode")]);
    let from = json!([{ "ticket": pay.to_string(), "line": "L2" }]);
    let written = shop.press("ticket_write", json!({ "asked": "names", "from": from }));
    assert_eq!(written.unwrap()["kind"], "done");
    let left = opened(&shop, pay)["left"].take();
    assert_eq!(
        (&left[0]["alsoLeftBy"], &left[0]["settled"]),
        (&json!(1), &json!(null))
    );
    assert_eq!(left[0]["heading"], "not-checked");
    let settled = &left[1]["settled"];
    assert_eq!(
        (&settled["kind"], &settled["ticket"]),
        (&json!("by-ticket"), &json!("T-3"))
    );
}
