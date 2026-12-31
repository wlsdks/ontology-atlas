//! What is written, what is not, and what goes with a removal.

use std::path::Path;

use masked_words::written_secrets::{KNOWN, whole};
use work_tickets::{
    Addition, Begun, Close, GitFacts, GitNow, NotWritten, Plan, Scope, Taker, Ticket, TicketStore,
    WrittenBy, may_change_the_same,
};

use crate::shop::{Shop, asked, closed, commit, git, left, number, scopes, ticket};

#[test]
fn a_ticket_reads_back_as_it_was_written() {
    let shop = Shop::new();
    let ticket_begun = shop.begin(&shop.till());
    let read = ticket(&shop.store(), 1);
    assert_eq!(read, ticket_begun);
    assert_eq!(read.branch.as_deref(), Some("till"));
    assert_eq!(read.folder.as_deref(), Some(shop.till().as_path()));
    assert_eq!(read.title, "show what this Mac spends");
    assert_eq!(read.may_change, [Scope::Path("src/".into())]);
}

#[test]
fn places_and_words_that_must_not_change_are_kept_apart() {
    let shop = Shop::new();
    let mut new = asked("a", &["src/"]);
    new.plan.must_not_change = scopes(&["mcp/", "capabilities/menu-bar"]);
    new.plan.must_not = vec!["change the public contract".into()];
    shop.store().begin(&new).expect("written");
    let read = ticket(&shop.store(), 1);
    assert_eq!(read.must_not_change, new.plan.must_not_change);
    assert_eq!(read.must_not, new.plan.must_not);
}

#[test]
fn no_secret_reaches_the_disk_whatever_field_it_is_in() {
    for (text, secret) in KNOWN
        .iter()
        .map(|(text, secret)| (whole(text), whole(secret)))
    {
        let shop = Shop::new();
        let mut new = asked(&text, &["src/"]);
        new.title = Some(text.clone());
        new.plan.must_not = vec![text.clone()];
        new.plan.done_when.push(text.clone());
        let store = shop.store();
        new.taker = Some(Taker {
            began: None,
            agent: Some(text.clone()),
            place: store.place_of(&shop.till()).expect("a worktree"),
        });
        store.begin(&new).expect("written");
        let mut close = Close {
            did: vec![text.clone()],
            decided: vec![text.clone()],
            left_out: vec![left(&text, &text)],
            not_checked: vec![left(&text, "a")],
            ..closed()
        };
        close.done_when.push(close.done_when[0].clone());
        close.done_when[0].how = Some(text.clone());
        let widen = Addition::Widen {
            may_change: scopes(&["docs/"]),
            why: text.clone(),
        };
        let more = [
            Addition::Found(vec![text.clone()]),
            widen,
            Addition::Close(close),
        ];
        store.add(number(1), &more).expect("added");
        let found = Addition::Found(vec!["a".into()]);
        let by = format!("codex {text}");
        store.add_as(number(1), Some(&by), &[found]).expect("added");
        let kept = shop.text(1);
        assert!(
            !kept.contains(&secret),
            "{text:?} left {secret:?} in\n{kept}"
        );
    }
}

#[test]
fn a_number_is_not_given_again_after_a_removal() {
    let shop = Shop::new();
    let store = shop.store();
    for _ in 0..3 {
        store.begin(&asked("a", &["src/"])).expect("written");
    }
    let text = shop.text(3);
    let removed = store.remove(number(3)).expect("removed");
    assert!(matches!(
        store.read(number(3)),
        Err(NotWritten::NoSuchTicket)
    ));
    let next = store.begin(&asked("b", &["src/"])).expect("written");
    assert_eq!(next.ticket().number, number(4));
    store.put_back(&removed).expect("put back");
    assert_eq!(shop.text(3), text);
    assert!(store.put_back(&removed).is_err(), "it stands there already");
}

