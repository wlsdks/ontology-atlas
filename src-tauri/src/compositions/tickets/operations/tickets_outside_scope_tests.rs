use std::time::{Duration, Instant};

use serde_json::{Value, json};

use crate::compositions::tickets::operations::{TicketOpen, TicketsOutsideScope, TicketsStamp};
use crate::compositions::tickets::outside_scope::planted_tests::{
    COINS, Change, Merged, PAY, concept, folder, line, planted,
};
use crate::compositions::tickets::shop_tests::{Shop, held_map};

const CITES_PAY: &str = "path: src/pay/till.ts";

fn lines(told: &Value) -> &Value {
    assert_eq!(told["standing"]["kind"], "lines", "{told}");
    &told["standing"]["lines"]
}

#[test]
fn planted_tickets_give_the_planted_line_and_what_goes_along_with_all_gives_none() {
    let shop = Shop::with_background();
    planted(&shop, "src/pay/", &[]);
    let told = shop.outside_on(&Value::Null);
    let (pay, hooks) = (folder("src/pay"), folder("api/webhooks"));
    assert_eq!(lines(&told), &json!([line(&pay, &hooks, 6, 10)]));
    assert_eq!(told["standing"]["weaker"], json!([]));
    let parts = json!([
        { "place": folder("lib"), "tickets": 30, "lines": 0, "isJudged": true },
        { "place": pay, "tickets": 10, "lines": 1, "isJudged": true },
        { "place": hooks, "tickets": 0, "lines": 1, "isJudged": false },
    ]);
    assert_eq!(told["parts"], parts);
    let basis = &told["basis"];
    assert_eq!(
        (&basis["merged"], &basis["compared"]),
        (&json!(40), &json!(40))
    );
    assert_eq!(told["fewestTickets"], 8);
    assert_eq!(
        (&told["map"], &told["isKept"]),
        (&json!("not-asked"), &json!(true))
    );
}

#[test]
fn the_place_outside_is_the_one_an_opened_ticket_names() {
    let shop = Shop::with_background();
    planted(&shop, "src/pay/", &[]);
    shop.maps(&[("capabilities/hooks", "path: api/webhooks/in.ts")]);
    let opened = shop.told::<TicketOpen>(json!({ "number": "T-1", "map": held_map() }));
    let places = opened["ticket"]["changes"]["places"].as_array().unwrap();
    let hooks = places
        .iter()
        .find(|place| place["of"]["place"]["note"] == "capabilities/hooks");
    assert_eq!(hooks.unwrap()["of"]["kind"], "outside");
    let to = concept("capabilities/hooks");
    assert_eq!(lines(&shop.outside())[0]["to"], to);
}

#[test]
fn a_concept_that_was_renamed_or_merged_away_is_the_place_it_is_now() {
    let shop = Shop::with_background();
    let uid = |slug: &str, uid: &str| format!("{slug} {uid}");
    planted(&shop, "capabilities/pay", &[&uid("capabilities/pay", PAY)]);
    // Two of the ten were written for a concept that `pay` took in, two after it was renamed.
    for (numbers, slug, of) in [
        (1..=2, "capabilities/coins", COINS),
        (3..=4, "capabilities/checkout", PAY),
    ] {
        for number in numbers {
            let file = shop.file_of_ticket(number);
            let text = std::fs::read_to_string(&file).unwrap();
            let text = text.replace(PAY, of).replace("capabilities/pay", slug);
            std::fs::write(file, text).unwrap();
        }
    }
    let note = format!("{CITES_PAY}\nuid: {PAY}\nmerged_uids: [{COINS}]");
    shop.maps(&[("capabilities/checkout", &note)]);
    let (checkout, hooks) = (concept("capabilities/checkout"), folder("api/webhooks"));
    assert_eq!(
        lines(&shop.outside()),
        &json!([line(&checkout, &hooks, 6, 10)])
    );

    let another = format!("{CITES_PAY}\nuid: 21890f3e-7b5d-4c0a-8f14-123456789abc");
    shop.maps(&[("capabilities/pay", &another)]);
    let told = shop.outside();
    // Of the ten, only the two that name `checkout` and the two that name `coins` have a slug nobody took,
    // and the map does not have that one either.
    assert_eq!(told["basis"]["withoutScope"], 10);
}

