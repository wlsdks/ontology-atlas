//! What a read of a folder answers from kept dates is what a first read would answer, whatever
//! happened to the history or the working tree in between.

use std::collections::BTreeMap;
use std::sync::Mutex;

use hardened_git::{CommitId, GitReadError, Repository};
use source_scan::PathDate;

use super::super::{RepoEntry, entry_at, tests::case_git};
use super::tests::around;
use super::*;
use granted_vault::EnforcedScope;
use shown_changes::test_support::Scratch;
use test_folder::TestFolder;

#[cfg(unix)]
fn minutes(count: u64) -> atlas_contract::Budget {
    atlas_contract::Budget::of(std::time::Duration::from_mins(count))
}

type Dates = Result<Vec<PathDate>, GitReadError>;
/// What each `git log` was started for.
type Walks = Vec<Vec<String>>;
/// Whether it exists, is a folder, when it last changed and by which commit.
type Facts = (bool, bool, Option<String>, Option<String>);
/// By whether it is a note, and its path.
type Shown = BTreeMap<(bool, String), Facts>;

/// A folder, its notes and the code they cite, as one window reads them.
struct Folder {
    root: PathBuf,
    documents: Vec<String>,
    code: Vec<String>,
}

fn facts(change: &PathChange) -> Facts {
    (
        change.exists,
        change.is_dir,
        change.last_changed_at.clone(),
        change.last_commit.clone(),
    )
}

fn date(repository: &Repository, from: &CommitId, wanted: &[WantedPath]) -> Dates {
    read_path_dates(repository, Some(from), wanted, DATING_WINDOW_COMMITS)
}

fn texts(paths: &[&str]) -> Vec<String> {
    paths.iter().map(ToString::to_string).collect()
}

impl Folder {
    fn of(root: &Path, documents: &[&str], code: &[&str]) -> Self {
        Self {
            root: root.to_path_buf(),
            documents: texts(documents),
            code: texts(code),
        }
    }

    /// Reads once, with `walk` in place of `git log`, and names what it was asked for.
    fn read_by(&self, kept: &KeptDates, walk: Walk<'_>) -> Result<(Shown, Walks), String> {
        let walks = Mutex::new(Walks::new());
        let counted = |repository: &Repository, from: &CommitId, wanted: &[WantedPath]| {
            let paths = wanted.iter().map(|path| path.key.clone()).collect();
            walks.lock().unwrap().push(paths);
            walk(repository, from, wanted)
        };
        let history = folder_history_by(
            kept,
            &self.root,
            &self.documents,
            (around(), &self.code),
            &counted,
        )?
        .expect("history stood still");
        let side = |changes: &std::collections::HashMap<String, PathChange>, is_note: bool| {
            changes
                .iter()
                .map(|(path, change)| ((is_note, path.clone()), facts(change)))
                .collect::<Vec<_>>()
        };
        let mut shown: Shown = side(&history.facts.documents, true).into_iter().collect();
        shown.extend(side(&history.facts.code[0].cited, false));
        Ok((shown, walks.into_inner().unwrap()))
    }

    fn read(&self, kept: &KeptDates) -> (Shown, Walks) {
        self.read_by(kept, &date).unwrap()
    }

    fn first_read(&self) -> Shown {
        self.read(&KeptDates::default()).0
    }
}

fn granted(folders: &[&Path]) -> (EnforcedScope, Vec<PathBuf>) {
    let real: Vec<PathBuf> = folders
        .iter()
        .map(|folder| confined_files::verbatim::canonicalize(folder).unwrap())
        .collect();
    (EnforcedScope::granting(&real), real)
}

/// A vault in `docs/`, two notes and two cited files, each changed twice.
fn shop(name: &str) -> (Scratch, EnforcedScope, Folder) {
    let scratch = Scratch::new(name);
    std::fs::create_dir_all(scratch.work.join("docs")).unwrap();
    std::fs::create_dir_all(scratch.work.join("src")).unwrap();
    for text in ["first", "second"] {
        for file in ["docs/pay.md", "docs/ship.md", "src/pay.ts", "src/ship.ts"] {
            scratch.commit(file, &format!("{text} {file}"));
        }
    }
    let (scope, real) = granted(&[&scratch.work.join("docs")]);
    let folder = Folder::of(
        &real[0],
        &["pay.md", "ship.md"],
        &["src/pay.ts", "src/ship.ts", "src", "src/never.ts"],
    );
    (scratch, scope, folder)
}

