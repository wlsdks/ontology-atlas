//! What a line says of the ticket a person had written for it.

use atlas_contract::Moment;
use serde_json::{Value, json};
use work_tickets::TicketNumber;

use super::super::planted_tests::{Merged, PAY, concept, folder, planted};
use crate::compositions::tickets::operations::TicketOpen;
use crate::compositions::tickets::reads::now_ms;
use crate::compositions::tickets::shop_tests::{Background, Shop, held_map};

const DAY: i64 = 24 * 60 * 60 * 1000;
const TO_HOOKS: &str = "  - src/pay/\n  - api/webhooks/\n";
/// The ticket that settles a line, among the forty of [`planted`].
const SETTLER: usize = 50;

fn days_ago(days: i64) -> String {
    let at = Moment::at_epoch_ms(now_ms() - days * DAY).unwrap();
    serde_json::to_value(at)
        .unwrap()
        .as_str()
        .unwrap()
        .to_string()
}

fn edit(shop: &Shop, number: usize, edit: impl FnOnce(String) -> String) {
    let file = shop.file_of_ticket(number);
    let text = std::fs::read_to_string(&file).unwrap();
    std::fs::write(file, edit(text)).unwrap();
}

/// Ticket [`SETTLER`], in main since `days`, settles the line between `ends`.
fn settled(shop: &Shop, ends: &str, uids: &str, days: i64) {
    let change = shop.change(&["src/till/a.ts"]);
    let merged = Merged {
        scope: &["src/till/"],
        change: &change,
        days,
        uids: &[],
    };
    shop.merged(SETTLER, &merged);
    let keys = format!("mends:\n{ends}{uids}---\n# Work");
    edit(shop, SETTLER, |text| text.replacen("---\n# Work", &keys, 1));
}

/// `count` tickets for `src/pay/` from `first` on, begun and merged so many days ago, the first `left` of
/// which changed `api/webhooks/` too.
fn since(shop: &Shop, first: usize, count: usize, left: usize, began: i64, landed: i64) {
    let leaves = shop.change(&["src/pay/till.ts", "api/webhooks/in.ts"]);
    let stays = shop.change(&["src/pay/till.ts"]);
    for at in 0..count {
        let merged = Merged {
            scope: &["src/pay/"],
            change: if at < left { &leaves } else { &stays },
            days: landed,
            uids: &[],
        };
        shop.merged(first + at, &merged);
        let began = format!("began: {}", days_ago(began));
        edit(shop, first + at, |text| {
            text.replacen("began: 2025-12-29T14:57:44Z", &began, 1)
        });
    }
}

fn lines(told: &Value) -> Vec<Value> {
    let standing = &told["standing"];
    let of = |key: &str| standing[key].as_array().cloned().unwrap_or_default();
    [of("lines"), of("weaker")].concat()
}

/// The one line, with its counts and what became of it.
fn only(told: &Value) -> (Value, Value, Value) {
    let lines = lines(told);
    assert_eq!(lines.len(), 1, "{told}");
    let line = lines[0].clone();
    (
        line["changed"].clone(),
        line["of"].clone(),
        line["work"].clone(),
    )
}

fn since_told(changed: usize, of: usize, may_write: bool) -> Value {
    let barred = match (may_write, of) {
        (true, _) => Value::Null,
        (false, ..8) => json!("too-few-since"),
        (false, _) => json!("calmer"),
    };
    json!({ "kind": "since", "ticket": "T-50", "changed": changed, "of": of, "untold": 0, "barred": barred })
}

fn press(shop: &Shop, from: &Value, to: &Value) -> Result<Value, &'static str> {
    let line = json!({ "from": from, "to": to, "map": held_map() });
    shop.press(
        "ticket_write",
        json!({ "asked": "say what it needs", "from": [], "line": line }),
    )
}

