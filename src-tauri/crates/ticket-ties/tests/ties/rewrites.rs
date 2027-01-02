//! Which later ticket rewrote how many lines of a ticket, in repositories where that is known beforehand.

use std::cell::Cell;
use std::ops::RangeInclusive;

use ticket_ties::{NotRead, Progress, Rewrites, Watch, Work, kept_rewrites, read_rewrites};
use work_tickets::TicketNumber;

use crate::NEVER;
use crate::shop::{Commits, Shop, text_of};

/// Lines no two of which are alike, so that only their number ties a line to the next version.
fn lines(of: &str, numbers: RangeInclusive<u32>) -> String {
    numbers.map(|n| format!("{of} line {n}\n")).collect()
}

struct Planted<'a> {
    number: u32,
    base: &'a str,
    commit: &'a str,
    /// The commit on main, and the hour it came there.
    landed: Option<(&'a str, u32)>,
}

impl Shop {
    fn plant(&self, work: &Planted<'_>) {
        let commits = Commits {
            base: Some(work.base),
            commit: Some(work.commit),
            landed: work.landed.map(|(commit, _)| commit),
        };
        let began = format!("began: 2026-12-29T{:02}:", work.number % 24);
        let mut text =
            text_of(work.number, &["src/"], commits).replace("began: 2026-12-29T14:", &began);
        if let Some((_, hour)) = work.landed {
            text = text.replace(
                "landed_at: 2026-12-30T09:",
                &format!("landed_at: 2026-12-30T{hour:02}:"),
            );
        }
        self.writes_ticket(work.number, &text);
    }

    /// Each ticket is one commit on main, in the order of their numbers from 1 on.
    fn plant_in_a_row(&self, commits: &[String]) {
        for (number, ends) in (1..).zip(commits.windows(2)) {
            self.plant(&Planted {
                number,
                base: &ends[0],
                commit: &ends[1],
                landed: Some((&ends[1], number)),
            });
        }
    }

    fn head(&self) -> String {
        self.git(&["rev-parse", "HEAD"])
    }

    fn asked(&self) -> Vec<TicketNumber> {
        self.ties().tickets.iter().map(|tie| tie.number).collect()
    }

    fn watched_rewrites(
        &self,
        stop: &dyn Fn() -> bool,
        progress: &dyn Fn(Progress),
    ) -> Result<Rewrites, NotRead> {
        let watch = Watch { stop, progress };
        let (ties, asked) = (self.ties(), self.asked());
        read_rewrites(&self.store(), &ties, &self.cache(), &asked, &watch)
    }

    fn rewrites(&self) -> Rewrites {
        let rewrites = self.watched_rewrites(&|| false, &|_| {}).unwrap();
        assert!(rewrites.git_failed.is_none(), "{:?}", rewrites.git_failed);
        assert!(rewrites.not_kept.is_none(), "{:?}", rewrites.not_kept);
        rewrites
    }

    fn kept_rewrites(&self) -> Rewrites {
        kept_rewrites(&self.store(), &self.ties(), &self.cache(), &self.asked())
    }

    /// The file of the lines alone.
    fn kept_lines(&self) -> std::path::PathBuf {
        let folder = self.cache().join("ticket-ties/rewrites-2");
        let mut files = std::fs::read_dir(folder).unwrap();
        files.next().unwrap().unwrap().path()
    }
}

fn works(told: &Rewrites) -> Vec<Work> {
    told.tickets.iter().map(|ticket| ticket.work).collect()
}

/// The earlier ticket, the later one and the lines.
fn pairs(told: &Rewrites) -> Vec<(u32, u32, u32)> {
    let pair = |one: &ticket_ties::Rewrite| (one.of.get(), one.by.get(), one.lines);
    told.rewrites.iter().map(pair).collect()
}

