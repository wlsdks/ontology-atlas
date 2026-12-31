//! The ways a piece of work goes, each with what a person would say is true of it at the end, and
//! what the store says. In two it is wrong, and they are planted as such.

use std::path::Path;

use atlas_contract::Moment;
use work_tickets::{
    Addition, AgentNow, Begun, GitFacts, GitNow, GitSays, Landed, Ticket, TicketState, state,
};

use crate::shop::{Shop, commit, commit_with, git, git_at, ticket};

/// What Atlas does each time it looks: the branch the work moved to, the newest commit made in the work, and the commit of main that
/// has it, go into the ticket.
fn look(shop: &Shop, of: u32) {
    let store = shop.store();
    let now = GitNow::of(&store).expect("Git answers");
    let mut standing = ticket(&store, of);
    if let Some(place) = store.moved_to(&now, &standing) {
        let moved = store.add(standing.number, &[Addition::Place(place)]);
        standing = moved.expect("written");
    }
    let made = now.newest_made(&standing).expect("the log is read");
    if made.is_some() {
        standing.commit.clone_from(&made);
    }
    let facts = GitFacts {
        commit: made,
        landed: now.landed(&standing, &[]).expect("main is read").known(),
        base: None,
    };
    let number = standing.number;
    store.add(number, &[Addition::Git(facts)]).expect("written");
}

fn stands(shop: &Shop, of: u32) -> TicketState {
    let store = shop.store();
    let read = store.newest(10).expect("listed");
    let tickets: Vec<Ticket> = read
        .into_iter()
        .map(|(number, _)| ticket(&store, number.get()))
        .collect();
    let all: Vec<&Ticket> = tickets.iter().collect();
    let says = GitNow::of(&store).expect("Git answers").says(&all);
    let at = all
        .iter()
        .position(|it| it.number.get() == of)
        .expect("there");
    state(all[at], says[at], AgentNow::NobodySeen)
}

fn drop_the_worktree(shop: &Shop) {
    let till = shop.till();
    let folder = till.to_str().expect("text");
    git(&shop.main(), &["worktree", "remove", "--force", folder]);
    git(&shop.main(), &["branch", "-q", "-D", "till"]);
}

struct Work<'a> {
    shop: &'a Shop,
    main: &'a Path,
    till: &'a Path,
}

impl Work<'_> {
    /// Begins the ticket, makes one commit and looks.
    fn one_commit(&self) {
        self.shop.begin(self.till);
        commit(self.till, "c", "1");
        look(self.shop, 1);
    }

    fn merge(&self) {
        git(self.main, &["merge", "-q", "--no-ff", "--no-edit", "till"]);
    }

    fn squash(&self) {
        git(self.main, &["merge", "-q", "--squash", "till"]);
        git(self.main, &["commit", "-qm", "squashed"]);
    }
}

type Case = (&'static str, u32, TicketState, fn(&Work<'_>));