#[test]
fn a_read_after_a_body_edit_starts_no_git_log_and_one_new_path_dates_one_path() {
    let (scratch, _scope, mut folder) = shop("kept-reads-edit");
    scratch.commit("docs/list.md", "a third note");
    let kept = KeptDates::default();
    assert_eq!(folder.read(&kept).1.len(), 1, "the first read walks once");
    std::fs::write(scratch.work.join("docs/pay.md"), "edited").unwrap();
    assert_eq!(folder.read(&kept), (folder.first_read(), Walks::new()));

    folder.documents.push("list.md".to_string());
    let (shown, walks) = folder.read(&kept);
    assert_eq!(walks, [["list.md"]]);
    assert_eq!(shown, folder.first_read());
}

/// Out of order, a first read of 20,000 notes took a quarter longer.
#[test]
fn a_walk_takes_notes_then_code_each_in_path_order() {
    let (_scratch, _scope, mut folder) = shop("kept-reads-order");
    folder.documents.reverse();
    let walks = folder.read(&KeptDates::default()).1;
    let order = [
        "pay.md",
        "ship.md",
        "src",
        "src/never.ts",
        "src/pay.ts",
        "src/ship.ts",
    ];
    assert_eq!(walks, [order]);
}

#[test]
fn every_move_of_the_history_is_read_as_a_first_read_would() {
    let (scratch, _scope, folder) = shop("kept-reads-moves");
    let kept = KeptDates::default();
    let mut before = folder.read(&kept).0;
    let moves: [(&str, &dyn Fn()); 6] = [
        ("a commit", &|| scratch.commit("src/pay.ts", "third")),
        ("an amend", &|| {
            std::fs::write(scratch.work.join("docs/pay.md"), "amended").unwrap();
            scratch.git(&["commit", "-qam", "amended"]);
            scratch.git(&["commit", "-q", "--amend", "-m", "amended again"]);
        }),
        ("a checkout", &|| {
            scratch.git(&["checkout", "-q", "-b", "older", "HEAD~3"]);
        }),
        ("a rebase", &|| {
            scratch.commit("src/ship.ts", "on the older branch");
            scratch.git(&["checkout", "-q", "main"]);
            scratch.commit("docs/ship.md", "on main");
            scratch.git(&["rebase", "-q", "older", "-X", "theirs"]);
        }),
        ("a reset", &|| {
            scratch.git(&["reset", "-q", "--soft", "HEAD~1"]);
        }),
        ("a replacement ref", &|| {
            // History now ends at the commit before the last two.
            scratch.git(&["replace", "--graft", "HEAD", "HEAD~2"]);
        }),
    ];
    for (name, make) in moves {
        make();
        let (shown, walks) = folder.read(&kept);
        match name {
            "a commit" => assert_eq!(walks, Walks::new(), "{name} is carried on to"),
            "a replacement ref" => assert_eq!(walks.concat().len(), 6, "{name} dates all anew"),
            _ => {}
        }
        assert_ne!(shown, before, "{name} changes a date in this test");
        assert_eq!(shown, folder.first_read(), "{name}");
        assert_eq!(folder.read(&kept).1, Walks::new(), "a save after {name}");
        before = shown;
    }
}

#[test]
fn a_graft_file_and_a_deepened_shallow_clone_are_read_as_a_first_read_would() {
    let (scratch, _scope, folder) = shop("kept-reads-grafts");
    let kept = KeptDates::default();
    let before = folder.read(&kept).0;
    let [head, older] = ["HEAD", "HEAD~3"].map(|name| scratch.git(&["rev-parse", name]));
    let grafts = scratch.work.join(".git/info/grafts");
    std::fs::create_dir_all(grafts.parent().unwrap()).unwrap();
    std::fs::write(&grafts, format!("{head} {older}\n")).unwrap();
    let grafted = folder.read(&kept).0;
    assert_ne!(grafted, before, "the graft hides two commits");
    assert_eq!(grafted, folder.first_read());
    std::fs::remove_file(grafts).unwrap();

    // Not `canonical`: Git for Windows creates no folder under a `\\?\` path.
    let clones = TestFolder::new("kept-reads-shallow");
    let origin = format!("file://{}", scratch.work.to_string_lossy());
    let clone = clones.join("clone");
    let clone_text = clone.to_str().unwrap();
    scratch.git(&["clone", "-q", "--depth", "1", &origin, clone_text]);
    let (_scope, real) = granted(&[&clone.join("docs")]);
    let shallow = Folder::of(&real[0], &["pay.md", "ship.md"], &["src/pay.ts"]);
    let cut = shallow.read(&kept).0;
    assert!(
        cut.values()
            .all(|(_, _, changed_at, commit)| changed_at.is_none() && commit.is_none()),
        "the one commit of the clone says nothing of when a file changed: {cut:?}"
    );
    scratch.git(&["-C", clone_text, "fetch", "-q", "--unshallow"]);
    let deepened = shallow.read(&kept).0;
    assert_ne!(deepened, cut, "the rest of history dates the files");
    assert_eq!(deepened, shallow.first_read());
}