#[test]
fn a_later_ticket_that_replaces_and_removes_lines_is_told_with_just_those() {
    let shop = Shop::new();
    let start = shop.head();
    let first = shop.commit("src/pay.ts", &lines("first", 1..=20));
    let text = lines("first", 1..=4) + &lines("second", 5..=7) + &lines("first", 8..=18);
    let second = shop.commit("src/pay.ts", &text);
    shop.plant_in_a_row(&[start, first, second]);
    let told = shop.rewrites();
    assert_eq!(works(&told), [Work::Added(20), Work::Added(3)]);
    // Three replaced, and two that stood last.
    assert_eq!(pairs(&told), [(1, 2, 5)]);
}

/// Windows takes no quotation mark in a name.
const A_NAME_GIT_QUOTES: &str = if cfg!(windows) {
    "src/a p\u{e1}id file.ts"
} else {
    "src/a \"paid\" file.ts"
};

#[test]
fn a_move_blanks_tests_and_documents_rewrite_nothing() {
    #[cfg(not(windows))]
    tempfile::allow_names_windows_cannot_have();
    let shop = Shop::new();
    let start = shop.head();
    shop.commit("docs/pay.md", &lines("text", 1..=9));
    shop.commit("src/pay.test.ts", &lines("test", 1..=9));
    let first = shop.commit("src/pay.ts", &lines("first", 1..=20));
    shop.git(&["mv", "src/pay.ts", A_NAME_GIT_QUOTES]);
    shop.git(&["commit", "-qm", "move"]);
    let moved = shop.head();
    let indented = lines("first", 1..=20).replace("first", "    first");
    let blanks = shop.commit(A_NAME_GIT_QUOTES, &indented);
    shop.commit("docs/pay.md", "other text\n");
    let others = shop.commit("src/pay.test.ts", "another test\n");
    let last = shop.commit(A_NAME_GIT_QUOTES, &lines("first", 1..=17));
    shop.plant_in_a_row(&[start, first, moved, blanks, others, last]);
    let told = shop.rewrites();
    let none = Work::Added(0);
    assert_eq!(works(&told), [Work::Added(20), none, none, none, none]);
    // The lines are still those of the first ticket where they went.
    assert_eq!(pairs(&told), [(1, 5, 3)]);
}

#[test]
fn lines_a_ticket_replaced_itself_only_lower_what_it_added() {
    let shop = Shop::new();
    let base = shop.head();
    shop.git(&["switch", "-qc", "other"]);
    let other = shop.commit("src/other.ts", &lines("other", 1..=4));
    shop.git(&["switch", "-qc", "work", "main"]);
    shop.commit("src/pay.ts", &lines("first", 1..=10));
    let text = lines("better", 1..=3) + &lines("first", 4..=10);
    shop.commit("src/pay.ts", &text);
    // What it took in keeps its commits from being compared all at once.
    shop.git(&["merge", "-q", "--no-edit", "other"]);
    let work = shop.head();
    let other = Planted {
        number: 1,
        base: &base,
        commit: &other,
        landed: None,
    };
    shop.plant(&other);
    shop.plant(&Planted {
        number: 2,
        commit: &work,
        ..other
    });
    let told = shop.rewrites();
    assert_eq!(works(&told), [Work::Added(4), Work::Added(10)]);
    assert_eq!(pairs(&told), []);
}

#[test]
fn a_merge_that_holds_several_tickets_gives_each_its_own() {
    let shop = Shop::new();
    shop.commit("src/one.ts", &lines("start", 1..=10));
    let base = shop.head();
    let mut ends = Vec::new();
    for (name, number) in [("one", 5), ("two", 6)] {
        shop.git(&["switch", "-qc", name, "main"]);
        ends.push(shop.commit(&format!("src/{name}.ts"), &lines(name, 1..=number)));
    }
    // The third took in both, and rewrote two lines of the first.
    shop.git(&["switch", "-qc", "three", "main"]);
    shop.git(&["merge", "-q", "--no-ff", "--no-edit", "one"]);
    shop.git(&["merge", "-q", "--no-ff", "--no-edit", "two"]);
    let text = lines("three", 1..=2) + &lines("one", 3..=5);
    ends.push(shop.commit("src/one.ts", &text));
    shop.git(&["switch", "-q", "main"]);
    shop.git(&["merge", "-q", "--no-ff", "--no-edit", "three"]);
    let merge = shop.head();
    for (number, commit) in (1..).zip(&ends) {
        shop.plant(&Planted {
            number,
            base: &base,
            commit,
            landed: Some((&merge, 9)),
        });
    }
    let told = shop.rewrites();
    let added = [Work::Added(5), Work::Added(6), Work::Added(2)];
    assert_eq!(works(&told), added);
    assert_eq!(pairs(&told), [(1, 3, 2)]);
}

