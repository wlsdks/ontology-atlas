//! A file taken out of Git and kept on this computer (`git rm --cached`). `git commit -- <folder>`
//! reads the disk again, so it would put the file's text back in the commit.

use std::fs;

use crate::git::snapshot::git_snapshot;
use crate::git::test_support::Scratch;

const REFUSAL: &str = "commit-removed-kept";
const SECRET: &str = "TOKEN=now-secret\n";

/// `.env` is committed, then taken out of Git; its text on disk was never committed.
fn removed_env(name: &str) -> Scratch {
    let scratch = Scratch::new(name);
    scratch.commit(".env", "TOKEN=\n");
    scratch.git(&["rm", "-q", "--cached", ".env"]);
    fs::write(scratch.work.join(".env"), SECRET).unwrap();
    scratch
}

/// What a refused press must leave alone: the commit, the index and what is staged in it.
fn records(scratch: &Scratch) -> (String, Vec<u8>) {
    (
        scratch.git(&["rev-parse", "HEAD"]),
        fs::read(scratch.work.join(".git").join("index")).unwrap(),
    )
}

#[track_caller]
fn refuses(scratch: &Scratch, vault: String, names: &str) {
    let before = records(scratch);
    let answer = git_snapshot(vault, None, None, None).map(|done| done.committed);
    assert_eq!(answer, Err(format!("{REFUSAL}: {names}")));
    assert!(before == records(scratch), "a refused commit changed Git");
}

#[test]
fn a_file_taken_out_of_git_is_never_committed_again_with_its_text_on_disk() {
    let scratch = removed_env("kept-env");
    fs::write(scratch.work.join("new.md"), "new").unwrap();
    assert!(scratch.git(&["status", "--porcelain"]).contains("?? .env"));

    refuses(&scratch, scratch.vault(), ".env");

    assert_eq!(
        fs::read_to_string(scratch.work.join(".env")).unwrap(),
        SECRET
    );
    // The way out the sentence names: the person's own commit records the removal.
    scratch.git(&["commit", "-qm", "untrack"]);
    assert_eq!(scratch.git(&["ls-files", ".env"]), "");
}

/// The usual next step is to ignore the file. Status then prints no `??` for it, and the commit
/// reads it from the disk all the same.
#[test]
fn a_file_taken_out_of_git_and_ignored_is_not_put_back_by_the_commit_itself() {
    let scratch = removed_env("kept-ignored");
    fs::write(scratch.work.join(".gitignore"), ".env\n").unwrap();
    scratch.git(&["add", ".gitignore"]);
    assert!(!scratch.git(&["status", "--porcelain"]).contains("??"));

    refuses(&scratch, scratch.vault(), ".env");
}

/// Beside a new file with the same text, status calls the removal a rename.
#[test]
fn a_removal_that_status_reads_as_a_rename_is_refused_too() {
    let scratch = Scratch::new("kept-rename");
    scratch.commit(".env", SECRET);
    scratch.git(&["rm", "-q", "--cached", ".env"]);
    fs::write(scratch.work.join("example.env"), SECRET).unwrap();
    scratch.git(&["add", "example.env"]);
    assert!(
        scratch
            .git(&["status", "--porcelain"])
            .contains("R  .env -> example.env")
    );

    refuses(&scratch, scratch.vault(), ".env");
}

#[test]
fn only_a_removal_inside_the_committed_folder_holds_its_commit() {
    let scratch = removed_env("kept-outside");
    let docs = scratch.work.join("docs");
    fs::create_dir(&docs).unwrap();
    fs::write(docs.join("한 글.md"), "one").unwrap();
    fs::write(docs.join("gone.md"), "gone").unwrap();
    scratch.git(&["add", "docs"]);
    scratch.git(&["commit", "-qm", "docs", "--", "docs"]);
    let vault = docs.to_string_lossy().into_owned();

    // Removed for good, so there is nothing on disk to put back.
    fs::remove_file(docs.join("gone.md")).unwrap();
    scratch.git(&["rm", "-q", "--cached", "docs/gone.md"]);
    let done = git_snapshot(vault.clone(), None, None, None).unwrap();
    assert!(done.committed);
    assert_eq!(scratch.git(&["ls-files", "docs/gone.md"]), "");
    assert_eq!(
        scratch.git(&["diff", "--cached", "--name-only"]),
        ".env",
        "the removal outside the folder stays staged"
    );

    scratch.git(&["rm", "-q", "--cached", "docs/한 글.md"]);
    refuses(&scratch, vault, "docs/한 글.md");
}

/// A folder of its own Git repository that was taken out of this one: the commit would record it
/// again.
#[test]
fn a_repository_taken_out_of_git_and_kept_is_refused() {
    let scratch = Scratch::new("kept-repository");
    let inner = scratch.work.join("inner");
    scratch.git(&["init", "-q", &inner.to_string_lossy()]);
    let commit = [
        "-c",
        "user.name=t",
        "-c",
        "user.email=t@example.invalid",
        "-c",
        "commit.gpgsign=false",
    ];
    let inner = inner.to_string_lossy();
    let mut args = vec!["-C", &*inner];
    args.extend(commit);
    args.extend(["commit", "-q", "--allow-empty", "-m", "inner"]);
    scratch.git(&args);
    scratch.git(&["add", "inner"]);
    scratch.git(&["commit", "-qm", "inner"]);
    scratch.git(&["rm", "-q", "--cached", "inner"]);

    refuses(&scratch, scratch.vault(), "inner");
}

/// On a disk that tells no upper case from lower, the old name still finds the file, which Git
/// holds under its new name. Git itself refuses to commit such a rename by folder, and that is the
/// answer the person keeps getting.
#[test]
fn a_rename_of_letter_case_is_not_called_a_removal() {
    let scratch = Scratch::new("kept-letter-case");
    scratch.commit("Note.md", "note");
    scratch.git(&["mv", "Note.md", "note.md"]);
    let same_file = scratch.work.join("Note.md").exists();

    let answer = git_snapshot(scratch.vault(), None, None, None).map(|done| done.committed);

    if same_file {
        let refusal = answer.unwrap_err();
        assert!(refusal.starts_with("commit-rejected"), "{refusal}");
    } else {
        assert_eq!(answer, Ok(true));
    }
}

/// A refusal names five files and counts the rest, as the filter's does.
#[test]
fn a_folder_taken_out_of_git_is_named_by_its_first_files() {
    let scratch = Scratch::new("kept-folder");
    fs::create_dir(scratch.work.join("keys")).unwrap();
    for name in ["a", "b", "c", "d", "e", "f", "g"] {
        fs::write(scratch.work.join("keys").join(name), name).unwrap();
    }
    scratch.git(&["add", "keys"]);
    scratch.git(&["commit", "-qm", "keys"]);
    scratch.git(&["rm", "-rq", "--cached", "keys"]);

    refuses(
        &scratch,
        scratch.vault(),
        "keys/a, keys/b, keys/c, keys/d, keys/e, +2",
    );
}
