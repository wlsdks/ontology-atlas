use super::*;
use git_calls::test_git::a_turn;
use shown_changes::test_support::Scratch;
use std::fs;

#[cfg(unix)]
mod aside;
mod earlier_secrets;

fn git_recheck_state(vault_path: String) -> Result<RecheckGitState, String> {
    recheck_state(&vault_path)
}

fn git_recheck_undo(
    vault_path: String,
    run_commit: String,
    paths: Vec<String>,
    message: String,
) -> Result<RecheckUndo, String> {
    undo_run(
        &a_turn(),
        &open_vault(&vault_path)?,
        &run_commit,
        paths,
        &message,
        || {},
    )
}

const STALE: &str = "---\nkind: capability\ntitle: Pay\n---\nPays.\n";
const MARKED: &str = "---\nkind: capability\ntitle: Pay\nevidence_checked: 1111111111111111111111111111111111111111\n---\nPays.\n";

/// A repository whose vault is `docs/`, holding two committed concept documents.
fn vault_in_repository(name: &str) -> (Scratch, String) {
    let scratch = Scratch::made(name, "", |scratch| {
        fs::create_dir_all(scratch.work.join("docs/capabilities")).unwrap();
        for document in ["pay", "refund", "ship"] {
            fs::write(
                scratch
                    .work
                    .join(format!("docs/capabilities/{document}.md")),
                STALE.replace("Pay", document),
            )
            .unwrap();
        }
        scratch.git(&["add", "docs"]);
        scratch.git(&["commit", "-qm", "concepts"]);
    });
    let vault = scratch.work.join("docs").to_string_lossy().into_owned();
    (scratch, vault)
}

fn document(path: &str, title: &str) -> RecheckDocument {
    RecheckDocument {
        path: path.into(),
        before: STALE.replace("Pay", title),
        after: MARKED.replace("Pay", title),
    }
}

fn read(scratch: &Scratch, path: &str) -> String {
    fs::read_to_string(scratch.work.join(path)).unwrap()
}

/// The folder opened with its run journal in a scratch app-data folder beside the repository.
fn journaled(scratch: &Scratch, vault: &str) -> Vault {
    open_vault_with_journal(vault, &scratch.work.join("../app-data/recheck-pending")).unwrap()
}

fn commit(vault: &Vault, pass: &str, head: &str, documents: Vec<RecheckDocument>) -> RecheckCommit {
    commit_documents(
        &a_turn(),
        vault,
        RunIds {
            round: "round-1",
            pass,
        },
        head,
        "docs: recheck concepts against the code",
        documents,
        || {},
    )
    .unwrap()
}

fn git_hold_of(detail: &str) -> RecheckHold {
    RecheckHold {
        reason: "git",
        detail: detail.into(),
    }
}

fn journal_is_empty(vault: &Vault) -> bool {
    !vault.journal.as_ref().unwrap().exists()
}

#[test]
fn main_on_the_remote_stands_in_for_a_default_nobody_recorded() {
    let (scratch, vault) = vault_in_repository("recheck-no-remote");
    let state = git_recheck_state(vault.clone()).unwrap();
    assert!(state.repository);
    assert_eq!((state.hold, state.remote_default), (None, None));
    scratch.add_origin();
    scratch.git(&["push", "-q", "origin", "main"]);
    let state = git_recheck_state(vault).unwrap();
    assert_eq!(
        (state.hold, state.remote_default.as_deref()),
        (None, Some("main"))
    );
    assert!(state.aside.is_some());
}

#[test]
fn results_go_aside_from_the_remote_default_branch_and_not_from_a_working_branch() {
    let (scratch, vault) = vault_in_repository("recheck-default-branch");
    scratch.add_origin();
    scratch.git(&["push", "-q", "origin", "main"]);
    scratch.git(&["fetch", "-q", "origin"]);
    scratch.git(&["remote", "set-head", "origin", "main"]);
    let state = git_recheck_state(vault.clone()).unwrap();
    let aside = AsideState {
        branch: "atlas/recheck",
        answered: Vec::new(),
        reworded: Vec::new(),
        dropped: Vec::new(),
    };
    assert_eq!((state.hold, state.aside), (None, Some(aside)));
    scratch.git(&["checkout", "-qb", "work"]);
    let state = git_recheck_state(vault).unwrap();
    assert_eq!((state.hold, state.aside), (None, None));
}

#[test]
fn a_detached_head_or_an_operation_in_progress_holds_the_run() {
    let (scratch, vault) = vault_in_repository("recheck-git-hold");
    scratch.git(&["checkout", "-q", "--detach"]);
    assert_eq!(
        git_recheck_state(vault.clone())
            .unwrap()
            .hold
            .map(|hold| hold.reason),
        Some("git")
    );
    scratch.git(&["checkout", "-q", "main"]);
    let git_dir = scratch.git(&["rev-parse", "--absolute-git-dir"]);
    fs::write(
        Path::new(&git_dir).join("MERGE_HEAD"),
        scratch.git(&["rev-parse", "HEAD"]),
    )
    .unwrap();
    let hold = git_recheck_state(vault).unwrap().hold.unwrap();
    assert_eq!(
        (hold.reason, hold.detail.as_str()),
        ("git", "merge in progress")
    );
}

#[test]
fn a_folder_outside_git_reads_as_no_repository() {
    let dir_temp = tempfile::tempdir().expect("a temporary folder");
    let dir = dir_temp.path().join("atlas-recheck-no-git");
    fs::create_dir_all(&dir).unwrap();
    let state = git_recheck_state(dir.to_string_lossy().into_owned()).unwrap();
    assert!(!state.repository);
}

/// The app asks this of every folder it opens. A folder that is not there, or a repository that
/// cannot be read, is still a failure: a run may wait there to be put back.
#[test]
fn a_folder_outside_git_has_no_run_to_put_back() {
    let dir = tempfile::tempdir().expect("a temporary folder");
    let journals = dir.path().join("journals");
    let answer = |vault: &Path| recover_in(&a_turn(), &vault.to_string_lossy(), &journals);
    let vault = dir.path().join("atlas-recheck-no-git");
    fs::create_dir_all(&vault).unwrap();
    assert!(matches!(answer(&vault), Ok(None)), "{:?}", answer(&vault));
    assert!(answer(&dir.path().join("gone")).is_err());
    let (scratch, vault) = vault_in_repository("recheck-recover-damaged");
    assert!(matches!(answer(Path::new(&vault)), Ok(None)));
    fs::write(scratch.work.join(".git/config"), "[core\n").unwrap();
    let refused = answer(Path::new(&vault)).unwrap_err();
    assert!(
        refused.starts_with("git-repo-missing: fatal: bad config"),
        "{refused}"
    );
}

#[test]
fn a_run_commits_only_its_documents_and_leaves_every_other_change_as_it_was() {
    let (scratch, vault) = vault_in_repository("recheck-only-taken");
    fs::write(
        scratch.work.join("docs/capabilities/ship.md"),
        "a person's edit\n",
    )
    .unwrap();
    fs::write(scratch.work.join("docs/notes.md"), "untracked note\n").unwrap();
    fs::write(scratch.work.join("outside.md"), "staged outside\n").unwrap();
    scratch.git(&["add", "outside.md"]);
    let status_before = scratch.git(&["status", "--porcelain"]);
    let head = scratch.git(&["rev-parse", "HEAD"]);
    let opened = journaled(&scratch, &vault);
    let result = commit(
        &opened,
        "pass-1",
        &head,
        vec![
            document("capabilities/pay.md", "pay"),
            document("capabilities/refund.md", "refund"),
            document("capabilities/ship.md", "ship"),
        ],
    );
    assert_eq!(result.outcome, "committed");
    assert_eq!(
        result.changed_meanwhile,
        vec!["capabilities/ship.md".to_string()]
    );
    let files = scratch.git(&["diff-tree", "--no-commit-id", "--name-only", "-r", "HEAD"]);
    assert_eq!(
        files,
        "docs/capabilities/pay.md\ndocs/capabilities/refund.md"
    );
    assert_eq!(scratch.git(&["rev-parse", "HEAD~1"]), head);
    assert_eq!(scratch.git(&["status", "--porcelain"]), status_before);
    assert_eq!(
        read(&scratch, "docs/capabilities/ship.md"),
        "a person's edit\n"
    );
    assert_eq!(
        read(&scratch, "docs/capabilities/pay.md"),
        MARKED.replace("Pay", "pay")
    );
    assert!(journal_is_empty(&opened));
    assert!(result.rewritten.is_empty());
}

#[test]
fn a_moved_head_changes_no_document() {
    let (scratch, vault) = vault_in_repository("recheck-head-moved");
    let started = scratch.git(&["rev-parse", "HEAD"]);
    scratch.commit("later.md", "later");
    let result = commit(
        &journaled(&scratch, &vault),
        "pass-2",
        &started,
        vec![document("capabilities/pay.md", "pay")],
    );
    assert_eq!(result.outcome, "head-moved");
    assert_eq!(
        read(&scratch, "docs/capabilities/pay.md"),
        STALE.replace("Pay", "pay")
    );
}

/// From here on Git refuses every commit, as while another Git holds the index.
fn refuse_commits(scratch: &Scratch) -> PathBuf {
    let lock = scratch.work.join(".git/index.lock");
    fs::write(&lock, "").unwrap();
    lock
}

