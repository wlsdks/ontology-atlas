//! What one printed log settles, and what it leaves to Git.

#![expect(clippy::indexing_slicing, reason = "a test fails by panicking")]

use carried_history::{Asked, End, Until, follow, steps_in};

/// `commit parents | path=object …`, newest first; an object of `-` takes the path away.
fn printed(lines: &[&str]) -> String {
    let mut log = String::new();
    for line in lines {
        let (commits, changes) = line.split_once('|').expect("a bar");
        let mut commits = commits.split_whitespace();
        let commit = commits.next().expect("a commit");
        let parents: Vec<&str> = commits.collect();
        log.push_str(&format!(
            "\u{1e}{commit} 2026-01-01T00:00:00Z {}\0",
            parents.join(" ")
        ));
        for change in changes.split_whitespace() {
            let (path, object) = change.split_once('=').expect("an object");
            let mode = if object == "-" { "000000" } else { "100644" };
            log.push_str(&format!("\n:100644 {mode} 0 {object} M\0{path}\0"));
        }
    }
    log
}

/// The newest change of `path` between `old` and `new`, as `object by commit`, or how it ended.
fn newest(lines: &[&str], path: &str) -> String {
    let log = printed(lines);
    let steps = steps_in(&log).expect("a log");
    let asked = [Asked {
        path,
        until: Until::NewestChange,
    }];
    let followed = follow(&steps, "new", "old", &asked).remove(0);
    match (followed.end, followed.changes.first()) {
        (End::Found, Some((place, object))) => format!("{object} by {}", steps[*place].commit),
        (end, _) => format!("{end:?}"),
    }
}

#[test]
fn a_path_a_merge_kept_is_not_followed_into_the_other_side() {
    // `side` is newer than `main` and names the file, and the merge kept the file of `main`.
    let log = [
        "new main side |",
        "side old | a=theirs",
        "main old | a=ours",
    ];
    assert_eq!(newest(&log, "a"), "ours by main");
}

#[test]
fn a_path_a_merge_took_is_followed_to_the_side_it_came_from() {
    let log = [
        "new main side | a=theirs",
        "side old | a=theirs",
        "main old | a=ours",
    ];
    assert_eq!(newest(&log, "a"), "theirs by side");
}

#[test]
fn what_a_merge_wrote_itself_or_took_from_before_the_older_commit_is_left_to_git() {
    let own = [
        "new main side | a=both",
        "side old | a=theirs",
        "main old | a=ours",
    ];
    assert_eq!(newest(&own, "a"), "Unknown");
    let early = [
        "new main side | a=was",
        "side earlier | b=x",
        "main old | a=ours",
    ];
    assert_eq!(newest(&early, "a"), "Unknown");
}

#[test]
fn a_folder_changed_by_what_is_below_it_and_an_untouched_path_stands_at_the_older_commit() {
    let log = ["new mid | src/deep/a=2", "mid old | b=-"];
    assert_eq!(newest(&log, "src"), "2 by new");
    assert_eq!(newest(&log, "."), "2 by new");
    assert_eq!(newest(&log, "b"), "- by mid");
    assert_eq!(newest(&log, "sr"), "AtOlder");
}

#[test]
fn a_file_is_followed_to_the_older_commit_with_each_of_its_changes() {
    let log = printed(&["new mid | a=1", "mid old | a=2"]);
    let steps = steps_in(&log).expect("a log");
    let asked = [Asked {
        path: "a",
        until: Until::OlderCommit,
    }];
    let followed = follow(&steps, "new", "old", &asked).remove(0);
    assert_eq!(
        (followed.changes, followed.end),
        (vec![(0, "1"), (1, "2")], End::AtOlder)
    );
}

#[test]
fn a_name_that_looks_like_a_commit_stays_a_name_and_another_text_is_refused() {
    let log = printed(&["new old | \u{1e}x=1"]);
    assert_eq!(steps_in(&log).expect("a log")[0].changes[0].path, "\u{1e}x");
    assert_eq!(steps_in("fatal: not a log\0"), None);
}

#[test]
fn a_file_a_merge_took_away_is_left_to_git_for_a_folder_may_stand_there() {
    let log = [
        "new main side | a=- a/x=both",
        "main old | a=ours",
        "side old | a=- a/x=theirs",
    ];
    assert_eq!(newest(&log, "a"), "Unknown");
}