#[test]
fn only_tickets_begun_after_it_landed_count_and_the_line_stays_under_every_limit() {
    let shop = Shop::with_background();
    planted(&shop, "src/pay/", &[]);
    shop.maps(&[]);
    settled(&shop, TO_HOOKS, "", 10);
    assert_eq!(only(&shop.outside()).2, since_told(0, 0, false));
    // Begun before it landed and merged after.
    since(&shop, 60, 3, 3, 11, 2);
    assert_eq!(only(&shop.outside()).2, since_told(0, 0, false));
    since(&shop, 70, 7, 1, 5, 1);
    // Nine of the first ten are older than all that counts by then.
    for number in 1..=9 {
        edit(&shop, number, |text| {
            let landed = text.lines().find(|line| line.starts_with("landed_at:"));
            let landed = landed.unwrap().to_string();
            text.replace(&landed, &format!("landed_at: {}", days_ago(91)))
        });
    }
    let (changed, of, work) = only(&shop.outside());
    assert_eq!((changed, of), (json!(4), json!(11)));
    assert_eq!(work, since_told(1, 7, false));
    for number in 60..=62 {
        std::fs::remove_file(shop.file_of_ticket(number)).unwrap();
    }
    let (changed, of, work) = only(&shop.outside());
    assert_eq!((changed, of), (json!(1), json!(8)), "far under a third");
    assert_eq!(work, since_told(1, 7, false));
    settled(&shop, TO_HOOKS, "", 91);
    assert_eq!(lines(&shop.outside()), [] as [Value; 0]);
}

#[test]
fn eight_since_and_fewer_than_a_third_make_it_calmer_and_a_third_brings_the_act_back() {
    let shop = Shop::with_background();
    planted(&shop, "src/pay/", &[]);
    shop.maps(&[]);
    settled(&shop, TO_HOOKS, "", 89);
    since(&shop, 60, 8, 2, 5, 1);
    let told = shop.outside();
    assert_eq!(told["standing"]["kind"], "no-line", "{told}");
    let calmer = told["calmer"].as_array().unwrap();
    assert_eq!(calmer.len(), 1);
    assert_eq!(
        (&calmer[0]["to"], &calmer[0]["work"]),
        (&folder("api/webhooks"), &since_told(2, 8, false))
    );
    let (pay, hooks) = (folder("src/pay"), folder("api/webhooks"));
    assert_eq!(press(&shop, &pay, &hooks), Err("ticket-not-there"));

    since(&shop, 60, 9, 3, 5, 1);
    let told = shop.outside();
    assert_eq!(told["calmer"], json!([]));
    assert_eq!(only(&told).2, since_told(3, 9, true));
    let written = press(&shop, &pay, &hooks).unwrap();
    assert_eq!(written["did"]["number"], "T-69");
    let work = only(&shop.outside()).2;
    assert_eq!(
        (&work["kind"], &work["row"]["number"]),
        (&json!("on-it"), &json!("T-69"))
    );
}

#[test]
fn a_renamed_concept_and_a_folder_that_became_one_keep_the_since() {
    let shop = Shop::with_background();
    planted(
        &shop,
        "capabilities/pay",
        &[&format!("capabilities/pay {PAY}")],
    );
    let ends = "  - capabilities/pay\n  - api/webhooks/\n";
    let uids = format!("concept_uids:\n  - capabilities/pay {PAY} mends\n");
    settled(&shop, ends, &uids, 10);
    let pay = format!("path: src/pay/till.ts\nuid: {PAY}");
    shop.maps(&[("capabilities/pay", &pay)]);
    since(&shop, 60, 2, 1, 5, 1);
    for number in 60..=61 {
        edit(&shop, number, |text| {
            text.replace("  - src/pay/\n", "  - capabilities/pay\n")
        });
    }
    assert_eq!(
        only(&shop.outside()),
        (json!(7), json!(12), since_told(1, 2, false))
    );

    let hooks = ("capabilities/hooks", "path: api/webhooks");
    let other = "path: src/till/a.ts\nuid: 21890f3e-7b5d-4c0a-8f14-123456789abc";
    shop.maps(&[("capabilities/checkout", &pay), hooks]);
    // Those begun since name it by the name it has by then.
    for number in 60..=61 {
        edit(&shop, number, |text| {
            text.replace("capabilities/pay", "capabilities/checkout")
        });
    }
    let told = shop.outside();
    assert_eq!(only(&told), (json!(7), json!(12), since_told(1, 2, false)));
    let line = &lines(&told)[0];
    let (checkout, hooks_now) = (
        concept("capabilities/checkout"),
        concept("capabilities/hooks"),
    );
    assert_eq!((&line["from"], &line["to"]), (&checkout, &hooks_now));
    let opened = shop.told::<TicketOpen>(json!({ "number": "T-50", "map": held_map() }));
    let settles = json!({ "from": checkout, "to": hooks_now, "seenIn": [] });
    assert_eq!(opened["ticket"]["settles"], settles);

    // Another concept has the name, and the one that was meant is gone: nothing is told of that.
    shop.maps(&[("capabilities/pay", other), hooks]);
    assert_eq!(lines(&shop.outside()), [] as [Value; 0]);
    let opened = shop.told::<TicketOpen>(json!({ "number": "T-50", "map": held_map() }));
    assert_eq!(opened["ticket"]["settles"], json!(null));
}

