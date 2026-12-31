//! What a person, a newer Atlas or something else wrote into the folder of the tickets.

use std::fs;

use work_tickets::{
    Addition, ConceptUid, Found, GitFacts, Landed, Mention, Mentions, Met, NotWritten, Plan, Scope,
    SettledAs, Taker, TicketStore,
};

use crate::shop::{Shop, asked, checked, closed, left, number, ticket};

const BY_HAND: &str = "\
---
format: ontology-atlas-ticket/v1   # do not change
number: 1
id: 0f8c1b7e-7a53-4a8e-9d1c-5b1f0c2d9e11
written_by: agent
began: 2026-12-28T09:12:44Z
priority: 'high: really'
branch: till
folder: /shop/till
asked_is: their_words
may_change:
- capabilities/menu-bar-panel
- src/widgets/menu-bar/
mine:
  - a
---

# Show Mac heat  in the menu bar

A line of my own.

## Asked
show what this Mac spends,
and quickly

## Done when
- [x] heat is shown
* [ ]   right on a Mac with no fan
  a thought of mine

## Notes to myself

1. call  Kim

## Found
- it was the fan
### deeper
- not this
## Left out
- L4 (fan speed; agent): no room at 320 px
- something without a number
";

#[test]
fn what_a_person_wrote_stays_word_for_word_beside_what_is_added() {
    let shop = Shop::new();
    shop.write(1, BY_HAND);
    let store = shop.store();
    let before = ticket(&store, 1);
    assert_eq!(before.asked, "show what this Mac spends, and quickly");
    assert_eq!(before.done_when[1].text, "right on a Mac with no fan");
    let mut close = closed();
    close.left_out = vec![left("not tried", "installed app")];
    store
        .add(
            number(1),
            &[
                Addition::Found(vec!["the sampler answers nothing".into()]),
                Addition::Widen {
                    may_change: vec![Scope::of("src/shared/ui/meter.tsx").expect("a place")],
                    why: "the panel needs the meter".into(),
                },
                Addition::Git(GitFacts {
                    commit: Some("8dfb2fc4db8dfb2fc4db8dfb2fc4db8dfb2fc4db".into()),
                    landed: Some(Landed {
                        commit: "c16586a9b9c16586a9b9c16586a9b9c16586a9b9".into(),
                        at: work_tickets_moment("2026-12-29T08:00:00Z"),
                    }),
                    base: None,
                }),
                Addition::Close(close),
                Addition::Settle {
                    line: before.left_out[0].line,
                    how: SettledAs::NotNeeded,
                },
            ],
        )
        .expect("added");
    let after = shop.text(1);
    // Every line of theirs, in their order. Only the box of a point changes.
    let mut lines = after.lines();
    for line in BY_HAND.lines() {
        let line = line.replace("* [ ] ", "* [?] ");
        assert!(
            lines.any(|kept| kept == line),
            "{line:?} is not in\n{after}"
        );
    }
    let ticket = ticket(&store, 1);
    assert_eq!(ticket.found.len(), 3);
    assert_eq!(ticket.widened[0].why, "the panel needs the meter");
    assert_eq!(ticket.scope().len(), 3);
    let ids = ticket.left().map(|left| left.line.to_string());
    assert_eq!(ids.collect::<Vec<_>>(), ["L4", "L5"]);
    assert_eq!(ticket.open_lines().count(), 1);
    assert_eq!(
        ticket.landed.expect("landed").at,
        work_tickets_moment("2026-12-29T08:00:00Z")
    );
}

fn work_tickets_moment(text: &str) -> Option<atlas_contract::Moment> {
    atlas_contract::Moment::parse(text)
}

#[test]
fn a_point_without_a_word_on_how_it_was_checked_is_read() {
    let shop = Shop::new();
    shop.write(1, BY_HAND);
    let points = ticket(&shop.store(), 1).done_when;
    assert_eq!((points[0].met, points[1].met), (Met::Met, Met::NotMet));
    assert!(points.iter().all(|point| point.checks.is_empty()));
}

#[test]
fn a_word_on_how_a_point_was_checked_is_kept_with_its_time_and_the_newest_counts() {
    let shop = Shop::new();
    shop.begin(&shop.till());
    let store = shop.store();
    let close = |first: Option<&str>| {
        let mut close = closed();
        close.done_when[0] = checked(Met::Met, first);
        let closed = store.add(number(1), &[Addition::Close(close)]);
        closed.expect("closed").done_when
    };
    let how =
        |points: &[work_tickets::DoneWhen]| points[0].last_check().cloned().expect("checked").how;
    assert_eq!(how(&close(None)), None);
    let told = close(Some("rail-icons.spec.ts passes"));
    assert_eq!(how(&told).as_deref(), Some("rail-icons.spec.ts passes"));
    // Closed again without a word, it says no less than before.
    let again = close(None);
    assert_eq!(again, told);
    assert_eq!(again[1].last_check(), None);
}

