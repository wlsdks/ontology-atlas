//! The tickets of a throwaway repository, read with a real Git.
#![expect(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    clippy::indexing_slicing,
    clippy::panic,
    clippy::unwrap_used,
    reason = "the repositories are made by the plain Git, and the kept file is damaged by hand"
)]

mod measure;
mod rewrites;
mod shop;

use std::cell::Cell;

use ticket_ties::{Changed, FileKind, GitFailed, NotRead};

use shop::{Commits, Shop, files};

const NEVER: &str = "1111111111111111111111111111111111111111";

#[test]
fn what_a_squash_and_a_rebase_landed_is_told_by_the_tickets_own_commits() {
    let shop = Shop::new();
    let base = shop.git(&["rev-parse", "HEAD"]);
    shop.git(&["switch", "-qc", "one"]);
    shop.commit("src/one.ts", "one");
    let one = shop.commit("src/more.ts", "more");
    shop.git(&["switch", "-qc", "two", "main"]);
    let two = shop.commit("src/two.ts", "two");
    shop.git(&["switch", "-q", "main"]);
    shop.commit("src/other.ts", "another's work");
    shop.git(&["merge", "-q", "--squash", "one"]);
    shop.git(&["commit", "-qm", "squash"]);
    let squash = shop.git(&["rev-parse", "HEAD"]);
    shop.git(&["cherry-pick", "two"]);
    let rebased = shop.git(&["rev-parse", "HEAD"]);
    let landed = |commit, landed| Commits {
        base: Some(&base),
        commit: Some(commit),
        landed: Some(landed),
    };
    shop.ticket(1, &["src/one.ts"], landed(&one, &squash));
    shop.ticket(2, &["src/two.ts"], landed(&two, &rebased));
    let ties = shop.ties();
    let [first, second] = &ties.tickets[..] else {
        panic!("{ties:?}");
    };
    assert_eq!(files(&ties, first), ["src/more.ts", "src/one.ts"]);
    assert_eq!(files(&ties, second), ["src/two.ts"]);
    assert_eq!(first.landed.as_ref().unwrap().commit, squash);
    assert_eq!(first.first_scope[0].scope.text(), "src/one.ts");
}

#[test]
fn a_moved_file_has_both_names_and_each_file_its_kind() {
    let shop = Shop::new();
    let base = shop.commit("src/old name.ts", &"a line\n".repeat(40));
    std::fs::rename(
        shop.top().join("src/old name.ts"),
        shop.top().join("src/새 이름.ts"),
    )
    .unwrap();
    shop.commit("messages/ko.json", "{}");
    shop.commit("src/pay.test.ts", "test");
    let commit = shop.commit("docs/pay.md", "text");
    let commits = Commits {
        base: Some(&base),
        commit: Some(&commit),
        landed: None,
    };
    shop.ticket(1, &["src/"], commits);
    let ties = shop.ties();
    let tie = &ties.tickets[0];
    let all = [
        "docs/pay.md",
        "messages/ko.json",
        "src/old name.ts",
        "src/pay.test.ts",
        "src/새 이름.ts",
    ];
    assert_eq!(files(&ties, tie), all);
    let Changed::Files(ids) = &tie.changed else {
        panic!("{tie:?}");
    };
    let code = ids.iter().filter(|id| ties.kind(**id) == FileKind::Code);
    let mut code: Vec<&str> = code.map(|id| ties.path(*id)).collect();
    code.sort_unstable();
    assert_eq!(code, ["src/old name.ts", "src/새 이름.ts"]);
}

