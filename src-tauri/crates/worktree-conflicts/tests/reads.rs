//! What one read answers for a repository in each state a person meets.
#![expect(
    clippy::disallowed_methods,
    clippy::panic,
    reason = "a test writes its fixture and runs the plain git"
)]

mod support;

#[cfg(unix)]
use std::time::Duration;

use serde_json::json;
use support::{COMMITTED_S, DAY_MS, Repository, as_git_prints, git, ids, numbered, plain};
use worktree_conflicts::{
    Agent, Base, ConflictFileKind, Conflicts, LINES_PER_TEXT, Limits, PLACES_PER_FILE,
    UntriedReason,
};

const FILE: &str = "f.txt";

fn repository() -> Repository {
    Repository::new(&[(FILE, &numbered(10, &[]))])
}

/// `branch` with line `line` of the file rewritten in its own words.
fn rewrites(repository: &Repository, branch: &str, line: usize) {
    let text = format!("line {line} of {branch}");
    repository.branch(branch, &[(FILE, &numbered(10, &[(line, &text)]))]);
}

fn untried(conflicts: &Conflicts) -> Vec<(&str, UntriedReason)> {
    match conflicts {
        Conflicts::Read { untried, .. } => untried
            .iter()
            .map(|row| (row.id.as_str(), row.reason))
            .collect(),
        other => panic!("no read: {other:?}"),
    }
}

#[test]
fn a_colliding_pair_is_the_payload_the_page_types() {
    let mut repository = repository();
    rewrites(&repository, "feat/slots", 5);
    rewrites(&repository, "feat/overlap", 5);
    repository.agents = vec![Agent {
        worktree: repository.listed("feat/slots"),
        tool: "claudeCode".into(),
    }];
    let head = |branch: &str| git(&repository.at(branch), &["rev-parse", "--short", "HEAD"]);
    let (slots, overlap) = (head("feat/slots"), head("feat/overlap"));
    let side = |branch: &str, head: &str, agent: Option<&str>| {
        json!({
            "branch": branch, "path": repository.listed(branch), "head": head,
            "committedAtMs": COMMITTED_S * 1000, "agent": agent,
            "inProgress": false, "uncommittedFiles": 0,
        })
    };
    let expected = json!({
        "state": "read", "readAtMs": repository.now_ms, "base": "main", "branches": 2,
        "compared": ["feat/overlap", "feat/slots", "main"],
        "pairs": [{
            "id": "feat/overlap...feat/slots",
            "a": side("feat/overlap", &overlap, None),
            "b": side("feat/slots", &slots, Some("claudeCode")),
            "bIsBase": false, "quiet": [],
            "files": [{
                "path": FILE, "kind": "text",
                "hunks": [{
                    "lineA": 5, "lineB": 5, "a": ["line 5 of feat/overlap"],
                    "b": ["line 5 of feat/slots"], "before": ["line 5"],
                    "moreA": 0, "moreB": 0, "moreBefore": 0,
                }],
                "morePlaces": [],
                "commitsA": [{ "hash": overlap, "subject": "feat/overlap says why" }],
                "commitsB": [{ "hash": slots, "subject": "feat/slots says why" }],
            }],
        }],
        "clean": [], "untried": [],
    });
    let read = repository.read().conflicts;
    assert_eq!(serde_json::to_value(read).expect("json"), expected);
}

#[test]
fn the_collision_follows_the_merge_to_the_base_branch() {
    let mut repository = repository();
    rewrites(&repository, "a", 5);
    rewrites(&repository, "b", 5);
    assert_eq!(ids(&repository.pairs()), ["a...b"]);
    repository.merge("main", "a");
    let pairs = repository.pairs();
    assert_eq!(ids(&pairs), ["b...main"]);
    assert!(pairs[0].b_is_base && pairs[0].b.path.is_none());
    assert_eq!(pairs[0].files[0].commits_b[0].subject, "a says why");
}

/// `fresh` took in what the base branch changed; `stale` did not. Their collision on that file is
/// the one `stale` has with the base branch, told once.
#[test]
fn a_collision_with_the_base_branch_is_not_repeated_for_every_branch_that_took_it_in() {
    let mut repository = Repository::new(&[(FILE, &numbered(10, &[])), ("g.txt", "g\n")]);
    repository.branch(
        "stale",
        &[
            (FILE, &numbered(10, &[(5, "stale")])),
            ("g.txt", "g\nstale\n"),
        ],
    );
    repository.commit(
        "main",
        &[(FILE, &numbered(10, &[(5, "main")]))],
        "main says why",
    );
    repository.branch("fresh", &[("g.txt", "fresh\ng\n")]);
    // Nor while a limit still leaves pairs out.
    repository.limits.trials = 1;
    assert_eq!(ids(&repository.pairs()), ["stale...main"]);
    repository.limits = Limits::default();
    let Conflicts::Read { pairs, clean, .. } = repository.read().conflicts else {
        panic!("no read");
    };
    assert_eq!(ids(&pairs), ["stale...main"]);
    assert_eq!(clean.len(), 1);
    assert_eq!(
        (clean[0].id.as_str(), &clean[0].files),
        ("fresh...stale", &vec!["g.txt".to_string()])
    );
}

