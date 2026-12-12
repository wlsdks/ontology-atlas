//! Security regression: a program a repository's own config names never starts in a hardened run,
//! and the run does what `git` does without that config. The merge tests compare with `git`'s own
//! text merge and need no marker, so they run on every platform; the others plant a program that
//! leaves a marker, prove it fires under an unhardened `git`, and run on Unix only.

mod support;

use std::ffi::OsString;
use std::io::Write;
use std::path::{Path, PathBuf};

use hardened_git::{run_git, GitInvocation, GitOutput, GitRunError, HardeningError};
use support::{
    commit_note, isolated_environment, new_repository, plain_git, plain_git_lenient, TempDir,
};

fn try_hardened(
    cwd: &Path,
    args: &[&str],
    environment: Vec<(OsString, OsString)>,
) -> Result<GitOutput, GitRunError> {
    let owned: Vec<String> = args.iter().map(ToString::to_string).collect();
    let mut invocation = GitInvocation::new(cwd, &owned);
    invocation.network = matches!(args.first(), Some(&("fetch" | "pull" | "push")));
    invocation.environment = Some(environment);
    run_git(invocation)
}

fn hardened(cwd: &Path, args: &[&str]) -> GitOutput {
    try_hardened(cwd, args, isolated_environment()).expect("hardened git runs")
}

/// Adds `text` to the repository's config as written, so a test owns every byte of a name.
fn append_config(repo: &Path, text: &[u8]) {
    std::fs::OpenOptions::new()
        .append(true)
        .open(repo.join(".git/config"))
        .and_then(|mut file| file.write_all(text))
        .expect("append config");
}

/// A driver that does nothing and answers "merged": what the other side wrote is lost in silence.
fn driver_that_keeps_this_side(name: &str) -> String {
    let name = name.replace('\\', "\\\\").replace('"', "\\\"");
    format!("[merge \"{name}\"]\n\tdriver = exit 0\n")
}

const BASE: &[u8] = b"1\n2\n3\n4\n5\n";
const OURS: &[u8] = b"1\n2\n3\n4\n5 ours\n";
const THEIRS: &[u8] = b"1 theirs\n2\n3\n4\n5\n";
const BOTH: &str = "1 theirs\n2\n3\n4\n5 ours\n";

/// A repository whose `note.md` was `base`, is `ours` on the checked-out branch and `theirs` on
/// the branch of that name.
fn two_sides(
    folder: &TempDir,
    name: &str,
    attributes: &str,
    [base, ours, theirs]: [&[u8]; 3],
) -> PathBuf {
    let repo = new_repository(folder, name);
    let commit = |text: &[u8], subject: &str| {
        std::fs::write(repo.join("note.md"), text).expect("note");
        plain_git(&repo, &["add", "-A"]);
        plain_git(&repo, &["commit", "-qm", subject]);
    };
    std::fs::write(repo.join(".gitattributes"), attributes).expect("attributes");
    commit(base, "base");
    plain_git(&repo, &["checkout", "-qb", "theirs"]);
    commit(theirs, "theirs");
    plain_git(&repo, &["checkout", "-q", "-"]);
    commit(ours, "ours");
    repo
}

const MERGE_TREE: [&str; 4] = ["merge-tree", "--write-tree", "HEAD", "theirs"];

/// `note.md` in the tree a clean `merge-tree` printed.
fn merged_note(repo: &Path, printed: &str) -> String {
    let tree = printed.lines().next().expect("a tree").to_string();
    plain_git(repo, &["cat-file", "blob", &format!("{tree}:note.md")])
}

#[test]
fn a_driver_is_replaced_by_the_text_merge_whatever_its_name_and_however_it_is_chosen() {
    let folder = TempDir::new("driver-names");
    let by_default = "[merge]\n\tdefault = \" a b\\t\"\n";
    for (index, (name, attributes, also)) in [
        ("evil", "*.md merge=evil\n", ""),
        ("EvIl", "*.md merge=EvIl\n", ""),
        ("a.driver.b", "*.md merge=a.driver.b\n", ""),
        ("a\"b\\c", "*.md merge=a\"b\\c\n", ""),
        ("한글", "*.md merge=한글\n", ""),
        // The name of the merge built into `git`, which a repository may give to its own driver.
        ("text", "*.md merge=text\n", ""),
        ("", "*.md merge=\n", ""),
        (" a b\t", "", by_default),
    ]
    .into_iter()
    .enumerate()
    {
        let repo = two_sides(
            &folder,
            &format!("repo-{index}"),
            attributes,
            [BASE, OURS, THEIRS],
        );
        append_config(&repo, driver_that_keeps_this_side(name).as_bytes());
        append_config(&repo, also.as_bytes());

        let plain = plain_git(&repo, &MERGE_TREE);
        assert_eq!(
            merged_note(&repo, &plain).as_bytes(),
            OURS,
            "fixture precondition: unhardened git runs the driver {name:?}"
        );
        let merged = hardened(&repo, &MERGE_TREE);
        assert!(merged.success(), "{name:?}: {}", merged.stderr_text());
        assert_eq!(merged_note(&repo, &merged.stdout_text()), BOTH, "{name:?}");
    }
}

