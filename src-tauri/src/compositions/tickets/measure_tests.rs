//! How long the list takes in a clone of this repository with 30 open tickets and 1,000 finished ones:
//! `ATLAS_MEASURED_REPOSITORY=<top> cargo test --release -p ontology-atlas --lib tickets::measure_tests -- --ignored --nocapture`.

use std::path::PathBuf;
use std::time::{Duration, Instant};

use serde_json::{Value, json};
use work_tickets::TicketNumber;

use super::operations::TicketLinks;
use super::operations::TicketOpen;
use super::operations::TicketsList;
use super::operations::TicketsSearch;
use super::operations::TicketsStamp;
use super::shop_tests::{Shop, git, held_map, rows_in};
use crate::test_folder::TestFolder;

const OPEN: usize = 30;
const FINISHED: u32 = 1000;
const TIMES: usize = 21;
const CONCEPTS: usize = 2000;
/// The tickets of one line of work, more than a walk reads.
const LINE: usize = 60;
/// What the planted tickets name, with the name before a rename.
const NAMED: [(&str, &str); 2] = [
    ("capabilities/pay", "capabilities/paid-before"),
    ("domains/money", "domains/cash-before"),
];

fn planted() -> Shop {
    let root = TestFolder::plain("tickets-measured");
    let source = std::env::var("ATLAS_MEASURED_REPOSITORY").expect("a repository to clone");
    git(
        &root,
        &["clone", "-q", "--shared", "--no-checkout", &source, "shop"],
    );
    let shop = Shop::over(root);
    for (key, value) in test_git_settings::TESTER {
        shop.git("shop", &["config", key, value]);
    }
    for at in 0..=OPEN {
        let name = format!("work{at}");
        let folder = shop.at(&name);
        let folder = folder.to_str().unwrap();
        let new = [
            "worktree",
            "add",
            "-q",
            "--no-checkout",
            "-b",
            &name,
            folder,
        ];
        shop.git("shop", &new);
        shop.git(&name, &["reset", "-q"]);
        let concept = ["capabilities/pay", "domains/money"][at % 2];
        let number = shop.begin(&name, &["src/api/", "docs/", concept]);
        let left = [("not seen in the dark", "dark mode"), ("one more", "names")];
        shop.close(number, &left);
        if at == 0 {
            finished(&shop, number);
        }
        shop.write(&name, &format!("lib/{name}.ts"), &name);
        shop.git(&name, &["add", &format!("lib/{name}.ts")]);
        shop.git(&name, &["commit", "-qm", &name]);
    }
    shop
}

/// Makes a thousand tickets of the first one, each merged long ago.
fn finished(shop: &Shop, first: TicketNumber) {
    let commit = shop.git("shop", &["rev-parse", "HEAD"]);
    let lands = format!("landed: {commit}\nlanded_at: 2026-01-01T00:00:00Z\n---\n#");
    let text = shop.text(first).replacen("---\n#", &lands, 1);
    assert!(text.contains(&lands), "{text}");
    let folder = shop.store().folder().to_path_buf();
    for number in 1..=FINISHED {
        let text = text.replacen("number: 1\n", &format!("number: {number}\n"), 1);
        std::fs::write(folder.join(format!("T-{number}.md")), text).unwrap();
    }
}

/// The runs of Git so far, where a `git` first on the path adds a byte for each to this file.
fn runs_of_git() -> u64 {
    let counted = std::env::var_os("ATLAS_RUNS_OF_GIT");
    counted.map_or(0, |file| std::fs::metadata(file).unwrap().len())
}

fn say(what: &str, mut ask: impl FnMut()) {
    let mut took: Vec<(Duration, u64)> = (0..TIMES)
        .map(|_| {
            let (began, runs) = (Instant::now(), runs_of_git());
            ask();
            (began.elapsed(), runs_of_git() - runs)
        })
        .collect();
    let first = took[0];
    took.sort_unstable();
    println!(
        "{what}: first {first:?}, median {:?}, last {:?}",
        took[TIMES / 2],
        took[TIMES - 1]
    );
}