#[test]
fn a_read_after_no_commit_moved_starts_no_trial_merge() {
    let mut repository = repository();
    for branch in ["a", "b", "c"] {
        rewrites(&repository, branch, 5);
    }
    repository.open("no-commits", "main");
    let first = repository.read();
    assert_eq!(first.cost.trial_merges, 3);
    let again = repository.read();
    assert_eq!(again.cost.trial_merges, 0);
    // The version, the listing, the base branch twice and its time, the shared folder, and two
    // runs in each folder of a branch: nothing a commit decides is asked again.
    assert_eq!(again.cost.git_runs, 6 + 2 * 3);
    assert_eq!(again.conflicts, first.conflicts);

    repository.commit(
        "c",
        &[(FILE, &numbered(10, &[(5, "line 5 again")]))],
        "c again",
    );
    assert_eq!(
        repository.read().cost.trial_merges,
        2,
        "only the pairs of c"
    );
    assert_eq!(
        repository.kept.verdicts(),
        3,
        "the old commit's pairs are gone"
    );
}

/// A process per file would cost a wide collision seconds; every file of a pair shares its runs.
#[test]
fn forty_colliding_files_cost_as_many_runs_as_one() {
    let runs = |files: usize| {
        fn as_refs(files: &[(String, String)]) -> Vec<(&str, &str)> {
            files
                .iter()
                .map(|(path, text)| (path.as_str(), text.as_str()))
                .collect()
        }

        let texts: Vec<(String, String)> = (0..files)
            .map(|number| (format!("{number}.txt"), numbered(5, &[])))
            .collect();
        let with = |word: &str| -> Vec<(String, String)> {
            let text = numbered(5, &[(3, word)]);
            texts
                .iter()
                .map(|(path, _)| (path.clone(), text.clone()))
                .collect()
        };
        let mut repository = Repository::new(&as_refs(&texts));
        for branch in ["a", "b"] {
            repository.branch(branch, &as_refs(&with(branch)));
        }
        let read = repository.read();
        let Conflicts::Read { pairs, .. } = read.conflicts else {
            panic!("no read");
        };
        assert_eq!(pairs[0].files.len(), files);
        read.cost.git_runs
    };
    assert_eq!(runs(40), runs(1));
}

/// `count` branches that all collide on one line, each a second newer than the one before.
fn colliding(count: usize) -> Repository {
    let repository = repository();
    for (number, at_s) in (0..count).zip(COMMITTED_S..) {
        let branch = format!("w{number}");
        repository.open(&branch, "main");
        let text = numbered(10, &[(5, &branch)]);
        repository.commit_at(&branch, &[(FILE, &text)], "why", at_s);
    }
    repository
}

/// Every read adds to what is known until nothing is left, and a found pair stays.
#[test]
fn reads_past_the_limit_go_on_where_the_last_one_stopped() {
    let mut repository = colliding(4);
    repository.limits.trials = 2;
    let mut known: Vec<String> = vec![];
    for found in [2, 4, 6, 6] {
        // As the app does for "Compare again".
        repository.kept.retry_failed();
        let pairs = repository.pairs();
        assert_eq!(pairs.len(), found);
        let now: Vec<String> = pairs.into_iter().map(|pair| pair.id).collect();
        assert!(known.iter().all(|id| now.contains(id)), "{known:?} {now:?}");
        known = now;
    }
}

/// A new commit on a side of a known pair must not lose it behind newer pairs never tried.
#[test]
fn a_known_pair_is_tried_before_the_pairs_never_tried() {
    let mut repository = colliding(4);
    repository.limits.trials = 1;
    assert_eq!(ids(&repository.pairs()), ["w0...w3"]);
    repository.open("newest", "main");
    let text = numbered(10, &[(5, "newest")]);
    repository.commit_at("newest", &[(FILE, &text)], "why", COMMITTED_S + 99);
    let text = numbered(10, &[(5, "w0 again")]);
    repository.commit_at("w0", &[(FILE, &text)], "why", COMMITTED_S + 5);
    assert_eq!(ids(&repository.pairs()), ["w0...w3"]);
}

/// Only Git's answer says two branches merge, so every pair is tried.
#[test]
fn pairs_that_share_a_file_are_tried_before_the_others() {
    let mut repository = repository();
    for (branch, file) in [("a", "a.txt"), ("b", "b.txt"), ("c", FILE), ("d", FILE)] {
        repository.branch(branch, &[(file, &format!("{branch}\n"))]);
    }
    repository.commit("main", &[("main.txt", "x\n")], "moves on");
    repository.limits.trials = 1;
    let read = repository.read();
    assert_eq!(read.cost.trial_merges, 1);
    assert_eq!(untried(&read.conflicts).len(), 9, "and said to be left");
    let Conflicts::Read {
        pairs, compared, ..
    } = read.conflicts
    else {
        panic!("no read");
    };
    assert_eq!(ids(&pairs), ["c...d"]);
    assert_eq!(compared, ["c", "d"], "nothing is known of the others");
    repository.limits = Limits::default();
    let read = repository.read();
    assert_eq!(
        (read.cost.trial_merges, untried(&read.conflicts)),
        (9, vec![])
    );
    let Conflicts::Read {
        clean, compared, ..
    } = read.conflicts
    else {
        panic!("no read");
    };
    assert_eq!(compared, ["a", "b", "c", "d", "main"]);
    assert_eq!(
        clean,
        [],
        "a pair that shares nothing and merges has no row"
    );
}

