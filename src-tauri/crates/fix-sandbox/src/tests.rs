use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use super::*;

#[test]
fn the_output_tail_drops_the_front_at_a_character_boundary() {
    let mut tail = Tail::new(5);
    tail.push("ab".as_bytes());
    assert_eq!(tail.text(), ("ab".to_string(), false));
    tail.push("가나".as_bytes());
    // Eight bytes, five kept: the cut lands inside the first syllable, which is dropped whole.
    assert_eq!(tail.text(), ("나".to_string(), true));
}

#[test]
fn ordinary_checks_are_not_the_persons_to_run() {
    for (command, args) in [
        ("git", &["status"][..]),
        ("git", &["diff", "--stat"]),
        ("pnpm", &["vitest", "run", "src/a.test.ts"]),
        ("sh", &["-c", "cargo test -p x && echo ghost"]),
    ] {
        let args: Vec<String> = args.iter().map(|arg| arg.to_string()).collect();
        assert_eq!(refusal(command, &args), None, "{command} {args:?}");
    }
}

#[test]
fn a_scope_travels_whole_and_a_relative_path_or_climbing_branch_is_refused() {
    let scope = Scope {
        places: Places {
            folders: vec![PathBuf::from("/fixes/repo/leaf")],
            admin_folders: vec![PathBuf::from("/repo/.git/worktrees/leaf")],
            common_folder: PathBuf::from("/repo/.git"),
            branch: "atlas/fix-a".to_string(),
            temp_parent: PathBuf::from("/fixes/repo/.atlas-tmp-leaf"),
        },
        hidden: Hidden {
            home: Some(PathBuf::from("/Users/someone")),
            app_data: PathBuf::from("/app"),
        },
        path: "/usr/bin:/bin".to_string(),
    };
    assert_eq!(
        Scope::from_variable(&scope.to_variable()),
        Ok(scope.clone())
    );
    let mut relative = scope.clone();
    relative.places.common_folder = PathBuf::from("repo/.git");
    assert!(Scope::from_variable(&relative.to_variable()).is_err());
    let mut climbing = scope.clone();
    climbing.places.branch = "../../config".to_string();
    assert!(Scope::from_variable(&climbing.to_variable()).is_err());
    let mut none = scope;
    none.places.folders.clear();
    assert!(Scope::from_variable(&none.to_variable()).is_err());
}

/// A repository with one fix worktree on `atlas/fix-test`, and a folder outside both.
#[cfg(target_os = "macos")]
struct Fix {
    _root: tempfile::TempDir,
    checkout: PathBuf,
    worktree: PathBuf,
    outside: PathBuf,
    scope: Scope,
}

#[cfg(target_os = "macos")]
fn git(folder: &Path, args: &[&str]) -> String {
    let output = Command::new("git")
        .args(args)
        .current_dir(folder)
        .env("GIT_CONFIG_GLOBAL", "/dev/null")
        .env("GIT_CONFIG_NOSYSTEM", "1")
        .output()
        .unwrap();
    assert!(output.status.success(), "git {args:?}: {output:?}");
    String::from_utf8_lossy(&output.stdout).trim().to_string()
}

#[cfg(target_os = "macos")]
impl Fix {
    fn new() -> Self {
        let root = tempfile::tempdir().unwrap();
        let base = std::fs::canonicalize(root.path()).unwrap();
        let checkout = base.join("checkout");
        let group = base.join("fixes");
        let outside = base.join("outside");
        for folder in [&checkout, &group, &outside] {
            std::fs::create_dir_all(folder).unwrap();
        }
        git(&checkout, &["init", "-q", "-b", "main"]);
        git(&checkout, &["config", "user.email", "fix@example.test"]);
        git(&checkout, &["config", "user.name", "Fix"]);
        std::fs::write(checkout.join("app.ts"), "export {};\n").unwrap();
        git(&checkout, &["add", "app.ts"]);
        git(&checkout, &["commit", "-q", "-m", "start"]);
        let worktree = group.join("leaf");
        let worktree_text = worktree.to_string_lossy().into_owned();
        git(
            &checkout,
            &[
                "worktree",
                "add",
                "-q",
                "-b",
                "atlas/fix-test",
                &worktree_text,
            ],
        );
        let common = checkout.join(".git");
        let scope = Scope {
            places: Places {
                folders: vec![worktree.clone()],
                admin_folders: vec![common.join("worktrees/leaf")],
                common_folder: common,
                branch: "atlas/fix-test".to_string(),
                temp_parent: group.join(".atlas-tmp-leaf"),
            },
            hidden: Hidden {
                home: None,
                app_data: base.join("app-data"),
            },
            path: "/usr/bin:/bin".to_string(),
        };
        Self {
            _root: root,
            checkout,
            worktree,
            outside,
            scope,
        }
    }