#[test]
#[ignore = "it measures; run it in a release build"]
fn how_long_the_list_takes() {
    let shop = planted();
    shop.plays(|played| played.cites_more = 50);
    let list_with = |map: Value| {
        let told = shop.told::<TicketsList>(json!({ "map": map }));
        assert_eq!(told["rows"].as_array().map(Vec::len), Some(OPEN));
        assert_eq!(told["older"], FINISHED);
    };
    let list = || list_with(json!(null));
    say("list before the look", list);
    let began = Instant::now();
    shop.look();
    println!("both looks: {:?}", began.elapsed());
    say("list", list);
    say("list with a map", || list_with(held_map()));
    say("list after a commit", || {
        let name = format!("lib/{}.ts", uuid::Uuid::new_v4());
        shop.write("work1", &name, "one\n");
        shop.git("work1", &["add", &name]);
        shop.git("work1", &["commit", "-qm", "one"]);
        let began = Instant::now();
        list();
        println!("  of that the list: {:?}", began.elapsed());
    });
    say("stamp", || {
        shop.told::<TicketsStamp>(json!({}));
    });
    say("search", || {
        shop.told::<TicketsSearch>(json!({ "text": "dark mode", "skip": 0 }));
    });
}

fn uid(of: usize) -> String {
    format!("{of:08x}-7b5d-4c0a-8f14-123456789abc")
}

/// A map of [`CONCEPTS`] notes with uids, the two of [`NAMED`] first.
fn planted_map(shop: &Shop) -> PathBuf {
    let name = |at: usize| match NAMED.get(at) {
        Some((now, _)) => (*now).to_string(),
        None => format!("capabilities/c-{at}"),
    };
    let vault = shop.at("work0").with_file_name("map");
    for at in 0..CONCEPTS {
        let file = vault.join(format!("{}.md", name(at)));
        std::fs::create_dir_all(file.parent().unwrap()).unwrap();
        let uid = uid(at);
        let note = format!("---\nuid: {uid}\nkind: capability\ntitle: C {at}\n---\n");
        std::fs::write(file, note).unwrap();
    }
    vault
}

/// Gives every ticket the uids of its concepts and, where they `moved`, the names they had before.
fn say_uids(shop: &Shop, moved: bool) {
    for entry in std::fs::read_dir(shop.store().folder()).unwrap() {
        let file = entry.unwrap().path();
        if file.extension().is_none_or(|ending| ending != "md") {
            continue;
        }
        let mut text = std::fs::read_to_string(&file).unwrap();
        let mut uids = String::new();
        for (at, (now, before)) in NAMED.into_iter().enumerate() {
            let line = format!("  - {now}\n");
            if text.contains(&line) {
                let slug = if moved { before } else { now };
                text = text.replace(&line, &format!("  - {slug}\n"));
                uids += &format!("  - {slug} {}\n", uid(at));
            }
        }
        let uids = format!("concept_uids:\n{uids}done_when:\n");
        std::fs::write(&file, text.replacen("done_when:\n", &uids, 1)).unwrap();
    }
}

#[test]
#[ignore = "it measures; run it in a release build"]
fn how_long_the_names_of_concepts_take() {
    for case in ["no uids", "uids, none renamed", "uids, every one renamed"] {
        let shop = planted();
        let vault = planted_map(&shop);
        if case != "no uids" {
            say_uids(&shop, case != "uids, none renamed");
        }
        let rows = rows_in(&vault).unwrap();
        let began = Instant::now();
        let concepts = rows.concept_names().uid_of(NAMED[0].0).map(str::len);
        println!("{case}: the names once: {:?} {concepts:?}", began.elapsed());
        shop.plays(|played| played.names = Some(Box::new(move || Some(rows.concept_names()))));
        shop.look();
        say(&format!("{case}: list with a map"), || {
            let told = shop.told::<TicketsList>(json!({ "map": held_map() }));
            assert_eq!(told["rows"].as_array().map(Vec::len), Some(OPEN));
        });
        say(&format!("{case}: one opened"), || {
            let told = shop.told::<TicketOpen>(json!({ "number": "T-1002", "map": held_map() }));
            assert!(told["ticket"].is_object(), "{told}");
        });
        say(&format!("{case}: search"), || {
            let asked = json!({ "text": "dark mode", "skip": 0, "map": held_map() });
            shop.told::<TicketsSearch>(asked);
        });
    }
}

