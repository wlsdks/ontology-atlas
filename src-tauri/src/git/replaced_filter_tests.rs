//! Atlas's commands in a repository whose own config names the filter some documents pass through,
//! as a tool that encrypts files in Git leaves it. The stand-in shifts letters (`tr`) and leaves a
//! mark whenever it runs. Atlas never starts it, so it must not write or store such a document
//! either: what it would store is the plain text.

use std::fs;
use std::path::PathBuf;

use serde_json::{Value, json};

use super::document::{RestoreOver, git_document_diff, git_restore_file};
use super::remote::git_pull;
use super::snapshot::{git_push_only, git_snapshot};
use super::status::git_status;
use super::test_support::Scratch;

const REFUSAL: &str = "git-repository-filter";
const PLAIN: &str = "the plan is secret\n";
/// `PLAIN` as the stand-in stores it.
const STORED: &str = "uif qmbo jt tfdsfu\n";

struct Encrypted {
    scratch: Scratch,
    ran: PathBuf,
}

impl Encrypted {
    /// `plan.secret.md` is committed through the filter, `open.md` without one.
    fn new(name: &str) -> Self {
        let scratch = Scratch::new(name);
        let ran = scratch.work.join(".git").join("filter-ran");
        let mark = ran.to_string_lossy().replace('\\', "/");
        for (part, letters) in [("clean", "a-z b-za"), ("smudge", "b-za a-z")] {
            let program = format!("touch '{mark}'; tr {letters}");
            scratch.git(&["config", &format!("filter.shift.{part}"), &program]);
        }
        scratch.git(&["config", "filter.shift.required", "true"]);
        scratch.commit(".gitattributes", "*.secret.md filter=shift\n");
        scratch.commit("open.md", "open\n");
        scratch.commit("plan.secret.md", PLAIN);
        let planted = Self { scratch, ran };
        assert_eq!(planted.stored("HEAD:plan.secret.md"), STORED.trim());
        planted.settle();
        planted
    }

    /// Git compares the content of a file written in the second its index was, so every file is
    /// made older than an index the person's own Git then writes.
    fn settle(&self) {
        let earlier = std::time::SystemTime::now() - std::time::Duration::from_secs(60);
        let list = ["-c", "core.quotePath=false", "ls-files"];
        for name in self.scratch.git(&list).lines() {
            self.set_time(name, earlier);
        }
        self.scratch.git(&["update-index", "-q", "--refresh"]);
        self.forget_runs();
    }

    fn set_time(&self, name: &str, time: std::time::SystemTime) {
        fs::File::options()
            .append(true)
            .open(self.scratch.work.join(name))
            .and_then(|file| file.set_modified(time))
            .unwrap();
    }

    fn stored(&self, object: &str) -> String {
        self.scratch.git(&["cat-file", "blob", object])
    }

    fn forget_runs(&self) {
        let _ = fs::remove_file(&self.ran);
    }

    fn write(&self, name: &str, text: &str) {
        fs::write(self.scratch.work.join(name), text).unwrap();
    }

    fn text(&self, name: &str) -> String {
        fs::read_to_string(self.scratch.work.join(name)).unwrap()
    }

    /// Git compares a file's content only when its times differ from those it kept.
    fn touch(&self, name: &str) {
        self.set_time(name, std::time::SystemTime::now());
    }

    /// The commit, every ref and the index, as Git's own files hold them.
    fn records(&self) -> (String, String, Vec<u8>) {
        (
            self.scratch.git(&["rev-parse", "HEAD"]),
            self.scratch.git(&["for-each-ref", "refs/heads"]),
            fs::read(self.scratch.work.join(".git/index")).unwrap(),
        )
    }

    fn snapshot(&self, push: bool) -> Result<Value, String> {
        git_snapshot(self.scratch.vault(), None, Some(push), None)
            .map(|answer| serde_json::to_value(answer).unwrap())
    }

    fn status(&self) -> Value {
        serde_json::to_value(git_status(self.scratch.vault()).unwrap()).unwrap()
    }

