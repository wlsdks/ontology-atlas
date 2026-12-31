//! Which ticket is the one of a branch, who may write in it, and how much of it.

use std::path::Path;
use std::time::Instant;

use work_tickets::{
    Addition, Begun, Close, GitNow, GitSays, MOST_POINTS, Met, NotWritten, Plan, Taker, TicketStore,
};

use crate::shop::{Shop, asked, checked, closed, commit, git, left, number, ticket};

fn taker(store: &TicketStore, folder: &Path) -> Taker {
    Taker {
        began: None,
        agent: Some("codex".into()),
        place: store.place_of(folder).expect("a worktree"),
    }
}

#[test]
fn the_ticket_begun_last_on_a_branch_is_its_open_one_whatever_its_number() {
    let shop = Shop::new();
    let store = shop.store();
    store
        .begin(&asked("a person's", &["src/"]))
        .expect("written");
    shop.begin(&shop.till());
    store
        .add(number(2), &[Addition::Close(closed())])
        .expect("closed");
    shop.began_long_ago(2);
    let till = taker(&store, &shop.till());
    let taken = store.take(number(1), &till, &Plan::default());
    assert!(matches!(taken, Ok(Begun::New(it)) if it.number == number(1)));
    let again = shop.begun(&shop.till(), &["src/"]);
    assert!(matches!(&again, Begun::AlreadyOpen(it) if it.number == number(1)));
    let all = [ticket(&store, 1), ticket(&store, 2)];
    let says = GitNow::of(&store)
        .expect("Git answers")
        .says(&[&all[0], &all[1]]);
    let is_followed = |says: &GitSays| {
        matches!(
            says,
            GitSays::Known {
                is_followed: true,
                ..
            }
        )
    };
    assert_eq!(
        says.iter().map(is_followed).collect::<Vec<_>>(),
        [true, false]
    );
}

#[test]
fn a_ticket_is_not_taken_where_another_stands_open() {
    let shop = Shop::new();
    let store = shop.store();
    store
        .begin(&asked("a person's", &["src/"]))
        .expect("written");
    shop.begin(&shop.till());
    let before = shop.text(1);
    let till = taker(&store, &shop.till());
    let answered = store.take(number(1), &till, &Plan::default());
    assert!(matches!(answered, Ok(Begun::AlreadyOpen(it)) if it.number == number(2)));
    assert_eq!(shop.text(1), before);
    // Once main has the work of the open one, the branch is free.
    commit(&shop.till(), "c", "1");
    git(
        &shop.main(),
        &["merge", "-q", "--no-ff", "--no-edit", "till"],
    );
    let taken = store.take(number(1), &till, &Plan::default());
    assert!(matches!(taken, Ok(Begun::New(it)) if it.number == number(1)));
    assert!(ticket(&store, 2).landed.is_some(), "and it says so");
}

#[test]
fn nothing_is_written_in_a_ticket_nobody_took() {
    let shop = Shop::new();
    let store = shop.store();
    store
        .begin(&asked("a person's", &["src/"]))
        .expect("written");
    let before = shop.text(1);
    let place = store.place_of(&shop.till()).expect("a worktree");
    for more in [
        Addition::Place(place),
        Addition::Close(closed()),
        Addition::Found(vec!["a".into()]),
    ] {
        let refused = store.add(number(1), &[more]);
        assert!(matches!(refused, Err(NotWritten::NotTaken)), "{refused:?}");
    }
    assert_eq!(shop.text(1), before);
}

#[test]
fn as_many_points_as_a_close_can_answer_and_no_more() {
    let points = |count: usize| {
        (0..count)
            .map(|at| format!("point {at}"))
            .collect::<Vec<_>>()
    };
    let shop = Shop::new();
    let store = shop.store();
    let mut new = asked("a", &["src/"]);
    new.plan.done_when = points(MOST_POINTS + 1);
    let refused = store.begin(&new);
    assert!(matches!(refused, Err(NotWritten::TooManyPoints)));
    new.plan.done_when = points(MOST_POINTS - 1);
    store.begin(&new).expect("written");
    let till = taker(&store, &shop.till());
    let plan = |more: &[&str]| Plan {
        done_when: more.iter().map(ToString::to_string).collect(),
        ..Plan::default()
    };
    let more = plan(&["point 1", "one", "two"]);
    let taken = store.take(number(1), &till, &more).expect("taken");
    let last = taken.ticket().done_when.last().expect("a point");
    assert_eq!(
        last.text, "one",
        "the person's stand first, and one had room"
    );
    let close = Close {
        done_when: vec![checked(Met::Met, None); MOST_POINTS],
        ..Close::default()
    };
    let closed = store.add(number(1), &[Addition::Close(close)]);
    let closed = closed.expect("closed").done_when;
    assert_eq!(closed.len(), MOST_POINTS);
    assert!(closed.iter().all(|point| point.met == Met::Met));
}