const CASES: [Case; 17] = [
    ("nothing made yet", 1, TicketState::NotBegun, |work| {
        work.shop.begin(work.till);
        look(work.shop, 1);
    }),
    (
        "main pulled in, nothing made",
        1,
        TicketState::NotBegun,
        |work| {
            work.shop.begin(work.till);
            commit(work.main, "b", "2");
            git(work.till, &["merge", "-q", "--ff-only", "main"]);
            look(work.shop, 1);
        },
    ),
    ("commits, not merged", 1, TicketState::AtRest, |work| {
        work.one_commit();
    }),
    (
        "merged with a merge commit",
        1,
        TicketState::Merged,
        |work| {
            work.one_commit();
            commit(work.main, "b", "2");
            work.merge();
        },
    ),
    ("merged by moving main up", 1, TicketState::Merged, |work| {
        work.one_commit();
        git(work.main, &["merge", "-q", "--ff-only", "till"]);
    }),
    ("merged, branch deleted", 1, TicketState::Merged, |work| {
        work.one_commit();
        work.merge();
        drop_the_worktree(work.shop);
    }),
    (
        "squashed where main moved, branch deleted",
        1,
        TicketState::Merged,
        |work| {
            work.one_commit();
            commit(work.till, "c2", "1");
            look(work.shop, 1);
            commit(work.main, "b", "2");
            work.squash();
            drop_the_worktree(work.shop);
            look(work.shop, 1);
        },
    ),
    (
        "rebased here, then main moved up",
        1,
        TicketState::Merged,
        |work| {
            work.shop.begin(work.till);
            commit(work.till, "c", "1");
            commit(work.main, "b", "2");
            git(work.till, &["rebase", "-q", "main"]);
            look(work.shop, 1);
            git(work.main, &["merge", "-q", "--ff-only", "till"]);
        },
    ),
    (
        "two commits rebased by the server",
        1,
        TicketState::Merged,
        |work| {
            work.one_commit();
            commit(work.till, "c2", "1");
            look(work.shop, 1);
            commit(work.main, "b", "2");
            git(work.main, &["cherry-pick", "main..till"]);
            drop_the_worktree(work.shop);
            look(work.shop, 1);
        },
    ),
    ("deleted, nothing merged", 1, TicketState::Gone, |work| {
        work.one_commit();
        drop_the_worktree(work.shop);
        look(work.shop, 1);
    }),
    (
        "branch used again: the first",
        1,
        TicketState::Merged,
        |work| {
            work.one_commit();
            work.merge();
            work.shop.begin(work.till);
            commit(work.till, "d", "1");
            look(work.shop, 2);
        },
    ),
    (
        "branch used again: the second",
        2,
        TicketState::AtRest,
        |work| {
            work.one_commit();
            work.merge();
            work.shop.begin(work.till);
            commit(work.till, "d", "1");
            look(work.shop, 2);
        },
    ),
    ("worked on main itself", 1, TicketState::Merged, |work| {
        work.shop.begin(work.main);
        commit(work.main, "c", "1");
        look(work.shop, 1);
    }),
    (
        "branch made after the ticket",
        1,
        TicketState::AtRest,
        |work| {
            work.shop.begin(work.main);
            git(work.main, &["switch", "-q", "-c", "heat"]);
            commit(work.main, "c", "1");
            look(work.shop, 1);
        },
    ),
    (
        "branch made after the ticket, merged",
        1,
        TicketState::Merged,
        |work| {
            work.shop.begin(work.main);
            git(work.main, &["switch", "-q", "-c", "heat"]);
            commit(work.main, "c", "1");
            look(work.shop, 1);
            git(work.main, &["switch", "-q", "main"]);
            commit(work.main, "b", "2");
            git(work.main, &["merge", "-q", "--no-ff", "--no-edit", "heat"]);
        },
    ),
    (
        "never looked at, and its branch used again",
        1,
        TicketState::Merged,
        |work| {
            work.shop.begin(work.till);
            commit(work.till, "c", "1");
            commit(work.main, "b", "2");
            work.merge();
            work.shop.begin(work.till);
        },
    ),
    (
        "on main, only pulled what was made here before",
        1,
        TicketState::NotBegun,
        |work| {
            commit(work.main, "x", "1");
            let made = git(work.main, &["rev-parse", "HEAD"]);
            git(work.main, &["reset", "-q", "--hard", "HEAD^"]);
            work.shop.begin(work.main);
            git(work.main, &["merge", "-q", "--ff-only", &made]);
            look(work.shop, 1);
        },
    ),
];