#[test]
fn a_new_concept_takes_over_the_files_of_its_folder_and_the_scopes_that_name_it() {
    let shop = Shop::with_background();
    planted(&shop, "src/pay/", &[]);
    shop.maps(&[]);
    let (pay, hooks) = (
        concept("capabilities/pay"),
        concept("capabilities/webhooks"),
    );
    let before = line(&folder("src/pay"), &folder("api/webhooks"), 6, 10);
    assert_eq!(lines(&shop.outside()), &json!([before]));
    // It cites one file of the folder, and one that no ticket changed.
    shop.maps(&[
        ("capabilities/pay", "path: src/pay/till.ts"),
        ("capabilities/webhooks", "path: api/webhooks/out.ts"),
    ]);
    assert_eq!(lines(&shop.outside()), &json!([line(&pay, &hooks, 6, 10)]));
}

#[test]
fn tests_documents_and_translations_are_no_part_a_ticket_was_meant_for() {
    let shop = Shop::with_background();
    planted(&shop, "src/pay/", &[]);
    let change = shop.change(&["src/pay/till.ts", "docs/shop.md", "scripts/a.mjs"]);
    let named = [
        "docs/",
        "messages/",
        "tests/",
        "docs/new.md",
        "scripts/",
        "none/yet/",
    ];
    for number in 1..=10 {
        let merged = Merged {
            scope: &named,
            change: &change,
            days: 1,
            uids: &[],
        };
        shop.merged(number, &merged);
    }
    let told = shop.outside();
    let parts = told["parts"].as_array().unwrap().iter();
    let parts: Vec<&Value> = parts.map(|part| &part["place"]["folder"]).collect();
    // Nobody changed anything in `none/yet/`, so it is not said to be documents alone.
    assert_eq!(parts, ["lib", "none/yet", "scripts"], "{told}");
    assert_eq!(told["basis"]["compared"], 40);
}

#[test]
fn a_file_moved_inside_its_part_is_no_change_of_a_second_one() {
    let shop = Shop::with_background();
    planted(&shop, "src/pay/", &[]);
    let base = shop.git("shop", &["rev-parse", "HEAD"]);
    shop.git("shop", &["mv", "src/pay/till.ts", "src/pay/desk.ts"]);
    shop.git("shop", &["commit", "-qm", "move"]);
    let moved = Change(base, shop.git("shop", &["rev-parse", "HEAD"]));
    for number in 1..=10 {
        let merged = Merged {
            scope: &["src/pay/till.ts"],
            change: &moved,
            days: 1,
            uids: &[],
        };
        shop.merged(number, &merged);
    }
    assert_eq!(shop.outside()["standing"]["kind"], "no-line");
}

#[test]
fn a_ticket_that_cannot_be_compared_is_counted_aloud() {
    let shop = Shop::with_background();
    planted(&shop, "src/pay/", &[]);
    shop.maps(&[("capabilities/pay", CITES_PAY)]);
    let change = shop.change(&["src/pay/till.ts"]);
    let gone = Change("1".repeat(40), change.1.clone());
    let one = |number, scope: &[&str], change| {
        shop.merged(
            number,
            &Merged {
                scope,
                change,
                days: 1,
                uids: &[],
            },
        );
    };
    one(41, &[], &change);
    one(42, &["src/pay/", "./"], &change);
    one(43, &["capabilities/nowhere", "src/pay/"], &change);
    one(44, &["src/pay/"], &gone);
    one(45, &["capabilities/pay"], &change);
    let counts = |told: &Value| {
        let of = |key: &str| told["basis"][key].as_u64().unwrap();
        (
            of("merged"),
            of("compared"),
            of("withoutScope"),
            of("needsMap"),
            of("notReadable"),
        )
    };
    assert_eq!(counts(&shop.outside()), (45, 41, 3, 0, 1));
    assert_eq!(counts(&shop.outside_on(&Value::Null)), (45, 40, 2, 2, 1));
}