#[test]
fn a_point_is_checked_while_the_work_goes_on_and_each_look_at_it_is_kept() {
    let shop = Shop::new();
    shop.begin(&shop.till());
    let store = shop.store();
    let check = |point: usize, met: Met, how: &str| {
        let checked = checked(met, Some(how));
        store.add(number(1), &[Addition::Check { point, checked }])
    };
    let hows = |ticket: &work_tickets::Ticket, at: usize| -> Vec<String> {
        let checks = ticket.done_when[at].checks.iter();
        checks.filter_map(|check| check.how.clone()).collect()
    };
    let first = check(2, Met::Met, "seen on a fanless Mac").expect("checked");
    assert_eq!(first.closed, None);
    assert_eq!(
        (first.done_when[0].met, first.done_when[1].met),
        (Met::NotMet, Met::Met)
    );
    assert!(first.done_when[0].checks.is_empty());

    check(2, Met::NotMet, "the last change broke it").expect("taken back");
    // The same words once more are a new look, at what stands now.
    check(2, Met::Met, "seen on a fanless Mac").expect("checked again");
    let last = check(1, Met::Met, "seen in the app").expect("the other point");
    assert_eq!(
        hows(&last, 1),
        [
            "seen on a fanless Mac",
            "the last change broke it",
            "seen on a fanless Mac"
        ]
    );
    assert_eq!(hows(&last, 0), ["seen in the app"]);
    assert!(last.done_when.iter().all(|point| point.met == Met::Met));

    let before = shop.text(1);
    for past in [0, 3] {
        let refused = check(past, Met::Met, "there is none");
        assert!(matches!(refused, Err(NotWritten::NoSuchPoint(2))));
    }
    assert_eq!(shop.text(1), before);
}

#[test]
fn a_newer_ticket_is_kept_as_it_is() {
    stays_as_it_is(&BY_HAND.replace("ticket/v1", "ticket/v2"), &Found::Newer);
}

#[test]
fn a_damaged_ticket_is_kept_as_it_is() {
    for text in [
        BY_HAND.replace("ontology-atlas-ticket/v1", "a-note/v1"),
        BY_HAND.replace("number: 1", "number: 2"),
        BY_HAND.replace("began: 2026", "began: long ago 2026"),
        "no frontmatter\n".to_string(),
        String::new(),
    ] {
        stays_as_it_is(&text, &Found::Damaged);
    }
}

/// Nothing writes, removes or sets aside what this build does not read.
#[track_caller]
fn stays_as_it_is(text: &str, is: &Found) {
    let shop = Shop::new();
    shop.write(1, text);
    let store = shop.store();
    assert_eq!(&store.read(number(1)).expect("read"), is, "{text}");
    let place = store.place_of(&shop.till()).expect("a worktree");
    let taker = Taker {
        began: None,
        agent: None,
        place,
    };
    let refusals = [
        store
            .add(number(1), &[Addition::Found(vec!["a".into()])])
            .map(drop),
        store.take(number(1), &taker, &Plan::default()).map(drop),
        store.remove(number(1)).map(drop),
    ];
    for refused in refusals {
        let is_named = match is {
            Found::Newer => matches!(refused, Err(NotWritten::Newer)),
            _ => matches!(refused, Err(NotWritten::Damaged)),
        };
        assert!(is_named, "{refused:?}");
    }
    assert_eq!(shop.text(1), text);
    let begun = store
        .begin(&asked("a", &["src/"]))
        .expect("the next is written");
    assert_eq!(begun.ticket().number, number(2));
    let left: Vec<_> = fs::read_dir(shop.tickets()).expect("listed").collect();
    assert_eq!(left.len(), 4, "the two, the lock and the last number");
}

