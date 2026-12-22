//! A filter only the repository's own config names never runs here, so a run that would store or
//! write a file through it is refused before `git` starts, and `git` itself stops where that check
//! was too early. The stand-in for a tool that encrypts shifts letters with `tr`. A filter of the
//! person's own config keeps running, and one that changes nothing at one end refuses nothing there.

mod support;

use std::ffi::OsString;
use std::path::{Path, PathBuf};

use hardened_git::{
    Filtered, GitInvocation, GitOutput, GitRunError, HardeningError, filtered_files,
    replaces_a_filter, run_git,
};
use support::{TempDir, isolated_environment, new_repository, plain_git};

const CLEAN: &str = "tr a-z b-za";
const SMUDGE: &str = "tr b-za a-z";
const PLAIN: &str = "secret\n";
const STORED: &str = "tfdsfu";

type Environment = Vec<(OsString, OsString)>;

fn run_in(cwd: &Path, args: &[&str], environment: Environment) -> Result<GitOutput, GitRunError> {
    let owned: Vec<String> = args.iter().map(ToString::to_string).collect();
    let mut invocation = GitInvocation::new(cwd, &owned);
    invocation.network = args.first() == Some(&"pull");
    invocation.environment = Some(environment);
    run_git(invocation)
}

fn run(cwd: &Path, args: &[&str]) -> Result<GitOutput, GitRunError> {
    run_in(cwd, args, isolated_environment())
}

#[track_caller]
fn succeeds(cwd: &Path, args: &[&str]) -> String {
    let output = run(cwd, args).expect("git starts");
    assert!(output.success(), "{args:?}: {}", output.stderr_text());
    output.stdout_text()
}

#[track_caller]
fn refused(cwd: &Path, args: &[&str], files: &[&str]) {
    let answer = run(cwd, args);
    assert!(
        matches!(
            &answer,
            Err(GitRunError::Hardening(HardeningError::FilterReplaced(names))) if names == files
        ),
        "{args:?}: {answer:?}"
    );
}

fn write(repo: &Path, name: &str, text: &str) {
    let file = repo.join(name);
    std::fs::create_dir_all(file.parent().expect("folder")).expect("folder");
    std::fs::write(file, text).expect("write");
}

fn text(repo: &Path, name: &str) -> String {
    std::fs::read_to_string(repo.join(name)).expect("read")
}

/// Older than the index `git` then writes, so it takes the files for unchanged without a look at
/// their content.
fn settle(repo: &Path) {
    let earlier = std::time::SystemTime::now() - std::time::Duration::from_secs(60);
    for name in plain_git(repo, &["ls-files", "-z"]).split_terminator('\0') {
        set_time(repo, name, earlier);
    }
    plain_git(repo, &["update-index", "-q", "--refresh"]);
}

fn set_time(repo: &Path, name: &str, time: std::time::SystemTime) {
    std::fs::File::options()
        .append(true)
        .open(repo.join(name))
        .and_then(|file| file.set_modified(time))
        .expect("time");
}

fn commit(repo: &Path, files: &[(&str, &str)]) {
    for (name, text) in files {
        write(repo, name, text);
    }
    plain_git(repo, &["add", "-A"]);
    plain_git(repo, &["commit", "-qm", "step"]);
    settle(repo);
}

/// `plan.secret` passes through `filter.<name>` with these settings, `open.md` through nothing.
fn repository(base: &TempDir, settings: &[(&str, &str)]) -> PathBuf {
    let repo = new_repository(base, "repo");
    for (key, value) in settings {
        plain_git(&repo, &["config", &format!("filter.shift.{key}"), value]);
    }
    commit(
        &repo,
        &[
            (".gitattributes", "*.secret filter=shift\n"),
            ("plan.secret", PLAIN),
            ("open.md", "open\n"),
        ],
    );
    repo
}

const ENCRYPTS: [(&str, &str); 3] = [("clean", CLEAN), ("smudge", SMUDGE), ("required", "true")];

