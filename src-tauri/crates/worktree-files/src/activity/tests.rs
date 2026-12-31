use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::Duration;
#[cfg(unix)]
use std::time::Instant;

#[cfg(unix)]
use atlas_contract::Late;
use atlas_contract::{Budget, Halt};

use super::{BASE_READS, stamps::activity_stamps};
use super::{
    COMMIT_READS, Change, SUBJECT_MAX_CHARS, clean_subject, exclusively, join_git_path,
    last_changed_first, parse_log, parse_status,
};
use git_calls::kept_indexes::PageIndexes;

/// One read runs at a time across the app, and the commit reads are counted: the tests that
/// read take turns.
static READS: std::sync::Mutex<()> = std::sync::Mutex::new(());

fn read_activity(root: &Path, id: &str, base: Option<&str>) -> Option<super::WorktreeActivity> {
    read_over(&PageIndexes::default(), root, id, base)
}

fn read_over(
    indexes: &PageIndexes,
    root: &Path,
    id: &str,
    base: Option<&str>,
) -> Option<super::WorktreeActivity> {
    let budget = Budget::of(Duration::from_mins(1));
    super::read_activity(root, id, base, indexes, &budget).expect("in time")
}

const SEP: char = '\u{1f}';

#[test]
fn a_subject_holding_the_separators_stays_one_whole_plain_line() {
    let text = format!(
        "a1b2c3d{SEP}1700000000{SEP}fix: keep a{SEP}b and tab\there\0\
         0f0f0f0{SEP}1699999000{SEP}한국어 제목 🚀 e\u{301}mojis\0\
         ffff000{SEP}1699990000{SEP}\u{202e}txt.exe\u{202c} spoof\0\
         notahash{SEP}1{SEP}dropped\0\
         abcdef0{SEP}1{SEP}fourth\0\
         1111111{SEP}1{SEP}fifth\0\
         2222222{SEP}1{SEP}sixth\0"
    );
    let lines = parse_log(&text);
    assert_eq!(lines.len(), 6);
    let more: String = (0..30)
        .map(|index| format!("{:07x}{SEP}1{SEP}more {index}\0", 0x0abc_0000 + index))
        .collect();
    assert_eq!(
        parse_log(&format!("{text}{more}")).len(),
        20,
        "no more than a screen lists"
    );
    assert_eq!(lines[0].hash, "a1b2c3d");
    assert_eq!(lines[0].at, Some(1_700_000_000));
    assert_eq!(lines[0].subject, "fix: keep a b and tab here");
    assert_eq!(lines[1].subject, "한국어 제목 🚀 e\u{301}mojis");
    assert_eq!(lines[2].subject, "txt.exe spoof");
}

#[test]
fn a_subject_keeps_at_most_two_hundred_characters_and_no_control_character() {
    let long = "가".repeat(SUBJECT_MAX_CHARS + 50);
    assert_eq!(clean_subject(&long).chars().count(), SUBJECT_MAX_CHARS);
    let cleaned = clean_subject("\u{1b}[31mred\u{7}\r\nnext\u{0}  \u{85}end ");
    assert_eq!(cleaned, "[31mred next end");
    assert!(cleaned.chars().all(|c| !c.is_control()));
    assert_eq!(clean_subject("   "), "");
}

#[test]
fn status_lists_changed_untracked_and_unmerged_paths_with_spaces_and_unicode() {
    use Change::{Added, Edited, Removed, Untracked};
    let text = "1 .M N... 100644 100644 100644 abc abc src/a file.ts\0\
                2 R. N... 100644 100644 100644 abc abc R100 new name.ts\0old name.ts\0\
                u UU N... 100644 100644 100644 100644 a b c 충돌.md\0\
                ? 새 폴더/\0\
                ! ignored.log\0\
                # branch.oid abc\0";
    assert_eq!(
        parse_status(text),
        [
            (Edited, "src/a file.ts".into()),
            (Change::Added, "new name.ts".into()),
            (Edited, "충돌.md".into()),
            (Untracked, "새 폴더/".into())
        ]
    );
    assert!(parse_status("").is_empty());
    for (letters, change) in [
        ("A.", Added),
        ("AM", Added),
        (".A", Added),
        ("AD", Removed),
        ("D.", Removed),
        (".D", Removed),
        ("MD", Removed),
        (".T", Edited),
        ("M.", Edited),
    ] {
        let entry = format!("1 {letters} N... 100644 100644 100644 abc abc a.ts\0");
        assert_eq!(parse_status(&entry), [(change, "a.ts".into())], "{letters}");
    }
}