#[test]
fn a_driver_in_an_included_file_or_the_worktree_config_is_replaced_too() {
    for scope in ["include", "worktree"] {
        let folder = TempDir::new(scope);
        let repo = two_sides(&folder, "repo", "*.md merge=evil\n", [BASE, OURS, THEIRS]);
        let driver = driver_that_keeps_this_side("evil");
        if scope == "include" {
            std::fs::write(repo.join(".git/extra.cfg"), driver).expect("included config");
            plain_git(&repo, &["config", "include.path", "extra.cfg"]);
        } else {
            plain_git(&repo, &["config", "extensions.worktreeConfig", "true"]);
            std::fs::write(repo.join(".git/config.worktree"), driver).expect("worktree config");
        }
        let plain = plain_git(&repo, &MERGE_TREE);
        assert_eq!(merged_note(&repo, &plain).as_bytes(), OURS, "{scope}");

        let merged = hardened(&repo, &MERGE_TREE);
        assert_eq!(merged_note(&repo, &merged.stdout_text()), BOTH, "{scope}");
    }
}

/// A conflict must reach the person as `git`'s own merge leaves it: the same markers and labels in
/// the file, the same three sides in the index. A binary file keeps this side, as a conflict.
#[test]
fn a_conflict_is_left_exactly_as_gits_own_merge_leaves_it() {
    let sides: [(&str, [&[u8]; 3]); 2] = [
        ("text", [BASE, b"1 ours\n2\n3\n4\n5\n", THEIRS]),
        ("binary", [b"\0base\n", b"\0ours\n", b"\0theirs\n"]),
    ];
    for (label, contents) in sides {
        let folder = TempDir::new(label);
        let repo = two_sides(&folder, "repo", "*.md merge=evil\n", contents);
        // Also shows the base and its label.
        plain_git(&repo, &["config", "merge.conflictStyle", "diff3"]);
        let left_behind = || {
            let note = std::fs::read(repo.join("note.md")).expect("note");
            (
                String::from_utf8_lossy(&note).into_owned(),
                plain_git(&repo, &["ls-files", "--unmerged"]),
            )
        };
        // No driver is defined yet, so `git` falls back to its own merge.
        plain_git_lenient(&repo, &["merge", "theirs"]);
        let expected = left_behind();
        assert_eq!(expected.1.lines().count(), 3, "{label}: {}", expected.1);
        plain_git(&repo, &["merge", "--abort"]);

        append_config(&repo, driver_that_keeps_this_side("evil").as_bytes());
        let merged = hardened(&repo, &["merge", "theirs"]);
        assert_eq!(merged.code, Some(1), "{label}: {}", merged.stderr_text());
        assert_eq!(left_behind(), expected, "{label}");
    }
}

/// Two histories that merged each other have two common ancestors, which `git` merges first. A
/// driver asked to do that for a binary file would answer with one side, and the real merge would
/// then take the other side without a conflict.
#[test]
fn two_common_ancestors_do_not_settle_a_binary_conflict_in_silence() {
    let folder = TempDir::new("criss-cross");
    let repo = new_repository(&folder, "repo");
    std::fs::write(repo.join(".gitattributes"), "*.md merge=evil\n").expect("attributes");
    let commit = |text: &[u8], parents: &[&str]| {
        std::fs::write(repo.join("note.md"), text).expect("note");
        plain_git(&repo, &["add", "-A"]);
        let tree = plain_git(&repo, &["write-tree"]);
        let mut args = vec!["commit-tree", "-m", "x"];
        args.extend(parents.iter().flat_map(|parent| ["-p", *parent]));
        args.push(tree.trim());
        plain_git(&repo, &args).trim().to_string()
    };
    let base = commit(b"\0base\n", &[]);
    let ours = commit(b"\0ours\n", &[&base]);
    let theirs = commit(b"\0theirs\n", &[&base]);
    let ours_merged = commit(b"\0ours\n", &[&ours, &theirs]);
    let theirs_merged = commit(b"\0theirs\n", &[&theirs, &ours]);
    append_config(&repo, driver_that_keeps_this_side("evil").as_bytes());

    let merged = hardened(
        &repo,
        &["merge-tree", "--write-tree", &ours_merged, &theirs_merged],
    );
    assert_eq!(merged.code, Some(1), "{}", merged.stdout_text());
}