#[test]
fn a_run_that_would_store_or_write_a_filtered_file_does_not_start() {
    let base = TempDir::new("filter-verbs");
    let repo = repository(&base, &ENCRYPTS);
    assert_eq!(
        plain_git(&repo, &["show", "HEAD:plan.secret"]).trim(),
        STORED
    );
    let elsewhere = base.join("elsewhere");
    let elsewhere = elsewhere.to_str().expect("text");
    write(&repo, "plan.secret", "edited\n");
    let index = || std::fs::read(repo.join(".git/index")).expect("index");
    let before = index();
    for args in [
        &["add", "--", "plan.secret"][..],
        &["add", "-A", "--", "."],
        &["commit", "-m", "x", "--", "."],
        &["commit", "-m", "x", "--", "plan.secret"],
        &["commit", "-am", "x"],
        &[
            "restore",
            "--source=HEAD",
            "--staged",
            "--worktree",
            "--",
            "plan.secret",
        ],
        &["checkout", "HEAD", "--", "."],
        &["checkout", "--", "plan.secret"],
        &["worktree", "add", "-q", "-b", "new", elsewhere, "HEAD"],
        // Verbs nobody listed.
        &["stash", "push"],
        &["switch", "--detach"],
        &["pull", "--no-rebase"],
    ] {
        refused(&repo, args, &["plan.secret"]);
    }
    assert_eq!(index(), before);
    assert_eq!(text(&repo, "plan.secret"), "edited\n");
    assert!(!base.join("elsewhere").exists());
    assert_eq!(plain_git(&repo, &["branch", "--list", "new"]), "");
}

#[test]
fn a_run_beside_a_filtered_file_does_what_it_did() {
    let base = TempDir::new("filter-beside");
    let repo = repository(&base, &ENCRYPTS);
    commit(&repo, &[("docs/note.md", "one\n")]);
    // Both looks `git` takes: a file of another size, and one whose content it must compare.
    for secret in ["edited\n", PLAIN] {
        write(&repo, "plan.secret", secret);
        write(&repo, "docs/note.md", &format!("beside {secret}"));
        write(&repo, "docs/new.md", secret);
        succeeds(&repo, &["add", "--", "docs/new.md"]);
        succeeds(&repo, &["commit", "-qm", "x", "--", "docs"]);
        assert_eq!(plain_git(&repo, &["show", "HEAD:docs/new.md"]), secret);
        write(&repo, "open.md", "a mistake\n");
        succeeds(
            &repo,
            &[
                "restore",
                "--source=HEAD",
                "--staged",
                "--worktree",
                "--",
                "open.md",
            ],
        );
        assert_eq!(text(&repo, "open.md"), "open\n");
        assert_eq!(text(&repo, "plan.secret"), secret);
    }
    assert_eq!(
        plain_git(&repo, &["show", "HEAD:plan.secret"]).trim(),
        STORED
    );
}

/// `git lfs install --local` leaves all four settings. No value takes a `process` back, and `git`
/// stops at a required filter that started nothing, so a look at the files needs that turned off.
#[test]
fn a_required_process_filter_stops_a_commit_and_no_look_at_the_files() {
    let base = TempDir::new("filter-process");
    let repo = repository(&base, &ENCRYPTS);
    plain_git(&repo, &["config", "filter.shift.process", "a-program"]);
    set_time(&repo, "plan.secret", std::time::SystemTime::now());
    assert_eq!(
        succeeds(&repo, &["status", "--porcelain"]),
        " M plan.secret\n"
    );
    succeeds(&repo, &["diff", "HEAD"]);
    refused(&repo, &["commit", "-m", "x", "--", "."], &["plan.secret"]);
    refused(&repo, &["checkout", "HEAD", "--", "."], &["plan.secret"]);
}

/// A tool that only strips what it stores (`nbstripout` leaves `smudge = cat`) writes files as `git`
/// does without it.
#[test]
fn a_filter_that_changes_nothing_when_a_file_is_written_refuses_no_write() {
    let base = TempDir::new("filter-clean-only");
    for smudge in [&[][..], &[("smudge", "cat")]] {
        let mut settings = vec![("clean", CLEAN)];
        settings.extend(smudge);
        let folder = TempDir::new("filter-clean-only-repo");
        let repo = repository(&folder, &settings);
        write(&repo, "plan.secret", "edited\n");
        refused(&repo, &["add", "--", "plan.secret"], &["plan.secret"]);
        succeeds(&repo, &["checkout", "HEAD", "--", "plan.secret"]);
        assert_eq!(text(&repo, "plan.secret").trim(), STORED);
        let new = base.join(&format!("tree-{}", settings.len()));
        succeeds(
            &repo,
            &[
                "worktree",
                "add",
                "-q",
                "--detach",
                new.to_str().expect("text"),
                "HEAD",
            ],
        );
    }
}