/// Both also collide with the base branch there, which settles nothing between the two.
#[test]
fn two_branches_that_changed_the_file_are_a_pair_beside_the_base_branch() {
    let mut repository = repository();
    for branch in ["a", "b"] {
        rewrites(&repository, branch, 5);
    }
    let text = numbered(10, &[(5, "line 5 of main")]);
    repository.commit("main", &[(FILE, &text)], "main says why");
    assert_eq!(ids(&repository.pairs()), ["a...b", "a...main", "b...main"]);
}

/// The moved folder is told once, at the base branch, and not for every branch that took it in.
#[test]
fn a_folder_collision_with_the_base_branch_is_not_repeated() {
    let mut repository = Repository::new(&[("old/a.txt", "a\n"), (FILE, "f\n")]);
    repository.open("mover", "main");
    git(&repository.at("mover"), &["mv", "old", "new"]);
    repository.commit_all("mover", "moves", COMMITTED_S);
    repository.commit("main", &[("old/b.txt", "b\n")], "adds");
    for branch in ["up", "to-date"] {
        repository.branch(branch, &[(&format!("{branch}.txt"), "x\n")]);
    }
    assert_eq!(ids(&repository.pairs()), ["mover...main"]);
}

/// Twelve branches are 66 pairs and twelve more with the base branch, and no row waits for a press.
#[test]
fn one_read_compares_twelve_worktrees() {
    let mut repository = repository();
    for index in 0..12 {
        let name = format!("b{index}");
        repository.branch(&name, &[(&format!("{name}.txt"), "x\n")]);
    }
    repository.commit("main", &[("main.txt", "x\n")], "moves on");
    let read = repository.read();
    assert_eq!(
        (read.cost.trial_merges, untried(&read.conflicts)),
        (78, vec![])
    );
}

#[test]
fn past_the_limit_the_newest_commits_are_tried_and_the_rest_are_named() {
    let mut repository = repository();
    for (branch, at_s) in ["old", "newer", "newest"].into_iter().zip(COMMITTED_S..) {
        repository.open(branch, "main");
        let text = numbered(10, &[(5, branch)]);
        repository.commit_at(branch, &[(FILE, &text)], "why", at_s);
    }
    repository.limits.trials = 2;
    let read = repository.read();
    assert_eq!(read.cost.trial_merges, 2);
    assert_eq!(
        untried(&read.conflicts),
        [("newer...old", UntriedReason::Limit)]
    );
    // What was kept is free, so the next read reaches the rest.
    let next = repository.read();
    assert_eq!(
        (next.cost.trial_merges, untried(&next.conflicts)),
        (1, vec![])
    );
}

#[test]
fn live_pairs_come_first_by_files_then_by_newest_commit_and_quiet_ones_last() {
    let many: Vec<(String, String)> = (0..3)
        .map(|n| (format!("{n}.txt"), numbered(5, &[])))
        .collect();
    let base: Vec<(&str, &str)> = many
        .iter()
        .map(|(path, text)| (path.as_str(), text.as_str()))
        .collect();
    let mut repository = Repository::new(&base);
    let commit = |branch: &str, files: &[&str], days_ago: i64| {
        repository.open(branch, "main");
        let text = numbered(5, &[(3, branch)]);
        let files: Vec<(&str, &str)> = files.iter().map(|path| (*path, text.as_str())).collect();
        repository.commit_at(
            branch,
            &files,
            "why",
            COMMITTED_S - days_ago * DAY_MS / 1000,
        );
    };
    commit("a", &["0.txt", "1.txt", "2.txt"], 3);
    commit("b", &["0.txt", "1.txt"], 2);
    commit("c", &["1.txt", "2.txt"], 0);
    commit("old", &["0.txt", "1.txt", "2.txt"], 7);
    repository.now_ms = COMMITTED_S * 1000;
    let pairs = repository.pairs();
    assert_eq!(
        ids(&pairs),
        ["a...c", "a...b", "b...c", "a...old", "c...old", "b...old"]
    );
    let quiet: Vec<&[String]> = pairs.iter().map(|pair| pair.quiet.as_slice()).collect();
    let old = &["old".to_string()][..];
    assert_eq!(quiet, [&[][..], &[], &[], old, old, old]);

    // An agent at work, or a day less, and the branch is not quiet.
    repository.agents = vec![Agent {
        worktree: repository.listed("old"),
        tool: "codex".into(),
    }];
    assert!(repository.pairs().iter().all(|pair| pair.quiet.is_empty()));
    repository.agents.clear();
    repository.now_ms -= 1;
    assert!(repository.pairs().iter().all(|pair| pair.quiet.is_empty()));
}

/// Git takes a date whose milliseconds, or whose seconds, are past 64 bits: the last moment they do
/// hold stands for it, and the other worktrees are still read.
#[test]
fn a_commit_dated_past_every_clock_is_the_newest_and_never_quiet() {
    for at_s in ["9223372036854776", "9223372036854775808"] {
        let mut repository = repository();
        rewrites(&repository, "a", 5);
        repository.open("ahead", "main");
        repository.commit_at(
            "ahead",
            &[(FILE, &numbered(10, &[(5, "ahead")]))],
            "why",
            at_s,
        );
        repository.now_ms = COMMITTED_S * 1000 + 7 * DAY_MS;
        let pairs = repository.pairs();
        assert_eq!(ids(&pairs), ["a...ahead"]);
        assert_eq!(pairs[0].b.committed_at_ms, i64::MAX);
        assert_eq!(pairs[0].quiet, ["a"]);
    }
}