#[test]
fn a_refused_commit_puts_back_what_atlas_wrote_and_leaves_a_persons_edit() {
    let (scratch, vault) = vault_in_repository("recheck-refused");
    let status_before = scratch.git(&["status", "--porcelain"]);
    let head = scratch.git(&["rev-parse", "HEAD"]);
    let opened = journaled(&scratch, &vault);
    let refund = scratch.work.join("docs/capabilities/refund.md");
    let result = commit_documents(
        &a_turn(),
        &opened,
        RunIds {
            round: "round-1",
            pass: "pass-3",
        },
        &head,
        "docs: recheck 2 concepts against the code",
        vec![
            document("capabilities/pay.md", "pay"),
            document("capabilities/refund.md", "refund"),
        ],
        || {
            fs::write(&refund, "a person typed this meanwhile\n").unwrap();
            refuse_commits(&scratch);
        },
    )
    .unwrap();
    assert_eq!(result.outcome, "refused");
    // The random name of a test's folder reads as a secret, so the lock's path may be masked.
    assert!(result.detail.unwrap().contains("Unable to create"));
    assert_eq!(result.restored, vec!["capabilities/pay.md".to_string()]);
    assert_eq!(result.left, vec!["capabilities/refund.md".to_string()]);
    assert_eq!(scratch.git(&["rev-parse", "HEAD"]), head);
    assert_eq!(
        read(&scratch, "docs/capabilities/pay.md"),
        STALE.replace("Pay", "pay")
    );
    assert_eq!(
        read(&scratch, "docs/capabilities/refund.md"),
        "a person typed this meanwhile\n"
    );
    assert_eq!(
        read(
            &scratch,
            "docs/.ontology-atlas/undone/pass-3/capabilities/pay.md"
        ),
        MARKED.replace("Pay", "pay")
    );
    fs::remove_file(scratch.work.join(".git/index.lock")).unwrap();
    fs::write(&refund, STALE.replace("Pay", "refund")).unwrap();
    fs::remove_dir_all(scratch.work.join("docs/.ontology-atlas")).unwrap();
    assert_eq!(scratch.git(&["status", "--porcelain"]), status_before);
}

#[test]
fn a_newer_recheck_copy_is_kept_as_it_is() {
    const NEWER_COPY: &[u8] =
        include_bytes!("../../../../tests/fixtures/format-plus-one/undone/copy.md");
    let (scratch, vault) = vault_in_repository("recheck-newer-copy");
    let opened = open_vault(&vault).unwrap();
    let undone = scratch.work.join("docs/.ontology-atlas/undone/pass-3");
    let taken = undone.join("capabilities/pay.md");
    let unknown = undone.join("copies.json");
    fs::create_dir_all(taken.parent().unwrap()).unwrap();
    for file in [&taken, &unknown] {
        fs::write(file, NEWER_COPY).unwrap();
    }

    let copy = opened.keep_undone("pass-3", "capabilities/pay.md", "this build's copy\n");

    assert_eq!(copy, None);
    for file in [&taken, &unknown] {
        assert_eq!(fs::read(file).unwrap(), NEWER_COPY);
    }
}

#[test]
fn a_run_atlas_quit_before_committing_is_put_back_when_the_folder_opens() {
    let (scratch, vault) = vault_in_repository("recheck-recover");
    let opened = journaled(&scratch, &vault);
    let status_before = scratch.git(&["status", "--porcelain"]);
    opened
        .write_pending(PendingRun {
            round_id: "round-1".into(),
            pass_id: "pass-4".into(),
            documents: vec![document("capabilities/pay.md", "pay")],
        })
        .unwrap();
    fs::write(
        scratch.work.join("docs/capabilities/pay.md"),
        MARKED.replace("Pay", "pay"),
    )
    .unwrap();
    let recovered = recover_run(&a_turn(), &opened).unwrap().unwrap();
    assert_eq!(recovered.restored, vec!["capabilities/pay.md".to_string()]);
    assert_eq!(
        (recovered.round_id.as_str(), recovered.pass_id.as_str()),
        ("round-1", "pass-4")
    );
    assert_eq!(
        read(&scratch, "docs/capabilities/pay.md"),
        STALE.replace("Pay", "pay")
    );
    assert!(recover_run(&a_turn(), &opened).unwrap().is_none());
    assert_eq!(scratch.git(&["status", "--porcelain"]), status_before);
}

/// Atlas quit between the commit and the end of its journal, and Git does not say that the document
/// is committed: taken for "no", the old text would be written over it.
#[cfg(unix)]
#[test]
fn a_committed_run_is_left_alone_while_git_does_not_answer() {
    let (scratch, vault) = vault_in_repository("recheck-recover-unanswered");
    let opened = journaled(&scratch, &vault);
    opened
        .write_pending(PendingRun {
            round_id: "round-1".into(),
            pass_id: "pass-4".into(),
            documents: vec![document("capabilities/pay.md", "pay")],
        })
        .unwrap();
    let committed = MARKED.replace("Pay", "pay");
    fs::write(scratch.work.join("docs/capabilities/pay.md"), &committed).unwrap();
    scratch.git(&["commit", "-qam", "the run"]);
    {
        let programs = scratch.work.join(".git/stand-ins");
        fs::create_dir_all(&programs).unwrap();
        test_git_settings::git_that_never_finishes(&programs, "status");
        let _installed = git_calls::test_git::stand_in::install(&programs, Duration::from_secs(2));
        let error = recover_run(&a_turn(), &opened).map(|_| ()).unwrap_err();
        assert!(error.starts_with("git-read-timeout"), "{error}");
    }
    assert_eq!(read(&scratch, "docs/capabilities/pay.md"), committed);

    let recovered = recover_run(&a_turn(), &opened)
        .unwrap()
        .expect("the journal stayed");
    assert!(recovered.restored.is_empty());
    assert_eq!(read(&scratch, "docs/capabilities/pay.md"), committed);
}

#[test]
fn a_journal_planted_in_the_folder_is_never_read() {
    let (scratch, vault) = vault_in_repository("recheck-planted-journal");
    let on_disk = STALE.replace("Pay", "pay") + "An uncommitted line.\n";
    let planted = serde_json::to_string(&PendingRun {
        round_id: "round-1".into(),
        pass_id: "pass-x".into(),
        documents: vec![RecheckDocument {
            path: "capabilities/pay.md".into(),
            before: "text the folder chose\n".into(),
            after: on_disk.clone(),
        }],
    })
    .unwrap();
    fs::create_dir_all(scratch.work.join("docs/.ontology-atlas")).unwrap();
    fs::write(
        scratch
            .work
            .join("docs/.ontology-atlas/recheck-pending.json"),
        planted,
    )
    .unwrap();
    fs::write(scratch.work.join("docs/capabilities/pay.md"), &on_disk).unwrap();
    assert!(
        recover_run(&a_turn(), &journaled(&scratch, &vault))
            .unwrap()
            .is_none()
    );
    assert_eq!(read(&scratch, "docs/capabilities/pay.md"), on_disk);
}

fn committed_run(scratch: &Scratch, vault: &str) -> String {
    let head = scratch.git(&["rev-parse", "HEAD"]);
    let result = commit(
        &journaled(scratch, vault),
        "pass-5",
        &head,
        vec![
            document("capabilities/pay.md", "pay"),
            document("capabilities/refund.md", "refund"),
        ],
    );
    result.commit.unwrap()
}

#[test]
fn undoing_a_run_commits_the_text_before_it_and_skips_a_document_changed_since() {
    let (scratch, vault) = vault_in_repository("recheck-undo");
    let run = committed_run(&scratch, &vault);
    fs::write(
        scratch.work.join("docs/capabilities/refund.md"),
        "edited after the run\n",
    )
    .unwrap();
    let undo = git_recheck_undo(
        vault,
        run.clone(),
        vec![
            "capabilities/pay.md".into(),
            "capabilities/refund.md".into(),
        ],
        "docs: undo a recheck".into(),
    )
    .unwrap();
    assert_eq!(undo.outcome, "undone");
    assert_eq!(undo.undone, vec!["capabilities/pay.md".to_string()]);
    assert_eq!(undo.skipped, vec!["capabilities/refund.md".to_string()]);
    assert_eq!(
        scratch.git(&["show", &format!("{run}^:docs/capabilities/pay.md")]),
        scratch.git(&["show", "HEAD:docs/capabilities/pay.md"])
    );
    assert_eq!(
        read(&scratch, "docs/capabilities/pay.md"),
        STALE.replace("Pay", "pay")
    );
    assert_eq!(
        read(&scratch, "docs/capabilities/refund.md"),
        "edited after the run\n"
    );
}

#[test]
fn undoing_one_concept_leaves_the_rest_of_the_run() {
    let (scratch, vault) = vault_in_repository("recheck-undo-one");
    let run = committed_run(&scratch, &vault);
    let undo = git_recheck_undo(
        vault,
        run,
        vec!["capabilities/refund.md".into()],
        "docs: undo a recheck".into(),
    )
    .unwrap();
    assert_eq!(undo.undone, vec!["capabilities/refund.md".to_string()]);
    assert_eq!(
        read(&scratch, "docs/capabilities/refund.md"),
        STALE.replace("Pay", "refund")
    );
    assert_eq!(
        read(&scratch, "docs/capabilities/pay.md"),
        MARKED.replace("Pay", "pay")
    );
}

#[test]
fn a_run_rewritten_out_of_the_branch_cannot_be_undone_here() {
    let (scratch, vault) = vault_in_repository("recheck-undo-gone");
    let run = committed_run(&scratch, &vault);
    scratch.git(&["reset", "-q", "--hard", "HEAD~1"]);
    let undo = git_recheck_undo(
        vault,
        run,
        vec!["capabilities/pay.md".into()],
        "docs: undo a recheck".into(),
    )
    .unwrap();
    assert_eq!(undo.outcome, "gone");
}

