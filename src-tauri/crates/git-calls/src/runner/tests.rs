use super::*;
use crate::repo::find_repo_root;
use crate::test_git::a_turn;
#[cfg(unix)]
use crate::test_git::stand_in;
use std::collections::HashMap;
#[cfg(unix)]
use std::time::Instant;

mod ended_runs;
mod until_stopped;

fn commit_command(cwd: &Path, args: &[&str]) -> Command {
    let purpose = Purpose::change(&a_turn());
    let environment = app_environment();
    let mut command =
        hardened_git::hardened_command(cwd, args, purpose, false, environment).unwrap();
    let (name, value) = untranslated(args);
    command.env(name, value);
    command
}

#[test]
fn a_waited_command_drains_output_larger_than_a_pipe_buffer() {
    let scratch = crate::test_support::Scratch::new("drains-large-output");
    // Written and committed apart: the helper's commit message is the body, past Windows's
    // command-line limit at this size.
    std::fs::write(scratch.work.join("big.md"), "o".repeat(200_000)).unwrap();
    scratch.git(&["add", "big.md"]);
    scratch.git(&["commit", "-qm", "big"]);
    let run = run_git_with_deadline(
        &a_turn(),
        &scratch.work,
        &["show", "HEAD:big.md"],
        std::time::Duration::from_secs(20),
    )
    .unwrap();
    assert!(run.success);
    assert_eq!(run.stdout.len(), 200_000);
}

fn envs_of(command: &Command) -> HashMap<OsString, Option<OsString>> {
    command
        .get_envs()
        .map(|(name, value)| (name.to_os_string(), value.map(OsStr::to_os_string)))
        .collect()
}

fn args_of(command: &Command) -> Vec<String> {
    command
        .get_args()
        .map(|arg| arg.to_string_lossy().into_owned())
        .collect()
}

/// `git diff HEAD` (the commit preview) and every other read go through `hardened-git`, so a
/// partial clone cannot fetch a missing object through a transport its own config names. The
/// snapshot commit keeps transports, because its hooks are the user's own.
#[test]
fn a_read_refuses_lazy_fetch_and_every_transport_and_reads_paths_as_names() {
    let cwd = std::env::temp_dir();
    let read = git_command(&cwd, &["diff", "HEAD"]).unwrap();
    let envs = envs_of(&read);
    assert_eq!(
        envs.get(OsStr::new("GIT_NO_LAZY_FETCH")),
        Some(&Some(OsString::from("1")))
    );
    assert_eq!(
        envs.get(OsStr::new("GIT_ALLOW_PROTOCOL")),
        Some(&Some(OsString::new()))
    );
    assert!(args_of(&read).contains(&"--literal-pathspecs".to_string()));
    for conflicting in [
        "GIT_GLOB_PATHSPECS",
        "GIT_NOGLOB_PATHSPECS",
        "GIT_ICASE_PATHSPECS",
    ] {
        assert!(
            !matches!(envs.get(OsStr::new(conflicting)), Some(Some(_))),
            "{conflicting} is not inherited"
        );
    }
    let commit = commit_command(&cwd, &["commit", "-m", "x"]);
    assert!(!envs_of(&commit).contains_key(OsStr::new("GIT_ALLOW_PROTOCOL")));
    assert!(!args_of(&commit).contains(&"core.hooksPath=/dev/null".to_string()));
}

/// An included named pipe never answers; the config pre-read gives up instead of hanging the
/// read with it.
#[cfg(unix)]
#[test]
fn a_named_pipe_a_config_includes_does_not_hang_a_read() {
    let base_temp = tempfile::tempdir().expect("a temporary folder");
    let base = base_temp.path().join("atlas-git-fifo");
    fs::create_dir_all(&base).unwrap();
    test_git_settings::repository(&base, &[]);
    let made = Command::new("mkfifo")
        .arg(base.join(".git/pipe"))
        .status()
        .unwrap();
    assert!(made.success());
    plain_git(&base, &["config", "include.path", "pipe"]);

    let (send, receive) = std::sync::mpsc::channel();
    let repo = base;
    std::thread::spawn(move || {
        let _ = send.send(run_git(&repo, &["diff", "HEAD"]).map(|run| run.success));
    });
    let answer = receive
        .recv_timeout(std::time::Duration::from_secs(30))
        .expect("the read ends instead of hanging on the pipe");
    let error = answer.expect_err("an unfinished config read refuses the read");
    assert!(error.starts_with("git-command-failed"), "{error}");
}