#[test]
fn work_that_came_to_main_as_one_commit_keeps_its_lines() {
    let shop = Shop::new();
    let base = shop.head();
    shop.git(&["switch", "-qc", "work"]);
    shop.commit("src/pay.ts", &lines("draft", 1..=6));
    let work = shop.commit("src/pay.ts", &lines("first", 1..=12));
    shop.git(&["switch", "-q", "main"]);
    let between = shop.commit("src/other.ts", "another's work\n");
    shop.git(&["merge", "-q", "--squash", "work"]);
    shop.git(&["commit", "-qm", "squash"]);
    let squash = shop.head();
    let text = lines("first", 1..=8) + &lines("second", 9..=12);
    let second = shop.commit("src/pay.ts", &text);
    let squashed = Planted {
        number: 1,
        base: &base,
        commit: &work,
        landed: Some((&squash, 1)),
    };
    shop.plant(&squashed);
    shop.plant(&Planted {
        number: 2,
        base: &squash,
        commit: &second,
        landed: Some((&second, 2)),
    });
    // Its branch is gone from Git, as it is some weeks after: whether `between` is all of it, nobody can tell.
    shop.plant(&Planted {
        number: 3,
        base: &squash,
        commit: NEVER,
        landed: Some((&between, 3)),
    });
    let told = shop.rewrites();
    assert_eq!(
        works(&told),
        [Work::Added(12), Work::Added(4), Work::NotInGit]
    );
    assert_eq!(pairs(&told), [(1, 2, 4)]);
}

#[test]
fn one_commit_that_holds_two_tickets_tells_the_lines_of_neither() {
    let shop = Shop::new();
    let base = shop.head();
    shop.git(&["switch", "-qc", "work"]);
    let first = shop.commit("src/one.ts", &lines("one", 1..=8));
    let second = shop.commit("src/two.ts", &lines("two", 1..=6));
    shop.git(&["switch", "-q", "main"]);
    shop.git(&["merge", "-q", "--squash", "work"]);
    shop.git(&["commit", "-qm", "squash"]);
    let squash = shop.head();
    let third = shop.commit("src/one.ts", &lines("three", 1..=8));
    let rows = [
        (1, &base, &first, &squash),
        (2, &first, &second, &squash),
        (3, &squash, &third, &third),
    ];
    for (number, base, commit, landed) in rows {
        shop.plant(&Planted {
            number,
            base,
            commit,
            landed: Some((landed, number)),
        });
    }
    let told = shop.rewrites();
    let untold = Work::Untold;
    assert_eq!(works(&told), [untold, untold, Work::Added(8)]);
    assert_eq!(pairs(&told), []);
}

#[test]
fn a_commit_that_is_one_tickets_own_stays_its_own_where_another_came_with_it() {
    let shop = Shop::new();
    let base = shop.head();
    shop.git(&["switch", "-qc", "other"]);
    let other = shop.commit("src/one.ts", &lines("one", 1..=3));
    shop.git(&["switch", "-q", "main"]);
    shop.commit("src/zero.ts", "zero\n");
    let own = shop.commit("src/one.ts", &lines("one", 1..=5));
    for (number, commit) in [(1, &other), (2, &own)] {
        shop.plant(&Planted {
            number,
            base: &base,
            commit,
            landed: Some((&own, 1)),
        });
    }
    let told = shop.rewrites();
    assert_eq!(works(&told), [Work::Untold, Work::Added(6)]);
}

