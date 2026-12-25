use super::*;
use shown_changes::test_support::Scratch;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

/// An empty result here would draw every step as outside the concepts, silently.
#[test]
fn history_change_entry_reads_status_code_and_path() {
    let repo = PathBuf::from("/repo");
    let vault = PathBuf::from("/repo/docs");
    let entry = |code: &str, path: &str| {
        history_change_entry(code, path, &repo, &vault, &mut HashMap::new()).unwrap()
    };
    let added = entry("A", "docs/elements/foo.md");
    assert_eq!(added.status, "added");
    assert_eq!(added.path, "docs/elements/foo.md");
    assert_eq!(added.slug, "elements/foo");
    assert_eq!(added.kind, None);

    assert_eq!(entry("D", "docs/gone.md").status, "deleted");
    assert_eq!(entry("M", "docs/x.md").status, "modified");
    assert_eq!(entry("R100", "docs/y.md").status, "renamed");
}

#[test]
fn history_change_entry_rejects_an_empty_status_or_path() {
    let repo = PathBuf::from("/repo");
    let vault = PathBuf::from("/repo/docs");
    assert!(history_change_entry("", "docs/x.md", &repo, &vault, &mut HashMap::new()).is_none());
    assert!(history_change_entry("M", "", &repo, &vault, &mut HashMap::new()).is_none());
}

/// Fields go by count, so an empty subject stays a field and the next record is not shifted.
#[test]
fn log_records_reads_fields_by_count_and_entries_by_pair() {
    let first = "a".repeat(40);
    let second = "b".repeat(40);
    let out = format!(
        "\0{first}\0aaaaaaa\0\0now\0iso\0p\0Mina\0one\n\ntwo\0\nA\0docs/a.md\0M\0docs/b c.md\0\0{second}\0bbbbbbb\0subject\0now\0iso\0p q\0Jun\0\0"
    );
    let records = log_records(&out, HISTORY_FIELDS);
    assert_eq!(records.len(), 2);
    assert_eq!(
        records[0].fields,
        vec![
            first.as_str(),
            "aaaaaaa",
            "",
            "now",
            "iso",
            "p",
            "Mina",
            "one\n\ntwo"
        ]
    );
    assert_eq!(
        records[0].entries,
        vec![("A", "docs/a.md"), ("M", "docs/b c.md")]
    );
    assert_eq!(records[1].fields[0], second);
    assert_eq!(records[1].fields[5], "p q");
    assert!(records[1].entries.is_empty());
}

#[test]
fn history_rows_of_one_path_reuse_the_first_read() {
    let dir_temp = tempfile::tempdir().expect("a temporary folder");
    let dir = dir_temp.path().join("atlas-git-rows");
    let _ = fs::create_dir_all(dir.join("docs"));
    fs::write(dir.join("docs/a.md"), "---\nkind: capability\n---\n").unwrap();
    let vault = dir.join("docs");
    let mut kinds = HashMap::new();
    let first = history_change_entry("M", "docs/a.md", &dir, &vault, &mut kinds).unwrap();
    fs::write(dir.join("docs/a.md"), "---\nkind: element\n---\n").unwrap();
    let second = history_change_entry("A", "docs/a.md", &dir, &vault, &mut kinds).unwrap();
    assert_eq!(first.kind.as_deref(), Some("capability"));
    assert_eq!(
        second.kind, first.kind,
        "the second row must not open the file again"
    );
}

#[test]
fn the_file_list_alone_carries_no_patch() {
    let scratch = Scratch::new("diff-list");
    fs::write(scratch.work.join("one.md"), "changed\n").unwrap();

    let list = git_diff(scratch.vault(), Some(false)).unwrap();
    assert_eq!(list.files.len(), 1);
    assert!(list.diff.is_empty());

    let full = git_diff(scratch.vault(), None).unwrap();
    assert!(full.diff.contains("+changed"));
}

/// The panel's predicted subject and counts come from the reply that carries the list, so the
/// three can never describe two different reads.
#[test]
fn the_diff_reply_carries_the_summary_and_counts_of_its_own_files() {
    let scratch = Scratch::new("diff-summary");
    fs::write(scratch.work.join("one.md"), "changed\n").unwrap();
    fs::write(
        scratch.work.join("two.md"),
        "---\nslug: concepts/two\n---\n",
    )
    .unwrap();

    let reply = git_diff(scratch.vault(), Some(false)).unwrap();
    assert_eq!(reply.summary, format_snapshot_summary(&reply.files));
    assert_eq!(
        reply.summary,
        "ontology snapshot: +1 concept, ~1 updated (one, concepts/two)"
    );
    assert_eq!(
        reply.counts,
        SnapshotCounts {
            added: 1,
            modified: 1,
            deleted: 0,
            renamed: 0,
            total: 2,
        }
    );
}