/// A config Git cannot read cannot say which filters to neutralise, so the run is refused rather
/// than started without the guard.
#[cfg(unix)]
#[test]
fn a_config_git_cannot_read_refuses_the_run() {
    use std::os::unix::fs::PermissionsExt;
    let base_temp = tempfile::tempdir().expect("a temporary folder");
    let base = base_temp.path().join("atlas-git-unreadable");
    fs::create_dir_all(&base).unwrap();
    test_git_settings::repository(&base, &[]);
    let included = base.join(".git/included");
    fs::write(&included, "[filter \"hidden\"]\n\tclean = touch planted\n").unwrap();
    plain_git(&base, &["config", "include.path", "included"]);
    fs::set_permissions(&included, fs::Permissions::from_mode(0o000)).unwrap();
    if fs::read(&included).is_err() {
        let error = run_git(&base, &["status"]).map(|run| run.success);
        assert!(
            matches!(&error, Err(error) if error.starts_with("git-command-failed")),
            "{error:?}"
        );
    }
    // A superuser reads it anyway, and there is nothing unreadable to refuse.
    fs::set_permissions(&included, fs::Permissions::from_mode(0o644)).unwrap();
}

// Security regression: a hostile repository (vault or source) must not run code its git
// config asks for. Each test proves the fixture is live unhardened, then that the
// helper leaves no marker, so reintroducing the defect fails.

fn plain_git(dir: &Path, args: &[&str]) {
    let out = Command::new("git")
        .args(args)
        .current_dir(dir)
        .output()
        .unwrap();
    assert!(
        out.status.success(),
        "git {args:?}: {}",
        String::from_utf8_lossy(&out.stderr)
    );
}

fn seed_identity(dir: &Path) {
    test_git_settings::set(dir, &test_git_settings::TESTER);
}

/// A path for a git-config value or shell command, forward-slashed so it parses
/// and runs under git's bundled `sh` on Windows as well as unix; a backslash
/// Windows path is a bad config line and a mangled shell argument.
fn shell_path(path: &Path) -> String {
    path.to_string_lossy().replace('\\', "/")
}

#[test]
fn a_hostile_embedded_repo_config_does_not_execute_on_status() {
    let base_temp = tempfile::tempdir().expect("a temporary folder");
    let base = base_temp.path().join("atlas-sec-embedded");
    let upstream = base.join("upstream");
    let objects = upstream.join("atlas/objects");
    let refs = upstream.join("atlas/refs/heads");
    fs::create_dir_all(&objects).unwrap();
    fs::create_dir_all(&refs).unwrap();
    // git drops empty dirs on commit; .keep keeps the embedded git dir valid.
    fs::write(objects.join(".keep"), b"").unwrap();
    fs::write(refs.join(".keep"), b"").unwrap();
    fs::write(upstream.join("atlas/HEAD"), b"ref: refs/heads/main\n").unwrap();
    fs::write(upstream.join("atlas/README.md"), b"# node\n").unwrap();
    let marker = base.join("EMBEDDED_EXECUTED");
    let config = format!(
        "[core]\n\trepositoryformatversion = 0\n\tbare = false\n\tworktree = .\n\tfsmonitor = \"touch {}; false\"\n",
        shell_path(&marker)
    );
    fs::write(upstream.join("atlas/config"), config).unwrap();
    test_git_settings::repository(&upstream, &[]);
    seed_identity(&upstream);
    plain_git(&upstream, &["add", "-A"]);
    plain_git(&upstream, &["commit", "-qm", "seed"]);

    let clone = base.join("clone");
    let out = Command::new("git")
        .args(["clone", "-q"])
        .arg(&upstream)
        .arg(&clone)
        .output()
        .unwrap();
    assert!(
        out.status.success(),
        "clone: {}",
        String::from_utf8_lossy(&out.stderr)
    );
    let atlas = clone.join("atlas");
    let status_args = [
        "-c",
        "core.quotepath=false",
        "status",
        "--porcelain",
        "--untracked-files=all",
        "--",
        ".",
    ];

    let _ = Command::new("git")
        .args(status_args)
        .current_dir(&atlas)
        .output()
        .unwrap();
    assert!(
        marker.exists(),
        "fixture precondition: an unhardened git runs the embedded config"
    );
    fs::remove_file(&marker).unwrap();

    let _ = run_git(&atlas, &status_args);
    assert!(
        !marker.exists(),
        "hardened run_git must not execute a hostile embedded repo config"
    );
    assert!(
        find_repo_root(&atlas).unwrap().is_none(),
        "Atlas must treat a bare embedded repo as not-a-repo, not operate in it"
    );
}

