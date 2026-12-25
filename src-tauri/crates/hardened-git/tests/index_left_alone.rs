//! A question leaves the person's index as it was, to the byte and the time, so nobody's `git add`
//! meets a lock Atlas took. `git` refreshes the index as it reads, for each file that was only
//! touched, and the answers here are still those of a refreshed one.

#![expect(
    dead_code,
    reason = "the support module is shared with other test files, and no question here takes a turn"
)]

mod support;

use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

use hardened_git::{
    ChangeKind, GitInvocation, KeptIndexes, Purpose, Repository, hardened_command, run_git,
};
use support::{TempDir, for_git, isolated_environment, new_repository, plain_git};

/// Every file of a Git folder with its content and its time, and the time of each folder in it: a
/// lock that came and went moves that.
struct GitFolder {
    folder: PathBuf,
    entries: BTreeMap<PathBuf, (Vec<u8>, SystemTime)>,
}

impl GitFolder {
    fn of(repo: &Path) -> Self {
        let folder = repo.join(".git");
        let mut entries = BTreeMap::new();
        let mut folders = vec![folder.clone()];
        while let Some(folder) = folders.pop() {
            for entry in std::fs::read_dir(&folder).expect("the folder") {
                let path = entry.expect("an entry").path();
                if path.is_dir() {
                    folders.push(path);
                } else {
                    let content = std::fs::read(&path).expect("a file");
                    entries.insert(path.clone(), (content, modified(&path)));
                }
            }
            let time = modified(&folder);
            entries.insert(folder, (Vec::new(), time));
        }
        Self { folder, entries }
    }

    #[track_caller]
    fn is_as_it_was(&self, after: &str) {
        let now = Self::of(self.folder.parent().expect("the repository")).entries;
        let names = self.entries.keys().chain(now.keys());
        let moved = names.filter(|name| self.entries.get(*name) != now.get(*name));
        let moved: BTreeSet<_> = moved.collect();
        assert!(moved.is_empty(), "{after} wrote {moved:?}");
    }
}

fn modified(path: &Path) -> SystemTime {
    let found = std::fs::metadata(path).expect("a file");
    found.modified().expect("a time")
}

/// Nothing but the time of the file moves, and to one the index cannot have recorded.
fn touch(file: &Path) {
    let later = SystemTime::now() + Duration::from_secs(60);
    let open = std::fs::File::options().append(true).open(file);
    open.and_then(|open| open.set_modified(later))
        .expect("the file is touched");
}

/// A commit of five files, of which one is then edited, one only made a program and two only touched.
fn repository(base: &TempDir) -> PathBuf {
    let repo = new_repository(base, "repo");
    for name in ["edited.md", "same.md", "script.sh", "touched.md"] {
        std::fs::write(repo.join(name), format!("{name}\n")).expect("a file");
    }
    std::fs::write(repo.join("touched.bin"), b"\0\x01\x02").expect("a file");
    plain_git(&repo, &["add", "-A"]);
    plain_git(&repo, &["commit", "-qm", "one"]);
    std::fs::write(repo.join("edited.md"), "another text\n").expect("an edit");
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let program = std::fs::Permissions::from_mode(0o755);
        std::fs::set_permissions(repo.join("script.sh"), program).expect("the mode");
    }
    touch(&repo.join("touched.bin"));
    touch(&repo.join("touched.md"));
    repo
}

fn owned(args: &[&str]) -> Vec<String> {
    args.iter().map(|arg| (*arg).to_string()).collect()
}

/// The answer, which is the same three times: from the repository's own index, and twice with the one
/// that is kept for such questions.
fn asked(repo: &Path, args: &[&str], network: bool) -> String {
    let folder = TempDir::new("kept-indexes");
    let kept = KeptIndexes::inside(folder.join("all"));
    let args = owned(args);
    let ask = |kept| {
        let mut invocation = GitInvocation::new(repo, &args);
        invocation.network = network;
        invocation.kept = kept;
        invocation.environment = Some(isolated_environment());
        let output = run_git(invocation).expect("git runs");
        assert!(output.success(), "{args:?}: {}", output.stderr_text());
        output.stdout_text()
    };
    let answer = ask(None);
    for _ in 0..2 {
        assert_eq!(ask(Some(&kept)), answer, "{args:?} of the kept index");
    }
    answer
}

const CHANGED: &[&str] = if cfg!(unix) {
    &["edited.md", "script.sh"]
} else {
    &["edited.md"]
};