/// Without a program for a required filter `git` refuses the file itself.
#[test]
fn a_required_filter_without_a_program_is_not_passed_on() {
    let base = TempDir::new("filter-required-only");
    let repo = repository(&base, &[]);
    plain_git(&repo, &["config", "filter.shift.required", "true"]);
    write(&repo, "plan.secret", "edited\n");
    refused(&repo, &["add", "--", "plan.secret"], &["plan.secret"]);
}

/// The environment whose global config is `text`.
fn with_global_config(base: &TempDir, text: &str) -> Environment {
    let file = base.join("global.cfg");
    std::fs::write(&file, text).expect("global config");
    let mut environment = isolated_environment();
    environment.retain(|(name, _)| name != "GIT_CONFIG_GLOBAL");
    environment.push(("GIT_CONFIG_GLOBAL".into(), file.into()));
    environment
}

#[test]
fn a_filter_the_persons_own_config_names_stores_and_writes_as_before() {
    let base = TempDir::new("filter-own");
    let own = format!("[filter \"shift\"]\n\tclean = {CLEAN}\n\tsmudge = {SMUDGE}\n");
    let environment = with_global_config(&base, &own);
    // The repository names another program for it, which never runs.
    let repo = repository(&base, &[]);
    plain_git(&repo, &["config", "filter.shift.clean", "echo planted"]);
    let run = |args: &[&str]| {
        let output = run_in(&repo, args, environment.clone()).expect("git starts");
        assert!(output.success(), "{args:?}: {}", output.stderr_text());
    };
    write(&repo, "plan.secret", PLAIN);
    run(&["add", "--", "plan.secret"]);
    run(&["commit", "-qm", "x", "--", "plan.secret"]);
    assert_eq!(
        plain_git(&repo, &["cat-file", "blob", "HEAD:plan.secret"]).trim(),
        STORED
    );
    write(&repo, "plan.secret", "edited\n");
    run(&[
        "restore",
        "--source=HEAD",
        "--staged",
        "--worktree",
        "--",
        "plan.secret",
    ]);
    assert_eq!(text(&repo, "plan.secret"), PLAIN);
    let names = ["plan.secret".to_string(), "open.md".to_string()];
    let ask = |question| filtered_files(&repo, &[], question, Some(environment.clone()));
    assert_eq!(ask(Filtered::Stored(&names)), Ok(vec![]));
    assert_eq!(
        ask(Filtered::StoredByAny(&names)),
        Ok(vec!["plan.secret".to_string()])
    );
}

/// The person's `clean` does not run beside the repository's `process`, and one that passes the
/// content on is no stand-in for a program of the repository's.
#[test]
fn a_persons_filter_that_cannot_stand_in_for_the_repositorys_program_is_replaced_too() {
    for (own, key, program) in [(CLEAN, "process", "a-program"), ("cat", "clean", CLEAN)] {
        let base = TempDir::new("filter-own-shadowed");
        let own = format!("[filter \"shift\"]\n\tclean = {own}\n\tsmudge = {SMUDGE}\n");
        let environment = with_global_config(&base, &own);
        let repo = repository(&base, &[]);
        plain_git(&repo, &["config", &format!("filter.shift.{key}"), program]);
        write(&repo, "plan.secret", "edited\n");
        let answer = run_in(&repo, &["add", "--", "plan.secret"], environment);
        assert!(
            matches!(
                &answer,
                Err(GitRunError::Hardening(HardeningError::FilterReplaced(_)))
            ),
            "{key}: {answer:?}"
        );
    }
}

/// What a check before the run cannot see: a file that changes after it.
#[cfg(unix)]
#[test]
fn a_file_that_changes_after_the_check_is_stopped_by_git_itself() {
    let base = TempDir::new("filter-late");
    let repo = repository(&base, &ENCRYPTS);
    write(&repo, "open.md", "open two\n");
    let args = ["commit", "-m", "x", "--", "plan.secret", "open.md"];
    let mut command =
        hardened_git::hardened_command(&repo, &args, false, Some(isolated_environment()))
            .expect("nothing filtered has changed yet");
    write(&repo, "plan.secret", "edited\n");
    let head = plain_git(&repo, &["rev-parse", "HEAD"]);
    let output = command.output().expect("git starts");
    let said = String::from_utf8_lossy(&output.stderr).into_owned();
    assert!(
        said.contains("plan.secret: clean filter 'shift' failed"),
        "{said}"
    );
    assert_eq!(plain_git(&repo, &["rev-parse", "HEAD"]), head);
}