#[test]
fn the_last_commit_of_a_rebase_tells_nothing_of_the_ticket() {
    for files in [["src/a.ts", "src/b.ts", "src/c.ts"], ["src/a.ts"; 3]] {
        let shop = Shop::new();
        let base = shop.head();
        shop.git(&["switch", "-qc", "work"]);
        let mut own = String::new();
        for (file, last) in files.iter().zip([4, 8, 10]) {
            own = shop.commit(file, &lines("own", 1..=last));
        }
        shop.git(&["switch", "-q", "main"]);
        let others = shop.commit("src/other.ts", "another's\n");
        shop.git(&["switch", "-qc", "rebased", "work"]);
        shop.git(&["rebase", "-q", "main"]);
        let landed = shop.head();
        let after = shop.commit(files[2], "all anew\n");
        shop.plant(&Planted {
            number: 1,
            base: &base,
            commit: &own,
            landed: Some((&landed, 1)),
        });
        shop.plant(&Planted {
            number: 2,
            base: &landed,
            commit: &after,
            landed: Some((&after, 2)),
        });
        shop.plant(&Planted {
            number: 3,
            base: &base,
            commit: &others,
            landed: Some((&others, 3)),
        });
        let told = shop.rewrites();
        let added = Work::Added(1);
        assert_eq!(works(&told), [Work::Untold, added, added], "{files:?}");
        assert_eq!(pairs(&told), []);
        assert_eq!(works(&shop.kept_rewrites()), works(&told));
    }
}

#[test]
fn an_id_of_another_kind_of_repository_is_not_in_git_and_empties_nothing() {
    let shop = Shop::new();
    let start = shop.head();
    let first = shop.commit("src/pay.ts", &lines("first", 1..=5));
    let second = shop.commit("src/pay.ts", &lines("second", 1..=5));
    let long = "b".repeat(64);
    let rows = [
        (1, start.as_str(), long.as_str(), None),
        (2, long.as_str(), NEVER, Some((first.as_str(), 1))),
        (3, start.as_str(), first.as_str(), Some((long.as_str(), 1))),
        (4, start.as_str(), first.as_str(), None),
        (5, first.as_str(), second.as_str(), None),
    ];
    for (number, base, commit, landed) in rows {
        shop.plant(&Planted {
            number,
            base,
            commit,
            landed,
        });
    }
    let lost = Work::NotInGit;
    let added = Work::Added(5);
    for look in 1..=3 {
        let has_asked = Cell::new(false);
        let told = shop.watched_rewrites(&|| false, &|_| has_asked.set(true));
        let told = told.unwrap();
        assert!(told.git_failed.is_none(), "{:?}", told.git_failed);
        assert_eq!(works(&told), [lost, lost, lost, added, added]);
        assert_eq!(pairs(&told), [(4, 5, 5)]);
        assert_eq!(has_asked.get(), look == 1);
    }
}

#[test]
fn work_that_git_collected_before_its_lines_were_read_is_not_in_git() {
    let shop = Shop::new();
    let base = shop.head();
    let first = shop.commit("src/pay.ts", &lines("first", 1..=5));
    shop.git(&["switch", "-qc", "work"]);
    let work = shop.commit("src/work.ts", &lines("work", 1..=5));
    shop.git(&["switch", "-q", "main"]);
    for (number, base, commit) in [(1, &base, &first), (2, &first, &work)] {
        shop.plant(&Planted {
            number,
            base,
            commit,
            landed: None,
        });
    }
    let watch = Watch {
        stop: &|| false,
        progress: &|_| {},
    };
    let (store, ties, asked) = (shop.store(), shop.ties(), shop.asked());
    read_rewrites(&store, &ties, &shop.cache(), &asked[..1], &watch).unwrap();
    assert_eq!(
        works(&shop.kept_rewrites()),
        [Work::Added(5), Work::NotReadYet]
    );
    shop.git(&["branch", "-qD", "work"]);
    shop.git(&["reflog", "expire", "--expire=now", "--all"]);
    shop.git(&["gc", "-q", "--prune=now"]);
    assert_eq!(works(&shop.rewrites()), [Work::Added(5), Work::NotInGit]);
}