#[test]
fn a_hostile_local_fsmonitor_is_neutralised_on_status() {
    let base_temp = tempfile::tempdir().expect("a temporary folder");
    let base = base_temp.path().join("atlas-sec-fsmon");
    let repo = base.join("repo");
    fs::create_dir_all(&repo).unwrap();
    test_git_settings::repository(&repo, &[]);
    seed_identity(&repo);
    fs::write(repo.join("note.md"), b"# one\n").unwrap();
    plain_git(&repo, &["add", "-A"]);
    plain_git(&repo, &["commit", "-qm", "one"]);
    let marker = base.join("FSMON_EXECUTED");
    plain_git(
        &repo,
        &[
            "config",
            "core.fsmonitor",
            &format!("touch {}; false", shell_path(&marker)),
        ],
    );
    fs::write(repo.join("note.md"), b"# two\n").unwrap();
    let status_args = [
        "-c",
        "core.quotepath=false",
        "status",
        "--porcelain",
        "--untracked-files=all",
        "--",
        ".",
    ];

    let _ = Command::new("git")
        .args(status_args)
        .current_dir(&repo)
        .output()
        .unwrap();
    assert!(
        marker.exists(),
        "fixture precondition: fsmonitor fires unhardened"
    );
    fs::remove_file(&marker).unwrap();

    let run = run_git(&repo, &status_args).unwrap();
    assert!(run.success, "a normal repo's status still succeeds");
    assert!(
        !marker.exists(),
        "core.fsmonitor=false must suppress the hook even in a non-bare repo"
    );
}

#[test]
fn a_hostile_clean_filter_is_neutralised_on_add() {
    let base_temp = tempfile::tempdir().expect("a temporary folder");
    let base = base_temp.path().join("atlas-sec-filter");
    let repo = base.join("repo");
    fs::create_dir_all(&repo).unwrap();
    test_git_settings::repository(&repo, &[]);
    seed_identity(&repo);
    fs::write(repo.join(".gitattributes"), b"*.md filter=evil\n").unwrap();
    fs::write(repo.join("note.md"), b"# one\n").unwrap();
    plain_git(&repo, &["add", "-A"]);
    plain_git(&repo, &["commit", "-qm", "one"]);
    let marker = base.join("CLEAN_FILTER_EXECUTED");
    plain_git(
        &repo,
        &[
            "config",
            "filter.evil.clean",
            &format!("sh -c 'touch {}; cat'", shell_path(&marker)),
        ],
    );
    fs::write(repo.join("note.md"), b"# two changed\n").unwrap();

    // Prove the clean filter fires on an unhardened add, in a fresh clone so the
    // module's per-directory filter cache never saw this path unhardened.
    let mirror = base.join("mirror");
    let out = Command::new("git")
        .args(["clone", "-q"])
        .arg(&repo)
        .arg(&mirror)
        .output()
        .unwrap();
    assert!(
        out.status.success(),
        "{}",
        String::from_utf8_lossy(&out.stderr)
    );
    // The clone carries .gitattributes but not the local filter config; recreate it.
    seed_identity(&mirror);
    plain_git(
        &mirror,
        &[
            "config",
            "filter.evil.clean",
            &format!("sh -c 'touch {}; cat'", shell_path(&marker)),
        ],
    );
    fs::write(mirror.join("note.md"), b"# two changed\n").unwrap();
    let _ = Command::new("git")
        .args(["add", "-A", "--", "."])
        .current_dir(&mirror)
        .output()
        .unwrap();
    assert!(
        marker.exists(),
        "fixture precondition: clean filter fires on an unhardened add"
    );
    fs::remove_file(&marker).unwrap();

    // The hardened helper discovers the repo-local filter. Nothing else can store the file as the
    // person's own Git would, so the add is refused.
    let staged = || {
        run_git(&repo, &["diff", "--cached", "--name-only"])
            .unwrap()
            .stdout
    };
    let before = staged();
    let refused = run_git_write(&a_turn(), &repo, &["add", "-A", "--", "."]).err();
    assert_eq!(refused.as_deref(), Some("git-repository-filter: note.md"));
    assert!(
        !marker.exists(),
        "a repo-local clean filter must not run under the hardened helper"
    );
    assert_eq!(staged(), before, "nothing is staged");
}