#[test]
fn only_a_ticket_whose_file_is_another_is_read_again() {
    let shop = Shop::new();
    let base = shop.git(&["rev-parse", "HEAD"]);
    let commit = shop.commit("src/one.ts", "one");
    let commits = Commits {
        base: Some(&base),
        commit: Some(&commit),
        landed: None,
    };
    for number in 1..=5 {
        shop.ticket(number, &["src/"], commits);
    }
    let (first, reads) = shop.ties_and_reads();
    assert_eq!((first.tickets.len(), reads), (5, 5));
    let (again, reads) = shop.ties_and_reads();
    assert_eq!((again.tickets, reads), (first.tickets, 0));

    shop.ticket(3, &["src/", "docs/"], commits);
    std::fs::remove_file(shop.file_of(5)).unwrap();
    let (ties, reads) = shop.ties_and_reads();
    let numbers: Vec<u32> = ties.tickets.iter().map(|tie| tie.number.get()).collect();
    assert_eq!((numbers, reads), (vec![1, 2, 3, 4], 1));
    assert_eq!(ties.tickets[2].first_scope.len(), 2);
    assert_eq!(files(&ties, &ties.tickets[2]), ["src/one.ts"]);
}

#[test]
fn a_ticket_whose_commits_are_not_all_known_or_not_in_git_says_so() {
    let shop = Shop::new();
    let base = shop.git(&["rev-parse", "HEAD"]);
    let commit = shop.commit("src/one.ts", "one");
    let pair = |base, commit| Commits {
        base,
        commit: Some(commit),
        landed: None,
    };
    shop.ticket(1, &["src/"], pair(None, &commit));
    shop.ticket(2, &["src/"], pair(Some(NEVER), &commit));
    shop.ticket(3, &["src/"], pair(Some(&base), NEVER));
    shop.ticket(4, &["src/"], pair(Some(&base), &commit));
    shop.ticket(5, &["src/"], pair(Some(&commit), &commit));
    let ties = shop.ties();
    let changed: Vec<&Changed> = ties.tickets.iter().map(|tie| &tie.changed).collect();
    assert_eq!(changed[0], &Changed::NotKnown);
    assert_eq!(changed[1..3], [&Changed::NotInGit; 2]);
    assert_eq!(files(&ties, &ties.tickets[3]), ["src/one.ts"]);
    assert_eq!(files(&ties, &ties.tickets[4]), Vec::<String>::new());
    // Atlas wrote the first one's base since.
    shop.ticket(1, &["src/"], pair(Some(&base), &commit));
    let ties = shop.ties();
    assert_eq!(files(&ties, &ties.tickets[0]), ["src/one.ts"]);
}

#[test]
fn what_git_failed_to_tell_is_asked_again() {
    let shop = Shop::new();
    let base = shop.git(&["rev-parse", "HEAD"]);
    let commit = shop.commit("src/one.ts", "one");
    let commits = Commits {
        base: Some(&base),
        commit: Some(&commit),
        landed: None,
    };
    let store = shop.store();
    let watch = ticket_ties::Watch {
        stop: &|| false,
        progress: &|_| {},
    };
    let (head, away) = (shop.top().join(".git/HEAD"), shop.root.path().join("HEAD"));
    for number in 1..=2 {
        shop.ticket(number, &["src/"], commits);
        std::fs::rename(&head, &away).unwrap();
        let failed = ticket_ties::read(&store, &shop.cache(), &watch).unwrap();
        std::fs::rename(&away, &head).unwrap();
        assert!(failed.git_failed.is_some());
        assert_eq!(failed.tickets.last().unwrap().changed, Changed::NotKnown);
        let (ties, reads) = shop.ties_and_reads();
        assert!(ties.git_failed.is_none());
        assert_eq!(files(&ties, ties.tickets.last().unwrap()), ["src/one.ts"]);
        assert_eq!(reads, 0);
    }
}

#[test]
fn a_commit_that_came_with_a_fetch_is_found() {
    let shop = Shop::new();
    let base = shop.git(&["rev-parse", "HEAD"]);
    let other = shop.root.path().join("other");
    shop::git(shop.root.path(), &["clone", "-q", "shop", "other"]);
    test_git_settings::repository(&other, &test_git_settings::TESTER);
    std::fs::write(other.join("new.ts"), "new").unwrap();
    shop::git(&other, &["add", "-A"]);
    shop::git(&other, &["commit", "-qm", "new"]);
    let commit = shop::git(&other, &["rev-parse", "HEAD"]);
    let commits = Commits {
        base: Some(&base),
        commit: Some(&commit),
        landed: None,
    };
    shop.ticket(1, &["src/"], commits);
    assert_eq!(shop.ties().tickets[0].changed, Changed::NotInGit);
    let written = std::fs::metadata(shop.kept_file()).unwrap().modified();
    assert_eq!(shop.ties().tickets[0].changed, Changed::NotInGit);
    let again = std::fs::metadata(shop.kept_file()).unwrap().modified();
    assert_eq!(written.unwrap(), again.unwrap());
    shop.git(&["fetch", "-q", other.to_str().unwrap()]);
    let ties = shop.ties();
    assert_eq!(files(&ties, &ties.tickets[0]), ["new.ts"]);
}