#[test]
fn a_tree_diff_past_the_cap_is_dropped_whole_and_says_so() {
    let small = diff_result(Vec::new(), "+small\n".to_string(), BTreeSet::new());
    assert_eq!((small.diff.as_str(), small.too_large), ("+small\n", false));
    let huge = diff_result(
        Vec::new(),
        "+line\n".repeat(MAX_TREE_DIFF_BYTES / 6 + 1),
        BTreeSet::new(),
    );
    assert_eq!((huge.diff.as_str(), huge.too_large), ("", true));
}

/// A merge lists the files it brought onto the first-parent line, the same change its diff
/// shows, so selecting one never reads "0 concepts, 0 files". A clean merge's default combined
/// diff is empty, so the list must not rely on it.
#[test]
fn a_merge_lists_and_diffs_what_it_brought_in() {
    let scratch = Scratch::new("merge-first-parent");
    let (vault, merge_hash) = scratch.merged_side_branch();
    let combined = scratch.git(&["show", "--format=", &merge_hash, "--", "docs"]);
    assert_eq!(
        combined, "",
        "the premise: a clean merge's combined diff is empty"
    );

    let history = git_history(vault.clone(), Some(10), None).unwrap();
    let merge = &history[0];
    assert_eq!(merge.hash, merge_hash);
    assert!(merge.is_merge);
    let paths: Vec<&str> = merge.files.iter().map(|file| file.path.as_str()).collect();
    assert_eq!(paths, vec!["docs/two.md"]);
    assert_eq!(merge.files[0].status, "added");
    assert_eq!(merge.files[0].slug, "two");

    let diff = git_commit_diff(vault, merge.hash.clone()).unwrap();
    assert!(diff.diff.contains("+two"), "{}", diff.diff);
    let reply = serde_json::to_value(&diff).unwrap();
    let fields: Vec<&String> = reply.as_object().unwrap().keys().collect();
    assert_eq!(
        fields,
        ["diff", "tooLarge", "withheld"],
        "only what the commit's patch says, no counts of an empty list"
    );
}

/// Reading merges against their first parent must not change which commits are listed: in the
/// list's own walk it turns off git's history simplification, which adds every merge in the
/// vault's history, those that brought it nothing included.
#[test]
fn reading_merges_lists_the_same_commits() {
    let scratch = Scratch::new("merge-same-list");
    let (vault, _) = scratch.merged_side_branch();

    let history = git_history(vault, Some(10), None).unwrap();
    let subjects: Vec<&str> = history
        .iter()
        .map(|commit| commit.subject.as_str())
        .collect();
    assert_eq!(subjects, vec!["Merge side", "three", "two", "base"]);
    let merges = history.iter().filter(|commit| commit.is_merge).count();
    assert_eq!(merges, 1);
    let paths_of = |subject: &str| -> Vec<&str> {
        let commit = history
            .iter()
            .find(|commit| commit.subject == subject)
            .unwrap();
        commit.files.iter().map(|file| file.path.as_str()).collect()
    };
    assert_eq!(paths_of("two"), vec!["docs/two.md"]);
    assert_eq!(paths_of("three"), vec!["docs/three.md"]);
}

/// A single document's history reads a merge's change to that document the same way.
#[test]
fn a_document_history_lists_what_a_merge_brought_to_it() {
    let scratch = Scratch::new("merge-document");
    let vault = scratch.work.join("docs");
    fs::create_dir_all(&vault).unwrap();
    scratch.commit("docs/shared.md", "a\nb\nc\n");
    scratch.git(&["switch", "-q", "-c", "side"]);
    fs::write(vault.join("shared.md"), "a\nb\nside\n").unwrap();
    scratch.git(&["commit", "-qam", "side edit"]);
    scratch.git(&["switch", "-q", "main"]);
    fs::write(vault.join("shared.md"), "main\nb\nc\n").unwrap();
    scratch.git(&["commit", "-qam", "main edit"]);
    scratch.git(&["merge", "-q", "--no-ff", "-m", "Merge side", "side"]);

    let vault = vault.to_string_lossy().into_owned();
    let history = git_history(vault, Some(10), Some("docs/shared.md".into())).unwrap();
    let merge = &history[0];
    assert!(merge.is_merge);
    let paths: Vec<&str> = merge.files.iter().map(|file| file.path.as_str()).collect();
    assert_eq!(paths, vec!["docs/shared.md"]);
}