#[test]
fn one_press_writes_one_ticket_and_the_line_names_it_until_it_is_gone() {
    let shop = Shop::with_background();
    planted(
        &shop,
        "capabilities/pay",
        &[&format!("capabilities/pay {PAY}")],
    );
    shop.maps(&[(
        "capabilities/pay",
        &format!("path: src/pay/till.ts\nuid: {PAY}"),
    )]);
    let (pay, hooks) = (concept("capabilities/pay"), folder("api/webhooks"));
    let nobody = json!({ "kind": "none" });
    assert_eq!(only(&shop.outside()).2, nobody);
    assert_eq!(press(&shop, &hooks, &pay), Err("ticket-not-there"));
    assert_eq!(
        press(&shop, &pay, &concept("capabilities/no")),
        Err("ticket-not-there")
    );

    let written = press(&shop, &pay, &hooks).unwrap();
    assert_eq!(
        written["did"],
        json!({ "number": "T-41", "notSettled": [] })
    );
    let text = shop.text(TicketNumber::new(41).unwrap());
    let keys = format!(
        "mends:\n  - capabilities/pay\n  - api/webhooks/\nseen_in:\n  - T-6\n  - T-5\n  - T-4\n  - T-3\n\
         \x20 - T-2\n  - T-1\nconcept_uids:\n  - capabilities/pay {PAY} mends\n---\n"
    );
    assert!(text.contains(&keys), "{text}");
    let work = only(&shop.outside()).2;
    assert_eq!(
        (&work["kind"], &work["row"]["state"]),
        (&json!("on-it"), &json!("not-taken"))
    );
    assert_eq!(press(&shop, &pay, &hooks), Err("ticket-has-one"));

    let gone = "began: 2025-12-29T14:57:44Z\nbranch: feat/none\nfolder: /none\nstart: ";
    let start = shop.git("shop", &["rev-parse", "HEAD"]);
    edit(&shop, 41, |text| {
        text.replacen("asked_is:", &format!("{gone}{start}\nasked_is:"), 1)
    });
    assert_eq!(only(&shop.outside()).2, nobody);
    std::fs::remove_file(shop.file_of_ticket(41)).unwrap();
    assert_eq!(only(&shop.outside()).2, nobody);
    assert!(press(&shop, &pay, &hooks).unwrap()["did"].is_object());
}

#[test]
fn a_folder_whose_name_hides_a_character_gets_no_ticket_and_the_press_says_why() {
    let shop = Shop::with_background();
    planted(&shop, "src/pay/", &[]);
    shop.maps(&[]);
    let hidden = "api/\u{202e}skoohbew";
    let change = shop.change(&["src/pay/till.ts", &format!("{hidden}/in.ts")]);
    for number in 60..70 {
        let merged = Merged {
            scope: &["src/pay/"],
            change: &change,
            days: 1,
            uids: &[],
        };
        shop.merged(number, &merged);
    }
    let told = shop.outside();
    let to: Vec<Value> = lines(&told).iter().map(|it| it["to"].clone()).collect();
    assert!(to.contains(&folder(hidden)), "{told}");
    let pressed = press(&shop, &folder("src/pay"), &folder(hidden));
    assert_eq!(pressed, Err("ticket-not-nameable"));
    let work = work_of(&shop, &folder(hidden));
    assert_eq!(work, json!({ "kind": "barred", "why": "not-nameable" }));
}

