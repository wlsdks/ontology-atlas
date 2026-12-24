use std::process::Command;
use std::time::Duration;

use super::*;
use crate::git::briefing::git_source_briefing_patch;
use crate::test_folder::TestFolder;
use crate::vault::{EnforcedScope, grant_source_root};

const DOCUMENT: &str = "---\nkind: capability\ntitle: Pay\npath: src/pay\nelements:\n  - lib/till.ts\n  - elements/payroll\n---\n\nPay.\n";
const ELEMENT: &str = "---\nkind: element\ntitle: Payroll\npath: src/payroll.ts\n---\n\nPayroll.\n";

/// A repository with an ontology folder in it whose one capability cites a folder and a file, and
/// lists an element, which answers for its own code.
struct Fixture {
    root: TestFolder,
}

impl Fixture {
    fn new() -> (Self, EnforcedScope) {
        let fixture = Self {
            root: TestFolder::canonical("evidence-changes"),
        };
        for args in [
            &["init", "-q", "-b", "main"] as &[&str],
            &["config", "user.name", "fixture"],
            &["config", "user.email", "fixture@example.invalid"],
            &["config", "commit.gpgsign", "false"],
        ] {
            fixture.git(args);
        }
        fixture.commit(
            "base",
            &[
                ("atlas/capabilities/pay.md", DOCUMENT),
                ("atlas/elements/payroll.md", ELEMENT),
                ("src/pay/refund.ts", "one\n"),
                ("src/payroll.ts", "one\n"),
                ("lib/till.ts", "one\n"),
            ],
        );
        let scope = EnforcedScope::granting(&[fixture.root.join("atlas")]);
        grant_source_root(&fixture.root);
        (fixture, scope)
    }

    fn git(&self, args: &[&str]) -> String {
        let out = Command::new("git")
            .args(args)
            .current_dir(&*self.root)
            .output()
            .unwrap();
        assert!(
            out.status.success(),
            "{args:?}: {}",
            String::from_utf8_lossy(&out.stderr)
        );
        String::from_utf8(out.stdout).unwrap().trim().into()
    }

    fn commit(&self, subject: &str, files: &[(&str, &str)]) -> String {
        for (path, text) in files {
            let file = self.root.join(path);
            std::fs::create_dir_all(file.parent().unwrap()).unwrap();
            std::fs::write(file, text).unwrap();
        }
        self.git(&["add", "."]);
        self.git(&["commit", "-qm", subject]);
        self.git(&["rev-parse", "HEAD"])
    }

    fn read(&self, commits: &[&str]) -> EvidenceChanges {
        let budget = Budget::of(Duration::from_secs(30));
        let vault = GrantedVault::at(&self.root.join("atlas"));
        let commits = commits.iter().map(ToString::to_string).collect::<Vec<_>>();
        let commits = AskedCommits::try_from(commits).unwrap();
        evidence_changes_of(&vault, "capabilities/pay.md", None, &commits, &budget).unwrap()
    }
}

#[test]
fn each_commit_is_told_with_the_cited_files_alone_and_only_those_open() {
    let (f, _scope) = Fixture::new();
    let refund = f.commit(
        "feat: refund twice",
        &[
            ("src/pay/refund.ts", "one\ntwo\n"),
            ("src/payroll.ts", "one\ntwo\n"),
        ],
    );
    let elsewhere = f.commit("feat: payroll", &[("src/payroll.ts", "three\n")]);
    let till = f.commit("fix: till", &[("lib/till.ts", "two\n")]);
    let EvidenceChanges::Found { changes } = f.read(&[&till, &elsewhere, &refund]) else {
        panic!("not read")
    };
    let told: Vec<_> = changes
        .iter()
        .map(|change| {
            let paths: Vec<_> = change.files.iter().map(|file| file.path.as_str()).collect();
            (change.tip.clone(), change.subject.as_str(), paths)
        })
        .collect();
    assert_eq!(
        told,
        [
            (till, "fix: till", vec!["lib/till.ts"]),
            (
                refund.clone(),
                "feat: refund twice",
                vec!["src/pay/refund.ts"]
            ),
        ]
    );
    let change = &changes[1];
    let patch = |path: &str| {
        let patch = git_source_briefing_patch(
            change.source_root.clone(),
            change.head.clone(),
            change.base.clone(),
            refund.clone(),
            path.to_string(),
        );
        serde_json::to_value(patch.unwrap()).unwrap()
    };
    assert!(
        patch("src/pay/refund.ts")["patch"]
            .as_str()
            .unwrap()
            .contains("+two")
    );
    assert_eq!(patch("src/payroll.ts")["status"], "unavailable");
}

#[test]
fn a_change_of_a_cited_file_is_told_under_the_name_a_commit_gave_it_since() {
    let (f, _scope) = Fixture::new();
    f.git(&["mv", "lib/till.ts", "lib/register.ts"]);
    let moved = f.commit("refactor: name the till a register", &[]);
    let edited = f.commit("fix: register", &[("lib/register.ts", "two\n")]);
    let EvidenceChanges::Found { changes } = f.read(&[&edited, &moved]) else {
        panic!("not read")
    };
    let told: Vec<_> = changes
        .iter()
        .map(|change| (change.subject.as_str(), change.files[0].path.as_str()))
        .collect();
    assert_eq!(
        told,
        [
            ("fix: register", "lib/register.ts"),
            ("refactor: name the till a register", "lib/register.ts"),
        ]
    );
}

#[test]
fn a_name_that_is_no_commit_and_an_ungranted_repository_are_not_read() {
    let (f, scope) = Fixture::new();
    let unread = |why| EvidenceChanges::Unread { why };
    for name in ["--all", "HEAD"] {
        AskedCommits::try_from(vec![name.to_string()]).unwrap_err();
    }
    assert_eq!(
        f.read(&["0".repeat(40).as_str()]),
        unread(UnreadWork::Unreadable)
    );
    let head = f.git(&["rev-parse", "HEAD"]);
    drop(scope);
    let _vault_only = EnforcedScope::granting(&[f.root.join("atlas")]);
    assert_eq!(f.read(&[&head]), unread(UnreadWork::CodeUnreached));
}