/// A subject is the person's text: its control characters must not part records, and no part of
/// it may reach the merge read's argv, where `--output=<path>` would write a file.
#[test]
fn planted_subject_never_reaches_argv() {
    let scratch = Scratch::new("planted-subject");
    let marker_temp = tempfile::tempdir().expect("a temporary folder");
    let marker = marker_temp.path().join("planted-write");
    let _ = fs::remove_file(&marker);
    let subject = format!(
        "innocent\x1eX\x1f--pretty=format:echo planted\x1fs\x1fr\x1fi\x1fa b\x1eZ\x1f-s\x1fs\x1fr\x1fi\x1fa b\x1eY\x1f--output={}\x1fs\x1fr\x1fi\x1fa b",
        marker.display()
    );
    fs::write(scratch.work.join("two.md"), "two").unwrap();
    scratch.git(&["add", "two.md"]);
    scratch.git(&["commit", "-qm", &subject]);

    let history = git_history(scratch.vault(), Some(10), None).unwrap();
    let written = fs::read_to_string(&marker).ok();
    let _ = fs::remove_file(&marker);
    assert!(written.is_none(), "git wrote {marker:?}: {written:?}");
    // The subject is one row, read whole, and forges no merge.
    assert_eq!(history.len(), 2);
    assert_eq!(history[0].subject, subject);
    assert!(history.iter().all(|commit| !commit.is_merge));
}

fn paths_and_statuses(commit: &GitCommitInfo) -> Vec<(&str, &str)> {
    commit
        .files
        .iter()
        .map(|file| (file.path.as_str(), file.status.as_str()))
        .collect()
}

/// A vault in `docs/` with one committed document.
fn docs_vault(scratch: &Scratch) -> String {
    fs::create_dir_all(scratch.work.join("docs")).unwrap();
    scratch.commit("docs/base.md", "base");
    scratch.work.join("docs").to_string_lossy().into_owned()
}

/// A move on the side branch reads as the old path deleted and the new one added, the shape
/// every other step's list has; a rename entry would carry two paths.
#[test]
fn a_merge_lists_a_moved_document_as_deleted_and_added() {
    let scratch = Scratch::new("merge-move");
    let vault = docs_vault(&scratch);
    scratch.git(&["switch", "-q", "-c", "side"]);
    scratch.git(&["mv", "docs/base.md", "docs/moved.md"]);
    scratch.git(&["commit", "-qm", "move"]);
    scratch.git(&["switch", "-q", "main"]);
    scratch.commit("docs/three.md", "three");
    scratch.git(&["merge", "-q", "--no-ff", "-m", "Merge side", "side"]);

    let history = git_history(vault, Some(10), None).unwrap();
    assert!(history[0].is_merge);
    assert_eq!(
        paths_and_statuses(&history[0]),
        vec![("docs/base.md", "deleted"), ("docs/moved.md", "added")]
    );
}

fn merge_committed_at(work: &Path, branch: &str, message: &str, date: &str) {
    let out = Command::new("git")
        .args(["merge", "-q", "--no-ff", "-m", message, branch])
        .env("GIT_COMMITTER_DATE", date)
        .current_dir(work)
        .output()
        .unwrap();
    assert!(
        out.status.success(),
        "{}",
        String::from_utf8_lossy(&out.stderr)
    );
}

/// Each merge keeps its own files. The later merge carries the older committer date (a clock
/// that ran behind), so the merge read, sorted by date, answers in the other order from the list.
#[test]
fn two_merges_each_list_their_own_files() {
    let scratch = Scratch::new("merge-two");
    let vault = docs_vault(&scratch);
    for (branch, main_file, date) in [
        ("first", "docs/m1.md", "2030-01-01T00:00:00Z"),
        ("second", "docs/m2.md", "2029-01-01T00:00:00Z"),
    ] {
        scratch.git(&["switch", "-q", "-c", branch]);
        scratch.commit(&format!("docs/{branch}.md"), branch);
        scratch.git(&["switch", "-q", "main"]);
        scratch.commit(main_file, main_file);
        merge_committed_at(&scratch.work, branch, &format!("Merge {branch}"), date);
    }

    let history = git_history(vault, Some(20), None).unwrap();
    let merge = |subject: &str| {
        history
            .iter()
            .find(|commit| commit.subject == subject)
            .unwrap()
    };
    assert_eq!(history[0].subject, "Merge second");
    assert_eq!(
        paths_and_statuses(merge("Merge second")),
        vec![("docs/second.md", "added")]
    );
    assert_eq!(
        paths_and_statuses(merge("Merge first")),
        vec![("docs/first.md", "added")]
    );
}

