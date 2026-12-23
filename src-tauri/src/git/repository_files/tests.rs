//! The stamp, and the reasons a file may not be written.

use std::collections::BTreeMap;
use std::fs;
use std::time::{Duration, SystemTime};

#[cfg(unix)]
use super::differences::one_difference;
use super::test_support::{Planted, numbered};
use super::*;
use crate::git::runner::hardened_repository;

mod spellings;

impl Planted {
    fn listed(&self, path: &str) -> ChangedFile {
        let listing = Listing::read(&self.work).unwrap();
        let found = listing.files.iter().find(|file| file.path == path);
        found.unwrap_or_else(|| panic!("{path} is listed")).clone()
    }

    fn stamp(&self, path: &str) -> String {
        look_at(&self.work, &self.listed(path), 0).stamp
    }

    /// The reason of every listed file, by name.
    fn reasons(&self) -> BTreeMap<String, Option<NoTick>> {
        let listing = Listing::read(&self.work).unwrap();
        let operation = hardened_repository(&self.work)
            .operation_in_progress()
            .unwrap();
        let judged = judge(&self.work, &listing, &listing.files, operation).unwrap();
        let files = listing.files.iter();
        files
            .map(|file| (file.path.clone(), judged.no_tick(file)))
            .collect()
    }

    fn set_time(&self, path: &str, time: SystemTime) {
        let file = fs::OpenOptions::new()
            .write(true)
            .open(self.work.join(path))
            .unwrap();
        file.set_modified(time).unwrap();
    }
}

fn reasons<const N: usize>(
    expected: [(&str, Option<NoTick>); N],
) -> BTreeMap<String, Option<NoTick>> {
    expected
        .into_iter()
        .map(|(path, reason)| (path.to_string(), reason))
        .collect()
}

#[test]
fn a_write_of_the_same_size_under_the_same_time_has_another_stamp() {
    let planted = Planted::new("stamp-same-time", &[("a.txt", "one\n")]);
    // Whole seconds long ago, as a disk with coarse times would hold them.
    let time = SystemTime::UNIX_EPOCH + Duration::from_secs(1_700_000_000);
    let mut stamps = Vec::new();
    for text in ["two\n", "six\n", "ten\n", "two\n"] {
        planted.write("a.txt", text);
        planted.set_time("a.txt", time);
        stamps.push(planted.stamp("a.txt"));
    }
    assert_eq!(stamps[0], stamps[3], "the same text is the same file");
    assert_ne!(stamps[0], stamps[1]);
    assert_ne!(stamps[1], stamps[2]);
}

/// A large file's hash is kept from one read to the next, so this is where a time could deceive.
#[test]
fn a_large_file_written_again_with_its_old_time_has_another_stamp() {
    let planted = Planted::new("stamp-large", &[("a.txt", "one\n")]);
    let text = |letter: &str| letter.repeat(3 * 1024 * 1024);
    let time = SystemTime::UNIX_EPOCH + Duration::from_secs(1_700_000_000);
    planted.write("large.txt", text("a"));
    planted.set_time("large.txt", time);
    // Past the time within which a write could hide behind the last one.
    std::thread::sleep(Duration::from_millis(2_200));
    let first = planted.stamp("large.txt");
    assert_eq!(planted.stamp("large.txt"), first);
    planted.write("large.txt", text("b"));
    planted.set_time("large.txt", time);
    let second = planted.stamp("large.txt");
    assert_ne!(second, first);
    // In the same moment as the last read.
    planted.write("large.txt", text("c"));
    planted.set_time("large.txt", time);
    assert_ne!(planted.stamp("large.txt"), second);
    planted.write("large.txt", text("a"));
    assert_eq!(planted.stamp("large.txt"), first, "it is again what it was");
}

#[test]
fn a_file_only_touched_or_staged_keeps_its_stamp() {
    let planted = Planted::new("stamp-kept", &[("a.txt", "one\n")]);
    planted.write("a.txt", "two\n");
    planted.write("new.txt", "new\n");
    let before = [planted.stamp("a.txt"), planted.stamp("new.txt")];
    planted.set_time("a.txt", SystemTime::now() + Duration::from_mins(1));
    planted.write("other.txt", "another file\n");
    planted.commit_only("other.txt");
    planted.git(&["add", "a.txt", "new.txt"]);
    assert_eq!([planted.stamp("a.txt"), planted.stamp("new.txt")], before);
}

impl Planted {
    fn commit_only(&self, path: &str) {
        self.git(&["add", path]);
        self.git(&["commit", "-q", "--only", "-m", "another", "--", path]);
    }
}

