//! The history the validation keeps between calls follows the repository: kept while no commit
//! lands, read again as soon as one does, and never kept with a node it could not read.

#![expect(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    reason = "these tests start git and plant the files a repository holds"
)]

use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Arc;

use confined_files::ScanRoots;

use hardened_git::{RepoPath, Repository};
use source_scan::{DATING_WINDOW_COMMITS, Dating, WantedPath};
use vault_validation::{KeptHistory, MAX_REVISION_BYTES, MAX_REVISION_MEMBERS};

const NULL_DEVICE: &str = if cfg!(windows) { "NUL" } else { "/dev/null" };

fn git(folder: &Path, args: &[&str]) -> String {
    let output = Command::new("git")
        .args([
            "-c",
            "user.name=test",
            "-c",
            "user.email=test@example.invalid",
            "-c",
            "commit.gpgsign=false",
        ])
        .args(args)
        .current_dir(folder)
        .env("GIT_CONFIG_GLOBAL", NULL_DEVICE)
        .env("GIT_CONFIG_NOSYSTEM", "1")
        .output()
        .expect("git runs");
    assert!(
        output.status.success(),
        "git {args:?}: {}",
        String::from_utf8_lossy(&output.stderr)
    );
    String::from_utf8_lossy(&output.stdout).trim().to_string()
}

fn commit(folder: &Path, name: &str, text: &str, at: &str) -> String {
    std::fs::write(folder.join(name), text).expect("write");
    git(folder, &["add", "-A"]);
    let date = format!("{at}T09:00:00+00:00");
    let output = Command::new("git")
        .args([
            "-c",
            "user.name=test",
            "-c",
            "user.email=test@example.invalid",
            "-c",
            "commit.gpgsign=false",
            "commit",
            "-q",
            "-m",
            "change",
        ])
        .current_dir(folder)
        .env("GIT_CONFIG_GLOBAL", NULL_DEVICE)
        .env("GIT_CONFIG_NOSYSTEM", "1")
        .env("GIT_AUTHOR_DATE", &date)
        .env("GIT_COMMITTER_DATE", &date)
        .output()
        .expect("git runs");
    assert!(output.status.success());
    git(folder, &["rev-parse", "HEAD"])
}

fn repository() -> (tempfile::TempDir, PathBuf) {
    let scratch = tempfile::tempdir().expect("scratch");
    let folder = scratch.path().join("repo");
    std::fs::create_dir_all(folder.join("domains")).expect("folder");
    git(&folder, &["init", "-q", "-b", "main"]);
    (scratch, folder)
}

fn wanted(path: &str) -> Vec<WantedPath> {
    vec![WantedPath {
        key: path.to_string(),
        resolved: RepoPath::new(path).expect("a path"),
        dating: Dating::NewestCommit,
    }]
}

#[test]
fn what_the_history_said_is_kept_until_a_commit_lands_and_then_read_again() {
    let (_scratch, folder) = repository();
    let first = commit(&folder, "a.ts", "export const a = 1;\n", "2026-01-10");
    let repository = Repository::at(&folder);
    let kept = KeptHistory::default();

    let dated = |kept: &KeptHistory| {
        kept.dating(&repository, &wanted("a.ts"), DATING_WINDOW_COMMITS)
            .expect("dated")
    };
    let before = dated(&kept);
    assert_eq!(
        before[0]
            .as_ref()
            .expect("a commit touched it")
            .commit
            .as_str(),
        first
    );
    assert!(
        Arc::ptr_eq(&before, &dated(&kept)),
        "asked again with no commit, the kept answer is handed back"
    );

    let second = commit(&folder, "a.ts", "export const a = 2;\n", "2026-02-10");
    let after = dated(&kept);
    assert!(!Arc::ptr_eq(&before, &after), "the new commit is read");
    assert_eq!(
        after[0]
            .as_ref()
            .expect("a commit touched it")
            .commit
            .as_str(),
        second
    );
}