/// The lock file and the last number may be lost, as with a copy of the tickets alone.
#[test]
fn the_highest_file_counts_where_the_last_number_is_lost() {
    let shop = Shop::new();
    let store = shop.store();
    store.begin(&asked("a", &["src/"])).expect("written");
    for torn in ["", "many", "-3", "99999999999"] {
        std::fs::write(shop.tickets().join(".last"), torn).expect("written over");
        let next = store.begin(&asked("a", &["src/"])).expect("written");
        assert_eq!(
            next.ticket().number.get() as usize,
            store.numbers().expect("listed").len()
        );
    }
}

#[test]
fn a_ticket_a_person_wrote_is_taken_once() {
    let shop = Shop::new();
    let store = shop.store();
    let mut new = asked("show the heat", &["docs/"]);
    new.written_by = WrittenBy::Person;
    let written = store.begin(&new).expect("written").ticket().clone();
    assert_eq!(written.began, None, "nobody works on it");
    let by = |folder: &Path| Taker {
        began: None,
        agent: Some("codex".into()),
        place: store.place_of(folder).expect("a worktree"),
    };
    let plan = Plan {
        may_change: scopes(&["src/"]),
        done_when: vec!["heat is shown".into(), "it is quick".into()],
        ..Plan::default()
    };
    let taken = store
        .take(number(1), &by(&shop.till()), &plan)
        .expect("taken");
    let Begun::New(taken) = taken else {
        panic!("nobody had it");
    };
    assert_eq!(taken.scope().len(), 2);
    let points = taken.done_when.iter().map(|point| point.text.as_str());
    let points: Vec<&str> = points.collect();
    assert_eq!(
        points,
        ["heat is shown", "right with no fan", "it is quick"]
    );
    assert!(taken.start.is_some());
    assert!(taken.began.is_some());
    assert_eq!(taken.written, written.written);
    let again = store
        .take(number(1), &by(&shop.main()), &plan)
        .expect("answered");
    assert!(matches!(again, Begun::AlreadyOpen(it) if it == taken));
}

#[test]
fn an_answer_for_another_number_of_points_writes_nothing() {
    let shop = Shop::new();
    shop.begin(&shop.till());
    let before = shop.text(1);
    let mut close = closed();
    close.done_when.pop();
    let more = [Addition::Found(vec!["a".into()]), Addition::Close(close)];
    let refused = shop.store().add(number(1), &more);
    assert!(
        matches!(refused, Err(NotWritten::NotItsPoints(2))),
        "{refused:?}"
    );
    assert_eq!(shop.text(1), before);
}

#[test]
fn a_full_ticket_takes_no_finding_and_still_a_report() {
    let shop = Shop::new();
    shop.begin(&shop.till());
    let store = shop.store();
    let lines = Addition::Found((0..100).map(|at| format!("a{at}")).collect());
    store.add(number(1), &[lines]).expect("a hundred fit");
    let one_more = store.add(number(1), &[Addition::Found(vec!["b".into()])]);
    assert!(matches!(one_more, Err(NotWritten::Full)));
    store
        .add(number(1), &[Addition::Close(closed())])
        .expect("closed");
}

#[test]
fn a_branch_with_a_quote_mark_in_its_name_is_read_back_as_it_was_written() {
    let shop = Shop::new();
    shop.begin(&shop.main());
    let odd = "feat/a`b\",\n## Settled\n- x";
    for branch in [odd, "till"] {
        let mut place = shop.store().place_of(&shop.till()).expect("a worktree");
        place.branch = Some(branch.to_string());
        let moved = shop.store().add(number(1), &[Addition::Place(place)]);
        assert!(moved.expect("moved").settled.is_empty());
    }
    let ticket = ticket(&shop.store(), 1);
    let went_on: Vec<_> = ticket
        .went_on
        .iter()
        .map(|it| (it.branch.as_str(), it.from.as_deref()))
        .collect();
    assert_eq!(went_on, [(odd, Some("main")), ("till", Some(odd))]);
}