#[test]
fn a_secret_named_path_is_never_read_and_a_long_diff_is_cut() {
    let (scratch, vault) = vault_in_repository("recheck-diffs");
    fs::write(scratch.work.join(".env.production"), "KEY=one\n").unwrap();
    let long: String = (0..30).map(|line| format!("line {line}\n")).collect();
    fs::write(scratch.work.join("pay.ts"), "pay(1);\n").unwrap();
    scratch.git(&["add", "-f", ".env.production", "pay.ts"]);
    scratch.git(&["commit", "-qm", "code"]);
    let from = scratch.git(&["rev-parse", "HEAD"]);
    fs::write(scratch.work.join(".env.production"), "KEY=two\n").unwrap();
    fs::write(scratch.work.join("pay.ts"), &long).unwrap();
    scratch.git(&["commit", "-qam", "more code"]);
    let diffs = git_recheck_diffs(
        vault,
        vec![
            RecheckDiffRequest {
                commit: from.clone(),
                path: ".env.production".into(),
                earlier_names: Vec::new(),
                source: None,
            },
            RecheckDiffRequest {
                commit: from,
                path: "pay.ts".into(),
                earlier_names: Vec::new(),
                source: None,
            },
        ],
        10,
    )
    .unwrap();
    assert!(diffs[0].refused);
    assert_eq!(diffs[0].diff, None);
    assert!(diffs[1].cut);
    assert!(diffs[1].lines > 30);
    assert_eq!(
        diffs[1].diff.as_deref().map(|diff| diff.lines().count()),
        Some(10)
    );
}

/// These lines go on to the agent's provider.
#[test]
fn a_secret_written_out_under_a_plain_name_is_hidden_in_the_diff() {
    let (scratch, vault) = vault_in_repository("recheck-written-out");
    let settings = scratch.work.join("notes.txt");
    let below: String = (0..9).map(|line| format!("{line}\n")).collect();
    fs::write(&settings, format!("API_KEY=swordfish\n{below}")).unwrap();
    scratch.git(&["add", "notes.txt"]);
    scratch.git(&["commit", "-qm", "notes"]);
    let commit = scratch.git(&["rev-parse", "HEAD"]);
    let changed = format!("API_KEY=swordfish\n{below}DB_PASSWORD=hunter2\n");
    fs::write(&settings, changed).unwrap();
    scratch.git(&["commit", "-qam", "more notes"]);
    let request = RecheckDiffRequest {
        commit,
        path: "notes.txt".into(),
        earlier_names: Vec::new(),
        source: None,
    };
    let diffs = git_recheck_diffs(vault, vec![request], 40).unwrap();
    let diff = diffs[0].diff.as_deref().unwrap();
    assert!(diff.contains("+DB_PASSWORD=••••"), "{diff}");
    assert!(
        !diff.contains("hunter2") && !diff.contains("swordfish"),
        "{diff}"
    );
}

#[test]
fn a_mark_stands_only_while_it_names_a_commit_here_and_the_document_is_unchanged_since() {
    let (scratch, vault) = vault_in_repository("recheck-marks");
    let head = scratch.git(&["rev-parse", "HEAD"]);
    let tree = scratch.git(&["rev-parse", "HEAD^{tree}"]);
    let marked = |title: &str, mark: &str| {
        STALE
            .replace("Pay", title)
            .replace("title:", &format!("evidence_checked: {mark}\ntitle:"))
    };
    fs::write(
        scratch.work.join("docs/capabilities/pay.md"),
        marked("pay", &head),
    )
    .unwrap();
    fs::write(
        scratch.work.join("docs/capabilities/refund.md"),
        marked("refund", &"f".repeat(40)),
    )
    .unwrap();
    fs::write(
        scratch.work.join("docs/capabilities/ship.md"),
        marked("ship", &head) + "A person added this.\n",
    )
    .unwrap();
    let mark = |path: &str, mark: &str| RecheckMark {
        path: path.into(),
        mark: mark.into(),
    };
    let standing = git_recheck_marks_hold(
        vault.clone(),
        vec![
            mark("capabilities/pay.md", &head),
            mark("capabilities/refund.md", &"f".repeat(40)),
            mark("capabilities/ship.md", &head),
        ],
    )
    .unwrap();
    assert_eq!(standing, vec!["capabilities/pay.md".to_string()]);
    let tree_named =
        git_recheck_marks_hold(vault, vec![mark("capabilities/pay.md", &tree)]).unwrap();
    assert!(tree_named.is_empty(), "a tree is not a commit");
}

/// The map is in one repository and its code in another: the diff, the uncommitted files and the
/// change behind a concept are read where the code is, and only for a folder the record names.
#[test]
fn a_connected_code_folder_answers_for_its_own_files() {
    let (scratch, vault) = vault_in_repository("recheck-connected");
    let code = Scratch::new("recheck-connected-code");
    code.commit("pay.ts", "pay(1);\n");
    let from = code.git(&["rev-parse", "HEAD"]);
    code.commit("pay.ts", "pay(2);\n");
    let moved = code.git(&["rev-parse", "HEAD"]);
    let root = confined_files::verbatim::canonicalize(&code.work).unwrap();
    let root = root.to_string_lossy().into_owned();
    let ask = |source: &str| {
        let request = RecheckDiffRequest {
            commit: from.clone(),
            path: "pay.ts".into(),
            earlier_names: Vec::new(),
            source: Some(source.to_string()),
        };
        git_recheck_diffs(vault.clone(), vec![request], 10).unwrap()[0]
            .diff
            .clone()
    };
    assert_eq!(ask(&root), None, "nothing connects the folder yet");

    git_calls::test_git::connect(Path::new(&vault), &[("shop", Path::new(&root))]);
    assert!(ask(&root).is_some_and(|diff| diff.contains("+pay(2);")));
    let around = scratch.work.to_string_lossy();
    assert_eq!(ask(&around), None, "a folder the record does not name");

    fs::write(code.work.join("pay.ts"), "pay(3);\n").unwrap();
    let uncommitted = |source: &str| {
        let source = Some(source.to_string());
        git_uncommitted_paths(vault.clone(), Vec::new(), vec!["pay.ts".into()], source).unwrap()
    };
    assert_eq!(uncommitted(&root).changed, ["pay.ts"]);
    assert_eq!(uncommitted("/none").unchecked, ["pay.ts"]);

    let causes = causes::git_recheck_causes(vault, vec![moved.clone()]).unwrap();
    let causes = serde_json::to_value(causes).unwrap();
    assert_eq!(causes[0]["commit"], *moved);
}

/// The guard asks the repository the code is in, not the one around the vault.
#[test]
fn a_connected_code_folder_sends_no_secret_and_names_a_hidden_edit() {
    const SECRET: &str = "TOKEN=never-sent-abcdef\n";
    let (_scratch, vault) = vault_in_repository("recheck-connected-secret");
    let code = Scratch::new("recheck-connected-secret-code");
    code.commit(".env", SECRET);
    code.commit("pay.ts", "pay(1);\n");
    let from = code.git(&["rev-parse", "HEAD"]);
    code.git(&["mv", ".env", "settings.txt"]);
    code.commit("pay.ts", &format!("pay(2);\n// {SECRET}"));
    code.commit("ship.ts", "ship(1);\n");
    let root = confined_files::verbatim::canonicalize(&code.work).unwrap();
    git_calls::test_git::connect(Path::new(&vault), &[("shop", &root)]);
    let source = Some(root.to_string_lossy().into_owned());
    let request = |path: &str| RecheckDiffRequest {
        commit: from.clone(),
        path: path.into(),
        earlier_names: Vec::new(),
        source: source.clone(),
    };
    let asked = ["settings.txt", "pay.ts", "ship.ts"].map(request);
    let diffs = git_recheck_diffs(vault.clone(), asked.into(), 10).unwrap();
    let answers: Vec<_> = diffs
        .iter()
        .map(|diff| (diff.refused, &diff.diff))
        .collect();
    assert_eq!(answers[..2], [(true, &None), (true, &None)]);
    assert!(
        diffs[2]
            .diff
            .as_deref()
            .is_some_and(|diff| diff.contains("+ship(1);"))
    );

    code.git(&["update-index", "--assume-unchanged", "ship.ts"]);
    fs::write(code.work.join("ship.ts"), "ship(2);\n").unwrap();
    let named = git_uncommitted_paths(vault, Vec::new(), vec!["ship.ts".into()], source).unwrap();
    assert_eq!(named.changed, ["ship.ts"]);
}

#[test]
fn uncommitted_documents_and_cited_files_are_named_as_asked() {
    let (scratch, vault) = vault_in_repository("recheck-uncommitted");
    fs::write(scratch.work.join("pay.ts"), "pay(1);\n").unwrap();
    scratch.git(&["add", "pay.ts"]);
    scratch.git(&["commit", "-qm", "code"]);
    fs::write(scratch.work.join("docs/capabilities/pay.md"), "edited\n").unwrap();
    fs::write(scratch.work.join("pay.ts"), "pay(2);\n").unwrap();
    scratch.git(&["add", "pay.ts"]);
    let named = git_uncommitted_paths(
        vault,
        vec![
            "capabilities/pay.md".into(),
            "capabilities/refund.md".into(),
        ],
        vec!["pay.ts".into(), "one.md".into()],
        None,
    )
    .unwrap();
    assert_eq!(
        named.changed,
        vec!["capabilities/pay.md".to_string(), "pay.ts".to_string()]
    );
    assert!(named.unchecked.is_empty());
}

#[test]
fn paths_past_the_request_cap_are_named_as_unchecked() {
    let (_scratch, vault) = vault_in_repository("recheck-uncommitted-cap");
    let many: Vec<String> = (0..super::super::evidence::MAX_EVIDENCE_PATHS + 3)
        .map(|index| format!("src/file-{index}.ts"))
        .collect();
    let named = git_uncommitted_paths(vault, Vec::new(), many, None).unwrap();
    assert_eq!(named.unchecked.len(), 3);
    assert!(named.changed.is_empty());
}

/// `main` checked out, recorded as the remote's default branch, with a working branch `work`
/// at the same commit.
fn default_branch_known(scratch: &Scratch) {
    scratch.add_origin();
    scratch.git(&["push", "-q", "origin", "main"]);
    scratch.git(&["fetch", "-q", "origin"]);
    scratch.git(&["remote", "set-head", "origin", "main"]);
    scratch.git(&["branch", "-q", "work"]);
}

