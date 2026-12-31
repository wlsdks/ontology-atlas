//! A ticket that names a concept by slug, once the map calls the concept something else.

use work_tickets::{
    Addition, ConceptUid, Mends, Mention, Mentions, NewTicket, NewestTickets, NotWritten, OnMap,
    Plan, Scope, Taker, Ticket, TicketStore, WrittenBy, shared_places,
};

use crate::shop::{Shop, asked, number, scopes, ticket};

const CART: &str = "01890f3e-7b5d-4c0a-8f14-123456789abc";
const PAY: &str = "11890f3e-7b5d-4c0a-8f14-123456789abc";
const GONE: &str = "21890f3e-7b5d-4c0a-8f14-123456789abc";

fn uid(slug: &str, uid: &str) -> ConceptUid {
    ConceptUid::of(slug, uid).expect("a slug and its uid")
}

/// Writes what the call that named `slug` there knows of it.
fn told(store: &TicketStore, of: u32, slug: &str, uid_now: &str, there: Mention) {
    let uids = vec![uid(slug, uid_now)];
    let of_it = Mentions::Just(there);
    let more = [Addition::ConceptUids { uids, of: of_it }];
    store.add(number(of), &more).expect("written");
}

fn told_in_the_plan(store: &TicketStore, of: u32, slug: &str, uid_now: &str) {
    told(store, of, slug, uid_now, Mention::Plan);
}

/// The widenings stand a minute apart, as [`Moment`]s count whole seconds.
fn widened_at(shop: &Shop, minute: u32, slug: &str) -> Mention {
    let store = shop.store();
    widens(&store, 1, &[slug]);
    let at = ticket(&store, 1).widened.last().expect("it").at;
    let written = shop.text(1);
    let (before, line) = written
        .rsplit_once(&format!("`{slug}`: it is there"))
        .expect("it");
    let (before, _) = before.rsplit_once("- ").expect("a line");
    let new = format!("2026-01-01T00:{minute:02}:00Z");
    shop.write(1, &format!("{before}- {new} `{slug}`: it is there{line}"));
    let now = ticket(&store, 1).widened.last().expect("it").at;
    assert_ne!(now, at);
    Mention::Widened(now)
}

fn keep_uids(vault: &std::path::Path, were: &[ConceptUid]) -> Result<(), NotWritten> {
    NewestTickets::beside(vault)?
        .without_uids(were.to_vec())
        .keep()
}

fn widens(store: &TicketStore, of: u32, places: &[&str]) {
    let more = Addition::Widen {
        may_change: scopes(places),
        why: "it is there".into(),
    };
    store.add(number(of), &[more]).expect("widened");
}

/// The ticket on a map that has [`CART`] as `basket` and [`PAY`] as `cart`.
fn on_the_map(ticket: &Ticket) -> Option<Ticket> {
    ticket.followed(|one| match (one.uid(), one.slug()) {
        (CART, slug) if slug != "capabilities/basket" => OnMap::Under("capabilities/basket".into()),
        (PAY, slug) if slug != "capabilities/cart" => OnMap::Under("capabilities/cart".into()),
        (GONE, "capabilities/cart") => OnMap::Lost,
        _ => OnMap::AsWritten,
    })
}

#[test]
fn a_uid_stands_beside_the_words_of_the_ticket_and_leaves_them_as_they_are() {
    let shop = Shop::new();
    let store = shop.store();
    shop.begun(&shop.till(), &["capabilities/cart", "src/"]);
    let before = shop.text(1);
    told_in_the_plan(&store, 1, "capabilities/pay", PAY);
    assert_eq!(shop.text(1), before, "it names no such concept");
    told_in_the_plan(&store, 1, "capabilities/cart", CART);
    let line = format!("concept_uids:\n  - capabilities/cart {CART}\n");
    let after = shop.text(1);
    assert_eq!(after.replace(&line, ""), before);
    assert_ne!(after, before);
    told_in_the_plan(&store, 1, "capabilities/cart", CART);
    assert_eq!(shop.text(1), after, "it stands once");
}