#[test]
fn a_git_path_joins_by_component_and_never_climbs_out() {
    let folder = Path::new("worktree");
    let joined = join_git_path(folder, "src/../../etc/passwd");
    assert!(joined.starts_with(folder));
    assert_eq!(joined.components().count(), 4);
    assert_eq!(
        join_git_path(folder, "src/ui/a.ts").file_name().unwrap(),
        "a.ts"
    );
}

#[test]
fn at_most_five_thousand_uncommitted_files_are_looked_at_for_when_they_changed() {
    let folder = tempfile::tempdir().expect("a temporary folder");
    fs::write(folder.path().join("file-3.ts"), "x").unwrap();
    for (counted, statted) in [(4999, 4999), (5000, 5000), (5001, 5000)] {
        let paths: Vec<_> = (0..counted)
            .map(|index| (Change::Edited, format!("file-{index}.ts")))
            .collect();
        let files = last_changed_first(folder.path(), &paths);
        assert_eq!(files[0].path, "file-3.ts", "a deleted file comes last");
        assert_eq!(files[1].changed_at_ms, None);
        assert_eq!(files.len(), statted, "{counted}");
    }
}

/// Git cannot take a Windows verbatim path (`\\?\C:\...`) as an argument.
fn git_arg(path: &Path) -> String {
    let text = path.to_string_lossy().into_owned();
    text.strip_prefix(r"\\?\")
        .map(str::to_owned)
        .unwrap_or(text)
}

fn git(cwd: &Path, args: &[&str]) -> String {
    let out = Command::new("git")
        .args(args)
        .current_dir(cwd)
        .output()
        .unwrap();
    assert!(
        out.status.success(),
        "git {args:?}: {}",
        String::from_utf8_lossy(&out.stderr)
    );
    String::from_utf8_lossy(&out.stdout).trim().to_string()
}

fn commit(cwd: &Path, file: &str, message: &str) {
    fs::write(cwd.join(file), file).unwrap();
    git(cwd, &["add", file]);
    git(cwd, &["commit", "-qm", message]);
}

struct Fixture {
    dir: PathBuf,
}

impl Drop for Fixture {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.dir);
    }
}

