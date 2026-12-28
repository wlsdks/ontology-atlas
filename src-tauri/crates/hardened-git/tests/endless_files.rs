//! A repository's config may name a file `git` reads whole, and some lie at a fixed place in its
//! folder. A pipe there would hold a run for good and a huge file would fill the memory. Each pipe
//! here is first shown to hold an unhardened `git`; nothing is ever written to one.

#![allow(
    dead_code,
    reason = "the support module is shared with other test files, and which of its parts this \
              file leaves unused differs by platform"
)]

mod support;

use std::path::{Path, PathBuf};
use std::time::Duration;

use hardened_git::{GitInvocation, GitOutput, GitRunError, HardeningError, run_git};
use support::{TempDir, commit_note, for_git, isolated_environment, new_repository, plain_git};

/// Past the limit of 16 MiB; no byte of it is written.
const TOO_LARGE: u64 = 17 * 1024 * 1024;

fn hardened(cwd: &Path, args: &[&str]) -> Result<GitOutput, GitRunError> {
    let owned: Vec<String> = args.iter().map(ToString::to_string).collect();
    let mut invocation = GitInvocation::new(cwd, &owned);
    invocation.purpose = support::in_a_turn();
    invocation.environment = Some(isolated_environment());
    invocation.timeout = Duration::from_secs(20);
    run_git(invocation)
}

fn succeeds(cwd: &Path, args: &[&str]) -> String {
    let output = hardened(cwd, args).expect("git ends");
    assert!(output.success(), "{args:?}: {}", output.stderr_text());
    output.stdout_text()
}

fn refuses(cwd: &Path, args: &[&str], name: &'static str) {
    let refused = hardened(cwd, args);
    assert!(
        matches!(
            refused,
            Err(GitRunError::Hardening(HardeningError::UnboundedFile(named))) if named == name
        ),
        "{args:?}: {refused:?}"
    );
}

/// One committed note, changed since, and one new file.
fn changed(base: &TempDir) -> PathBuf {
    let repo = new_repository(base, "repo");
    commit_note(&repo);
    std::fs::write(repo.join("note.md"), "# two\n").expect("change");
    std::fs::write(repo.join("new.md"), "new\n").expect("new file");
    repo
}

fn plant_huge(path: &Path) {
    std::fs::create_dir_all(path.parent().expect("a folder")).expect("folder");
    let file = std::fs::File::create(path).expect("file");
    file.set_len(TOO_LARGE).expect("length");
}

const STATUS: [&str; 3] = ["status", "--porcelain", "--untracked-files=all"];

#[test]
fn a_mailmap_the_config_names_in_the_repository_is_not_read() {
    let base = TempDir::new("mailmap-blob");
    let repo = changed(&base);
    let address = plain_git(&repo, &["log", "-1", "--format=%ae"]);
    let line = format!("<other@example.invalid> <{}>\n", address.trim());
    std::fs::write(repo.join("names"), line).expect("names");
    plain_git(&repo, &["add", "names"]);
    plain_git(&repo, &["config", "mailmap.blob", ":names"]);
    let asked = ["log", "-1", "--format=%aE"];
    let mapped = plain_git(&repo, &asked);
    assert_eq!(mapped.trim(), "other@example.invalid", "fixture");
    assert_eq!(succeeds(&repo, &asked), address);
}

#[test]
fn a_huge_file_that_git_would_read_whole_is_refused_wherever_it_lies() {
    let base = TempDir::new("huge");
    let huge = base.join("huge");
    plant_huge(&huge);
    for setting in ["core.excludesFile", "core.attributesFile"] {
        let base = TempDir::new("huge-named");
        let repo = changed(&base);
        plain_git(&repo, &["config", setting, &for_git(&huge)]);
        refuses(&repo, &STATUS, setting);
    }
    for place in [
        "info/attributes",
        "info/exclude",
        "info/grafts",
        "info/sparse-checkout",
        "objects/info/alternates",
        "shallow",
    ] {
        let base = TempDir::new("huge-fixed");
        let repo = changed(&base);
        plant_huge(&repo.join(".git").join(place));
        refuses(&repo, &["rev-parse", "HEAD"], place);
    }
}

