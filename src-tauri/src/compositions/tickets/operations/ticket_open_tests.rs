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
    assert_eq!(ticket["sessionPlace"]["worktree"], "pay");
    let top = ticket["sessionPlace"]["repositoryPath"].as_str().unwrap();
    assert!(is_same_folder(Path::new(top), &shop.at("shop")), "{top}");
    let made = ticket["commits"]["made"].as_array().unwrap();
    let made: Vec<_> = made
        .iter()
        .map(|one| one["commit"].as_str().unwrap())
        .collect();
    assert_eq!(made.len(), 3);
    assert_eq!(ticket["commits"]["newest"], made[0]);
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
    let place = |place: Value, changed: Value| json!({ "kind": "place", "place": place, "changed": changed, "widenedAt": null });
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
    let waits = &changes["places"][0]["files"][1];
    assert!(waits["changedAt"].is_string(), "{waits}");
    assert!(ticket["markdown"].as_str().unwrap().contains("the price"));
}

#[test]
fn a_place_the_scope_was_widened_into_breaks_no_promise_and_says_when() {
    let shop = Shop::new();
    shop.worktree("pay");
    let plan = work_tickets::Plan {
        must_not_change: scopes(&["src/", "docs/"]),
        ..work_tickets::Plan::default()
    };
    let number = shop.begin_with("pay", &["tests/"], plan);
    shop.commit("pay", "src/pay/card.ts", "1\n");
    shop.commit("pay", "src/legacy/old.ts", "1\n");
    let widen = Addition::Widen {
        may_change: scopes(&["src/pay/"]),
        why: "the card is wrong".into(),
    };
    shop.store().add(number, &[widen]).unwrap();
    shop.look();
    let ticket = opened(&shop, number);
    let [source, docs] = [&ticket["mustNot"][0], &ticket["mustNot"][1]];
    assert_eq!(source["changed"], 1, "the file outside of what was added");
    assert_eq!(source["widenedAt"], ticket["widened"][0]["widenedAt"]);
    assert_eq!(
        (&docs["changed"], &docs["widenedAt"]),
        (&json!(0), &json!(null))
    );
}

#[test]
fn a_file_moved_out_of_a_place_to_keep_breaks_the_promise_though_its_new_place_was_added() {
    let shop = Shop::new();
    shop.commit("shop", "src/legacy/old.ts", "one\ntwo\nthree\nfour\n");
    shop.worktree("pay");
    let plan = work_tickets::Plan {
        must_not_change: scopes(&["src/legacy/"]),
        ..work_tickets::Plan::default()
    };
    let number = shop.begin_with("pay", &["tests/"], plan);
    let widen = Addition::Widen {
        may_change: scopes(&["src/pay/"]),
        why: "the card is wrong".into(),
    };
    shop.store().add(number, &[widen]).unwrap();
    std::fs::create_dir_all(shop.at("pay").join("src/pay")).unwrap();
    shop.git("pay", &["mv", "src/legacy/old.ts", "src/pay/old.ts"]);
    shop.git("pay", &["commit", "-qm", "move"]);
    shop.look();
    let kept = opened(&shop, number)["mustNot"][0].take();
    assert_eq!(
        (&kept["changed"], &kept["widenedAt"]),
        (&json!(1), &json!(null))
    );
}