#[test]
fn a_worktree_reads_its_subjects_beyond_the_base_and_its_newest_uncommitted_file() {
    let _turn = READS
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    let dir_temp = tempfile::tempdir().expect("a temporary folder");
    let dir = dir_temp.path().join("atlas-activity");
    let main = dir.join("main");
    fs::create_dir_all(&main).unwrap();
    let fixture = Fixture {
        dir: confined_files::verbatim::canonicalize(&dir).unwrap(),
    };
    let main = fixture.dir.join("main");
    test_git_settings::repository(&main, &test_git_settings::TESTER);
    commit(&main, "base.md", "base");
    let folder = fixture.dir.join("feat-lines");
    git(
        &main,
        &[
            "worktree",
            "add",
            "-q",
            "-b",
            "feat/lines",
            &git_arg(&folder),
        ],
    );

    let fresh = read_activity(&main, "feat-lines", Some("main")).expect("the worktree reads");
    assert_eq!(fresh.commits, Some(vec![]));
    assert_eq!(fresh.uncommitted, Some(0));
    assert_eq!(fresh.latest_file, None);

    commit(&folder, "one.md", "feat: first");
    commit(&folder, "two.md", "fix: 두 번째 \u{1f} 줄");
    fs::create_dir_all(folder.join("src")).unwrap();
    fs::write(folder.join("older.md"), "x").unwrap();
    std::thread::sleep(std::time::Duration::from_millis(20));
    fs::write(folder.join("src").join("newest.ts"), "x").unwrap();
    git(&folder, &["add", "src/newest.ts"]);
    fs::remove_file(folder.join("two.md")).unwrap();

    let read = read_activity(&main, "feat-lines", Some("main")).expect("the worktree reads");
    let subjects: Vec<_> = read
        .commits
        .expect("commits read")
        .into_iter()
        .map(|line| line.subject)
        .collect();
    assert_eq!(subjects, vec!["fix: 두 번째 줄", "feat: first"]);
    assert_eq!(read.uncommitted, Some(3));
    assert_eq!(read.removed_files, vec!["two.md"]);
    assert_eq!(read.latest_file.as_deref(), Some("src/newest.ts"));
    let listed: Vec<_> = read.files.iter().map(|file| file.path.as_str()).collect();
    assert_eq!(listed, vec!["src/newest.ts", "older.md"]);
    assert!(
        read.files
            .iter()
            .all(|file| file.changed_at.is_some() && file.is_new)
    );
    assert!(!read.on_base);
    assert_ne!(
        read.stamp, fresh.stamp,
        "staging and committing move the stamp"
    );
    assert!(0 < fresh.read_at_ms && fresh.read_at_ms < read.read_at_ms);

    let stamps = activity_stamps(&main, Some("main")).expect("stamps read");
    assert_eq!(stamps.get("feat-lines"), Some(&read.stamp));
    assert!(stamps.contains_key("main"));

    let main_read = read_activity(&main, "main", Some("main")).expect("the main checkout reads");
    assert!(main_read.on_base);
    let base_subjects: Vec<_> = main_read
        .commits
        .expect("the base branch reads its own commits")
        .into_iter()
        .map(|line| line.subject)
        .collect();
    assert_eq!(base_subjects, vec!["base"]);
    let called_main = fixture.dir.join("other").join("main");
    let to = git_arg(&called_main);
    git(&main, &["worktree", "add", "-q", "-b", "topic", &to]);
    let other = read_activity(&main, "main/", Some("main")).expect("the other `main` reads");
    assert!(!other.on_base);
    let stamps = activity_stamps(&main, Some("main")).expect("stamps read");
    assert_eq!(stamps.get("main/"), Some(&other.stamp));
    assert_ne!(stamps.get("main"), stamps.get("main/"));
    for outside in ["../main", "/", "main//", "feat-lines/"] {
        assert_eq!(read_activity(&main, outside, Some("main")), None);
    }
    assert_eq!(read_activity(&main, "absent", Some("main")), None);
    let refused = read_activity(&main, "feat-lines", Some("--output=/tmp/x")).expect("reads");
    assert_eq!(refused.commits, None, "an option is never a base branch");
    // An empty `.git` folder is no repository: Git run beside it would read the enclosing one.
    let planted = main.join("planted");
    fs::create_dir_all(planted.join(".git")).unwrap();
    assert_eq!(read_activity(&planted, "main", Some("main")), None);
}

/// The Work screen asks this of every worktree again and again.
#[cfg(target_os = "macos")]
#[test]
fn the_uncommitted_files_come_from_an_index_the_app_keeps() {
    let _turn = READS
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    let dir = tempfile::tempdir().expect("a temporary folder");
    let repo = dir.path().join("repo");
    test_git_settings::repository(&repo, &test_git_settings::TESTER);
    commit(&repo, "one.md", "one");
    fs::write(repo.join("one.md"), "another").unwrap();
    let indexes = PageIndexes::inside(dir.path());
    let read = read_over(&indexes, &repo, "main", None).expect("the checkout reads");
    assert_eq!(read.uncommitted, Some(1));
    let of_this_process = std::process::id().to_string();
    let kept = fs::read_dir(dir.path().join("kept-indexes").join(of_this_process));
    assert_eq!(kept.expect("the folder").count(), 1);
}