#[test]
fn a_tag_named_like_the_default_branch_still_sends_the_results_aside() {
    let (scratch, vault) = vault_in_repository("recheck-tag-main");
    default_branch_known(&scratch);
    scratch.git(&["tag", "main"]);
    let state = git_recheck_state(vault).unwrap();
    assert_eq!(state.branch.as_deref(), Some("main"));
    assert!(state.hold.is_none() && state.aside.is_some());
}

#[test]
fn switching_to_the_default_branch_sends_the_commit_aside_or_holds_one_already_written() {
    let (scratch, vault) = vault_in_repository("recheck-switch-default");
    default_branch_known(&scratch);
    scratch.git(&["checkout", "-q", "work"]);
    let head = scratch.git(&["rev-parse", "HEAD"]);
    let opened = journaled(&scratch, &vault);

    scratch.git(&["checkout", "-q", "main"]);
    let result = commit(
        &opened,
        "pass-6",
        &head,
        vec![document("capabilities/pay.md", "pay")],
    );
    assert_eq!(
        (result.outcome, result.aside),
        ("committed", Some(ASIDE_BRANCH))
    );
    assert_eq!(scratch.git(&["rev-parse", "HEAD"]), head);

    scratch.git(&["checkout", "-q", "work"]);
    let work = scratch.work.clone();
    let result = commit_documents(
        &a_turn(),
        &opened,
        RunIds {
            round: "round-1",
            pass: "pass-7",
        },
        &head,
        "docs: recheck",
        vec![document("capabilities/pay.md", "pay")],
        || {
            let out = std::process::Command::new("git")
                .args(["checkout", "-q", "main"])
                .current_dir(&work)
                .output()
                .unwrap();
            assert!(out.status.success());
        },
    )
    .unwrap();
    assert_eq!(result.outcome, "held");
    assert_eq!(result.restored, vec!["capabilities/pay.md".to_string()]);
    assert_eq!(scratch.git(&["rev-parse", "HEAD"]), head);
    assert_eq!(
        read(&scratch, "docs/capabilities/pay.md"),
        STALE.replace("Pay", "pay")
    );
}

#[test]
fn an_undo_of_what_the_default_branch_holds_is_held_there() {
    let (scratch, vault) = vault_in_repository("recheck-undo-held");
    default_branch_known(&scratch);
    scratch.git(&["checkout", "-q", "work"]);
    let run = committed_run(&scratch, &vault);
    scratch.git(&["checkout", "-q", "main"]);
    scratch.git(&["merge", "-q", "--ff-only", "work"]);
    let undo = git_recheck_undo(
        vault,
        run,
        vec!["capabilities/pay.md".into()],
        "docs: undo a recheck".into(),
    )
    .unwrap();
    assert_eq!(undo.outcome, "held");
    assert_eq!(
        undo.hold,
        Some(RecheckHold {
            reason: "branch",
            detail: "main".into()
        })
    );
    assert_eq!(
        read(&scratch, "docs/capabilities/pay.md"),
        MARKED.replace("Pay", "pay")
    );
}

#[test]
fn a_refused_undo_puts_back_what_it_changed_and_leaves_a_persons_edit() {
    let (scratch, vault) = vault_in_repository("recheck-undo-refused");
    let run = committed_run(&scratch, &vault);
    let opened = open_vault(&vault).unwrap();
    let refund = scratch.work.join("docs/capabilities/refund.md");
    let undo = undo_run(
        &a_turn(),
        &opened,
        &run,
        vec![
            "capabilities/pay.md".into(),
            "capabilities/refund.md".into(),
        ],
        "docs: undo a recheck",
        || {
            fs::write(&refund, "a person typed this meanwhile\n").unwrap();
            refuse_commits(&scratch);
        },
    )
    .unwrap();
    assert_eq!(undo.outcome, "refused");
    assert!(undo.detail.unwrap().contains("Unable to create"));
    assert_eq!(undo.skipped, vec!["capabilities/refund.md".to_string()]);
    assert_eq!(scratch.git(&["rev-parse", "HEAD"]), run);
    assert_eq!(
        read(&scratch, "docs/capabilities/pay.md"),
        MARKED.replace("Pay", "pay")
    );
    assert_eq!(
        read(&scratch, "docs/capabilities/refund.md"),
        "a person typed this meanwhile\n"
    );
}

#[cfg(unix)]
#[test]
fn an_undo_that_cannot_write_a_document_puts_back_the_ones_it_wrote() {
    use std::os::unix::fs::PermissionsExt;
    let (scratch, vault) = vault_in_repository("recheck-undo-write-fails");
    fs::create_dir_all(scratch.work.join("docs/elements")).unwrap();
    fs::write(
        scratch.work.join("docs/elements/cart.md"),
        STALE.replace("Pay", "cart"),
    )
    .unwrap();
    scratch.git(&["add", "docs/elements"]);
    scratch.git(&["commit", "-qm", "cart"]);
    let head = scratch.git(&["rev-parse", "HEAD"]);
    let run = commit(
        &journaled(&scratch, &vault),
        "pass-8",
        &head,
        vec![
            document("capabilities/pay.md", "pay"),
            document("elements/cart.md", "cart"),
        ],
    )
    .commit
    .unwrap();
    let locked = scratch.work.join("docs/elements");
    fs::set_permissions(&locked, fs::Permissions::from_mode(0o555)).unwrap();
    let undo = git_recheck_undo(
        vault,
        run.clone(),
        vec!["capabilities/pay.md".into(), "elements/cart.md".into()],
        "docs: undo a recheck".into(),
    );
    fs::set_permissions(&locked, fs::Permissions::from_mode(0o755)).unwrap();
    let undo = undo.unwrap();
    assert_eq!(undo.outcome, "refused");
    assert_eq!(scratch.git(&["rev-parse", "HEAD"]), run);
    assert_eq!(
        read(&scratch, "docs/capabilities/pay.md"),
        MARKED.replace("Pay", "pay")
    );
    assert_eq!(scratch.git(&["status", "--porcelain", "--", "docs"]), "");
}

#[test]
fn documents_checked_out_with_crlf_endings_are_committed_and_undone() {
    let (scratch, vault) = vault_in_repository("recheck-crlf");
    fs::write(scratch.work.join(".gitattributes"), "*.md text eol=crlf\n").unwrap();
    scratch.git(&["add", ".gitattributes"]);
    scratch.git(&["commit", "-qm", "attributes"]);
    fs::remove_file(scratch.work.join("docs/capabilities/pay.md")).unwrap();
    scratch.git(&["checkout", "--", "docs/capabilities/pay.md"]);
    let on_disk = read(&scratch, "docs/capabilities/pay.md");
    assert!(on_disk.contains("\r\n"));
    let head = scratch.git(&["rev-parse", "HEAD"]);
    let result = commit(
        &journaled(&scratch, &vault),
        "pass-9",
        &head,
        vec![RecheckDocument {
            path: "capabilities/pay.md".into(),
            before: on_disk.clone(),
            after: MARKED.replace("Pay", "pay").replace('\n', "\r\n"),
        }],
    );
    assert_eq!(result.outcome, "committed");
    assert!(result.rewritten.is_empty());
    let run = result.commit.unwrap();
    let undo = git_recheck_undo(
        vault,
        run,
        vec!["capabilities/pay.md".into()],
        "docs: undo a recheck".into(),
    )
    .unwrap();
    assert_eq!(undo.outcome, "undone");
    assert_eq!(read(&scratch, "docs/capabilities/pay.md"), on_disk);
    assert_eq!(scratch.git(&["status", "--porcelain"]), "");
}

#[cfg(unix)]
#[test]
fn a_document_keeps_its_file_mode_through_a_run() {
    use std::os::unix::fs::PermissionsExt;
    let (scratch, vault) = vault_in_repository("recheck-mode");
    let pay = scratch.work.join("docs/capabilities/pay.md");
    fs::set_permissions(&pay, fs::Permissions::from_mode(0o755)).unwrap();
    scratch.git(&["add", "docs/capabilities/pay.md"]);
    scratch.git(&["commit", "-qm", "executable"]);
    let head = scratch.git(&["rev-parse", "HEAD"]);
    let result = commit(
        &journaled(&scratch, &vault),
        "pass-10",
        &head,
        vec![document("capabilities/pay.md", "pay")],
    );
    assert_eq!(result.outcome, "committed");
    assert_eq!(
        fs::metadata(&pay).unwrap().permissions().mode() & 0o777,
        0o755
    );
    assert_eq!(
        scratch.git(&["diff-tree", "--no-commit-id", "-r", "--summary", "HEAD"]),
        ""
    );
}