    /// `attempt` is refused, names `documents`, runs no filter and changes nothing Git keeps.
    #[track_caller]
    fn refuses<T>(&self, documents: &str, attempt: impl FnOnce() -> Result<T, String>) {
        self.forget_runs();
        let before = self.records();
        let refusal = attempt().err().expect("a refusal");
        assert_eq!(refusal, format!("{REFUSAL}: {documents}"));
        assert!(!self.ran.exists(), "the repository's program ran");
        assert_eq!(self.records(), before);
    }
}

#[test]
fn a_commit_never_stores_the_plain_text_of_a_document_the_repository_filters() {
    let planted = Encrypted::new("filter-commit-edited");
    planted.scratch.add_origin();
    planted.scratch.git(&["push", "-q", "-u", "origin", "main"]);
    planted.write("plan.secret.md", "a new secret\n");
    planted.write("open.md", "open again\n");

    planted.refuses("plan.secret.md", || planted.snapshot(true));

    assert_eq!(planted.text("plan.secret.md"), "a new secret\n");
    assert_eq!(
        planted.scratch.origin_main(),
        Some(planted.scratch.git(&["rev-parse", "HEAD"])),
        "nothing was sent"
    );
}

/// A document taken out of Git and kept on disk, as `git rm --cached` leaves it, is stored again by
/// a commit of its folder, whose name macOS may spell letter by letter.
#[test]
fn a_document_taken_out_of_git_and_kept_on_disk_refuses_the_commit_of_its_folder() {
    let planted = Encrypted::new("filter-commit-kept");
    let decomposed = "\u{1106}\u{116e}\u{11ab}\u{1109}\u{1165}";
    let folder = if cfg!(target_os = "macos") {
        decomposed
    } else {
        "docs"
    };
    fs::create_dir(planted.scratch.work.join(folder)).unwrap();
    let kept = format!("{folder}/plan.secret.md");
    planted.scratch.commit(&kept, PLAIN);
    planted.settle();
    let recorded = planted
        .scratch
        .git(&["-c", "core.quotePath=false", "ls-files", folder]);
    planted.scratch.git(&["rm", "-q", "--cached", &kept]);
    planted.write(".gitignore", "*.secret.md\n");
    planted.write("a-new.md", "new\n");
    let vault = planted.scratch.work.join(folder);

    planted.refuses(&recorded, || planted.snapshot(false));
    planted.write(&format!("{folder}/open.md"), "beside it\n");
    planted.refuses(&recorded, || {
        git_snapshot(vault.to_string_lossy().into_owned(), None, None, None)
    });
}

/// `git status` says nothing of this one, and a commit stores it all the same.
#[test]
fn an_edited_document_git_is_told_to_assume_unchanged_refuses_the_commit() {
    let planted = Encrypted::new("filter-commit-assumed");
    let assume = ["update-index", "--assume-unchanged", "plan.secret.md"];
    planted.scratch.git(&assume);
    planted.write("plan.secret.md", "a new secret\n");
    planted.write("open.md", "open again\n");

    planted.refuses("plan.secret.md", || planted.snapshot(false));
}