#[cfg(unix)]
#[test]
fn a_folder_that_leads_elsewhere_is_refused() {
    use std::os::unix::fs::symlink;
    for linked in ["ontology-atlas", "ontology-atlas/tickets"] {
        let shop = Shop::new();
        let elsewhere = shop.elsewhere();
        fs::create_dir(&elsewhere).expect("a folder");
        let link = shop.main().join(".git").join(linked);
        fs::create_dir_all(link.parent().expect("a folder")).expect("folders");
        symlink(&elsewhere, &link).expect("a link");
        let store = shop.store();
        let begun = store.begin(&asked("a", &["src/"]));
        assert!(matches!(begun, Err(NotWritten::Io(_))), "{begun:?}");
        assert!(store.newest(1).is_err());
        assert!(store.read(number(1)).is_err());
        assert_eq!(fs::read_dir(&elsewhere).expect("listed").count(), 0);
    }
    // A ticket that is a link is read as damaged, and what it leads to stays.
    let shop = Shop::new();
    let elsewhere = shop.elsewhere();
    fs::write(&elsewhere, BY_HAND).expect("a file");
    fs::create_dir_all(shop.tickets()).expect("folders");
    symlink(&elsewhere, shop.tickets().join("T-1.md")).expect("a link");
    let store = shop.store();
    assert_eq!(store.read(number(1)).expect("read"), Found::Damaged);
    assert!(
        store
            .add(number(1), &[Addition::Found(vec!["a".into()])])
            .is_err()
    );
    assert_eq!(fs::read_to_string(&elsewhere).expect("it stays"), BY_HAND);
}

#[cfg(unix)]
#[test]
fn only_the_person_reads_the_tickets() {
    use std::os::unix::fs::PermissionsExt;
    let shop = Shop::new();
    shop.begin(&shop.till());
    let mode = |path: &std::path::Path| fs::metadata(path).expect("there").permissions().mode();
    let ours = shop.tickets();
    for folder in [ours.as_path(), ours.parent().expect("a folder")] {
        assert_eq!(mode(folder) & 0o777, 0o700);
    }
    for file in ["T-1.md", ".lock", ".last"] {
        assert_eq!(mode(&ours.join(file)) & 0o777, 0o600, "{file}");
    }
}

#[test]
fn a_folder_without_git_and_one_of_another_repository_have_no_ticket_here() {
    let shop = Shop::new();
    fs::create_dir(shop.elsewhere()).expect("a folder");
    let without = TicketStore::of(&shop.elsewhere());
    assert!(matches!(without, Err(NotWritten::NoRepository)));
    let store = shop.store();
    let refused = store.place_of(&shop.elsewhere());
    assert!(matches!(refused, Err(NotWritten::NotThisRepository)));
    // It says of itself that it belongs here.
    let pointer = format!("gitdir: {}\n", shop.main().join(".git").display());
    fs::write(shop.elsewhere().join(".git"), pointer).expect("a pointer");
    let refused = store.place_of(&shop.elsewhere());
    assert!(
        matches!(refused, Err(NotWritten::NotThisRepository)),
        "{refused:?}"
    );
}

#[test]
fn a_kind_of_writer_only_a_later_atlas_knows_is_read_as_an_agent() {
    for writer in ["written_by: schedule\n", ""] {
        let shop = Shop::new();
        shop.write(1, &BY_HAND.replace("written_by: agent\n", writer));
        let read = ticket(&shop.store(), 1);
        assert_eq!(read.written_by, work_tickets::WrittenBy::Agent);
        let found = Addition::Found(vec!["a".into()]);
        shop.store().add(number(1), &[found]).expect("written");
        assert!(shop.text(1).contains(writer));
    }
}

/// Run against the build of 2026-12-31 before it knew these keys, it passed as it stands here.
#[test]
fn what_a_ticket_says_of_the_line_it_settles_stays_beside_whatever_is_added() {
    const KEYS: &str = "\
mends:
  - capabilities/menu-bar-panel
  - src/widgets/menu-bar/
seen_in:
  - T-41
  - T-38
concept_uids:
  - capabilities/menu-bar-panel 01890f3e-7b5d-4c0a-8f14-123456789abc mends
";
    let shop = Shop::new();
    shop.write(
        1,
        &BY_HAND.replacen("mine:\n", &format!("{KEYS}mine:\n"), 1),
    );
    let store = shop.store();
    let menu = "capabilities/menu-bar-panel";
    let uid = ConceptUid::of(menu, "11890f3e-7b5d-4c0a-8f14-123456789abc").expect("a uid");
    let added = store.add(
        number(1),
        &[
            Addition::Found(vec!["the sampler answers nothing".into()]),
            Addition::Widen {
                may_change: vec![Scope::of(menu).expect("a place")],
                why: "the panel needs it".into(),
            },
            Addition::ConceptUids {
                uids: vec![uid],
                of: Mentions::Just(Mention::Plan),
            },
            Addition::Place(store.place_of(&shop.till()).expect("a place")),
            Addition::Close(closed()),
        ],
    );
    added.expect("added");
    let after = shop.text(1);
    let mut lines = after.lines();
    for line in KEYS.lines() {
        assert!(
            lines.any(|kept| kept == line),
            "{line:?} is not in\n{after}"
        );
    }
}
