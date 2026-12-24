use std::process::Command;
use std::time::Duration;

use super::*;
use crate::git::briefing::git_source_briefing_patch;
use crate::test_git::connect;
use crate::vault::{EnforcedScope, GrantedVault, grant_source_root};

const START: i64 = 1_767_225_600;

/// A repository with the ontology folder `atlas` in it, as Atlas makes one.
struct Fixture {
    root: crate::test_folder::TestFolder,
    vault: PathBuf,
    clock: std::cell::Cell<i64>,
}

impl Fixture {
    fn new() -> Self {
        let root = crate::test_folder::TestFolder::canonical("last-work");
        let vault = root.join("app/atlas");
        std::fs::create_dir_all(&vault).unwrap();
        let fixture = Self {
            vault: crate::verbatim::canonicalize(&vault).unwrap(),
            root,
            clock: START.into(),
        };
        fixture.start("app");
        fixture
    }

    fn at(&self, repository: &str) -> PathBuf {
        crate::verbatim::canonicalize(self.root.join(repository)).unwrap()
    }

    fn start(&self, repository: &str) {
        std::fs::create_dir_all(self.root.join(repository)).unwrap();
        for args in [
            &["init", "-q", "-b", "main"] as &[&str],
            &["config", "user.name", "fixture"],
            &["config", "user.email", "fixture@example.invalid"],
            &["config", "commit.gpgsign", "false"],
        ] {
            self.git(repository, args);
        }
    }

    fn git(&self, repository: &str, args: &[&str]) -> String {
        let date = format!("{} +0000", self.clock.get());
        let out = Command::new("git")
            .args(args)
            .env("GIT_AUTHOR_DATE", &date)
            .env("GIT_COMMITTER_DATE", &date)
            .current_dir(self.root.join(repository))
            .output()
            .unwrap();
        assert!(
            out.status.success(),
            "{args:?}: {}",
            String::from_utf8_lossy(&out.stderr)
        );
        String::from_utf8(out.stdout).unwrap().trim().into()
    }

    /// Each commit is a minute after the one before.
    fn commit(&self, repository: &str, subject: &str, files: &[(&str, &str)]) -> String {
        self.clock.set(self.clock.get() + 60);
        for (path, text) in files {
            let file = self.root.join(repository).join(path);
            std::fs::create_dir_all(file.parent().unwrap()).unwrap();
            std::fs::write(file, text).unwrap();
        }
        self.git(repository, &["add", "."]);
        self.git(repository, &["commit", "--allow-empty", "-qm", subject]);
        self.git(repository, &["rev-parse", "HEAD"])
    }

    fn merge(&self, branch: &str, subject: &str) -> String {
        self.clock.set(self.clock.get() + 60);
        self.git("app", &["switch", "-q", "main"]);
        self.git("app", &["merge", "-q", "--no-ff", "-m", subject, branch]);
        self.git("app", &["rev-parse", "HEAD"])
    }

    fn grant(&self) -> EnforcedScope {
        let scope = EnforcedScope::granting(std::slice::from_ref(&self.vault));
        grant_source_root(&self.at("app"));
        scope
    }

    fn read(&self) -> LastWorkRead {
        last_work_of(
            &GrantedVault::at(&self.vault),
            &Budget::of(Duration::from_secs(30)),
        )
        .unwrap()
    }

    fn work(&self) -> FinishedWork {
        match self.read() {
            LastWorkRead::Found { work } => work,
            read => panic!("no work: {read:?}"),
        }
    }
}

fn paths(work: &FinishedWork) -> Vec<&str> {
    work.files.iter().map(|file| file.path.as_str()).collect()
}

fn unread(why: UnreadWork) -> LastWorkRead {
    LastWorkRead::Unread { why }
}

#[test]
fn a_branch_ahead_is_one_work_of_every_commit_it_adds() {
    let f = Fixture::new();
    let _scope = f.grant();
    let base = f.commit("app", "base", &[("src/a.ts", "one\n")]);
    f.git("app", &["switch", "-qc", "feat/next"]);
    f.commit("app", "feat: first", &[("src/a.ts", "one\ntwo\nthree\n")]);
    let tip = f.commit(
        "app",
        "feat: second",
        &[
            ("src/b.rs", "b\n"),
            ("src/b.test.ts", "t\n"),
            ("README.md", "r\n"),
        ],
    );
    let work = f.work();
    assert_eq!(paths(&work), ["src/a.ts", "src/b.rs"]);
    assert_eq!(
        work.files[0].lines,
        Some(ChangedLines {
            added: 2,
            removed: 0
        })
    );
    assert_eq!((work.base.as_deref(), work.tip), (Some(&*base), tip));
    assert_eq!(work.branch.as_deref(), Some("feat/next"));
    assert_eq!(work.commits_ahead, Some(Count::of(2)));
    assert_eq!(work.subject, "feat: second");
    assert_eq!(work.passed_over, Count::of(0));
}