#[test]
fn a_clone_without_trees_tells_of_the_tickets_it_can() {
    let shop = Shop::new();
    let base = shop.git(&["rev-parse", "HEAD"]);
    let known = shop.commit("src/one.ts", "one");
    let lost = shop.commit("src/two.ts", "two");
    let tree = shop.git(&["rev-parse", "HEAD^{tree}"]);
    let (folder, name) = tree.split_at(2);
    std::fs::remove_file(shop.top().join(".git/objects").join(folder).join(name)).unwrap();
    for (number, commit) in [(1, &known), (2, &lost), (3, &known)] {
        let commits = Commits {
            base: Some(&base),
            commit: Some(commit),
            landed: None,
        };
        shop.ticket(number, &["src/"], commits);
    }
    let ties = shop.ties();
    assert!(ties.git_failed.is_none());
    assert_eq!(files(&ties, &ties.tickets[0]), ["src/one.ts"]);
    assert_eq!(ties.tickets[1].changed, Changed::NotInGit);
    assert_eq!(files(&ties, &ties.tickets[2]), ["src/one.ts"]);
}

/// Takes a folder's list of files out of Git, as a damaged disk does.
fn lose_tree(shop: &Shop, tree: &str) {
    let tree = shop.git(&["rev-parse", tree]);
    let (folder, name) = tree.split_at(2);
    std::fs::remove_file(shop.top().join(".git/objects").join(folder).join(name)).unwrap();
}

#[test]
fn a_pair_git_has_and_cannot_compare_is_not_said_to_be_gone() {
    let shop = Shop::new();
    let base = shop.git(&["rev-parse", "HEAD"]);
    let known = shop.commit("lib/one.ts", "one");
    let broken = shop.commit("src/two.ts", "two");
    lose_tree(&shop, "HEAD:src");
    for (number, commit) in [(1, &known), (2, &broken), (3, &known)] {
        let commits = Commits {
            base: Some(&base),
            commit: Some(commit),
            landed: None,
        };
        shop.ticket(number, &["src/"], commits);
    }
    for _look in 1..=2 {
        let ties = shop.ties();
        assert!(matches!(ties.git_failed, Some(GitFailed::Compare(1))));
        assert_eq!(files(&ties, &ties.tickets[0]), ["lib/one.ts"]);
        assert_eq!(ties.tickets[1].changed, Changed::NotKnown);
        assert_eq!(files(&ties, &ties.tickets[2]), ["lib/one.ts"]);
    }
}

#[test]
fn a_look_ends_after_a_few_broken_pairs_and_the_next_goes_on_behind_them() {
    let shop = Shop::new();
    let base = shop.git(&["rev-parse", "HEAD"]);
    let known = shop.commit("lib/one.ts", "one");
    let broken: Vec<String> = (1..=12)
        .map(|n| shop.commit("src/two.ts", &n.to_string()))
        .collect();
    for commit in &broken {
        lose_tree(&shop, &format!("{commit}:src"));
    }
    for (number, commit) in (1..).zip(broken.iter().chain([&known])) {
        let commits = Commits {
            base: Some(&base),
            commit: Some(commit),
            landed: None,
        };
        shop.ticket(number, &["src/"], commits);
    }
    let is_told = || {
        let ties = shop.ties();
        assert!(matches!(ties.git_failed, Some(GitFailed::Compare(5))));
        matches!(ties.tickets[12].changed, Changed::Files(_))
    };
    assert_eq!([is_told(), is_told(), is_told()], [false, false, true]);
}