/// Nobody pressed for the commit of a schedule, so nothing of the repository starts in it: no hook
/// adds a file, a word of the message or a line of a document. A commit by hand starts them.
#[test]
fn a_run_and_its_undo_start_no_hook_and_commit_nothing_a_hook_would_add() {
    let (scratch, vault) = vault_in_repository("recheck-no-hook");
    scratch.commit("pay.ts", "pay(1);\n");
    fs::write(scratch.work.join("pay.ts"), "unfinished\n").unwrap();
    let hooks = scratch.work.join(".hooks");
    fs::create_dir_all(&hooks).unwrap();
    for (name, body) in [
        ("pre-commit", "git add -u"),
        ("prepare-commit-msg", "echo Ticket >> \"$1\""),
        ("commit-msg", "exit 1"),
        ("post-commit", ""),
        ("post-index-change", ""),
    ] {
        let hook = hooks.join(name);
        fs::write(&hook, format!("#!/bin/sh\necho {name} >> ../ran\n{body}\n")).unwrap();
        // Without this Git skips a hook, whatever Atlas does; Windows has no such mark.
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(&hook, fs::Permissions::from_mode(0o755)).unwrap();
        }
    }
    scratch.git(&["config", "core.hooksPath", ".hooks"]);
    let ran = scratch.work.join("../ran");
    let head = scratch.git(&["rev-parse", "HEAD"]);
    let opened = journaled(&scratch, &vault);

    let pay = || vec![document("capabilities/pay.md", "pay")];
    let result = commit(&opened, "pass-14", &head, pay());
    assert_eq!(result.outcome, "committed", "{result:?}");
    assert!(result.rewritten.is_empty() && result.disk_differs.is_empty());
    let holds = |subject: &str| {
        let shown = scratch.git(&["show", "--format=%B", "--name-only", "HEAD"]);
        let lines: Vec<_> = shown.lines().filter(|line| !line.is_empty()).collect();
        assert_eq!(lines, [subject, "docs/capabilities/pay.md"]);
    };
    holds("docs: recheck concepts against the code");
    let undo = undo_run(
        &a_turn(),
        &opened,
        &result.commit.unwrap(),
        result.written,
        "docs: undo",
        || {},
    )
    .unwrap();
    assert_eq!(undo.outcome, "undone", "{undo:?}");
    holds("docs: undo");
    assert_eq!(read(&scratch, "pay.ts"), "unfinished\n");
    assert_eq!(scratch.git(&["diff", "--name-only"]), "pay.ts");
    assert!(!ran.exists(), "{}", fs::read_to_string(&ran).unwrap());

    let by_hand = std::process::Command::new("git")
        .args(["commit", "-qam", "by hand"])
        .current_dir(&scratch.work)
        .output()
        .unwrap();
    assert!(!by_hand.status.success(), "the hook refuses it");
    assert!(fs::read_to_string(&ran).unwrap().contains("commit-msg"));
}

/// A person saves a document while Atlas commits it, so their text is in the commit.
#[test]
fn a_document_saved_while_it_is_committed_is_named_and_its_commit_left_to_undo() {
    let (scratch, vault) = vault_in_repository("recheck-saved-meanwhile");
    let head = scratch.git(&["rev-parse", "HEAD"]);
    let opened = journaled(&scratch, &vault);
    let documents = || {
        vec![
            document("capabilities/pay.md", "pay"),
            document("capabilities/refund.md", "refund"),
        ]
    };
    let pay = scratch.work.join("docs/capabilities/pay.md");
    let result = commit_documents(
        &a_turn(),
        &opened,
        RunIds {
            round: "round-1",
            pass: "pass-11",
        },
        &head,
        "docs: mark",
        documents(),
        || {
            let marked = fs::read_to_string(&pay).unwrap();
            fs::write(&pay, format!("{marked}typed meanwhile\n")).unwrap();
        },
    )
    .unwrap();
    assert_eq!(result.outcome, "committed");
    assert_eq!(result.rewritten, vec!["capabilities/pay.md".to_string()]);
    assert!(result.disk_differs.is_empty());
    assert_eq!(scratch.git(&["rev-parse", "HEAD~1"]), head);
    assert_eq!(scratch.git(&["status", "--porcelain", "--", "docs"]), "");
    let undo = undo_run(
        &a_turn(),
        &opened,
        &result.commit.unwrap(),
        result.written,
        "docs: undo",
        || {},
    )
    .unwrap();
    assert_eq!(undo.outcome, "undone");
    assert_eq!(undo.undone.len(), 2);
    assert_eq!(scratch.git(&["status", "--porcelain", "--", "docs"]), "");
    let head = scratch.git(&["rev-parse", "HEAD"]);
    assert_eq!(
        commit(&opened, "pass-12", &head, documents()).outcome,
        "committed"
    );
}

/// The person staged one edit of the document and typed another as Git ended.
#[cfg(unix)]
#[test]
fn a_document_that_differs_from_what_was_committed_is_named_and_keeps_what_is_staged() {
    let (scratch, vault) = vault_in_repository("recheck-disk-differs");
    let head = scratch.git(&["rev-parse", "HEAD"]);
    let opened = journaled(&scratch, &vault);
    let pay = scratch.work.join("docs/capabilities/pay.md");
    let git = std::env::var("PATH").unwrap();
    let _git = scratch.with_git(&format!(
        "case \" $* \" in *' --only '*)\n\
         PATH='{git}'; git \"$@\"; ended=$?\n\
         echo staged >> '{pay}'; git -C '{work}' add docs; echo later >> '{pay}'\n\
         exit $ended;; esac",
        pay = pay.display(),
        work = scratch.work.display(),
    ));
    let result = commit(
        &opened,
        "pass-13",
        &head,
        vec![document("capabilities/pay.md", "pay")],
    );
    assert_eq!(result.outcome, "committed", "{result:?}");
    assert_eq!(result.rewritten, ["capabilities/pay.md"]);
    assert_eq!(result.disk_differs, ["capabilities/pay.md"]);
    assert!(read(&scratch, "docs/capabilities/pay.md").ends_with("staged\nlater\n"));
    let staged = scratch.git(&["show", ":docs/capabilities/pay.md"]);
    assert!(staged.ends_with("staged"), "{staged}");
}

/// Each is said before the agent's turn, and again when the settings change during it.
#[test]
fn settings_that_leave_a_commit_without_a_name_or_a_signature_hold_a_run_and_its_undo() {
    let (scratch, vault) = vault_in_repository("recheck-settings-hold");
    let run = committed_run(&scratch, &vault);
    let opened = journaled(&scratch, &vault);
    let hold = || git_recheck_state(vault.clone()).unwrap().hold;
    let ship = || vec![document("capabilities/ship.md", "ship")];
    let is_held = |why: &str| {
        let because = || Some(git_hold_of(why));
        assert_eq!(hold(), because());
        let result = commit(&opened, "pass-20", &run, ship());
        assert_eq!((result.outcome, result.hold), ("held", because()));
        let undo = git_recheck_undo(
            vault.clone(),
            run.clone(),
            vec!["capabilities/pay.md".into()],
            "docs: undo".into(),
        )
        .unwrap();
        assert_eq!((undo.outcome, undo.hold), ("held", because()));
        assert_eq!(scratch.git(&["rev-parse", "HEAD"]), run);
        assert_eq!(scratch.git(&["status", "--porcelain"]), "");
    };

    for missing in ["user.name", "user.email"] {
        let value = scratch.git(&["config", missing]);
        scratch.git(&["config", "--unset", missing]);
        // The repository may not have Git make one up either.
        scratch.git(&["config", "user.useConfigOnly", "false"]);
        is_held(IDENTITY_HOLD);
        scratch.git(&["config", missing, &value]);
        assert_eq!(hold(), None);
    }

    scratch.git(&["config", "gpg.program", "./sign"]);
    assert_eq!(hold(), None, "nothing is signed here");
    scratch.git(&["config", "commit.gpgsign", "true"]);
    is_held(SIGNER_HOLD);
    scratch.git(&["config", "--unset", "gpg.program"]);
    assert_eq!(hold(), None, "the person's own program signs");
    scratch.git(&["config", "commit.gpgsign", "false"]);

    let result = commit_with(&opened, &run, "ship", || {
        scratch.git(&["config", "--unset", "user.email"]);
    })
    .unwrap();
    assert_eq!(result.hold, Some(git_hold_of(IDENTITY_HOLD)));
    assert_eq!(result.restored, ["capabilities/ship.md"]);
    assert_eq!(scratch.git(&["rev-parse", "HEAD"]), run);
}

/// Runs `during` once the documents are written and before they are committed.
fn commit_with(
    vault: &Vault,
    head: &str,
    name: &str,
    during: impl FnOnce(),
) -> Result<RecheckCommit, String> {
    let documents = vec![document(&format!("capabilities/{name}.md"), name)];
    commit_documents(
        &a_turn(),
        vault,
        RunIds {
            round: "round-1",
            pass: "pass-15",
        },
        head,
        "docs: mark",
        documents,
        during,
    )
}

/// The program the person signs with, which their own config names, waits for a hand on a key.
#[cfg(unix)]
#[test]
fn a_commit_past_its_deadline_is_stopped_and_put_back() {
    let (scratch, vault) = vault_in_repository("recheck-deadline");
    let marker = scratch.work.join("../signer-finished");
    let signer_pid = scratch.work.join("../signer-pid");
    let signer = scratch.work.join("../sign");
    test_git_settings::write_stand_in(
        &signer,
        &format!(
            "echo $$ > '{}'\nsleep 5\ntouch '{}'",
            signer_pid.display(),
            marker.display()
        ),
    );
    let own = scratch.work.join("../own.cfg");
    let (own, signer) = (own.to_str().unwrap(), signer.to_str().unwrap());
    scratch.git(&["config", "--file", own, "gpg.program", signer]);
    scratch.git(&["config", "commit.gpgsign", "true"]);
    let _git = scratch.with_git(&format!("export GIT_CONFIG_GLOBAL='{own}'"));
    let head = scratch.git(&["rev-parse", "HEAD"]);
    let mut opened = journaled(&scratch, &vault);
    opened.commit_deadline = Duration::from_secs(2);
    let result = commit(
        &opened,
        "pass-12",
        &head,
        vec![document("capabilities/pay.md", "pay")],
    );
    assert_eq!(result.outcome, "refused");
    assert!(result.detail.unwrap().contains("did not finish"));
    assert_eq!(result.restored, vec!["capabilities/pay.md".to_string()]);
    assert_eq!(scratch.git(&["rev-parse", "HEAD"]), head);
    // Only the signer's shell can touch the marker, after its sleep: once that shell is gone, the
    // marker never appears. A pid file that is missing or empty means the shell was stopped before
    // its first line.
    let shell = fs::read_to_string(&signer_pid)
        .ok()
        .and_then(|text| text.trim().parse::<u32>().ok());
    if let Some(shell) = shell {
        let deadline = std::time::Instant::now() + Duration::from_secs(4);
        while machine_calls::signal::process_is_signallable(shell) {
            assert!(
                std::time::Instant::now() < deadline,
                "the signer outlived its commit"
            );
            std::thread::sleep(Duration::from_millis(10));
        }
    }
    assert!(!marker.exists(), "the signer was stopped with the commit");
}