/// Hangul in the form macOS programs save a folder's name in, letter by letter. `git` composes it
/// for the index and for `%f`, so the name a run is given is not the name a filter is told.
#[cfg(target_os = "macos")]
const DECOMPOSED: &str = "\u{1106}\u{116e}\u{11ab}\u{1109}\u{1165}";

#[cfg(target_os = "macos")]
#[test]
fn a_late_edit_below_a_folder_with_a_decomposed_name_is_stopped_too() {
    let base = TempDir::new("filter-late-decomposed");
    let repo = repository(&base, &ENCRYPTS);
    let secret = format!("{DECOMPOSED}/plan.secret");
    let open = format!("{DECOMPOSED}/open.md");
    commit(&repo, &[(&secret, PLAIN), (&open, "open\n")]);
    let tracked = plain_git(&repo, &["ls-files", "-z"]);
    assert!(!tracked.contains(DECOMPOSED), "git composes it: {tracked}");
    for pressed in [DECOMPOSED, secret.as_str()] {
        write(&repo, &open, &format!("before {pressed}\n"));
        let args = ["commit", "-m", "x", "--", pressed, open.as_str()];
        let mut command =
            hardened_git::hardened_command(&repo, &args, false, Some(isolated_environment()))
                .expect("nothing filtered has changed yet");
        write(&repo, &secret, "edited\n");
        let head = plain_git(&repo, &["rev-parse", "HEAD"]);
        let output = command.output().expect("git starts");
        assert!(!output.status.success(), "{pressed}");
        assert_eq!(plain_git(&repo, &["rev-parse", "HEAD"]), head);
        write(&repo, &secret, PLAIN);
        settle(&repo);
    }
}

/// `git commit -- <folder>` stores a file again that was taken out of the index and is still on
/// disk, ignored or not.
#[test]
fn a_file_taken_out_of_the_index_and_kept_on_disk_counts_as_stored() {
    let base = TempDir::new("filter-kept");
    let repo = repository(&base, &ENCRYPTS);
    commit(
        &repo,
        &[("docs/kept.secret", PLAIN), ("docs/gone.secret", PLAIN)],
    );
    plain_git(&repo, &["rm", "-q", "--cached", "docs/kept.secret"]);
    write(&repo, ".gitignore", "*.secret\n");
    for pressed in ["docs", "."] {
        refused(
            &repo,
            &["commit", "-m", "x", "--", pressed],
            &["docs/kept.secret"],
        );
    }
    // One that is gone from the disk as well stores nothing.
    std::fs::remove_file(repo.join("docs/kept.secret")).expect("remove");
    plain_git(&repo, &["rm", "-q", "docs/gone.secret"]);
    succeeds(&repo, &["commit", "-qm", "x", "--", "docs"]);
    assert_eq!(
        plain_git(&repo, &["ls-tree", "-r", "--name-only", "HEAD", "docs"]),
        ""
    );
}

/// `git status` says nothing of a file marked as assumed unchanged, and a commit of its folder
/// stores an edit in it all the same.
#[test]
fn an_edited_file_that_git_is_told_to_assume_unchanged_counts_as_stored() {
    let base = TempDir::new("filter-assumed");
    let repo = repository(&base, &ENCRYPTS);
    commit(
        &repo,
        &[("docs/plan.secret", PLAIN), ("docs/open.md", "open\n")],
    );
    plain_git(
        &repo,
        &["update-index", "--assume-unchanged", "docs/plan.secret"],
    );
    write(&repo, "docs/open.md", "open two\n");
    succeeds(&repo, &["commit", "-qm", "unedited", "--", "docs"]);
    write(&repo, "docs/plan.secret", "edited\n");
    write(&repo, "docs/open.md", "open three\n");
    assert_eq!(
        plain_git(&repo, &["status", "--porcelain"]),
        " M docs/open.md\n"
    );
    refused(
        &repo,
        &["commit", "-m", "x", "--", "docs"],
        &["docs/plan.secret"],
    );
}