#[test]
fn a_worktree_counts_every_changed_file_and_names_those_on_the_disk() {
    let _turn = READS
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    let dir = tempfile::tempdir().expect("a temporary folder");
    let main = confined_files::verbatim::canonicalize(dir.path()).unwrap();
    git(&main, &["init", "-q", "-b", "main"]);
    git(&main, &["config", "user.email", "test@example.invalid"]);
    git(&main, &["config", "user.name", "atlas test"]);
    git(&main, &["config", "commit.gpgsign", "false"]);
    let library = main.join("library");
    fs::create_dir_all(&library).unwrap();
    git(&library, &["init", "-q", "-b", "main"]);
    git(&library, &["config", "user.email", "test@example.invalid"]);
    git(&library, &["config", "user.name", "atlas test"]);
    git(&library, &["config", "commit.gpgsign", "false"]);
    commit(&library, "inside.md", "inside");
    git(&main, &["add", "library"]);
    commit(&main, "kept.md", "kept");
    fs::write(main.join("before.md"), "one line that Git knows again\n").unwrap();
    git(&main, &["add", "before.md"]);
    commit(&main, "edited.md", "edited");
    let counted = || {
        let read = read_activity(&main, "main", Some("main")).expect("the checkout reads");
        (read.uncommitted, read.files, read.removed_files)
    };
    assert_eq!(counted().0, Some(0));

    fs::write(main.join("edited.md"), "another text").unwrap();
    fs::create_dir_all(main.join("new").join("deep")).unwrap();
    for name in ["a.md", "b.md", "deep/c.md"] {
        fs::write(main.join("new").join(name), "x").unwrap();
    }
    git(&main, &["mv", "before.md", "after.md"]);
    git(&main, &["rm", "-q", "--cached", "kept.md"]);
    commit(&library, "more.md", "more");

    let (uncommitted, files, removed) = counted();
    let mut paths: Vec<_> = files.iter().map(|file| file.path.as_str()).collect();
    paths.sort_unstable();
    assert_eq!(
        paths,
        [
            "after.md",
            "edited.md",
            "kept.md",
            "library",
            "new/a.md",
            "new/b.md",
            "new/deep/c.md"
        ]
    );
    assert!(removed.is_empty(), "a file on the disk is not gone");
    assert_eq!(uncommitted, Some(7));
}

/// Running's push question and worktree list: commits behind the base, commits on no remote, the
/// files changed beyond the base by path; read again only when a commit, a fetch or a push moved
/// what they are measured against.
#[test]
fn a_worktree_reads_behind_unpushed_and_committed_files_only_when_its_commits_move() {
    use std::sync::atomic::Ordering;
    let _turn = READS
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    let dir_temp = tempfile::tempdir().expect("a temporary folder");
    let dir = confined_files::verbatim::canonicalize(dir_temp.path()).unwrap();
    let remote = dir.join("origin.git");
    let main = dir.join("main");
    fs::create_dir_all(&main).unwrap();
    git(&dir, &["init", "-q", "--bare", &git_arg(&remote)]);
    test_git_settings::repository(&main, &test_git_settings::TESTER);
    git(&main, &["remote", "add", "origin", &git_arg(&remote)]);
    commit(&main, "base.md", "base");
    git(&main, &["push", "-q", "origin", "main"]);
    let folder = dir.join("feat");
    git(
        &main,
        &["worktree", "add", "-q", "-b", "feat/x", &git_arg(&folder)],
    );
    commit(&folder, "two.md", "feat: two");
    fs::create_dir_all(folder.join("a")).unwrap();
    commit(&folder, "a/one.md", "feat: one");
    commit(&main, "later.md", "base moves on");
    git(&main, &["push", "-q", "origin", "main"]);

    let reads = || COMMIT_READS.load(Ordering::SeqCst);
    let before = reads();
    let read = read_activity(&main, "feat", Some("main")).expect("the worktree reads");
    assert_eq!(read.behind, Some(1));
    assert_eq!(read.unpushed, Some(2));
    assert_eq!(read.committed_files, ["a/one.md", "two.md"]);
    assert_eq!(read.committed_count, Some(2));
    assert_eq!(reads(), before + 1);

    fs::write(folder.join("dirty.md"), "x").unwrap();
    git(&folder, &["add", "dirty.md"]);
    let again = read_activity(&main, "feat", Some("main")).expect("reads");
    assert_eq!(again.uncommitted, Some(1));
    assert_eq!(
        reads(),
        before + 1,
        "staging moves no commit: no Git read for them"
    );

    git(&folder, &["push", "-q", "origin", "feat/x"]);
    let pushed = read_activity(&main, "feat", Some("main")).expect("reads");
    assert_eq!(pushed.unpushed, Some(0));
    assert_eq!(reads(), before + 2, "a push moves the tracking ref");

    let base = read_activity(&main, "main", Some("main")).expect("the main checkout reads");
    assert_eq!(
        (base.behind, base.unpushed, base.committed_count),
        (Some(0), Some(0), Some(0))
    );
    let unknown = read_activity(&main, "feat", None).expect("reads");
    assert_eq!((unknown.behind, unknown.committed_count), (None, None));
    assert_eq!(unknown.unpushed, Some(0));

    let sent = serde_json::to_value(&pushed).expect("serializes");
    for key in [
        "behind",
        "unpushed",
        "committedFiles",
        "committedCount",
        "inBase",
    ] {
        assert!(sent.get(key).is_some(), "{key}");
    }
}