#[test]
fn the_revisions_of_a_node_are_kept_until_a_commit_lands_and_then_read_again() {
    let (_scratch, folder) = repository();
    let node = "domains/billing.md";
    commit(
        &folder,
        node,
        "---\nkind: domain\ncapabilities: [a]\n---\nBody\n",
        "2026-01-10",
    );
    let repository = Repository::at(&folder);
    let kept = KeptHistory::default();
    let revisions = |kept: &KeptHistory| {
        kept.node_revisions(
            &repository,
            &RepoPath::root(),
            &["domains/billing"],
            &|| false,
        )
    };
    let first = revisions(&kept);
    assert_eq!(first.by_slug["domains/billing"].len(), 1);
    assert!(Arc::ptr_eq(&first, &revisions(&kept)));

    commit(
        &folder,
        node,
        "---\nkind: domain\ncapabilities: [a, b]\n---\nBody\n",
        "2026-02-10",
    );
    let second = revisions(&kept);
    assert!(!Arc::ptr_eq(&first, &second), "the new commit is read");
    assert_eq!(second.by_slug["domains/billing"].len(), 2);
}

/// `HEAD` names another branch while the read runs and the first one again before it ends, so the
/// state is equal before and after.
#[test]
fn revisions_read_while_head_names_another_branch_are_those_of_the_commit_they_are_kept_under() {
    let (_scratch, folder) = repository();
    for (name, day) in [("a", "2026-01-10"), ("b", "2026-01-11")] {
        commit(
            &folder,
            &format!("domains/{name}.md"),
            "---\nkind: domain\n---\nBody\n",
            day,
        );
    }
    git(&folder, &["checkout", "-q", "-b", "other"]);
    commit(
        &folder,
        "domains/a.md",
        "---\nkind: domain\n---\nOther\n",
        "2026-02-10",
    );
    git(&folder, &["checkout", "-q", "main"]);

    let repository = Repository::at(&folder);
    let slugs = ["domains/a", "domains/b"];
    let asked = std::cell::Cell::new(0);
    let there_and_back = || {
        let branch = ["other", "main"][asked.replace(asked.get() + 1)];
        git(&folder, &["checkout", "-q", branch]);
        false
    };
    let kept = KeptHistory::default();
    let moved = kept.node_revisions(&repository, &RepoPath::root(), &slugs, &there_and_back);
    assert_eq!(asked.get(), slugs.len());
    let cold =
        KeptHistory::default().node_revisions(&repository, &RepoPath::root(), &slugs, &|| false);
    assert_eq!(moved, cold);
}