#[test]
fn a_submodule_counts_whatever_the_files_checked_out_say_of_it() {
    let shop = Shop::new();
    let start = shop.git(&["rev-parse", "HEAD"]);
    let points_at = |commit: &str| {
        let row = format!("160000,{commit},sub");
        shop.git(&["update-index", "--add", "--cacheinfo", &row]);
        shop.git(&["commit", "-qm", "sub"]);
        shop.git(&["rev-parse", "HEAD"])
    };
    let base = points_at(&start);
    let commit = points_at(&base);
    let ignores = "[submodule \"sub\"]\n\tpath = sub\n\turl = ./sub\n\tignore = all\n";
    std::fs::write(shop.top().join(".gitmodules"), ignores).unwrap();
    let commits = Commits {
        base: Some(&base),
        commit: Some(&commit),
        landed: None,
    };
    shop.ticket(1, &["src/"], commits);
    let ties = shop.ties();
    assert_eq!(files(&ties, &ties.tickets[0]), ["sub"]);
}

#[test]
fn a_scope_with_a_place_that_cannot_be_kept_is_none_and_costs_other_tickets_nothing() {
    let shop = Shop::new();
    shop.ticket(
        1,
        &["src/", "./C:/x", "./ /etc", "./ /"],
        Commits::default(),
    );
    shop.ticket(2, &["docs/"], Commits::default());
    let first = shop.ties().tickets;
    let count = |of: usize| first[of].first_scope.len();
    assert_eq!((first.len(), count(0) + count(1)), (2, 1));
    let (again, reads) = shop.ties_and_reads();
    assert_eq!((again.tickets, reads), (first, 0));
}

#[test]
fn a_kept_file_that_was_cut_or_changed_is_made_again() {
    let shop = Shop::new();
    let base = shop.git(&["rev-parse", "HEAD"]);
    let commit = shop.commit("src/one.ts", "one");
    let commits = Commits {
        base: Some(&base),
        commit: Some(&commit),
        landed: None,
    };
    shop.ticket(1, &["src/"], commits);
    let right = shop.ties().tickets;
    let whole = std::fs::read_to_string(shop.kept_file()).unwrap();
    let cut = whole[..whole.len() / 2].to_string();
    let of_no_file = whole.replace("{\"are\":[0]}", "{\"are\":[7]}");
    let of_another = whole.replacen("\"repository\":\"", "\"repository\":\"/x", 1);
    for damaged in [cut, of_no_file, of_another, String::new()] {
        assert_ne!(damaged, whole);
        std::fs::write(shop.kept_file(), damaged).unwrap();
        let (ties, reads) = shop.ties_and_reads();
        assert_eq!((&ties.tickets, reads), (&right, 1));
        assert_eq!(std::fs::read_to_string(shop.kept_file()).unwrap(), whole);
    }
}

#[test]
fn a_ticket_of_a_newer_atlas_and_a_damaged_one_are_counted_and_tried_again() {
    let shop = Shop::new();
    shop.ticket(1, &["src/"], Commits::default());
    shop.ticket(2, &["src/"], Commits::default());
    shop.ticket(3, &["src/"], Commits::default());
    let newer = std::fs::read_to_string(shop.file_of(2)).unwrap();
    let newer = newer.replace("ontology-atlas-ticket/v1", "ontology-atlas-ticket/v2");
    std::fs::write(shop.file_of(2), newer).unwrap();
    std::fs::write(shop.file_of(3), "no ticket").unwrap();
    for reads in [3, 2] {
        let (ties, read) = shop.ties_and_reads();
        let unread: Vec<u32> = ties.unread.iter().map(|number| number.get()).collect();
        assert_eq!((ties.tickets.len(), unread, read), (1, vec![2, 3], reads));
    }
}

#[test]
fn a_reader_that_was_stopped_goes_on_where_it_was() {
    let shop = Shop::new();
    for number in 1..=6 {
        shop.ticket(number, &["src/"], Commits::default());
    }
    let read = Cell::new(0);
    let told = shop.watched(&|| read.get() == 4, &|now| read.set(now.read));
    assert!(matches!(told, Err(NotRead::Stopped)));
    let (ties, reads) = shop.ties_and_reads();
    assert_eq!((ties.tickets.len(), reads), (6, 2));
}