/// What became of the line from `src/pay/` to `to`.
fn work_of(shop: &Shop, to: &Value) -> Value {
    let told = shop.outside();
    let line = lines(&told).into_iter().find(|line| line["to"] == *to);
    line.unwrap_or_else(|| panic!("{to}: {told}"))["work"].take()
}

#[test]
fn a_concept_whose_name_reads_as_a_folder_or_a_file_gets_no_ticket() {
    for slug in ["auth/login", "login", "capabilities/next.js"] {
        let shop = Shop::with_background();
        planted(&shop, "src/pay/", &[]);
        shop.maps(&[(slug, "path: api/webhooks/in.ts")]);
        let work = work_of(&shop, &concept(slug));
        assert_eq!(
            work,
            json!({ "kind": "barred", "why": "not-nameable" }),
            "{slug}"
        );
        let pressed = press(&shop, &folder("src/pay"), &concept(slug));
        assert_eq!(pressed, Err("ticket-not-nameable"), "{slug}");
    }
}

#[test]
fn a_folder_with_a_file_of_its_own_that_a_concept_has_keeps_its_ticket() {
    let shop = Shop::with_background();
    planted(&shop, "src/pay/", &[]);
    let changes = ["server/a/in.ts", "server/b/in.ts"];
    let changes = changes.map(|file| shop.change(&["src/pay/till.ts", file]));
    for number in 60..68 {
        let merged = Merged {
            scope: &["src/pay/"],
            change: &changes[number % 2],
            days: 1,
            uids: &[],
        };
        shop.merged(number, &merged);
    }
    shop.maps(&[("capabilities/gate", "path: server/server-gate.ts")]);
    let (pay, server) = (folder("src/pay"), folder("server"));
    assert_eq!(work_of(&shop, &server), json!({ "kind": "none" }));
    let written = press(&shop, &pay, &server).unwrap();
    assert_eq!(written["did"]["number"], "T-68");
    assert_eq!(work_of(&shop, &server)["kind"], "on-it");
    std::fs::remove_file(shop.file_of_ticket(63)).unwrap();
    let opened = shop.told::<TicketOpen>(json!({ "number": "T-68", "map": held_map() }));
    let seen_in = (60..68).rev().map(|of| (format!("T-{of}"), of != 63));
    let named = |(number, is_there)| json!({ "number": number, "isThere": is_there });
    let seen_in: Vec<Value> = seen_in.map(named).collect();
    let settles = json!({ "from": pay, "to": server, "seenIn": seen_in });
    assert_eq!(opened["ticket"]["settles"], settles);
    assert_eq!(press(&shop, &pay, &server), Err("ticket-has-one"));
}

#[test]
fn a_folder_whose_name_is_kept_in_letters_taken_apart_has_its_ticket() {
    let shop = Shop::with_background();
    planted(&shop, "src/pay/", &[]);
    shop.maps(&[]);
    shop.git("shop", &["config", "core.precomposeunicode", "false"]);
    // Two letters that Unicode also has as one, U+AC00.
    let hangul = "api/\u{1100}\u{1161}";
    let change = shop.change(&["src/pay/till.ts", &format!("{hangul}/in.ts")]);
    for number in 60..70 {
        let merged = Merged {
            scope: &["src/pay/"],
            change: &change,
            days: 1,
            uids: &[],
        };
        shop.merged(number, &merged);
    }
    let (pay, to) = (folder("src/pay"), folder("api/가"));
    assert_eq!(work_of(&shop, &to), json!({ "kind": "none" }));
    assert!(press(&shop, &pay, &to).is_ok());
    assert_eq!(work_of(&shop, &to)["kind"], "on-it");
    assert_eq!(press(&shop, &pay, &to), Err("ticket-has-one"));
}