#[test]
fn no_text_of_a_secret_looking_file_leaves_under_either_of_its_names() {
    let secret = |of: &str| numbered(9, &[(5, &format!("TOKEN=planted-{of}"))]);
    let mut repository = Repository::new(&[
        ("app/.env", &numbered(9, &[(1, "TOKEN=planted-base")])),
        (".env", &secret("base")),
        (FILE, "f\n"),
    ]);
    repository.branch("a", &[("app/.env", &secret("a")), (FILE, "f of a\n")]);
    repository.open("b", "main");
    repository.commit(
        "b",
        &[("app/.env", &secret("b")), (FILE, "f of b\n")],
        "b why",
    );
    // Renamed to a harmless name on one side, edited under its own on the other.
    git(&repository.at("a"), &["mv", ".env", "settings.txt"]);
    repository.commit(
        "a",
        &[("settings.txt", &secret("renamed"))],
        "a moves planted words",
    );
    repository.commit("b", &[(".env", &secret("edited"))], "b edits");
    let read = repository.read().conflicts;
    let shown = serde_json::to_string(&read).expect("json");
    assert!(!shown.contains("planted"), "{shown}");
    assert!(
        !format!("{:?}", repository.kept).contains("planted"),
        "nor is it kept"
    );
    let pairs = repository.pairs();
    let kinds: Vec<(&str, ConflictFileKind)> = pairs[0]
        .files
        .iter()
        .map(|file| (file.path.as_str(), file.kind))
        .collect();
    assert_eq!(
        kinds,
        [
            ("app/.env", ConflictFileKind::Hidden),
            (FILE, ConflictFileKind::Text),
            ("settings.txt", ConflictFileKind::Hidden),
        ]
    );
}

/// Each side's steps: rename, then write. What collides then holds words of the secret file, under
/// a name that says nothing about it.
#[test]
fn no_text_leaves_that_a_rename_brought_from_a_secret_looking_file() {
    type Steps<'a> = (&'a [(&'a str, &'a str)], &'a [(&'a str, &'a str)]);
    let secret = |of: &str, at: usize| numbered(19, &[(at, &format!("TOKEN=planted-{of}"))]);
    let (a, b, far) = (secret("a", 5), secret("b", 5), secret("far", 15));
    let to_settings: &[(&str, &str)] = &[(".env", "settings.txt")];
    let cases: [(&str, Steps<'_>, Steps<'_>, &str); 6] = [
        (
            "both rename it",
            (to_settings, &[("settings.txt", &a)]),
            (to_settings, &[("settings.txt", &b)]),
            "settings.txt",
        ),
        (
            "one renames it onto a name the other adds",
            (to_settings, &[]),
            (&[], &[(".env", &far), ("settings.txt", "other\n")]),
            "settings.txt",
        ),
        (
            "one gives a file the secret name, the other edits and renames it onto a third",
            (
                &[("notes.txt", ".env.b")],
                &[(".env.b", &far), ("other.txt", "other\n")],
            ),
            (&[("notes.txt", "other.txt")], &[("other.txt", &b)]),
            "other.txt",
        ),
        (
            "one moves the folder the other adds a secret to",
            (&[("keys", "words")], &[]),
            (&[], &[("keys/.env", &a)]),
            "words/.env",
        ),
        (
            "one moves the secret folder the other adds a file to",
            (&[(".env.d", "words")], &[]),
            (&[], &[(".env.d/three.txt", &a)]),
            "words/three.txt",
        ),
        (
            "a file of the secret name meets a folder",
            (&[], &[("app/.env", &a)]),
            (&[], &[("app/.env/readme.txt", "b\n")]),
            "app/.env",
        ),
    ];
    for (name, of_a, of_b, collides_on) in cases {
        let mut repository = Repository::new(&[
            (".env", &secret("base", 5)),
            ("notes.txt", &secret("notes", 5)),
            ("keys/one.txt", "one\n"),
            (".env.d/two.txt", "two\n"),
        ]);
        for (branch, (renames, writes)) in [("a", of_a), ("b", of_b)] {
            repository.open(branch, "main");
            for (from, to) in renames {
                git(&repository.at(branch), &["mv", from, to]);
            }
            repository.commit(branch, writes, "moves planted words");
        }
        let pairs = repository.pairs();
        let shown = serde_json::to_string(&pairs).expect("json");
        assert!(!shown.contains("planted"), "{name}: {shown}");
        let kept = format!("{:?}", repository.kept);
        assert!(!kept.contains("planted"), "{name}: kept");
        let file = pairs[0].files.iter().find(|file| file.path == collides_on);
        let kind = file.map(|file| file.kind);
        assert_eq!(kind, Some(ConflictFileKind::Hidden), "{name}: {shown}");
    }
}