#[test]
fn each_state_is_told_by_name() {
    let shop = Shop::with_background();
    shop.maps(&[]);
    let kind = |shop: &Shop| shop.outside()["standing"]["kind"].take();
    assert_eq!(kind(&shop), "none-merged");
    // On a branch without a commit, so it stays open while `change` commits to main.
    shop.worktree("open");
    shop.begin("open", &["src/"]);
    let told = shop.outside();
    assert_eq!(told["standing"]["kind"], "none-merged");
    assert_eq!(
        (
            &told["basis"]["openTickets"],
            &told["basis"]["lastMergedAt"]
        ),
        (&json!(1), &json!(null))
    );
    let change = shop.change(&["src/pay/till.ts", "api/webhooks/in.ts", "docs/a.md"]);
    let one = |number, scope: &[&str], days| {
        shop.merged(
            number,
            &Merged {
                scope,
                change: &change,
                days,
                uids: &[],
            },
        );
    };
    one(2, &["src/pay/"], 91);
    let told = shop.outside();
    assert_eq!(told["standing"]["kind"], "none-lately");
    assert!(told["basis"]["lastMergedAt"].is_string());
    one(3, &["src/pay/"], 2);
    one(4, &[], 1);
    let few = json!([
        { "number": "T-4", "title": "Work 4", "meantFor": [], "wentTo": [
            { "place": folder("api/webhooks"), "isOutside": false, "files": 1 },
            { "place": folder("src/pay"), "isOutside": false, "files": 1 },
        ], "placesOutside": 0, "filesUntold": 0 },
        { "number": "T-3", "title": "Work 3", "meantFor": [folder("src/pay")], "wentTo": [
            { "place": folder("api/webhooks"), "isOutside": true, "files": 1 },
            { "place": folder("src/pay"), "isOutside": false, "files": 1 },
        ], "placesOutside": 1, "filesUntold": 0 },
    ]);
    let mut told = shop.outside();
    for ticket in told["standing"]["tickets"].as_array_mut().unwrap() {
        assert!(ticket.as_object_mut().unwrap().remove("landedAt").is_some());
    }
    assert_eq!(told["standing"], json!({ "kind": "few", "tickets": few }));
    for number in 5..=12 {
        one(number, &["./"], 1);
    }
    assert_eq!(kind(&shop), "too-many-without-scope");
    for number in 5..=12 {
        one(number, &["src/pay/", "api/"], 1);
    }
    assert_eq!(kind(&shop), "no-line");
}

#[test]
fn a_ticket_shown_alone_names_its_scope_as_it_was_written_and_the_most_files_first() {
    let shop = Shop::with_background();
    shop.maps(&[]);
    let many: Vec<String> = (10..32).map(|at| format!("zone{at}/a.ts")).collect();
    let mut files: Vec<&str> = many.iter().map(String::as_str).collect();
    files.extend([
        "zone31/b.ts",
        "src/pay/till.ts",
        "api/v1/in.ts",
        "api/v1/out.ts",
    ]);
    let change = shop.change(&files);
    let scope = ["src/pay/", "lib/", "api/", "lib/names.ts"];
    shop.merged(
        1,
        &Merged {
            scope: &scope,
            change: &change,
            days: 1,
            uids: &[],
        },
    );
    let told = shop.outside();
    let ticket = &told["standing"]["tickets"][0];
    assert_eq!(
        ticket["meantFor"],
        json!([folder("src/pay"), folder("lib"), folder("api")])
    );
    let went = ticket["wentTo"].as_array().unwrap();
    assert_eq!((went.len(), &ticket["placesOutside"]), (20, &json!(22)));
    let place = |at: usize| (&went[at]["place"]["folder"], &went[at]["files"]);
    assert_eq!(place(0), (&json!("zone31"), &json!(2)));
    assert_eq!(place(1), (&json!("zone10"), &json!(1)));
}

#[test]
fn a_ticket_shown_alone_tells_a_package_once_and_never_a_folder_its_scope_lies_in() {
    let shop = Shop::with_background();
    shop.maps(&[]);
    let files = [
        "code/crates/ties/src/read.rs",
        "code/crates/ties/build/make.rs",
        "code/crates/ties/own.toml",
        "code/crates/till/src/pay/a.rs",
        "code/crates/till/src/coins/a.rs",
        "code/crates/till/src/mail/a.rs",
    ];
    let change = shop.change(&files);
    let scope = ["code/crates/till/src/pay/"];
    shop.merged(
        1,
        &Merged {
            scope: &scope,
            change: &change,
            days: 1,
            uids: &[],
        },
    );
    let told = shop.outside();
    let went = |place: &str, is_outside: bool, files: usize| json!({ "place": folder(place), "isOutside": is_outside, "files": files });
    assert_eq!(
        told["standing"]["tickets"][0]["wentTo"],
        json!([
            went("code/crates/ties", true, 3),
            went("code/crates/till/src/coins", true, 1),
            went("code/crates/till/src/mail", true, 1),
            went("code/crates/till/src/pay", false, 1),
        ])
    );
}

