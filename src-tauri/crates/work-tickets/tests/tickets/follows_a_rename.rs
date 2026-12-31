//! A ticket that names a concept by slug, once the map calls the concept something else.

use work_tickets::{
    Addition, ConceptUid, Named, NewTicket, NewestTickets, NotWritten, Plan, Scope, Ticket,
    TicketStore, WrittenBy,
};

use crate::shop::{Shop, asked, number, scopes, ticket};

const CART: &str = "01890f3e-7b5d-4c0a-8f14-123456789abc";
const PAY: &str = "11890f3e-7b5d-4c0a-8f14-123456789abc";

fn uid(slug: &str, uid: &str) -> ConceptUid {
    ConceptUid::of(slug, uid).expect("a slug and its uid")
}

fn names(store: &TicketStore, of: u32, uids: &[ConceptUid], named: Named) {
    let uids = uids.to_vec();
    let more = [Addition::ConceptUids { uids, named }];
    store.add(number(of), &more).expect("written");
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
        (CART, slug) if slug != "capabilities/basket" => Some("capabilities/basket".into()),
        (PAY, slug) if slug != "capabilities/cart" => Some("capabilities/cart".into()),
        _ => None,
    })
}

#[test]
fn a_uid_stands_beside_the_words_of_the_ticket_and_leaves_them_as_they_are() {
    let shop = Shop::new();
    let store = shop.store();
    shop.begun(&shop.till(), &["capabilities/cart", "src/"]);
    let before = shop.text(1);
    let of_another = uid("capabilities/pay", PAY);
    let both = [uid("capabilities/cart", CART), of_another];
    names(&store, 1, &both, Named::Before);
    let line = format!("concept_uids:\n  - capabilities/cart {CART}\n");
    let after = shop.text(1);
    assert_eq!(after.replace(&line, ""), before);
    assert_ne!(after, before);
    names(&store, 1, &both, Named::JustNow);
    assert_eq!(shop.text(1), after, "it stands once");
    assert_eq!(ticket(&store, 1).concept_uids, both[..1]);
    assert!(ticket(&store, 1).concepts_without_uid().is_empty());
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
    let told = ticket(&store, 1);
    assert_eq!(on_the_map(&told), None, "it has no uid");
    names(&store, 1, &[uid("capabilities/cart", CART)], Named::Before);
    let told = ticket(&store, 1);
    assert_eq!(told.may_change[0].text(), "capabilities/cart");
    let followed = on_the_map(&told).expect("it moved");
    assert_eq!(
        followed.may_change,
        scopes(&["capabilities/basket", "src/"])
    );
    assert_eq!(followed.must_not_change, scopes(&["capabilities/basket"]));
}

#[test]
fn a_slug_another_concept_took_means_that_one_only_where_it_was_named_since() {
    let shop = Shop::new();
    let store = shop.store();
    shop.begun(&shop.till(), &["capabilities/cart"]);
    names(&store, 1, &[uid("capabilities/cart", CART)], Named::Before);
    names(&store, 1, &[uid("capabilities/cart", PAY)], Named::Before);
    assert_eq!(ticket(&store, 1).concept_uids.len(), 1);
    widens(&store, 1, &["capabilities/cart"]);
    names(&store, 1, &[uid("capabilities/cart", PAY)], Named::JustNow);
    let followed = on_the_map(&ticket(&store, 1)).expect("it moved");
    assert_eq!(followed.may_change, scopes(&["capabilities/basket"]));
    assert_eq!(followed.scope_added(), scopes(&["capabilities/cart"]));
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
    names(
        &store,
        1,
        &[uid("capabilities/gift card", CART)],
        Named::Before,
    );
    let told = ticket(&store, 1);
    assert_eq!(told.concept_uids, [uid("capabilities/gift card", CART)]);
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
    names(&store, 4, &[uid("capabilities/cart", PAY)], Named::Before);
    let untouched = [shop.text(2), shop.text(4)];
    let were = [uid("capabilities/cart", CART)];
    keep_uids(&shop.till(), &were).expect("kept");
    for of in [1, 3] {
        assert_eq!(ticket(&store, of).concept_uids, were, "T-{of}");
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