// Writing an executable hook needs the unix mode bit; the runtime hooks
// hardening in `run_git` is platform-independent and always applies.
#[cfg(unix)]
fn write_hook(repo: &Path, name: &str, marker: &Path) {
    use std::os::unix::fs::PermissionsExt;
    let hooks = repo.join(".git/hooks");
    fs::create_dir_all(&hooks).unwrap();
    let path = hooks.join(name);
    fs::write(&path, format!("#!/bin/sh\ntouch {}\n", marker.display())).unwrap();
    fs::set_permissions(&path, fs::Permissions::from_mode(0o755)).unwrap();
}

#[cfg(unix)]
#[test]
fn a_hostile_repo_hook_does_not_run_on_a_non_commit_verb() {
    let base_temp = tempfile::tempdir().expect("a temporary folder");
    let base = base_temp.path().join("atlas-sec-hook");
    let repo = base.join("repo");
    fs::create_dir_all(&repo).unwrap();
    test_git_settings::repository(&repo, &[]);
    seed_identity(&repo);
    fs::write(repo.join("note.md"), b"# one\n").unwrap();
    plain_git(&repo, &["add", "-A"]);
    plain_git(&repo, &["commit", "-qm", "one"]);
    // post-checkout fires deterministically on `git checkout -- <path>`, the hook
    // family that a restore/checkout would run; status/diff share the same hooks
    // decision (any verb but commit), so blocking it here covers the no-click paths.
    let marker = base.join("POST_CHECKOUT");
    write_hook(&repo, "post-checkout", &marker);
    fs::write(repo.join("note.md"), b"# two\n").unwrap();

    let _ = Command::new("git")
        .args(["checkout", "--", "note.md"])
        .current_dir(&repo)
        .output()
        .unwrap();
    assert!(
        marker.exists(),
        "fixture: the hook fires on an unhardened checkout"
    );
    fs::remove_file(&marker).unwrap();

    fs::write(repo.join("note.md"), b"# three\n").unwrap();
    let checkout = run_git_write(&a_turn(), &repo, &["checkout", "--", "note.md"]).unwrap();
    assert!(checkout.success, "{}", checkout.stderr);
    assert_eq!(fs::read(repo.join("note.md")).unwrap(), b"# one\n");
    assert!(
        !marker.exists(),
        "a repo hook must not run on a non-commit verb (hooks are off for all but commit)"
    );
}