#[test]
fn every_list_of_a_ticket_follows_and_two_concepts_that_are_one_stand_once() {
    let shop = Shop::new();
    let store = shop.store();
    let new = NewTicket {
        plan: Plan {
            may_change: scopes(&["capabilities/cart", "src/", "capabilities/basket"]),
            must_not_change: scopes(&["capabilities/cart"]),
            ..Plan::default()
        },
        ..asked("a", &[])
    };
    store.begin(&new).expect("written");
    assert_eq!(on_the_map(&ticket(&store, 1)), None, "it has no uid");
    told_in_the_plan(&store, 1, "capabilities/cart", CART);
    let read = ticket(&store, 1);
    assert_eq!(read.may_change[0].text(), "capabilities/cart");
    let followed = on_the_map(&read).expect("it moved");
    assert_eq!(
        followed.may_change,
        scopes(&["capabilities/basket", "src/"])
    );
    assert_eq!(followed.must_not_change, scopes(&["capabilities/basket"]));
}

#[test]
fn each_mention_of_a_slug_means_the_concept_that_had_it_then() {
    let cart = "capabilities/cart";
    let (then, now) = ("capabilities/basket", "capabilities/cart");
    let shop = Shop::new();
    let store = shop.store();
    shop.begun(&shop.till(), &[cart]);
    told_in_the_plan(&store, 1, cart, CART);
    // Each named again: without a uid, as the first concept, as the one that took the name, as the first.
    widened_at(&shop, 1, cart);
    for (minute, uid) in [(2, CART), (3, PAY), (4, CART)] {
        let there = widened_at(&shop, minute, cart);
        told(&store, 1, cart, uid, there);
    }
    let line = format!("  - {cart} {PAY} 2026-01-01T00:03:00Z\n");
    assert!(shop.text(1).contains(&line), "{}", shop.text(1));
    let followed = on_the_map(&ticket(&store, 1)).expect("it moved");
    assert_eq!(followed.may_change, scopes(&[then]));
    assert_eq!(followed.scope_added(), scopes(&[now, then, now, then]));
}

#[test]
fn a_mention_that_two_uids_or_two_widenings_of_one_time_claim_stays_as_it_is_written() {
    let cart = "capabilities/cart";
    let shop = Shop::new();
    let store = shop.store();
    shop.begun(&shop.till(), &["src/"]);
    widened_at(&shop, 1, cart);
    let there = widened_at(&shop, 1, cart);
    let before = shop.text(1);
    told(&store, 1, cart, CART, there);
    assert_eq!(shop.text(1), before);
    let by_hand = format!("concept_uids:\n  - {cart} {CART} 2026-01-01T00:01:00Z\nasked_is:");
    shop.write(1, &before.replacen("asked_is:", &by_hand, 1));
    assert_eq!(on_the_map(&ticket(&store, 1)), None);

    let shop = Shop::new();
    let store = shop.store();
    shop.begun(&shop.till(), &[cart]);
    told_in_the_plan(&store, 1, cart, CART);
    told_in_the_plan(&store, 1, cart, PAY);
    let read = on_the_map(&ticket(&store, 1)).unwrap_or_else(|| ticket(&store, 1));
    assert_eq!(read.may_change, scopes(&[cart]));
}

#[test]
fn a_concept_the_map_lost_keeps_its_name_and_meets_no_other_of_that_name() {
    let cart = "capabilities/cart";
    let shop = Shop::new();
    let store = shop.store();
    shop.begun(&shop.till(), &[cart]);
    told_in_the_plan(&store, 1, cart, GONE);
    let lost = on_the_map(&ticket(&store, 1)).expect("another has the name");
    assert_eq!(lost.may_change, [Scope::LostConcept(cart.into())]);
    assert_eq!(lost.may_change[0].text(), cart);
    for other in [cart, "./", "capabilities/"] {
        let other = scopes(&[other]);
        assert!(shared_places(&lost.may_change, &other).is_empty());
        assert!(shared_places(&other, &lost.may_change).is_empty());
    }
    assert!(shared_places(&lost.may_change, &lost.may_change).is_empty());
    assert!(!lost.may_change[0].covers("capabilities/cart.md"));
}