/// A Hangul name with a space reads as written; git's default quoting would turn it into octal
/// escapes inside quotes, which no reader of the list unquotes.
#[test]
fn a_hangul_document_name_reads_as_written() {
    let scratch = Scratch::new("merge-hangul");
    let vault = docs_vault(&scratch);
    scratch.git(&["switch", "-q", "-c", "side"]);
    scratch.commit("docs/한글 이름.md", "hangul");
    scratch.git(&["switch", "-q", "main"]);
    scratch.commit("docs/three.md", "three");
    scratch.git(&["merge", "-q", "--no-ff", "-m", "Merge side", "side"]);

    let history = git_history(vault, Some(10), None).unwrap();
    let expected = vec![("docs/한글 이름.md", "added")];
    assert!(history[0].is_merge);
    assert_eq!(paths_and_statuses(&history[0]), expected);
    let side = history
        .iter()
        .find(|commit| commit.subject == "hangul")
        .unwrap();
    assert_eq!(paths_and_statuses(side), expected);
}

#[test]
fn the_merge_read_refuses_an_option_shaped_hash() {
    let scratch = Scratch::new("option-hash");
    let marker_temp = tempfile::tempdir().expect("a temporary folder");
    let marker = marker_temp.path().join("option-hash");
    let _ = fs::remove_file(&marker);
    let output = format!("--output={}", marker.display());
    let root = scratch.work;
    let mut kinds = HashMap::new();
    let found = merge_files(&root, &root, ".", &[output.as_str()], &mut kinds);
    assert!(found.is_empty());
    assert!(
        fs::read_to_string(&marker).is_err(),
        "the merge read wrote the marker"
    );
}

/// The reason stays whole, blank lines and all; the trailers are read, not shown, and no address
/// leaves with a name.
#[test]
fn a_history_row_carries_the_reason_and_who_wrote_it() {
    let scratch = Scratch::new("history-body");
    let vault = docs_vault(&scratch);
    let body = "The card came first.\n\nNot-tested: refunds abroad\n\nFixes: #12";
    let message = format!(
        "Pay by card\n\n{body}\n\nCo-Authored-By: Claude Opus <noreply@example.invalid>\nco-authored-by: 김민아 <mina@example.invalid>\nCo-authored-by: atlas test <test@example.invalid>\nCo-authored-by: <only@example.invalid>\nSigned-off-by: Jun <jun@example.invalid>\nClaude-Session: https://example.invalid/s"
    );
    fs::write(scratch.work.join("docs/base.md"), "base by card").unwrap();
    scratch.git(&["commit", "-qam", &message]);

    let rows = git_history(vault, Some(10), None).unwrap();
    assert_eq!(rows[0].body, body);
    assert!(!rows[0].body_cut);
    assert_eq!(rows[0].author, "atlas test");
    assert_eq!(rows[0].co_authors, ["Claude Opus", "김민아"]);
    assert_eq!(rows[0].first_parent.as_deref(), Some(rows[1].hash.as_str()));
    let words = rows[0].words.unwrap();
    assert_eq!((words.added, words.removed), (2, 0));
    let sent = serde_json::to_string(&rows).unwrap();
    assert!(!sent.contains("example.invalid>"), "{sent}");
}

#[test]
fn a_long_body_is_cut_and_says_so() {
    let long = "가".repeat(10_000);
    let read = MessageBody::read(&long, "Mina");
    assert!(read.cut);
    assert!(long.starts_with(&read.text) && read.text.len() > 16_000);
    assert_eq!(
        MessageBody::read("\n\nCo-authored-by: Jun <j@x>\n", "Mina"),
        MessageBody {
            text: String::new(),
            cut: false,
            co_authors: vec!["Jun".to_string()],
        }
    );
}

