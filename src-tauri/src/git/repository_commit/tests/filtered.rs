//! A repository whose own config names the filter of its large files, as `git lfs install --local`
//! writes it. Atlas starts no program that only a repository names, so it cannot tell what a changed
//! file of that filter would be stored as.

use super::*;
use crate::git::repository_commit::merge::commit_stopped_merge;
use crate::git::repository_commit::running::{Doing, Part};
use crate::git::test_support::presses::a_turn;

const COVER: &str = "cover.psd";
const ICON: &str = "icon.psd";

fn pointer(id: &str) -> String {
    format!("version https://git-lfs.github.com/spec/v1\noid sha256:{id}\nsize 12345\n")
}

/// Both files are committed as the pointers the filter stores. `side` brings a file, and changed
/// `ICON` where `is_in_conflict`, as `main` did too.
fn large_files(label: &str, is_in_conflict: bool) -> Planted {
    let planted = Planted::unborn(label);
    planted.set_a_name();
    planted.write(COVER, pointer("4d7a"));
    planted.write(ICON, pointer("4d7b"));
    planted.write("a.txt", "one\n");
    planted.commit_all("common");
    planted.git(&["switch", "-qc", "side"]);
    if is_in_conflict {
        planted.write(ICON, pointer("aaaa"));
    }
    planted.write("brought.txt", "theirs\n");
    planted.commit_all("theirs");
    planted.git(&["switch", "-q", "main"]);
    if is_in_conflict {
        planted.write(ICON, pointer("bbbb"));
    }
    planted.write("a.txt", "ours\n");
    planted.commit_all("ours");
    planted
}

/// Every file is as recorded by then, so nothing asks for `git-lfs`, which need not be here.
fn name_the_filter(planted: &Planted) {
    let earlier = std::time::SystemTime::now() - Duration::from_mins(1);
    for file in [COVER, ICON, "a.txt"] {
        planted.put_time(file, earlier);
    }
    planted.tries(&["update-index", "-q", "--refresh"]);
    let covered = "*.psd filter=lfs diff=lfs merge=lfs -text\n";
    planted.write(".git/info/attributes", covered);
    for (part, command) in [
        ("clean", "git-lfs clean -- %f"),
        ("smudge", "git-lfs smudge -- %f"),
        ("process", "git-lfs filter-process"),
        ("required", "true"),
    ] {
        planted.git(&["config", &format!("filter.lfs.{part}"), command]);
    }
}

fn finish(planted: &Planted, files: &[&str]) -> Result<Value, String> {
    let repo_root = crate::verbatim::canonicalize(&planted.work).unwrap();
    let answer = commit_stopped_merge(
        &a_turn(),
        &Running::start(Doing::Commit, Part::Work, repo_root),
        None,
        files,
        || Ok(Vec::new()),
    );
    answer.map(|answer| serde_json::to_value(answer).unwrap())
}

#[test]
fn a_changed_file_of_the_filter_is_refused_and_holds_no_other_back() {
    let planted = large_files("filtered-chosen", false);
    name_the_filter(&planted);
    planted.write(COVER, "large\n");
    planted.put_time(ICON, std::time::SystemTime::now());
    planted.write("a.txt", "two\n");
    planted.write("new.txt", "new\n");
    let shown = planted.shown(&["a.txt", COVER]);
    let refused = json!({ "state": "notAllowed", "files": [{ "path": COVER, "why": "filter" }] });
    planted.refuses(refused, || planted.press(shown));
    let answer = planted.commit(&["a.txt", "new.txt"]);
    assert_only_what_was_chosen(&planted, &answer, 2);
    assert_eq!(planted.last_commit(), ["M a.txt", "A new.txt"]);
}

#[test]
fn a_changed_file_of_the_filter_does_not_keep_a_merge_stopped() {
    let planted = large_files("filtered-merge", false);
    planted.git(&["merge", "-q", "--no-commit", "side"]);
    name_the_filter(&planted);
    planted.write(COVER, "large\n");
    planted.put_time(ICON, std::time::SystemTime::now());
    let answer = finish(&planted, &[]).unwrap();
    assert_only_what_was_chosen(&planted, &answer, 1);
    assert_eq!(
        planted.git(&["show", "HEAD:cover.psd"]),
        pointer("4d7a").trim()
    );
}

/// A side of it that stands on disk as Git stores it can be finished with. Its large content cannot:
/// only the filter says what to store.
#[test]
fn a_conflict_in_a_file_of_the_filter_is_finished_only_with_a_stored_side() {
    let planted = large_files("filtered-conflict", true);
    planted.tries(&["merge", "side"]);
    name_the_filter(&planted);
    let named = Err(format!("git-repository-filter: {ICON}"));
    planted.write(ICON, "large\n");
    let before = planted.records();
    assert_eq!(finish(&planted, &[ICON]), named);
    assert_eq!(planted.records(), before);

    let theirs = planted.git(&["rev-parse", "side:icon.psd"]);
    let entry = format!("100644,{theirs},{ICON}");
    planted.git(&["update-index", "--cacheinfo", &entry]);
    let before = planted.records();
    assert_eq!(finish(&planted, &[ICON]), named, "staged by hand as well");
    assert_eq!(planted.records(), before);
    assert!(planted.work.join(".git/MERGE_HEAD").exists());

    planted.write(ICON, pointer("aaaa"));
    let answer = finish(&planted, &[ICON]).unwrap();
    assert_only_what_was_chosen(&planted, &answer, 2);
    assert_eq!(
        planted.git(&["show", "HEAD:icon.psd"]),
        pointer("aaaa").trim()
    );
}