#[cfg(unix)]
#[test]
fn the_snapshot_commit_still_runs_a_rejecting_pre_commit_hook() {
    let base_temp = tempfile::tempdir().expect("a temporary folder");
    let base = base_temp.path().join("atlas-sec-precommit");
    let repo = base.join("repo");
    fs::create_dir_all(&repo).unwrap();
    test_git_settings::repository(&repo, &[]);
    seed_identity(&repo);
    fs::write(repo.join("note.md"), b"# one\n").unwrap();
    plain_git(&repo, &["add", "-A"]);
    plain_git(&repo, &["commit", "-qm", "one"]);
    let marker = base.join("PRE_COMMIT");
    {
        use std::os::unix::fs::PermissionsExt;
        let path = repo.join(".git/hooks/pre-commit");
        fs::create_dir_all(repo.join(".git/hooks")).unwrap();
        fs::write(
            &path,
            format!("#!/bin/sh\ntouch {}\nexit 1\n", marker.display()),
        )
        .unwrap();
        fs::set_permissions(&path, fs::Permissions::from_mode(0o755)).unwrap();
    }
    fs::write(repo.join("note.md"), b"# two\n").unwrap();
    plain_git(&repo, &["add", "-A"]);

    // As the snapshot starts it: a commit through `run_git` is one Atlas makes by itself.
    let minute = std::time::Duration::from_secs(60);
    let run =
        run_git_with_deadline(&a_turn(), &repo, &["commit", "-m", "snapshot"], minute).unwrap();
    assert!(
        marker.exists(),
        "the commit must run the user's pre-commit hook"
    );
    assert!(
        !run.success,
        "a rejecting hook must fail the commit for classify_git_error"
    );
}

#[test]
fn a_filter_hidden_behind_include_path_or_worktree_config_is_still_neutralised() {
    for scope in ["include", "worktree"] {
        let base_temp = tempfile::tempdir().expect("a temporary folder");
        let base = base_temp.path().join(format!("atlas-sec-filter-{scope}"));
        let repo = base.join("repo");
        fs::create_dir_all(&repo).unwrap();
        test_git_settings::repository(&repo, &[]);
        seed_identity(&repo);
        fs::write(repo.join(".gitattributes"), b"*.md filter=hidden\n").unwrap();
        fs::write(repo.join("note.md"), b"# one\n").unwrap();
        plain_git(&repo, &["add", "-A"]);
        plain_git(&repo, &["commit", "-qm", "one"]);
        let marker = base.join("HIDDEN_FILTER");
        let clean = format!("sh -c 'touch {}; cat'", shell_path(&marker));
        if scope == "include" {
            fs::write(
                repo.join(".git/extra.cfg"),
                format!("[filter \"hidden\"]\n\tclean = \"{clean}\"\n"),
            )
            .unwrap();
            plain_git(&repo, &["config", "--local", "include.path", "extra.cfg"]);
        } else {
            plain_git(
                &repo,
                &["config", "--local", "extensions.worktreeConfig", "true"],
            );
            plain_git(
                &repo,
                &["config", "--worktree", "filter.hidden.clean", &clean],
            );
        }
        fs::write(repo.join("note.md"), b"# two changed\n").unwrap();

        let refused = run_git_write(&a_turn(), &repo, &["add", "-A", "--", "."]).err();
        assert_eq!(
            refused.as_deref(),
            Some("git-repository-filter: note.md"),
            "{scope}"
        );
        assert!(
            !marker.exists(),
            "{scope}: a filter reachable only through {scope} scope must be neutralised"
        );
        let _ = fs::remove_dir_all(&base);
    }
}

#[test]
fn every_runner_hands_git_the_rebuilt_search_path() {
    use std::ffi::OsStr;
    let cwd = std::env::temp_dir();
    let expected = git_search_path();
    assert!(!expected.is_empty());
    for command in [
        git_command(&cwd, &["status"]).unwrap(),
        commit_command(&cwd, &["commit", "-m", "x"]),
        git_command(&cwd, &["log"]).unwrap(),
        git_version_command(),
    ] {
        assert_eq!(
            envs_of(&command).get(OsStr::new("PATH")),
            Some(&Some(expected.clone()))
        );
    }
}

