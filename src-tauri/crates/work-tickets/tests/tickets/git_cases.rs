//! Sixteen ways a piece of work goes, each with what a person would say is true of it at the end, and
//! what the store says. In two it is wrong, and they are planted as such.

use std::path::Path;

use work_tickets::{
    Addition, AgentNow, Begun, GitFacts, GitNow, GitSays, Ticket, TicketState, state,
};

use crate::shop::{Shop, commit, commit_with, git, ticket};

/// What Atlas does each time it looks: the newest commit made in the work, and the commit of main that
/// has it, go into the ticket.
fn look(shop: &Shop, of: u32) {
    let store = shop.store();
    let now = GitNow::of(&store).expect("Git answers");
    let mut standing = ticket(&store, of);
    let made = now.newest_made(&standing).expect("the log is read");
    if made.is_some() {
        standing.commit.clone_from(&made);
    }
    let facts = GitFacts {
        commit: made,
        landed: now.landed(&standing, &[]).expect("main is read"),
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

const CASES: [Case; 14] = [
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
