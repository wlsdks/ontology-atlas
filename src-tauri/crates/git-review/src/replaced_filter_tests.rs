//! Atlas's commands in a repository whose own config names the filter some documents pass through,
//! as a tool that encrypts files in Git leaves it. The stand-in shifts letters (`tr`) and leaves a
//! mark whenever it runs. Atlas never starts it, so it must not write or store such a document
//! either: what it would store is the plain text.

use std::fs;
use std::path::PathBuf;

use serde_json::{Value, json};

use super::document::{RestoreOver, git_document_diff};
use super::repository_changes::repository_changes;
use super::test_support::presses::{git_commit_chosen, git_pull, git_push_only, git_restore_file};
use crate::PageIndexes;
use git_history::commands::git_status;
use shown_changes::test_support::Scratch;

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
        let clean = "filter.shift.clean=tr a-z b-za";
        let scratch = Scratch::made(name, "", |scratch| {
            scratch.commit(".gitattributes", "*.secret.md filter=shift\n");
            scratch.commit("open.md", "open\n");
            fs::write(scratch.work.join("plan.secret.md"), PLAIN).unwrap();
            scratch.git(&["-c", clean, "add", "plan.secret.md"]);
            scratch.git(&["-c", clean, "commit", "-qm", PLAIN]);
        });
        let ran = scratch.work.join(".git").join("filter-ran");
        let mark = ran.to_string_lossy().replace('\\', "/");
        for (part, letters) in [("clean", "a-z b-za"), ("smudge", "b-za a-z")] {
            let program = format!("touch '{mark}'; tr {letters}");
            let name = format!("filter.shift.{part}");
            test_git_settings::set(&scratch.work, &[(&name, &program)]);
        }
        test_git_settings::set(&scratch.work, &[("filter.shift.required", "true")]);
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

    /// Commits `files` as they are shown.
    fn commit(&self, files: &[&str]) -> Result<Value, String> {
        commit(&self.scratch, files)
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

fn commit(scratch: &Scratch, files: &[&str]) -> Result<Value, String> {
    let shown = repository_changes(&scratch.vault(), &PageIndexes::default())?;
    let shown = serde_json::to_value(shown).unwrap();
    let rows = shown["rows"].as_array().unwrap();
    let row = |file: &&str| {
        let row = rows.iter().find(|row| row["path"] == *file);
        row.unwrap_or_else(|| panic!("{file} has no row")).clone()
    };
    let chosen: Vec<Value> = files.iter().map(row).collect();
    let answer = git_commit_chosen(
        scratch.vault(),
        "a step".to_string(),
        None,
        Some("main".to_string()),
        serde_json::from_value(chosen.into()).unwrap(),
    );
    answer.map(|answer| serde_json::to_value(answer).unwrap())
}

/// A commit that holds what was chosen and nothing else.
#[track_caller]
fn assert_made(answer: &Result<Value, String>) {
    let answer = answer.as_ref().expect("an answer");
    assert_eq!(
        (&answer["state"], &answer["alsoHeld"]),
        (&json!("committed"), &json!([])),
        "{answer}"
    );
}

#[test]
fn a_commit_never_stores_the_plain_text_of_a_document_the_repository_filters() {
    type Plant = fn(&Encrypted);
    let edited = |planted: &Encrypted| planted.write("plan.secret.md", "a new secret\n");
    let added = |planted: &Encrypted| planted.write("other.secret.md", "a new secret\n");
    // `git status` says nothing of this one, and a commit stores it all the same.
    let assumed = |planted: &Encrypted| {
        let assume = ["update-index", "--assume-unchanged", "plan.secret.md"];
        planted.scratch.git(&assume);
        planted.write("plan.secret.md", "a new secret\n");
    };
    // The person's own `git add` encrypted it; a commit reads the file again.
    let staged = |planted: &Encrypted| {
        planted.write("plan.secret.md", "a new secret\n");
        planted.scratch.git(&["add", "plan.secret.md"]);
    };
    let cases: [(&str, Plant, &str); 4] = [
        ("edited", edited, "plan.secret.md"),
        ("new", added, "other.secret.md"),
        ("assumed", assumed, "plan.secret.md"),
        ("staged", staged, "plan.secret.md"),
    ];
    for (case, change, document) in cases {
        let planted = Encrypted::new(&format!("filter-commit-{case}"));
        change(&planted);
        planted.write("open.md", "open again\n");
        planted.write("a-new.md", "new\n");
        planted.forget_runs();
        let before = planted.records();
        let answer = planted.commit(&["a-new.md", document, "open.md"]);
        let refused = json!({
            "state": "notAllowed",
            "files": [{ "path": document, "why": "filter" }],
        });
        assert_eq!(answer, Ok(refused), "{case}");
        assert_eq!(planted.records(), before, "{case}");
        // The others go in without it.
        assert_made(&planted.commit(&["a-new.md", "open.md"]));
        assert_eq!(planted.stored("HEAD:open.md"), "open again");
        assert_eq!(planted.stored("HEAD:plan.secret.md"), STORED.trim());
        assert!(
            !planted.ran.exists(),
            "{case}: the repository's program ran"
        );
        assert_eq!(planted.text(document), "a new secret\n");
    }
}

/// Git compares every file as new as its index by content, whatever a commit names. Atlas looks at
/// one Git was told to assume unchanged by itself, and brings no other into that look.
#[test]
fn a_commit_goes_past_every_state_of_a_filtered_document_it_does_not_name() {
    let planted = Encrypted::new("filter-elsewhere");
    fs::create_dir(planted.scratch.work.join("docs")).unwrap();
    planted.scratch.commit("docs/assumed.md", "one\n");
    planted.scratch.commit("docs/note.md", "one\n");
    planted.settle();
    let assume = ["update-index", "--assume-unchanged", "docs/assumed.md"];
    planted.scratch.git(&assume);
    planted.forget_runs();
    let commits = |text: &str| {
        planted.write("docs/note.md", text);
        planted.write(&format!("docs/{text}.md"), text);
        let new = format!("docs/{text}.md");
        assert_made(&planted.commit(&["docs/note.md", &new]));
        assert_eq!(planted.stored("HEAD:docs/note.md"), text);
        assert_eq!(planted.stored("HEAD:plan.secret.md"), STORED.trim());
        assert_eq!(planted.stored(":plan.secret.md"), STORED.trim());
        assert!(
            !planted.ran.exists(),
            "{text}: the repository's program ran"
        );
    };
    planted.touch("plan.secret.md");
    planted.touch("docs/assumed.md");
    commits("touched");
    planted.write("plan.secret.md", &PLAIN.replace("plan", "spot"));
    commits("edited");
    planted.write("plan.secret.md", PLAIN);
    let long_ago = std::time::SystemTime::now() - std::time::Duration::from_secs(600);
    planted.set_time(".git/index", long_ago);
    commits("newer than the index");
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
    let diff = git_history::commands::git_diff(planted.scratch.vault(), None).unwrap();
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
fn a_restore_never_writes_what_the_filter_would_have_decrypted() {
    let planted = Encrypted::new("filter-restore");
    let first = planted.scratch.git(&["rev-parse", "HEAD"]);
    planted
        .scratch
        .commit("plan.secret.md", "a second secret\n");
    planted.settle();
    for (source, text) in [("HEAD", "an edit\n"), (first.as_str(), "an edit\n")] {
        planted.write("plan.secret.md", text);
        let file = planted.scratch.work.join("plan.secret.md");
        let over = RestoreOver::ReadAt(shown_changes::changes::file_time(&file).unwrap());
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
    assert_made(&planted.commit(&["open.md"]));
    assert_eq!(planted.stored("HEAD:open.md"), "open again");
    assert_eq!(planted.stored("HEAD:plan.secret.md"), STORED.trim());

    planted.write("plan.secret.md", "an edit\n");
    planted.write("open.md", "a mistake\n");
    let file = planted.scratch.work.join("open.md");
    let over = RestoreOver::ReadAt(shown_changes::changes::file_time(&file).unwrap());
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

/// The program a hook starts reads the settings of the Git that started the hook.
#[cfg(unix)]
#[test]
fn a_hook_that_stages_everything_cannot_store_the_plain_text_either() {
    let planted = Encrypted::new("filter-hook");
    planted.scratch.hook("pre-commit", "git add -A");
    planted.write("open.md", "open two\n");
    planted.write("plan.secret.md", "an edit\n");
    planted.refuses("plan.secret.md", || planted.commit(&["open.md"]));
    assert_eq!(planted.text("plan.secret.md"), "an edit\n");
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
    let diff = git_history::commands::git_diff(planted.scratch.vault(), None).unwrap();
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
    let documents: Vec<String> = (1..=7).map(|at| format!("{at}.md")).collect();
    let refusal = super::runner::refuse_filtered(&documents).unwrap_err();
    let named = "1.md, 2.md, 3.md, 4.md, 5.md, +2";
    assert_eq!(refusal, format!("{REFUSAL}: {named}"));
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
        assert_made(&commit(&scratch, &["a.md", &format!("{step}.md")]));
        assert_eq!(scratch.git(&["show", "HEAD:a.md"]), step);
        assert_eq!(scratch.git(&["show", "HEAD:brought.ipynb"]), "code");
    }
    assert_eq!(scratch.git(&["status", "--porcelain"]), "");
}

/// A hook of the person's runs in a commit and stages everything again, an edited document too. Git
/// gives a hook the index it works on, and this one drops that first.
#[cfg(unix)]
#[test]
fn a_hook_after_a_commit_stores_no_plain_text_either() {
    let planted = Encrypted::new("filter-hook-after");
    planted
        .scratch
        .hook("post-commit", "unset GIT_INDEX_FILE\ngit add -A");
    planted.settle();
    planted.write("plan.secret.md", "a new secret\n");
    planted.write("open.md", "two\n");
    assert_made(&planted.commit(&["open.md"]));
    assert_eq!(planted.scratch.git(&["show", "HEAD:open.md"]), "two");
    assert_eq!(planted.stored(":plan.secret.md"), STORED.trim());
    assert_eq!(planted.text("plan.secret.md"), "a new secret\n");
}

/// A hook that has Git compare every file, as `pre-commit` does before it starts, meets the edited
/// document too. Git then repeats what it was given for the filter.
#[cfg(unix)]
#[test]
fn a_commit_whose_hook_compares_a_filtered_document_names_it_and_blames_no_hook() {
    let planted = Encrypted::new("filter-hook-compares");
    planted.settle();
    planted.write("plan.secret.md", "a new secret\n");
    planted.write("open.md", "two\n");
    let press = || planted.commit(&["open.md"]);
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
    let refused = press().unwrap();
    assert_eq!(refused["by"], "hook", "{refused}");
    assert_eq!(refused["output"], json!(["a heading is missing"]));
    assert_eq!(planted.scratch.git(&["rev-parse", "HEAD"]), head);
    assert_eq!(planted.text("plan.secret.md"), "a new secret\n");
    assert_eq!(planted.text("open.md"), "two\n");

    planted
        .scratch
        .hook("pre-commit", "git diff --quiet; exit 0");
    assert_made(&press());
    assert_eq!(planted.scratch.git(&["show", "HEAD:open.md"]), "two");
    assert_eq!(planted.stored(":plan.secret.md"), STORED.trim());
}
