//! How long the list takes in a clone of this repository with 30 open tickets and 1,000 finished ones:
//! `ATLAS_MEASURED_REPOSITORY=<top> cargo test --release -p ontology-atlas --lib tickets::measure_tests -- --ignored --nocapture`.
//!
//! The lines at 1,000 and 30,000 tickets: `how_long_the_lines_take` in place of `tickets::measure_tests`. Read, for
//! each count, `first`, the longest of the stamps meanwhile and the median of `lines`; and that of `lines, 100 settled`,
//! and of `one opened that settles a line`, which stand beside `lines`, for no earlier build has them. Before the lines could be settled: `0133735140`.

use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use atlas_contract::Moment;
use serde_json::{Value, json};
use work_tickets::TicketNumber;

use super::operations::TicketLinks;
use super::operations::TicketOpen;
use super::operations::TicketsList;
use super::operations::TicketsOutsideScope;
use super::operations::TicketsOverTime;
use super::operations::TicketsSearch;
use super::operations::TicketsStamp;
use super::outside_scope::planted_tests::{Change, Merged};
use super::shop_tests::{Background, RealMap, Shop, git, held_map, rows_in};
use crate::test_folder::TestFolder;

const OPEN: usize = 30;
const FINISHED: u32 = 1000;
const TIMES: usize = 21;
const CONCEPTS: usize = 2000;
/// So many tickets settle a line each.
const SETTLED: usize = 100;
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
        for skip in [0, count - 50] {
            let older = || ask(json!({ "text": "", "skip": skip, "among": "older" }));
            println!("{count}, older from {skip}: {:?}", older());
            say(&format!("{count}, older from {skip}"), || {
                older();
            });
        }
        say(&format!("{count}, stamp"), || {
            shop.told::<TicketsStamp>(json!({}));
        });
        say(&format!("{count}, list"), || {
            shop.told::<TicketsList>(json!({ "map": held_map() }));
        });
        say(&format!("{count}, one opened"), || {
            let told = shop.told::<TicketOpen>(json!({ "number": "T-31", "map": held_map() }));
            assert!(told["ticket"].is_object(), "{told}");
        });
    }
}

/// Merged tickets over real commits, up to nine steps apart on main, and the map of the same repository. Each
/// is for a concept, a folder of `src/` and a file of it.
fn planted_merged(count: usize, map: &Path, notes: &[String], folders: &[String]) -> Shop {
    let root = TestFolder::plain("tickets-compared");
    let source = std::env::var("ATLAS_MEASURED_REPOSITORY").expect("a repository to clone");
    let clone = ["clone", "-q", "--shared", "--no-checkout", &source, "shop"];
    git(&root, &clone);
    let shop = Shop::over(root);
    let cache = shop.at("cache");
    let map = RealMap::of(map, &shop.at("shop"));
    shop.plays(|played| {
        played.map = Some(map);
        played.cache = Some(cache);
        played.background = Background::Runs;
    });
    shop.git("shop", &["read-tree", "HEAD"]);
    let main = shop.git("shop", &["rev-list", "--first-parent", "HEAD"]);
    let main: Vec<&str> = main.lines().collect();
    let pairs = (1..10).flat_map(|step| main.iter().zip(main.iter().skip(step)));
    let pairs: Vec<_> = pairs.take(count).collect();
    assert_eq!(pairs.len(), count);
    let words = "One more line of what was found on the way.\n".repeat(110);
    for (at, (commit, base)) in pairs.into_iter().enumerate() {
        let folder = &folders[at % folders.len()];
        let file = format!("{folder}/one.ts");
        let scope = [&*notes[at % notes.len()], &format!("{folder}/"), &file];
        let merged = Merged {
            scope: &scope,
            change: &Change((*base).to_string(), (*commit).to_string()),
            days: 1,
            uids: &[],
        };
        shop.merged(at + 1, &merged);
        let path = shop.file_of_ticket(at + 1);
        let text = std::fs::read_to_string(&path).unwrap() + &words;
        std::fs::write(path, text).unwrap();
    }
    shop
}