#[test]
fn without_a_map_nothing_is_offered_while_a_ticket_for_a_concept_stands() {
    let shop = Shop::with_background();
    planted(&shop, "src/pay/", &[]);
    shop.maps(&[("capabilities/hooks", "path: api/webhooks")]);
    let hooks = concept("capabilities/hooks");
    assert!(press(&shop, &folder("src/pay"), &hooks).is_ok());
    let work = || only(&shop.outside_on(&Value::Null)).2;
    let (pay, webhooks) = (folder("src/pay"), folder("api/webhooks"));
    let ask = || {
        let line = json!({ "from": pay, "to": webhooks, "map": null });
        let asked = json!({ "asked": "say what it needs", "from": [], "line": line });
        shop.press("ticket_write", asked)
    };
    assert_eq!(work(), json!({ "kind": "barred", "why": "needs-map" }));
    assert_eq!(ask(), Err("ticket-needs-map"));
    std::fs::remove_file(shop.file_of_ticket(41)).unwrap();
    assert_eq!(work(), json!({ "kind": "none" }));
    assert!(ask().is_ok());
}

#[test]
fn a_change_is_seen_taken_back_whatever_a_search_of_the_person_looks_like() {
    for revert in [
        &["revert", "--no-edit"][..],
        &["revert", "--no-edit", "--reference"],
    ] {
        let shop = Shop::with_background();
        planted(&shop, "src/pay/", &[]);
        shop.maps(&[]);
        settled(&shop, TO_HOOKS, "", 10);
        shop.git("shop", &["config", "grep.patternType", "fixed"]);
        shop.git("shop", &[revert, &["HEAD"]].concat());
        assert_eq!(only(&shop.outside()).2, json!({ "kind": "none" }));
    }
}

/// As GitHub names a pull request where it does not name the commit.
#[test]
fn a_change_is_seen_taken_back_by_the_number_of_its_pull_request() {
    const SQUASHED: &str = "Read the hooks (#12)";
    const MERGED: &str = "Merge pull request #12 from shop/hooks";
    let is_back = json!({ "kind": "none" });
    let stands = since_told(0, 0, false);
    let cases = [
        (SQUASHED, "Revert \"Read the hooks (#12)\"", &is_back),
        (SQUASHED, "Revert \"Read the hooks (#12)\" (#13)", &is_back),
        (
            SQUASHED,
            "Revert \"Read the hooks\" (#13)\n\nReverts shop/till#12",
            &is_back,
        ),
        (MERGED, "Take the hooks out\n\nReverts #12.", &is_back),
        (SQUASHED, "Revert \"Read the hooks (#120)\" (#12)", &stands),
        (SQUASHED, "Revert \"Read the hooks\" (#13)", &stands),
        (SQUASHED, "Go on after the revert of #12", &stands),
        (SQUASHED, "Reverts half of shop/till#12", &stands),
        (
            "Read the hooks for #12",
            "Revert \"Read the hooks (#12)\"",
            &stands,
        ),
    ];
    for (landed, revert, becomes) in cases {
        let shop = Shop::with_background();
        planted(&shop, "src/pay/", &[]);
        shop.maps(&[]);
        let commits = |message: &str| {
            shop.git("shop", &["commit", "-q", "--allow-empty", "-m", message]);
            shop.git("shop", &["rev-parse", "HEAD"])
        };
        settled(&shop, TO_HOOKS, "", 10);
        let was = shop.git("shop", &["rev-parse", "HEAD"]);
        let is = commits(landed);
        edit(&shop, SETTLER, |text| text.replace(&was, &is));
        assert_eq!(only(&shop.outside()).2, stands, "{landed}");
        commits(revert);
        assert_eq!(only(&shop.outside()).2, *becomes, "{landed}: {revert}");
        if *becomes == is_back && revert.ends_with("(#13)") {
            commits("Revert \"Revert it (#13)\" (#14)");
            assert_eq!(
                only(&shop.outside()).2,
                stands,
                "{revert}, taken back itself"
            );
        }
    }
}

#[test]
fn an_opened_ticket_says_that_its_line_is_still_read() {
    let shop = Shop::with_background();
    planted(&shop, "src/pay/", &[]);
    shop.maps(&[]);
    settled(&shop, TO_HOOKS, "", 10);
    shop.plays(|played| played.background = Background::Holds(Vec::new()));
    let ask = || {
        let asked = json!({ "number": "T-50", "map": held_map() });
        let ticket = shop.told::<TicketOpen>(asked)["ticket"].take();
        (
            ticket["settles"]["from"].clone(),
            ticket["isLineAwaited"].clone(),
        )
    };
    assert_eq!(ask(), (Value::Null, json!(true)));
    shop.does_what_is_held();
    assert_eq!(ask(), (folder("src/pay"), json!(false)));
}