/// Three bytes for each letter, and every field as long as it may be.
#[test]
fn a_report_in_hangul_fits_in_a_ticket_that_takes_nothing_new() {
    let shop = Shop::new();
    let store = shop.store();
    let mut new = asked("a", &["src/"]);
    new.plan.done_when = (0..MOST_POINTS)
        .map(|at| format!("{at}{}", "가".repeat(290)))
        .collect();
    new.taker = Some(taker(&store, &shop.till()));
    store.begin(&new).expect("written");
    // Each its own, for a line that stands there already is not added again.
    let lines = |of: &str| -> Vec<String> {
        (0..20)
            .map(|at| format!("{of}{at:02}{}", "가".repeat(297)))
            .collect()
    };
    let refused = (0..100).find_map(|at| {
        let found = Addition::Found(vec![format!("{at:02}{}", "가".repeat(298))]);
        store.add(number(1), &[found]).err()
    });
    assert!(matches!(refused, Some(NotWritten::Full)), "{refused:?}");
    let found = ticket(&store, 1).found.len();
    assert!(found < 100, "its bytes ran out, and not its lines: {found}");
    let how = "나".repeat(120);
    let lefts = |of: &str| {
        let label = "다".repeat(40);
        lines(of).iter().map(|line| left(line, &label)).collect()
    };
    let close = Close {
        done_when: vec![checked(Met::Met, Some(&how)); MOST_POINTS],
        did: lines("a"),
        decided: lines("b"),
        left_out: lefts("c"),
        not_checked: lefts("d"),
    };
    let closed = store.add(number(1), &[Addition::Close(close)]);
    let closed = closed.expect("it is closed");
    assert_eq!(closed.did.len(), 20);
    assert_eq!(closed.did[19].text.chars().count(), 300);
    assert_eq!(closed.left().count(), 40);
    assert!(shop.text(1).len() > 64 * 1024);
}

#[test]
fn past_the_deadline_git_is_not_asked_and_the_ticket_is_written() {
    let shop = Shop::new();
    let store = shop.store();
    let (main, till) = (taker(&store, &shop.main()), taker(&store, &shop.till()));
    let past = store.until(Instant::now());
    assert!(GitNow::of(&past).is_err());
    let new = |by: &Taker| {
        let mut new = asked("a", &["src/"]);
        new.taker = Some(by.clone());
        new
    };
    assert!(matches!(past.begin(&new(&till)), Ok(Begun::New(_))));
    let again = past.begin(&new(&till));
    assert!(matches!(again, Ok(Begun::AlreadyOpen(_))));
    assert!(matches!(past.begin(&new(&main)), Ok(Begun::New(_))));
    past.add(number(1), &[Addition::Close(closed())])
        .expect("closed");
    let late = TicketStore::of_until(&shop.main(), Instant::now());
    assert!(late.is_err(), "it does not know the repository");
}

#[test]
fn a_repository_whose_git_folder_is_elsewhere_has_tickets_too() {
    let shop = Shop::new();
    let shared = shop.elsewhere();
    let apart = shop.main().join("apart");
    let as_text = |path: &Path| path.to_str().expect("text").to_string();
    test_git_settings::repository(&apart, &test_git_settings::TESTER);
    let separate = format!("--separate-git-dir={}", as_text(&shared));
    git(&apart, &["init", "-q", &separate]);
    commit(&apart, "a", "1");
    let allowed = ["-c", "protocol.file.allow=always"];
    let add = ["submodule", "--quiet", "add", &as_text(&apart), "sub"].map(String::from);
    let add: Vec<&str> = allowed
        .into_iter()
        .chain(add.iter().map(String::as_str))
        .collect();
    git(&shop.main(), &add);
    let sub = shop.main().join("sub");
    git(&sub, &["config", "user.name", "Tester"]);
    git(&sub, &["config", "user.email", "tester@example.com"]);
    for folder in [apart, sub] {
        let store = TicketStore::of(&folder).expect("a repository");
        let mut new = asked("a", &["src/"]);
        new.taker = Some(taker(&store, &folder));
        let begun = store.begin(&new).expect("written");
        assert_eq!(begun.ticket().folder.as_deref(), Some(folder.as_path()));
        commit(&folder, "c", "1");
        let now = GitNow::of(&store).expect("Git answers");
        let made = now.newest_made(begun.ticket()).expect("its log is read");
        assert_eq!(made, Some(git(&folder, &["rev-parse", "HEAD"])));
    }
}
