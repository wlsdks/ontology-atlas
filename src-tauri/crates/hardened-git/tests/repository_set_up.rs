//! The worktree a person starts work in runs the repository's own programs, and no other run does.
#![cfg(unix)]

mod support;

use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use hardened_git::{
    GitInvocation, GitOutput, GitRunError, HardeningError, PersonsWorktree, add_persons_worktree,
    run_git,
};
use support::{TempDir, commit_note, isolated_environment, new_repository, plain_git};

const PATIENCE: Duration = Duration::from_secs(60);

struct Planted {
    base: TempDir,
    repository: PathBuf,
    /// What the repository's programs write their names into.
    ran: PathBuf,
}

impl Planted {
    fn new(label: &str) -> Self {
        let base = TempDir::new(label);
        let repository = new_repository(&base, "repo");
        commit_note(&repository);
        let ran = base.join("RAN");
        Self {
            base,
            repository,
            ran,
        }
    }

    fn hook(&self, body: &str) {
        let hooks = self.repository.join(".git/hooks");
        std::fs::create_dir_all(&hooks).expect("hooks folder");
        let hook = hooks.join("post-checkout");
        std::fs::write(&hook, format!("#!/bin/sh\n{body}\n")).expect("hook");
        std::fs::set_permissions(&hook, std::fs::Permissions::from_mode(0o755)).expect("chmod");
    }

    fn ran(&self) -> String {
        std::fs::read_to_string(&self.ran).unwrap_or_default()
    }

    fn add(&self, name: &str, stop: &dyn Fn() -> bool) -> (Result<GitOutput, GitRunError>, String) {
        plain_git(&self.repository, &["branch", "--no-track", name]);
        let printed = Arc::new(Mutex::new(Vec::new()));
        let listener = Arc::clone(&printed);
        let answer = add_persons_worktree(
            &support::Alone,
            PersonsWorktree {
                repository: &self.repository,
                folder: &self.base.join(name),
                branch: name,
                timeout: PATIENCE,
                stop,
                on_spawn: None,
                end_group: &|git| {
                    let _ = std::process::Command::new("kill")
                        .args(["-KILL", "--", &format!("-{}", git.id())])
                        .status();
                },
                heard: Arc::new(move |bytes| {
                    listener.lock().expect("heard").extend_from_slice(bytes);
                }),
                environment: isolated_environment(),
            },
        );
        let heard = String::from_utf8_lossy(&printed.lock().expect("heard")).into_owned();
        (answer, heard)
    }

    fn lists(&self, folder: &Path) -> bool {
        plain_git(&self.repository, &["worktree", "list"])
            .contains(folder.to_str().expect("a folder in text"))
    }
}

fn hardened(cwd: &Path, args: &[&str]) -> Result<GitOutput, GitRunError> {
    let args: Vec<String> = args.iter().map(|arg| (*arg).to_string()).collect();
    let mut invocation = GitInvocation::new(cwd, &args);
    invocation.purpose = support::in_a_turn();
    invocation.environment = Some(isolated_environment());
    run_git(invocation)
}

#[test]
fn only_the_worktree_a_person_starts_in_runs_the_hook() {
    let planted = Planted::new("persons-hook");
    // The two forms of a hook, and what a hook asks its own `git`: a pattern stays a pattern.
    planted.hook(&format!(
        "echo hook >> {0}; git ls-files '*.md' >> {0}; echo to-the-person",
        planted.ran.display()
    ));
    let named = format!("echo named >> {}", planted.ran.display());
    for (key, value) in [
        ("hook.named.command", named.as_str()),
        ("hook.named.event", "post-checkout"),
    ] {
        plain_git(&planted.repository, &["config", key, value]);
    }
    let other = planted.base.join("other");
    let other = other.to_str().expect("text");
    let added = hardened(
        &planted.repository,
        &["worktree", "add", "-q", "--no-track", "-b", "other", other],
    );
    assert!(added.expect("it ran").success());
    hardened(
        &planted.repository,
        &["checkout", "-q", "HEAD", "--", "note.md"],
    )
    .expect("it ran");
    assert_eq!(planted.ran(), "", "a hook ran where hooks are off");

    let (answer, heard) = planted.add("own", &|| false);
    assert_eq!(answer.expect("it ran").code, Some(0));
    let ran = planted.ran();
    assert!(ran.contains("hook\nnote.md\n"), "{ran}");
    assert_eq!(heard, "to-the-person\n");
}

#[test]
fn the_repositorys_own_filter_writes_the_files_there_and_stops_every_other_run() {
    let planted = Planted::new("persons-filter");
    std::fs::write(
        planted.repository.join(".gitattributes"),
        "*.txt filter=own\n",
    )
    .expect("attributes");
    std::fs::write(planted.repository.join("a.txt"), "stored\n").expect("file");
    plain_git(&planted.repository, &["add", "-A"]);
    plain_git(&planted.repository, &["commit", "-qm", "filtered"]);
    plain_git(
        &planted.repository,
        &["config", "filter.own.smudge", "sed s/stored/shown/"],
    );
    let other = planted.base.join("other");
    let refused = hardened(
        &planted.repository,
        &["worktree", "add", other.to_str().expect("text"), "HEAD"],
    );
    assert!(
        matches!(
            refused,
            Err(GitRunError::Hardening(HardeningError::FilterReplaced(_)))
        ),
        "{refused:?}"
    );
    let (answer, _) = planted.add("own", &|| false);
    assert!(answer.expect("it ran").success());
    let written = std::fs::read_to_string(planted.base.join("own/a.txt")).expect("the file");
    assert_eq!(written, "shown\n");
}

#[test]
fn a_hook_that_fails_floods_or_never_ends_leaves_a_worktree_and_is_ended() {
    let planted = Planted::new("persons-hangs");
    planted.hook("echo too-bad >&2; exit 3");
    let (answer, heard) = planted.add("failed", &|| false);
    assert_eq!(answer.expect("it ran").code, Some(3));
    assert_eq!(heard, "too-bad\n");
    assert!(planted.lists(&planted.base.join("failed")));

    planted.hook("yes 0123456789 2>/dev/null | head -c 20000000");
    let (answer, heard) = planted.add("floods", &|| false);
    assert!(answer.expect("it ran").success());
    assert_eq!(heard.len(), 20_000_000);

    let pid = planted.base.join("PID");
    planted.hook(&format!(
        "echo $$ > {}; while kill -0 {}; do sleep 0.2; done",
        pid.display(),
        std::process::id()
    ));
    let (answer, _) = planted.add("hangs", &|| {
        std::fs::read_to_string(&pid).is_ok_and(|text| text.ends_with('\n'))
    });
    assert!(matches!(answer, Err(GitRunError::Stopped)), "{answer:?}");
    assert!(planted.lists(&planted.base.join("hangs")));
    let pid = std::fs::read_to_string(pid).expect("the hook began");
    let is_there = || {
        let asked = std::process::Command::new("kill")
            .args(["-0", pid.trim()])
            .output();
        asked.expect("kill").status.success()
    };
    // An ended program keeps its number until the one that took it in has waited for it.
    let limit = std::time::Instant::now() + std::time::Duration::from_secs(5);
    while is_there() {
        assert!(std::time::Instant::now() < limit, "the hook still runs");
        std::thread::sleep(std::time::Duration::from_millis(20));
    }
}