/// The settings a person may have made keep their meaning, whichever way they spelled the file.
#[test]
fn a_list_of_ignored_names_the_config_names_still_counts() {
    let base = TempDir::new("ignored");
    let repo = changed(&base);
    std::fs::create_dir_all(repo.join("docs")).expect("docs");
    let list = repo.join(".git/ignored names");
    std::fs::write(&list, "new.md\n").expect("list");
    for spelled in [for_git(&list), ".git/ignored names".to_string()] {
        plain_git(&repo, &["config", "core.excludesFile", &spelled]);
        // From a folder below the top too: the name is read from the top.
        for cwd in [repo.clone(), repo.join("docs")] {
            let status = succeeds(&cwd, &STATUS);
            assert!(status.contains("note.md"), "{spelled}: {status}");
            assert!(!status.contains("new.md"), "{spelled}: {status}");
        }
    }
    plain_git(&repo, &["config", "core.excludesFile", "gone/list"]);
    assert!(succeeds(&repo, &STATUS).contains("new.md"));
    plant_huge(&repo.join("gone/list"));
    refuses(&repo.join("docs"), &STATUS, "core.excludesFile");
}

#[cfg(unix)]
mod pipes {
    use super::*;
    use std::process::{Command, Stdio};

    fn plant_pipe(path: &Path) {
        std::fs::create_dir_all(path.parent().expect("a folder")).expect("folder");
        let _ = std::fs::remove_file(path);
        let made = Command::new("mkfifo").arg(path).status().expect("mkfifo");
        assert!(made.success());
    }

    /// The weapon half: whether an unhardened `git` is still waiting after a second.
    fn holds(cwd: &Path, args: &[&str]) -> bool {
        let mut child = Command::new("git")
            .args(args)
            .current_dir(cwd)
            .env_clear()
            .envs(isolated_environment())
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .expect("git");
        for _ in 0..100 {
            if child.try_wait().expect("git").is_some() {
                return false;
            }
            std::thread::sleep(Duration::from_millis(10));
        }
        child.kill().expect("killed");
        child.wait().expect("ended");
        true
    }

    #[test]
    fn a_pipe_named_for_an_order_or_for_names_is_never_opened() {
        let blame: &[&str] = &["blame", "--porcelain", "HEAD", "--", "note.md"];
        let cases: [(&str, &[&[&str]]); 3] = [
            (
                "diff.orderFile",
                &[
                    &["log", "--raw", "--format=%H"],
                    &["diff", "--name-only", "HEAD"],
                    &STATUS,
                    &["commit", "-a", "-q", "-m", "two"],
                ],
            ),
            (
                "mailmap.file",
                &[&["log", "--format=%H"], &["show", "HEAD:note.md"], blame],
            ),
            ("blame.ignoreRevsFile", &[blame]),
        ];
        for (setting, runs) in cases {
            for args in runs {
                let base = TempDir::new("pipe-setting");
                let repo = changed(&base);
                let pipe = base.join("pipe");
                plant_pipe(&pipe);
                plain_git(&repo, &["config", setting, &for_git(&pipe)]);
                assert!(holds(&repo, args), "fixture: {setting} holds {args:?}");
                // What the `git` killed there left behind.
                let _ = std::fs::remove_file(repo.join(".git/index.lock"));
                succeeds(&repo, args);
            }
        }
    }

    #[test]
    fn a_pipe_named_for_ignored_names_or_attributes_is_refused_before_git_opens_it() {
        for setting in ["core.excludesFile", "core.attributesFile"] {
            let base = TempDir::new("pipe-refused");
            let repo = changed(&base);
            let pipe = base.join("pipe");
            plant_pipe(&pipe);
            plain_git(&repo, &["config", setting, &for_git(&pipe)]);
            assert!(holds(&repo, &STATUS), "fixture: {setting} holds git");
            refuses(&repo, &STATUS, setting);
        }
        let base = TempDir::new("pipe-fixed");
        let repo = changed(&base);
        plant_pipe(&repo.join(".git/info/exclude"));
        assert!(holds(&repo, &STATUS), "fixture: the pipe holds git");
        refuses(&repo, &STATUS, "info/exclude");
    }

    /// `status` runs `git` in a checked-out submodule, whose own config then counts.
    #[test]
    fn a_pipe_named_by_a_submodules_config_is_refused_too() {
        let base = TempDir::new("pipe-submodule");
        let inner = new_repository(&base, "inner");
        commit_note(&inner);
        let repo = changed(&base);
        plain_git(
            &repo,
            &[
                "-c",
                "protocol.file.allow=always",
                "submodule",
                "add",
                "-q",
                &for_git(&inner),
                "sub",
            ],
        );
        let pipe = base.join("pipe");
        plant_pipe(&pipe);
        plain_git(
            &repo.join("sub"),
            &["config", "core.excludesFile", &for_git(&pipe)],
        );
        refuses(&repo, &STATUS, "core.excludesFile");
    }
}