#[test]
fn a_line_that_is_no_slug_with_a_uid_is_passed_over_and_stays() {
    let shop = Shop::new();
    let store = shop.store();
    shop.begun(&shop.till(), &["capabilities/gift card"]);
    let bad = format!(
        "concept_uids:\n  - capabilities/gift card\n  - src/a.ts {CART}\n  - capabilities/gift card {}\nasked_is:",
        CART.to_uppercase()
    );
    shop.write(1, &shop.text(1).replacen("asked_is:", &bad, 1));
    assert_eq!(ticket(&store, 1).concept_uids, []);
    told_in_the_plan(&store, 1, "capabilities/gift card", CART);
    let uids = ticket(&store, 1).concept_uids;
    let uids: Vec<ConceptUid> = uids.into_iter().map(|one| one.concept).collect();
    assert_eq!(uids, [uid("capabilities/gift card", CART)]);
    assert!(shop.text(1).contains("  - src/a.ts"));
}

#[test]
fn a_rename_reaches_the_tickets_that_name_the_slug_without_a_uid_and_no_other() {
    let shop = Shop::new();
    let store = shop.store();
    let of_a_person = NewTicket {
        written_by: WrittenBy::Person,
        ..asked("nobody took it", &["capabilities/cart"])
    };
    store.begin(&of_a_person).expect("written");
    store
        .begin(&asked("elsewhere", &["src/"]))
        .expect("written");
    shop.begun(&shop.till(), &["src/"]);
    widens(&store, 3, &["capabilities/cart"]);
    store
        .begin(&asked("told", &["capabilities/cart"]))
        .expect("written");
    told_in_the_plan(&store, 4, "capabilities/cart", PAY);
    let untouched = [shop.text(2), shop.text(4)];
    let were = [uid("capabilities/cart", CART)];
    keep_uids(&shop.till(), &were).expect("kept");
    for of in [1, 3] {
        let [told] = &ticket(&store, of).concept_uids[..] else {
            panic!("T-{of} was not told once");
        };
        assert_eq!(told.concept, were[0]);
    }
    assert_eq!([shop.text(2), shop.text(4)], untouched);
    assert_eq!(
        ticket(&store, 3).scope(),
        [scopes(&["src/"]), scopes(&["capabilities/cart"])].concat(),
        "read as it is written"
    );

    let outside = tempfile::tempdir().expect("a folder");
    keep_uids(outside.path(), &were).expect("nothing to keep");
    assert!(matches!(ticket(&store, 1).may_change[0], Scope::Concept(_)));
}

#[test]
fn a_repository_without_a_ticket_gets_no_folder_from_a_rename() {
    let shop = Shop::new();
    let were = [uid("capabilities/cart", CART)];
    keep_uids(&shop.main(), &were).expect("nothing to keep");
    assert!(!shop.tickets().exists());
}

#[test]
fn a_folder_that_only_says_it_belongs_to_a_repository_changes_none_of_its_tickets() {
    let shop = Shop::new();
    shop.begun(&shop.till(), &["capabilities/cart"]);
    let before = shop.text(1);
    let outside = tempfile::tempdir().expect("a folder");
    let link = format!("gitdir: {}\n", shop.main().join(".git").display());
    std::fs::write(outside.path().join(".git"), link).expect("a link");
    let refused = keep_uids(outside.path(), &[uid("capabilities/cart", CART)]);
    assert!(
        matches!(refused, Err(NotWritten::NotThisRepository)),
        "{refused:?}"
    );
    assert_eq!(shop.text(1), before);
}