/// Atlas looks at a file Git was told to assume unchanged by itself. A document elsewhere that the
/// repository filters is not in that look, touched or edited.
#[test]
fn a_file_assumed_unchanged_brings_no_document_elsewhere_into_the_commit() {
    let planted = Encrypted::new("filter-assumed-elsewhere");
    fs::create_dir(planted.scratch.work.join("docs")).unwrap();
    planted.scratch.commit("docs/.env", "TOKEN=\n");
    planted.settle();
    let assume = ["update-index", "--assume-unchanged", "docs/.env"];
    planted.scratch.git(&assume);
    let commits = |text: &str| {
        planted.write("docs/note.md", text);
        let docs = planted.scratch.work.join("docs");
        git_snapshot(docs.to_string_lossy().into_owned(), None, None, None)
            .map(|done| serde_json::to_value(done).unwrap()["committed"] == true)
    };

    planted.touch("plan.secret.md");
    planted.touch("docs/.env");
    assert_eq!(commits("one\n"), Ok(true));
    planted.write("plan.secret.md", &PLAIN.replace("plan", "spot"));
    assert_eq!(commits("two\n"), Ok(true));
    // As new as the index, so that Git compares its content whenever it writes the index.
    planted.write("plan.secret.md", PLAIN);
    planted.settle();
    planted.scratch.git(&assume);
    let long_ago = std::time::SystemTime::now() - std::time::Duration::from_secs(600);
    planted.set_time(".git/index", long_ago);
    assert_eq!(commits("three\n"), Ok(true));
    // Git takes the mark off a file it commits.
    planted.scratch.git(&assume);
    planted.write("docs/.env", "TOKEN=mine\n");
    assert_eq!(
        commits("four\n"),
        Err("commit-unseen-edits: docs/.env".to_string())
    );
    assert!(!planted.ran.exists(), "the repository's program ran");
}

/// The untracked document beside it is not added either, which a check at the commit alone would
/// come too late for.
#[test]
fn a_new_document_the_repository_filters_is_refused_before_anything_is_added() {
    let planted = Encrypted::new("filter-commit-new");
    planted.write("a-first.md", "new\n");
    planted.write("other.secret.md", "a new secret\n");
    planted.refuses("other.secret.md", || planted.snapshot(false));
    planted.touch("plan.secret.md");
    planted.refuses("other.secret.md, plan.secret.md", || {
        planted.snapshot(false)
    });
}

/// The person's own `git add` encrypted it; a commit of the folder reads the file again.
#[test]
fn a_document_the_person_staged_through_the_filter_is_not_stored_again_without_it() {
    let planted = Encrypted::new("filter-commit-staged");
    planted.write("plan.secret.md", "a new secret\n");
    planted.scratch.git(&["add", "plan.secret.md"]);
    planted.refuses("plan.secret.md", || planted.snapshot(false));
    assert_ne!(planted.stored(":plan.secret.md"), "a new secret");
}

#[test]
fn an_unedited_document_the_repository_filters_is_never_called_changed() {
    let planted = Encrypted::new("filter-status");
    planted.touch("plan.secret.md");
    planted.touch("open.md");
    planted.forget_runs();

    let status = planted.status();
    assert_eq!(status["changedCount"], 0, "{status}");
    assert_eq!(status["uncompared"], json!(["plan.secret.md"]));
    let diff = super::commits::git_diff(planted.scratch.vault(), None).unwrap();
    let diff = serde_json::to_value(diff).unwrap();
    assert_eq!(diff["files"], json!([]), "{diff}");
    assert_eq!(diff["diff"], "", "{diff}");
    let document = |name: &str| {
        let read = git_document_diff(planted.scratch.vault(), name.into(), None, None);
        read.map(|answer| serde_json::to_value(answer).unwrap()["diff"].clone())
    };
    assert_eq!(document("open.md"), Ok(json!("")));
    assert_eq!(
        document("plan.secret.md"),
        Err(format!("{REFUSAL}: plan.secret.md"))
    );
    assert!(!planted.ran.exists(), "the repository's program ran");
}

/// What Git knows without the content still shows: a new, deleted or staged document.
#[test]
fn a_new_deleted_or_staged_document_the_repository_filters_is_still_a_change() {
    let planted = Encrypted::new("filter-status-known");
    planted.write("new.secret.md", "new\n");
    assert_eq!(planted.status()["changedCount"], 1);
    fs::remove_file(planted.scratch.work.join("plan.secret.md")).unwrap();
    assert_eq!(planted.status()["changedCount"], 2);
    planted.scratch.git(&["add", "new.secret.md"]);
    let status = planted.status();
    assert_eq!(status["changedCount"], 2);
    assert_eq!(status["uncompared"], json!([]));
}