/// A squash merge leaves the branch's commits out of the base, which holds their work all the same.
#[test]
fn a_squashed_branch_stays_in_the_base_until_it_goes_on() {
    let _turn = READS
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    let dir_temp = tempfile::tempdir().expect("a temporary folder");
    let dir = confined_files::verbatim::canonicalize(dir_temp.path()).unwrap();
    let main = dir.join("main");
    fs::create_dir_all(&main).unwrap();
    test_git_settings::repository(&main, &test_git_settings::TESTER);
    commit(&main, "base.md", "base");
    let folder = dir.join("feat");
    git(
        &main,
        &["worktree", "add", "-q", "-b", "feat/x", &git_arg(&folder)],
    );
    commit(&folder, "one.md", "feat: one");
    commit(&folder, "two.md", "feat: two");
    let read = || {
        let read = read_activity(&main, "feat", Some("main")).expect("the worktree reads");
        assert!(read.whole, "Git answered every question");
        (read.commits.map(|commits| commits.len()), read.in_base)
    };
    assert_eq!(read(), (Some(2), Some(false)), "ahead of the base");

    commit(&main, "later.md", "base moves on");
    assert_eq!(read(), (Some(2), Some(false)), "beside a base that moved");

    git(&main, &["merge", "-q", "--squash", "feat/x"]);
    git(&main, &["commit", "-q", "-m", "feat: x (#1)"]);
    commit(&main, "after.md", "base moves on again");
    assert_eq!(read(), (Some(2), Some(true)), "after its squash merge");

    fs::write(main.join("one.md"), "changed again").unwrap();
    git(
        &main,
        &["commit", "-q", "-am", "base changes the same file"],
    );
    assert_eq!(read(), (Some(2), Some(true)), "after the base changed it");

    commit(&folder, "three.md", "feat: three");
    assert_eq!(read(), (Some(3), Some(false)), "with a commit after it");

    let base = read_activity(&main, "main", Some("main")).expect("the main checkout reads");
    assert_eq!(base.in_base, Some(false));
}

/// The list of files Work reads leaves a submodule out.
#[test]
fn a_rebased_branch_that_moved_a_submodule_is_in_the_base() {
    let _turn = READS
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    let dir_temp = tempfile::tempdir().expect("a temporary folder");
    let dir = confined_files::verbatim::canonicalize(dir_temp.path()).unwrap();
    let main = dir.join("main");
    fs::create_dir_all(&main).unwrap();
    test_git_settings::repository(&main, &test_git_settings::TESTER);
    let submodules = "[submodule \"sub\"]\n\tpath = sub\n\turl = ./sub\n";
    fs::write(main.join(".gitmodules"), submodules).unwrap();
    git(&main, &["add", ".gitmodules"]);
    git(&main, &["commit", "-q", "-m", "submodules"]);
    let folder = dir.join("feat");
    let add = ["worktree", "add", "-q", "-b", "feat/x", &git_arg(&folder)];
    git(&main, &add);
    commit(&folder, "one.md", "feat: one");
    let link = format!("160000,{},sub", "1".repeat(40));
    git(&folder, &["update-index", "--add", "--cacheinfo", &link]);
    git(&folder, &["commit", "-q", "-m", "feat: move the submodule"]);
    commit(&main, "later.md", "base moves on");
    git(&main, &["cherry-pick", "main..feat/x"]);
    let read = read_activity(&main, "feat", Some("main")).expect("the worktree reads");
    assert_eq!(read.in_base, Some(true));
}