#[test]
fn a_branch_that_took_main_in_again_holds_only_its_own_changes() {
    let f = Fixture::new();
    let _scope = f.grant();
    f.commit("app", "base", &[("src/a.ts", "one\n")]);
    f.git("app", &["switch", "-qc", "feat/next"]);
    f.commit("app", "feat: own", &[("src/own.ts", "own\n")]);
    f.git("app", &["switch", "-q", "main"]);
    f.commit("app", "fix: theirs", &[("src/theirs.ts", "theirs\n")]);
    f.git("app", &["switch", "-q", "feat/next"]);
    f.git(
        "app",
        &["merge", "-q", "--no-ff", "-m", "Merge main", "main"],
    );
    let work = f.work();
    assert_eq!(paths(&work), ["src/own.ts"]);
    assert_eq!(work.subject, "feat: own");
    assert_eq!(work.commits_ahead, Some(Count::of(1)));
}

#[test]
fn on_the_integration_branch_a_newer_merge_of_documents_alone_is_passed_over_and_counted() {
    let f = Fixture::new();
    let _scope = f.grant();
    let base = f.commit("app", "base", &[("src/a.ts", "one\n")]);
    f.git("app", &["switch", "-qc", "feat/code"]);
    f.commit("app", "feat: one", &[("src/a.ts", "two\n")]);
    f.commit("app", "feat: two", &[("src/b.ts", "b\n")]);
    let merged = f.merge("feat/code", "Merge #7: feat: code");
    f.git("app", &["switch", "-qc", "docs/words"]);
    f.commit("app", "docs: words", &[("docs/a.md", "words\n")]);
    f.merge("docs/words", "Merge #8: docs: words");
    let work = f.work();
    assert_eq!((work.base.as_deref(), &work.tip), (Some(&*base), &merged));
    assert_eq!(paths(&work), ["src/a.ts", "src/b.ts"]);
    assert_eq!(work.subject, "Merge #7: feat: code");
    assert_eq!(work.branch.as_deref(), Some("main"));
    assert_eq!(work.commits_ahead, None);
    assert_eq!(work.passed_over, Count::of(1));

    f.git("app", &["switch", "-qc", "docs/more"]);
    f.commit("app", "docs: more", &[("docs/b.md", "more\n")]);
    let behind_documents = f.work();
    assert_eq!(behind_documents.tip, merged);
    assert_eq!(behind_documents.passed_over, Count::of(2));
}

#[test]
fn a_repository_whose_works_changed_no_code_says_how_many_were_looked_at() {
    let f = Fixture::new();
    let _scope = f.grant();
    f.commit("app", "docs: one", &[("README.md", "one\n")]);
    f.commit("app", "docs: two", &[("README.md", "two\n")]);
    assert_eq!(
        f.read(),
        LastWorkRead::NoCode {
            passed_over: Count::of(2)
        }
    );
}

#[test]
fn the_first_commit_is_a_work_compared_from_nothing() {
    let f = Fixture::new();
    let _scope = f.grant();
    f.commit("app", "start", &[("src/a.ts", "one\n")]);
    let work = f.work();
    assert_eq!(
        (work.base.as_deref(), paths(&work)),
        (None, vec!["src/a.ts"])
    );
}

#[test]
fn a_folder_outside_git_or_before_its_first_commit_has_no_history() {
    let f = Fixture::new();
    let _scope = f.grant();
    assert_eq!(f.read(), unread(UnreadWork::NoHistory));
    std::fs::remove_dir_all(f.at("app").join(".git")).unwrap();
    assert_eq!(f.read(), unread(UnreadWork::NoHistory));
}

#[test]
fn a_connected_code_folder_is_read_in_place_of_the_repository_around_the_folder() {
    let f = Fixture::new();
    let _scope = f.grant();
    f.commit("app", "around", &[("src/around.ts", "a\n")]);
    f.start("code");
    f.commit("code", "connected", &[("src/connected.ts", "c\n")]);
    connect(&f.vault, &[("shop", &f.at("code"))]);
    assert_eq!(f.read(), unread(UnreadWork::CodeUnreached), "not granted");
    grant_source_root(&f.at("code"));
    assert_eq!(paths(&f.work()), ["src/connected.ts"]);
}

#[test]
fn of_two_connected_code_folders_the_newest_work_is_the_last() {
    let f = Fixture::new();
    let _scope = f.grant();
    for name in ["new", "old"] {
        f.start(name);
        f.clock.set(if name == "new" { START + 900 } else { START });
        f.commit(name, name, &[("src/a.ts", name)]);
        grant_source_root(&f.at(name));
    }
    connect(&f.vault, &[("one", &f.at("new")), ("two", &f.at("old"))]);
    assert_eq!(f.work().subject, "new");
}

