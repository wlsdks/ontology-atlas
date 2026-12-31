use std::path::{Path, PathBuf};

use serde_json::json;

use super::super::planted_tests::{Merged, planted};
use crate::compositions::tickets::operations::{TicketsOutsideScope, TicketsStamp};
use crate::compositions::tickets::repository::locked;
use crate::compositions::tickets::shop_tests::{Background, Shop};

fn held(shop: &Shop) -> usize {
    match &locked(&shop.played).background {
        Background::Holds(works) => works.len(),
        Background::LeavesIt | Background::Runs => 0,
    }
}

fn does_what_is_held(shop: &Shop) {
    let mut works = Vec::new();
    shop.plays(|played| {
        if let Background::Holds(held) = &mut played.background {
            works.append(held);
        }
    });
    for work in works {
        work();
    }
}

#[test]
fn two_questions_at_once_make_one_read_and_others_are_answered_meanwhile() {
    let shop = Shop::with_background();
    planted(&shop, "src/pay/", &[]);
    // The look for new merges is work for the background too, and it is no read of all tickets.
    shop.told::<TicketsStamp>(json!({}));
    shop.plays(|played| played.background = Background::Holds(Vec::new()));
    let ask = || shop.told::<TicketsOutsideScope>(json!({}));
    let reading = json!({ "kind": "reading", "progress": { "read": 0, "of": 0 } });
    assert_eq!((ask(), ask()), (reading.clone(), reading));
    assert_eq!(held(&shop), 1);
    assert!(shop.told::<TicketsStamp>(json!({}))["stamp"].is_string());

    does_what_is_held(&shop);
    // The page that asks again gets what was read, and a later one has it read anew.
    assert_eq!(ask()["basis"]["merged"], 40);
    assert_eq!(held(&shop), 0);
    assert_eq!(ask()["kind"], "reading");
    assert_eq!(held(&shop), 1);
}

#[test]
fn a_repository_taken_off_the_list_meanwhile_leaves_nothing_kept() {
    let shop = Shop::with_background();
    planted(&shop, "src/pay/", &[]);
    let ask = || shop.told::<TicketsOutsideScope>(json!({}));
    shop.plays(|played| played.background = Background::Holds(Vec::new()));
    ask();
    does_what_is_held(&shop);
    assert_eq!((ask()["isKept"].take(), kept(&shop)), (json!(true), 1));
    ask();
    takes_off(&shop, "shop", &[]);
    assert_eq!(kept(&shop), 0);
    does_what_is_held(&shop);
    assert_eq!(kept(&shop), 0, "the read that went on wrote it again");
    ask();
    let not_granted = json!({ "kind": "unread", "why": "not-granted" });
    assert_eq!((ask(), held(&shop)), (not_granted, 0));
    // Put on the list again, it is read as before.
    shop.plays(|played| played.is_off_the_list = false);
    ask();
    does_what_is_held(&shop);
    assert_eq!(
        (ask()["basis"]["merged"].take(), kept(&shop)),
        (json!(40), 1)
    );
}

/// The files kept of tickets, by every build.
fn kept(shop: &Shop) -> usize {
    let Ok(formats) = std::fs::read_dir(shop.at("cache/ticket-ties")) else {
        return 0;
    };
    let files = formats.map(|format| std::fs::read_dir(format.unwrap().path()).unwrap());
    files.map(Iterator::count).sum()
}

fn takes_off(shop: &Shop, left: &str, staying: &[&str]) {
    shop.plays(|played| played.is_off_the_list = staying.is_empty());
    let staying: Vec<PathBuf> = staying.iter().map(|folder| shop.at(folder)).collect();
    let left = shop.at(left);
    shop.reads.forget(std::iter::once(left.as_path()), &staying);
}

#[test]
fn only_the_last_folder_of_a_repository_that_leaves_the_list_takes_what_is_kept() {
    let shop = Shop::with_background();
    planted(&shop, "src/pay/", &[]);
    shop.outside();
    shop.worktree("beside");
    shop.write("shop", "docs/map/a.md", "");
    test_git_settings::repository(&shop.at("other"), &test_git_settings::TESTER);
    assert_eq!(kept(&shop), 1);
    takes_off(&shop, "shop", &["beside"]);
    takes_off(&shop, "shop", &["shop/docs/map"]);
    takes_off(&shop, "shop", &["shop/docs/gone"]);
    takes_off(&shop, "shop/docs/map", &["other", "shop"]);
    takes_off(&shop, "other", &["shop"]);
    assert_eq!(kept(&shop), 1);
    takes_off(&shop, "shop/docs/map", &["other", "gone"]);
    assert_eq!(kept(&shop), 0);
}