#[test]
fn a_question_leaves_the_index_alone_and_lists_what_changed_but_not_what_was_only_touched() {
    let base = TempDir::new("index-left-alone");
    let repo = repository(&base);
    let git_dir = format!("--git-dir={}", for_git(&repo.join(".git")));
    let work_tree = format!("--work-tree={}", for_git(&repo));
    let head = plain_git(&repo, &["rev-parse", "HEAD"]);
    let before = GitFolder::of(&repo);
    let refresh = ["-c", "diff.autoRefreshIndex=true"];

    for args in [
        &["diff", "--name-only"][..],
        &["diff", "--name-only", "HEAD"],
        &["diff", "--name-only", head.trim(), "--", "."],
        &[
            "diff",
            "--name-only",
            "--no-renames",
            "--ignore-submodules=all",
        ],
        &[refresh[0], refresh[1], "diff", "--name-only"],
        &[&git_dir, &work_tree, "diff", "--name-only", "HEAD"],
    ] {
        for network in [false, true] {
            let listed = asked(&repo, args, network);
            assert_eq!(listed.lines().collect::<Vec<_>>(), CHANGED, "{args:?}");
            before.is_as_it_was(&format!("{args:?}"));
        }
    }

    let counted = asked(&repo, &["diff", "--numstat", "HEAD"], false);
    let names: Vec<_> = counted
        .lines()
        .filter_map(|row| row.rsplit('\t').next())
        .collect();
    assert_eq!(names, CHANGED, "{counted}");
    let patch = asked(&repo, &["diff", "HEAD"], false);
    assert_eq!(
        patch.matches("diff --git ").count(),
        CHANGED.len(),
        "{patch}"
    );
    let blob = format!("{}:touched.md", head.trim());
    assert_eq!(
        asked(&repo, &["diff", &blob, "--", "touched.md"], false),
        ""
    );
    let same = ["diff", "--quiet", "--", "touched.md", "touched.bin"];
    assert_eq!(asked(&repo, &same, false), "");
    std::fs::write(repo.join("new.md"), "new\n").expect("a file");
    let status = ["status", "--porcelain", "--untracked-files=all"];
    let listed = asked(&repo, &status, false);
    assert_eq!(listed.lines().count(), CHANGED.len() + 1, "{listed}");
    std::fs::remove_file(repo.join("new.md")).expect("removed");

    let reader = Repository::at(&repo).with_environment(isolated_environment());
    let rows = reader.working_tree(&[]).expect("a status").rows;
    let rows: Vec<_> = rows
        .iter()
        .map(|row| (row.path.as_str(), row.kind))
        .collect();
    let modified = CHANGED.iter().map(|name| (*name, ChangeKind::Modified));
    assert_eq!(rows, modified.collect::<Vec<_>>());
    before.is_as_it_was("a question");
}

/// Whoever starts the command holds nothing that could take a copy of the index away again, so this
/// one lists a touched file as changed. It writes no more than the others.
#[test]
fn a_command_its_caller_starts_leaves_the_index_alone() {
    let base = TempDir::new("index-bare-command");
    let repo = repository(&base);
    let before = GitFolder::of(&repo);
    for args in [
        &["diff", "--name-only"][..],
        &["-c", "diff.autoRefreshIndex=true", "diff", "HEAD"],
        &["status", "--porcelain"],
    ] {
        for network in [false, true] {
            let environment = Some(isolated_environment());
            let command = hardened_command(&repo, args, Purpose::Ask, network, environment);
            let output = command.expect("a command").output().expect("git runs");
            assert!(output.status.success(), "{args:?}");
            assert!(String::from_utf8_lossy(&output.stdout).contains("edited.md"));
            before.is_as_it_was(&format!("{args:?}"));
        }
    }
}

/// For a repository inside this one `git diff` starts a `git status` there, which knows only the
/// environment it was given.
#[test]
fn a_question_with_a_network_leaves_the_index_of_a_repository_inside_alone() {
    let base = TempDir::new("index-inside");
    let inner = new_repository(&base, "inner");
    std::fs::write(inner.join("touched.md"), "text\n").expect("a file");
    plain_git(&inner, &["add", "-A"]);
    plain_git(&inner, &["commit", "-qm", "one"]);
    let outer = new_repository(&base, "outer");
    let from = for_git(&inner);
    let add = [
        "-c",
        "protocol.file.allow=always",
        "submodule",
        "add",
        "--quiet",
        &from,
        "inner",
    ];
    plain_git(&outer, &add);
    plain_git(&outer, &["commit", "-qm", "one"]);
    touch(&outer.join("inner/touched.md"));
    let before = GitFolder::of(&outer);

    for network in [false, true] {
        let listed = asked(
            &outer,
            &["diff", "--name-only", "--ignore-submodules=none"],
            network,
        );
        assert_eq!(listed, "");
        before.is_as_it_was(&format!("network: {network}"));
    }
}

/// `git` writes an index in two parts where the person set that, and the second into the
/// repository's folder, wherever the first is.
#[test]
fn an_index_of_the_callers_own_leaves_no_part_of_itself_in_the_git_folder() {
    let base = TempDir::new("index-split");
    let repo = repository(&base);
    test_git_settings::set(&repo, &[("core.splitIndex", "true")]);
    let own = base.join("index of the caller");
    std::fs::copy(repo.join(".git/index"), &own).expect("a copy");
    let before = GitFolder::of(&repo);

    let args = owned(&["diff", "--name-only"]);
    let mut invocation = GitInvocation::new(&repo, &args);
    let own = PathBuf::from(for_git(&own));
    invocation.index_file = Some(&own);
    invocation.environment = Some(isolated_environment());
    let output = run_git(invocation).expect("git runs");

    let listed = output.stdout_text();
    assert_eq!(listed.lines().collect::<Vec<_>>(), CHANGED);
    before.is_as_it_was("a question");
}

#[test]
fn a_question_leaves_no_part_of_a_kept_index_in_the_git_folder() {
    let base = TempDir::new("index-split-kept");
    let repo = repository(&base);
    test_git_settings::set(&repo, &[("core.splitIndex", "true")]);
    let before = GitFolder::of(&repo);
    for args in [
        &["status", "--porcelain", "--untracked-files=all"][..],
        &["diff", "--name-only"],
    ] {
        assert_eq!(asked(&repo, args, false).lines().count(), CHANGED.len());
        before.is_as_it_was(&format!("{args:?}"));
    }
}