#[test]
fn another_commit_of_a_repository_inside_is_another_stamp() {
    let planted = Planted::unborn("stamp-submodule");
    let shared = planted.nested("shared");
    planted.write(
        ".gitmodules",
        "[submodule \"shared\"]\n\tpath = shared\n\turl = ./shared\n",
    );
    planted.commit_all("first");
    let mut stamps = Vec::new();
    for text in ["two\n", "three\n"] {
        fs::write(shared.join("inner.txt"), text).unwrap();
        planted.commit_in(&shared);
        stamps.push(planted.stamp("shared"));
    }
    assert_ne!(stamps[0], stamps[1]);
    fs::write(shared.join("inner.txt"), "not committed\n").unwrap();
    assert_eq!(
        planted.stamp("shared"),
        stamps[1],
        "that is not this commit's"
    );
}

#[cfg(unix)]
#[test]
fn a_mode_or_a_link_in_a_files_place_is_another_stamp() {
    use std::os::unix::fs::{PermissionsExt, symlink};
    let planted = Planted::new("stamp-mode", &[("a.sh", "one\n")]);
    planted.write("a.sh", "two\n");
    planted.write("new.sh", "two\n");
    for path in ["a.sh", "new.sh"] {
        let before = planted.stamp(path);
        let place = planted.work.join(path);
        fs::set_permissions(&place, fs::Permissions::from_mode(0o755)).unwrap();
        let runnable = planted.stamp(path);
        assert_ne!(runnable, before, "{path}");
        fs::remove_file(&place).unwrap();
        symlink("two\n", &place).unwrap();
        let link = planted.stamp(path);
        assert!(![&before, &runnable].contains(&&link), "{path}");
    }
}

/// Nobody could say that what stands there now is what stood there before.
#[cfg(unix)]
#[test]
fn a_file_that_cannot_be_read_never_has_the_same_stamp_twice() {
    use std::os::unix::fs::PermissionsExt;
    let planted = Planted::new("stamp-unread", &[("a.txt", "one\n")]);
    planted.write("a.txt", "two\n");
    let file = planted.listed("a.txt");
    let closed = fs::Permissions::from_mode(0o000);
    fs::set_permissions(planted.work.join("a.txt"), closed).unwrap();
    let seen = [0, 1].map(|_| look_at(&planted.work, &file, 0));
    fs::set_permissions(
        planted.work.join("a.txt"),
        fs::Permissions::from_mode(0o644),
    )
    .unwrap();
    assert_eq!(seen[0].on_disk, OnDisk::Unreadable);
    assert_ne!(seen[0].stamp, seen[1].stamp);
}

#[test]
fn a_folder_that_is_a_repository_of_its_own_has_no_tick() {
    let planted = Planted::new("own-repository", &[("a.txt", "one\n")]);
    planted.nested("tools/other");
    planted.git(&["worktree", "add", "-q", "wt", "-b", "wt"]);
    planted.nested("staged");
    planted.git(&["add", "staged"]);
    let own = Some(NoTick::OwnRepository);
    assert_eq!(
        planted.reasons(),
        reasons([("tools/other", own), ("wt", own), ("staged", own)])
    );
}

#[test]
fn a_registered_submodule_is_committed_by_its_commit_and_not_by_what_is_inside() {
    let planted = Planted::unborn("submodule-tick");
    let shared = planted.nested("shared");
    let modules = "[submodule \"shared\"]\n\tpath = shared\n\turl = ./shared\n";
    planted.write(".gitmodules", modules);
    planted.git(&["add", "shared", ".gitmodules"]);
    assert_eq!(planted.reasons()["shared"], None, "it is being added");
    planted.commit_all("first");
    fs::write(shared.join("inner.txt"), "two\n").unwrap();
    assert_eq!(planted.reasons()["shared"], Some(NoTick::OwnRepository));
    planted.commit_in(&shared);
    assert_eq!(planted.reasons()["shared"], None);
}

#[test]
fn a_file_taken_out_of_git_and_kept_is_one_row_with_no_tick() {
    let files = [(".env", "ONE=1\n"), ("b.txt", "one\n"), ("c.txt", "one\n")];
    let planted = Planted::new("removed-kept", &files);
    planted.git(&["rm", "-q", "--cached", ".env", "b.txt", "c.txt"]);
    planted.write(".env", "TWO=2\n");
    // Ignored, so Git prints the removal alone.
    planted.write(".git/info/exclude", "b.txt\n");
    planted.remove("c.txt");
    let kept = Some(NoTick::RemovedKept);
    assert_eq!(
        planted.reasons(),
        reasons([(".env", kept), ("b.txt", kept), ("c.txt", None)])
    );
}