/// Running asks "Push 3 commits" beside a waiting agent until the read that follows the push, so the
/// stamp has to tell of a push made in a terminal, and of a base somebody else moved.
#[test]
fn a_push_a_moved_base_and_packed_refs_move_the_stamp_and_an_empty_fetch_does_not() {
    use std::sync::atomic::Ordering;
    let _turn = READS
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    let dir_temp = tempfile::tempdir().expect("a temporary folder");
    let dir = confined_files::verbatim::canonicalize(dir_temp.path()).unwrap();
    let remote = dir.join("origin.git");
    let main = dir.join("main");
    fs::create_dir_all(&main).unwrap();
    git(
        &dir,
        &["init", "-q", "--bare", "-b", "main", &git_arg(&remote)],
    );
    test_git_settings::repository(&main, &[]);
    for (name, value) in [
        ("user.email", "test@example.invalid"),
        ("user.name", "atlas test"),
        ("commit.gpgsign", "false"),
    ] {
        git(&main, &["config", name, value]);
    }
    git(&main, &["remote", "add", "origin", &git_arg(&remote)]);
    commit(&main, "base.md", "base");
    git(&main, &["push", "-q", "origin", "main"]);
    let folder = dir.join("feat");
    git(
        &main,
        &["worktree", "add", "-q", "-b", "feat/x", &git_arg(&folder)],
    );
    commit(&folder, "two.md", "feat: two");
    let stamp = || {
        let stamps = activity_stamps(&main, Some("main")).expect("stamps");
        stamps.get("feat").cloned().expect("the worktree's stamp")
    };
    let read = || read_activity(&main, "feat", Some("main")).expect("the worktree reads");

    let bases = BASE_READS.load(Ordering::SeqCst);
    let bases_read = || BASE_READS.load(Ordering::SeqCst) - bases;
    assert_eq!((read().unpushed, read().behind), (Some(1), Some(0)));
    read_activity(&main, "main", Some("main")).expect("the main checkout reads");
    assert_eq!(bases_read(), 1, "one repository has one base");

    let before = stamp();
    git(&folder, &["push", "-q", "origin", "feat/x"]);
    let pushed = stamp();
    assert_ne!(pushed, before, "a push from outside");
    assert_eq!(read().unpushed, Some(0));
    assert_eq!(read().stamp, pushed);
    assert_eq!(bases_read(), 1, "a push of another branch leaves the base");

    git(&main, &["fetch", "-q", "origin"]);
    assert_eq!(stamp(), pushed, "a fetch that brings nothing");

    let elsewhere = dir.join("elsewhere");
    git(&dir, &["clone", "-q", &git_arg(&remote), "elsewhere"]);
    git(
        &elsewhere,
        &["config", "user.email", "test@example.invalid"],
    );
    git(&elsewhere, &["config", "user.name", "atlas test"]);
    commit(&elsewhere, "later.md", "the base moves on");
    git(&elsewhere, &["push", "-q", "origin", "HEAD:main"]);
    git(&main, &["fetch", "-q", "origin"]);
    let fetched = stamp();
    assert_ne!(fetched, pushed, "a fetch that moved the base");
    assert_eq!(read().behind, Some(1), "the base moved outside Atlas");
    assert_eq!(bases_read(), 2);

    git(&main, &["pack-refs", "--all"]);
    assert_ne!(stamp(), fetched, "packed refs");
    assert_eq!((read().unpushed, read().behind), (Some(0), Some(1)));
}

/// A read that stopped on a panic leaves nothing behind that turns the next read away.
#[test]
fn a_read_that_panics_frees_the_next_read() {
    let _turn = READS
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    assert_eq!(
        exclusively(|| exclusively(|| 1)),
        Some(None),
        "one at a time"
    );
    let stopped = std::panic::catch_unwind(|| exclusively(|| panic!("the read stopped")));
    assert!(stopped.is_err());
    assert_eq!(exclusively(|| 2), Some(2), "the place is free again");
}

/// `main` with one commit beside its worktree `feat`, one commit beyond it with one file edited.
#[cfg(unix)]
struct Pair {
    _dir: tempfile::TempDir,
    main: PathBuf,
    stand_ins: PathBuf,
}

#[cfg(unix)]
const TWO_SECONDS: Duration = Duration::from_secs(2);