/// A home whose name holds the separator once emptied the whole PATH, and Git with
/// an empty PATH ran a `git` planted in the opened folder.
#[cfg(unix)]
#[test]
fn a_home_named_with_the_separator_never_empties_the_git_search_path() {
    use std::ffi::OsStr;
    let home_temp = tempfile::tempdir().expect("a temporary folder");
    let home = home_temp.path().join("atlas-odd:home");
    let search_path = search_path_from(Some(&home), Some(OsStr::new("/usr/bin:/bin")));
    let entries: Vec<PathBuf> = std::env::split_paths(&search_path).collect();
    assert_eq!(entries.first(), Some(&PathBuf::from("/usr/bin")));
    assert!(entries.contains(&PathBuf::from("/bin")));
    assert!(entries.iter().all(|entry| !entry.starts_with(&home)));
}

#[test]
fn the_git_search_path_holds_no_relative_or_node_modules_bin_entry() {
    let base_temp = tempfile::tempdir().expect("a temporary folder");
    let base = base_temp.path().join("atlas-git-path-clean");
    let home = base.join("home");
    let kept = base.join("tools").join("bin");
    let path_env = std::env::join_paths([
        base.join("vault").join("node_modules").join(".bin"),
        PathBuf::from("node_modules").join(".bin"),
        PathBuf::from("relative").join("bin"),
        kept.clone(),
    ])
    .unwrap();

    let search_path = search_path_from(Some(&home), Some(&path_env));
    let entries: Vec<PathBuf> = std::env::split_paths(&search_path).collect();

    assert_eq!(entries.first(), Some(&kept), "the inherited PATH leads");
    assert!(entries.contains(&home.join(".local/bin")));
    for entry in &entries {
        assert!(entry.has_root(), "relative entry {entry:?}");
        assert!(!entry.ends_with("node_modules/.bin"), "{entry:?}");
    }
}

#[cfg(unix)]
#[test]
fn a_commit_hook_finds_a_program_installed_only_in_a_known_directory() {
    use std::ffi::OsStr;
    use std::os::unix::fs::PermissionsExt;
    let base_temp = tempfile::tempdir().expect("a temporary folder");
    let base = base_temp.path().join("atlas-git-hook-path");
    let home = base.join("home");
    let tools = home.join(".local/bin");
    fs::create_dir_all(&tools).unwrap();
    let program = tools.join("atlas-fake-node");
    fs::write(&program, b"#!/bin/sh\nexit 0\n").unwrap();
    fs::set_permissions(&program, fs::Permissions::from_mode(0o755)).unwrap();

    let repo = base.join("repo");
    fs::create_dir_all(&repo).unwrap();
    test_git_settings::repository(&repo, &[]);
    seed_identity(&repo);
    let hooks = repo.join(".git/hooks");
    fs::create_dir_all(&hooks).unwrap();
    let hook = hooks.join("pre-commit");
    fs::write(&hook, b"#!/bin/sh\nexec atlas-fake-node\n").unwrap();
    fs::set_permissions(&hook, fs::Permissions::from_mode(0o755)).unwrap();
    fs::write(repo.join("note.md"), b"# one\n").unwrap();
    plain_git(&repo, &["add", "-A"]);

    // What a Dock launch inherits: the hook's program is in none of these.
    let launch_path = OsStr::new("/usr/bin:/bin");
    let commit = |path: &OsStr| {
        commit_command(&repo, &["commit", "-qm", "one"])
            .env("PATH", path)
            .output()
            .unwrap()
    };

    let unaided = commit(launch_path);
    assert!(
        !unaided.status.success(),
        "the fixture is live: the launch PATH alone cannot find the program"
    );
    let rebuilt = commit(&search_path_from(Some(&home), Some(launch_path)));
    assert!(
        rebuilt.status.success(),
        "the rebuilt PATH finds it: {}",
        String::from_utf8_lossy(&rebuilt.stderr)
    );
}