/// How often Git was asked where a folder lies, for ten that leave and twenty that stay.
fn stores_asked(shop: &Shop, left: &Path) -> usize {
    let asked = std::cell::Cell::new(0);
    let folders = |of: &str, count: usize| -> Vec<PathBuf> {
        let folders = (0..count).map(|at| shop.at(&format!("{of}{at}")));
        folders
            .inspect(|it| std::fs::create_dir_all(it).unwrap())
            .collect()
    };
    let (leaving, staying) = (folders("left", 9), folders("stays", 20));
    let leaving = leaving.iter().map(PathBuf::as_path).chain([left]);
    shop.reads.forget_by(leaving, &staying, |folder| {
        asked.set(asked.get() + 1);
        work_tickets::TicketStore::of(folder).ok()
    });
    asked.get()
}

#[test]
fn what_stays_is_asked_about_once_and_only_where_something_would_go() {
    let shop = Shop::with_background();
    planted(&shop, "src/pay/", &[]);
    assert_eq!(stores_asked(&shop, &shop.at("none")), 10);
    shop.outside();
    assert_eq!(stores_asked(&shop, &shop.at("shop")), 10 + 20);
    assert_eq!(kept(&shop), 0);
}

#[test]
fn a_map_folder_that_is_gone_takes_what_is_kept_of_the_repository_it_lay_in() {
    let shop = Shop::with_background();
    planted(&shop, "src/pay/", &[]);
    shop.outside();
    assert_eq!(kept(&shop), 1);
    takes_off(&shop, "shop/docs/map", &["shop/docs"]);
    assert_eq!(kept(&shop), 1, "a folder of it stays");
    takes_off(&shop, "shop/docs/map", &[]);
    assert_eq!(kept(&shop), 0);
}

#[test]
fn a_repository_that_is_gone_takes_what_is_kept_of_it_and_not_of_the_one_it_lay_in() {
    let shop = Shop::with_background();
    test_git_settings::repository(&shop.at(""), &test_git_settings::TESTER);
    planted(&shop, "src/pay/", &[]);
    shop.outside();
    let there = confined_files::real_path(&shop.at("shop")).unwrap();
    std::fs::rename(&there, shop.at("away")).unwrap();
    shop.reads.forget(std::iter::once(there.as_path()), &[]);
    assert_eq!(kept(&shop), 0);
}

#[test]
fn clearing_all_deletes_what_is_kept_of_each_and_a_read_that_goes_on_keeps_none() {
    let shop = Shop::with_background();
    planted(&shop, "src/pay/", &[]);
    shop.outside();
    shop.write("cache", "ticket-ties/1/of-another-build.json", "{}");
    shop.plays(|played| played.background = Background::Holds(Vec::new()));
    shop.told::<TicketsOutsideScope>(json!({}));
    assert_eq!(kept(&shop), 2);
    shop.plays(|played| played.is_off_the_list = true);
    shop.reads.forget_all();
    assert_eq!(kept(&shop), 0);
    does_what_is_held(&shop);
    assert_eq!(kept(&shop), 0);
}

#[test]
fn a_merge_during_a_read_has_one_more_read_begin() {
    let shop = Shop::with_background();
    planted(&shop, "src/pay/", &[]);
    let ask = || shop.told::<TicketsOutsideScope>(json!({}));
    let merges = |number: usize| {
        let change = shop.change(&["lib/names.ts"]);
        let merged = Merged {
            scope: &["lib/"],
            change: &change,
            days: 1,
            uids: &[],
        };
        shop.merged(number, &merged);
    };
    shop.plays(|played| played.background = Background::Holds(Vec::new()));
    ask();
    does_what_is_held(&shop);
    merges(41);
    assert_eq!(ask()["kind"], "reading", "what was read lacks the merge");
    // One that lands during that read too waits for the next stamp: the page gets an answer.
    does_what_is_held(&shop);
    merges(42);
    assert_eq!(ask()["basis"]["merged"], 41);
    ask();
    does_what_is_held(&shop);
    assert_eq!(ask()["basis"]["merged"], 42);
}

#[test]
fn while_git_tells_nothing_no_figure_is_told_and_the_next_question_has_them() {
    let shop = Shop::with_background();
    planted(&shop, "src/pay/", &[]);
    let ask = || shop.told::<TicketsOutsideScope>(json!({}));
    shop.plays(|played| played.background = Background::Holds(Vec::new()));
    ask();
    let (head, away) = (shop.at("shop/.git/HEAD"), shop.at("HEAD"));
    std::fs::rename(&head, &away).unwrap();
    does_what_is_held(&shop);
    std::fs::rename(&away, &head).unwrap();
    assert_eq!(ask(), json!({ "kind": "unread", "why": "unreadable" }));
    ask();
    does_what_is_held(&shop);
    assert_eq!(ask()["basis"]["compared"], 40);
}

#[test]
fn where_nothing_can_be_kept_the_answer_says_so() {
    let shop = Shop::with_background();
    planted(&shop, "src/pay/", &[]);
    std::fs::write(shop.at("cache"), "a file in the folder's place").unwrap();
    let told = shop.outside();
    assert_eq!(
        (&told["isKept"], &told["basis"]["merged"]),
        (&json!(false), &json!(40))
    );
}