#[cfg(unix)]
impl Pair {
    fn new() -> Self {
        let dir = tempfile::tempdir().expect("a temporary folder");
        let base = confined_files::verbatim::canonicalize(dir.path()).unwrap();
        let [main, feat, stand_ins] = ["main", "feat", "stand-ins"].map(|name| base.join(name));
        fs::create_dir_all(&main).unwrap();
        fs::create_dir_all(&stand_ins).unwrap();
        test_git_settings::repository(&main, &test_git_settings::TESTER);
        commit(&main, "base.md", "base");
        let folder = git_arg(&feat);
        git(&main, &["worktree", "add", "-q", "-b", "feat/x", &folder]);
        commit(&feat, "one.md", "feat: one");
        fs::write(feat.join("one.md"), "edited").unwrap();
        Self {
            _dir: dir,
            main,
            stand_ins,
        }
    }

    fn read_within(&self, limit: Duration) -> Result<super::WorktreeActivity, Late> {
        super::read_activity(
            &self.main,
            "feat",
            Some("main"),
            &PageIndexes::default(),
            &Budget::of(limit),
        )
        .map(|read| read.expect("no other read runs"))
    }

    fn read_hung_on(
        &self,
        argument: &str,
        limit: Duration,
    ) -> Result<super::WorktreeActivity, Late> {
        test_git_settings::git_that_never_finishes(&self.stand_ins, argument);
        let _installed = crate::test_git::stand_in::install(&self.stand_ins, limit);
        self.read_within(limit)
    }
}

#[cfg(unix)]
#[test]
fn a_base_git_cannot_read_hides_no_uncommitted_file() {
    let _turn = READS
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    let pair = Pair::new();
    commit(&pair.main, "later.md", "base moves on");
    let base = git(&pair.main, &["rev-parse", "HEAD"]);
    let pipe = crate::test_git::PlantedPipe::over(&pair.main, &base);
    let read = pair
        .read_within(Duration::from_secs(3))
        .expect("the files are answered in time");
    assert_eq!(read.uncommitted, Some(1));
    assert_eq!((read.commits, read.behind), (None, None));
    assert_eq!(read.unpushed, Some(2), "it needs no base");

    pipe.lift();
    let read = pair.read_within(Duration::from_secs(30)).expect("in time");
    assert_eq!(read.commits.map(|commits| commits.len()), Some(1));
    assert_eq!((read.behind, read.unpushed), (Some(1), Some(2)));
    assert_eq!(read.committed_files, ["one.md"]);
    assert!(read.whole);
}

/// A branch with no history in common with the base has no `base...HEAD`, however often Git is asked.
#[cfg(unix)]
#[test]
fn what_git_refuses_for_good_leaves_nothing_to_ask_for() {
    let _turn = READS
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    let pair = Pair::new();
    let feat = pair.main.with_file_name("feat");
    git(&feat, &["checkout", "-q", "--orphan", "pages"]);
    git(&feat, &["commit", "-qam", "pages alone"]);
    let read = pair.read_within(Duration::from_secs(30)).expect("in time");
    assert_eq!((read.committed_count, read.unpushed), (None, Some(1)));
    assert!(read.whole);
}

/// What Git answered of the commits is kept while they stand still, so each read asks only what
/// is left.
#[cfg(unix)]
#[test]
fn a_question_git_was_late_for_is_the_only_one_asked_again() {
    let _turn = READS
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    let pair = Pair::new();
    let without_diff = pair
        .read_hung_on("diff", TWO_SECONDS)
        .expect("the rest is answered");
    assert_eq!(without_diff.committed_count, None);
    assert_eq!(without_diff.behind, Some(0));
    assert!(!without_diff.whole);
    let without_log = pair
        .read_hung_on("log", TWO_SECONDS)
        .expect("the rest is answered");
    assert_eq!(without_log.committed_count, Some(1));
    assert_eq!(without_log.commits, without_diff.commits);
    assert!(without_log.commits.is_some(), "the log was asked for again");
}

/// A push question counts the commits, so they are read though the files are late.
#[cfg(unix)]
#[test]
fn late_files_hide_no_new_commit() {
    let _turn = READS
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    let pair = Pair::new();
    assert!(pair.read_within(Duration::from_secs(30)).is_ok());
    commit(&pair.main.with_file_name("feat"), "two.md", "feat: two");
    let read = pair
        .read_hung_on("status", Duration::from_secs(8))
        .expect("the commits are answered");
    assert_eq!((read.uncommitted, read.unpushed), (None, Some(3)));
    assert!(!read.whole);
}