/// A map of [`CONCEPTS`] notes that each cite a file of the repository.
fn map_of_many(vault: &Path, files: &str) -> Vec<String> {
    let files: Vec<&str> = files.lines().collect();
    let notes = (0..CONCEPTS).map(|at| {
        let slug = format!("capabilities/c-{at}");
        let (uid, cited) = (uid(at), files[at * files.len() / CONCEPTS]);
        let note =
            format!("---\nuid: {uid}\nkind: capability\ntitle: C {at}\npath: {cited}\n---\n");
        let file = vault.join(format!("{slug}.md"));
        std::fs::create_dir_all(file.parent().unwrap()).unwrap();
        std::fs::write(file, note).unwrap();
        slug
    });
    notes.collect()
}

#[test]
#[ignore = "it measures; run it in a release build"]
fn how_long_the_lines_take() {
    let source = PathBuf::from(std::env::var("ATLAS_MEASURED_REPOSITORY").unwrap());
    let its_own = source.join("docs/ontology");
    let names = rows_in(&its_own).unwrap().concept_names();
    let listed = git(&source, &["ls-files", "docs/ontology"]);
    let notes = listed.lines().filter_map(|file| {
        let slug = file.strip_prefix("docs/ontology/")?.strip_suffix(".md")?;
        names.note_of(slug).map(str::to_string)
    });
    let notes: Vec<String> = notes.collect();
    let files = git(&source, &["ls-files", "src"]);
    let folders = files
        .lines()
        .filter_map(|file| Some(file.rsplit_once('/')?.0));
    let folders: std::collections::BTreeSet<String> = folders.map(str::to_string).collect();
    let folders: Vec<String> = folders.into_iter().collect();
    let made = TestFolder::plain("tickets-many-concepts");
    let many = map_of_many(&made, &files);
    for count in [1_000, 30_000] {
        lines_measured(count, &its_own, &notes, &folders);
    }
    lines_measured(30_000, &made, &many, &folders);
}

fn lines_measured(count: usize, map: &Path, notes: &[String], folders: &[String]) {
    let what = format!("{count} tickets, {} concepts", notes.len());
    let shop = planted_merged(count, map, notes, folders);
    let ask = || shop.told::<TicketsOutsideScope>(json!({ "map": held_map() }));
    let (began, mut stamps) = (Instant::now(), Vec::new());
    let told = loop {
        let told = ask();
        if told["kind"] != "reading" {
            break told;
        }
        println!("  {:?}: {}", began.elapsed(), told["progress"]);
        let stamp = Instant::now();
        shop.told::<TicketsStamp>(json!({}));
        stamps.push(stamp.elapsed());
    };
    let first = began.elapsed();
    println!("{what}: first {first:?}, stamps meanwhile {stamps:?}");
    let parts = told["parts"].as_array().unwrap().len();
    println!(
        "  {parts} parts, {}, {}",
        told["standing"]["kind"], told["basis"]
    );
    say(&format!("{what}, lines"), || {
        assert_eq!(ask()["kind"], "told");
    });
    for (at, pair) in folders.windows(2).take(SETTLED).enumerate() {
        let file = shop.file_of_ticket(at + 1);
        let mends = format!("mends:\n  - {}/\n  - {}/\n---\n#", pair[0], pair[1]);
        let text = std::fs::read_to_string(&file).unwrap();
        std::fs::write(file, text.replacen("---\n#", &mends, 1)).unwrap();
    }
    let told_of = |told: &Value| told.to_string().matches("\"since\"").count();
    let began = Instant::now();
    while told_of(&ask()) == 0 && began.elapsed() < Duration::from_secs(20) {}
    println!("  {} of {SETTLED} settled lines", told_of(&ask()));
    say(&format!("{what}, lines, {SETTLED} settled"), || {
        assert_eq!(ask()["kind"], "told");
    });
    say(&format!("{what}, one opened that settles a line"), || {
        let told = shop.told::<TicketOpen>(json!({ "number": "T-1", "map": held_map() }));
        assert_eq!(told["ticket"]["isLineAwaited"], false, "{told}");
    });
}