#[test]
fn a_restore_or_discard_never_writes_what_the_filter_would_have_decrypted() {
    let planted = Encrypted::new("filter-restore");
    let first = planted.scratch.git(&["rev-parse", "HEAD"]);
    planted
        .scratch
        .commit("plan.secret.md", "a second secret\n");
    planted.settle();
    for (source, text) in [("HEAD", "an edit\n"), (first.as_str(), "an edit\n")] {
        planted.write("plan.secret.md", text);
        let file = planted.scratch.work.join("plan.secret.md");
        let over = RestoreOver::ReadAt(super::changes::file_time(&file).unwrap());
        planted.refuses("plan.secret.md", || {
            let name = "plan.secret.md".to_string();
            git_restore_file(planted.scratch.vault(), name, source.into(), over)
        });
        assert_eq!(planted.text("plan.secret.md"), text);
    }
}

/// A tool that only strips what is stored writes files as Git does without it, so nothing stops the
/// write itself. The page shows such a document without a change, because Atlas cannot tell.
#[test]
fn a_restore_never_takes_an_uncompared_document_for_an_unchanged_one() {
    let planted = Encrypted::new("filter-restore-uncompared");
    let first = planted.scratch.git(&["rev-parse", "HEAD"]);
    planted
        .scratch
        .git(&["config", "filter.shift.smudge", "cat"]);
    planted.write("plan.secret.md", "an edit\n");
    planted.refuses("plan.secret.md", || {
        git_restore_file(
            planted.scratch.vault(),
            "plan.secret.md".into(),
            first,
            RestoreOver::Unchanged,
        )
    });
    assert_eq!(planted.text("plan.secret.md"), "an edit\n");
}

#[test]
fn a_document_without_a_filter_commits_and_restores_beside_an_unedited_one() {
    let planted = Encrypted::new("filter-beside");
    planted.write("open.md", "open again\n");
    assert_eq!(planted.snapshot(false).unwrap()["committed"], true);
    assert_eq!(planted.stored("HEAD:open.md"), "open again");
    assert_eq!(planted.stored("HEAD:plan.secret.md"), STORED.trim());

    planted.write("plan.secret.md", "an edit\n");
    planted.write("open.md", "a mistake\n");
    let file = planted.scratch.work.join("open.md");
    let over = RestoreOver::ReadAt(super::changes::file_time(&file).unwrap());
    git_restore_file(
        planted.scratch.vault(),
        "open.md".into(),
        "HEAD".into(),
        over,
    )
    .unwrap();
    assert_eq!(planted.text("open.md"), "open again\n");
    assert_eq!(planted.text("plan.secret.md"), "an edit\n");
}

/// A vault inside a repository that keeps an edited encrypted file elsewhere.
#[test]
fn a_filtered_file_outside_the_folder_does_not_hold_the_folders_commit() {
    let planted = Encrypted::new("filter-outside");
    fs::create_dir_all(planted.scratch.work.join("docs")).unwrap();
    planted.scratch.commit("docs/note.md", "note\n");
    planted.settle();
    planted.write("docs/note.md", "note two\n");
    planted.write("plan.secret.md", "an edit\n");
    let vault = planted.scratch.work.join("docs");
    let vault = vault.to_string_lossy().into_owned();
    let answer = git_snapshot(vault, None, None, None).unwrap();
    assert_eq!(serde_json::to_value(answer).unwrap()["committed"], true);
    assert_eq!(planted.stored("HEAD:docs/note.md"), "note two");
    assert_eq!(planted.stored("HEAD:plan.secret.md"), STORED.trim());
}

/// The program a hook starts reads the settings of the Git that started the hook.
#[cfg(unix)]
#[test]
fn a_hook_that_stages_everything_cannot_store_the_plain_text_either() {
    let planted = Encrypted::new("filter-hook");
    fs::create_dir_all(planted.scratch.work.join("docs")).unwrap();
    planted.scratch.commit("docs/note.md", "note\n");
    planted.settle();
    planted.scratch.hook("pre-commit", "git add -A");
    planted.write("docs/note.md", "note two\n");
    planted.write("plan.secret.md", "an edit\n");
    let vault = planted.scratch.work.join("docs");
    let head = planted.scratch.git(&["rev-parse", "HEAD"]);
    let refused = git_snapshot(vault.to_string_lossy().into_owned(), None, None, None);
    assert!(refused.is_err());
    assert_eq!(planted.scratch.git(&["rev-parse", "HEAD"]), head);
}

