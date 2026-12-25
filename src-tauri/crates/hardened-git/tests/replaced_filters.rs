//! A filter only the repository's own config names never runs here, so a run that would store or
//! write a file through it is refused before `git` starts, and `git` itself stops where that check
//! was too early. The stand-in for a tool that encrypts shifts letters with `tr`. A filter of the
//! person's own config keeps running, and one that changes nothing at one end refuses nothing there.

mod support;

use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::process::Output;

use hardened_git::{
    Filtered, GitInvocation, GitOutput, GitRunError, HardeningError, checked_output,
    filtered_files, replaces_a_filter, run_git,
};
use support::{TempDir, for_git, isolated_environment, new_repository, plain_git};

const CLEAN: &str = "tr a-z b-za";
const SMUDGE: &str = "tr b-za a-z";
const PLAIN: &str = "secret\n";
const STORED: &str = "tfdsfu";

type Environment = Vec<(OsString, OsString)>;

fn run_in(cwd: &Path, args: &[&str], environment: Environment) -> Result<GitOutput, GitRunError> {
    let owned: Vec<String> = args.iter().map(ToString::to_string).collect();
    let mut invocation = GitInvocation::new(cwd, &owned);
    invocation.purpose = support::in_a_turn();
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
            &["worktree", "add", "-q", "--detach", &for_git(&new), "HEAD"],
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
    environment.push(("GIT_CONFIG_GLOBAL".into(), for_git(&file).into()));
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
    let mut command = hardened_git::hardened_command(
        &repo,
        &args,
        support::in_a_turn(),
        false,
        Some(isolated_environment()),
    )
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

/// The refusal a run gets that would store or write the file, whoever started it.
fn is_refused_over(answer: Result<Output, HardeningError>, file: &str) -> bool {
    matches!(answer, Err(HardeningError::FilterReplaced(files)) if files == [file])
}

#[test]
fn a_run_stopped_at_a_filtered_file_is_answered_as_one_that_did_not_start() {
    for (kind, settings, _) in kinds() {
        let base = TempDir::new("filter-late-words");
        // The tool that made the repository is not here, so `process` is named after its first commit.
        let (process, others): (Vec<_>, Vec<_>) =
            settings.into_iter().partition(|(key, _)| *key == "process");
        let repo = repository(&base, &others);
        for (_, value) in process {
            plain_git(&repo, &["config", "filter.shift.process", value]);
        }
        let args = ["add", "--", "plan.secret"];
        let mut command = hardened_git::hardened_command(
            &repo,
            &args,
            support::in_a_turn(),
            false,
            Some(isolated_environment()),
        )
        .expect("nothing filtered has changed yet");
        write(&repo, "plan.secret", "edited\n");
        let output = command.output().expect("git starts");
        let answer = checked_output(&command, output);
        assert!(is_refused_over(answer, "plan.secret"), "{kind}");
    }
}

/// A commit of `docs` with this hook before it, beside an edited `plan.secret`.
#[cfg(unix)]
fn commit_with_a_hook(repo: &Path, hook: &str) -> Result<GitOutput, GitRunError> {
    let file = repo.join(".git/hooks/pre-commit");
    std::fs::create_dir_all(file.parent().expect("folder")).expect("folder");
    std::fs::write(&file, format!("#!/bin/sh\n{hook}\n")).expect("hook");
    std::fs::set_permissions(&file, std::os::unix::fs::PermissionsExt::from_mode(0o755))
        .expect("a program");
    write(repo, "plan.secret", "output: edited\n");
    write(repo, "docs/open.md", "open two\n");
    run(repo, &["commit", "-qm", "x", "--", "docs"])
}

/// The first hook compares the file, and the second has `git` write it again, which a filter that
/// writes it as it is stored does not stop.
#[cfg(unix)]
#[test]
fn a_commit_a_hook_stops_at_a_filtered_file_names_it() {
    let compares = "git diff --exit-code >&2 || exit 1";
    let writes = "rm plan.secret; git checkout -- plan.secret || exit 1";
    for (kind, settings, _) in kinds() {
        for hook in [compares, writes] {
            if hook == writes && !settings.contains(&("smudge", SMUDGE)) {
                continue;
            }
            let base = TempDir::new("filter-hook-stops");
            let repo = repository_of(&base, &settings);
            let answer = commit_with_a_hook(&repo, hook);
            assert!(
                matches!(&answer, Err(GitRunError::Hardening(HardeningError::FilterReplaced(files))) if files == &["plan.secret"]),
                "{kind}, {hook}: {answer:?}"
            );
        }
    }
}

/// The hook goes on, so the commit does, and only what `git` says of its own is passed on.
#[cfg(unix)]
#[test]
fn a_run_that_ends_well_says_nothing_of_what_stands_in() {
    for (kind, settings, _) in kinds() {
        let base = TempDir::new("filter-hook-words");
        let repo = repository_of(&base, &settings);
        let output = commit_with_a_hook(&repo, "git diff --quiet\nexit 0").expect("git starts");
        assert!(output.success(), "{kind}");
        assert_eq!(
            output.stderr_text(),
            "fatal: plan.secret: clean filter 'shift' failed\n",
            "{kind}"
        );
    }
}

/// A filter of the person's own runs, so its failure is told in `git`'s words.
#[test]
fn a_filter_of_the_persons_own_that_fails_is_not_called_the_repositorys() {
    let base = TempDir::new("filter-own-fails");
    let own = "[filter \"shift\"]\n\tclean = false\n\trequired = true\n";
    let environment = with_global_config(&base, own);
    let repo = repository(&base, &[]);
    write(&repo, "plan.secret", "edited\n");
    let output = run_in(&repo, &["add", "--", "plan.secret"], environment).expect("git starts");
    let said = output.stderr_text();
    assert!(!output.success(), "{said}");
    assert!(said.contains("external filter 'false' failed"), "{said}");
    assert!(
        said.contains("plan.secret: clean filter 'shift' failed"),
        "{said}"
    );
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
        let mut command = hardened_git::hardened_command(
            &repo,
            &args,
            support::in_a_turn(),
            false,
            Some(isolated_environment()),
        )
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

/// `git` reads a file again on every run when it is not older than the index, as a pull or a
/// checkout leaves the files it wrote in that same second. A time ahead of any index holds that
/// state for good, so no test meets it by luck.
fn keep_as_new_as_the_index(repo: &Path) {
    let ahead = std::time::SystemTime::now() + std::time::Duration::from_secs(3600);
    for name in plain_git(repo, &["ls-files", "-z"]).split_terminator('\0') {
        set_time(repo, name, ahead);
    }
    plain_git(repo, &["update-index", "-q", "--refresh"]);
}

/// A tool that takes the output out of a notebook before it is stored.
const STRIPS: &str = "sed /output/d";

/// The keys of a filter and their values.
type Settings = Vec<(&'static str, &'static str)>;

/// Each kind of filter a tool leaves behind, and whether `git` can store an unedited file without
/// it as it is stored already.
fn kinds() -> Vec<(&'static str, Settings, bool)> {
    vec![
        ("strips", vec![("clean", STRIPS)], true),
        (
            "strips, writes as it is",
            vec![("clean", STRIPS), ("smudge", "cat"), ("required", "true")],
            true,
        ),
        ("encrypts", ENCRYPTS.to_vec(), false),
        (
            "encrypts, long running",
            [&ENCRYPTS[..], &[("process", "a-program")]].concat(),
            false,
        ),
    ]
}

/// A repository whose `plan.secret` was stored through a filter of this kind, with `docs` beside it.
fn repository_of(base: &TempDir, settings: &[(&str, &str)]) -> PathBuf {
    let at_first: Vec<_> = settings
        .iter()
        .filter(|(key, _)| *key != "process")
        .copied()
        .collect();
    let repo = repository(base, &at_first);
    commit(&repo, &[("docs/open.md", "open\n")]);
    keep_as_new_as_the_index(&repo);
    for (key, value) in settings {
        plain_git(&repo, &["config", &format!("filter.shift.{key}"), value]);
    }
    repo
}

#[test]
fn a_file_as_new_as_the_index_stops_no_run_beside_it() {
    for (kind, settings, _) in kinds() {
        let base = TempDir::new("filter-new-beside");
        let repo = repository_of(&base, &settings);
        let stored = plain_git(&repo, &["rev-parse", "HEAD:plan.secret"]);
        for (step, is_atlas_own) in [("one", false), ("two", true), ("three", false)] {
            let commits = |commit: &[&str]| {
                let own = hardened_git::as_own_run(commit);
                succeeds(&repo, if is_atlas_own { &own } else { commit });
            };
            let new = format!("docs/{step}.md");
            write(&repo, &new, step);
            succeeds(&repo, &["add", "--", &new]);
            write(&repo, "docs/open.md", step);
            commits(&["commit", "-qm", step, "--", "docs"]);
            // As a fix is committed: its bytes go into the index, and the commit takes the index.
            let id = plain_git(&repo, &["hash-object", "-w", &new]);
            let entry = format!("100644,{},open.md", id.trim());
            succeeds(&repo, &["update-index", "--cacheinfo", &entry]);
            commits(&["commit", "--quiet", "--no-verify", "--message", step]);
            assert_eq!(plain_git(&repo, &["show", "HEAD:open.md"]), step, "{kind}");
        }
        let after = plain_git(&repo, &["rev-parse", "HEAD:plan.secret"]);
        assert_eq!(after, stored, "{kind}");
        assert_eq!(text(&repo, "plan.secret"), PLAIN, "{kind}");
    }
}

/// The folder itself holds the file: one the filter leaves as it is commits, and one that cannot be
/// compared is named.
#[test]
fn a_file_as_new_as_the_index_stops_a_commit_of_its_folder_only_when_it_cannot_be_compared() {
    for (kind, settings, is_stored_as_it_is) in kinds() {
        let base = TempDir::new("filter-new-inside");
        let repo = repository_of(&base, &settings);
        write(&repo, "docs/open.md", "open two\n");
        let press = ["commit", "-qm", "x", "--", "."];
        if is_stored_as_it_is {
            succeeds(&repo, &press);
            assert_eq!(
                plain_git(&repo, &["show", "HEAD:docs/open.md"]),
                "open two\n",
                "{kind}"
            );
        } else {
            refused(&repo, &press, &["plan.secret"]);
        }
    }
}

/// Line ends and an encoding are not the filter's: they change what is on disk, not what is stored.
#[test]
fn a_file_written_with_other_line_ends_or_another_encoding_is_as_unedited_as_it_was() {
    let base = TempDir::new("filter-line-ends");
    let repo = repository(&base, &[("clean", STRIPS), ("required", "true")]);
    plain_git(&repo, &["config", "core.autocrlf", "true"]);
    let attributes = "*.secret filter=shift\nwide.secret working-tree-encoding=UTF-16LE\n";
    let wide: String = "wide\r\n".chars().flat_map(|sign| [sign, '\0']).collect();
    commit(
        &repo,
        &[
            (".gitattributes", attributes),
            ("written.secret", "one\r\ntwo\r\n"),
            ("kept.secret", "one\ntwo\n"),
            ("wide.secret", &wide),
        ],
    );
    keep_as_new_as_the_index(&repo);
    write(&repo, "open.md", "open two\n");
    succeeds(&repo, &["commit", "-qm", "x", "--", "."]);
    assert_eq!(plain_git(&repo, &["show", "HEAD:open.md"]), "open two\n");
    assert_eq!(plain_git(&repo, &["status", "--porcelain"]), "");
}

/// `git` keeps what it was told of a file it looked at. An edit must not end up as "unchanged".
#[test]
fn an_edit_beside_the_run_is_still_one_to_the_persons_own_git() {
    for (kind, settings, _) in kinds() {
        let base = TempDir::new("filter-edit-beside");
        let repo = repository_of(&base, &settings);
        // The size stays, or `git` would not read it.
        write(&repo, "plan.secret", "terces\n");
        write(&repo, "docs/open.md", "open two\n");
        succeeds(&repo, &["commit", "-qm", "x", "--", "docs"]);
        if settings.iter().any(|(key, _)| *key == "process") {
            plain_git(&repo, &["config", "--unset", "filter.shift.process"]);
        }
        let status = plain_git(&repo, &["status", "--porcelain"]);
        assert_eq!(status, " M plan.secret\n", "{kind}");
    }
}

/// A merge with an unsaved edit elsewhere has another `git` look at every file, and one that brings
/// a new version of the file first asks whether this one is unedited.
#[test]
fn a_file_as_new_as_the_index_stops_no_pull() {
    for (_, settings, _) in kinds().into_iter().filter(|(_, _, as_it_is)| *as_it_is) {
        let base = TempDir::new("filter-new-pull");
        let repo = repository_of(&base, &settings);
        plain_git(&repo, &["switch", "-qc", "theirs"]);
        commit(&repo, &[("plan.secret", "theirs\n")]);
        plain_git(&repo, &["switch", "-q", "-"]);
        plain_git(&repo, &["commit", "-qm", "ours", "--allow-empty"]);
        write(&repo, "docs/open.md", "unsaved\n");
        keep_as_new_as_the_index(&repo);
        write(&repo, "docs/open.md", "unsaved\n");
        let pull = ["pull", "-q", "--no-rebase", ".", "refs/heads/theirs"];
        succeeds(&repo, &pull);
        assert_eq!(text(&repo, "plan.secret"), "theirs\n");
        assert_eq!(text(&repo, "docs/open.md"), "unsaved\n");
    }
}

/// The person's own `git-lfs` stops at an extension it cannot start, so with one that only the
/// repository names it is not asked at all. The stand-in runs what the setting holds.
#[test]
fn a_large_file_as_new_as_the_index_stops_no_run_beside_it() {
    let base = TempDir::new("filter-new-extension");
    let own = "[filter \"lfs\"]\n\tclean = sh -c \\\"$(git config lfs.extension.x.clean)\\\"\n\
               \tsmudge = sh -c \\\"$(git config lfs.extension.x.smudge)\\\"\n\trequired = true\n";
    let environment = with_global_config(&base, own);
    let repo = new_repository(&base, "repo");
    commit(
        &repo,
        &[("large.bin", "large\n"), ("docs/open.md", "open\n")],
    );
    commit(&repo, &[(".gitattributes", "*.bin filter=lfs\n")]);
    keep_as_new_as_the_index(&repo);
    plain_git(&repo, &["config", "lfs.extension.x.clean", CLEAN]);
    plain_git(&repo, &["config", "lfs.extension.x.smudge", SMUDGE]);
    let run = |args: &[&str]| run_in(&repo, args, environment.clone());
    write(&repo, "large.bin", "egral\n");
    write(&repo, "docs/open.md", "open two\n");
    let output = run(&["commit", "-qm", "x", "--", "docs"]).expect("git starts");
    assert!(output.success(), "{}", output.stderr_text());
    let answer = run(&["commit", "-qm", "x", "--", "."]);
    assert!(
        matches!(&answer, Err(GitRunError::Hardening(HardeningError::FilterReplaced(names))) if names == &["large.bin"]),
        "{answer:?}"
    );
}

/// A hook of the person's runs in a commit, and the `git` it starts is given the filters of the run
/// around it. What that one would store is no look, whichever setting the hook drops first.
#[cfg(unix)]
#[test]
fn a_hook_stores_nothing_a_filter_did_not_see() {
    for (kind, settings, _) in kinds() {
        for start in ["", "unset GIT_INDEX_FILE"] {
            let base = TempDir::new("filter-hook");
            let repo = repository_of(&base, &settings);
            let tried = repo.join(".git/tried");
            let hook = repo.join(".git/hooks/post-commit");
            std::fs::create_dir_all(hook.parent().expect("folder")).expect("folder");
            let program = format!("#!/bin/sh\n{start}\ngit add -A || touch .git/tried\n");
            std::fs::write(&hook, program).expect("hook");
            std::fs::set_permissions(&hook, std::os::unix::fs::PermissionsExt::from_mode(0o755))
                .expect("a program");
            let stored = plain_git(&repo, &["rev-parse", ":plan.secret"]);
            write(&repo, "plan.secret", "output\n");
            write(&repo, "docs/open.md", "open two\n");
            succeeds(&repo, &["commit", "-qm", "x", "--", "docs"]);
            assert_eq!(
                plain_git(&repo, &["show", "HEAD:docs/open.md"]),
                "open two\n"
            );
            assert!(
                tried.exists(),
                "{kind}, {start}: the hook's git was stopped"
            );
            let after = plain_git(&repo, &["rev-parse", ":plan.secret"]);
            assert_eq!(after, stored, "{kind}, {start}");
        }
    }
}

/// Two versions of `plan.secret` that conflict, the person's own answer to it known to `git`, and
/// their version checked out again.
fn a_conflict_answered_before(base: &TempDir, answer: &str) -> PathBuf {
    let repo = repository(
        base,
        &[("clean", STRIPS), ("smudge", "cat"), ("required", "true")],
    );
    plain_git(&repo, &["config", "rerere.enabled", "true"]);
    commit(&repo, &[("plan.secret", "a\nb\nc\n")]);
    plain_git(&repo, &["switch", "-qc", "theirs"]);
    commit(&repo, &[("plan.secret", "a\ntheirs\nc\n")]);
    plain_git(&repo, &["switch", "-q", "-"]);
    commit(&repo, &[("plan.secret", "a\nours\nc\n")]);
    let merge = std::process::Command::new("git")
        .args(["merge", "-q", "theirs"])
        .current_dir(&repo)
        .env_clear()
        .envs(isolated_environment())
        .output()
        .expect("git");
    assert!(!merge.status.success(), "a conflict");
    write(&repo, "plan.secret", answer);
    plain_git(&repo, &["commit", "-qam", "answered"]);
    plain_git(&repo, &["switch", "-q", "--detach", "HEAD~1"]);
    settle(&repo);
    repo
}

/// `git` can answer a conflict as the person did before, and with `rerere.autoUpdate` it stores the
/// file it wrote, which holds what the filter takes out.
#[test]
fn a_pull_stores_no_answer_a_filter_did_not_see() {
    let base = TempDir::new("filter-rerere");
    let repo = a_conflict_answered_before(&base, "a\nboth\noutput\nc\n");
    plain_git(&repo, &["config", "rerere.autoUpdate", "true"]);
    let pull = ["pull", "--no-rebase", ".", "refs/heads/theirs"];
    let output = run(&repo, &pull).expect("git starts");
    assert!(!output.success(), "a conflict: {}", output.stdout_text());
    assert_eq!(text(&repo, "plan.secret"), "a\nboth\noutput\nc\n");
    let listed = plain_git(&repo, &["ls-files", "--stage", "plan.secret"]);
    let stages: Vec<&str> = listed
        .lines()
        .filter_map(|line| line.split('\t').next()?.rsplit(' ').next())
        .collect();
    assert_eq!(stages, ["1", "2", "3"], "left for the person to store");
}

/// With `merge.renormalize` a merge passes each stored version through the filters, so the answer
/// for a file `git` only looks at would become the document.
#[test]
fn a_pull_merges_a_filtered_file_as_it_is_stored() {
    let base = TempDir::new("filter-renormalize");
    let repo = repository(
        &base,
        &[("clean", STRIPS), ("smudge", "cat"), ("required", "true")],
    );
    plain_git(&repo, &["config", "merge.renormalize", "true"]);
    commit(&repo, &[("plan.secret", "1\n2\n3\n4\n5\n6\n7\n")]);
    plain_git(&repo, &["switch", "-qc", "theirs"]);
    commit(&repo, &[("plan.secret", "1\n2\n3\n4\n5\n6\ntheirs\n")]);
    plain_git(&repo, &["switch", "-q", "-"]);
    commit(&repo, &[("plan.secret", "ours\n2\n3\n4\n5\n6\n7\n")]);
    succeeds(
        &repo,
        &["pull", "-q", "--no-rebase", ".", "refs/heads/theirs"],
    );
    let merged = "ours\n2\n3\n4\n5\n6\ntheirs\n";
    assert_eq!(plain_git(&repo, &["show", "HEAD:plan.secret"]), merged);
    assert_eq!(text(&repo, "plan.secret"), merged);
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

/// A repository, the file in it that names its filter, which no setting includes yet, and the mark
/// the filter leaves when it runs.
#[cfg(unix)]
fn named_in_another_file(base: &TempDir, file: &str) -> (PathBuf, PathBuf) {
    let repo = new_repository(base, "repo");
    commit(
        &repo,
        &[
            (".gitattributes", "*.md filter=mark\n"),
            ("open.md", "open\n"),
        ],
    );
    let mark = base.join("ran");
    let program = format!("touch '{}'; cat", mark.display());
    let named = format!("[filter \"mark\"]\n\tclean = {program:?}\n\tsmudge = {program:?}\n");
    let file = repo.join(file);
    std::fs::create_dir_all(file.parent().expect("folder")).expect("folder");
    std::fs::write(file, named).expect("the included file");
    (repo, mark)
}

fn is_unread_setting(answer: &Result<GitOutput, GitRunError>) -> bool {
    matches!(
        answer,
        Err(GitRunError::Hardening(HardeningError::ConditionalSettings))
    )
}

/// A setting of the repository that holds in the new checkout, and not where it was looked for.
#[cfg(unix)]
#[test]
fn no_worktree_is_made_under_settings_nobody_read() {
    for (condition, behind) in [
        ("gitdir:**/worktrees/**", false),
        ("gitdir:**/worktrees/**", true),
        ("onbranch:new", false),
    ] {
        let base = TempDir::new("setting-condition");
        let setting = format!("includeIf.{condition}.path");
        let (repo, mark) = named_in_another_file(&base, ".git/named.cfg");
        if behind {
            // The condition stands in a file that another one includes without any.
            let between = [
                "config",
                "--file",
                ".git/between.cfg",
                &setting,
                "named.cfg",
            ];
            plain_git(&repo, &between);
            plain_git(&repo, &["config", "include.path", "between.cfg"]);
        } else {
            plain_git(&repo, &["config", &setting, "named.cfg"]);
        }
        let new = base.join("new");
        let new = new.to_str().expect("text");
        let add = ["worktree", "add", "-q", "-b", "new", new, "HEAD"];
        let answer = run(&repo, &add);
        assert!(is_unread_setting(&answer), "{condition}: {answer:?}");
        assert!(!mark.exists(), "{condition}: the program ran");
        assert!(!Path::new(new).exists());
        assert_eq!(plain_git(&repo, &["branch", "--list", "new"]), "");
        let question = Filtered::CheckedOut("HEAD");
        let asked = filtered_files(&repo, &[], question, Some(isolated_environment()));
        assert_eq!(asked, Err(HardeningError::ConditionalSettings));

        assert!(!mark.exists(), "{condition}: the program ran");
    }
}

/// `git` looks for changes in a worktree it is to remove, by the settings of that worktree.
#[cfg(unix)]
#[test]
fn a_worktree_is_removed_without_a_program_that_only_its_own_settings_name() {
    for names_it in ["its own settings", "a condition", "the person elsewhere"] {
        let base = TempDir::new("setting-removed");
        let (repo, mark) = named_in_another_file(&base, ".git/named.cfg");
        let new = base.join("new");
        let path = new.to_str().expect("text");
        let mut environment = isolated_environment();
        plain_git(&repo, &["worktree", "add", "-q", "-b", "new", path]);
        if names_it == "a condition" {
            let setting = "includeIf.onbranch:new.path";
            plain_git(&repo, &["config", setting, "named.cfg"]);
        } else {
            plain_git(&repo, &["config", "extensions.worktreeConfig", "true"]);
            let included = repo.join(".git/named.cfg");
            let included = included.to_str().expect("text");
            plain_git(&new, &["config", "--worktree", "include.path", included]);
        }
        if names_it == "the person elsewhere" {
            // Their filter of that name holds in the folder the run starts in, not in this one.
            let own = base.join("own.cfg");
            std::fs::write(&own, "[filter \"mark\"]\n\tclean = tr o b\n").expect("own settings");
            let text = format!(
                "[includeIf \"gitdir:**/repo/.git\"]\n\tpath = {}\n",
                own.display()
            );
            environment = with_global_config(&base, &text);
        }
        write(&new, "open.md", "open\n");
        plain_git(&new, &["status"]);
        assert!(mark.exists(), "{names_it}: a terminal starts it");
        std::fs::remove_file(&mark).expect("mark");

        write(&new, "open.md", "open two\n");
        let remove = ["worktree", "remove", path];
        let output = run_in(&repo, &remove, environment.clone()).expect("git starts");
        assert!(!output.success() && new.exists(), "{names_it}: an edit");
        write(&new, "open.md", "open\n");
        let output = run_in(&repo, &remove, environment).expect("git starts");
        assert!(output.success(), "{names_it}: {}", output.stderr_text());
        assert!(!new.exists() && !mark.exists(), "{names_it}");
    }
}

/// `git` takes a name for any worktree whose path ends in it, so which one it means is not known.
#[test]
fn a_worktree_is_removed_only_by_its_whole_path() {
    let base = TempDir::new("setting-removed-name");
    let repo = new_repository(&base, "repo");
    commit(&repo, &[("open.md", "open\n")]);
    let new = base.join("new");
    let path = &for_git(&new);
    plain_git(&repo, &["worktree", "add", "-q", "-b", "new", path]);
    for named in ["new", "../new"] {
        let answer = run(&repo, &["worktree", "remove", named]);
        assert!(is_unread_setting(&answer), "{named}: {answer:?}");
    }
    succeeds(&repo, &["worktree", "remove", path]);
    assert!(!new.exists());
}

/// `git worktree add` copies the settings of this one checkout, and a file they include is then
/// looked for beside the copy.
#[cfg(unix)]
#[test]
fn no_worktree_is_made_when_its_own_settings_would_lead_elsewhere() {
    let base = TempDir::new("setting-copied");
    let (repo, mark) = named_in_another_file(&base, ".git/worktrees/named.cfg");
    plain_git(&repo, &["config", "extensions.worktreeConfig", "true"]);
    let include = ["config", "--worktree", "include.path", "../named.cfg"];
    plain_git(&repo, &include);
    let new = base.join("new");
    let new = new.to_str().expect("text");
    let answer = run(&repo, &["worktree", "add", "-q", "--detach", new, "HEAD"]);
    assert!(is_unread_setting(&answer), "{answer:?}");
    assert!(!mark.exists(), "the program ran");
}

/// A run told which worktree it is about reads that one's settings, so they are the ones looked
/// through, and the run goes on.
#[cfg(unix)]
#[test]
fn a_run_pinned_to_a_worktree_replaces_what_only_its_own_settings_name() {
    let base = TempDir::new("setting-pinned");
    let setting = "includeIf.gitdir:**/worktrees/**.path";
    let (repo, mark) = named_in_another_file(&base, ".git/named.cfg");
    let new = base.join("new");
    plain_git(
        &repo,
        &[
            "worktree",
            "add",
            "-q",
            "--detach",
            new.to_str().expect("text"),
        ],
    );
    plain_git(&repo, &["config", setting, "named.cfg"]);
    write(&new, "open.md", "open two\n");
    let options = [
        format!("--git-dir={}", repo.join(".git/worktrees/new").display()),
        format!("--work-tree={}", new.display()),
    ];
    let pinned = |rest: &[&str]| {
        let mut args: Vec<&str> = options.iter().map(String::as_str).collect();
        args.extend(rest);
        run(&repo, &args)
    };
    let status = pinned(&["status", "--porcelain"]).expect("git starts");
    assert_eq!(status.stdout_text(), " M open.md\n");
    assert!(pinned(&["diff"]).expect("git starts").success());
    let answer = pinned(&["add", "-A"]);
    assert!(
        matches!(&answer, Err(GitRunError::Hardening(HardeningError::FilterReplaced(names))) if names == &["open.md"]),
        "{answer:?}"
    );
    let names = ["open.md".to_string()];
    for question in [Filtered::Stored(&names), Filtered::StoredByAny(&names)] {
        let asked = filtered_files(&repo, &options, question, Some(isolated_environment()));
        assert_eq!(asked, Ok(names.to_vec()));
    }
    assert!(!mark.exists(), "the program ran");
}

/// The person's own settings are theirs, under a condition too.
#[cfg(unix)]
#[test]
fn a_condition_in_the_persons_own_settings_refuses_nothing() {
    let base = TempDir::new("setting-own-condition");
    let own = base.join("own.cfg");
    std::fs::write(
        &own,
        format!("[filter \"shift\"]\n\tclean = {CLEAN}\n\tsmudge = {SMUDGE}\n"),
    )
    .expect("own settings");
    let text = format!(
        "[includeIf \"gitdir:**/worktrees/**\"]\n\tpath = {}\n[includeIf \"gitdir:**/repo/.git\"]\n\tpath = {}\n",
        own.display(),
        own.display()
    );
    let environment = with_global_config(&base, &text);
    let repo = repository(&base, &[("clean", CLEAN), ("smudge", SMUDGE)]);
    plain_git(&repo, &["config", "--remove-section", "filter.shift"]);
    let new = base.join("new");
    let add = [
        "worktree",
        "add",
        "-q",
        "--detach",
        new.to_str().expect("text"),
        "HEAD",
    ];
    let output = run_in(&repo, &add, environment).expect("git starts");
    assert!(output.success(), "{}", output.stderr_text());
    assert_eq!(self::text(&new, "plan.secret"), PLAIN);
}