#[test]
fn past_the_most_files_listed_the_largest_stand_and_the_rest_are_counted() {
    let f = Fixture::new();
    let _scope = f.grant();
    let names: Vec<String> = (0..FILES_LISTED + 3)
        .map(|at| format!("src/{at:04}.ts"))
        .collect();
    let mut files: Vec<(&str, &str)> = names.iter().map(|name| (&**name, "a\n")).collect();
    files.last_mut().unwrap().1 = "a\nb\nc\n";
    f.commit("app", "many", &files);
    let work = f.work();
    assert_eq!(work.files.len(), FILES_LISTED);
    assert_eq!(work.files[0].path, names[FILES_LISTED + 2]);
    assert_eq!(work.files_left_out, Count::of(3));
}

#[test]
fn the_lines_of_a_listed_file_are_read_and_no_program_of_the_repository_runs() {
    let f = Fixture::new();
    let _scope = f.grant();
    f.commit("app", "base", &[("src/a.ts", "before\n")]);
    let marker = f.root.join("ran");
    let touch = format!("touch {}", marker.display());
    let hooks = f.root.join("hooks");
    std::fs::create_dir_all(&hooks).unwrap();
    f.git("app", &["switch", "-qc", "feat/next"]);
    f.commit(
        "app",
        "change",
        &[
            ("src/a.ts", "after\n"),
            (".gitattributes", "*.ts diff=hostile filter=hostile\n"),
        ],
    );
    for (key, value) in [
        ("diff.external", touch.as_str()),
        ("diff.hostile.command", &touch),
        ("diff.hostile.textconv", &touch),
        ("filter.hostile.clean", &touch),
        ("filter.hostile.smudge", &touch),
        ("filter.hostile.process", &touch),
        ("core.fsmonitor", &touch),
        ("core.hooksPath", &hooks.to_string_lossy()),
    ] {
        f.git("app", &["config", key, value]);
    }
    #[cfg(unix)]
    for hook in ["post-index-change", "reference-transaction"] {
        use std::os::unix::fs::PermissionsExt;
        let file = hooks.join(hook);
        std::fs::write(&file, format!("#!/bin/sh\n{touch}\n")).unwrap();
        std::fs::set_permissions(&file, std::fs::Permissions::from_mode(0o755)).unwrap();
    }

    let work = f.work();
    assert_eq!(paths(&work), ["src/a.ts"]);
    let patch = |path: &str| {
        let asked = git_source_briefing_patch(
            work.source_root.clone(),
            work.head.clone(),
            work.base.clone(),
            work.tip.clone(),
            path.into(),
        );
        serde_json::to_value(asked.unwrap()).unwrap()
    };
    let shown = patch("src/a.ts");
    assert_eq!(shown["status"], "measured");
    assert!(shown["patch"].as_str().unwrap().contains("-before\n+after"));
    assert_eq!(patch(".gitattributes")["status"], "unavailable");
    assert!(!marker.exists());
}

#[test]
fn a_read_whose_time_is_up_is_late_and_not_a_repository_without_work() {
    let f = Fixture::new();
    let _scope = f.grant();
    f.commit("app", "start", &[("src/a.ts", "one\n")]);
    assert_eq!(
        last_work_of(&GrantedVault::at(&f.vault), &Budget::of(Duration::ZERO)),
        Err(Late)
    );
}

/// Names alone: writing twenty thousand files would take longer than the read under test.
fn commit_data_files(f: &Fixture, folder: &str, count: usize, also: &[(&str, &str)]) -> String {
    let blob = f.git("app", &["hash-object", "-w", "--stdin"]);
    let listed: String = (0..count)
        .map(|at| format!("100644 {blob}\t{folder}/{at:05}.csv\n"))
        .collect();
    let mut index = Command::new("git")
        .args(["update-index", "--index-info"])
        .current_dir(f.root.join("app"))
        .stdin(std::process::Stdio::piped())
        .spawn()
        .unwrap();
    std::io::Write::write_all(index.stdin.as_mut().unwrap(), listed.as_bytes()).unwrap();
    assert!(index.wait().unwrap().success());
    for (path, text) in also {
        let file = f.root.join("app").join(path);
        std::fs::create_dir_all(file.parent().unwrap()).unwrap();
        std::fs::write(file, text).unwrap();
        f.git("app", &["add", path]);
    }
    f.clock.set(f.clock.get() + 60);
    f.git("app", &["commit", "-qm", "feat: with data"]);
    f.git("app", &["rev-parse", "HEAD"])
}