/// Another computer changes the document and pushes it encrypted.
fn changed_elsewhere(planted: &Encrypted, files: &[(&str, &str)]) {
    planted.scratch.add_origin();
    planted.scratch.git(&["push", "-q", "-u", "origin", "main"]);
    planted.scratch.git(&["switch", "-q", "-c", "elsewhere"]);
    for (name, text) in files {
        planted.scratch.commit(name, text);
    }
    planted
        .scratch
        .git(&["push", "-q", "origin", "elsewhere:main"]);
    planted.scratch.git(&["switch", "-q", "main"]);
    planted.scratch.git(&["branch", "-qD", "elsewhere"]);
    let origin = planted.scratch.git(&["rev-parse", "HEAD"]);
    planted
        .scratch
        .git(&["update-ref", "refs/remotes/origin/main", &origin]);
    planted.settle();
}

#[test]
fn a_pull_never_writes_the_stored_form_of_a_filtered_document() {
    let planted = Encrypted::new("filter-pull");
    changed_elsewhere(
        &planted,
        &[
            ("open.md", "open two\n"),
            ("plan.secret.md", "secret two\n"),
        ],
    );
    planted.refuses("plan.secret.md", || git_pull(planted.scratch.vault()));
    assert_eq!(planted.text("plan.secret.md"), PLAIN);
    assert_eq!(planted.text("open.md"), "open\n", "no half of the pull");
}

/// The attributes that count are those the pull brings, not only those it finds.
#[test]
fn a_pull_that_brings_the_attribute_with_the_document_is_refused() {
    let planted = Encrypted::new("filter-pull-attribute");
    changed_elsewhere(
        &planted,
        &[
            (
                ".gitattributes",
                "*.secret.md filter=shift\nkey.md filter=shift\n",
            ),
            ("key.md", "a key\n"),
        ],
    );
    planted.refuses("key.md", || git_pull(planted.scratch.vault()));
    assert!(!planted.scratch.work.join("key.md").exists());
}

/// The commit's parents, itself among them.
fn line_of(planted: &Encrypted) -> usize {
    let line = planted
        .scratch
        .git(&["rev-list", "--parents", "-n", "1", "HEAD"]);
    line.split_whitespace().count()
}

#[test]
fn a_pull_that_brings_only_other_documents_merges_as_before() {
    let planted = Encrypted::new("filter-pull-other");
    changed_elsewhere(&planted, &[("open.md", "open two\n")]);
    planted.scratch.commit("mine.md", "mine\n");
    planted.settle();
    git_pull(planted.scratch.vault()).expect("the pull merges");
    assert_eq!(planted.text("open.md"), "open two\n");
    assert_eq!(planted.text("plan.secret.md"), PLAIN);
    assert_eq!(line_of(&planted), 3, "a merge");
    assert!(!planted.ran.exists(), "the repository's program ran");
}

#[test]
fn a_pull_beside_an_unsaved_edit_of_a_filtered_document_only_moves_forward() {
    let planted = Encrypted::new("filter-pull-edited");
    changed_elsewhere(&planted, &[("open.md", "open two\n")]);
    planted.write("plan.secret.md", "an edit\n");
    git_pull(planted.scratch.vault()).expect("the pull moves forward");
    assert_eq!(planted.text("open.md"), "open two\n");
    assert_eq!(planted.text("plan.secret.md"), "an edit\n");
    assert_eq!(line_of(&planted), 2, "no merge");
    assert!(!planted.ran.exists(), "the repository's program ran");
}