/// The list of the whole folder pairs the two names; one document's own list has only the new one.
#[test]
fn a_renamed_documents_own_history_counts_no_rewrite() {
    let scratch = Scratch::new("history-one-renamed");
    scratch.commit("a.md", "one two three four five six\n");
    scratch.git(&["mv", "a.md", "b.md"]);
    scratch.git(&["commit", "-qm", "rename"]);
    for path in [Some("b.md".to_string()), None] {
        let rows = git_history(scratch.vault(), Some(1), path).unwrap();
        let words = serde_json::to_value(&rows).unwrap()[0]["words"].clone();
        assert_eq!(words, serde_json::json!({ "added": 0, "removed": 0 }));
    }
}

/// A bar without a withheld document would read as a small change; a file that is no document is
/// not counted, whatever its name says.
#[test]
fn only_a_withheld_document_leaves_a_commits_words_uncounted() {
    let scratch = Scratch::new("history-hidden");
    fs::create_dir_all(scratch.work.join(".vscode")).unwrap();
    fs::create_dir_all(scratch.work.join("credentials")).unwrap();
    let words_with = |path: &str| {
        fs::write(scratch.work.join(path), "one\n").unwrap();
        fs::write(scratch.work.join("a.md"), format!("{path}\n")).unwrap();
        scratch.git(&["add", "-f", "--all"]);
        scratch.git(&["commit", "-qm", path]);
        let rows = git_history(scratch.vault(), Some(1), None).unwrap();
        rows[0].words.is_some()
    };
    assert!(words_with(".vscode/settings.json"));
    assert!(words_with(".env"));
    assert!(!words_with("credentials/a.md"));
}

/// Git reads two texts to pair a rename, and this clone holds neither.
#[test]
fn a_clone_without_all_contents_keeps_its_rows() {
    let scratch = Scratch::new("history-partial");
    let commit_all = |message: &str| {
        scratch.git(&["add", "-f", "--all"]);
        scratch.git(&["commit", "-qm", message]);
    };
    let write = |path: &str, text: &str| fs::write(scratch.work.join(path), text).unwrap();
    write("a.md", "---\nkind: element\n---\none\n");
    write(".env", "TOKEN=1\nPORT=1\n");
    write(".prettierrc", "{}\n");
    let lines: String = (0..20).map(|n| format!("line {n}\n")).collect();
    write("old.md", &lines);
    commit_all("first");
    scratch.git(&["switch", "-q", "-c", "side"]);
    scratch.git(&["rm", "-q", ".env"]);
    write("b.md", "b\n");
    commit_all("the key goes");
    scratch.git(&["switch", "-q", "main"]);
    scratch.git(&["rm", "-q", ".prettierrc"]);
    write("c.md", "c\n");
    commit_all("settings go");
    scratch.git(&["merge", "-q", "--no-ff", "-m", "merge", "side"]);
    for path in ["b.md", "c.md"] {
        write(path, "---\nkind: element\n---\nlast\n");
    }
    commit_all("last");
    scratch.git(&["mv", "old.md", "new.md"]);
    write("new.md", &format!("{lines}one more\n"));
    commit_all("renamed");
    scratch.git(&["config", "uploadpack.allowFilter", "true"]);
    let clone = scratch.work.parent().unwrap().join("clone");
    let origin = format!("file://{}", scratch.work.to_string_lossy());
    let to = clone.to_string_lossy().into_owned();
    scratch.git(&["clone", "-q", "--filter=blob:none", &origin, &to]);

    let rows = git_history(to.clone(), Some(20), None).unwrap();
    let row = |subject: &str| rows.iter().find(|row| row.subject == subject).unwrap();
    assert_eq!(rows.len(), 7);
    let kinds = |subject: &str| -> Vec<Option<&str>> {
        let files = row(subject).files.iter();
        files
            .filter(|file| file.path.ends_with("b.md") || file.path.ends_with("c.md"))
            .map(|file| file.kind.as_deref())
            .collect()
    };
    for withheld in ["the key goes", "merge"] {
        assert_eq!(kinds(withheld), [None], "{withheld}");
        assert!(row(withheld).words.is_none(), "{withheld}");
        let diff = git_commit_diff(to.clone(), row(withheld).hash.clone()).unwrap();
        assert!(diff.withheld.contains("b.md"), "{withheld}");
    }
    assert_eq!(kinds("settings go"), [Some("element")]);
    let settings = git_commit_diff(to.clone(), row("settings go").hash.clone()).unwrap();
    assert!(settings.withheld.is_empty());
    git_diff(to.clone(), None).unwrap();
    // Unpaired, the renamed document would read as written new.
    let own = git_history(to, Some(1), Some("new.md".into())).unwrap();
    assert!(own[0].words.is_none());
}
