//! The typed read API against real repositories: it answers what `git` says, takes names only as
//! typed values, and every read runs under the hardening, so a repository whose config would run
//! code on a read runs none through any method.

#![allow(
    dead_code,
    reason = "the support module is shared with other test files, and which of its parts this \
              file leaves unused differs by platform"
)]

mod support;

use std::collections::HashSet;
use std::path::Path;

use hardened_git::{
    BlobAt, ChangeKind, CommitId, GitReadError, GitRunError, HeadState, OperationInProgress,
    RepoPath, Repository,
};
use support::{
    TempDir, commit_note, isolated_environment, new_repository, plain_git, plain_git_lenient,
};

fn repository(path: &Path) -> Repository {
    Repository::at(path).with_environment(isolated_environment())
}

fn path(text: &str) -> RepoPath {
    RepoPath::new(text).expect("a valid repository path")
}

fn head_of(repo: &Path) -> CommitId {
    CommitId::new(&plain_git(repo, &["rev-parse", "HEAD"])).expect("a commit id")
}

#[expect(
    clippy::too_many_lines,
    reason = "kept whole until the function-size follow-up splits it"
)]
#[test]
fn every_read_answers_what_git_says_about_a_repository() {
    let base = TempDir::new("typed-answers");
    let repo = new_repository(&base, "repo");
    plain_git(&repo, &["checkout", "-q", "-b", "main"]);
    commit_note(&repo);
    let first = head_of(&repo);
    std::fs::create_dir_all(repo.join("docs")).expect("docs");
    std::fs::write(repo.join("docs/guide.md"), "guide\n").expect("guide");
    std::fs::write(repo.join("note.md"), "# two\n").expect("note");
    plain_git(&repo, &["add", "-A"]);
    plain_git(&repo, &["commit", "-qm", "two: a\u{1f}b"]);
    let second = head_of(&repo);
    std::fs::write(repo.join("note.md"), "# three, uncommitted\n").expect("edit");
    std::fs::write(repo.join("untracked file.md"), "new\n").expect("untracked");
    std::fs::remove_file(repo.join("docs/guide.md")).expect("delete");
    let reader = repository(&repo);

    assert_eq!(reader.head().expect("head"), Some(second.clone()));
    assert_eq!(under_way(&repo), None);
    let facts = reader.facts().expect("facts").expect("inside a repository");
    assert_eq!(
        std::fs::canonicalize(&facts.top_level).expect("the top exists"),
        std::fs::canonicalize(&repo).expect("the repository exists"),
        "the top is the folder asked about"
    );
    assert!(!facts.shallow);

    let tree = reader.working_tree(&[]).expect("working tree");
    assert_eq!(
        tree.head,
        HeadState::Branch {
            branch: "main".to_string(),
            commit: second.clone()
        },
        "head and branch come from the same run as the rows"
    );
    let mut rows: Vec<(String, ChangeKind, bool, bool)> = tree
        .rows
        .into_iter()
        .map(|row| (row.path, row.kind, row.staged, row.unstaged))
        .collect();
    rows.sort_by(|left, right| left.0.cmp(&right.0));
    assert_eq!(
        rows,
        [
            (
                "docs/guide.md".to_string(),
                ChangeKind::Deleted,
                false,
                true
            ),
            ("note.md".to_string(), ChangeKind::Modified, false, true),
            (
                "untracked file.md".to_string(),
                ChangeKind::Untracked,
                false,
                true
            ),
        ]
    );
    let scoped = reader.working_tree(&[path("docs")]).expect("scoped status");
    assert_eq!(scoped.rows.len(), 1);

    let history = reader.history(&path("."), 10).expect("log");
    assert_eq!(
        history
            .iter()
            .map(|commit| commit.subject.as_str())
            .collect::<Vec<_>>(),
        ["two: a\u{1f}b", "one"]
    );
    assert_eq!(history[0].hash, second.as_str());
    assert_eq!(
        reader.history(&path("docs"), 10).expect("scoped log").len(),
        1
    );
    assert_eq!(reader.history(&path("."), 1).expect("limited").len(), 1);

    let commits = reader
        .file_commits(None, &path("note.md"), 5)
        .expect("file commits");
    assert_eq!(
        commits
            .iter()
            .map(|(commit, _)| commit.clone())
            .collect::<Vec<_>>(),
        [second.clone(), first.clone()]
    );
    assert!(
        commits[0].1.contains('T'),
        "an ISO author time: {}",
        commits[0].1
    );

    let old = BlobAt {
        commit: first.clone(),
        path: path("note.md"),
    };
    let absent = BlobAt {
        commit: first,
        path: path("docs/guide.md"),
    };
    let asked = [
        old,
        absent,
        BlobAt {
            commit: second,
            path: path("docs/guide.md"),
        },
    ];
    assert_eq!(
        reader.blobs(&asked).expect("blobs"),
        [Some(b"# one\n".to_vec()), None, Some(b"guide\n".to_vec())]
    );
    assert_eq!(
        reader.blob_sizes(&asked).expect("sizes"),
        [Some(6), None, Some(6)]
    );
    assert_eq!(
        reader.blobs(&[]).expect("none"),
        Vec::<Option<Vec<u8>>>::new()
    );
}