#[test]
fn two_open_folders_of_one_repository_never_share_a_date() {
    let (scratch, _scope, _) = shop("kept-reads-two-folders");
    std::fs::create_dir_all(scratch.work.join("notes")).unwrap();
    scratch.commit("notes/pay.md", "another note of the same name");
    let (_scope, real) = granted(&[&scratch.work.join("docs"), &scratch.work.join("notes")]);
    let kept = KeptDates::default();
    // The cited path of one folder is also the name of a note of the other.
    let docs = Folder::of(&real[0], &["pay.md"], &["notes/pay.md"]);
    let notes = Folder::of(&real[1], &["pay.md"], &["docs/pay.md"]);
    for _ in 0..2 {
        assert_eq!(docs.read(&kept).0, docs.first_read());
        assert_eq!(notes.read(&kept).0, notes.first_read());
    }
    let pay = (true, "pay.md".to_string());
    assert_ne!(docs.read(&kept).0[&pay], notes.read(&kept).0[&pay]);
}

#[test]
fn a_folder_is_dated_from_its_first_commit_on_and_refused_once_its_repository_is_gone() {
    let folder = TestFolder::canonical("kept-reads-unborn");
    std::fs::write(folder.join("pay.md"), "pay").unwrap();
    let (_scope, real) = granted(&[&folder]);
    let kept = KeptDates::default();
    let page = Folder::of(&real[0], &["pay.md"], &["pay.md"]);
    let refused = page.read_by(&kept, &date).unwrap_err();
    assert!(refused.starts_with("git-repo-missing"), "{refused}");

    test_git_settings::repository(&folder, &[]);
    assert_eq!(page.read(&kept), (page.first_read(), Walks::new()));

    case_git(&folder, 1, &["add", "pay.md"]);
    let identity = [
        "-c",
        "user.name=atlas",
        "-c",
        "user.email=t@example.invalid",
    ];
    case_git(
        &folder,
        1,
        &[&identity[..], &["commit", "-qm", "first"]].concat(),
    );
    let shown = page.read(&kept).0;
    assert!(shown[&(true, "pay.md".to_string())].2.is_some());
    assert_eq!(shown, page.first_read());

    std::fs::remove_dir_all(folder.join(".git")).unwrap();
    assert!(page.read_by(&kept, &date).is_err());
}

#[test]
fn history_that_moves_once_during_the_walk_is_read_again() {
    let (scratch, _scope, folder) = shop("kept-reads-moved-midway");
    let kept = KeptDates::default();
    let moved = std::sync::atomic::AtomicBool::new(false);
    let (shown, walks) = folder
        .read_by(&kept, &|repository, from, wanted| {
            let dates = date(repository, from, wanted);
            if !moved.swap(true, std::sync::atomic::Ordering::SeqCst) {
                scratch.commit("docs/pay.md", "committed while the walk ran");
            }
            dates
        })
        .unwrap();
    assert_eq!(walks.len(), 2, "everything is read again");
    assert_eq!(shown, folder.first_read());
}

#[test]
fn history_that_moves_and_comes_back_during_the_walk_keeps_the_dates_of_where_it_stands() {
    let (scratch, _scope, folder) = shop("kept-reads-moved-and-back");
    scratch.git(&["checkout", "-q", "-b", "other"]);
    scratch.commit("docs/pay.md", "on the other branch");
    scratch.commit("src/pay.ts", "on the other branch");
    scratch.git(&["checkout", "-q", "main"]);
    let kept = KeptDates::default();
    let (shown, _) = folder
        .read_by(&kept, &|repository, from, wanted| {
            scratch.git(&["checkout", "-q", "other"]);
            let dates = date(repository, from, wanted);
            scratch.git(&["checkout", "-q", "main"]);
            dates
        })
        .unwrap();
    assert_eq!(shown, folder.first_read());
    assert_eq!(
        folder.read(&kept).1,
        Walks::new(),
        "and those dates are kept"
    );
}