#[test]
fn a_file_whose_filter_only_the_repository_names_has_no_tick() {
    let files = [
        (".gitattributes", "*.locked filter=lock\n"),
        ("a.txt", "1\n"),
    ];
    let planted = Planted::new("replaced-filter", &files);
    planted.write("old.locked", "one\n");
    planted.commit_all("second");
    planted.git(&["config", "filter.lock.clean", "tr a-z A-Z"]);
    planted.write("old.locked", "two\n");
    planted.write("new.locked", "two\n");
    planted.write("a.txt", "2\n");
    let filter = Some(NoTick::Filter);
    let expected = [
        ("old.locked", filter),
        ("new.locked", filter),
        ("a.txt", None),
    ];
    assert_eq!(planted.reasons(), reasons(expected));
}

#[test]
fn a_change_of_line_ends_alone_has_no_tick_unless_git_stores_them() {
    let planted = Planted::new("line-ends", &[("a.txt", "one\n"), ("b.txt", "one\n")]);
    planted.write("a.txt", "one\r\n");
    assert_eq!(planted.reasons(), reasons([("a.txt", None)]));
    planted.git(&["config", "core.autocrlf", "input"]);
    planted.write("b.txt", "two\r\n");
    let expected = [("a.txt", Some(NoTick::LineEnds)), ("b.txt", None)];
    assert_eq!(planted.reasons(), reasons(expected));
}

/// Git would answer that there is nothing to commit.
#[test]
fn a_file_that_is_again_as_the_last_commit_has_it_has_no_tick() {
    let planted = Planted::new("again-as-committed", &[("a.txt", "one\n")]);
    planted.write("a.txt", "two\n");
    planted.write("new.txt", "two\n");
    planted.git(&["add", "--all"]);
    planted.write("a.txt", "one\n");
    planted.remove("new.txt");
    let nothing = Some(NoTick::LineEnds);
    assert_eq!(
        planted.reasons(),
        reasons([("a.txt", nothing), ("new.txt", nothing)])
    );
}

#[test]
fn an_edit_git_was_told_not_to_look_at_is_listed_with_no_tick() {
    let files = [("a.txt", "one\n"), ("b.txt", "one\n"), ("c.txt", "one\n")];
    let planted = Planted::new("unseen-edit", &files);
    planted.write("b.txt", "two\n");
    planted.git(&["add", "b.txt"]);
    planted.git(&[
        "update-index",
        "--assume-unchanged",
        "a.txt",
        "b.txt",
        "c.txt",
    ]);
    planted.write("a.txt", "two\n");
    planted.write("b.txt", "three\n");
    let unseen = Some(NoTick::LineEnds);
    assert_eq!(
        planted.reasons(),
        reasons([("a.txt", unseen), ("b.txt", unseen)])
    );
    assert_eq!(planted.listed("b.txt").staged, Staged::Partly);
}

#[test]
fn a_new_file_outside_a_sparse_checkout_has_no_tick_and_an_old_one_has() {
    let files = [("in/a.txt", "one\n"), ("out/b.txt", "one\n")];
    let planted = Planted::new("sparse", &files);
    planted.git(&["sparse-checkout", "set", "in"]);
    planted.write("in/new.txt", "one\n");
    planted.write("out/new.txt", "one\n");
    planted.write("out/b.txt", "two\n");
    let expected = [
        ("in/new.txt", None),
        ("out/new.txt", Some(NoTick::Sparse)),
        ("out/b.txt", None),
    ];
    assert_eq!(planted.reasons(), reasons(expected));
}

#[test]
fn a_name_that_changed_in_letter_case_alone_has_no_tick_where_the_disk_folds_it() {
    let planted = Planted::new("letter-case", &[("Note.txt", "one\n"), ("b.txt", "b\n")]);
    let folds = planted.work.join(".GIT").exists();
    planted.git(&["mv", "Note.txt", "note.txt"]);
    // Both names of a plain rename stand in the index after `add -N`.
    fs::rename(planted.work.join("b.txt"), planted.work.join("c.txt")).unwrap();
    planted.git(&["add", "-N", "c.txt"]);
    let same = folds.then_some(NoTick::LetterCase);
    assert_eq!(
        planted.reasons(),
        reasons([("note.txt", same), ("c.txt", None)])
    );
}