#[test]
fn a_huge_diff_is_read_only_up_to_the_ceiling() {
    let (scratch, vault) = vault_in_repository("recheck-diff-ceiling");
    fs::write(scratch.work.join("big.ts"), "start\n").unwrap();
    scratch.git(&["add", "big.ts"]);
    scratch.git(&["commit", "-qm", "big"]);
    let from = scratch.git(&["rev-parse", "HEAD"]);
    let line = format!("{}\n", "a".repeat(1023));
    let lines = DIFF_READ_CEILING / line.len() + 100;
    fs::write(scratch.work.join("big.ts"), line.repeat(lines)).unwrap();
    scratch.git(&["commit", "-qam", "bigger"]);
    let request = RecheckDiffRequest {
        commit: from,
        path: "big.ts".into(),
        earlier_names: Vec::new(),
        source: None,
    };
    let read = &git_recheck_diffs(vault, vec![request], 10).unwrap()[0];
    assert!(read.cut);
    assert!(read.lines < lines, "{} lines were read", read.lines);
    assert_eq!(read.diff.as_ref().unwrap().lines().count(), 10);
}

/// A rename row carries its source name as a second field; read as a row of its own, the source
/// `zz/one.md` lost its first three bytes and named the untouched `one.md` as changed.
#[test]
fn a_renamed_files_source_name_marks_no_other_path_changed() {
    let scratch = Scratch::new("recheck-uncommitted-rename");
    fs::create_dir_all(scratch.work.join("zz")).unwrap();
    scratch.commit("zz/one.md", "moved");
    scratch.git(&["mv", "zz/one.md", "new.md"]);
    let named = git_uncommitted_paths(
        scratch.vault(),
        Vec::new(),
        vec!["one.md".into(), "zz/one.md".into(), "new.md".into()],
        None,
    )
    .unwrap();
    assert_eq!(
        named.changed,
        vec!["zz/one.md".to_string(), "new.md".to_string()]
    );
}

const NEWER_JOURNAL: &[u8] =
    include_bytes!("../../../../tests/fixtures/format-plus-one/recheck-pending/journal.json");

#[test]
fn a_newer_recheck_journal_is_kept_as_it_is() {
    let (scratch, vault) = vault_in_repository("recheck-newer-journal");
    let opened = journaled(&scratch, &vault);
    let journal = opened.journal.clone().unwrap();
    fs::create_dir_all(journal.parent().unwrap()).unwrap();
    fs::write(&journal, NEWER_JOURNAL).unwrap();
    assert!(recover_run(&a_turn(), &opened).unwrap().is_none());
    assert_eq!(fs::read(&journal).unwrap(), NEWER_JOURNAL);

    let head = scratch.git(&["rev-parse", "HEAD"]).trim().to_string();
    let refused = commit_documents(
        &a_turn(),
        &opened,
        RunIds {
            round: "round-2",
            pass: "pass-2",
        },
        &head,
        "docs: recheck concepts against the code",
        vec![document("capabilities/pay.md", "pay")],
        || {},
    )
    .unwrap_err();
    assert!(refused.contains("newer Atlas"), "{refused}");
    assert_eq!(fs::read(&journal).unwrap(), NEWER_JOURNAL);
    assert_eq!(
        read(&scratch, "docs/capabilities/pay.md"),
        STALE.replace("Pay", "pay")
    );
}

/// Another program holds the journal of a run Atlas quit: the reader itself fails, on every system.
#[test]
fn a_left_run_whose_journal_cannot_be_read_is_neither_written_over_nor_taken_for_none() {
    let (scratch, vault) = vault_in_repository("recheck-unread-journal");
    let opened = journaled(&scratch, &vault);
    let journal = opened.journal.clone().unwrap();
    let left = br#"{"roundId":"round-1","passId":"pass-4","documents":[]}"#;
    fs::create_dir_all(journal.parent().unwrap()).unwrap();
    fs::write(&journal, left).unwrap();
    let head = scratch.git(&["rev-parse", "HEAD"]).trim().to_string();

    let in_use = ::confined_files::fault_points::FaultRun::unreadable(&journal);
    let refused = commit_documents(
        &a_turn(),
        &opened,
        RunIds {
            round: "round-2",
            pass: "pass-2",
        },
        &head,
        "docs: recheck concepts against the code",
        vec![document("capabilities/pay.md", "pay")],
        || {},
    );
    assert!(refused.is_err());
    assert!(recover_run(&a_turn(), &opened).is_err());
    drop(in_use);

    assert_eq!(fs::read(&journal).unwrap(), left);
    assert_eq!(
        read(&scratch, "docs/capabilities/pay.md"),
        STALE.replace("Pay", "pay")
    );
    let recovered = recover_run(&a_turn(), &opened).unwrap().unwrap();
    assert_eq!(recovered.round_id, "round-1");
}

#[test]
fn a_damaged_recheck_journal_is_set_aside_and_never_deleted() {
    let (scratch, vault) = vault_in_repository("recheck-damaged-journal");
    let opened = journaled(&scratch, &vault);
    let journal = opened.journal.clone().unwrap();
    fs::create_dir_all(journal.parent().unwrap()).unwrap();
    fs::write(&journal, b"{ cut short").unwrap();
    assert!(recover_run(&a_turn(), &opened).unwrap().is_none());
    assert!(!journal.exists());
    let aside: Vec<Vec<u8>> = fs::read_dir(journal.parent().unwrap())
        .unwrap()
        .flatten()
        .map(|entry| fs::read(entry.path()).unwrap())
        .collect();
    assert_eq!(aside, vec![b"{ cut short".to_vec()]);
}

#[test]
fn a_commit_before_recovery_keeps_a_damaged_journal_and_an_unfinished_run() {
    let (scratch, vault) = vault_in_repository("recheck-commit-before-recovery");
    let opened = journaled(&scratch, &vault);
    let journal = opened.journal.clone().unwrap();
    let folder = journal.parent().unwrap().to_path_buf();
    fs::create_dir_all(&folder).unwrap();
    let commit = |pass: &str| {
        let head = scratch.git(&["rev-parse", "HEAD"]).trim().to_string();
        commit_documents(
            &a_turn(),
            &opened,
            RunIds {
                round: "round-2",
                pass,
            },
            &head,
            "docs: recheck concepts against the code",
            vec![document("capabilities/pay.md", "pay")],
            || {},
        )
    };

    let unfinished = br#"{"roundId":"round-1","passId":"pass-1","documents":[]}"#;
    fs::write(&journal, unfinished).unwrap();
    let refused = commit("pass-2").unwrap_err();
    assert!(refused.contains("did not finish"), "{refused}");
    assert_eq!(fs::read(&journal).unwrap(), unfinished);

    fs::write(&journal, b"{ cut short").unwrap();
    assert!(commit("pass-3").is_ok());
    let held: Vec<Vec<u8>> = fs::read_dir(&folder)
        .unwrap()
        .flatten()
        .map(|entry| fs::read(entry.path()).unwrap())
        .collect();
    assert_eq!(held, vec![b"{ cut short".to_vec()]);
}

/// As a tool that encrypts files in Git leaves it, with letters shifted instead.
#[test]
fn a_document_only_the_repository_filters_holds_the_run_and_its_undo_before_any_is_written() {
    let (scratch, vault) = vault_in_repository("recheck-filter");
    let journal = journaled(&scratch, &vault);
    let run = committed_run(&scratch, &vault);
    let before = scratch.git(&["rev-parse", "HEAD"]);
    let refund = read(&scratch, "docs/capabilities/refund.md");
    let ship = read(&scratch, "docs/capabilities/ship.md");
    scratch.git(&["config", "filter.shift.clean", "tr a-z b-za"]);
    scratch.git(&["config", "filter.shift.smudge", "tr b-za a-z"]);
    fs::create_dir(scratch.work.join(".git/info")).unwrap();
    fs::write(
        scratch.work.join(".git/info/attributes"),
        "docs/capabilities/refund.md filter=shift\n",
    )
    .unwrap();

    let undone = undo_run(
        &a_turn(),
        &journal,
        &run,
        vec!["capabilities/refund.md".into()],
        "docs: undo",
        || {},
    )
    .unwrap();
    assert_eq!(undone.outcome, "held", "{undone:?}");
    assert_eq!(undone.hold, Some(git_hold_of(FILTER_HOLD)));

    let marked = |path: &str, text: &str| RecheckDocument {
        path: path.into(),
        before: text.into(),
        after: format!("{text}More.\n"),
    };
    let result = commit(
        &journal,
        "pass-2",
        &before,
        vec![
            marked("capabilities/ship.md", &ship),
            marked("capabilities/refund.md", &refund),
        ],
    );
    assert_eq!(result.outcome, "held", "{result:?}");
    assert_eq!(
        result.hold.map(|hold| hold.detail).as_deref(),
        Some(FILTER_HOLD)
    );
    assert!(journal_is_empty(&journal));
    assert_eq!(scratch.git(&["rev-parse", "HEAD"]), before);
    assert_eq!(read(&scratch, "docs/capabilities/ship.md"), ship);
    assert_eq!(read(&scratch, "docs/capabilities/refund.md"), refund);
}

/// Told of the document `path`, Git no longer shows an edit of it.
fn assume_unchanged(scratch: &Scratch, path: &str) {
    scratch.git(&["update-index", "--assume-unchanged", path]);
}