#[test]
fn what_git_printed_of_an_error_is_told_nobody() {
    let shop = Shop::new();
    let start = shop.head();
    let first = shop.commit("src/secret.ts", &lines("first", 1..=5));
    let second = shop.commit("src/secret.ts", &lines("second", 1..=5));
    let blob = shop.git(&["rev-parse", &format!("{first}:src/secret.ts")]);
    shop.plant_in_a_row(&[start, first, second]);
    let (folder, file) = blob.split_at(2);
    let object = shop.top().join(".git/objects").join(folder).join(file);
    std::fs::remove_file(object).unwrap();
    let told = shop.watched_rewrites(&|| false, &|_| {}).unwrap();
    let failed = told.git_failed.unwrap();
    assert_eq!(failed.to_string(), "git ended with an error");
}

#[test]
fn of_two_tickets_only_the_later_one_rewrites() {
    let shop = Shop::new();
    let start = shop.head();
    let first = shop.commit("src/pay.ts", &lines("first", 1..=5));
    let second = shop.commit("src/pay.ts", &lines("second", 1..=5));
    let plant = |first_landed: Option<u32>, second_landed: Option<u32>| {
        shop.plant(&Planted {
            number: 1,
            base: &start,
            commit: &first,
            landed: first_landed.map(|hour| (first.as_str(), hour)),
        });
        shop.plant(&Planted {
            number: 2,
            base: &first,
            commit: &second,
            landed: second_landed.map(|hour| (second.as_str(), hour)),
        });
        pairs(&shop.rewrites())
    };
    let rewrite = [(1, 2, 5)];
    assert_eq!(plant(Some(1), Some(2)), rewrite);
    assert_eq!(plant(Some(2), Some(1)), []);
    // Two at once: the second began an hour later.
    assert_eq!(plant(Some(1), Some(1)), rewrite);
    assert_eq!(plant(Some(1), None), rewrite);
    assert_eq!(plant(None, None), rewrite);
    assert_eq!(plant(None, Some(1)), []);
}

#[test]
fn a_ticket_written_again_in_the_tick_it_was_read_in_is_read_again() {
    let shop = Shop::new();
    let start = shop.head();
    let first = shop.commit("src/pay.ts", &lines("first", 1..=5));
    let second = shop.commit("src/pay.ts", &lines("second", 1..=5));
    // Ahead of the clock, so that a slow computer reads it in time too.
    let tick = std::time::SystemTime::now() + std::time::Duration::from_secs(30);
    let plant = |first_hour: u32| {
        for (number, base, commit, hour) in
            [(1, &start, &first, first_hour), (2, &first, &second, 2)]
        {
            shop.plant(&Planted {
                number,
                base,
                commit,
                landed: Some((commit, hour)),
            });
            let file = std::fs::File::options()
                .write(true)
                .open(shop.file_of(number))
                .unwrap();
            file.set_modified(tick).unwrap();
        }
        pairs(&shop.rewrites())
    };
    assert_eq!(plant(3), []);
    assert_eq!(plant(1), [(1, 2, 5)]);
}

#[test]
fn lines_older_than_ninety_days_are_nobodys() {
    let shop = Shop::new();
    let start = shop.head();
    let commit_on = |day: &str, text: &str| {
        std::fs::write(shop.top().join("src/pay.ts"), text).unwrap();
        shop.git(&["add", "-A"]);
        let output = std::process::Command::new("git")
            .args(["commit", "-qm", day])
            .env("GIT_COMMITTER_DATE", format!("{day}T12:00:00Z"))
            .current_dir(shop.top())
            .output()
            .unwrap();
        assert!(output.status.success());
        shop.head()
    };
    let old = commit_on("2026-06-01", &lines("old", 1..=5));
    let text = lines("old", 1..=5) + &lines("new", 6..=8);
    let newer = commit_on("2026-09-20", &text);
    let last = commit_on("2026-10-01", "all anew\n");
    shop.plant_in_a_row(&[start, old, newer, last]);
    assert_eq!(pairs(&shop.rewrites()), [(2, 3, 3)]);
}