/// The same for dates, where one `git log` is the whole read: the `git` in front of the real one
/// switches the branch around that run alone. macOS checks a new program before its first run, and
/// on a busy machine that check alone outlasts the time a read gives one `git`, so the stand-in runs
/// here once, its body skipped.
#[cfg(unix)]
#[test]
fn dates_read_while_head_names_another_branch_are_those_of_the_commit_they_are_kept_under() {
    use std::os::unix::fs::PermissionsExt;
    const FIRST_RUN: &str = "ATLAS_STAND_IN_FIRST_RUN";

    let (scratch, folder) = repository();
    let on_main = commit(&folder, "a.ts", "export const a = 1;\n", "2026-01-10");
    git(&folder, &["checkout", "-q", "-b", "other"]);
    commit(&folder, "a.ts", "export const a = 2;\n", "2026-02-10");
    git(&folder, &["checkout", "-q", "main"]);

    let path = std::env::var("PATH").expect("a PATH");
    let real = std::env::split_paths(&path)
        .map(|place| place.join("git"))
        .find(|program| program.is_file())
        .expect("git on the PATH");
    let in_front = scratch.path().join("in-front");
    std::fs::create_dir(&in_front).expect("folder");
    let switched = scratch.path().join("switched");
    let script = format!(
        "#!/bin/sh\n[ -n \"${FIRST_RUN}\" ] && exit 0\nreal='{real}'\nfolder='{folder}'\ncase \" $* \" in\n*\" log \"*)\n  \"$real\" -C \"$folder\" symbolic-ref HEAD refs/heads/other\n  \"$real\" \"$@\"\n  ended=$?\n  \"$real\" -C \"$folder\" symbolic-ref HEAD refs/heads/main\n  : > '{switched}'\n  exit $ended;;\nesac\nexec \"$real\" \"$@\"\n",
        real = real.display(),
        folder = folder.display(),
        switched = switched.display(),
    );
    let program = in_front.join("git");
    std::fs::write(&program, script).expect("script");
    std::fs::set_permissions(&program, std::fs::Permissions::from_mode(0o755)).expect("mode");
    let first_run = Command::new(&program)
        .env(FIRST_RUN, "1")
        .output()
        .expect("the stand-in runs");
    assert!(
        first_run.status.success(),
        "the stand-in's first run failed"
    );

    let repository =
        Repository::at(&folder).with_search_path(format!("{}:{path}", in_front.display()).into());
    let dated = KeptHistory::default()
        .dating(&repository, &wanted("a.ts"), DATING_WINDOW_COMMITS)
        .expect("dated");
    assert!(switched.exists(), "the branch moved around the walk");
    assert_eq!(
        dated[0].as_ref().map(|date| date.commit.as_str()),
        Some(on_main.as_str())
    );
}

#[test]
fn an_answer_with_a_node_git_could_not_be_asked_about_is_never_kept() {
    let (_scratch, folder) = repository();
    let head = commit(
        &folder,
        "domains/billing.md",
        "---\nkind: domain\ncapabilities: [a]\n---\nBody\n",
        "2026-01-10",
    );
    let repository = Repository::at(&folder);
    let kept = KeptHistory::default();
    let revisions = |kept: &KeptHistory| {
        kept.node_revisions(
            &repository,
            &RepoPath::root(),
            &["domains/billing"],
            &|| false,
        )
    };
    assert!(revisions(&kept).is_complete());

    // The history still names a commit, but its object is gone: `git log` fails where the cheap
    // state check does not.
    let (folder_of_object, name) = head.split_at(2);
    let object = folder
        .join(".git/objects")
        .join(folder_of_object)
        .join(name);
    std::fs::remove_file(&object).expect("the commit object is loose");
    let fresh = KeptHistory::default();
    let broken = revisions(&fresh);
    assert!(!broken.is_complete(), "the node was not read");
    assert!(
        !Arc::ptr_eq(&broken, &revisions(&fresh)),
        "an answer with a gap is read again, not kept"
    );
}

/// One revision past a bound leaves its node unread, which a screen names as unavailable: a node
/// is never judged on part of its history, and the answer with the gap is not kept.
#[test]
fn a_node_with_a_revision_past_a_bound_is_unread_and_its_neighbours_are_read() {
    let (_scratch, folder) = repository();
    let note = |members: &str, body: &str| {
        format!("---\nkind: domain\ncontains: [{members}]\n---\n{body}\n")
    };
    commit(
        &folder,
        "domains/small.md",
        &note("a", "Body"),
        "2026-01-09",
    );
    let past_size = "x".repeat(MAX_REVISION_BYTES);
    commit(
        &folder,
        "domains/large.md",
        &note("a", &past_size),
        "2026-01-10",
    );
    commit(
        &folder,
        "domains/large.md",
        &note("a", "Body"),
        "2026-01-11",
    );
    let past_count: Vec<String> = (0..=MAX_REVISION_MEMBERS)
        .map(|index| format!("m{index}"))
        .collect();
    commit(
        &folder,
        "domains/listed.md",
        &note(&past_count.join(", "), "Body"),
        "2026-01-12",
    );
    commit(
        &folder,
        "domains/listed.md",
        &note("a", "Body"),
        "2026-01-13",
    );

    let repository = Repository::at(&folder);
    let kept = KeptHistory::default();
    let slugs = ["domains/large", "domains/small", "domains/listed"];
    let read = kept.node_revisions(&repository, &RepoPath::root(), &slugs, &|| false);
    assert_eq!(read.unread_slugs, ["domains/large", "domains/listed"]);
    assert_eq!(read.by_slug.keys().collect::<Vec<_>>(), ["domains/small"]);
    assert!(
        !Arc::ptr_eq(
            &read,
            &kept.node_revisions(&repository, &RepoPath::root(), &slugs, &|| false)
        ),
        "an answer with an unread node is read again, not kept"
    );
}