#[test]
fn a_cited_file_deleted_or_turned_into_a_folder_is_seen_without_a_walk() {
    let (scratch, _scope, folder) = shop("kept-reads-working-tree");
    let pay = scratch.work.join("src/pay.ts");
    let kept = KeptDates::default();
    folder.read(&kept);
    let seen = || {
        let (shown, walks) = folder.read(&kept);
        assert_eq!(walks, Walks::new());
        assert_eq!(shown, folder.first_read());
        let (exists, is_dir, ..) = shown[&(false, "src/pay.ts".to_string())];
        (exists, is_dir)
    };
    std::fs::remove_file(&pay).unwrap();
    assert_eq!(seen(), (false, false));
    std::fs::create_dir(&pay).unwrap();
    assert_eq!(seen(), (true, true));
    std::fs::remove_dir(&pay).unwrap();
    std::fs::write(&pay, "written again").unwrap();
    assert_eq!(seen(), (true, false));
}

#[test]
fn a_file_has_a_stamp_once_settled_and_another_one_when_it_is_written() {
    let (scratch, _scope, _) = shop("kept-reads-stamps");
    let disk = WorkingFiles::of(&scratch.work);
    let path = RepoPath::new("src/pay.ts").unwrap();
    let now = now_nanoseconds();
    assert_eq!(disk.stamp_at(&path, now), None, "written a moment ago");
    let later = now + 2 * confined_files::SETTLE_NANOSECONDS;
    let settled = disk.stamp_at(&path, later);
    assert!(settled.is_some());
    assert_eq!(disk.stamp_at(&path, later), settled);
    std::fs::write(scratch.work.join("src/pay.ts"), "edited").unwrap();
    let rewritten = disk.stamp_at(&path, later);
    assert!(rewritten.is_some() && rewritten != settled);
}

/// The answers about a file outside must not depend on it: not on whether it is there, and not on
/// whether it was written.
#[cfg(unix)]
#[test]
fn a_link_that_leaves_the_repository_says_nothing_about_the_file_it_leads_to() {
    use super::super::code_changes;
    use std::os::unix::fs::symlink;

    let (scratch, _scope, mut folder) = shop("kept-reads-planted-link");
    let outside = TestFolder::canonical("kept-reads-planted-outside");
    std::fs::write(outside.join("there.txt"), "planted").unwrap();
    for (link, target) in [
        ("src/folder", outside.to_path_buf()),
        ("src/file", outside.join("there.txt")),
        ("src/dangling", outside.join("absent.txt")),
    ] {
        symlink(target, scratch.work.join(link)).unwrap();
    }
    folder.code = texts(&[
        "src/folder/there.txt",
        "src/folder/absent.txt",
        "src/folder",
        "src/file",
        "src/dangling",
    ]);
    let commit = scratch.git(&["rev-parse", "HEAD"]);
    let kept = KeptDates::default();
    let answers = || {
        let batch = code_changes(scratch.work.clone(), &folder.code, minutes(2)).unwrap();
        let listed: Vec<Facts> = batch
            .into_iter()
            .map(|row| facts(&PathChange::from(row)))
            .collect();
        let shown = folder.read(&kept).0;
        let cited: Vec<Facts> = folder
            .code
            .iter()
            .map(|path| shown[&(false, path.clone())].clone())
            .collect();
        let history = read_history(&kept, &folder);
        let pairs = folder
            .code
            .iter()
            .map(|path| (commit.clone(), path.clone()))
            .collect();
        (
            listed,
            cited,
            history.unchanged(&kept, vec![pairs]).remove(0),
        )
    };
    let before = answers();
    let (listed, cited, unchanged) = &before;
    assert_eq!(listed, cited);
    assert_eq!(listed.len(), folder.code.len());
    assert!(
        listed
            .iter()
            .all(|facts| *facts == (true, false, None, None)),
        "not looked at, so not called gone, and alike whatever it leads to: {listed:?}"
    );
    assert!(unchanged.is_empty());

    std::fs::write(outside.join("there.txt"), "written again, longer").unwrap();
    std::fs::write(outside.join("absent.txt"), "now here").unwrap();
    assert_eq!(answers(), before, "after both files outside changed");
}

#[cfg(unix)]
fn read_history(kept: &KeptDates, folder: &Folder) -> FolderHistory {
    FolderHistory::read(
        kept,
        &folder.root,
        &folder.documents,
        vec![(around(), folder.code.clone())],
    )
    .unwrap()
    .expect("history stood still")
}