/// `git commit --only` reads the old name of a rename from the disk as well.
#[test]
fn a_rename_whose_old_name_holds_a_file_again_has_no_tick() {
    let text = numbered(10);
    let files = [("old.txt", text.as_str()), ("into", &numbered(12))];
    let planted = Planted::new("old-name-again", &files);
    planted.git(&["mv", "old.txt", "new.txt"]);
    // Of a folder in the old file's place Git reads every file.
    planted.git(&["mv", "into", "moved"]);
    planted.write("into/a.txt", "one\n");
    planted.write("old.txt", "another text\n");
    assert_eq!(
        planted.reasons(),
        reasons([
            ("new.txt", Some(NoTick::LetterCase)),
            ("old.txt", None),
            ("moved", Some(NoTick::LineEnds)),
            ("into/a.txt", None),
        ])
    );
}

/// Git takes the old name for all below it. An empty folder is refused too, and a rename into the
/// folder takes the old name along.
#[test]
fn a_file_with_a_folder_in_its_place_has_no_tick() {
    let (one, two) = (numbered(10), numbered(14));
    let files = [
        ("a", "1\n"),
        ("b", "2\n"),
        ("c", one.as_str()),
        ("gone", &two),
    ];
    let planted = Planted::new("folder-in-its-place", &files);
    for file in ["a", "b", "gone"] {
        planted.remove(file);
    }
    planted.write("a/new.txt", "new\n");
    fs::create_dir(planted.work.join("b")).unwrap();
    planted.git(&["mv", "c", "d"]);
    fs::create_dir(planted.work.join("c")).unwrap();
    planted.git(&["mv", "d", "c/d"]);
    let nothing = Some(NoTick::LineEnds);
    assert_eq!(
        planted.reasons(),
        reasons([
            ("a", nothing),
            ("a/new.txt", None),
            ("b", nothing),
            ("c/d", None),
            ("gone", None),
        ])
    );
}

/// A decomposed name and a composed one are one file on a Mac.
#[test]
fn a_hangul_name_and_one_like_an_option_are_read_like_any_other() {
    let composed = "\u{d55c}\u{ae00} [a].md";
    let planted = Planted::new("odd-names", &[(composed, "one\n"), ("-rf", "one\n")]);
    planted.write(
        "\u{1112}\u{1161}\u{11ab}\u{1100}\u{1173}\u{11af} [a].md",
        "two\n",
    );
    planted.write("-rf", "two\n");
    planted.write("--new", "two\n");
    let reasons = planted.reasons();
    assert!(reasons.values().all(Option::is_none), "{reasons:?}");
    assert!(reasons.contains_key("-rf") && reasons.contains_key("--new"));
    if cfg!(target_os = "macos") {
        assert_eq!(reasons.keys().nth(2).map(String::as_str), Some(composed));
    }
}

#[test]
fn every_conflict_of_a_merge_has_no_tick_until_the_merge_ends() {
    let planted = Planted::unborn("conflict-merge");
    planted.two_sides("a.txt");
    assert!(!planted.tries(&["merge", "side"]));
    planted.write("a.txt", "one\nboth\nthree\n");
    let conflict = Some(NoTick::Conflict);
    assert_eq!(planted.reasons(), reasons([("a.txt", conflict)]));
}

/// A squash, or a stash that came back, leaves conflicts and no act to finish.
#[test]
fn a_conflict_of_no_act_can_be_ticked_once_it_is_settled() {
    let planted = Planted::unborn("conflict-no-act");
    planted.two_sides("a.md");
    assert!(!planted.tries(&["merge", "--squash", "side"]));
    let reason = |text: &str| {
        planted.write("a.md", text);
        planted.reasons()["a.md"]
    };
    let conflict = Some(NoTick::Conflict);
    assert_eq!(planted.reasons()["a.md"], conflict, "as Git left it");
    assert_eq!(reason("one\nboth\nthree\n"), None);
    assert_eq!(reason("Title\n=======\nboth\n"), None, "a heading");
    assert_eq!(reason("one\nours\nthree\n"), conflict, "our side as it was");
    assert_eq!(reason("one\nboth\n>>>>>>> side\nthree\n"), conflict);
    assert_eq!(reason("one\n<<<<<<< HEAD\nboth\nthree\n"), conflict);
    planted.write(".gitattributes", "*.md conflict-marker-size=20\n");
    assert_eq!(reason("one\n<<<<<<< HEAD\nboth\nthree\n"), None);
    let long = format!("one\n{} HEAD\nboth\nthree\n", "<".repeat(20));
    assert_eq!(reason(&long), conflict);
    planted.remove("a.md");
    assert_eq!(planted.reasons()["a.md"], conflict, "there is no text");
}