#[test]
fn work_that_moves_to_another_worktree_takes_its_ticket_along() {
    let shop = Shop::new();
    shop.begin(&shop.main());
    let store = shop.store();
    let place = store.place_of(&shop.till()).expect("a worktree");
    let moved = store
        .add(number(1), &[Addition::Place(place)])
        .expect("moved");
    assert_eq!(moved.branch.as_deref(), Some("till"));
    let went_on: Vec<_> = moved
        .went_on
        .iter()
        .map(|it| (it.branch.as_str(), it.from.as_deref()))
        .collect();
    assert_eq!(went_on, [("till", Some("main"))]);
    assert!(matches!(
        shop.begun(&shop.till(), &["src/"]),
        Begun::AlreadyOpen(_)
    ));
    assert!(matches!(shop.begun(&shop.main(), &["src/"]), Begun::New(_)));
}

/// The numbers and places of the tickets that the one of `folder` is warned of.
fn warned_of(folder: &Path, number: u32) -> Vec<(u32, Vec<String>)> {
    warned_with(folder, number, |_| Vec::new())
}

fn warned_with(
    folder: &Path,
    number: u32,
    paths_of: impl Fn(&str) -> Vec<Scope>,
) -> Vec<(u32, Vec<String>)> {
    // From its own worktree, as its agent does.
    let store = TicketStore::of(folder).expect("the same store");
    let mine = ticket(&store, number);
    let all: Vec<Ticket> = (1..number).map(|other| ticket(&store, other)).collect();
    let all: Vec<&Ticket> = all.iter().collect();
    let says = |others: &[&Ticket]| GitNow::of(&store).expect("Git answers").says(others);
    let shared = may_change_the_same(&mine, &all, paths_of, says).into_iter();
    shared
        .map(|it| (it.ticket.number.get(), it.places))
        .collect()
}

#[test]
fn a_ticket_of_another_worktree_with_the_same_place_is_told_until_main_has_its_work() {
    let shop = Shop::new();
    shop.begun(&shop.till(), &["src/widgets/menu-bar/", "docs/"]);
    let other = shop.worktree("other");
    shop.begun(&other, &["src/widgets/menu-bar/panel.ts"]);
    let place = "src/widgets/menu-bar/panel.ts".to_string();
    // Before anything is committed.
    assert_eq!(warned_of(&other, 2), [(1, vec![place])]);

    commit(&shop.till(), "src/widgets/menu-bar/panel.ts", "1");
    let store = shop.store();
    let made = GitNow::of(&store).expect("Git answers");
    let made = made
        .newest_made(&ticket(&store, 1))
        .expect("the log is read");
    let facts = GitFacts {
        commit: made,
        ..GitFacts::default()
    };
    store
        .add(number(1), &[Addition::Git(facts)])
        .expect("written");
    assert_eq!(warned_of(&other, 2).len(), 1, "committed and not in main");
    git(
        &shop.main(),
        &["merge", "-q", "--no-ff", "--no-edit", "till"],
    );
    assert_eq!(warned_of(&other, 2), []);
}

#[test]
fn a_ticket_of_other_places_is_not_told() {
    let shop = Shop::new();
    shop.begun(&shop.till(), &["src/widgets/menu/"]);
    let other = shop.worktree("other");
    shop.begun(&other, &["src/widgets/menu-bar/"]);
    assert_eq!(warned_of(&other, 2), []);
}

#[test]
fn a_concept_meets_the_files_the_map_gives_it() {
    let shop = Shop::new();
    shop.begun(
        &shop.till(),
        &["capabilities/menu-bar", "capabilities/both"],
    );
    let other = shop.worktree("other");
    shop.begun(&other, &["src/menu-bar/panel.ts", "capabilities/both"]);
    let map = |slug: &str| match slug {
        "capabilities/menu-bar" => scopes(&["src/menu-bar/"]),
        _ => scopes(&["src/both.ts"]),
    };
    let both = "capabilities/both".to_string();
    let panel = "src/menu-bar/panel.ts".to_string();
    assert_eq!(
        warned_with(&other, 2, map),
        [(1, vec![both.clone(), panel])]
    );
    assert_eq!(warned_of(&other, 2), [(1, vec![both])], "without a map");
}
