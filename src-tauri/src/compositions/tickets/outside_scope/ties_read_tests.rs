use serde_json::json;

use super::super::planted_tests::planted;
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
    let kept = || {
        let kept = std::fs::read_dir(shop.at("cache/ticket-ties/3"));
        kept.map_or(0, Iterator::count)
    };
    shop.plays(|played| played.background = Background::Holds(Vec::new()));
    ask();
    does_what_is_held(&shop);
    assert_eq!((ask()["isKept"].take(), kept()), (json!(true), 1));
    ask();
    shop.write("shop", "taken-off", "");
    does_what_is_held(&shop);
    assert_eq!(kept(), 0);
}

#[test]
fn a_repository_taken_off_the_list_leaves_no_file_of_its_tickets() {
    let shop = Shop::with_background();
    planted(&shop, "src/pay/", &[]);
    shop.outside();
    let kept = || {
        let formats = std::fs::read_dir(shop.at("cache/ticket-ties")).unwrap();
        let files = formats.map(|format| std::fs::read_dir(format.unwrap().path()).unwrap());
        files.map(Iterator::count).sum::<usize>()
    };
    assert_eq!(kept(), 1);
    crate::compositions::tickets::forget(&shop.at("cache"), &shop.at("shop"));
    assert_eq!(kept(), 0);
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
