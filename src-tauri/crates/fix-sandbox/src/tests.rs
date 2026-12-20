#[cfg(target_os = "macos")]
use std::path::Path;
use std::path::PathBuf;
#[cfg(target_os = "macos")]
use std::process::Command;
#[cfg(target_os = "macos")]
use std::sync::atomic::{AtomicBool, Ordering};
#[cfg(target_os = "macos")]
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
            worktree_id: Some(7),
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
    /// The home folder the sandbox is told of, inside the test's own folder.
    home: PathBuf,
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
        let home = base.join("home");
        for folder in [&checkout, &group, &outside, &home] {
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
                worktree_id: folder_id(&worktree),
            },
            hidden: Hidden {
                home: Some(home.clone()),
                app_data: base.join("app-data"),
            },
            path: "/usr/bin:/bin".to_string(),
        };
        Self {
            _root: root,
            checkout,
            worktree,
            outside,
            home,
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
    let mut left: Vec<_> = temps.map(|entry| entry.unwrap().file_name()).collect();
    left.sort();
    assert_eq!(
        left,
        ["objects", "packed-refs-clear"].map(std::ffi::OsString::from)
    );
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

/// A fix's commit writes its objects to the fix's own store; once the command ends they are in
/// the repository too, so the person's Git resolves the fix branch.
#[cfg(target_os = "macos")]
#[test]
fn a_commit_runs_and_its_objects_reach_the_repository_after_the_command() {
    let fix = Fix::new();
    // As in a clone with recorded resolutions on: Git locks the packed ref list on every update
    // and would make a folder for resolutions.
    git(&fix.checkout, &["pack-refs", "--all"]);
    git(&fix.checkout, &["config", "rerere.enabled", "true"]);
    let line =
        "echo fixed > app.ts && git add app.ts && git commit -q -m fix && git rev-parse HEAD";
    let ran = fix.run(line, None).unwrap();
    assert_eq!(ran.exit_code, Some(0), "{ran:?}");
    let tip = ran.stdout.trim().to_string();
    assert_eq!(git(&fix.checkout, &["rev-parse", "atlas/fix-test"]), tip);
    // Read from the shared store alone: the fix's own store is not consulted outside the sandbox.
    assert_eq!(git(&fix.checkout, &["cat-file", "-t", &tip]), "commit");
    assert_eq!(
        git(&fix.checkout, &["show", "atlas/fix-test:app.ts"]),
        "fixed"
    );
    assert!(ran.stderr.is_empty(), "{ran:?}");
}

/// The shared store is read-only to a command: an object the person's branches need can be
/// neither deleted nor overwritten.
#[cfg(target_os = "macos")]
#[test]
fn a_command_cannot_delete_or_overwrite_a_shared_object() {
    let fix = Fix::new();
    let blob = git(&fix.checkout, &["rev-parse", "HEAD:app.ts"]);
    let (folder, file) = blob.split_at(2);
    let object = fix
        .scope
        .places
        .common_folder
        .join("objects")
        .join(folder)
        .join(file);
    let text = object.to_string_lossy().into_owned();
    let line = format!(
        "rm -f '{text}'; chmod u+w '{text}'; echo x > '{text}'; mv '{text}' '{text}.moved'"
    );
    fix.run(&line, None).unwrap();
    assert!(object.exists());
    assert_eq!(git(&fix.checkout, &["cat-file", "-p", &blob]), "export {};");
}

/// Ba95a928's review: a command must not rewrite what tells Git, and the app, which worktree and
/// repository a folder is, nor any agent's settings in the fix.
#[cfg(target_os = "macos")]
#[test]
fn a_command_cannot_rewrite_the_gitfile_the_worktree_records_or_agent_settings() {
    let fix = Fix::new();
    let admin = fix.scope.places.admin_folders[0].clone();
    let gitfile_before = std::fs::read_to_string(fix.worktree.join(".git")).unwrap();
    let records_before: Vec<String> = ["gitdir", "commondir"]
        .iter()
        .map(|name| std::fs::read_to_string(admin.join(name)).unwrap())
        .collect();
    std::fs::create_dir(fix.worktree.join(".claude")).unwrap();
    let main_git = fix.checkout.join(".git");
    let line = format!(
        "echo 'gitdir: {main}' > .git; rm -f .git; mkdir -p .git/hooks; \
         echo x > '{admin}/gitdir'; echo .. > '{admin}/commondir'; touch '{admin}/locked'; \
         echo '{{}}' > .claude/settings.json; mkdir .Codex; mkdir .agents; echo x > .mcp.json; \
         echo x > .MCP.json; touch ordinary.txt",
        main = main_git.display(),
        admin = admin.display()
    );
    fix.run(&line, None).unwrap();
    assert_eq!(
        std::fs::read_to_string(fix.worktree.join(".git")).unwrap(),
        gitfile_before
    );
    for (name, before) in ["gitdir", "commondir"].iter().zip(&records_before) {
        assert_eq!(&std::fs::read_to_string(admin.join(name)).unwrap(), before);
    }
    assert!(!admin.join("locked").exists());
    for name in [
        ".claude/settings.json",
        ".Codex",
        ".codex",
        ".agents",
        ".mcp.json",
    ] {
        assert!(!fix.worktree.join(name).exists(), "{name}");
    }
    assert!(fix.worktree.join("ordinary.txt").exists());
    // Nor can the worktree folder itself go, to be put back as something else.
    let parent = fix
        .worktree
        .parent()
        .unwrap()
        .to_string_lossy()
        .into_owned();
    fix.run(&format!("cd '{parent}' && rm -rf leaf"), None)
        .unwrap();
    assert!(fix.worktree.join("app.ts").exists() || fix.worktree.join(".git").exists());
}

/// Under the home folder a command reads the fix, the repository's `.git`, Git's settings and the
/// toolchains, nothing else: no history, no keys, no other project's secrets.
#[cfg(target_os = "macos")]
#[test]
fn under_home_only_the_fix_git_settings_and_toolchains_are_readable() {
    let fix = Fix::new();
    let plant = |relative: &str| {
        let file = fix.home.join(relative);
        std::fs::create_dir_all(file.parent().unwrap()).unwrap();
        std::fs::write(&file, format!("# text of {relative}\n")).unwrap();
    };
    let secret = [
        ".zsh_history",
        ".ssh/id_ed25519",
        ".aws/credentials",
        "projects/other/.env",
        ".cargo/credentials.toml",
        ".config/gh/hosts.yml",
        ".npmrc",
    ];
    let open = [
        ".gitconfig",
        ".cargo/registry/index/x",
        ".rustup/settings.toml",
        "Library/pnpm/store/v10/files/00/package.json",
    ];
    for relative in secret.iter().chain(&open) {
        plant(relative);
    }
    for relative in secret {
        let line = format!("cat '{}'", fix.home.join(relative).display());
        let ran = fix.run(&line, None).unwrap();
        assert_ne!(ran.exit_code, Some(0), "{relative} was read: {ran:?}");
        assert!(!ran.stdout.contains("text of"), "{relative}");
    }
    for relative in open {
        let line = format!("cat '{}'", fix.home.join(relative).display());
        let ran = fix.run(&line, None).unwrap();
        assert_eq!(ran.stdout, format!("# text of {relative}\n"), "{ran:?}");
    }
    // The repository's `.git` stays readable, so Git works from the fix.
    let ran = fix.run("git log --oneline", None).unwrap();
    assert_eq!(ran.exit_code, Some(0), "{ran:?}");
    // pnpm is told the home store and may record the project there, but no package file changes:
    // other projects' `node_modules` share them.
    let store = fix.home.join("Library/pnpm/store");
    let package = store.join("v10/files/00/package.json");
    let line = format!(
        "echo \"$npm_config_store_dir|$RUSTC_WRAPPER|\"; rmdir '{0}' || ln -s .. '{0}/leaf'; echo x > '{1}'",
        store.join("v10/projects").display(),
        package.display(),
    );
    let ran = fix.run(&line, None).unwrap();
    assert_eq!(ran.stdout, format!("{}||\n", store.display()), "{ran:?}");
    assert!(store.join("v10/projects/leaf").is_symlink(), "{ran:?}");
    assert_eq!(
        std::fs::read_to_string(&package).unwrap(),
        "# text of Library/pnpm/store/v10/files/00/package.json\n"
    );
}

/// A fix discarded and started again under its name is a new folder; an old session's scope does
/// not reach it.
#[cfg(target_os = "macos")]
#[test]
fn a_fix_started_again_under_its_name_is_not_the_old_scope() {
    let fix = Fix::new();
    assert!(fix.scope.standing());
    let worktree = fix.worktree.to_string_lossy().into_owned();
    git(&fix.checkout, &["worktree", "remove", "--force", &worktree]);
    git(&fix.checkout, &["branch", "-D", "atlas/fix-test"]);
    git(
        &fix.checkout,
        &["worktree", "add", "-q", "-b", "atlas/fix-test", &worktree],
    );
    assert!(!fix.scope.standing());
    assert_eq!(fix.run("touch marker", None), Err(NotRun::FixGone));
}

/// A second repository under the home folder, unreadable to commands, with one object of its own.
#[cfg(target_os = "macos")]
fn other_repository(fix: &Fix) -> (PathBuf, String) {
    let other = fix.home.join("projects/other");
    std::fs::create_dir_all(&other).unwrap();
    git(&other, &["init", "-q"]);
    std::fs::write(other.join("secret.txt"), "OTHER-REPO-SECRET\n").unwrap();
    let id = git(&other, &["hash-object", "-w", "secret.txt"]);
    (other.join(".git/objects"), id)
}

/// The second review's reproduction: a command swaps the fix's own store, or a folder in it, for a
/// link. Atlas, copying objects afterwards outside the sandbox, must neither delete through the
/// link nor copy another repository's objects into this one.
#[cfg(target_os = "macos")]
#[test]
fn a_command_cannot_swap_its_object_store_or_temp_folder_for_a_link() {
    let fix = Fix::new();
    let victim = fix.outside.join("victim");
    std::fs::create_dir_all(victim.join("info")).unwrap();
    let (other_objects, id) = other_repository(&fix);
    let line = format!(
        "rmdir \"$GIT_OBJECT_DIRECTORY\" && ln -s '{victim}' \"$GIT_OBJECT_DIRECTORY\"; \
         ln -s '{other}/{dir}' \"$GIT_OBJECT_DIRECTORY/{dir}\"; \
         mkdir \"$GIT_OBJECT_DIRECTORY/info\"; \
         rmdir \"$TMPDIR\" && ln -s '{victim}' \"$TMPDIR\"; \
         ls -A \"$GIT_OBJECT_DIRECTORY\"",
        victim = victim.display(),
        other = other_objects.display(),
        dir = &id[..2],
    );
    let ran = fix.run(&line, None).unwrap();
    assert_eq!(ran.stdout, "", "{ran:?}");
    let store = fix.scope.places.temp_parent.join("objects");
    assert!(!std::fs::symlink_metadata(&store).unwrap().is_symlink());
    assert!(victim.join("info").is_dir(), "{ran:?}");
    let found = Command::new("git")
        .args(["cat-file", "-e", &id])
        .current_dir(&fix.checkout)
        .status()
        .unwrap();
    assert!(
        !found.success(),
        "another repository's object was copied in"
    );
}

/// A folder holding a link can still be moved into the store from the command's temporary folder:
/// the link goes after the command, said in its error output, and nothing reaches the repository.
#[cfg(target_os = "macos")]
#[test]
fn a_link_moved_into_the_store_is_removed_and_copies_nothing() {
    let fix = Fix::new();
    let (other_objects, id) = other_repository(&fix);
    let (dir, rest) = id.split_at(2);
    let line = format!(
        "mkdir \"$TMPDIR/{dir}\" && ln -s '{other}/{dir}/{rest}' \"$TMPDIR/{dir}/{rest}\" && \
         mv \"$TMPDIR/{dir}\" \"$GIT_OBJECT_DIRECTORY/{dir}\" && echo moved",
        other = other_objects.display(),
    );
    let ran = fix.run(&line, None).unwrap();
    assert_eq!(ran.stdout, "moved\n", "{ran:?}");
    assert!(ran.stderr.contains("removed 1 link(s)"), "{ran:?}");
    let store = fix.scope.places.temp_parent.join("objects");
    assert!(std::fs::symlink_metadata(store.join(dir).join(rest)).is_err());
    assert!(
        other_objects.join(dir).join(rest).is_file(),
        "the link's target stays"
    );
    let found = Command::new("git")
        .args(["cat-file", "-e", &id])
        .current_dir(&fix.checkout)
        .status()
        .unwrap();
    assert!(
        !found.success(),
        "another repository's object was copied in"
    );
}

/// The third review's reproduction: a folder holding a link moved into the worktree's
/// administrative folder. The person's own Git, committing there later, would append its log to
/// the file the link leads to. The link goes once the command ends; the file is untouched.
#[cfg(target_os = "macos")]
#[test]
fn a_link_moved_into_the_administrative_folder_is_removed() {
    let fix = Fix::new();
    let outside = fix.outside.join("precious.txt");
    std::fs::write(&outside, "precious\n").unwrap();
    let admin = fix.scope.places.admin_folders[0].clone();
    let line = format!(
        "mkdir \"$TMPDIR/logs\" && ln -s '{outside}' \"$TMPDIR/logs/HEAD\" && \
         rm -rf '{admin}/logs' && mv \"$TMPDIR/logs\" '{admin}/logs' && echo moved",
        outside = outside.display(),
        admin = admin.display(),
    );
    let ran = fix.run(&line, None).unwrap();
    assert_eq!(ran.stdout, "moved\n", "{ran:?}");
    assert!(ran.stderr.contains("removed 1 link(s)"), "{ran:?}");
    assert!(std::fs::symlink_metadata(admin.join("logs/HEAD")).is_err());
    std::fs::write(fix.worktree.join("app.ts"), "export const fixed = 1;\n").unwrap();
    git(
        &fix.worktree,
        &["commit", "-qam", "the person's own commit"],
    );
    assert_eq!(std::fs::read_to_string(&outside).unwrap(), "precious\n");
}

/// A link swapped in after the check, by a command still running, is read inside the sandbox:
/// it leads only to what a command could read, so another repository's objects stay out.
#[cfg(target_os = "macos")]
#[test]
fn the_store_is_read_inside_the_sandbox() {
    let fix = Fix::new();
    let (other_objects, id) = other_repository(&fix);
    let store = fix.scope.places.temp_parent.join("objects");
    std::fs::create_dir_all(&store).unwrap();
    std::os::unix::fs::symlink(other_objects.join(&id[..2]), store.join(&id[..2])).unwrap();
    let listed = crate::sandbox::read_only_git(
        &fix.scope,
        &[
            "cat-file",
            "--batch-all-objects",
            "--batch-check=%(objectname)",
        ],
    )
    .output()
    .unwrap();
    assert!(
        !String::from_utf8_lossy(&listed.stdout).contains(&id),
        "{listed:?}"
    );
}

/// A `packed-refs.lock` a command leaves would stop the person's next `branch -D` or `gc`; Atlas
/// lets it go after the command, but never one that was there before.
#[cfg(target_os = "macos")]
#[test]
fn a_lock_the_command_left_goes_and_one_held_before_stays() {
    let fix = Fix::new();
    let lock = fix.scope.places.common_folder.join("packed-refs.lock");
    let ran = fix
        .run(
            "touch \"$(git rev-parse --git-common-dir)/packed-refs.lock\"",
            None,
        )
        .unwrap();
    assert_eq!(ran.exit_code, Some(0), "{ran:?}");
    assert!(!lock.exists());
    std::fs::write(&lock, "").unwrap();
    fix.run("true", None).unwrap();
    assert!(
        lock.exists(),
        "a lock held before the command is not the command's"
    );
}

/// A lock held before any command of the fix ended cleanly is the person's: it stays however old.
#[cfg(target_os = "macos")]
#[test]
fn the_persons_old_lock_stays() {
    let fix = Fix::new();
    let lock = fix.scope.places.common_folder.join("packed-refs.lock");
    std::fs::write(&lock, "").unwrap();
    age(&lock);
    fix.run("true", None).unwrap();
    fix.run("true", None).unwrap();
    crate::clear_left_lock(
        &fix.scope.places.common_folder,
        &fix.scope.places.temp_parent,
    );
    assert!(lock.exists(), "the person's lock was cleared");
}

/// A job a command left running can make the lock again after the command ended. The next command,
/// or discarding the fix, clears it once it is older than Git ever holds one, because Atlas's
/// record says the last command ended with none held.
#[cfg(target_os = "macos")]
#[test]
fn a_lock_made_after_a_clean_end_goes_before_the_next_command_once_stale() {
    let fix = Fix::new();
    let common = fix.scope.places.common_folder.clone();
    let lock = common.join("packed-refs.lock");
    fix.run("true", None).unwrap();
    std::fs::write(&lock, "").unwrap();
    let held = fix
        .run(
            "test -e \"$(git rev-parse --git-common-dir)/packed-refs.lock\" && echo held",
            None,
        )
        .unwrap();
    assert_eq!(
        held.stdout, "held\n",
        "a fresh lock may be Git's own, held right now"
    );
    age(&lock);
    let ran = fix
        .run(
            "test -e \"$(git rev-parse --git-common-dir)/packed-refs.lock\" || echo free",
            None,
        )
        .unwrap();
    assert_eq!(ran.stdout, "free\n", "{ran:?}");
    assert!(
        ran.stderr.contains("removed a packed-refs.lock"),
        "the person is told: {ran:?}"
    );

    std::fs::write(&lock, "").unwrap();
    age(&lock);
    crate::clear_left_lock(&common, &fix.scope.places.temp_parent);
    assert!(!lock.exists());
}

/// Dates `file` two minutes back, past the age Git holds a lock.
#[cfg(target_os = "macos")]
fn age(file: &Path) {
    let back = std::time::SystemTime::now() - Duration::from_secs(120);
    std::fs::File::options()
        .write(true)
        .open(file)
        .unwrap()
        .set_modified(back)
        .unwrap();
}

/// The fourth review's reproduction: a folder holding a link, made unreadable but still passable
/// in the temporary folder and moved into the administrative folder. The walk cannot read it, so
/// Atlas stops trusting the fix and runs nothing more in it; the file the link leads to stays as
/// it was. Changing a mode there directly is refused.
#[cfg(target_os = "macos")]
#[test]
fn a_folder_the_walk_cannot_read_makes_the_fix_untrusted() {
    let fix = Fix::new();
    let outside = fix.outside.join("precious.txt");
    std::fs::write(&outside, "precious\n").unwrap();
    let admin = fix.scope.places.admin_folders[0].clone();
    let refused = fix
        .run(
            &format!(
                "chmod 300 '{0}/logs' || chmod +a 'everyone deny list' '{0}/logs' || echo kept",
                admin.display()
            ),
            None,
        )
        .unwrap();
    assert_eq!(refused.stdout, "kept\n", "{refused:?}");
    let line = format!(
        "mkdir \"$TMPDIR/logs\" && ln -s '{outside}' \"$TMPDIR/logs/HEAD\" && \
         chmod 300 \"$TMPDIR/logs\" && rm -rf '{admin}/logs' && \
         mv \"$TMPDIR/logs\" '{admin}/logs' && echo moved",
        outside = outside.display(),
        admin = admin.display(),
    );
    let ran = fix.run(&line, None).unwrap();
    assert_eq!(ran.stdout, "moved\n", "{ran:?}");
    assert!(ran.stderr.contains(crate::UNTRUSTED_LINE), "{ran:?}");
    assert!(crate::untrusted(&fix.scope.places.temp_parent).is_some());
    assert_eq!(
        fix.run("true", None),
        Err(NotRun::Untrusted(crate::UNTRUSTED_LINE.to_string()))
    );
    assert_eq!(std::fs::read_to_string(&outside).unwrap(), "precious\n");
    // Let the test's folder go.
    let logs = admin.join("logs");
    std::fs::set_permissions(&logs, std::os::unix::fs::PermissionsExt::from_mode(0o755)).unwrap();
}