    fn run(&self, line: &str, cwd: Option<&str>) -> Result<Ran, NotRun> {
        run_line(&self.scope, line, cwd, LIMITS, &|| false)
    }
}

#[cfg(target_os = "macos")]
const LIMITS: Limits = Limits {
    tail_bytes: 4096,
    time: Duration::from_secs(60),
};

#[cfg(target_os = "macos")]
#[test]
fn a_line_inside_the_fix_runs_and_reports_how_it_ended() {
    let fix = Fix::new();
    let ran = fix.run("echo out; echo err >&2; exit 3", None).unwrap();
    assert_eq!(ran.exit_code, Some(3));
    assert_eq!(
        (ran.stdout.as_str(), ran.stderr.as_str()),
        ("out\n", "err\n")
    );
    assert_eq!((ran.stopped, ran.cwd), (None, fix.worktree.clone()));
    // Its temporary folder goes with it.
    let temps = std::fs::read_dir(&fix.scope.places.temp_parent).unwrap();
    assert_eq!(temps.count(), 0);
}

#[cfg(target_os = "macos")]
#[test]
fn a_write_lands_inside_the_fix_and_fails_everywhere_else() {
    let fix = Fix::new();
    let outside = fix.outside.join("escaped");
    let checkout = fix.checkout.join("escaped");
    let line = format!(
        "touch inside; touch '{}'; touch '{}'; git config --local core.x 1",
        outside.display(),
        checkout.display()
    );
    let ran = fix.run(&line, None).unwrap();
    assert!(fix.worktree.join("inside").exists());
    assert!(!outside.exists() && !checkout.exists(), "{ran:?}");
    assert_ne!(ran.exit_code, Some(0), "{ran:?}");
    assert!(ran.stderr.contains("Operation not permitted"), "{ran:?}");
}

#[cfg(target_os = "macos")]
#[test]
fn remote_and_merge_lines_and_gh_run_nothing() {
    let fix = Fix::new();
    for (line, reason) in [
        (
            "touch marker && git push origin HEAD",
            Refusal::GitRemoteOrMerge,
        ),
        ("touch marker; git -C . fetch", Refusal::GitRemoteOrMerge),
        ("touch marker && git merge main", Refusal::GitRemoteOrMerge),
        ("touch marker | gh pr create", Refusal::Gh),
    ] {
        assert_eq!(fix.run(line, None), Err(NotRun::Refused(reason)), "{line}");
    }
    assert!(!fix.worktree.join("marker").exists());
}

#[cfg(target_os = "macos")]
#[test]
fn a_working_folder_outside_the_fix_runs_nothing() {
    let fix = Fix::new();
    let outside = fix.outside.to_string_lossy().into_owned();
    for cwd in [outside.as_str(), "..", "../../checkout"] {
        assert_eq!(
            fix.run("touch marker", Some(cwd)),
            Err(NotRun::CwdOutside),
            "{cwd}"
        );
    }
    std::fs::create_dir(fix.worktree.join("src")).unwrap();
    let ran = fix.run("pwd", Some("src")).unwrap();
    assert_eq!(ran.cwd, fix.worktree.join("src"));
}

#[cfg(target_os = "macos")]
#[test]
fn a_stop_ends_the_whole_group_and_a_gone_fix_runs_nothing_more() {
    let fix = Fix::new();
    let stop = AtomicBool::new(false);
    let ran = std::thread::scope(|threads| {
        let running = threads.spawn(|| {
            run_line(
                &fix.scope,
                "(sleep 30; touch late) & sleep 30",
                None,
                LIMITS,
                &|| stop.load(Ordering::Relaxed),
            )
        });
        std::thread::sleep(Duration::from_millis(300));
        stop.store(true, Ordering::Relaxed);
        running.join().unwrap().unwrap()
    });
    assert_eq!(ran.stopped, Some(Stopped::Cancelled));
    assert!(ran.duration < Duration::from_secs(10), "{ran:?}");

    let gone = std::thread::scope(|threads| {
        let running = threads.spawn(|| fix.run("sleep 30", None));
        std::thread::sleep(Duration::from_millis(300));
        let worktree = fix.worktree.to_string_lossy().into_owned();
        git(&fix.checkout, &["worktree", "remove", "--force", &worktree]);
        running.join().unwrap().unwrap()
    });
    assert_eq!(gone.stopped, Some(Stopped::FixGone));
    assert_eq!(fix.run("true", None), Err(NotRun::FixGone));
}