/// A file both sides only edited, or both added, has nothing to do with a secret file beside it.
#[test]
fn a_secret_looking_file_beside_it_hides_no_other_file() {
    let mut repository = Repository::new(&[(FILE, "f\n"), ("old/.env", "gone\n")]);
    for branch in ["a", "b"] {
        repository.open(branch, "main");
        let (text, own) = (format!("{branch}\n"), format!("{branch}/.env"));
        repository.commit(
            branch,
            &[(FILE, &text), (&own, "x\n"), ("new.txt", &text)],
            "why",
        );
    }
    let kinds = |repository: &mut Repository| -> Vec<(String, ConflictFileKind)> {
        let files = repository.pairs().remove(0).files;
        files
            .into_iter()
            .map(|file| (file.path, file.kind))
            .collect()
    };
    let text = |path: &str| (path.to_string(), ConflictFileKind::Text);
    assert_eq!(kinds(&mut repository), [text(FILE), text("new.txt")]);
    // A file added on both sides may have come from a deleted one; an edited file may not.
    git(&repository.at("a"), &["rm", "-q", "old/.env"]);
    repository.commit_all("a", "drops it", COMMITTED_S);
    let hidden = ("new.txt".to_string(), ConflictFileKind::Hidden);
    assert_eq!(kinds(&mut repository), [text(FILE), hidden]);
}

/// The text before both is Git's own merge of two commits then, so nothing says where its lines
/// come from.
#[test]
fn several_merge_bases_beside_a_secret_looking_file_hide_the_text() {
    let mut repository = Repository::new(&[(FILE, &numbered(10, &[])), (".env", "x\n")]);
    for branch in ["a", "b"] {
        rewrites(&repository, branch, 5);
        git(&repository.root(), &["tag", &format!("{branch}1"), branch]);
    }
    for (branch, other) in [("a", "b1"), ("b", "a1")] {
        let folder = repository.at(branch);
        let merge = ["merge", "-q", "--no-commit", other];
        plain(&folder, COMMITTED_S, &merge, b"");
        let text = numbered(10, &[(5, &format!("second of {branch}"))]);
        repository.commit(branch, &[(FILE, &text)], "joins");
    }
    let kind = |repository: &mut Repository| repository.pairs()[0].files[0].kind;
    assert_eq!(kind(&mut repository), ConflictFileKind::Text);
    git(&repository.at("a"), &["rm", "-q", ".env"]);
    repository.commit_all("a", "drops it", COMMITTED_S);
    assert_eq!(kind(&mut repository), ConflictFileKind::Hidden);
}

#[test]
fn a_file_too_large_to_show_leaves_the_rest_of_the_pair() {
    let large = |word: &str| format!("{word}\n").repeat(1 << 19);
    let mut repository = Repository::new(&[(FILE, "f\n"), ("large.txt", &large("base"))]);
    for branch in ["a", "b"] {
        let text = large(&format!("of {branch}"));
        repository.branch(branch, &[(FILE, branch), ("large.txt", &text)]);
    }
    let read = repository.read();
    let pairs = repository.pairs();
    let files: Vec<(&str, ConflictFileKind, usize)> = pairs[0]
        .files
        .iter()
        .map(|file| (file.path.as_str(), file.kind, file.hunks.len()))
        .collect();
    let too_large = ("large.txt", ConflictFileKind::TooLarge, 0);
    assert_eq!(files, [(FILE, ConflictFileKind::Text, 1), too_large]);
    assert_eq!(pairs[0].files[1].commits_a[0].subject, "a says why");
    assert_eq!(untried(&read.conflicts), []);
    assert_eq!(repository.read().cost.trial_merges, 0, "it is not retried");
}

/// Many files, each small enough to show, are more together than one read may print.
#[test]
fn files_past_the_texts_of_one_pair_are_too_large_too() {
    fn as_refs(files: &[(String, String)]) -> Vec<(&str, &str)> {
        files
            .iter()
            .map(|(path, text)| (path.as_str(), text.as_str()))
            .collect()
    }

    let names: Vec<String> = (0..8).map(|number| format!("{number}.txt")).collect();
    let files = |word: &str| -> Vec<(String, String)> {
        let text = format!("{word}\n").repeat(1 << 17);
        names
            .iter()
            .map(|name| (name.clone(), text.clone()))
            .collect()
    };
    let mut repository = Repository::new(&as_refs(&files("base")));
    repository.branch("a", &as_refs(&files("of a")));
    repository.branch("b", &as_refs(&files("of b")));
    let pairs = repository.pairs();
    let kinds: Vec<ConflictFileKind> = pairs[0].files.iter().map(|file| file.kind).collect();
    assert_eq!(kinds.len(), 8);
    assert_eq!(kinds[0], ConflictFileKind::Text);
    assert_eq!(kinds[7], ConflictFileKind::TooLarge);
}

#[test]
fn a_long_collision_is_cut_and_the_rest_counted() {
    let lines = 4 * 30;
    let mine = |word: &str| -> String {
        (1..=lines)
            .map(|n| {
                if n % 4 == 1 {
                    format!("{word} {n}\n")
                } else {
                    format!("line {n}\n")
                }
            })
            .collect()
    };
    let block = |word: &str| -> String { (0..300).map(|n| format!("{word} {n}\n")).collect() };
    let wide = "w".repeat(5000);
    let mut repository = Repository::new(&[
        ("many.txt", &numbered(lines, &[])),
        ("block.txt", "before\n"),
        ("wide.txt", "narrow\n"),
    ]);
    for branch in ["a", "b"] {
        repository.branch(
            branch,
            &[
                ("many.txt", &mine(branch)),
                ("block.txt", &block(branch)),
                ("wide.txt", &format!("{branch}{wide}\n")),
            ],
        );
    }
    let pairs = repository.pairs();
    let file = |path: &str| {
        pairs[0]
            .files
            .iter()
            .find(|file| file.path == path)
            .expect("file")
    };
    let many = file("many.txt");
    assert_eq!(
        (many.hunks.len(), many.more_places.len()),
        (PLACES_PER_FILE, 10)
    );
    assert_eq!(
        (many.more_places[0].line_a, many.more_places[0].line_b),
        (81, 81)
    );
    let hunk = &file("block.txt").hunks[0];
    // The page shows eight and opens the rest, so it needs more than it shows.
    assert_eq!(LINES_PER_TEXT, 40);
    assert_eq!(
        (hunk.a.len(), hunk.more_a, hunk.more_b),
        (LINES_PER_TEXT, 260, 260)
    );
    assert_eq!((hunk.before.len(), hunk.more_before), (1, 0));
    assert!(file("wide.txt").hunks[0].a[0].chars().count() < 600);
}

