//! How long the list takes in a clone of this repository with 30 open tickets and 1,000 finished ones:
//! `ATLAS_MEASURED_REPOSITORY=<top> cargo test --release -p ontology-atlas --lib tickets::measure_tests -- --ignored --nocapture`.

use std::time::{Duration, Instant};

use serde_json::{Value, json};
use work_tickets::TicketNumber;

use super::operations::TicketsList;
use super::operations::TicketsSearch;
use super::operations::TicketsStamp;
use super::shop_tests::{Shop, git, held_map};
use crate::test_folder::TestFolder;

const OPEN: usize = 30;
const FINISHED: u32 = 1000;
const TIMES: usize = 21;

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