/// Before a merge Git keeps unsaved edits in a commit of its own, which would hold this one plain.
#[test]
fn a_pull_that_would_keep_an_unsaved_edit_unfiltered_is_refused_and_stores_nothing() {
    let planted = Encrypted::new("filter-pull-stash");
    changed_elsewhere(&planted, &[("open.md", "open two\n")]);
    planted.scratch.commit("mine.md", "mine\n");
    planted.settle();
    planted.write("plan.secret.md", "an edit\n");
    planted.refuses("plan.secret.md", || git_pull(planted.scratch.vault()));
    assert_eq!(planted.text("plan.secret.md"), "an edit\n");
    let plain = planted
        .scratch
        .git(&["hash-object", "--no-filters", "plan.secret.md"]);
    let objects = planted.scratch.git(&[
        "cat-file",
        "--batch-all-objects",
        "--batch-check=%(objectname)",
    ]);
    assert!(!objects.contains(&plain), "the edit is in no object");
}

/// The look at files assumed unchanged comes first, and has nothing to say of the document.
#[test]
fn a_pull_beside_a_file_assumed_unchanged_says_what_stops_it() {
    let planted = Encrypted::new("filter-pull-assumed");
    changed_elsewhere(&planted, &[("open.md", "open two\n")]);
    planted.scratch.commit(".env", "TOKEN=\n");
    planted.settle();
    let assume = ["update-index", "--assume-unchanged", ".env"];
    planted.scratch.git(&assume);
    // Of the same size, so that Git compares the content.
    planted.write("plan.secret.md", &PLAIN.replace("plan", "spot"));
    planted.refuses("plan.secret.md", || git_pull(planted.scratch.vault()));

    planted.write("plan.secret.md", PLAIN);
    planted.settle();
    git_pull(planted.scratch.vault()).expect("the pull merges");
    assert_eq!(planted.text("open.md"), "open two\n");
    assert_eq!(line_of(&planted), 3, "a merge");
}

/// Git merges no two histories without a common commit, and the look at the files in the way comes
/// before the one at the filter, so its reason is the one shown.
#[test]
fn a_pull_of_an_unrelated_history_says_so_and_changes_nothing() {
    let planted = Encrypted::new("filter-pull-unforeseen");
    planted.scratch.add_origin();
    planted.scratch.git(&["push", "-q", "-u", "origin", "main"]);
    let tree = planted.scratch.git(&["rev-parse", "HEAD^{tree}"]);
    let other = planted.scratch.git(&["commit-tree", &tree, "-m", "other"]);
    let there = format!("+{other}:refs/heads/main");
    planted.scratch.git(&["push", "-q", "origin", &there]);
    let before = planted.records();
    let refusal = git_pull(planted.scratch.vault()).unwrap_err();
    assert!(refusal.contains("unrelated histories"), "{refusal}");
    assert_eq!(planted.records(), before);
}

/// Their names are longer together than one run may be given on Windows.
#[test]
fn a_patch_beside_a_filtered_document_holds_every_other_document_once() {
    let planted = Encrypted::new("filter-patch-many");
    let long = "n".repeat(180);
    let names: Vec<String> = (0..200).map(|at| format!("{long}-{at:03}.md")).collect();
    for name in &names {
        planted.write(name, "one\n");
    }
    planted.scratch.git(&["add", "."]);
    planted.scratch.git(&["commit", "-qm", "many"]);
    planted.settle();
    for name in &names {
        planted.write(name, "two words\n");
    }
    planted.write("plan.secret.md", "an edit that is longer\n");
    let diff = super::commits::git_diff(planted.scratch.vault(), None).unwrap();
    let diff = serde_json::to_value(diff).unwrap();
    let patch = diff["diff"].as_str().unwrap();
    for name in &names {
        assert_eq!(patch.matches(&format!("+++ b/{name}\n")).count(), 1);
    }
    assert!(!patch.contains("plan.secret.md"));
}