#[test]
fn a_reader_that_was_stopped_has_those_asked_first_and_goes_on_with_the_rest() {
    let shop = Shop::new();
    let mut commits = vec![shop.head()];
    for number in 1..=60 {
        commits.push(shop.commit("src/pay.ts", &format!("{number}\n")));
    }
    for (number, ends) in (1..).zip(commits.windows(2)) {
        shop.plant(&Planted {
            number,
            base: &ends[0],
            commit: &ends[1],
            landed: None,
        });
        let began = format!("began: 2026-12-29T15:{:02}:", number - 1);
        let text = std::fs::read_to_string(shop.file_of(number)).unwrap();
        let start = text.find("began: ").unwrap();
        let text = text.replacen(&text[start..start + began.len()], &began, 1);
        shop.writes_ticket(number, &text);
    }
    assert_eq!(shop.kept_rewrites().not_read_yet(), 60);
    let read = Cell::new(0);
    let stopped = shop.watched_rewrites(&|| read.get() > 0, &|now| {
        read.set(now.read);
        assert_eq!(shop.kept_rewrites().not_read_yet(), 60 - now.read);
    });
    assert!(matches!(stopped, Err(NotRead::Stopped)));
    let kept = shop.kept_rewrites();
    let left = kept.not_read_yet();
    assert!(left > 0 && left < 60, "{left}");
    let works = works(&kept);
    let (known, unread) = works.split_at(60 - left);
    assert!(unread.iter().all(|work| *work == Work::NotReadYet));
    assert!(known.iter().all(|work| *work == Work::Added(1)));
    let all = Cell::new(0);
    shop.watched_rewrites(&|| false, &|now| all.set(now.of))
        .unwrap();
    assert_eq!(all.get(), 60);
    let told = shop.rewrites();
    assert_eq!((told.not_read_yet(), told.rewrites.len()), (0, 59));
}

#[test]
fn a_ticket_whose_commits_git_lacks_is_not_known_and_costs_the_others_nothing() {
    let shop = Shop::new();
    let start = shop.head();
    let first = shop.commit("src/pay.ts", &lines("first", 1..=5));
    let row = [
        (1, start.as_str(), first.as_str(), None),
        (2, start.as_str(), NEVER, None),
        (3, NEVER, first.as_str(), None),
        (4, start.as_str(), first.as_str(), Some((NEVER, 1))),
    ];
    for (number, base, commit, landed) in row {
        shop.plant(&Planted {
            number,
            base,
            commit,
            landed,
        });
    }
    shop.ticket(5, &["src/"], Commits::default());
    let told = works(&shop.rewrites());
    let lost = Work::NotInGit;
    assert_eq!(told, [Work::Added(5), lost, lost, lost, Work::NoCommits]);
}

#[test]
fn a_file_of_names_that_git_could_hardly_read_ends_no_look() {
    let shop = Shop::new();
    let start = shop.head();
    let first = shop.commit("src/pay.ts", &lines("first", 1..=5));
    shop.plant_in_a_row(&[start, first]);
    let names = shop.top().join(".mailmap");
    std::fs::write(&names, "x".repeat(1024 * 1024 + 1)).unwrap();
    let told = shop.watched_rewrites(&|| false, &|_| {}).unwrap();
    assert!(told.git_failed.is_some());
    assert_eq!(works(&told), [Work::NotReadYet]);
    std::fs::remove_file(names).unwrap();
    assert_eq!(works(&shop.rewrites()), [Work::Added(5)]);
}

