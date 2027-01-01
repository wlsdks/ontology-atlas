use serde_json::{Value, json};

use super::*;
use crate::compositions::tickets::operations::TicketsStamp;
use crate::compositions::tickets::shop_tests::{Background, Shop};

/// The files of lines kept.
fn kept(shop: &Shop) -> usize {
    let files = std::fs::read_dir(shop.at("cache/ticket-ties/rewrites-2"));
    files.map_or(0, Iterator::count)
}

fn is_reading(shop: &Shop) -> bool {
    shop.over_time(&Value::Null)["reading"] != 0
}

/// A shop whose tickets were read, and whose rewritten lines wait for the background.
fn waiting() -> Shop {
    let shop = Shop::with_background();
    shop.three_on_one_file();
    // The look for new merges is work for the background too.
    shop.told::<TicketsStamp>(json!({}));
    shop.plays(|played| played.background = Background::Holds(Vec::new()));
    asks_git(&shop);
    shop
}

/// Has the tickets read, and leaves the question to Git with the background.
fn asks_git(shop: &Shop) {
    assert!(is_reading(shop));
    shop.does_what_is_held();
    assert!(is_reading(shop));
    assert_eq!(held(shop), 1);
}

fn held(shop: &Shop) -> usize {
    match &locked(&shop.played).background {
        Background::Holds(works) => works.len(),
        Background::LeavesIt | Background::Runs => 0,
    }
}

fn read_of(shop: &Shop) -> Arc<Repository> {
    let asked = shop.reads.asked(shop.at("shop").to_str().unwrap());
    asked.unwrap_or_else(|why| panic!("{why:?}")).repository
}

fn alone(page: &[TicketNumber]) -> AskedAbout<'_> {
    AskedAbout { page, later: &[] }
}

#[test]
fn all_who_ask_meanwhile_have_one_read() {
    let shop = waiting();
    let watch = Watch {
        stop: &|| false,
        progress: &|_| {},
    };
    let ties = ticket_ties::read(&shop.store(), &shop.at("cache"), &watch);
    let ties = Arc::new(ties.unwrap());
    let asked = shop.reads.asked(shop.at("shop").to_str().unwrap());
    let asked = asked.unwrap_or_else(|why| panic!("{why:?}"));
    let page: Vec<TicketNumber> = ties.tickets.iter().map(|tie| tie.number).collect();
    for ticket in &page {
        let known = shop
            .reads
            .rewrites(&asked, &ties, 0, &alone(std::slice::from_ref(ticket)));
        assert_eq!(known.work[ticket], Work::NotReadYet);
    }
    assert_eq!(held(&shop), 1);
    shop.does_what_is_held();
    let known = shop.reads.rewrites(&asked, &ties, 0, &alone(&page));
    assert!(
        known
            .work
            .values()
            .all(|work| matches!(work, Work::Added(_)))
    );
    assert_eq!((known.rewrites.len(), held(&shop)), (2, 0));
}

#[test]
fn a_read_ends_once_nobody_asks_and_the_next_question_has_it_go_on() {
    let shop = waiting();
    let repository = read_of(&shop);
    let long_ago = Instant::now().checked_sub(GOES_ON_FOR).unwrap();
    locked(&repository.rewrites.0).asked_at = Some(long_ago);
    shop.does_what_is_held();
    assert_eq!(kept(&shop), 0);
    shop.plays(|played| played.background = Background::Runs);
    while is_reading(&shop) {}
    assert_eq!(kept(&shop), 1);
}

#[test]
fn after_git_failed_it_rests_and_then_is_asked_again() {
    let shop = waiting();
    let (objects, away) = (shop.at("shop/.git/objects"), shop.at("objects"));
    std::fs::rename(&objects, &away).unwrap();
    shop.does_what_is_held();
    std::fs::rename(&away, &objects).unwrap();
    shop.plays(|played| played.background = Background::Runs);
    let repository = read_of(&shop);
    assert!(locked(&repository.rewrites.0).is_resting());
    let told = shop.over_time(&Value::Null);
    assert_eq!(told["reading"], 0, "{told}");
    assert_eq!(told["isGitUnread"], true);
    assert_eq!(told["tickets"][0]["lines"], json!({ "kind": "reading" }));
    locked(&repository.rewrites.0).failed_at = None;
    while is_reading(&shop) {}
    assert_eq!(kept(&shop), 1);
    // All is known, so that Git rests is no matter.
    locked(&repository.rewrites.0).fails();
    assert_eq!(shop.over_time(&Value::Null)["isGitUnread"], false);
}

#[test]
fn a_page_is_read_before_what_it_leads_to_and_before_what_was_asked_earlier() {
    let of = |numbers: &[u32]| -> Vec<TicketNumber> {
        let numbers = numbers.iter().copied();
        numbers.filter_map(TicketNumber::new).collect()
    };
    let mut now = Now::default();
    now.wants(of(&[5, 9, 8, 7]));
    now.wants(of(&[3, 2, 8]));
    assert_eq!(now.next_to_read(), of(&[3, 2, 8, 5, 9, 7]));
    let many: Vec<u32> = (1..=250).collect();
    now.wants(of(&many));
    assert_eq!(now.next_to_read(), of(&many[..READS_AT_ONCE]));
    assert_eq!(
        now.next_to_read(),
        of(&many[READS_AT_ONCE..2 * READS_AT_ONCE])
    );
}

#[test]
fn a_repository_taken_off_the_list_meanwhile_leaves_nothing_kept() {
    for clears_all in [false, true] {
        let shop = waiting();
        shop.does_what_is_held();
        let folder = shop.at("cache/ticket-ties/rewrites-2");
        let mut files = std::fs::read_dir(&folder).unwrap();
        let file = files.next().unwrap().unwrap().path();
        shop.adds_a_fourth();
        asks_git(&shop);
        shop.plays(|played| played.is_off_the_list = true);
        if clears_all {
            shop.reads.forget_all();
        } else {
            let left = shop.at("shop");
            shop.reads.forget(std::iter::once(left.as_path()), &[]);
        }
        assert!(!file.exists());
        // As if a read had kept some of it just then, and one no build cleans up as damaged.
        std::fs::create_dir_all(&folder).unwrap();
        std::fs::write(&file, "{\"format\":99}").unwrap();
        shop.does_what_is_held();
        assert!(!file.exists());
        let told = shop.over_time(&Value::Null);
        assert_eq!(told, json!({ "kind": "unread", "why": "not-granted" }));
        shop.plays(|played| {
            played.is_off_the_list = false;
            played.background = Background::Runs;
        });
        while is_reading(&shop) {}
        assert!(file.exists(), "on the list again it is read as before");
    }
}