#[test]
fn no_line_leads_to_the_top_or_to_a_folder_its_own_part_lies_in() {
    let shop = Shop::with_background();
    planted(&shop, "src/pay/", &[]);
    shop.maps(&[
        ("capabilities/lib", "path: lib/names.ts"),
        ("capabilities/till", "path: code/till/a.ts"),
    ]);
    // Eight tickets leave, each for a folder of its own: only the one above all of those gathers them.
    let leave = |scope: &str, own: &str, beside: &str| {
        for number in 1..=10 {
            let (scope, file) = match number {
                1..=8 => (scope, format!("{beside}zone{number}/a.ts")),
                _ => ("lib/", "lib/names.ts".to_string()),
            };
            let change = shop.change(&[&file, own]);
            let merged = Merged {
                scope: &[scope],
                change: &change,
                days: 1,
                uids: &[],
            };
            shop.merged(number, &merged);
        }
    };
    leave("code/desk/", "code/desk/a.ts", "code/");
    assert_eq!(shop.outside()["standing"]["kind"], "no-line");
    let eight = shop.of_line(&folder("code/desk"), &folder("code"), 0);
    assert_eq!(eight["changed"], 8);
    leave("capabilities/till", "code/till/a.ts", "");
    assert_eq!(shop.outside()["standing"]["kind"], "no-line");
    let eight = shop.of_line(&concept("capabilities/till"), &folder(""), 0);
    assert_eq!(eight["changed"], 8);
}

#[test]
fn a_merge_that_only_this_question_saw_moves_the_stamp_and_counts_from_then_on() {
    let shop = Shop::with_background();
    shop.maps(&[]);
    shop.worktree("pay");
    let number = shop.begin("pay", &["src/pay/"]);
    shop.commit("pay", "api/webhooks/in.ts", "one");
    shop.look();
    shop.git("shop", &["merge", "-q", "--no-ff", "-m", "merge", "pay"]);
    let stamp = || shop.told::<TicketsStamp>(json!({}))["stamp"].take();
    let before = stamp();
    assert_eq!(shop.ticket(number).landed, None);
    shop.outside();
    let until = Instant::now() + Duration::from_secs(10);
    while stamp() == before && Instant::now() < until {
        std::thread::sleep(Duration::from_millis(10));
    }
    let told = shop.outside();
    assert_eq!(told["basis"]["merged"], 1, "{told}");
    let ticket = &told["standing"]["tickets"][0];
    assert_eq!(ticket["wentTo"][0]["place"], folder("api/webhooks"));
}

#[test]
fn a_map_that_moved_on_and_a_folder_that_is_not_granted_are_told() {
    let shop = Shop::with_background();
    planted(&shop, "src/pay/", &[]);
    let moved = json!({ "openId": 1, "revision": 4, "look": 0 });
    assert_eq!(shop.outside_on(&moved), json!({ "kind": "map-moved" }));
    let told = shop.told_of::<TicketsOutsideScope>("not-granted", json!({}));
    assert_eq!(told, json!({ "kind": "unread", "why": "not-granted" }));
}

#[test]
fn a_change_git_cannot_compare_is_told_as_not_readable_beside_the_figures() {
    let shop = Shop::with_background();
    planted(&shop, "src/pay/", &[]);
    let broken = shop.change(&["lib/names.ts"]);
    let tree = shop.git("shop", &["rev-parse", "HEAD:lib"]);
    let (folder, name) = tree.split_at(2);
    let objects = shop.at("shop/.git/objects");
    std::fs::remove_file(objects.join(folder).join(name)).unwrap();
    shop.merged(
        41,
        &Merged {
            scope: &["lib/"],
            change: &broken,
            days: 1,
            uids: &[],
        },
    );
    let told = shop.outside();
    assert_eq!(told["basis"]["compared"], 40);
    assert_eq!(told["basis"]["notReadable"], 1);
    assert_eq!(lines(&told).as_array().unwrap().len(), 1);
}