#[test]
fn where_nothing_can_be_kept_the_tickets_are_read_all_the_same() {
    let shop = Shop::new();
    shop.ticket(1, &["src/"], Commits::default());
    std::fs::write(shop.cache(), "a file in the folder's place").unwrap();
    let ties = shop.watched(&|| false, &|_| {}).unwrap();
    assert_eq!(ties.tickets.len(), 1);
    assert!(ties.not_kept.is_some());
}

#[test]
fn two_repositories_and_two_worktrees_of_one() {
    let (one, other) = (Shop::new(), Shop::new());
    one.ticket(1, &["src/"], Commits::default());
    other.ticket(1, &["docs/"], Commits::default());
    other.ticket(2, &["docs/"], Commits::default());
    assert_eq!(one.ties().tickets.len(), 1);
    let worktree = one.root.path().join("beside");
    one.git(&["worktree", "add", "-q", worktree.to_str().unwrap()]);
    let beside = work_tickets::TicketStore::of(&worktree).unwrap();
    let watch = ticket_ties::Watch {
        stop: &|| false,
        progress: &|_| panic!("it is kept already"),
    };
    let ties = ticket_ties::read(&beside, &one.cache(), &watch).unwrap();
    assert_eq!(ties.tickets.len(), 1);
    let others = ticket_ties::read(
        &other.store(),
        &one.cache(),
        &ticket_ties::Watch {
            stop: &|| false,
            progress: &|_| {},
        },
    );
    assert_eq!(others.unwrap().tickets.len(), 2);
    let kept = std::fs::read_dir(one.cache().join("ticket-ties/5")).unwrap();
    assert_eq!(kept.count(), 2);
}

#[test]
fn a_repository_without_tickets_leaves_no_file() {
    let shop = Shop::new();
    assert!(shop.ties().tickets.is_empty());
    assert!(!shop.cache().exists());
}

/// Of `work-tickets`' own form: the slug, its uid and, of a widening, its time.
const CARD: &str = "01890f3e-7b5d-4c0a-8f14-123456789abc";
const COINS: &str = "11890f3e-7b5d-4c0a-8f14-123456789abc";

#[test]
fn which_concept_a_place_meant_is_kept_with_it() {
    let shop = Shop::new();
    shop.ticket(1, &["capabilities/pay", "src/"], Commits::default());
    let widened = "2026-12-29T15:00:00Z";
    let text = std::fs::read_to_string(shop.file_of(1)).unwrap();
    let uids = format!(
        "concept_uids:\n  - capabilities/pay {CARD}\n  - capabilities/pay {COINS} {widened}\n---\n# Work"
    );
    let text = text.replacen("---\n# Work", &uids, 1)
        + &format!("\n## Widened\n\n- {widened} `capabilities/pay`: the coins too\n");
    std::fs::write(shop.file_of(1), text).unwrap();
    for reads in [1, 0] {
        let (ties, read) = shop.ties_and_reads();
        let tie = &ties.tickets[0];
        let uids = |places: &[ticket_ties::Meant]| -> Vec<Option<String>> {
            places.iter().map(|place| place.uid.clone()).collect()
        };
        assert_eq!(uids(&tie.first_scope), [Some(CARD.to_string()), None]);
        assert_eq!(uids(&tie.wider[0].places), [Some(COINS.to_string())]);
        assert_eq!(read, reads);
    }
}

#[test]
fn the_line_a_ticket_settles_is_kept_with_what_its_ends_meant() {
    let shop = Shop::new();
    let settles = |number: u32, ends: &str| {
        shop.ticket(number, &["src/"], Commits::default());
        let keys =
            format!("mends:\n{ends}concept_uids:\n  - capabilities/pay {CARD} mends\n---\n# Work");
        let text = std::fs::read_to_string(shop.file_of(number)).unwrap();
        std::fs::write(shop.file_of(number), text.replacen("---\n# Work", &keys, 1)).unwrap();
    };
    settles(1, "  - capabilities/pay\n  - api/\n");
    settles(2, "  - ./C:/x\n  - api/\n");
    settles(3, "  - api/\n");
    for reads in [3, 0] {
        let (ties, read) = shop.ties_and_reads();
        let [from, to] = ties.tickets[0].mends.as_ref().unwrap();
        assert_eq!(
            (from.scope.text(), from.uid.as_deref()),
            ("capabilities/pay", Some(CARD))
        );
        assert_eq!((to.scope.text(), to.uid.as_deref()), ("api/", None));
        assert!(ties.tickets[1..].iter().all(|tie| tie.mends.is_none()));
        assert_eq!(read, reads);
    }
}