/// How long another agent waits for a line of its own: `cargo nextest run -p work-tickets --run-ignored all
/// another_agent --no-capture`.
#[test]
#[ignore = "it measures"]
fn how_long_another_agent_waits_while_a_thousand_tickets_are_told() {
    let shop = Shop::new();
    shop.begun(&shop.till(), &["capabilities/cart"]);
    let text = shop.text(1);
    for number in 2..=1001 {
        let number_line = format!("number: {number}\n");
        shop.write(number, &text.replacen("number: 1\n", &number_line, 1));
    }
    let store = shop.store();
    let write = |line: usize| {
        let began = std::time::Instant::now();
        let found = Addition::Found(vec![format!("line {line}")]);
        store.add(number(1), &[found]).expect("written");
        let took = began.elapsed();
        std::thread::sleep(std::time::Duration::from_millis(100));
        took
    };
    let say = |what: &str, mut took: Vec<std::time::Duration>| {
        took.sort_unstable();
        let (count, middle) = (took.len(), took[took.len() / 2]);
        println!(
            "{what}: {count} writes, median {middle:?}, last {:?}",
            took[count - 1]
        );
    };
    say("alone", (0..40).map(write).collect());
    let till = shop.till();
    let began = std::time::Instant::now();
    let telling = std::thread::spawn(move || {
        let _kept = keep_uids(&till, &[uid("capabilities/cart", CART)]);
    });
    std::thread::sleep(std::time::Duration::from_millis(300));
    let mut took = Vec::new();
    while !telling.is_finished() && took.len() < 60 {
        took.push(write(100 + took.len()));
    }
    say("beside", took);
    telling.join().expect("told");
    println!("all told after {:?}", began.elapsed());
}

fn line(from: &str, to: &str) -> Mends {
    let [from, to] = [from, to].map(|place| Scope::of(place).expect("a place"));
    Mends {
        from,
        to,
        seen_in: vec![number(9), number(4)],
    }
}

#[test]
fn the_line_a_ticket_settles_follows_by_uids_of_its_own() {
    let shop = Shop::new();
    let store = shop.store();
    let (cart, mends) = ("capabilities/cart", line("capabilities/cart", "src/api/"));
    let begun = store.begin_mending("say what it needs", &mends, &[uid(cart, CART)], None);
    assert_eq!(begun.expect("written").ticket().mends, Some(mends));
    // The plan of its agent means another concept that has the name by then.
    let taker = Taker {
        agent: None,
        place: store.place_of(&shop.till()).expect("a worktree"),
        began: None,
    };
    let plan = Plan {
        may_change: scopes(&[cart]),
        ..Plan::default()
    };
    store.take(number(1), &taker, &plan).expect("taken");
    told_in_the_plan(&store, 1, cart, PAY);
    let followed = on_the_map(&ticket(&store, 1)).expect("it moved");
    let mends = followed.mends.expect("a line");
    assert_eq!(
        (mends.from.text(), mends.to.text()),
        ("capabilities/basket", "src/api/")
    );
    assert_eq!(followed.may_change, scopes(&[cart]));
}

#[test]
fn a_rename_writes_the_uid_beside_a_line_that_has_none() {
    let shop = Shop::new();
    let store = shop.store();
    let mends = line("src/api/", "capabilities/cart");
    store
        .begin_mending("a", &mends, &[], None)
        .expect("written");
    keep_uids(&shop.main(), &[uid("capabilities/cart", CART)]).expect("kept");
    assert!(
        shop.text(1)
            .contains(&format!("  - capabilities/cart {CART} mends\n"))
    );
    let followed = on_the_map(&ticket(&store, 1)).expect("it moved");
    assert_eq!(
        followed.mends.expect("a line").to.text(),
        "capabilities/basket"
    );
}