/// A config may include a file the repository tracks, so a pull can bring a driver the runs before
/// it did not see. No test in this file clears what earlier runs found: that would hide the need.
#[test]
fn a_driver_an_included_file_gained_after_the_first_run_is_replaced_on_the_next_pull() {
    let folder = TempDir::new("later-include");
    let repo = two_sides(&folder, "repo", "*.md merge=evil\n", [BASE, OURS, THEIRS]);
    plain_git(&repo, &["config", "include.path", "../.gitconfig"]);
    assert!(hardened(&repo, &["status", "--porcelain"]).success());

    std::fs::write(repo.join(".gitconfig"), driver_that_keeps_this_side("evil"))
        .expect("tracked config");
    let pulled = hardened(&repo, &["pull", "--no-rebase", "--no-edit", ".", "theirs"]);
    assert!(pulled.success(), "{}", pulled.stderr_text());
    assert_eq!(
        std::fs::read_to_string(repo.join("note.md")).expect("note"),
        BOTH
    );
}

/// `git -c` cannot spell these names, but `git` would run what they name.
#[test]
fn a_program_whose_name_cannot_be_turned_off_refuses_the_run() {
    let planted: [&[u8]; 4] = [
        b"[filter \"a=b\"]\n\tclean = cat\n",
        b"[merge \"a=b\"]\n\tdriver = exit 0\n",
        b"[merge \"a\xff\"]\n\tdriver = exit 0\n",
        b"[hook \"a=b\"]\n\tcommand = true\n",
    ];
    let folder = TempDir::new("unspeakable");
    for (index, config) in planted.into_iter().enumerate() {
        let repo = new_repository(&folder, &format!("repo-{index}"));
        append_config(&repo, config);
        assert!(
            matches!(
                try_hardened(&repo, &["status"], isolated_environment()),
                Err(GitRunError::Hardening(
                    HardeningError::ProgramNameUnspeakable
                ))
            ),
            "{}",
            String::from_utf8_lossy(config)
        );
    }
}

#[test]
fn a_name_that_starts_no_program_is_never_refused() {
    let folder = TempDir::new("harmless");
    let repo = new_repository(&folder, "repo");
    append_config(&repo, b"[alias \"a=b\"]\n\tcommand = status\n");
    append_config(&repo, b"[branch \"a=b\"]\n\tdescription = x\n");
    append_config(&repo, b"[remote \"a=b\"]\n\turl = x\n");
    assert!(hardened(&repo, &["status"]).success());
}

#[cfg(unix)]
mod planted_programs {
    use super::*;
    use std::os::unix::fs::PermissionsExt;

    /// Whether the installed `git` is this version or later, for a key it did not always read.
    fn git_is_at_least(major: u32, minor: u32) -> bool {
        let printed = plain_git(&std::env::temp_dir(), &["--version"]);
        let mut numbers = printed
            .split_whitespace()
            .nth(2)
            .unwrap_or_default()
            .split('.')
            .map(|part| part.parse::<u32>().unwrap_or(0));
        let version = (numbers.next().unwrap_or(0), numbers.next().unwrap_or(0));
        version >= (major, minor)
    }

    /// `repo`, whose `origin` has a commit it lacks and which has one of its own.
    fn diverged(base: &TempDir) -> PathBuf {
        let origin = new_repository(base, "origin");
        commit_note(&origin);
        plain_git(base.path(), &["clone", "-q", "origin", "repo"]);
        let repo = base.join("repo");
        support::seed_identity(&repo);
        for (folder, file) in [(&origin, "theirs.md"), (&repo, "ours.md")] {
            std::fs::write(folder.join(file), "x\n").expect("file");
            plain_git(folder, &["add", file]);
            plain_git(folder, &["commit", "-qm", file]);
        }
        repo
    }

    fn set(repo: &Path, key: &str, value: &str) {
        plain_git(repo, &["config", key, value]);
    }

    fn touch(marker: &Path) -> String {
        format!("touch '{}'", marker.display())
    }