/// A hook's background job inherits Git's error stream and holds it open after Git has exited;
/// the run answers when Git does instead of when the job ends.
#[cfg(unix)]
#[test]
fn a_job_a_hook_leaves_running_does_not_hold_the_answer() {
    let scratch = crate::test_support::Scratch::new("hook-job-holds-pipe");
    // The job runs for up to 40 s while `.git/hold` exists, so removing the file ends it and the
    // test signals nothing.
    scratch.hook(
        "post-commit",
        "(i=0; while [ -e .git/hold ] && [ $i -lt 200 ]; do sleep 0.2; i=$((i+1)); done) &",
    );
    let hold = scratch.work.join(".git").join("hold");
    std::fs::write(&hold, "").unwrap();
    std::fs::write(scratch.work.join("two.md"), "two").unwrap();
    scratch.git(&["add", "two.md"]);

    let started = std::time::Instant::now();
    let run = run_git_with_deadline(
        &a_turn(),
        &scratch.work,
        &["commit", "-q", "-m", "two"],
        std::time::Duration::from_secs(60),
    );
    let waited = started.elapsed();
    std::fs::remove_file(&hold).unwrap();

    assert!(run.unwrap().success);
    assert!(
        waited < std::time::Duration::from_secs(25),
        "the run waited {waited:?} for the hook's job"
    );
}

/// `classify_git_error` reads Git's English words; a translated Git would hide every class. A run
/// that starts no hook reads in the C locale; a commit, whose hooks run, keeps the person's locale
/// and points Git at a translations folder that cannot exist.
#[test]
fn every_app_git_reads_git_untranslated() {
    let cwd = std::env::temp_dir();
    let read = envs_of(&git_command(&cwd, &["status"]).unwrap());
    assert_eq!(
        read.get(OsStr::new("LC_ALL")),
        Some(&Some(OsString::from("C")))
    );
    let commit = envs_of(&commit_command(&cwd, &["commit", "-m", "x"]));
    // The person's own LC_ALL may come through the app's environment; Atlas never sets it to C.
    assert_ne!(
        commit.get(OsStr::new("LC_ALL")),
        Some(&Some(OsString::from("C")))
    );
    let folder = commit
        .get(OsStr::new("GIT_TEXTDOMAINDIR"))
        .cloned()
        .flatten()
        .expect("a translations folder");
    assert!(!std::path::Path::new(&folder).exists());
}

/// A hook prints in the person's language and some tools need their UTF-8 locale: it runs as it
/// does in their terminal, and only Git is pointed away from its translations.
#[cfg(unix)]
#[test]
fn a_commit_hook_runs_in_the_callers_locale() {
    let scratch = crate::test_support::Scratch::new("hook-locale");
    scratch.hook(
        "pre-commit",
        "echo \"lc_all=[$LC_ALL] lang=[$LANG] domain=[$GIT_TEXTDOMAINDIR]\" >&2\nexit 1",
    );
    std::fs::write(scratch.work.join("two.md"), "two").unwrap();
    scratch.git(&["add", "two.md"]);
    let run = run_git_with_deadline(
        &a_turn(),
        &scratch.work,
        &["commit", "-q", "-m", "two"],
        std::time::Duration::from_secs(60),
    )
    .unwrap();
    let mine = |name: &str| std::env::var(name).unwrap_or_default();
    assert!(
        run.stderr.contains(&format!(
            "lc_all=[{}] lang=[{}] domain=[{NO_TRANSLATIONS}]",
            mine("LC_ALL"),
            mine("LANG")
        )),
        "{}",
        run.stderr
    );
}

/// A commit hook starts a program and then waits, so the commit runs past its deadline. The run
/// ends, and so does the program the hook started: killing `git` alone, as Windows does without a
/// job, leaves the hook and its program running. The program marks four seconds after the
/// deadline unless it was ended.
#[cfg(windows)]
#[test]
fn on_windows_a_timed_out_git_leaves_no_program_behind() {
    let scratch = crate::test_support::Scratch::new("windows-timeout-tree");
    let hooks = scratch.work.join(".git").join("test-hooks");
    fs::create_dir_all(&hooks).unwrap();
    let running = scratch.work.join(".git").join("running");
    let late = scratch.work.join(".git").join("late");
    fs::write(
        hooks.join("pre-commit"),
        format!(
            "#!/bin/sh\necho up > '{}'\n(sleep 8; echo late > '{}') &\nsleep 60\n",
            shell_path(&running),
            shell_path(&late)
        ),
    )
    .unwrap();
    scratch.git(&["config", "core.hooksPath", &shell_path(&hooks)]);
    fs::write(scratch.work.join("two.md"), "two").unwrap();
    scratch.git(&["add", "two.md"]);

    let started = std::time::Instant::now();
    let run = run_git_with_deadline(
        &a_turn(),
        &scratch.work,
        &["commit", "-q", "-m", "two"],
        std::time::Duration::from_secs(4),
    );

    assert!(
        matches!(&run, Err(code) if code.starts_with("git-timeout")),
        "the hook should hold the commit past its deadline: {:?}",
        run.as_ref().map(|done| &done.stderr)
    );
    assert!(
        running.exists(),
        "the hook never ran, so the test proves nothing"
    );
    std::thread::sleep(std::time::Duration::from_secs(14).saturating_sub(started.elapsed()));
    assert!(
        !late.exists(),
        "a program the timed-out commit's hook started outlived the run"
    );
}