#[test]
fn one_object_that_is_not_here_is_enough_to_miss_some() {
    let base = TempDir::new("typed-has-all");
    let repo = new_repository(&base, "repo");
    commit_note(&repo);
    let reader = repository(&repo);
    let head = reader.head().expect("a head").expect("a commit");
    let missing = CommitId::new(&"1".repeat(head.as_str().len())).expect("an id");
    assert!(reader.has_all(&[]).expect("none"));
    assert!(
        reader
            .has_all(&[head.clone(), head.clone()])
            .expect("there")
    );
    assert!(!reader.has_all(&[head, missing]).expect("one is not"));
}

/// Git for Windows prints the top of a repository as `C:/Users/me/repo`, with forward slashes
/// and a line feed alone, because it writes standard output in binary mode (`mingw_startup` in
/// git's `compat/mingw.c`). The top is kept as printed: no carriage return and no `\\?\` prefix on
/// it, and a path Windows opens.
#[cfg(windows)]
#[test]
fn a_windows_top_level_is_a_path_windows_opens_with_no_line_ending_on_it() {
    let base = TempDir::new("typed-windows-top");
    let repo = new_repository(&base, "repo");
    let facts = repository(&repo)
        .facts()
        .expect("facts")
        .expect("inside a repository");
    let printed = facts.top_level.to_string_lossy().into_owned();
    assert!(
        !printed.contains('\r') && !printed.starts_with(r"\\?\"),
        "{printed}"
    );
    assert!(facts.top_level.is_dir(), "{printed}");
}

#[test]
fn a_folder_outside_a_repository_has_no_facts_head_or_working_tree() {
    let base = TempDir::new("typed-none");
    let folder = base.join("plain");
    std::fs::create_dir_all(&folder).expect("folder");
    let reader = repository(&folder);
    assert_eq!(reader.facts().expect("facts"), None);
    assert_eq!(reader.top_level().expect("top"), None);
    assert_eq!(reader.head().expect("head"), None);
    assert!(reader.working_tree(&[]).is_err());
    assert!(reader.history(&path("."), 5).is_err());
}

#[test]
fn a_repository_before_its_first_commit_names_its_branch_and_has_no_commit() {
    let base = TempDir::new("typed-unborn");
    let repo = new_repository(&base, "repo");
    plain_git(&repo, &["checkout", "-q", "-b", "trunk"]);
    std::fs::write(repo.join("draft.md"), "draft\n").expect("draft");
    let reader = repository(&repo);
    assert_eq!(reader.head().expect("head"), None);
    let tree = reader.working_tree(&[]).expect("working tree");
    assert_eq!(
        tree.head,
        HeadState::Unborn {
            branch: "trunk".to_string()
        }
    );
    assert_eq!(tree.rows.len(), 1);
    assert!(
        reader.history(&path("."), 5).is_err(),
        "no commit is an error the caller turns into an empty list, not a silent empty history"
    );
    assert!(reader.touch_history(None, &[path("draft.md")], 5).is_err());
    assert!(reader.facts().expect("facts").is_some());
    assert!(
        reader.history_state().is_err(),
        "no commit is no history, so nothing is kept under it"
    );
}

#[test]
fn the_history_state_moves_with_a_commit_and_stays_while_only_the_working_tree_changes() {
    let base = TempDir::new("typed-history-state");
    let repo = new_repository(&base, "repo");
    plain_git(&repo, &["checkout", "-q", "-b", "main"]);
    commit_note(&repo);
    let reader = repository(&repo);
    let before = reader.history_state().expect("a state");

    std::fs::write(repo.join("note.md"), "# edited, not committed\n").expect("edit");
    std::fs::write(repo.join("new.md"), "untracked\n").expect("untracked");
    assert_eq!(reader.history_state().expect("a state"), before);

    commit_note(&repo);
    assert_ne!(reader.history_state().expect("a state"), before);
}

#[test]
fn a_rename_is_two_rows_and_odd_names_are_read_whole() {
    #[cfg(not(windows))]
    tempfile::allow_names_windows_cannot_have();
    let base = TempDir::new("typed-odd");
    let repo = new_repository(&base, "repo");
    std::fs::write(repo.join("old name.md"), "body of the old file\n").expect("old");
    std::fs::write(repo.join("한글 파일.md"), "korean\n").expect("korean");
    plain_git(&repo, &["add", "-A"]);
    plain_git(&repo, &["commit", "-qm", "seed"]);
    plain_git(&repo, &["mv", "old name.md", "new name.md"]);
    // The person's own rename settings must not decide what the answer holds: not `status`'s, not
    // `diff`'s, and not `log.follow`, which would add the history of the old name to the new one.
    for (key, value) in [
        ("status.renames", "copies"),
        ("diff.renames", "copies"),
        ("log.follow", "true"),
    ] {
        plain_git(&repo, &["config", key, value]);
    }
    // Windows refuses a control character in a file name, so a tab-named file exists only on Unix.
    let tab_name = cfg!(unix).then_some("tab\tname.md");
    if let Some(name) = tab_name {
        std::fs::write(repo.join(name), "x\n").expect("tab");
    }
    let reader = repository(&repo);
    let mut rows: Vec<(String, ChangeKind)> = reader
        .working_tree(&[])
        .expect("working tree")
        .rows
        .into_iter()
        .map(|row| (row.path, row.kind))
        .collect();
    rows.sort_by(|left, right| left.0.cmp(&right.0));
    let mut expected = vec![
        ("new name.md".to_string(), ChangeKind::Added),
        ("old name.md".to_string(), ChangeKind::Deleted),
    ];
    expected.extend(tab_name.map(|name| (name.to_string(), ChangeKind::Untracked)));
    assert_eq!(rows, expected);
    plain_git(&repo, &["commit", "-qm", "rename"]);
    let renamed = reader.history(&path("new name.md"), 5).expect("log");
    assert_eq!(
        renamed
            .iter()
            .map(|commit| commit.subject.as_str())
            .collect::<Vec<_>>(),
        ["rename"],
        "the new name has its own history, not the old name's"
    );
    let dated = reader
        .touch_history(None, &[path("new name.md"), path("old name.md")], 5)
        .expect("touch history");
    let first_commit: Vec<&str> = dated.first().map_or_default(|commit| {
        commit
            .touches
            .iter()
            .map(|touch| touch.path.as_str())
            .collect()
    });
    assert_eq!(
        first_commit.len(),
        2,
        "one commit touched both names: {first_commit:?}"
    );
    assert_eq!(
        reader
            .file_commits(None, &path("new name.md"), 5)
            .expect("file commits")
            .len(),
        1
    );
    let touches = reader
        .touch_history(None, &[path("한글 파일.md")], 5)
        .expect("touch history");
    assert_eq!(
        touches
            .first()
            .and_then(|commit| commit.touches.first())
            .map(|touch| touch.path.as_str()),
        Some("한글 파일.md"),
        "a non-ASCII name is matched as written, with no C-style quoting to undo"
    );
}

#[test]
fn ignored_paths_name_a_folder_ignored_whole_once_and_never_a_tracked_file() {
    let base = TempDir::new("typed-ignored");
    let repo = new_repository(&base, "repo");
    std::fs::write(repo.join(".gitignore"), "out/\n*.log\n").expect("ignore file");
    std::fs::create_dir_all(repo.join("out/deep")).expect("out");
    std::fs::write(repo.join("out/deep/a.js"), "a\n").expect("built file");
    std::fs::write(repo.join("debug.log"), "x\n").expect("log");
    std::fs::write(repo.join("kept.log"), "k\n").expect("tracked log");
    std::fs::write(repo.join("src.ts"), "s\n").expect("source");
    plain_git(&repo, &["add", "-f", ".gitignore", "kept.log", "src.ts"]);
    plain_git(&repo, &["commit", "-qm", "seed"]);
    let mut listed = repository(&repo).ignored_paths().expect("ignored paths");
    listed.sort();
    assert_eq!(listed, ["debug.log", "out/"]);
    assert!(
        matches!(
            repository(&repo).ignored_paths_within(8, std::time::Duration::from_secs(5)),
            Err(GitReadError::Run(GitRunError::OutputTooLarge))
        ),
        "a list past its own bound is an error, not a truncated list"
    );
}

#[test]
fn a_status_read_leaves_the_index_alone_so_it_cannot_make_the_persons_commit_fail() {
    let base = TempDir::new("typed-index");
    let repo = new_repository(&base, "repo");
    std::fs::write(repo.join("a.md"), "a\n").expect("a");
    plain_git(&repo, &["add", "-A"]);
    plain_git(&repo, &["commit", "-qm", "seed"]);
    let index = repo.join(".git/index");
    let mut generation = 0u64;
    let mut stale_stat = || {
        generation += 1_000_000;
        let file = std::fs::File::options()
            .write(true)
            .open(repo.join("a.md"))
            .expect("open");
        file.set_modified(std::time::UNIX_EPOCH + std::time::Duration::from_secs(generation))
            .expect("same bytes, another time");
    };

    stale_stat();
    let before = std::fs::read(&index).expect("index");
    plain_git(&repo, &["status", "--porcelain"]);
    assert_ne!(
        std::fs::read(&index).expect("index"),
        before,
        "fixture precondition: a plain status refreshes and rewrites the index"
    );

    stale_stat();
    let before = std::fs::read(&index).expect("index");
    repository(&repo).working_tree(&[]).expect("status");
    assert_eq!(std::fs::read(&index).expect("index"), before);
}

#[test]
fn a_file_named_like_an_option_or_a_glob_is_a_name_under_the_typed_reads() {
    let base = TempDir::new("typed-names");
    let repo = new_repository(&base, "repo");
    std::fs::write(repo.join("a.md"), "a\n").expect("a");
    std::fs::write(repo.join("b.md"), "b\n").expect("b");
    plain_git(&repo, &["add", "-A"]);
    plain_git(&repo, &["commit", "-qm", "seed"]);
    std::fs::write(repo.join("a.md"), "a changed\n").expect("edit");
    let reader = repository(&repo);
    // A glob is a name, not a pattern: nothing is called `*.md`.
    let globbed = reader.working_tree(&[path("*.md")]).expect("status");
    assert_eq!(globbed.rows, vec![]);
    let magic = reader.working_tree(&[path(":(top)a.md")]).expect("status");
    assert_eq!(magic.rows, vec![]);
    assert_eq!(
        reader
            .working_tree(&[path("a.md")])
            .expect("status")
            .rows
            .len(),
        1
    );
    // An option-like name is refused as a value, before any process is started.
    assert_eq!(RepoPath::new("--output=planted.txt"), None);
    assert!(!repo.join("planted.txt").exists());
}

#[cfg(unix)]
mod hostile_config {
    use super::*;
    use support::plain_git_lenient;

    /// A repository whose local config makes `git` run a command whenever it asks the file
    /// system monitor, which `status`, `diff` and other index reads do.
    fn weapon(base: &TempDir) -> (std::path::PathBuf, std::path::PathBuf) {
        let repo = new_repository(base, "repo");
        commit_note(&repo);
        std::fs::create_dir_all(repo.join("docs")).expect("docs");
        std::fs::write(repo.join("docs/a.md"), "a\n").expect("a");
        plain_git(&repo, &["add", "-A"]);
        plain_git(&repo, &["commit", "-qm", "two"]);
        let marker = base.join("FSMONITOR_EXECUTED");
        plain_git(
            &repo,
            &[
                "config",
                "core.fsmonitor",
                &format!("touch {}; false", marker.display()),
            ],
        );
        std::fs::write(repo.join("note.md"), "# changed\n").expect("edit");
        (repo, marker)
    }

    #[test]
    fn no_typed_read_runs_a_program_the_repositorys_config_names() {
        let base = TempDir::new("typed-weapon");
        let (repo, marker) = weapon(&base);
        plain_git_lenient(&repo, &["status", "--porcelain"]);
        assert!(
            marker.exists(),
            "fixture precondition: unhardened git runs the config"
        );
        std::fs::remove_file(&marker).expect("remove marker");

        let reader = repository(&repo);
        let head = head_of(&repo);
        let blob = BlobAt {
            commit: head,
            path: path("note.md"),
        };
        reader.top_level().expect("top");
        reader.facts().expect("facts");
        reader.head().expect("head");
        reader.working_tree(&[]).expect("status");
        reader.working_tree(&[path("docs")]).expect("status");
        reader.history(&path("."), 5).expect("log");
        reader
            .touch_history(None, &[path("note.md")], 5)
            .expect("touch history");
        reader
            .file_commits(None, &path("note.md"), 5)
            .expect("file commits");
        reader.blobs(std::slice::from_ref(&blob)).expect("blobs");
        reader
            .blob_sizes(std::slice::from_ref(&blob))
            .expect("sizes");
        let first = blob.commit.clone();
        reader
            .blobs_by_id(std::slice::from_ref(&first))
            .expect("objects");
        reader.holds(&blob).expect("holds");
        reader.branch_commits(&first, 5).expect("branch commits");
        reader.ignored_paths().expect("ignored paths");
        reader.checked_out_branch().expect("branch");
        reader.located_top_level().expect("top");
        reader.history_state().expect("history state");
        reader.shallow_commits().expect("shallow commits");
        assert!(
            !marker.exists(),
            "a typed read must never run a program the repository's config names"
        );
    }
}

/// A `git` whose `log` never ends: it says its own process id and then waits.
#[cfg(unix)]
#[test]
fn a_stopped_read_ends_at_once_kills_its_git_and_starts_no_other() {
    let base = TempDir::new("typed-stop");
    let repo = new_repository(&base, "repo");
    commit_note(&repo);
    let real = std::env::split_paths(&std::env::var_os("PATH").expect("PATH"))
        .map(|folder| folder.join("git"))
        .find(|git| git.is_file())
        .expect("git");
    let bin = base.join("bin");
    std::fs::create_dir(&bin).expect("bin");
    let started = base.join("started");
    test_git_settings::write_stand_in(
        &bin.join("git"),
        &format!(
            "case \" $* \" in *' log '*) echo $$ > '{0}.part'; mv '{0}.part' '{0}'; while kill -0 {2}; do sleep 0.2; done; exit;; esac\nexec '{1}' \"$@\"",
            started.display(),
            real.display(),
            std::process::id()
        ),
    );
    let search_path = format!("{}:/usr/bin:/bin", bin.display());
    let log_runs = started.clone();
    let reader = repository(&repo)
        .with_search_path(search_path.into())
        .stopping_when(move || log_runs.exists());

    assert!(!reader.is_stopped());
    let walk = reader.touch_history(None, &[path("note.md")], 5);
    assert!(matches!(walk, Err(GitReadError::Run(GitRunError::Stopped))));
    let process = std::fs::read_to_string(&started).expect("git said its process id");
    let alive = std::process::Command::new("kill")
        .args(["-0", process.trim()])
        .output()
        .expect("kill runs");
    assert!(!alive.status.success(), "the git a stop ended is gone");

    assert!(reader.is_stopped());
    assert!(matches!(
        reader.head(),
        Err(GitReadError::Run(GitRunError::Stopped))
    ));
}

/// `git` refuses a repository that belongs to another account, which every file of a drive written
/// elsewhere does; the variable is how `git`'s own tests make one.
#[test]
fn a_repository_git_refuses_says_so_where_a_folder_without_one_says_there_is_none() {
    let base = TempDir::new("typed-refused");
    let repo = new_repository(&base, "repo");
    let mut environment = isolated_environment();
    environment.push(("GIT_TEST_ASSUME_DIFFERENT_OWNER".into(), "1".into()));
    let refused = Repository::at(&repo)
        .with_environment(environment)
        .located_top_level();
    assert!(
        matches!(&refused, Err(GitReadError::Failed { message, .. }) if message.contains("dubious ownership")),
        "{refused:?}"
    );
    let located = repository(&repo).located_top_level().expect("located");
    assert_eq!(Some(located), repository(&repo).top_level().expect("top"));
}

#[test]
fn a_branch_is_named_past_a_tag_of_its_name_and_a_detached_head_has_none() {
    let base = TempDir::new("typed-branch");
    let repo = new_repository(&base, "repo");
    plain_git(&repo, &["checkout", "-q", "-b", "feat/one"]);
    commit_note(&repo);
    plain_git(&repo, &["tag", "feat/one"]);
    let reader = repository(&repo);
    let branch = || reader.checked_out_branch().expect("a branch or none");
    assert_eq!(branch().as_deref(), Some("feat/one"));
    plain_git(&repo, &["checkout", "-q", "--detach"]);
    assert_eq!(branch(), None);
}

#[test]
fn the_commit_a_shallow_clone_ends_at_is_named_also_from_a_worktree_of_it() {
    let base = TempDir::new("typed-shallow");
    let repo = new_repository(&base, "repo");
    commit_note(&repo);
    std::fs::write(repo.join("note.md"), "# two\n").expect("note");
    plain_git(&repo, &["commit", "-qam", "two"]);
    let newest = head_of(&repo);
    assert!(
        repository(&repo)
            .shallow_commits()
            .expect("read")
            .is_empty()
    );

    let address = format!(
        "file://{}{}",
        if cfg!(windows) { "/" } else { "" },
        support::for_git(&repo).replace('\\', "/")
    );
    plain_git(
        &repo,
        &["clone", "-q", "--depth", "1", &address, "../clone"],
    );
    let clone = base.join("clone");
    plain_git(&clone, &["worktree", "add", "-q", "--detach", "../tree"]);
    for folder in [clone, base.join("tree")] {
        let cut_at = repository(&folder).shallow_commits().expect("read");
        assert_eq!(cut_at, HashSet::from([newest.clone()]));
    }
}

#[test]
fn a_commit_holds_a_file_until_it_is_deleted_even_when_its_text_is_not_here() {
    let base = TempDir::new("typed-holds");
    let repo = new_repository(&base, "repo");
    commit_note(&repo);
    let first = head_of(&repo);
    let text = plain_git(&repo, &["rev-parse", "HEAD:note.md"]);
    plain_git(&repo, &["rm", "-q", "note.md"]);
    plain_git(&repo, &["commit", "-qm", "gone"]);
    let (fan, rest) = text.trim().split_at(2);
    let object = repo.join(".git/objects").join(fan).join(rest);
    // Renamed, because Windows deletes no read-only file and git makes its objects so.
    std::fs::rename(&object, object.with_extension("lost")).expect("the object");
    let reader = repository(&repo);
    let at = |commit: CommitId| BlobAt {
        commit,
        path: path("note.md"),
    };
    let asked = [at(first.clone()), at(head_of(&repo))];
    assert_eq!(reader.blobs(&asked).expect("blobs"), [None, None]);
    assert!(reader.holds(&at(first)).expect("read"));
    assert!(!reader.holds(&at(head_of(&repo))).expect("read"));
}

fn commit(repo: &Path, name: &str, text: &str, subject: &str) {
    std::fs::write(repo.join(name), text).expect("write a file");
    plain_git(repo, &["add", "--", name]);
    plain_git(repo, &["commit", "-qm", subject]);
}

/// `main` and `side` each changed `note.md`; `side` then added two files, a commit each.
fn two_sides(base: &TempDir, name: &str) -> std::path::PathBuf {
    let repo = new_repository(base, name);
    plain_git(&repo, &["checkout", "-q", "-b", "main"]);
    commit_note(&repo);
    plain_git(&repo, &["checkout", "-q", "-b", "side"]);
    commit(&repo, "note.md", "# side\n", "side");
    commit(&repo, "second.md", "second\n", "second");
    commit(&repo, "third.md", "third\n", "third");
    plain_git(&repo, &["checkout", "-q", "main"]);
    commit(&repo, "note.md", "# main\n", "main");
    repo
}

fn under_way(repo: &Path) -> Option<OperationInProgress> {
    let git_dir = plain_git(repo, &["rev-parse", "--absolute-git-dir"]);
    OperationInProgress::in_git_dir(Path::new(git_dir.trim_end()))
}

fn leaves(repo: &Path, name: &str) -> bool {
    let place = plain_git(repo, &["rev-parse", "--git-path", name]);
    repo.join(place.trim()).exists()
}

#[test]
fn a_stopped_act_of_git_is_read_by_its_name() {
    use OperationInProgress::{Bisect, CherryPick, Merge, Patches, Revert};
    let base = TempDir::new("under-way");
    let repo = two_sides(&base, "repo");
    assert_eq!(under_way(&repo), None);

    plain_git_lenient(&repo, &["merge", "side"]);
    assert_eq!(under_way(&repo), Some(Merge));
    plain_git(&repo, &["merge", "--abort"]);

    plain_git_lenient(&repo, &["cherry-pick", "side~2"]);
    assert_eq!(under_way(&repo), Some(CherryPick));
    plain_git(&repo, &["cherry-pick", "--abort"]);

    plain_git_lenient(&repo, &["revert", "--no-edit", "main~1"]);
    assert_eq!(under_way(&repo), Some(Revert));
    plain_git(&repo, &["revert", "--abort"]);

    let mail = plain_git(&repo, &["format-patch", "-1", "--stdout", "side~2"]);
    std::fs::write(base.join("side.patch"), mail).expect("a patch");
    plain_git_lenient(&repo, &["am", "../side.patch"]);
    assert_eq!(under_way(&repo), Some(Patches));
    plain_git(&repo, &["am", "--abort"]);

    plain_git(&repo, &["bisect", "start", "side", "side~3"]);
    assert_eq!(under_way(&repo), Some(Bisect));
    plain_git(&repo, &["bisect", "reset"]);
    assert_eq!(under_way(&repo), None);
}

/// Git leaves the files of the pick or the merge it stopped in beside those of the rebase.
#[test]
fn a_pick_or_a_merge_inside_a_rebase_is_the_rebase() {
    let base = TempDir::new("inside-a-rebase");
    let picked = two_sides(&base, "picked");
    plain_git(&picked, &["checkout", "-q", "side"]);
    plain_git_lenient(&picked, &["rebase", "main"]);
    std::fs::write(picked.join("note.md"), "# settled\n").expect("settle");
    plain_git(&picked, &["commit", "-qam", "settled"]);
    assert!(leaves(&picked, "rebase-merge"));
    plain_git_lenient(&picked, &["cherry-pick", "main"]);
    assert!(leaves(&picked, "CHERRY_PICK_HEAD"), "a pick stands inside");
    assert_eq!(under_way(&picked), Some(OperationInProgress::Rebase));

    let merged = two_sides(&base, "merged");
    plain_git(&merged, &["checkout", "-q", "-b", "joined", "main~1"]);
    commit(&merged, "note.md", "# joined\n", "joined");
    plain_git_lenient(&merged, &["merge", "side"]);
    std::fs::write(merged.join("note.md"), "# both\n").expect("settle");
    plain_git(&merged, &["commit", "-qam", "merge"]);
    plain_git_lenient(
        &merged,
        &["rebase", "--rebase-merges", "--force-rebase", "main"],
    );
    for stop in 0..6 {
        if leaves(&merged, "MERGE_HEAD") || !leaves(&merged, "rebase-merge") {
            break;
        }
        std::fs::write(merged.join("note.md"), format!("# stop {stop}\n")).expect("settle");
        plain_git(&merged, &["add", "note.md"]);
        plain_git_lenient(&merged, &["-c", "core.editor=true", "rebase", "--continue"]);
    }
    assert!(leaves(&merged, "MERGE_HEAD"), "a merge stands inside");
    assert_eq!(under_way(&merged), Some(OperationInProgress::Rebase));
}

/// Settled with a plain `git commit`, the stopped pick or revert leaves only its list.
#[test]
fn a_range_settled_by_a_plain_commit_is_still_under_way() {
    let base = TempDir::new("only-the-list");
    let repo = two_sides(&base, "repo");
    let settle = |act: OperationInProgress, file: &str| {
        assert_eq!(under_way(&repo), Some(act));
        std::fs::write(repo.join("note.md"), format!("# settled {file}\n")).expect("settle");
        plain_git(&repo, &["commit", "-qam", "settled"]);
        assert!(!leaves(&repo, file) && leaves(&repo, "sequencer/todo"));
        assert_eq!(under_way(&repo), Some(act));
    };
    plain_git_lenient(&repo, &["cherry-pick", "main..side"]);
    settle(OperationInProgress::CherryPick, "CHERRY_PICK_HEAD");
    plain_git(&repo, &["cherry-pick", "--quit"]);
    assert_eq!(under_way(&repo), None);

    plain_git_lenient(&repo, &["revert", "--no-edit", "HEAD~1", "HEAD~2"]);
    settle(OperationInProgress::Revert, "REVERT_HEAD");
}

#[test]
fn a_squash_in_conflict_is_no_act_and_a_merge_of_two_branches_is_one() {
    let base = TempDir::new("squash-and-two");
    let repo = two_sides(&base, "repo");
    plain_git_lenient(&repo, &["merge", "--squash", "side"]);
    assert!(leaves(&repo, "SQUASH_MSG"));
    assert_eq!(under_way(&repo), None);
    plain_git(&repo, &["checkout", "-qf", "main"]);

    for (branch, file) in [("one", "one.md"), ("two", "two.md")] {
        plain_git(&repo, &["checkout", "-q", "-b", branch, "main"]);
        commit(&repo, file, "text\n", branch);
    }
    plain_git(&repo, &["checkout", "-q", "main"]);
    plain_git(
        &repo,
        &["merge", "-q", "--no-ff", "--no-commit", "one", "two"],
    );
    let heads = plain_git(&repo, &["rev-parse", "--git-path", "MERGE_HEAD"]);
    let heads = std::fs::read_to_string(repo.join(heads.trim())).expect("MERGE_HEAD");
    assert_eq!(heads.lines().count(), 2);
    assert_eq!(under_way(&repo), Some(OperationInProgress::Merge));
}