#[test]
fn a_run_leaves_a_document_whose_edit_status_does_not_show() {
    let (scratch, vault) = vault_in_repository("recheck-unseen-edit");
    let own = "A person added this.\n";
    let mut edited = document("capabilities/pay.md", "pay");
    edited.before.push_str(own);
    edited.after.push_str(own);
    assume_unchanged(&scratch, "docs/capabilities/pay.md");
    assume_unchanged(&scratch, "docs/capabilities/refund.md");
    fs::write(
        scratch.work.join("docs/capabilities/pay.md"),
        &edited.before,
    )
    .unwrap();
    assert_eq!(scratch.git(&["status", "--porcelain"]), "");
    let named = git_uncommitted_paths(
        vault.clone(),
        vec![
            "capabilities/pay.md".into(),
            "capabilities/refund.md".into(),
        ],
        Vec::new(),
        None,
    )
    .unwrap();
    assert_eq!(named.changed, vec!["capabilities/pay.md".to_string()]);

    let head = scratch.git(&["rev-parse", "HEAD"]);
    let own_text = edited.before.clone();
    let result = commit(
        &journaled(&scratch, &vault),
        "pass-1",
        &head,
        vec![edited, document("capabilities/refund.md", "refund")],
    );
    assert_eq!(result.outcome, "committed");
    assert_eq!(
        result.changed_meanwhile,
        vec!["capabilities/pay.md".to_string()]
    );
    assert_eq!(
        scratch.git(&["diff-tree", "--no-commit-id", "--name-only", "-r", "HEAD"]),
        "docs/capabilities/refund.md"
    );
    assert_eq!(read(&scratch, "docs/capabilities/pay.md"), own_text);
}

#[test]
fn an_undo_leaves_a_document_whose_edit_status_does_not_show() {
    let (scratch, vault) = vault_in_repository("recheck-unseen-undo");
    let run = committed_run(&scratch, &vault);
    assume_unchanged(&scratch, "docs/capabilities/refund.md");
    fs::write(
        scratch.work.join("docs/capabilities/refund.md"),
        "edited after the run\n",
    )
    .unwrap();
    let undo = git_recheck_undo(
        vault,
        run,
        vec![
            "capabilities/pay.md".into(),
            "capabilities/refund.md".into(),
        ],
        "docs: undo a recheck".into(),
    )
    .unwrap();
    assert_eq!(undo.undone, vec!["capabilities/pay.md".to_string()]);
    assert_eq!(undo.skipped, vec!["capabilities/refund.md".to_string()]);
    assert_eq!(
        read(&scratch, "docs/capabilities/refund.md"),
        "edited after the run\n"
    );
}

/// The text Atlas wrote is itself an edit status does not show.
#[test]
fn an_unfinished_run_is_put_back_in_a_document_git_assumes_unchanged() {
    let (scratch, vault) = vault_in_repository("recheck-unseen-recover");
    let opened = journaled(&scratch, &vault);
    let pay = document("capabilities/pay.md", "pay");
    assume_unchanged(&scratch, "docs/capabilities/pay.md");
    fs::write(scratch.work.join("docs/capabilities/pay.md"), &pay.after).unwrap();
    opened
        .write_pending(PendingRun {
            round_id: "round-1".into(),
            pass_id: "pass-4".into(),
            documents: vec![pay.clone()],
        })
        .unwrap();
    let recovered = recover_run(&a_turn(), &opened).unwrap().unwrap();
    assert_eq!(recovered.restored, vec!["capabilities/pay.md".to_string()]);
    assert_eq!(read(&scratch, "docs/capabilities/pay.md"), pay.before);
}

/// A document outside the folder that the repository filters was only touched, and one of the folder
/// is assumed unchanged and is so.
#[test]
fn a_run_beside_a_filtered_file_goes_on_past_a_document_git_assumes_unchanged() {
    let (scratch, vault) = vault_in_repository("recheck-unseen-filter");
    scratch.git(&["config", "filter.shift.clean", "tr a-z b-za"]);
    scratch.git(&["config", "filter.shift.smudge", "tr b-za a-z"]);
    fs::create_dir(scratch.work.join(".git/info")).unwrap();
    fs::write(
        scratch.work.join(".git/info/attributes"),
        "plan.key filter=shift\n",
    )
    .unwrap();
    scratch.commit("plan.key", "the plan\n");
    assert_eq!(
        scratch.git(&["cat-file", "blob", "HEAD:plan.key"]),
        "uif qmbo"
    );
    let touched = || {
        fs::File::options()
            .append(true)
            .open(scratch.work.join("plan.key"))
            .and_then(|file| {
                file.set_modified(std::time::SystemTime::now() - Duration::from_secs(60))
            })
            .unwrap();
    };
    touched();
    assume_unchanged(&scratch, "docs/capabilities/pay.md");

    let named = git_uncommitted_paths(
        vault.clone(),
        vec!["capabilities/pay.md".into()],
        Vec::new(),
        None,
    )
    .unwrap();
    assert!(named.changed.is_empty());
    let head = scratch.git(&["rev-parse", "HEAD"]);
    let result = commit(
        &journaled(&scratch, &vault),
        "pass-1",
        &head,
        vec![document("capabilities/pay.md", "pay")],
    );
    assert_eq!(result.outcome, "committed", "{result:?}");
    touched();
    let undo = git_recheck_undo(
        vault,
        result.commit.unwrap(),
        result.written,
        "docs: undo".into(),
    )
    .unwrap();
    assert_eq!(undo.outcome, "undone", "{undo:?}");
    assert_eq!(
        scratch.git(&["cat-file", "blob", "HEAD:plan.key"]),
        "uif qmbo"
    );
}

#[test]
fn a_document_whose_name_the_disk_keeps_decomposed_is_committed_and_undone() {
    let (scratch, vault) = vault_in_repository("recheck-decomposed-name");
    let name = "capabilities/\u{1100}\u{1167}\u{11af}\u{110c}\u{1166}.md";
    fs::write(
        scratch.work.join("docs").join(name),
        STALE.replace("Pay", "pay"),
    )
    .unwrap();
    scratch.git(&["add", "docs"]);
    scratch.git(&["commit", "-qm", "a decomposed name"]);
    let head = scratch.git(&["rev-parse", "HEAD"]);
    let opened = journaled(&scratch, &vault);
    let result = commit(&opened, "pass-1", &head, vec![document(name, "pay")]);
    assert_eq!(result.outcome, "committed");
    let undo = undo_run(
        &a_turn(),
        &opened,
        &result.commit.unwrap(),
        result.written,
        "docs: undo",
        || {},
    )
    .unwrap();
    assert_eq!(undo.undone, [name]);
    assert_eq!(
        read(&scratch, &format!("docs/{name}")),
        STALE.replace("Pay", "pay")
    );
}

#[test]
fn a_moved_file_is_compared_with_what_it_was_under_its_earlier_name() {
    let (scratch, vault) = vault_in_repository("recheck-diff-moved");
    let text = |last: &str| format!("one\ntwo\nthree\nfour\nfive\nsix\nseven\n{last}\n");
    let commit = |message: &str| {
        scratch.git(&["add", "-A"]);
        scratch.git(&["commit", "-qm", message]);
        scratch.git(&["rev-parse", "HEAD"])
    };
    fs::write(scratch.work.join("pay.ts"), text("once")).unwrap();
    let from = commit("code");
    fs::remove_file(scratch.work.join("pay.ts")).unwrap();
    fs::write(scratch.work.join("charge.ts"), text("twice")).unwrap();
    commit("move and change");
    let request = |earlier: &str| RecheckDiffRequest {
        commit: from.clone(),
        path: "charge.ts".into(),
        earlier_names: vec![earlier.into()],
        source: None,
    };
    let diffs =
        git_recheck_diffs(vault, vec![request("pay.ts"), request(".env.local")], 50).unwrap();
    let changed: Vec<&str> = diffs[0]
        .diff
        .as_deref()
        .unwrap()
        .lines()
        .filter(|line| line.starts_with(['+', '-']))
        .filter(|line| !line.starts_with("+++") && !line.starts_with("---"))
        .collect();
    assert_eq!(changed, ["-once", "+twice"]);
    assert!(diffs[1].refused, "a secret earlier name sends nothing");
}

/// Git pairs files by likeness: it calls this one new, and with another file under the old name it
/// would print that one too.
#[test]
fn a_moved_file_that_changed_much_is_still_compared_with_what_it_was() {
    let (scratch, vault) = vault_in_repository("recheck-diff-moved-far");
    let commit = |files: &[(&str, String)]| {
        for (name, text) in files {
            fs::write(scratch.work.join(name), text).unwrap();
        }
        scratch.git(&["add", "-A"]);
        scratch.git(&["commit", "-qm", "code"]);
        scratch.git(&["rev-parse", "HEAD"])
    };
    let lines = |word: &str| (0..20).map(|n| format!("{word} {n}\n")).collect::<String>();
    let from = commit(&[("pay.ts", format!("kept\n{}", lines("old")))]);
    fs::remove_file(scratch.work.join("pay.ts")).unwrap();
    commit(&[("charge.ts", format!("kept\n{}", lines("new")))]);
    commit(&[("pay.ts", "someone else\n".into())]);
    let request = RecheckDiffRequest {
        commit: from,
        path: "charge.ts".into(),
        earlier_names: vec!["pay.ts".into()],
        source: None,
    };
    let diffs = git_recheck_diffs(vault, vec![request], 100).unwrap();
    let diff = diffs[0].diff.as_deref().unwrap();
    assert!(diff.contains("\n kept\n"), "{diff}");
    assert!(diff.contains("\n-old 0\n") && diff.contains("\n+new 0\n"));
    assert!(!diff.contains("someone else"));
}