#[test]
fn a_conflict_with_a_deleted_side_stays_one() {
    let planted = Planted::new("conflict-deleted", &[("a.txt", "one\n")]);
    planted.git(&["switch", "-qc", "side"]);
    planted.git(&["rm", "-q", "a.txt"]);
    planted.commit_all("gone");
    planted.git(&["switch", "-q", "main"]);
    planted.write("a.txt", "two\n");
    planted.commit_all("edited");
    planted.tries(&["merge", "--squash", "side"]);
    planted.write("a.txt", "three\n");
    let expected = [("a.txt", Some(NoTick::Conflict))];
    assert_eq!(planted.reasons(), reasons(expected));
}

/// Past the time within which a write could hide behind the one before it.
#[cfg(unix)]
fn settle() {
    std::thread::sleep(Duration::from_millis(2_200));
}

#[cfg(unix)]
impl Planted {
    /// The count of `path` that is still known, `None` for one that has to be counted.
    fn known(&self, path: &str) -> Option<kept_counts::Count> {
        let set = attributes::attributes(&self.work, &[path.to_string()]).unwrap();
        let moment = kept_counts::Moment::before_counting(&self.work, &set).unwrap();
        moment.known(&[&self.listed(path)]).unwrap()[0]
    }

    fn difference(&self, path: &str) -> Option<Difference> {
        let listing = Listing::read(&self.work).unwrap();
        let judged = judge(&self.work, &listing, &listing.files, None).unwrap();
        judged.difference(&self.listed(path))
    }
}

#[cfg(unix)]
#[test]
fn a_count_is_kept_until_the_file_or_what_git_counts_by_changes() {
    let files = [("a.txt", "one\n"), ("gone.txt", "1\n2\n")];
    let planted = Planted::new("counts-kept", &files);
    let lines = |added: usize, removed: usize| Some(Difference::Lines { added, removed });
    let time = SystemTime::UNIX_EPOCH + Duration::from_secs(1_700_000_000);
    planted.write("a.txt", "two\nsix\n");
    planted.set_time("a.txt", time);
    planted.remove("gone.txt");
    settle();
    assert_eq!(planted.known("a.txt"), None, "nobody counted it yet");
    assert_eq!(planted.difference("a.txt"), lines(2, 1));
    assert_eq!(planted.known("a.txt"), Some(lines(2, 1)));
    assert_eq!(planted.known("gone.txt"), Some(lines(0, 2)));

    // As long as before, under the time it had.
    planted.write("a.txt", "one\nsix\n");
    planted.set_time("a.txt", time);
    assert_eq!(planted.difference("a.txt"), lines(1, 0));
    settle();
    assert_eq!(planted.difference("a.txt"), lines(1, 0));
    assert_eq!(planted.known("a.txt"), Some(lines(1, 0)));

    planted.git(&["config", "core.autocrlf", "input"]);
    assert_eq!(planted.known("a.txt"), None, "another setting");
    assert_eq!(planted.difference("a.txt"), lines(1, 0));
    planted.write(".git/info/attributes", "a.txt -diff\n");
    assert_eq!(planted.known("a.txt"), None, "another attribute");
    assert_eq!(planted.difference("a.txt"), Some(Difference::Binary));
    planted.write(".git/info/attributes", "");
    planted.git(&["rm", "-q", "--cached", "a.txt"]);
    assert_eq!(planted.known("a.txt"), None, "taken out of Git");
}

/// The count may be of the content before or of the one after.
#[cfg(unix)]
#[test]
fn a_count_during_which_the_file_was_written_is_not_kept() {
    let planted = Planted::new("counts-raced", &[("a.txt", "one\n")]);
    planted.write("a.txt", "two\n");
    settle();
    let set = BTreeMap::new().into_iter().collect();
    let moment = kept_counts::Moment::before_counting(&planted.work, &set).unwrap();
    let of_before = differences_of(&planted);
    planted.write("a.txt", "two\nsix\nten\n");
    settle();
    let file = planted.listed("a.txt");
    moment.keep(&[&file], &of_before).unwrap();
    assert_eq!(planted.known("a.txt"), None);
}

#[cfg(unix)]
fn differences_of(planted: &Planted) -> std::collections::HashMap<String, Difference> {
    let found = one_difference(&planted.work, "HEAD", "a.txt").unwrap();
    found
        .map(|it| ("a.txt".to_string(), it))
        .into_iter()
        .collect()
}