#[test]
fn a_ticket_none_of_whose_places_could_be_kept_has_no_scope_and_left_none() {
    let shop = Shop::with_background();
    let left = shop.change(&["src/pay/till.ts", "api/webhooks/in.ts"]);
    for number in 1..=8 {
        let merged = Merged {
            scope: &["./C:/x"],
            change: &left,
            days: 1,
            uids: &[],
        };
        shop.merged(number, &merged);
    }
    let told = shop.outside();
    assert_eq!(told["basis"]["withoutScope"], 8);
    assert_eq!(told["basis"]["compared"], 0);
    assert_eq!(told["standing"]["kind"], "too-many-without-scope");
}

/// Ten tickets for `scope`, each of which changed `files` alone, and sixty elsewhere.
fn ten_for(shop: &Shop, scope: &str, files: &[&str]) {
    let (change, elsewhere) = (shop.change(files), shop.change(&["lib/names.ts"]));
    for number in 1..=70 {
        let (scope, change) = match number {
            1..=10 => (scope, &change),
            _ => ("lib/", &elsewhere),
        };
        let merged = Merged {
            scope: &[scope],
            change,
            days: 1,
            uids: &[],
        };
        shop.merged(number, &merged);
    }
}

fn moves(shop: &Shop, from: &str, to: &str) {
    let folder = shop.at("shop").join(to);
    std::fs::create_dir_all(folder.parent().unwrap()).unwrap();
    shop.git("shop", &["mv", from, to]);
}

#[test]
fn a_module_that_moved_since_makes_no_line_to_where_it_was() {
    let shop = Shop::with_background();
    ten_for(&shop, "capabilities/pay", &["src/pay/till.ts"]);
    shop.maps(&[("capabilities/pay", CITES_PAY)]);
    let told = shop.outside();
    assert_eq!(told["standing"], json!({ "kind": "no-line" }));
    moves(&shop, "src/pay/till.ts", "src/billing/till.ts");
    let pay = ("capabilities/pay", "path: src/billing/till.ts");
    // Another one that has the folder now has not the file that was there.
    let other = ("capabilities/other", "path: src/pay/other.ts");
    shop.write("shop", "src/pay/other.ts", "");
    for map in [&[pay][..], &[pay, other]] {
        shop.maps(map);
        let told = shop.outside();
        assert_eq!(told["standing"], json!({ "kind": "no-line" }), "{told}");
        let part = json!({ "place": concept("capabilities/pay"), "tickets": 10, "lines": 0, "isJudged": false });
        assert_eq!(told["parts"][1], part);
        for to in [folder("src/pay"), concept("capabilities/other")] {
            let line = shop.of_line(&concept("capabilities/pay"), &to, 0);
            assert_eq!((&line["changed"], &line["of"]), (&json!(0), &json!(10)));
        }
    }
}

#[test]
fn a_file_that_is_there_no_more_is_outside_no_folder_either_unless_a_concept_cites_it() {
    let shop = Shop::with_background();
    planted(&shop, "src/pay/", &[]);
    moves(&shop, "api/webhooks/in.ts", "api/hooks/in.ts");
    shop.maps(&[]);
    assert_eq!(shop.outside()["standing"], json!({ "kind": "no-line" }));
    shop.maps(&[("capabilities/hooks", "path: api/webhooks/in.ts")]);
    let hooks = concept("capabilities/hooks");
    assert_eq!(
        lines(&shop.outside()),
        &json!([line(&folder("src/pay"), &hooks, 6, 10)])
    );
}

#[test]
fn a_ticket_shown_alone_says_of_how_many_files_nobody_can_tell() {
    let shop = Shop::with_background();
    let change = shop.change(&["src/pay/till.ts", "api/in.ts", "lib/out.ts"]);
    let merged = Merged {
        scope: &["src/pay/"],
        change: &change,
        days: 1,
        uids: &[],
    };
    shop.merged(1, &merged);
    moves(&shop, "lib/out.ts", "web/out.ts");
    let ticket = &shop.outside_on(&Value::Null)["standing"]["tickets"][0];
    let went = json!([
        { "place": folder("api"), "isOutside": true, "files": 1 },
        { "place": folder("src/pay"), "isOutside": false, "files": 1 },
    ]);
    assert_eq!(ticket["wentTo"], went);
    assert_eq!(
        (&ticket["placesOutside"], &ticket["filesUntold"]),
        (&json!(1), &json!(1))
    );
}