#[test]
fn a_ticket_whose_worktree_stood_before_the_settled_work_is_not_since() {
    let shop = Shop::with_background();
    planted(&shop, "src/pay/", &[]);
    shop.maps(&[]);
    settled(&shop, TO_HOOKS, "", 10);
    since(&shop, 60, 8, 3, 5, 1);
    let tree = shop.git("shop", &["rev-parse", "HEAD^{tree}"]);
    let made_at = crate::compositions::tickets::reads::now_ms() / 1000;
    let stood_before = |days: i64| {
        let by = format!("A <a@example.com> {} +0000", made_at - days * 24 * 60 * 60);
        let commit = format!(
            "tree {}\nauthor {by}\ncommitter {by}\n\nwork\n",
            tree.trim()
        );
        shop.write("shop", "../commit", &commit);
        let write = ["hash-object", "-t", "commit", "-w", "../commit"];
        let start = format!("start: {}\nbase: ", shop.git("shop", &write).trim());
        for number in 60..68 {
            edit(&shop, number, |text| {
                let lines = text.split_inclusive('\n');
                let text: String = lines.filter(|line| !line.starts_with("start: ")).collect();
                text.replacen("base: ", &start, 1)
            });
        }
        only(&shop.outside()).2
    };
    assert_eq!(stood_before(9), since_told(3, 8, true));
    assert_eq!(stood_before(11), since_told(0, 0, false));
}

#[test]
fn a_file_that_is_there_no_more_counts_for_no_ticket_since() {
    let shop = Shop::with_background();
    planted(&shop, "src/pay/", &[]);
    shop.maps(&[]);
    settled(&shop, TO_HOOKS, "", 10);
    let change = shop.change(&["src/pay/till.ts", "api/webhooks/old.ts"]);
    for number in 60..68 {
        let merged = Merged {
            scope: &["src/pay/"],
            change: &change,
            days: 1,
            uids: &[],
        };
        shop.merged(number, &merged);
        let began = format!("began: {}", days_ago(5));
        edit(&shop, number, |text| {
            text.replacen("began: 2025-12-29T14:57:44Z", &began, 1)
        });
    }
    assert_eq!(only(&shop.outside()).2, since_told(8, 8, true));
    shop.git("shop", &["rm", "-q", "api/webhooks/old.ts"]);
    shop.git("shop", &["commit", "-qm", "old goes"]);
    let told = shop.outside();
    assert_eq!(told["calmer"], json!([]), "{told}");
    let mut untold = since_told(0, 0, false);
    untold["untold"] = json!(8);
    assert_eq!(only(&told).2, untold);
}

#[test]
fn a_change_that_main_took_back_settles_nothing_until_it_is_there_again() {
    let shop = Shop::with_background();
    planted(&shop, "src/pay/", &[]);
    shop.maps(&[]);
    settled(&shop, TO_HOOKS, "", 10);
    assert_eq!(only(&shop.outside()).2, since_told(0, 0, false));
    shop.git("shop", &["revert", "--no-edit", "HEAD"]);
    assert_eq!(only(&shop.outside()).2, json!({ "kind": "none" }));
    shop.git("shop", &["revert", "--no-edit", "HEAD"]);
    assert_eq!(only(&shop.outside()).2, since_told(0, 0, false));
}

#[test]
fn an_old_ticket_nobody_took_keeps_no_line_the_limits_do_not_hold_for() {
    let shop = Shop::with_background();
    planted(&shop, "src/pay/", &[]);
    shop.maps(&[]);
    assert!(press(&shop, &folder("src/pay"), &folder("api/webhooks")).is_ok());
    since(&shop, 60, 20, 0, 5, 1);
    assert_eq!(only(&shop.outside()).2["kind"], "on-it");
    edit(&shop, 41, |text| {
        let written = text.lines().find(|line| line.starts_with("written:"));
        let written = written.unwrap().to_string();
        text.replace(&written, &format!("written: {}", days_ago(91)))
    });
    assert_eq!(lines(&shop.outside()), [] as [Value; 0]);
}