fn found(case: fn(&Work<'_>), of: u32) -> TicketState {
    let shop = Shop::new();
    let (main, till) = (shop.main(), shop.till());
    case(&Work {
        shop: &shop,
        main: &main,
        till: &till,
    });
    stands(&shop, of)
}

#[test]
fn a_ticket_stands_where_its_work_does() {
    let wrong = CASES.iter().filter_map(|(name, of, is, case)| {
        let said = found(*case, *of);
        (said != *is).then(|| format!("{name}: {is:?}, and it says {said:?}"))
    });
    let wrong: Vec<String> = wrong.collect();
    assert!(wrong.is_empty(), "{wrong:#?}");
}

/// Merged is true in both. With the branch goes its log, the only thing that tied the commits to the
/// ticket: hence *Gone* says that nothing was seen in main, and not that nothing was merged.
#[test]
fn two_misses_are_known_of_a_commit_made_after_the_last_look() {
    let amended = found(
        |work| {
            work.one_commit();
            commit_with(work.till, "c", "2", &["--amend"]);
            work.merge();
            drop_the_worktree(work.shop);
        },
        1,
    );
    let first = found(
        |work| {
            work.shop.begin(work.till);
            look(work.shop, 1);
            commit(work.till, "c", "1");
            work.merge();
            drop_the_worktree(work.shop);
        },
        1,
    );
    assert_eq!((amended, first), (TicketState::Gone, TicketState::Gone));
}

#[test]
fn the_landing_is_written_with_its_time_and_goes_when_the_work_goes_on() {
    let shop = Shop::new();
    let (main, till) = (shop.main(), shop.till());
    let work = Work {
        shop: &shop,
        main: &main,
        till: &till,
    };
    work.one_commit();
    commit(&main, "b", "2");
    work.merge();
    let merge = git(&main, &["log", "-1", "--format=%H %ct"]);
    commit(&main, "later", "1");
    look(&shop, 1);
    let landed = ticket(&shop.store(), 1).landed.expect("it landed");
    let at = landed.at.expect("its time").epoch_ms() / 1000;
    assert_eq!(format!("{} {at}", landed.commit), merge);

    commit(&till, "more", "1");
    look(&shop, 1);
    assert_eq!(ticket(&shop.store(), 1).landed, None);
    assert_eq!(stands(&shop, 1), TicketState::AtRest);
}

#[test]
fn a_squash_is_named_by_the_commit_that_brought_it() {
    let shop = Shop::new();
    let (main, till) = (shop.main(), shop.till());
    let work = Work {
        shop: &shop,
        main: &main,
        till: &till,
    };
    work.one_commit();
    commit(&main, "b", "2");
    look(&shop, 1);
    assert_eq!(
        ticket(&shop.store(), 1).landed,
        None,
        "not before it landed"
    );
    work.squash();
    let squash = git(&main, &["rev-parse", "HEAD"]);
    commit(&main, "b", "3");
    look(&shop, 1);
    let landed = ticket(&shop.store(), 1).landed.expect("it landed");
    assert_eq!(landed.commit, squash);
}

#[test]
fn a_worktree_without_a_branch_is_followed_by_its_folder() {
    let shop = Shop::new();
    git(&shop.till(), &["checkout", "-q", "--detach"]);
    shop.begin(&shop.till());
    commit(&shop.till(), "c", "1");
    look(&shop, 1);
    assert_eq!(stands(&shop, 1), TicketState::AtRest);
    let head = git(&shop.till(), &["rev-parse", "HEAD"]);
    git(
        &shop.main(),
        &["merge", "-q", "--no-ff", "--no-edit", &head],
    );
    assert_eq!(stands(&shop, 1), TicketState::Merged);
}

/// Closed or not, it says Merged, and that there was no report is another fact.
#[test]
fn a_ticket_nobody_closed_is_merged_all_the_same() {
    let shop = Shop::new();
    let (main, till) = (shop.main(), shop.till());
    let work = Work {
        shop: &shop,
        main: &main,
        till: &till,
    };
    work.one_commit();
    work.merge();
    assert_eq!(stands(&shop, 1), TicketState::Merged);
    assert_eq!(ticket(&shop.store(), 1).closed, None);
}

#[test]
fn a_running_agent_is_told_of_and_never_hides_a_merge() {
    let shop = Shop::new();
    let mut ticket = shop.begin(&shop.till());
    let known = |is_in_main| GitSays::Known {
        is_in_main,
        is_there: true,
        is_followed: true,
    };
    let stands = |ticket: &Ticket, git, agent| state(ticket, git, agent);
    for (agent, is) in [
        (AgentNow::Works, TicketState::Working),
        (AgentNow::WaitsForYou, TicketState::WaitsForYou),
        (AgentNow::NobodySeen, TicketState::NotBegun),
        (AgentNow::NotKnown, TicketState::NotBegun),
    ] {
        assert_eq!(stands(&ticket, known(false), agent), is);
        assert_eq!(stands(&ticket, known(true), agent), TicketState::Merged);
        assert_eq!(
            stands(&ticket, GitSays::NotKnown, agent),
            TicketState::NotKnown
        );
    }
    ticket.folder = None;
    let not_taken = stands(&ticket, known(false), AgentNow::Works);
    assert_eq!(not_taken, TicketState::NotTaken);
}

#[test]
fn an_open_ticket_of_the_branch_is_answered_and_not_doubled() {
    let shop = Shop::new();
    shop.begin(&shop.till());
    commit(&shop.till(), "c", "1");
    for _ in 0..2 {
        let again = shop.begun(&shop.till(), &["docs/"]);
        assert!(matches!(&again, Begun::AlreadyOpen(open) if open.number.get() == 1));
    }
    assert_eq!(shop.store().numbers().expect("listed").len(), 1);
    // Another branch has its own.
    let other = shop.worktree("other");
    assert_eq!(shop.begin(&other).number.get(), 2);
}

fn branch_of(shop: &Shop, of: u32) -> Option<String> {
    ticket(&shop.store(), of).branch
}

#[test]
fn a_ticket_goes_along_only_to_a_branch_that_has_its_work_and_no_other_ticket() {
    let shop = Shop::new();
    let (main, till) = (shop.main(), shop.till());
    shop.begin(&till);
    shop.began_long_ago(1);
    commit(&till, "c", "1");
    // In the middle of a rebase no branch is checked out.
    git(&till, &["checkout", "-q", "--detach"]);
    look(&shop, 1);
    assert_eq!(branch_of(&shop, 1).as_deref(), Some("till"));
    // It was made from main, and has nothing of this work.
    git(&till, &["switch", "-q", "-c", "unrelated", "main"]);
    look(&shop, 1);
    assert_eq!(branch_of(&shop, 1).as_deref(), Some("till"));
    git(&till, &["switch", "-q", "-c", "on-top", "till"]);
    look(&shop, 1);
    assert_eq!(branch_of(&shop, 1).as_deref(), Some("on-top"));
    // The next work has a ticket of its own there.
    git(&till, &["switch", "-q", "-c", "next"]);
    assert_eq!(shop.begin(&till).number.get(), 2);
    look(&shop, 1);
    assert_eq!(branch_of(&shop, 1).as_deref(), Some("on-top"));
    // Once main has the work, a new branch is the next work's.
    git(&main, &["merge", "-q", "--no-ff", "--no-edit", "on-top"]);
    git(&till, &["switch", "-q", "-c", "after", "main"]);
    look(&shop, 1);
    assert_eq!(branch_of(&shop, 1).as_deref(), Some("on-top"));
    assert_eq!(stands(&shop, 1), TicketState::Merged);
}

/// The names of all objects the repository has.
fn objects(shop: &Shop) -> String {
    let all = ["cat-file", "--batch-all-objects", "--batch-check"];
    git(&shop.main(), &all)
}

#[test]
fn a_merge_that_is_only_tried_leaves_nothing_in_the_repository() {
    let shop = Shop::new();
    let (main, till) = (shop.main(), shop.till());
    shop.begin(&till);
    commit(&till, "c", "1");
    look(&shop, 1);
    // Main moved on beside the squash, so that the tree of the trial is a new one before it.
    commit(&main, "c", "0");
    git(&main, &["rm", "-q", "c"]);
    git(&main, &["commit", "-qm", "gone"]);
    commit(&main, "b", "2");
    git(&main, &["merge", "-q", "--squash", "till"]);
    git(&main, &["commit", "-qm", "squashed"]);
    let before = objects(&shop);
    look(&shop, 1);
    assert!(ticket(&shop.store(), 1).landed.is_some(), "it was tried");
    assert_eq!(objects(&shop), before);
}

#[test]
fn work_that_main_was_moved_up_to_landed_when_it_moved_and_not_when_it_was_made() {
    let shop = Shop::new();
    let (main, till) = (shop.main(), shop.till());
    shop.begin(&till);
    commit(&till, "mine", "1");
    let made = git(&till, &["log", "-1", "--format=%ct"]);
    let made: i64 = made.parse().expect("seconds");
    git_at(&main, made + 3600, &["merge", "-q", "--ff-only", "till"]);
    git_at(
        &main,
        made + 7200,
        &["commit", "-q", "--allow-empty", "-m", "later"],
    );
    look(&shop, 1);
    let landed = ticket(&shop.store(), 1).landed.expect("main has it");
    let at = landed.at.expect("its time").epoch_ms() / 1000;
    assert_eq!(at, made + 3600);
}

#[test]
fn a_merge_that_main_was_moved_up_to_landed_when_it_moved_and_one_that_was_fetched_when_it_was_made()
 {
    for (branch, waited) in [("together", 3600), ("origin/together", 0)] {
        let shop = Shop::new();
        let (main, till) = (shop.main(), shop.till());
        shop.begin(&till);
        commit(&till, "mine", "1");
        let base = git(&main, &["rev-parse", "HEAD"]);
        git(&main, &["merge", "-q", "--no-ff", "--no-edit", "till"]);
        let merge = git(&main, &["rev-parse", "HEAD"]);
        let kind = if waited == 0 { "remotes" } else { "heads" };
        let name = format!("refs/{kind}/{branch}");
        git(&main, &["update-ref", &name, &merge]);
        // As if the merge had been made on that branch.
        git(&main, &["reset", "-q", "--hard", &base]);
        std::fs::remove_file(main.join(".git/logs/refs/heads/main")).expect("a log");
        let made = git(&main, &["log", "-1", "--format=%ct", &merge]);
        let made: i64 = made.parse().expect("seconds");
        git_at(&main, made + 3600, &["merge", "-q", "--ff-only", branch]);
        look(&shop, 1);
        let landed = ticket(&shop.store(), 1).landed.expect("main has it");
        let at = landed.at.expect("its time").epoch_ms() / 1000;
        assert_eq!((landed.commit, at), (merge, made + waited), "{branch}");
    }
}

#[test]
fn work_that_main_was_moved_up_to_without_a_log_landed_when_it_was_seen_and_once() {
    let shop = Shop::new();
    let (main, till) = (shop.main(), shop.till());
    shop.begin(&till);
    shop.began_long_ago(1);
    commit(&till, "mine", "1");
    let made = git(&till, &["log", "-1", "--format=%ct"]);
    let made = made.parse::<i64>().expect("seconds") - 3600;
    git_at(&till, made, &["commit", "-q", "--amend", "--no-edit"]);
    git(&main, &["merge", "-q", "--ff-only", "till"]);
    std::fs::remove_file(main.join(".git/logs/refs/heads/main")).expect("a log");
    look(&shop, 1);
    let landed = || ticket(&shop.store(), 1).landed.expect("main has it");
    let seen = landed();
    let at = seen.at.expect("its time").epoch_ms() / 1000;
    assert!(at > made + 1800, "{at} {made}");
    commit(&main, "theirs", "1");
    look(&shop, 1);
    assert_eq!(landed(), seen);
    let an_hour_later = seen
        .at
        .and_then(|at| Moment::at_epoch_ms(at.epoch_ms() + 3_600_000));
    let seen_later = GitFacts {
        landed: Some(Landed {
            at: an_hour_later,
            ..seen.clone()
        }),
        ..GitFacts::default()
    };
    let number = ticket(&shop.store(), 1).number;
    let added = shop.store().add(number, &[Addition::Git(seen_later)]);
    added.expect("written");
    assert_eq!(landed(), seen);
}

#[test]
fn a_file_only_main_changed_is_not_of_the_work() {
    let shop = Shop::new();
    let (main, till) = (shop.main(), shop.till());
    shop.begin(&till);
    shop.began_long_ago(1);
    commit(&main, "theirs", "1");
    git(&till, &["merge", "-q", "--no-edit", "main"]);
    commit(&till, "mine", "1");
    std::fs::write(till.join("new"), "1").expect("a file");
    let store = shop.store();
    let begun = ticket(&store, 1);
    let sorted = |names: Option<std::collections::HashSet<String>>| {
        let mut names: Vec<String> = names.expect("known").into_iter().collect();
        names.sort();
        names
    };
    let now = GitNow::of(&store).expect("Git answers");
    let since = now.changed_since_start(&begun).expect("Git answers");
    assert_eq!(sorted(since), ["mine", "new", "theirs"]);
    let own = now.changed_beside_main(&begun).expect("Git answers");
    assert_eq!(sorted(own), ["mine", "new"]);
    // Main has it all now, and can take nothing away.
    git(&main, &["merge", "-q", "--ff-only", "till"]);
    let now = GitNow::of(&store).expect("Git answers");
    let own = now.changed_beside_main(&begun).expect("Git answers");
    assert_eq!(sorted(own), ["mine", "new", "theirs"]);
}