#[test]
fn a_folder_with_a_dot_in_its_name_is_a_folder_without_a_slash_too() {
    let shop = Shop::with_background();
    for scope in ["src/Shop.Pay", ".github"] {
        ten_for(&shop, scope, &[&format!("{scope}/till.ts")]);
        let told = shop.outside();
        assert_eq!(told["parts"][1]["place"], folder(scope), "{told}");
    }
    // A file is one still, and has the place of its folder.
    ten_for(&shop, "src/Shop.Pay/till.ts", &["src/Shop.Pay/till.ts"]);
    assert_eq!(shop.outside()["parts"][1]["place"], folder("src/Shop.Pay"));
}

#[test]
fn another_place_of_a_scope_does_not_hide_that_its_concept_moved() {
    let shop = Shop::with_background();
    let both = shop.change(&["src/pay/till.ts", "web/a.ts"]);
    let lib = shop.change(&["lib/names.ts"]);
    for number in 1..=70 {
        let (scope, change) = match number {
            1..=10 => (&["capabilities/pay", "web/"][..], &both),
            _ => (&["lib/"][..], &lib),
        };
        let merged = Merged {
            scope,
            change,
            days: 1,
            uids: &[],
        };
        shop.merged(number, &merged);
    }
    shop.change(&["src/billing/till.ts"]);
    shop.maps(&[("capabilities/pay", "path: src/billing/till.ts")]);
    assert_eq!(shop.outside()["standing"], json!({ "kind": "no-line" }));
}

/// The map of today over a change that was made on another one.
#[test]
fn a_map_that_changed_since_makes_no_line_of_an_old_change() {
    let pay = |path: &str| ("capabilities/pay", format!("path: {path}"));
    let refunds = |path: &str| ("capabilities/refunds", format!("path: {path}"));
    let till = "src/pay/till.ts";
    let after = |scope: &str, files: &[&str], now: &[(&str, String)]| {
        let shop = Shop::with_background();
        ten_for(&shop, scope, files);
        let now: Vec<(&str, &str)> = now.iter().map(|(slug, more)| (*slug, &**more)).collect();
        shop.maps(&now);
        shop.outside()["standing"]["kind"].take()
    };
    let for_pay = |files: &[&str], now: &[(&str, String)]| after("capabilities/pay", files, now);
    let ways = [
        ("deleted", for_pay(&[till], &[])),
        ("gained a path", for_pay(&[till], &[pay("src/pay/")])),
        ("lost its path", for_pay(&[till], &[pay("src/other/a.ts")])),
        (
            "split within its folder",
            for_pay(&[till], &[pay("src/pay/a.ts"), refunds(till)]),
        ),
        (
            "split away",
            for_pay(&[till], &[pay("src/other/a.ts"), refunds(till)]),
        ),
        (
            "its folder became a concept",
            after("src/pay/", &[till], &[refunds(till)]),
        ),
    ];
    for (how, standing) in ways {
        assert_eq!(standing, "no-line", "{how}");
    }
    // What it still has says where the ticket was meant to be, and the rest is told by the map of today.
    let both = for_pay(
        &[till, "src/refunds/a.ts"],
        &[pay(till), refunds("src/refunds/a.ts")],
    );
    assert_eq!(both, "lines");
}

#[test]
fn a_file_whose_name_changed_its_case_is_not_the_one_it_was() {
    let shop = Shop::with_background();
    ten_for(&shop, "src/pay/", &["src/pay/till.ts", "src/Refunds/a.ts"]);
    let to = json!([line(&folder("src/pay"), &folder("src/Refunds"), 10, 10)]);
    assert_eq!(lines(&shop.outside_on(&Value::Null)), &to);
    let id = shop.git("shop", &["rev-parse", "HEAD~1:src/Refunds/a.ts"]);
    shop.git(
        "shop",
        &["update-index", "--force-remove", "src/Refunds/a.ts"],
    );
    let entry = format!("100644,{id},src/refunds/a.ts");
    shop.git("shop", &["update-index", "--add", "--cacheinfo", &entry]);
    let told = shop.outside_on(&Value::Null);
    assert_eq!(told["standing"], json!({ "kind": "no-line" }));
}