#[test]
fn where_a_worktree_stood_and_when_its_agent_closed_the_ticket_are_kept() {
    let shop = Shop::new();
    shop.ticket(1, &["src/"], Commits::default());
    let start = shop.git(&["rev-parse", "HEAD"]);
    let text = std::fs::read_to_string(shop.file_of(1)).unwrap();
    let more = format!("closed: 2026-12-30T10:00:00Z\nstart: {start}\nagent: ");
    let text = text.replacen("agent: ", &more, 1);
    std::fs::write(shop.file_of(1), text).unwrap();
    for reads in [1, 0] {
        let (ties, read) = shop.ties_and_reads();
        assert_eq!(ties.tickets[0].start.as_ref(), Some(&start));
        let closed = atlas_contract::Moment::parse("2026-12-30T10:00:00Z");
        assert_eq!(ties.tickets[0].closed, closed);
        assert_eq!(read, reads);
    }
}

#[test]
fn what_every_build_kept_of_a_repository_goes_and_of_another_one_stays() {
    let (shop, other) = (Shop::new(), Shop::new());
    shop.ticket(1, &["src/"], Commits::default());
    other.ticket(1, &["src/"], Commits::default());
    shop.ties();
    let watch = ticket_ties::Watch {
        stop: &|| false,
        progress: &|_| {},
    };
    ticket_ties::read(&other.store(), &shop.cache(), &watch).unwrap();
    let shared = shop.store().shared().to_path_buf();
    let name = confined_files::sha256_hex(shared.to_string_lossy().as_bytes());
    let file = |format: &str| {
        let folder = shop.cache().join("ticket-ties").join(format);
        folder.join(format!("{}.json", &name[..32]))
    };
    std::fs::create_dir(shop.cache().join("ticket-ties/1")).unwrap();
    std::fs::copy(file("5"), file("1")).unwrap();
    // No build made this one.
    std::fs::write(shop.cache().join("ticket-ties/.DS_Store"), "").unwrap();
    ticket_ties::forget(&shop.cache(), &shared).unwrap();
    assert!(!file("1").exists() && !file("5").exists());
    std::fs::write(file("1"), "").unwrap();
    std::fs::write(file("5"), "").unwrap();
    // One in the place of a kept file cannot go.
    std::fs::create_dir_all(file("0")).unwrap();
    assert!(ticket_ties::forget(&shop.cache(), &shared).is_err());
    assert!(!file("1").exists() && !file("5").exists());
    let left = std::fs::read_dir(shop.cache().join("ticket-ties/5")).unwrap();
    assert_eq!(left.count(), 1);
    ticket_ties::forget(&shop.root.path().join("no cache"), &shared).unwrap();
    ticket_ties::forget_all(&shop.cache()).unwrap();
    assert!(!shop.cache().join("ticket-ties").exists());
    ticket_ties::forget_all(&shop.cache()).unwrap();
}

#[test]
fn a_newer_ticket_ties_file_is_kept_as_it_is() {
    let shop = Shop::new();
    shop.ticket(1, &["src/"], Commits::default());
    shop.ties();
    let newer = "{\"format\":6,\"what\":\"only a newer Atlas knows\"}";
    std::fs::write(shop.kept_file(), newer).unwrap();
    let ties = shop.watched(&|| false, &|_| {}).unwrap();
    assert_eq!(ties.tickets.len(), 1);
    assert!(ties.not_kept.is_some());
    assert_eq!(std::fs::read_to_string(shop.kept_file()).unwrap(), newer);
}