/// The tickets in time over real commits: `first` is until Git told all of the newest page, and the rest is what a
/// page waits for once that is kept. Of 30,000 tickets the newest page has little work of its own.
#[test]
#[ignore = "it measures; run it in a release build"]
fn how_long_the_tickets_in_time_take() {
    let source = PathBuf::from(std::env::var("ATLAS_MEASURED_REPOSITORY").unwrap());
    let concept = ["capabilities/mcp-tool-server".to_string()];
    for count in [1_000, 30_000] {
        let folders = ["src".to_string()];
        let shop = planted_merged(count, &source.join("docs/ontology"), &concept, &folders);
        let day_starts = |now: i64| {
            let starts = (0..91).map(|day| now - day * super::keeps_left::DAY_MS);
            starts.map(|at| json!(Moment::at_epoch_ms(at))).collect()
        };
        let day_starts: Vec<Value> = day_starts(super::reads::now_ms());
        let ask = |until: &Value| {
            shop.told::<TicketsOverTime>(json!({ "untilAt": until, "dayStarts": day_starts }))
        };
        let (began, mut longest) = (Instant::now(), Duration::ZERO);
        let newest = loop {
            let asked = Instant::now();
            let told = ask(&json!(null));
            longest = longest.max(asked.elapsed());
            if told["reading"] == 0 && told["isStillReading"] == false {
                break told;
            }
            std::thread::sleep(Duration::from_millis(500));
        };
        let pairs = newest["rewrites"].as_array().map(Vec::len);
        println!(
            "{count}: first {:?}, longest answer {longest:?}, {pairs:?} pairs",
            began.elapsed()
        );
        say(&format!("{count}, the newest in time"), || {
            ask(&json!(null));
        });
        let last = &newest["tickets"][299]["endedAt"];
        say(&format!("{count}, an older page"), || {
            ask(last);
        });
        say(&format!("{count}, stamp beside it"), || {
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

/// Every tenth of 30,000 finished tickets left a line, and the days they were closed on go back evenly.
#[test]
#[ignore = "it measures; run it in a release build"]
fn how_long_what_keeps_being_left_takes() {
    const COUNT: usize = 30_000;
    for days in [30, 365] {
        let shop = planted_finished(COUNT);
        let now = super::reads::now_ms();
        for at in (0..COUNT).step_by(10) {
            let number = OPEN + 1 + at;
            let of_all = |tickets: usize| i64::try_from(tickets).unwrap();
            let ago = of_all(COUNT - at) * days * super::keeps_left::DAY_MS / of_all(COUNT);
            let closed = serde_json::to_value(Moment::at_epoch_ms(now - ago)).unwrap();
            let closed = closed.as_str().unwrap();
            let file = shop.file_of_ticket(number);
            let text = std::fs::read_to_string(&file).unwrap();
            let text = text.replacen("landed:", &format!("closed: {closed}\nlanded:"), 1);
            let label = at / 10 % 50;
            let left = format!("\n## Left out\n\n- L1 (label {label}): one more\n");
            std::fs::write(&file, text + &left).unwrap();
        }
        let list = || shop.told::<TicketsList>(json!({ "map": null }));
        let began = Instant::now();
        shop.look();
        println!("{days} days: both looks: {:?}", began.elapsed());
        let groups = list()["keeps"]["groups"].take();
        let counted: Vec<_> = groups.as_array().unwrap().iter().collect();
        let counted: Vec<_> = counted.iter().map(|one| one["tickets"].clone()).collect();
        println!("{days} days: {counted:?} tickets in the groups");
        say(&format!("{days} days, stamp"), || {
            shop.told::<TicketsStamp>(json!({}));
        });
        say(&format!("{days} days, list"), || {
            list();
        });
        let newest_left = format!("T-{}", OPEN + 1 + COUNT - 10);
        say(&format!("{days} days, one opened that left a line"), || {
            let told = shop.told::<TicketOpen>(json!({ "number": newest_left }));
            assert!(told["ticket"].is_object(), "{told}");
        });
    }
}