#[test]
fn the_three_newest_commits_that_changed_the_file_are_its_reasons() {
    let mut repository = repository();
    repository.open("a", "main");
    for (subject, at_s) in ["one", "two", "three", "four"]
        .into_iter()
        .zip(COMMITTED_S..)
    {
        let text = numbered(10, &[(5, subject)]);
        repository.commit_at("a", &[(FILE, &text)], subject, at_s);
        repository.commit_at("a", &[("other.txt", subject)], "elsewhere", at_s);
    }
    rewrites(&repository, "b", 5);
    let pairs = repository.pairs();
    let subjects: Vec<&str> = pairs[0].files[0]
        .commits_a
        .iter()
        .map(|commit| commit.subject.as_str())
        .collect();
    assert_eq!(subjects, ["four", "three", "two"]);
}

/// Git lists the file under its new name, which the side that kept the old one never committed.
#[test]
fn a_renamed_file_keeps_the_reasons_of_the_side_that_knows_its_old_name() {
    let mut repository = repository();
    rewrites(&repository, "a", 5);
    repository.open("b", "main");
    git(&repository.at("b"), &["mv", FILE, "new.txt"]);
    let text = numbered(10, &[(5, "line 5 of b")]);
    repository.commit("b", &[("new.txt", &text)], "b moves it");
    let file = repository.pairs().remove(0).files.remove(0);
    assert_eq!(file.path, "new.txt");
    assert_eq!(file.commits_a[0].subject, "a says why");
    assert_eq!(file.commits_b[0].subject, "b moves it");
}

#[test]
fn a_file_its_branch_gives_a_merge_program_or_calls_binary_shows_no_lines() {
    let mut repository = Repository::new(&[("own.txt", "x\n"), ("bin.txt", "x\n"), (FILE, "x\n")]);
    git(
        &repository.root(),
        &["config", "merge.keep.driver", "exit 1"],
    );
    let attributes = "own.txt merge=keep\nbin.txt -merge\nf.txt merge=unknown\n";
    for branch in ["a", "b"] {
        let text = format!("{branch}\n");
        let files = [
            (".gitattributes", attributes),
            ("own.txt", &text),
            ("bin.txt", &text),
            (FILE, &text),
        ];
        repository.branch(branch, &files);
    }
    let pairs = repository.pairs();
    let kinds: Vec<(&str, ConflictFileKind, usize)> = pairs[0]
        .files
        .iter()
        .map(|file| (file.path.as_str(), file.kind, file.hunks.len()))
        .collect();
    assert_eq!(
        kinds,
        [
            ("bin.txt", ConflictFileKind::Binary, 0),
            (FILE, ConflictFileKind::Text, 1),
            ("own.txt", ConflictFileKind::OwnProgram, 0),
        ]
    );
}

/// A driver that only answers "merged" stays on. Any other program does not run, whoever names it,
/// so what it would make of the file is not known.
#[test]
fn a_file_whose_merge_program_did_not_run_is_told_apart() {
    let drivers = |scope: &str, keep: &str| {
        let person = if scope == "repository" {
            ""
        } else {
            "[merge \"keep\"]\n\tdriver = exit 1\n"
        };
        let mut repository =
            Repository::new(&[(FILE, "x\n"), (".gitattributes", "f.txt merge=keep\n")]);
        for branch in ["a", "b"] {
            repository.branch(branch, &[(FILE, &format!("{branch}\n"))]);
        }
        if scope != "person" {
            git(&repository.root(), &["config", "merge.keep.driver", keep]);
        }
        let global = repository.beside("global");
        std::fs::write(&global, person).expect("config");
        repository
            .environment
            .retain(|(name, _)| name != "GIT_CONFIG_GLOBAL");
        repository
            .environment
            .push(("GIT_CONFIG_GLOBAL".into(), global.into()));
        let pairs = repository.pairs();
        pairs.first().map(|pair| pair.files[0].kind)
    };
    let own = Some(ConflictFileKind::OwnProgram);
    assert_eq!(drivers("repository", "exit 1"), own);
    assert_eq!(drivers("both", "false"), own);
    assert_eq!(drivers("person", ""), own);
    assert_eq!(drivers("repository", "true"), None);
    // Git cannot start a lone `:`, in a terminal either, and stops with the file's lines.
    let text = Some(ConflictFileKind::Text);
    assert_eq!(drivers("repository", ":"), text);
}

/// Only the branches hold the attribute, not the checkout Git runs in: Git 2.41 reads them there.
#[test]
fn attributes_are_the_ones_of_the_commits() {
    let mut repository = repository();
    for branch in ["a", "b"] {
        rewrites(&repository, branch, 5);
        repository.commit(
            branch,
            &[(".gitattributes", "*.txt merge=union\n")],
            "union",
        );
    }
    assert_eq!(repository.pairs(), []);
}