/// The other mark, for a file left out of the checkout, keeps `git` from storing it at all.
#[test]
fn an_edited_file_marked_as_left_out_of_the_checkout_is_neither_stored_nor_refused() {
    let base = TempDir::new("filter-skipped");
    let repo = repository(&base, &ENCRYPTS);
    plain_git(&repo, &["update-index", "--skip-worktree", "plan.secret"]);
    write(&repo, "plan.secret", "edited\n");
    write(&repo, "open.md", "open two\n");
    succeeds(&repo, &["commit", "-qm", "x", "--", "."]);
    assert_eq!(
        plain_git(&repo, &["show", "HEAD:plan.secret"]).trim(),
        STORED
    );
}

/// The merge itself stores an unsaved edit, as a stash commit it can go back to.
#[test]
fn a_merge_that_would_stash_an_edited_filtered_file_does_not_start() {
    let base = TempDir::new("filter-merge");
    let repo = repository(&base, &ENCRYPTS);
    plain_git(&repo, &["switch", "-qc", "theirs"]);
    commit(&repo, &[("theirs.md", "theirs\n")]);
    plain_git(&repo, &["switch", "-q", "-"]);
    settle(&repo);
    let pull = ["pull", "-q", "--no-rebase", ".", "refs/heads/theirs"];
    write(&repo, "plan.secret", "edited\n");

    plain_git(&repo, &["switch", "-qc", "ours"]);
    plain_git(&repo, &["commit", "-qm", "ours", "--allow-empty"]);
    refused(&repo, &pull, &["plan.secret"]);
    plain_git(&repo, &["switch", "-q", "-"]);
    succeeds(&repo, &pull);
    assert_eq!(
        text(&repo, "theirs.md"),
        "theirs\n",
        "a fast-forward stores nothing"
    );
    assert_eq!(text(&repo, "plan.secret"), "edited\n");
    succeeds(&repo, &pull);
}

/// `other/plan.secret` is written only because the merge follows this side's file into the folder
/// the other side renamed.
#[test]
fn a_filtered_file_a_merge_moves_is_found_where_it_goes() {
    let base = TempDir::new("filter-merge-rename");
    let repo = repository(&base, &ENCRYPTS);
    let many: Vec<(String, String)> = (0..4)
        .map(|at| {
            (
                format!("folder/{at}.md"),
                format!("words of {at}\n").repeat(9),
            )
        })
        .collect();
    let many: Vec<(&str, &str)> = many.iter().map(|(a, b)| (a.as_str(), b.as_str())).collect();
    commit(&repo, &many);
    plain_git(&repo, &["switch", "-qc", "theirs"]);
    plain_git(&repo, &["mv", "folder", "other"]);
    plain_git(&repo, &["commit", "-qm", "rename"]);
    plain_git(&repo, &["switch", "-q", "-"]);
    commit(&repo, &[("folder/plan.secret", PLAIN)]);
    refused(
        &repo,
        &["pull", "--no-rebase", ".", "refs/heads/theirs"],
        &["other/plan.secret"],
    );
}

#[test]
fn names_come_back_as_git_spells_them_from_the_top_of_the_repository() {
    let base = TempDir::new("filter-names");
    let repo = repository(&base, &ENCRYPTS);
    let name = "docs/it's 100% 비밀.secret";
    commit(&repo, &[(name, PLAIN), ("docs/open.md", "open\n")]);
    write(&repo, name, "edited\n");
    let docs = repo.join("docs");
    refused(&docs, &["commit", "-m", "x", "--", "."], &[name]);
    refused(&repo, &["commit", "-m", "x", "--", name], &[name]);
    write(&repo, "docs/open.md", "open two\n");
    succeeds(&repo, &["commit", "-qm", "x", "--", "docs/open.md"]);
    let names = [name.to_string(), "docs/open.md".to_string()];
    let environment = || Some(isolated_environment());
    let stored = filtered_files(&repo, &[], Filtered::Stored(&names), environment());
    assert_eq!(stored, Ok(vec![name.to_string()]));
    let all = filtered_files(&repo, &[], Filtered::CheckedOut("HEAD"), environment());
    assert_eq!(all, Ok(vec![name.to_string(), "plan.secret".to_string()]));
    assert_eq!(replaces_a_filter(&repo, environment()), Ok(true));
}