#[test]
fn a_code_file_past_the_most_paths_of_one_read_is_still_found() {
    let f = Fixture::new();
    let _scope = f.grant();
    f.commit("app", "base", &[("src/old.ts", "one\n")]);
    let tip = commit_data_files(&f, "data", PATH_LIMIT + 1, &[("src/pay.ts", "pay\n")]);
    let work = f.work();
    assert_eq!((paths(&work), &work.tip), (vec!["src/pay.ts"], &tip));

    f.commit("app", "docs: later", &[("README.md", "words\n")]);
    let after_documents = f.work();
    assert_eq!(after_documents.tip, tip);
    assert_eq!(after_documents.passed_over, Count::of(1));
}

#[test]
fn a_branch_whose_newest_commit_is_past_one_read_is_not_taken_for_the_work_before_it() {
    let f = Fixture::new();
    let _scope = f.grant();
    f.commit("app", "base", &[("src/old.ts", "one\n")]);
    f.git("app", &["switch", "-qc", "feat/data"]);
    f.commit("app", "docs: plan", &[("docs/plan.md", "plan\n")]);
    // Each file is told in some 250 bytes, so these are past `HISTORY_BYTES`.
    let folder = "d".repeat(140);
    let tip = commit_data_files(&f, &folder, 40_000, &[("src/pay.ts", "pay\n")]);
    assert_eq!(f.work().tip, tip);
}

#[test]
fn a_history_cut_at_the_work_says_so_and_lists_no_whole_repository() {
    let f = Fixture::new();
    f.commit("app", "base", &[("src/a.ts", "one\n"), ("src/b.ts", "b\n")]);
    f.commit("app", "feat: next", &[("src/a.ts", "two\n")]);
    f.commit("app", "docs: words", &[("README.md", "words\n")]);
    for (depth, name) in [
        ("--depth=1", "cut"),
        ("--depth=2", "reached"),
        ("--depth=3", "enough"),
    ] {
        f.git(".", &["clone", "-q", "--no-local", depth, "app", name]);
    }
    let read = |name: &str| {
        let vault = f.root.join(name).join("atlas");
        std::fs::create_dir_all(&vault).unwrap();
        let vault = crate::verbatim::canonicalize(&vault).unwrap();
        let _scope = EnforcedScope::granting(std::slice::from_ref(&vault));
        grant_source_root(&f.at(name));
        last_work_of(
            &GrantedVault::at(&vault),
            &Budget::of(Duration::from_secs(30)),
        )
        .unwrap()
    };
    assert_eq!(read("cut"), unread(UnreadWork::HistoryCut));
    assert_eq!(read("reached"), unread(UnreadWork::HistoryCut));
    let LastWorkRead::Found { work } = read("enough") else {
        panic!("the work and the commit before it are here");
    };
    assert_eq!(paths(&work), ["src/a.ts"]);
}

#[test]
fn a_branch_with_no_commit_of_main_shows_its_own_work() {
    let f = Fixture::new();
    let _scope = f.grant();
    f.commit("app", "main", &[("src/main.ts", "main\n")]);
    f.git("app", &["switch", "-q", "--orphan", "fresh"]);
    f.commit("app", "feat: start", &[("src/fresh.ts", "fresh\n")]);
    let tip = f.commit("app", "feat: more", &[("src/more.ts", "more\n")]);
    let work = f.work();
    assert_eq!(paths(&work), ["src/fresh.ts", "src/more.ts"]);
    assert_eq!((work.base.as_deref(), work.tip), (None, tip));
    assert_eq!(work.branch.as_deref(), Some("fresh"));
    assert_eq!(work.commits_ahead, Some(Count::of(2)));
}

#[test]
fn a_first_commit_is_read_where_the_person_has_git_hide_its_files() {
    let f = Fixture::new();
    let _scope = f.grant();
    f.commit("app", "start", &[("src/a.ts", "one\n")]);
    f.git("app", &["config", "log.showRoot", "false"]);
    assert_eq!(paths(&f.work()), ["src/a.ts"]);
}

#[test]
fn a_file_whose_name_may_hold_a_secret_is_listed_and_its_lines_are_withheld() {
    let f = Fixture::new();
    let _scope = f.grant();
    f.commit("app", "base", &[("src/a.ts", "one\n")]);
    f.commit("app", "feat: lex", &[("src/tokens/lex.rs", "secret\n")]);
    let work = f.work();
    let asked = git_source_briefing_patch(
        work.source_root,
        work.head,
        work.base,
        work.tip,
        work.files[0].path.clone(),
    );
    let patch = serde_json::to_value(asked.unwrap()).unwrap();
    assert_eq!(
        (&patch["status"], &patch["patch"]),
        (&"withheld".into(), &"".into())
    );
}