/// The config is read before Git runs, within limits of its own: a stall there says nothing of the
/// files or the commits, and nothing of it is kept.
#[cfg(unix)]
#[test]
fn a_config_that_stalls_is_a_late_read_that_heals() {
    let _turn = READS
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    let pair = Pair::new();
    assert!(pair.read_within(Duration::from_secs(30)).is_ok());
    commit(&pair.main.with_file_name("feat"), "two.md", "feat: two");
    confined_files::directory_handles::make_fifo(&pair.main.join(".git/stalls"));
    git(&pair.main, &["config", "include.path", "stalls"]);
    assert_eq!(pair.read_within(Duration::from_secs(8)), Err(Late));

    fs::remove_file(pair.main.join(".git/stalls")).unwrap();
    let read = pair.read_within(Duration::from_secs(30)).expect("in time");
    assert_eq!((read.unpushed, read.whole), (Some(3), true));
}

/// Git hangs in all of an activity read's questions, and the caller waits one deadline.
#[cfg(unix)]
#[test]
fn a_git_that_hangs_in_every_read_costs_one_deadline_and_not_five() {
    let _turn = READS
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    let pair = Pair::new();
    let started = Instant::now();
    let read = pair.read_hung_on("--literal-pathspecs", TWO_SECONDS);
    let took = started.elapsed();
    assert_eq!(read, Err(Late));
    assert!(
        took < Duration::from_secs(4),
        "[I10] one deadline covers the whole read, not {took:?}"
    );
}

#[test]
fn a_git_read_ended_by_its_budget_is_late_and_not_refused() {
    use agents_at_work::git_read::git_read;
    use git_calls::runner::LocalReadFailure;
    let dir_temp = tempfile::tempdir().expect("a temporary folder");
    let dir = confined_files::verbatim::canonicalize(dir_temp.path()).unwrap();
    test_git_settings::repository(&dir, &[]);
    let read = |args: &[&str], limit| git_read(&dir, args, &Budget::of(limit));
    // Not where the repository is: that is known without Git once it was asked.
    let only_git_knows = ["rev-parse", "--is-inside-work-tree"];
    assert!(read(&only_git_knows, Duration::from_mins(1)).is_ok());
    assert_eq!(read(&only_git_knows, Duration::ZERO), Err(Halt::Late));
    assert_eq!(
        read(&["rev-parse", "--verify", "absent"], Duration::from_mins(1)),
        Err(Halt::Refused(LocalReadFailure::Refused))
    );
}

/// A named pipe where Git keeps a file blocks a plain open until something writes to it.
#[cfg(unix)]
#[test]
fn a_pipe_planted_where_a_worktree_record_is_read_is_refused_and_the_next_read_still_answers() {
    let _turn = READS
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    let dir_temp = tempfile::tempdir().expect("a temporary folder");
    let dir = confined_files::verbatim::canonicalize(dir_temp.path()).unwrap();
    let main = dir.join("main");
    fs::create_dir_all(&main).unwrap();
    test_git_settings::repository(&main, &test_git_settings::TESTER);
    commit(&main, "base.md", "base");
    git(
        &main,
        &[
            "worktree",
            "add",
            "-q",
            "-b",
            "feat/x",
            &git_arg(&dir.join("feat")),
        ],
    );
    let record = main.join(".git/worktrees/feat/gitdir");
    fs::remove_file(&record).unwrap();
    assert!(
        Command::new("mkfifo")
            .arg(&record)
            .status()
            .expect("mkfifo runs")
            .success()
    );

    let (answers, answered) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        for id in ["feat", "main"] {
            if answers
                .send(read_activity(&main, id, Some("main")))
                .is_err()
            {
                return;
            }
        }
    });
    let wait = Duration::from_secs(5);
    let refused = answered
        .recv_timeout(wait)
        .expect("the pipe is not waited on");
    assert_eq!(refused, None, "a pipe is no record");
    let next = answered.recv_timeout(wait).expect("the next read answers");
    assert!(next.is_some(), "the next read was turned away");
}