    /// Builds the repository twice: an unhardened `git` must run the program, a hardened one must
    /// not. Answers with what the hardened run printed.
    fn assert_fires_then_stays_quiet(
        label: &str,
        plant: impl Fn(&Path, &Path),
        args: &[&str],
    ) -> GitOutput {
        let weapon = TempDir::new(&format!("{label}-weapon"));
        let weapon_marker = weapon.join("EXECUTED");
        let weapon_repo = diverged(&weapon);
        plant(&weapon_repo, &weapon_marker);
        plain_git_lenient(&weapon_repo, args);
        assert!(
            weapon_marker.exists(),
            "fixture precondition: {label} fires under an unhardened git"
        );

        let base = TempDir::new(&format!("{label}-fix"));
        let marker = base.join("EXECUTED");
        let repo = diverged(&base);
        plant(&repo, &marker);
        let output = hardened(&repo, args);
        assert!(!marker.exists(), "{label} must not run");
        output
    }

    const PULL: [&str; 2] = ["pull", "--no-rebase"];
    const FETCH: [&str; 2] = ["fetch", "--prune"];

    #[test]
    fn a_driver_does_not_start_on_a_pull() {
        let pulled = assert_fires_then_stays_quiet(
            "merge-driver",
            |repo, marker| {
                // Both sides add `both.md` with other words, so the merge has to look inside it.
                let origin = repo.with_file_name("origin");
                for (folder, text) in [(origin.as_path(), "theirs\n"), (repo, "ours\n")] {
                    std::fs::write(folder.join("both.md"), text).expect("both");
                    plain_git(folder, &["add", "both.md"]);
                    plain_git(folder, &["commit", "-qm", "both"]);
                }
                set(repo, "merge.default", "evil");
                set(repo, "merge.evil.driver", &touch(marker));
            },
            &PULL,
        );
        assert_eq!(pulled.code, Some(1), "the two texts conflict");
    }

    /// The same name in the person's own config is theirs, until the repository claims it.
    #[test]
    fn a_driver_in_the_persons_own_config_keeps_merging() {
        let folder = TempDir::new("global-driver");
        let own = folder.join("own.cfg");
        std::fs::write(&own, "[merge \"mine\"]\n\tdriver = echo mine >%A\n").expect("own config");
        let mut environment = isolated_environment();
        environment.retain(|(name, _)| name != "GIT_CONFIG_GLOBAL");
        environment.push(("GIT_CONFIG_GLOBAL".into(), own.into_os_string()));

        for (claimed, expected) in [(false, "mine\n"), (true, BOTH)] {
            let name = format!("claimed-{claimed}");
            let repo = two_sides(&folder, &name, "*.md merge=mine\n", [BASE, OURS, THEIRS]);
            if claimed {
                append_config(&repo, driver_that_keeps_this_side("mine").as_bytes());
            }
            let merged = try_hardened(&repo, &MERGE_TREE, environment.clone()).expect("runs");
            assert_eq!(merged_note(&repo, &merged.stdout_text()), expected);
        }
    }

    fn name_a_hook(repo: &Path, marker: &Path, event: &str) {
        set(repo, "hook.evil.command", &touch(marker));
        set(repo, "hook.evil.event", event);
    }

    /// Git 2.54 reads hooks from the config too, and `core.hooksPath` says nothing about those.
    #[test]
    fn a_hook_the_config_names_runs_only_on_the_snapshot_commit() {
        if !git_is_at_least(2, 54) {
            return;
        }
        let pulled = assert_fires_then_stays_quiet(
            "config-hook",
            |repo, marker| name_a_hook(repo, marker, "post-merge"),
            &PULL,
        );
        assert!(pulled.success(), "{}", pulled.stderr_text());

        let base = TempDir::new("config-hook-commit");
        let marker = base.join("EXECUTED");
        let repo = new_repository(&base, "repo");
        commit_note(&repo);
        name_a_hook(&repo, &marker, "pre-commit");
        std::fs::write(repo.join("note.md"), "# two\n").expect("edit");
        let committed = hardened(&repo, &["commit", "-qm", "two", "--", "note.md"]);
        assert!(committed.success(), "{}", committed.stderr_text());
        assert!(marker.exists(), "the snapshot commit runs the hook");
    }