/// Only what is committed is sent, so a document Atlas cannot compare holds no push.
#[test]
fn a_push_of_recorded_steps_goes_beside_an_uncompared_document() {
    let planted = Encrypted::new("filter-push");
    planted.scratch.add_origin();
    planted.scratch.git(&["push", "-q", "-u", "origin", "main"]);
    planted.scratch.commit("open.md", "open two\n");
    planted.settle();
    planted.touch("plan.secret.md");
    let head = planted.scratch.git(&["rev-parse", "HEAD"]);
    let upstream = Some("origin/main".to_string());
    let vault = planted.scratch.vault();
    git_push_only(vault, "main".into(), head.clone(), upstream, false).expect("the push goes");
    assert_eq!(planted.scratch.origin_main(), Some(head));
}

#[test]
fn a_long_list_of_refused_documents_is_counted_past_the_first() {
    let planted = Encrypted::new("filter-many");
    for at in 1..=7 {
        planted.write(&format!("{at}.secret.md"), "new\n");
    }
    let first = (1..=5).map(|at| format!("{at}.secret.md"));
    let named = first.chain(["+2".to_string()]).collect::<Vec<_>>();
    planted.refuses(&named.join(", "), || planted.snapshot(false));
}

/// A tool that takes the output out of a notebook as it is stored: `nbstripout` leaves such a
/// filter, whose other end is `cat`.
fn strips_notebooks(scratch: &Scratch) {
    scratch.git(&["config", "filter.strip.clean", "sed /output/d"]);
    scratch.git(&["config", "filter.strip.smudge", "cat"]);
}

/// Git reads a file again on every run when it is not older than the index, as the files a pull
/// just wrote are. A time ahead of any index holds that state for every run of a press.
fn keep_as_new_as_the_index(scratch: &Scratch, name: &str) {
    let ahead = std::time::SystemTime::now() + std::time::Duration::from_secs(3600);
    let file = fs::File::options()
        .append(true)
        .open(scratch.work.join(name))
        .unwrap();
    file.set_modified(ahead).unwrap();
    scratch.git(&["update-index", "-q", "--refresh"]);
}

/// The notebook came with Atlas's own Pull and nobody touched it.
#[test]
fn a_commit_goes_past_an_unedited_notebook_a_pull_just_brought() {
    let scratch = Scratch::new("filter-notebook");
    scratch.commit(".gitattributes", "*.ipynb filter=strip\n");
    scratch.commit("a.md", "one\n");
    scratch.add_origin();
    scratch.git(&["push", "-q", "-u", "origin", "main"]);
    scratch.commit("brought.ipynb", "code\n");
    scratch.git(&["push", "-q"]);
    scratch.git(&["reset", "-q", "--keep", "HEAD~1"]);
    strips_notebooks(&scratch);
    git_pull(scratch.vault()).expect("the pull brings the notebook");
    for step in ["two", "three", "four"] {
        keep_as_new_as_the_index(&scratch, "brought.ipynb");
        fs::write(scratch.work.join("a.md"), step).unwrap();
        fs::write(scratch.work.join(format!("{step}.md")), step).unwrap();
        let answer = git_snapshot(scratch.vault(), None, None, None).expect("the commit goes on");
        assert_eq!(serde_json::to_value(answer).unwrap()["committed"], true);
        assert_eq!(scratch.git(&["show", "HEAD:a.md"]), step);
        assert_eq!(scratch.git(&["show", "HEAD:brought.ipynb"]), "code");
    }
    assert_eq!(scratch.git(&["status", "--porcelain"]), "");
}