/// A read that must stop (its time is up, or a newer request replaced it) stops before its next
/// node: the nodes not reached are unread, which a screen names as unavailable, and the answer is
/// not kept. The stop here is a step budget, not a clock.
#[test]
fn a_read_told_to_stop_leaves_the_nodes_not_reached_unread_and_is_not_kept() {
    let (_scratch, folder) = repository();
    for (name, day) in [
        ("a", "2026-01-10"),
        ("b", "2026-01-11"),
        ("c", "2026-01-12"),
    ] {
        commit(
            &folder,
            &format!("domains/{name}.md"),
            "---\nkind: domain\ncapabilities: [x]\n---\nBody\n",
            day,
        );
    }
    let repository = Repository::at(&folder);
    let kept = KeptHistory::default();
    let slugs = ["domains/a", "domains/b", "domains/c"];
    let asked = std::cell::Cell::new(0);
    let after_one_node = || {
        asked.set(asked.get() + 1);
        asked.get() > 1
    };
    let stopped = kept.node_revisions(&repository, &RepoPath::root(), &slugs, &after_one_node);
    assert_eq!(stopped.by_slug.keys().collect::<Vec<_>>(), ["domains/a"]);
    assert_eq!(stopped.unread_slugs, ["domains/b", "domains/c"]);
    assert_eq!(
        asked.get(),
        2,
        "asked before each node it reached, and once more"
    );

    let whole = kept.node_revisions(&repository, &RepoPath::root(), &slugs, &|| false);
    assert!(
        !Arc::ptr_eq(&stopped, &whole),
        "the stopped read was not kept"
    );
    assert!(whole.is_complete());
}

#[test]
fn a_cosmetic_verdict_is_kept_under_the_stamp_it_was_judged_at_and_not_for_a_rewritten_file() {
    let (_scratch, folder) = repository();
    commit(&folder, "a.ts", "export const a = 1;\n", "2026-01-10");
    let root = ScanRoots::new(folder.clone(), folder.clone())
        .expect("roots")
        .allow(&folder, "rootPath")
        .expect("allowed");
    let stamp = |root: &confined_files::SourceRoot| {
        root.repository_file_stamp(&["a.ts"])
            .expect("a file is there")
    };
    let kept = KeptHistory::default();
    let judged_at = stamp(&root);
    assert_eq!(
        kept.cosmetic_verdict(&folder, "abc", "a.ts", judged_at),
        None
    );

    kept.keep_cosmetic_verdict(&folder, "abc", "a.ts", judged_at, true);
    assert_eq!(
        kept.cosmetic_verdict(&folder, "abc", "a.ts", judged_at),
        Some(true)
    );
    assert_eq!(
        kept.cosmetic_verdict(&folder, "def", "a.ts", judged_at),
        None,
        "another commit is another question"
    );

    std::fs::write(folder.join("a.ts"), "export const a = 1; // changed\n").expect("rewrite");
    assert_eq!(
        kept.cosmetic_verdict(&folder, "abc", "a.ts", stamp(&root)),
        None,
        "the file no longer has the stamp the verdict was reached at"
    );
}