#[test]
fn what_is_kept_is_told_without_git() {
    let shop = Shop::new();
    let start = shop.head();
    let first = shop.commit("src/pay.ts", &lines("first", 1..=5));
    let second = shop.commit("src/pay.ts", &lines("second", 1..=5));
    shop.plant_in_a_row(&[start, first, second]);
    let told = shop.rewrites();
    let objects = shop.top().join(".git/objects");
    std::fs::rename(&objects, shop.root.path().join("objects")).unwrap();
    std::fs::create_dir(&objects).unwrap();
    // Git is not started for one who wants to stop.
    let read = shop.watched_rewrites(&|| true, &|_| {}).unwrap();
    for again in [shop.kept_rewrites(), read] {
        assert_eq!((works(&again), pairs(&again)), (works(&told), pairs(&told)));
    }
}

#[test]
fn a_new_commit_of_open_work_is_read_and_what_it_left_goes() {
    let shop = Shop::new();
    let base = shop.head();
    let first = shop.commit("src/pay.ts", &lines("first", 1..=5));
    let open = |commit: &str| {
        shop.plant(&Planted {
            number: 1,
            base: &base,
            commit,
            landed: None,
        });
    };
    open(&first);
    assert_eq!(works(&shop.rewrites()), [Work::Added(5)]);
    let more = shop.commit("src/more.ts", &lines("more", 1..=2));
    open(&more);
    assert_eq!(works(&shop.kept_rewrites()), [Work::NotReadYet]);
    assert_eq!(works(&shop.rewrites()), [Work::Added(7)]);
    let kept = std::fs::read_to_string(shop.kept_lines()).unwrap();
    // `first` is still one of its commits, and no step ends there any more.
    assert_eq!(kept.matches(",7,[]]").count(), 1, "{kept}");
    assert_eq!(kept.matches(",5,[]]").count(), 0, "{kept}");
    assert!(
        !kept.contains("pay.ts") && !kept.contains("line 1"),
        "{kept}"
    );
}

#[test]
fn a_file_of_lines_that_was_cut_or_changed_is_made_again_and_goes_with_the_rest() {
    let shop = Shop::new();
    let start = shop.head();
    let first = shop.commit("src/pay.ts", &lines("first", 1..=5));
    shop.plant_in_a_row(&[start, first]);
    let right = works(&shop.rewrites());
    let whole = std::fs::read_to_string(shop.kept_lines()).unwrap();
    let cut = whole[..whole.len() / 2].to_string();
    let of_another = whole.replacen("\"repository\":\"", "\"repository\":\"/x", 1);
    let without_a_commit = whole.replacen("\"commits\":\"", "\"commits\":\"\",\"x\":\"", 1);
    for damaged in [cut, of_another, without_a_commit] {
        assert_ne!(damaged, whole);
        std::fs::write(shop.kept_lines(), damaged).unwrap();
        assert_eq!(works(&shop.rewrites()), right);
        assert_eq!(std::fs::read_to_string(shop.kept_lines()).unwrap(), whole);
    }
    let shared = shop.store().shared().to_path_buf();
    let lines = shop.kept_lines();
    std::fs::remove_file(shop.kept_file()).unwrap();
    assert!(ticket_ties::is_kept(&shop.cache(), &shared));
    ticket_ties::forget(&shop.cache(), &shared).unwrap();
    assert!(!lines.exists() && !ticket_ties::is_kept(&shop.cache(), &shared));
}

#[test]
fn a_newer_ticket_rewrites_file_is_kept_as_it_is() {
    let shop = Shop::new();
    let start = shop.head();
    let first = shop.commit("src/pay.ts", &lines("first", 1..=5));
    shop.plant_in_a_row(&[start, first]);
    shop.rewrites();
    let newer = "{\"format\":3,\"what\":\"only a newer Atlas knows\"}";
    std::fs::write(shop.kept_lines(), newer).unwrap();
    let told = shop.watched_rewrites(&|| false, &|_| {}).unwrap();
    assert_eq!(works(&told), [Work::Added(5)]);
    assert!(told.not_kept.is_some());
    assert_eq!(std::fs::read_to_string(shop.kept_lines()).unwrap(), newer);
}