/// The encrypted document lies outside the folder Atlas opened. It was just checked out, so Git
/// reads it again on the way, and only its filter could say that nobody touched it.
#[test]
fn a_commit_of_a_folder_goes_past_a_filtered_document_outside_it() {
    let planted = Encrypted::new("filter-outside-new");
    fs::create_dir(planted.scratch.work.join("docs")).unwrap();
    planted.scratch.commit("docs/a.md", "one\n");
    let vault = planted.scratch.work.join("docs");
    let vault = vault.to_string_lossy();
    let stored = planted.stored("HEAD:plan.secret.md");
    for step in ["two", "three", "four"] {
        keep_as_new_as_the_index(&planted.scratch, "plan.secret.md");
        planted.forget_runs();
        planted.write("docs/a.md", step);
        planted.write(&format!("docs/{step}.md"), step);
        git_snapshot(vault.to_string(), None, None, None).expect("the commit goes on");
        assert!(!planted.ran.exists(), "the repository's program ran");
        assert_eq!(planted.scratch.git(&["show", "HEAD:docs/a.md"]), step);
        assert_eq!(planted.stored("HEAD:plan.secret.md"), stored);
        assert_eq!(planted.stored(":plan.secret.md"), stored);
    }
    assert_eq!(planted.scratch.git(&["status", "--porcelain"]), "");
}

/// A hook of the person's runs in a commit and stages everything again, an edited document outside
/// the folder too. Git gives a hook the index it works on, and this one drops that first.
#[cfg(unix)]
#[test]
fn a_hook_of_a_commit_stores_no_plain_text_either() {
    let planted = Encrypted::new("filter-hook");
    fs::create_dir(planted.scratch.work.join("docs")).unwrap();
    planted.scratch.commit("docs/a.md", "one\n");
    planted
        .scratch
        .hook("post-commit", "unset GIT_INDEX_FILE\ngit add -A");
    planted.settle();
    planted.write("plan.secret.md", "a new secret\n");
    planted.write("docs/a.md", "two\n");
    let vault = planted.scratch.work.join("docs");
    git_snapshot(vault.to_string_lossy().into_owned(), None, None, None).expect("the commit");
    assert_eq!(planted.scratch.git(&["show", "HEAD:docs/a.md"]), "two");
    assert_eq!(planted.stored(":plan.secret.md"), STORED.trim());
    assert_eq!(planted.text("plan.secret.md"), "a new secret\n");
}

/// A hook that has Git compare every file, as `pre-commit` does before it starts, meets the edited
/// document outside the folder too. Git then repeats what it was given for the filter.
#[cfg(unix)]
#[test]
fn a_commit_whose_hook_compares_a_filtered_document_names_it_and_blames_no_hook() {
    let planted = Encrypted::new("filter-hook-compares");
    fs::create_dir(planted.scratch.work.join("docs")).unwrap();
    planted.scratch.commit("docs/a.md", "one\n");
    planted.settle();
    planted.write("plan.secret.md", "a new secret\n");
    planted.write("docs/a.md", "two\n");
    let vault = planted.scratch.work.join("docs");
    let press = || git_snapshot(vault.to_string_lossy().into_owned(), None, None, None);
    let head = planted.scratch.git(&["rev-parse", "HEAD"]);
    for hook in [
        "git diff --exit-code >/dev/null || exit 1",
        // A report of its own, with Git's words set in.
        "said=$(git diff 2>&1 >/dev/null) || { echo Failed; echo \"$said\" | sed 's/^/    /'; exit 1; }",
    ] {
        planted.scratch.hook("pre-commit", hook);
        let refused = press().err();
        let expected = format!("{REFUSAL}: plan.secret.md");
        assert_eq!(refused.as_deref(), Some(expected.as_str()), "{hook}");
    }
    // What stops this one is the hook's own word.
    let hook = "git diff 2>&1 >/dev/null | head -n 1\necho a heading is missing\nexit 1";
    planted.scratch.hook("pre-commit", hook);
    let refused = press().err().unwrap();
    assert!(refused.ends_with(": a heading is missing"), "{refused}");
    assert_eq!(planted.scratch.git(&["rev-parse", "HEAD"]), head);
    assert_eq!(planted.text("plan.secret.md"), "a new secret\n");
    assert_eq!(planted.text("docs/a.md"), "two\n");

    planted
        .scratch
        .hook("pre-commit", "git diff --quiet; exit 0");
    press().expect("the commit");
    assert_eq!(planted.scratch.git(&["show", "HEAD:docs/a.md"]), "two");
    assert_eq!(planted.stored(":plan.secret.md"), STORED.trim());
}