#[test]
fn a_worktree_says_what_is_under_way_and_not_committed() {
    let mut repository = repository();
    rewrites(&repository, "a", 5);
    rewrites(&repository, "b", 5);
    repository.write("a", &[(FILE, "not committed\n"), ("unshared.txt", "x\n")]);
    let stopped = plain(&repository.at("b"), COMMITTED_S, &["merge", "a"], b"");
    assert!(!stopped.status.success());
    let pairs = repository.pairs();
    assert_eq!(
        pairs[0].files[0].hunks[0].a,
        ["line 5 of a"],
        "compared at its commit"
    );
    let side = |side: &worktree_conflicts::ConflictSide| (side.in_progress, side.uncommitted_files);
    assert_eq!(
        (side(&pairs[0].a), side(&pairs[0].b)),
        ((false, 1), (true, 1))
    );
}

#[test]
fn a_detached_worktree_is_named_by_its_folder_and_commit() {
    let mut repository = repository();
    rewrites(&repository, "a", 5);
    rewrites(&repository, "b", 5);
    git(&repository.at("b"), &["checkout", "-q", "--detach"]);
    let pairs = repository.pairs();
    assert_eq!(pairs.len(), 1);
    let named = [&pairs[0].a, &pairs[0].b].map(|side| side.branch.clone());
    let head = git(&repository.at("b"), &["rev-parse", "--short", "HEAD"]);
    assert!(named.contains(&format!("b {head}")), "{named:?}");
}

#[test]
fn a_missing_folder_an_unborn_branch_and_a_branch_without_commits_are_skipped() {
    let mut repository = repository();
    for branch in ["a", "b", "gone"] {
        rewrites(&repository, branch, 5);
    }
    repository.open("empty", "main");
    let unborn = repository.listed("unborn");
    git(
        &repository.root(),
        &["worktree", "add", "-q", "--orphan", "-b", "unborn", &unborn],
    );
    std::fs::remove_dir_all(repository.at("gone")).expect("removed");
    let Conflicts::Read {
        pairs,
        branches,
        untried,
        ..
    } = repository.read().conflicts
    else {
        panic!("no read");
    };
    assert_eq!(
        (ids(&pairs), branches, untried.len()),
        (vec!["a...b"], 2, 0)
    );
}

#[test]
fn one_worktree_left_is_said_before_anything_else() {
    let mut repository = repository();
    assert_eq!(repository.read().conflicts, Conflicts::OneWorktree);
    rewrites(&repository, "gone", 5);
    std::fs::remove_dir_all(repository.at("gone")).expect("removed");
    assert_eq!(repository.read().conflicts, Conflicts::OneWorktree);
}

/// The base branch is measured where it was last fetched, so its own checkout may be ahead of it.
#[test]
fn the_checkout_of_the_base_branch_is_no_branch_of_its_own() {
    let mut repository = repository();
    let fetched = "refs/remotes/origin/main";
    git(&repository.root(), &["update-ref", fetched, "main"]);
    rewrites(&repository, "a", 5);
    repository.commit(
        "main",
        &[(FILE, &numbered(10, &[(5, "not pushed")]))],
        "main",
    );
    let read = repository.read_with(&|_| {
        Some(Base {
            branch: "main".into(),
            reference: fetched.into(),
        })
    });
    let Conflicts::Read {
        pairs, branches, ..
    } = read.conflicts
    else {
        panic!("no read");
    };
    assert_eq!((ids(&pairs), branches), (vec![], 1));
}

#[test]
fn no_base_branch_is_not_a_failed_read_and_a_missing_git_is() {
    let mut repository = repository();
    rewrites(&repository, "a", 5);
    let name = || "repo".to_string();
    assert_eq!(
        repository.read_with(&|_| None).conflicts,
        Conflicts::NoBase { repository: name() }
    );
    if cfg!(windows) {
        // Windows also looks for a program on the path of the process that starts it.
        return;
    }
    repository.environment.retain(|(name, _)| name != "PATH");
    repository
        .environment
        .push(("PATH".into(), "/nowhere".into()));
    assert_eq!(
        repository.read().conflicts,
        Conflicts::Failed { repository: name() }
    );
}

#[test]
fn histories_with_no_commit_in_common_are_not_called_clean() {
    let mut repository = repository();
    rewrites(&repository, "a", 5);
    let folder = repository.listed("b");
    git(
        &repository.root(),
        &["worktree", "add", "-q", "--orphan", "-b", "b", &folder],
    );
    repository.commit("b", &[(FILE, "another history\n")], "b");
    let read = repository.read().conflicts;
    assert_eq!(
        untried(&read),
        [
            ("a...b", UntriedReason::Failed),
            ("b...main", UntriedReason::Failed)
        ]
    );
}

/// A record that names another repository's folder must not make Atlas read that one.
#[test]
fn a_worktree_folder_of_another_repository_is_not_read() {
    let mut repository = repository();
    rewrites(&repository, "a", 5);
    rewrites(&repository, "b", 5);
    let stranger = repository.at("b");
    std::fs::remove_dir_all(&stranger).expect("removed");
    std::fs::create_dir(&stranger).expect("folder");
    git(&stranger, &["init", "-q"]);
    std::fs::write(stranger.join(FILE), "private\n").expect("file");
    let read = repository.read().conflicts;
    assert_eq!(
        untried(&read),
        [
            ("a...b", UntriedReason::Failed),
            ("b...main", UntriedReason::Failed)
        ]
    );
}