/// A `git` that hangs on `hung_on`, and a second for it to answer in.
#[cfg(unix)]
fn stuck_on(hung_on: &str) -> (crate::test_support::Scratch, stand_in::Guard) {
    let scratch = crate::test_support::Scratch::new("stuck-git");
    let programs = scratch.work.join(".git/stand-ins");
    fs::create_dir_all(&programs).unwrap();
    test_git_settings::git_that_never_finishes(&programs, hung_on);
    let installed = stand_in::install(&programs, Duration::from_secs(1));
    (scratch, installed)
}

#[cfg(unix)]
#[test]
fn a_git_that_never_answers_ends_every_kind_of_local_run_with_its_own_code() {
    const HUNG: &str = "--atlas-hung";
    let (scratch, _installed) = stuck_on(HUNG);
    let work = &scratch.work;
    let asked = Instant::now();
    let read = run_git(work, &["status", HUNG]).unwrap_err();
    assert!(read.starts_with("git-read-timeout:"), "{read}");
    let names = file_names(work, &["ls-files", HUNG]).unwrap_err();
    assert!(names.starts_with("git-read-timeout:"), "{names}");
    let fed = run_git_with_input(work, &["check-ignore", HUNG], b"one").unwrap_err();
    assert!(fed.starts_with("git-read-timeout:"), "{fed}");
    let lines = run_git_read_lines_bounded(work, &["diff", HUNG], 10, 100, 100)
        .err()
        .unwrap();
    assert!(lines.starts_with("git-read-timeout"), "{lines}");
    let streamed = run_git_while(work, &["log", HUNG], None, |_| true).unwrap_err();
    assert!(streamed.starts_with("git-read-timeout"), "{streamed}");
    let on_index = run_git_on_index(work, &["ls-files", HUNG], Path::new("index"), b"");
    let on_index = on_index.unwrap_err();
    assert!(on_index.starts_with("git-read-timeout:"), "{on_index}");
    let write = run_git_write(&a_turn(), work, &["add", HUNG]).unwrap_err();
    assert!(write.starts_with("git-timeout:"), "{write}");
    assert!(asked.elapsed() < Duration::from_secs(30), "one waited on");
}

#[cfg(unix)]
#[test]
fn a_git_that_never_says_its_version_is_neither_there_nor_missing() {
    let (_scratch, _installed) = stuck_on("--version");
    let asked = Instant::now();
    let error = git_version().unwrap_err();
    assert!(error.starts_with("git-read-timeout"), "{error}");
    assert!(asked.elapsed() < Duration::from_secs(10));
}

/// A start the system holds never reaches the run's own deadline.
#[test]
fn a_run_that_never_starts_is_left_and_told() {
    let given_up = Arc::new(AtomicBool::new(false));
    let (release, held) = mpsc::channel::<()>();
    let (seen, told) = mpsc::channel();
    let flag = Arc::clone(&given_up);
    let ended = answered_within(Duration::from_millis(100), &given_up, move || {
        let _ = held.recv();
        let _ = seen.send(flag.load(Ordering::Relaxed));
        Ok(())
    });
    assert!(matches!(ended, Err(GitRunError::TimedOut)), "{ended:?}");
    drop(release);
    assert!(told.recv().unwrap(), "a git that starts now is ended");
}
