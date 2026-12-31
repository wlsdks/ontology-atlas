use std::path::PathBuf;
use std::process::Command;
use std::time::Duration;

use super::*;
use crate::briefing::{git_source_briefing, git_source_release_span, picked_identity};
use granted_vault::{EnforcedScope, grant_source_root};

struct Repositories {
    root: test_folder::TestFolder,
}

impl Repositories {
    fn new() -> Self {
        let root = test_folder::TestFolder::canonical("since-look");
        let fixture = Self { root };
        fixture.start("remote");
        fixture.commit("remote", "one");
        fixture
    }

    fn at(&self, repository: &str) -> PathBuf {
        confined_files::verbatim::canonicalize(self.root.join(repository)).unwrap()
    }

    fn start(&self, repository: &str) {
        let folder = self.root.join(repository);
        std::fs::create_dir_all(&folder).unwrap();
        let settings = [
            ("user.name", "fixture"),
            ("user.email", "fixture@example.invalid"),
        ];
        test_git_settings::repository(&folder, &settings);
    }

    fn git(&self, repository: &str, args: &[&str]) -> String {
        let out = Command::new("git")
            .args(args)
            .current_dir(self.root.join(repository))
            .output()
            .unwrap();
        let said = String::from_utf8_lossy(&out.stderr);
        assert!(out.status.success(), "{args:?}: {said}");
        String::from_utf8(out.stdout).unwrap().trim().into()
    }

    fn commit(&self, repository: &str, file: &str) -> String {
        std::fs::write(self.root.join(repository).join(file), file).unwrap();
        self.git(repository, &["add", "."]);
        self.git(repository, &["commit", "-qm", file]);
        self.git(repository, &["rev-parse", "HEAD"])
    }

    fn clone(&self, more: &[&str]) {
        let remote = confined_files::real_path(&self.root.join("remote")).unwrap();
        let from = format!("file://{}", remote.to_string_lossy());
        let args = [&["clone", "-q"], more, &[&from, "../copy"]].concat();
        self.git("remote", &args);
    }

    fn since(&self, repository: &str, tip: &str) -> MergedSinceLook {
        self.since_seen_from(repository, repository, tip)
    }

    fn since_seen_from(&self, open: &str, repository: &str, tip: &str) -> MergedSinceLook {
        let root = self.at(repository);
        grant_source_root(&root);
        let identity = picked_identity(&root.to_string_lossy()).unwrap();
        let budget = Budget::of(Duration::from_secs(30));
        let branch = branch_of(&identity);
        let looks = Some(last_seen(tip));
        let open = self.at(open);
        since(&open, identity, branch, looks, WhichLook::Latest, &budget).unwrap()
    }
}

fn last_seen(tip: &str) -> Looks {
    serde_json::from_value(serde_json::json!({
        "base": { "tip": tip, "at_ms": 1_800_000_000_000_u64 },
        "seen": { "tip": tip, "at_ms": 1_800_000_000_000_u64 },
    }))
    .unwrap()
}

#[test]
fn the_span_after_the_commit_last_seen_is_issued_and_read_as_a_release_is() {
    let _scope = EnforcedScope::granting(&[]);
    let fixture = Repositories::new();
    let seen = fixture.git("remote", &["rev-parse", "HEAD"]);
    fixture.commit("remote", "two");
    let newest = fixture.commit("remote", "three");

    let read = fixture.since("remote", &seen);
    let LookStart::Kept { snapshot, base, .. } = &read.start else {
        panic!("{read:?}");
    };
    assert_eq!((base, &read.tip), (&seen, &newest));
    let span = |snapshot: &str, base: &str| {
        let answer = git_source_release_span(
            read.source_root.clone(),
            snapshot.into(),
            Some(base.into()),
            read.tip.clone(),
        );
        serde_json::to_value(answer.unwrap()).unwrap()
    };
    let changes = span(snapshot, &seen);
    assert_eq!(changes["status"], "measured");
    let subjects: Vec<_> = changes["commits"]
        .as_array()
        .unwrap()
        .iter()
        .map(|c| &c["subject"])
        .collect();
    assert_eq!(subjects, ["three", "two"]);
    assert_eq!(span(snapshot, &newest)["status"], "stale");

    let nothing = fixture.since("remote", &newest);
    let LookStart::Kept { snapshot, .. } = &nothing.start else {
        panic!("{nothing:?}");
    };
    let none = span(snapshot, &newest);
    assert_eq!(
        (&none["status"], &none["commits"]),
        (&"measured".into(), &serde_json::json!([]))
    );
}