#[test]
fn objects_the_repository_borrows_from_another_are_found() {
    #[cfg(not(windows))]
    tempfile::allow_names_windows_cannot_have();
    let mut repository = repository();
    rewrites(&repository, "a", 5);
    rewrites(&repository, "b", 5);
    let objects = repository.root().join(".git/objects");
    // What separates two folders in the list Git is handed, and here belongs to one name.
    let lender = if cfg!(windows) {
        "lender; objects"
    } else {
        "lender: objects"
    };
    let lender = repository.beside(lender);
    std::fs::rename(&objects, &lender).expect("moved");
    std::fs::create_dir_all(objects.join("info")).expect("folder");
    let names_lender = format!("{}\n", as_git_prints(&lender));
    std::fs::write(objects.join("info/alternates"), names_lender).expect("alternates");
    assert_eq!(ids(&repository.pairs()), ["a...b"]);
}

/// Git keeps a path as bytes, so a name that is no text is shown with replacement characters.
#[cfg(unix)]
#[test]
fn a_path_that_is_no_text_is_listed_and_never_dropped() {
    let mut repository = repository();
    let root = repository.root();
    let hash = |text: &str| {
        let made = plain(
            &root,
            COMMITTED_S,
            &["hash-object", "-w", "--stdin"],
            text.as_bytes(),
        );
        String::from_utf8(made.stdout)
            .expect("hash")
            .trim()
            .to_string()
    };
    let commit = |text: &str, parent: &str| {
        let mut row = format!("100644 blob {}\t", hash(text)).into_bytes();
        row.extend(b"\xb0\xa1.txt\0");
        let tree = plain(&root, COMMITTED_S, &["mktree", "-z"], &row);
        let tree = String::from_utf8(tree.stdout).expect("tree");
        let mut args = vec!["commit-tree", tree.trim(), "-m", "why"];
        if !parent.is_empty() {
            args.extend(["-p", parent]);
        }
        git(&root, &args)
    };
    let base = commit("base\n", "");
    git(&root, &["update-ref", "refs/heads/main", &base]);
    for branch in ["a", "b"] {
        let folder = repository.listed(branch);
        let head = commit(&format!("{branch}\n"), &base);
        let args = [
            "worktree",
            "add",
            "-q",
            "--no-checkout",
            "-b",
            branch,
            &folder,
            &head,
        ];
        git(&root, &args);
    }
    let pairs = repository.pairs();
    let file = &pairs[0].files[0];
    assert_eq!(file.path, "\u{fffd}\u{fffd}.txt");
    assert_eq!(
        (file.hunks[0].a[0].as_str(), file.commits_a.len()),
        ("a", 1)
    );
}

#[cfg(unix)]
#[test]
fn an_old_git_is_named_with_its_version() {
    let mut repository = repository();
    repository.stand_in_git(
        "case \"$*\" in *--version*) echo 'git version 2.37.1 (Apple Git-137)'; exit 0;; esac",
    );
    assert_eq!(repository.read().conflicts, Conflicts::OneWorktree);
    rewrites(&repository, "a", 5);
    let version = "2.37.1".to_string();
    assert_eq!(repository.read().conflicts, Conflicts::OldGit { version });
}

#[cfg(unix)]
#[test]
fn a_trial_without_a_verdict_is_never_clean() {
    let tree = "0123456789012345678901234567890123456789";
    for (said, kept) in [
        // A conflict that names no file.
        (format!("printf '{tree}\\0'; exit 1"), 1),
        ("exit 128".to_string(), 1),
        // Too slow for one run, which the next read would be as well.
        ("exec sleep 30".to_string(), 1),
    ] {
        let mut repository = repository();
        rewrites(&repository, "a", 5);
        rewrites(&repository, "b", 5);
        repository.stand_in_git(&format!("case \"$*\" in *merge-tree*) {said};; esac"));
        repository.limits.each_run = Duration::from_secs(3);
        let read = repository.read().conflicts;
        assert_eq!(untried(&read), [("a...b", UntriedReason::Failed)], "{said}");
        assert_eq!(repository.kept.verdicts(), kept, "{said}");
        assert_eq!(repository.read().cost.trial_merges, 0, "{said}");
        // Only a person's press tries it again.
        repository.kept.retry_failed();
        assert_eq!(repository.read().cost.trial_merges, 1, "{said}");
    }
}

/// The time of the whole read ran out, which says nothing about the pair.
#[test]
#[cfg(unix)]
fn a_pair_the_read_had_no_time_for_is_tried_by_the_next() {
    let mut repository = repository();
    rewrites(&repository, "a", 5);
    rewrites(&repository, "b", 5);
    let slow = repository.beside("slow");
    std::fs::write(&slow, "").expect("file");
    repository.stand_in_git(&format!(
        "case \"$*\" in *merge-tree*) [ -e '{}' ] && exec sleep 30;; esac",
        slow.display()
    ));
    repository.limits.whole_read = Duration::from_secs(4);
    let read = repository.read().conflicts;
    assert_eq!(untried(&read), [("a...b", UntriedReason::Limit)]);
    std::fs::remove_file(slow).expect("removed");
    repository.limits.whole_read = Duration::from_secs(30);
    assert_eq!(ids(&repository.pairs()), ["a...b"]);
}