#[test]
fn a_name_that_leaves_the_repository_or_reads_as_an_option_gets_no_row() {
    let (scratch, _scope, mut folder) = shop("kept-reads-hostile");
    let outside = scratch.work.join("../outside.txt");
    std::fs::write(&outside, "planted").unwrap();
    let absolute = confined_files::verbatim::canonicalize(&outside).unwrap();
    folder.documents = texts(&["../src/pay.ts"]);
    folder.code = texts(&[
        "../outside.txt",
        "src/../../outside.txt",
        absolute.to_str().unwrap(),
        "src\\..\\..\\outside.txt",
        "/etc/hosts",
        "-p",
        "a\nb",
        "",
    ]);
    assert_eq!(
        folder.read(&KeptDates::default()),
        (Shown::new(), Walks::new())
    );
}

/// `PathBuf::push` starts over at a drive or a root, so a part that names one is not a name.
#[test]
fn a_part_that_is_not_one_plain_name_is_not_looked_at() {
    let (scratch, _scope, _) = shop("kept-reads-plain-parts");
    let at = |path: &str| entry_at(&scratch.work, &RepoPath::new(path).unwrap());
    assert_eq!(at("."), RepoEntry::Folder);
    assert_eq!(at("src//pay.ts"), RepoEntry::File);
    assert_eq!(at("src/pay.ts/below.ts"), RepoEntry::Gone);
    if cfg!(windows) {
        assert_eq!(at("C:/Windows"), RepoEntry::Unread);
        assert_eq!(at("src/C:"), RepoEntry::Unread);
    }
}

#[test]
fn another_run_of_the_app_begins_where_this_one_ended() {
    let (scratch, _scope, folder) = shop("kept-reads-next-run");
    scratch.git(&["mv", "src/ship.ts", "src/sail.ts"]);
    scratch.git(&["commit", "-qm", "moved"]);
    let kept = KeptDates::default();
    let history = read_history(&kept, &folder);
    let mut written = String::new();
    kept.write_down(&folder.root, &history, |_| false);
    kept.write_down(&folder.root, &history, |text| {
        written = text.to_string();
        true
    });
    kept.write_down(&folder.root, &history, |_| panic!("nothing was read since"));

    let next_run = |text: &str| {
        let kept = KeptDates::default();
        kept.recall(&folder.root, || Some(text.to_string()));
        kept
    };
    let same_commit = folder.read(&next_run(&written));
    assert_eq!(same_commit, (folder.first_read(), Walks::new()));

    // An undo, whose date is the one the note had with these bytes.
    scratch.commit("docs/pay.md", "first docs/pay.md");
    scratch.commit("src/sail.ts", "third");
    let later = folder.read(&next_run(&written));
    assert_eq!(later, (folder.first_read(), Walks::new()));

    let another_format = written.replace("\"format\":1", "\"format\":0");
    for unread in ["", "{", &another_format] {
        let (shown, walks) = folder.read(&next_run(unread));
        assert_eq!((shown, walks.len()), (folder.first_read(), 1), "{unread}");
    }
}

#[test]
fn a_folder_leaves_nothing_of_its_neighbour_and_takes_each_name_up_as_it_is() {
    let scratch = Scratch::new("kept-reads-neighbours");
    for folder in ["team", " team", "private"] {
        std::fs::create_dir_all(scratch.work.join(folder)).unwrap();
        scratch.commit(&format!("{folder}/note.md"), folder);
        scratch.commit(&format!("{folder}/-dash.ts"), folder);
    }
    let folders = ["team", " team", "private"].map(|name| scratch.work.join(name));
    let (_scope, real) = granted(&[&folders[0], &folders[1], &folders[2]]);
    let vaults = ["team", " team", "private"].map(|name| format!("{name}/-dash.ts"));
    let vaults: Vec<Folder> = real
        .iter()
        .zip(&vaults)
        .map(|(root, code)| Folder::of(root, &["note.md"], &[code]))
        .collect();
    let kept = KeptDates::default();
    let histories: Vec<_> = vaults
        .iter()
        .map(|each| read_history(&kept, each))
        .collect();
    for (vault, history) in vaults.iter().zip(&histories) {
        let kept = KeptDates::default();
        read_history(&kept, &vaults[2]);
        read_history(&kept, vault);
        let mut written = String::new();
        kept.write_down(&vault.root, history, |text| {
            written = text.to_string();
            true
        });
        let is_private = vault.root == vaults[2].root;
        assert_eq!(written.contains("\"private/"), is_private, "{written}");

        let next = KeptDates::default();
        next.recall(&vault.root, || Some(written));
        assert_eq!(vault.read(&next), (vault.first_read(), Walks::new()));
    }
}