#[test]
fn a_commit_the_branch_lost_is_told_from_one_the_clone_never_had() {
    let _scope = EnforcedScope::granting(&[]);
    let fixture = Repositories::new();
    let seen = fixture.commit("remote", "two");
    fixture.git("remote", &["reset", "-q", "--hard", "HEAD~1"]);
    for file in ["three", "four", "five"] {
        fixture.commit("remote", file);
    }
    let gone = fixture.since("remote", &seen);
    assert!(matches!(gone.start, LookStart::Gone { .. }), "{gone:?}");

    let first = fixture.git("remote", &["rev-list", "--max-parents=0", "HEAD"]);
    fixture.clone(&["--depth", "2"]);
    let cut = fixture.since("copy", &first);
    assert!(matches!(cut.start, LookStart::Cut { .. }), "{cut:?}");
}

#[test]
fn a_question_git_cannot_answer_is_no_lost_commit() {
    let fixture = Repositories::new();
    let seen = fixture.git("remote", &["rev-parse", "HEAD"]);
    let budget = Budget::of(Duration::from_secs(30));
    let nowhere = fixture.root.join("nowhere");
    let asked = is_ancestor(&nowhere, &seen, &seen, &budget);
    assert!(matches!(asked, Err(Halt::Refused(UnreadWork::Unreadable))));
}

#[test]
fn without_an_integration_branch_each_branch_has_its_own_bookmark() {
    let _scope = EnforcedScope::granting(&[]);
    let fixture = Repositories::new();
    let seen = fixture.git("remote", &["rev-parse", "HEAD"]);
    fixture.git("remote", &["branch", "-m", "topic-a"]);
    let first = fixture.since("remote", &seen);
    fixture.git("remote", &["switch", "-qc", "topic-b"]);
    let second = fixture.since("remote", &seen);
    assert_eq!(first.branch.as_deref(), Some("topic-a"));
    assert_eq!(second.branch.as_deref(), Some("topic-b"));
    assert_ne!(first.line, second.line);
}

#[test]
fn the_age_of_the_last_fetch_is_of_the_branch_read_and_never_guessed() {
    let _scope = EnforcedScope::granting(&[]);
    let fixture = Repositories::new();
    let seen = fixture.git("remote", &["rev-parse", "HEAD"]);
    fixture.git("remote", &["branch", "other"]);
    assert_eq!(fixture.since("remote", &seen).fetched, Fetched::NoRemote);

    fixture.clone(&[]);
    assert_eq!(fixture.since("copy", &seen).fetched, Fetched::NeverRecorded);
    fixture.git("copy", &["fetch", "-q", "origin", "other"]);
    assert_eq!(fixture.since("copy", &seen).fetched, Fetched::NeverRecorded);
    fixture.git("copy", &["switch", "-qc", "work"]);
    fixture.git("copy", &["fetch", "-q", "origin"]);
    let fetched = fixture.since("copy", &seen).fetched;
    assert!(matches!(fetched, Fetched::At { .. }), "{fetched:?}");
}

#[test]
fn the_oldest_commit_of_a_shallow_clone_is_not_said_to_change_the_whole_tree() {
    let _scope = EnforcedScope::granting(&[]);
    let fixture = Repositories::new();
    for file in ["two", "three", "four"] {
        fixture.commit("remote", file);
    }
    fixture.clone(&["--depth", "2"]);
    let root = fixture.at("copy");
    grant_source_root(&root);
    let read = |root: &Path| {
        let answer = git_source_briefing(root.to_string_lossy().into(), 0, 253_402_300_800);
        serde_json::to_value(answer.unwrap()).unwrap()
    };
    let changes = read(&root);
    let paths = |at: usize| changes["commits"][at]["paths"].clone();
    assert_eq!(paths(0), serde_json::json!(["four"]));
    assert_eq!(paths(1), serde_json::json!([]));
    assert_eq!(
        changes["partialReasons"],
        serde_json::json!(["history-cut"])
    );
    assert_eq!(changes["netPaths"], serde_json::Value::Null);

    let whole = fixture.at("remote");
    grant_source_root(&whole);
    let first = &read(&whole)["commits"][3]["paths"];
    assert_eq!(first, &serde_json::json!(["one"]));
}

#[test]
fn the_repository_read_is_told_from_the_one_around_the_open_folder() {
    let fixture = Repositories::new();
    let seen = fixture.git("remote", &["rev-parse", "HEAD"]);
    fixture.git("remote", &["worktree", "add", "-q", "../linked"]);
    fixture.clone(&[]);
    std::fs::create_dir(fixture.root.join("remote/atlas")).unwrap();
    for (open, is_same) in [("remote/atlas", true), ("linked", true), ("copy", false)] {
        let since = fixture.since_seen_from(open, "remote", &seen);
        assert_eq!(since.is_of_open_repository, is_same, "{open}");
    }
}