#[test]
fn a_few_tickets_with_many_places_give_a_hundred_weaker_lines_and_the_count_of_the_rest() {
    let shop = Shop::with_background();
    let scope: Vec<String> = (0..40).map(|at| format!("app/m{at}/")).collect();
    let files: Vec<String> = (0..30).map(|at| format!("lib/n{at}/a.ts")).collect();
    let (scope, files): (Vec<&str>, Vec<&str>) = (
        scope.iter().map(String::as_str).collect(),
        files.iter().map(String::as_str).collect(),
    );
    let (change, elsewhere) = (shop.change(&files), shop.change(&["web/a.ts"]));
    let plant = |numbers: std::ops::RangeInclusive<usize>, scope: &[&str], change: &Change| {
        for number in numbers {
            let merged = Merged {
                scope,
                change,
                days: 1,
                uids: &[],
            };
            shop.merged(number, &merged);
        }
    };
    plant(1..=8, &scope, &change);
    plant(9..=60, &["web/"], &elsewhere);
    let told = shop.outside();
    let standing = &told["standing"];
    let count = |of: &str| standing[of].as_array().unwrap().len();
    assert_eq!((count("lines"), count("weaker")), (5, 100));
    assert_eq!(standing["beyond"], 40 * 30 - 105);
    // What a part says is of the lines that are there to see.
    let parts = told["parts"].as_array().unwrap().iter();
    let of_parts: u64 = parts.map(|part| part["lines"].as_u64().unwrap()).sum();
    assert_eq!(of_parts, 2 * 105);
    // One of whose lines some were cut is not said to have no other.
    let parts = told["parts"].as_array().unwrap().iter();
    let cut = parts.filter(|part| part["isJudged"] == false && part["tickets"] == 8);
    assert!(cut.count() >= 37, "{told}");
    // The weakest of all has a ticket, and is told of besides.
    let settler = shop.file_of_ticket(9);
    let text = std::fs::read_to_string(&settler).unwrap();
    let mends = "mends:\n  - app/m9/\n  - lib/n9/\n---\n# Work";
    std::fs::write(settler, text.replacen("---\n# Work", mends, 1)).unwrap();
    let standing = shop.outside()["standing"].take();
    let weaker = standing["weaker"].as_array().unwrap();
    assert_eq!(weaker.len(), 101);
    assert_eq!(weaker[100]["work"]["ticket"], "T-9");
    assert_eq!(standing["beyond"], 40 * 30 - 106);
    // One place more, and nobody meant it as a scope.
    let more: Vec<&str> = scope.iter().copied().chain(["app/more/"]).collect();
    plant(61..=61, &more, &change);
    assert_eq!(shop.outside()["basis"]["withoutScope"], 1);
}

#[test]
fn a_ticket_one_of_whose_places_cannot_be_read_is_without_a_scope() {
    let shop = Shop::with_background();
    planted(&shop, "src/pay/", &[]);
    for number in 1..=10 {
        let number = work_tickets::TicketNumber::new(number).unwrap();
        shop.edit(number, |text| {
            text.replace("src/pay/", "src/pay/\n  - ../beside")
        });
    }
    let told = shop.outside();
    assert_eq!(told["basis"]["withoutScope"], 10, "{told}");
}

#[test]
fn a_part_is_judged_once_enough_of_its_tickets_can_be_told() {
    let shop = Shop::with_background();
    let (told, untold) = (
        shop.change(&["src/pay/till.ts"]),
        shop.change(&["src/old/a.ts"]),
    );
    shop.maps(&[("capabilities/pay", CITES_PAY)]);
    let one = |number, change| {
        let merged = Merged {
            scope: &["capabilities/pay"],
            change,
            days: 1,
            uids: &[],
        };
        shop.merged(number, &merged);
    };
    let is_judged = || shop.outside()["parts"][0]["isJudged"].take();
    (1..=9).for_each(|number| one(number, &untold));
    (10..=16).for_each(|number| one(number, &told));
    assert_eq!(is_judged(), false);
    one(17, &told);
    assert_eq!(is_judged(), true);
}