#[test]
fn a_name_the_file_had_before_the_compared_commit_withholds_nothing() {
    let (scratch, vault) = vault_in_repository("recheck-diff-moved-before");
    let commit = |text: &str| {
        fs::write(scratch.work.join("pay.ts"), text).unwrap();
        scratch.git(&["add", "-A"]);
        scratch.git(&["commit", "-qm", "code"]);
        scratch.git(&["rev-parse", "HEAD"])
    };
    let from = commit("once\n");
    commit("twice\n");
    let request = RecheckDiffRequest {
        commit: from,
        path: "pay.ts".into(),
        earlier_names: vec!["départ.ts".into()],
        source: None,
    };
    let diffs = git_recheck_diffs(vault, vec![request], 50).unwrap();
    assert!(!diffs[0].refused);
    assert!(diffs[0].diff.as_deref().unwrap().contains("+twice"));
}

/// In a partial clone or a damaged repository a text can be missing beside a secret one that moved,
/// so where that one went is unknown, and no file of the change is sent.
#[test]
fn a_text_missing_beside_a_moved_secret_withholds_every_file() {
    let (scratch, vault) = vault_in_repository("recheck-missing-text");
    let secret = (0..12).map(|n| format!("KEY_{n}=a value of its own {n}\n"));
    fs::write(scratch.work.join(".env"), secret.collect::<String>()).unwrap();
    fs::write(scratch.work.join("pay.ts"), "export const pay = 1;\n").unwrap();
    scratch.git(&["add", "-f", ".env", "pay.ts"]);
    scratch.git(&["commit", "-qm", "pay"]);
    let from = scratch.git(&["rev-parse", "HEAD"]);
    let secret = scratch.git(&["rev-parse", "HEAD:.env"]);
    let commit = |entries: &[[&str; 3]], gone: &str| {
        scratch.git(&["update-index", "--force-remove", gone]);
        for [mode, id, name] in entries {
            scratch.git(&["update-index", "--add", "--cacheinfo", mode, id, name]);
        }
        let tree = scratch.git(&["write-tree", "--missing-ok"]);
        let next = scratch.git(&["commit-tree", &tree, "-p", "HEAD", "-m", "next"]);
        scratch.git(&["update-ref", "HEAD", &next]);
    };
    let ask = || {
        let request = RecheckDiffRequest {
            commit: from.clone(),
            path: "pay.ts".into(),
            earlier_names: Vec::new(),
            source: None,
        };
        git_recheck_diffs(vault.clone(), vec![request], 10)
            .unwrap()
            .remove(0)
            .refused
    };
    fs::write(scratch.work.join("pay.ts"), "export const pay = 2;\n").unwrap();
    let pay = scratch.git(&["hash-object", "-w", "pay.ts"]);
    commit(&[["100644", &pay, "pay.ts"]], "pay.ts");
    assert!(!ask());
    let missing = "1".repeat(secret.len());
    commit(&[["100644", &missing, "other.txt"]], ".env");
    commit(&[["100644", &secret, ".env"]], "other.txt");
    assert!(ask());
}

/// The code a document was checked against can lie on a branch that is not checked out, and what was
/// secret there is in none of the commits up to the one that is.
#[test]
fn a_secret_moved_on_a_branch_that_is_not_checked_out_is_withheld() {
    let (scratch, vault) = vault_in_repository("recheck-diff-other-branch");
    let commit = |files: &[(&str, &str)]| {
        for (name, text) in files {
            fs::write(scratch.work.join(name), text).unwrap();
        }
        scratch.git(&["add", "-Af"]);
        scratch.git(&["commit", "-qm", "code"]);
        scratch.git(&["rev-parse", "HEAD"])
    };
    let base = commit(&[("pay.ts", "pay\n"), ("tax.ts", "tax\n")]);
    commit(&[(".env", "a value of its own\n")]);
    fs::rename(scratch.work.join(".env"), scratch.work.join("pay.ts")).unwrap();
    let from = commit(&[("tax.ts", "more tax\n")]);
    scratch.git(&["checkout", "-q", "--detach", &base]);
    let ask = |also: &str| {
        let request = |path: &str| RecheckDiffRequest {
            commit: from.clone(),
            path: path.into(),
            earlier_names: Vec::new(),
            source: None,
        };
        let asked = vec![request("pay.ts"), request("tax.ts")];
        let diffs = git_recheck_diffs(vault.clone(), asked, 50).unwrap();
        assert!(diffs[0].refused && diffs[0].diff.is_none(), "{also}");
        let tax = diffs[1].diff.as_deref().unwrap();
        assert!(tax.contains("-more tax"), "{also}: {tax}");
    };
    ask("back at the commit both have");
    commit(&[("other.ts", "other\n")]);
    ask("on a branch of its own");
}

/// The commit a document was checked at can come after a secret file took an ordinary name. What was
/// secret then is still so when a later commit takes it out.
#[test]
fn a_secret_that_was_renamed_before_the_compared_commit_is_withheld() {
    let (scratch, vault) = vault_in_repository("recheck-diff-renamed-before");
    let commit = |files: &[(&str, String)]| {
        for (name, text) in files {
            fs::write(scratch.work.join(name), text).unwrap();
        }
        scratch.git(&["add", "-Af"]);
        scratch.git(&["commit", "-qm", "code"]);
        scratch.git(&["rev-parse", "HEAD"])
    };
    let rename = |from: &str, to: &str| {
        fs::rename(scratch.work.join(from), scratch.work.join(to)).unwrap();
    };
    let with = |first: &str, last: &str| {
        let plain: String = (0..12).map(|n| format!("plain text {n}\n")).collect();
        format!("{first}\n{plain}{last}\n")
    };
    let secret = "a value of its own";
    commit(&[(".env", with(secret, "end")), ("tax.ts", "tax\n".into())]);
    rename(".env", "first.ts");
    commit(&[]);
    rename("first.ts", "pay.ts");
    let from = commit(&[]);
    let ask = |name: &str| {
        let request = RecheckDiffRequest {
            commit: from.clone(),
            path: name.into(),
            earlier_names: Vec::new(),
            source: None,
        };
        git_recheck_diffs(vault.clone(), vec![request], 50)
            .unwrap()
            .remove(0)
    };
    commit(&[
        ("pay.ts", with(secret, "more")),
        ("tax.ts", "more tax\n".into()),
    ]);
    assert!(
        ask("pay.ts").refused,
        "the lines around the change were the secret file's too"
    );
    commit(&[("pay.ts", with("nothing", "end"))]);
    let pay = ask("pay.ts");
    assert!(pay.refused && pay.diff.is_none());
    assert!(ask("tax.ts").diff.unwrap().contains("+more tax"));
}

/// Git follows one side of a merge by a name that stands there at its end, and an earlier name of the
/// file stands nowhere.
#[test]
fn a_secret_renamed_twice_on_a_merged_branch_is_withheld() {
    let (scratch, vault) = vault_in_repository("recheck-diff-renamed-on-a-branch");
    let write = |name: &str, text: &str| fs::write(scratch.work.join(name), text).unwrap();
    let commit = || {
        scratch.git(&["add", "-Af"]);
        scratch.git(&["commit", "-qm", "code"]);
    };
    let rename = |from: &str, to: &str| {
        fs::rename(scratch.work.join(from), scratch.work.join(to)).unwrap();
        commit();
    };
    let plain: String = (0..12).map(|n| format!("plain text {n}\n")).collect();
    write(".env", &format!("a value of its own\n{plain}"));
    commit();
    let trunk = scratch.git(&["rev-parse", "--abbrev-ref", "HEAD"]);
    scratch.git(&["switch", "-qc", "side"]);
    rename(".env", "first.ts");
    rename("first.ts", "pay.ts");
    scratch.git(&["switch", "-q", trunk.trim()]);
    write("tax.ts", "tax\n");
    commit();
    scratch.git(&["merge", "-q", "--no-ff", "-m", "merge", "side"]);
    let from = scratch.git(&["rev-parse", "HEAD"]);
    write("pay.ts", &format!("nothing\n{plain}"));
    commit();
    let request = RecheckDiffRequest {
        commit: from.trim().into(),
        path: "pay.ts".into(),
        earlier_names: Vec::new(),
        source: None,
    };
    let pay = git_recheck_diffs(vault, vec![request], 50)
        .unwrap()
        .remove(0);
    assert!(pay.refused && pay.diff.is_none());
}

/// Code can stand once under a name that says secret. Its lines are looked for in that file, and are
/// no reason to withhold another one of the same request, whichever is asked first.
#[test]
fn what_one_file_came_from_withholds_no_other_file() {
    let (scratch, vault) = vault_in_repository("recheck-diff-came-from-one");
    let write = |name: &str, text: &str| fs::write(scratch.work.join(name), text).unwrap();
    let commit = || {
        scratch.git(&["add", "-Af"]);
        scratch.git(&["commit", "-qm", "code"]);
        scratch.git(&["rev-parse", "HEAD"]).trim().to_string()
    };
    let plain: String = (0..12).map(|n| format!("plain text {n}\n")).collect();
    write(".env", &format!("connect(server, administrator);\n{plain}"));
    write("tax.ts", "tax\n");
    commit();
    fs::rename(scratch.work.join(".env"), scratch.work.join("pay.ts")).unwrap();
    let from = commit();
    write("pay.ts", &format!("nothing\n{plain}"));
    write("tax.ts", "connect(server, administrator);\n");
    commit();
    let request = |name: &str| RecheckDiffRequest {
        commit: from.clone(),
        path: name.into(),
        earlier_names: Vec::new(),
        source: None,
    };
    for order in [["pay.ts", "tax.ts"], ["tax.ts", "pay.ts"]] {
        let asked = order.iter().map(|name| request(name)).collect();
        for told in git_recheck_diffs(vault.clone(), asked, 50).unwrap() {
            assert_eq!(
                told.refused,
                told.path == "pay.ts",
                "{order:?} {}",
                told.path
            );
        }
    }
}