#[test]
fn a_concept_added_later_takes_in_its_files_of_a_folder_to_keep_and_says_when() {
    let shop = Shop::new();
    shop.worktree("pay");
    let plan = work_tickets::Plan {
        must_not_change: scopes(&["src/"]),
        ..work_tickets::Plan::default()
    };
    let number = shop.begin_with("pay", &["tests/"], plan);
    shop.commit("pay", "src/pay/card.ts", "1\n");
    shop.commit("pay", "src/legacy/old.ts", "1\n");
    let widen = Addition::Widen {
        may_change: scopes(&["capabilities/pay"]),
        why: "the card is wrong".into(),
    };
    shop.store().add(number, &[widen]).unwrap();
    shop.look();
    let ticket = opened(&shop, number);
    let kept = &ticket["mustNot"][0];
    assert_eq!(kept["changed"], 1);
    assert_eq!(kept["widenedAt"], ticket["widened"][0]["widenedAt"]);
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

/// A commit in the scope, one outside it and a file that waits, all in the project's own folder.
fn works_in_the_one_folder(shop: &Shop, number: TicketNumber) -> Value {
    shop.look();
    shop.commit("shop", "src/a.ts", "a\n");
    shop.look();
    shop.commit("shop", "docs/b.md", "b\n");
    shop.write("shop", "src/c.ts", "c\n");
    shop.look();
    opened(shop, number)
}

#[test]
fn work_in_the_one_folder_of_a_project_has_its_files_and_counts() {
    for branch in [None, Some("pay")] {
        let shop = Shop::new();
        shop.commit("shop", "src/before.ts", "before\n");
        let number = shop.begin("shop", &["src/"]);
        if let Some(branch) = branch {
            shop.git("shop", &["switch", "-qc", branch]);
        }
        let ticket = works_in_the_one_folder(&shop, number);
        assert_eq!(
            groups(&ticket),
            [
                group("scope src/", &["src/a.ts", "src/c.ts*"]),
                group("outside docs", &["docs/b.md"]),
            ],
            "{branch:?}"
        );
        let counts = (&ticket["changes"]["total"], &ticket["changes"]["outside"]);
        assert_eq!(counts, (&json!(3), &json!(1)), "{branch:?}");
        assert_eq!(ticket["row"]["outside"], 1, "{branch:?}");
        let newest = shop.git("shop", &["rev-parse", "HEAD"]);
        assert_eq!(ticket["commits"]["newest"], json!(newest), "{branch:?}");
    }
}

#[test]
fn what_is_made_on_main_after_a_ticket_was_closed_is_none_of_its_work() {
    let shop = Shop::new();
    let number = shop.begin("shop", &["src/"]);
    shop.commit("shop", "src/a.ts", "a\n");
    shop.look();
    shop.close(number, &[]);
    shop.commit("shop", "src/later.ts", "b\n");
    shop.look();
    let ticket = opened(&shop, number);
    assert_eq!(ticket["row"]["state"], "merged");
    assert_eq!(groups(&ticket), [group("scope src/", &["src/a.ts"])]);
}

#[test]
fn the_next_ticket_of_a_branch_has_none_of_the_files_before_it() {
    let shop = Shop::new();
    shop.git("shop", &["switch", "-qc", "pay"]);
    let first = shop.begin("shop", &["src/"]);
    shop.commit("shop", "src/first.ts", "1\n");
    shop.look();
    shop.close(first, &[]);
    let second = shop.begin("shop", &["src/"]);
    assert_eq!(groups(&opened(&shop, second)), [group("scope src/", &[])]);
    shop.commit("shop", "src/second.ts", "2\n");
    shop.look();
    let files = groups(&opened(&shop, second));
    assert_eq!(files, [group("scope src/", &["src/second.ts"])]);
}

#[test]
fn what_main_got_before_the_first_commit_is_none_of_the_work() {
    let shop = Shop::new();
    let number = shop.begin("shop", &["src/"]);
    shop.worktree("other");
    shop.commit("other", "src/theirs.ts", "1\n");
    shop.git("shop", &["merge", "-q", "--ff-only", "other"]);
    shop.write("shop", "src/mine.ts", "1\n");
    shop.look();
    let files = groups(&opened(&shop, number));
    assert_eq!(files, [group("scope src/", &["src/mine.ts*"])]);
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
    let made = TicketNumber::new(3).unwrap();
    let from = |text: Option<&str>| json!([{ "ticket": "T-1", "line": "L2", "text": text }]);
    assert_eq!(opened(&shop, made)["from"], from(Some("names differ")));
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
    let line = json!([{ "ticket": "T-1", "line": "L2" }]);
    let undone = shop.press("ticket_settle", json!({ "lines": line, "how": "undo" }));
    assert!(undone.is_ok());
    assert_eq!(opened(&shop, made)["from"], json!([]), "taken back");
    shop.edit(pay, |_| "no ticket".into());
    assert_eq!(opened(&shop, made)["from"], from(None));
}

#[test]
fn a_line_of_another_agent_carries_its_name_and_one_of_the_tickets_own_none() {
    let shop = Shop::new();
    shop.worktree("pay");
    let number = shop.begin("pay", &["src/"]);
    let found = |by: &str, text: &str| {
        let found = [Addition::Found(vec![text.into()])];
        shop.store().add_as(number, Some(by), &found).unwrap();
    };
    found("claude-code", "one");
    found("codex", "two");
    let found = opened(&shop, number)["found"].take();
    let by = [&found[0]["by"], &found[1]["by"]];
    assert_eq!(by, [&json!(null), &json!("codex")], "{found}");
}

#[test]
fn a_point_seen_met_says_how_many_files_changed_since() {
    let shop = Shop::new();
    shop.worktree("pay");
    let plan = work_tickets::Plan {
        done_when: vec!["a card is kept".into(), "the total is right".into()],
        ..work_tickets::Plan::default()
    };
    let number = shop.begin_with("pay", &["src/pay/"], plan);
    let moved = |file: &str, seconds: i64| {
        let moment = std::time::SystemTime::now();
        let by = std::time::Duration::from_secs(seconds.unsigned_abs());
        let moment = if seconds < 0 {
            moment - by
        } else {
            moment + by
        };
        let file = std::fs::File::options()
            .write(true)
            .open(shop.at("pay").join(file));
        file.unwrap().set_modified(moment).unwrap();
    };
    shop.write("pay", "src/pay/card.ts", "1\n");
    shop.write("pay", "src/pay/total.ts", "1\n");
    moved("src/pay/card.ts", -60);
    moved("src/pay/total.ts", -60);
    let check = |met: work_tickets::Met, how: &str| {
        let how = Some(how.to_string());
        let checked = work_tickets::Checked { met, how };
        let check = Addition::Check { point: 1, checked };
        shop.store().add(number, &[check]).unwrap();
    };
    check(work_tickets::Met::Met, "card.test.ts passes");
    let points = || opened(&shop, number)["doneWhen"].take();
    let told = points();
    assert_eq!(told[0]["changedSince"], 0);
    assert_eq!(told[0]["earlier"], json!([]));
    assert_eq!(
        (&told[1]["changedSince"], &told[1]["checkedAt"]),
        (&Value::Null, &Value::Null)
    );

    // A commit of what was seen changes none of it.
    shop.commit("pay", "src/pay/card.ts", "1\n");
    moved("src/pay/card.ts", -60);
    assert_eq!(points()[0]["changedSince"], 0);
    shop.write("pay", "src/pay/total.ts", "1\n2\n");
    moved("src/pay/total.ts", 60);
    assert_eq!(points()[0]["changedSince"], 1);

    check(work_tickets::Met::NotMet, "the total broke it");
    let told = points();
    assert_eq!(told[0]["changedSince"], Value::Null);
    assert_eq!(told[0]["earlier"][0]["how"], "card.test.ts passes");
}