/// Finished tickets beside [`OPEN`] open ones: each names a file of its own, and every thousandth the folder
/// of `capabilities/pay` too.
fn planted_finished(count: usize) -> Shop {
    let shop = Shop::new();
    for at in 0..OPEN {
        let name = format!("work{at}");
        shop.worktree(&name);
        shop.begin(&name, &["src/api/a.ts"]);
    }
    let commit = shop.git("shop", &["rev-parse", "HEAD"]);
    let first = TicketNumber::new(1).unwrap();
    let lands = format!("landed: {commit}\nlanded_at: 2026-01-01T00:00:00Z\n---\n#");
    let text = shop.text(first).replacen("---\n#", &lands, 1);
    // As long as the tickets of this repository are.
    let line = "\nOne more thing was found, and it is told in a line of this length.\n";
    let text = text + &line.repeat(35);
    let folder = shop.store().folder().to_path_buf();
    for at in 0..count {
        let number = OPEN + 1 + at;
        let concept = at % CONCEPTS;
        let more = if at % 1000 == 0 {
            "\n  - src/pay/till/"
        } else {
            ""
        };
        let names = format!("- src/area{concept}/{at}.ts{more}");
        let text = text
            .replacen("number: 1\n", &format!("number: {number}\n"), 1)
            .replace("- src/api/a.ts", &names);
        std::fs::write(folder.join(format!("T-{number}.md")), text).unwrap();
    }
    shop
}

#[test]
#[ignore = "it measures; run it in a release build"]
fn how_long_a_search_takes() {
    for count in [1_000, 30_000] {
        let shop = planted_finished(count);
        let ask = |more: Value| {
            let told = shop.told::<TicketsSearch>(more);
            let rows = told["rows"].as_array().map(Vec::len);
            let is_whole = told["isStillReading"] == false;
            (rows, told["hasMore"] == true, is_whole)
        };
        for text in ["a word no ticket has", "area7/"] {
            let words = || ask(json!({ "text": text, "skip": 0 }));
            println!("{count}, {text:?}: {:?}", words());
            say(&format!("{count}, {text:?}"), || {
                words();
            });
        }
        // The program of a person who opens a concept first.
        for slug in ["capabilities/pay", "domains/money", "capabilities/pay"] {
            let part = json!({ "kind": "concept", "slug": slug, "map": held_map() });
            let part = || ask(json!({ "text": "", "skip": 0, "part": part }));
            let began = Instant::now();
            println!(
                "{count}, about {slug}: {:?} in {:?}",
                part(),
                began.elapsed()
            );
            say(&format!("{count}, about {slug} again"), || {
                part();
            });
        }
        let began = Instant::now();
        shop.look();
        println!("{count}: both looks: {:?}", began.elapsed());
        say(&format!("{count}, stamp"), || {
            shop.told::<TicketsStamp>(json!({}));
        });
    }
}

/// Makes each of [`LINE`] finished tickets of what the one before it left, and answers with the middle one.
fn planted_line(shop: &Shop) -> String {
    let folder = shop.store().folder().to_path_buf();
    for at in 1..=LINE {
        let number = at + OPEN;
        let file = folder.join(format!("T-{number}.md"));
        let text = std::fs::read_to_string(&file).unwrap();
        let from = format!("from:\n  - T-{} L1\nmay_change:", number - 1);
        let text = text.replacen("may_change:", &from, 1);
        let next = number + 1;
        let left = "\n## Left out\n\n- L1 (names): one more\n\n## Settled\n\n";
        let settled = format!("{left}- 2026-01-02T00:00:00Z L1: T-{next}\n");
        std::fs::write(&file, text + &settled).unwrap();
    }
    format!("T-{}", OPEN + LINE / 2)
}

#[test]
#[ignore = "it measures; run it in a release build"]
fn how_long_an_opened_ticket_takes() {
    for count in [1_000, 30_000] {
        let shop = planted_finished(count);
        let in_the_line = planted_line(&shop);
        let alone = format!("T-{}", OPEN + LINE + 200);
        shop.look();
        for (what, number) in [("without a link", &alone), ("with links", &in_the_line)] {
            say(&format!("{count}, one opened {what}"), || {
                let told = shop.told::<TicketOpen>(json!({ "number": number }));
                assert!(told["ticket"].is_object(), "{told}");
            });
        }
        say(&format!("{count}, its links"), || {
            let told = shop.told::<TicketLinks>(json!({ "number": in_the_line }));
            assert_eq!(told["tickets"].as_array().map(Vec::len), Some(41));
        });
    }
}