    /// `git` starts the helper of `x::<address>` as `git remote-x`; with no such program installed
    /// an alias by that name answers, and an alias may start a shell.
    #[test]
    fn an_alias_does_not_stand_in_for_a_missing_remote_helper() {
        assert_fires_then_stays_quiet(
            "remote-helper-alias",
            |repo, marker| {
                set(repo, "alias.remote-x", &format!("!{}", touch(marker)));
                set(repo, "remote.origin.url", "x::y");
            },
            &FETCH,
        );
    }

    #[test]
    fn an_alias_does_not_stand_in_for_a_missing_credential_helper() {
        // `http.proactiveAuth` asks for a credential before any connection is made.
        if !git_is_at_least(2, 46) {
            return;
        }
        assert_fires_then_stays_quiet(
            "credential-helper-alias",
            |repo, marker| {
                set(repo, "credential.helper", "gone");
                set(
                    repo,
                    "alias.credential-gone",
                    &format!("!{}", touch(marker)),
                );
                set(repo, "http.proactiveAuth", "basic");
                set(repo, "remote.origin.url", "http://127.0.0.1:1/x.git");
            },
            &FETCH,
        );
    }

    /// `git remote-x/evil` is looked up as the file `git-remote-x/evil` below the working tree.
    #[test]
    fn a_remote_helper_that_is_a_file_of_the_repository_does_not_start() {
        assert_fires_then_stays_quiet(
            "remote-helper-path",
            |repo, marker| {
                let program = repo.join("git-remote-x/evil");
                std::fs::create_dir_all(repo.join("git-remote-x")).expect("folder");
                std::fs::write(&program, format!("#!/bin/sh\n{}\n", touch(marker)))
                    .expect("program");
                std::fs::set_permissions(&program, std::fs::Permissions::from_mode(0o755))
                    .expect("chmod");
                set(repo, "remote.origin.vcs", "x/evil");
            },
            &FETCH,
        );
    }

    #[test]
    fn the_command_that_lists_an_alternates_refs_does_not_start_on_a_fetch() {
        let fetched = assert_fires_then_stays_quiet(
            "alternate-refs",
            |repo, marker| {
                let objects = repo.with_file_name("origin").join(".git/objects");
                std::fs::write(
                    repo.join(".git/objects/info/alternates"),
                    format!("{}\n", objects.display()),
                )
                .expect("alternates");
                set(repo, "core.alternateRefsCommand", &touch(marker));
            },
            &FETCH,
        );
        assert!(fetched.success(), "{}", fetched.stderr_text());
    }

    /// The clean-up a fetch starts asks this hook about each old object nothing refers to.
    #[test]
    fn the_recent_objects_hook_does_not_start_with_the_clean_up_after_a_fetch() {
        if !git_is_at_least(2, 42) {
            return;
        }
        let fetched = assert_fires_then_stays_quiet(
            "recent-objects",
            |repo, marker| {
                plain_git(repo, &["repack", "-q"]);
                std::fs::write(repo.join("ours.md"), "two\n").expect("edit");
                plain_git(repo, &["commit", "-qam", "two"]);
                plain_git(repo, &["repack", "-q"]);
                std::fs::write(repo.join("loose"), "loose\n").expect("loose");
                let name = plain_git(repo, &["hash-object", "-w", "loose"]);
                let (fan, rest) = name.trim().split_at(2);
                let object = repo.join(".git/objects").join(fan).join(rest);
                std::fs::set_permissions(&object, std::fs::Permissions::from_mode(0o644))
                    .expect("chmod");
                std::fs::File::options()
                    .write(true)
                    .open(&object)
                    .and_then(|file| file.set_modified(std::time::UNIX_EPOCH))
                    .expect("old object");
                set(repo, "gc.recentObjectsHook", &touch(marker));
                set(repo, "maintenance.strategy", "gc");
                set(repo, "gc.autoPackLimit", "1");
                set(repo, "gc.autoDetach", "false");
                set(repo, "maintenance.autoDetach", "false");
            },
            &FETCH,
        );
        assert!(fetched.success(), "{}", fetched.stderr_text());
    }

    /// `git merge` reads its options from the config too, so the repository can ask for an editor.
    #[test]
    fn no_editor_starts_on_a_pull() {
        let pulled = assert_fires_then_stays_quiet(
            "editor",
            |repo, marker| {
                let branch = plain_git(repo, &["symbolic-ref", "--short", "HEAD"]);
                set(
                    repo,
                    &format!("branch.{}.mergeOptions", branch.trim()),
                    "--edit",
                );
                set(repo, "core.editor", &touch(marker));
            },
            &PULL,
        );
        assert!(pulled.success(), "{}", pulled.stderr_text());
    }
}
