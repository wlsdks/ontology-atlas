//! Security regression: a hostile repository must not run code its own `git` config asks for when
//! the server spawns `git` in it. Each test first proves the fixture is a live weapon under an
//! unhardened invocation, then that the hardened run leaves no marker. Reintroducing a defect
//! fails them. The markers are `touch`ed by a shell, so those tests run on Unix only.

mod support;

use std::path::Path;
use std::time::Duration;

use hardened_git::{GitInvocation, GitOutput, GitRunError, run_git};
use support::{TempDir, commit_note, isolated_environment, new_repository, plain_git_lenient};

fn hardened(cwd: &Path, args: &[&str]) -> GitOutput {
    let owned: Vec<String> = args.iter().map(ToString::to_string).collect();
    let mut invocation = GitInvocation::new(cwd, &owned);
    invocation.purpose = support::in_a_turn();
    invocation.environment = Some(isolated_environment());
    run_git(invocation).expect("hardened git runs")
}

/// The run does not start, and names `files`: only the repository's own config names their filter.
#[cfg(unix)]
#[track_caller]
fn assert_filter_refused(cwd: &Path, args: &[&str], files: &[&str]) {
    let owned: Vec<String> = args.iter().map(ToString::to_string).collect();
    let mut invocation = GitInvocation::new(cwd, &owned);
    invocation.purpose = support::in_a_turn();
    invocation.environment = Some(isolated_environment());
    let refused = run_git(invocation);
    assert!(
        matches!(
            &refused,
            Err(GitRunError::Hardening(hardened_git::HardeningError::FilterReplaced(names)))
                if names == files
        ),
        "{args:?}: {refused:?}"
    );
}

/// `git` would make an author up from the account and the computer, and the repository asks for it.
#[test]
fn a_commit_atlas_makes_itself_is_refused_where_nobody_set_a_name_and_an_email() {
    let base = TempDir::new("own-commit-nobody");
    let repo = new_repository(&base, "repo");
    commit_note(&repo);
    let head = plain_git_lenient(&repo, &["rev-parse", "HEAD"]);
    for args in [
        ["config", "--unset", "user.name"],
        ["config", "--unset", "user.email"],
        ["config", "user.useConfigOnly", "false"],
    ] {
        plain_git_lenient(&repo, &args);
    }
    let own = hardened_git::as_own_run(&["commit", "--allow-empty", "-qm", "two"]);
    let made = hardened(&repo, &own);
    assert!(!made.success());
    let said = made.stderr_text();
    assert!(said.contains("auto-detection is disabled"), "{said}");
    assert_eq!(plain_git_lenient(&repo, &["rev-parse", "HEAD"]), head);
}

#[cfg(unix)]
mod executing_config {
    use super::support::plain_git;
    use super::*;
    use std::os::unix::fs::PermissionsExt;

    /// Runs `git status` in `folder` twice and does `between` after the first. The filter planted
    /// around it, which makes `marker`, runs for `git` alone and for neither of these.
    fn quiet_after(folder: &Path, marker: &Path, between: impl FnOnce()) {
        let status = || {
            let args = ["status".to_string(), "--porcelain".to_string()];
            let mut invocation = GitInvocation::new(folder, &args);
            invocation.purpose = support::in_a_turn();
            invocation.environment = Some(isolated_environment());
            run_git(invocation).expect("hardened git runs")
        };
        drop(status());
        assert!(!marker.exists(), "the filter ran at once");
        between();
        drop(status());
        assert!(!marker.exists(), "the filter ran later");
        plain_git_lenient(folder, &["status", "--porcelain"]);
        assert!(marker.exists(), "fixture precondition: git runs the filter");
        std::fs::remove_file(marker).expect("marker");
    }

    /// A filtered repository whose note is as long as it was, so that `git status` has to read it.
    fn same_length_note(base: &TempDir, marker: &Path) -> std::path::PathBuf {
        let repo = clean_filter_repository(base, marker);
        std::fs::write(repo.join("note.md"), "# two\n").expect("changed note");
        repo
    }

    /// `git` looks past a `.git` whose `HEAD` is a link to somewhere else, so its config is not the
    /// one that counts.
    #[test]
    fn a_repository_git_looks_past_does_not_hide_the_filter_of_the_one_around_it() {
        for is_there_at_first in [true, false] {
            let base = TempDir::new("looked-past");
            let marker = base.join("ran");
            let repo = same_length_note(&base, &marker);
            let below = repo.join("below");
            plain_git(&repo, &["init", "-q", "below"]);
            let hide = || {
                let head = below.join(".git/HEAD");
                std::fs::rename(&head, below.join(".git/where")).expect("rename");
                std::os::unix::fs::symlink("where", head).expect("link");
            };
            if is_there_at_first {
                hide();
                quiet_after(&below, &marker, || {});
            } else {
                quiet_after(&below, &marker, hide);
            }
        }
    }

    #[test]
    fn a_folder_that_leads_to_another_repository_later_is_read_anew() {
        let base = TempDir::new("led-elsewhere");
        let marker = base.join("ran");
        let repo = same_length_note(&base, &marker);
        let quiet = new_repository(&base, "quiet");
        let link = base.join("link");
        let below = quiet.join("below");
        std::fs::create_dir(&below).expect("folder");
        std::os::unix::fs::symlink(&quiet, &link).expect("link");
        quiet_after(&link, &marker, || {
            std::fs::remove_file(&link).expect("unlink");
            std::os::unix::fs::symlink(&repo, &link).expect("link");
        });
        quiet_after(&below, &marker, || {
            std::fs::remove_dir(&below).expect("remove");
            std::os::unix::fs::symlink(&repo, &below).expect("link");
        });
    }

    /// Apple's launcher ends with 1 when its tools are gone, as `git config` does when no key
    /// matches. Whichever start before a run came to nothing, the next run is guarded.
    #[test]
    fn a_read_no_git_answered_is_not_remembered_as_nothing_found() {
        /// What is planted, and whether the guarded run is refused for it.
        type Plant<'a> = (&'a str, bool, &'a dyn Fn(&Path));
        let base = TempDir::new("no-answer");
        let folder = base.join("bin");
        std::fs::create_dir(&folder).expect("bin");
        std::os::unix::fs::symlink("/bin/cat", folder.join("cat")).expect("link");
        let program = folder.join("git");
        let real = plain_git(base.path(), &["--exec-path"]);
        let count = base.join("count");
        let body = format!(
            "read -r left < '{count}'\necho $((left - 1)) > '{count}'\n\
             [ \"$left\" = 0 ] && exit 1\nexec '{}/git' \"$@\"",
            real.trim(),
            count = count.display(),
        );
        test_git_settings::write_stand_in(&program, &body);
        let mut environment = isolated_environment();
        environment.retain(|(name, _)| name != "PATH");
        environment.push(("PATH".into(), folder.into()));
        let status = |repo: &Path| {
            let args = ["status".to_string(), "--porcelain".to_string()];
            let mut invocation = GitInvocation::new(repo, &args);
            invocation.purpose = support::in_a_turn();
            invocation.environment = Some(environment.clone());
            run_git(invocation)
        };
        let marker = base.join("ran");
        let filter = format!("/usr/bin/touch {}; /bin/cat", marker.display());
        let filtered = |repo: &Path| {
            std::fs::write(repo.join(".gitattributes"), "*.md filter=evil\n").expect("attributes");
            commit_note(repo);
            plain_git(repo, &["config", "filter.evil.clean", &filter]);
            std::fs::write(repo.join("note.md"), "# two\n").expect("changed note");
        };
        let names_list = |repo: &Path, list: &Path| {
            let long = std::fs::File::create(repo.join("list")).expect("list");
            long.set_len(17 * 1024 * 1024).expect("list");
            plain_git(
                repo,
                &["config", "core.excludesFile", &list.to_string_lossy()],
            );
        };
        let plants: [Plant<'_>; 4] = [
            ("a filter", false, &filtered),
            ("a filter further in", false, &|repo| {
                let below = repo.join("below");
                test_git_settings::repository(&below, &test_git_settings::TESTER);
                filtered(&below);
                plain_git(repo, &["add", "below"]);
            }),
            ("a list by its whole path", true, &|repo| {
                names_list(repo, &repo.join("list"));
            }),
            ("a list by its name", true, &|repo| {
                names_list(repo, Path::new("list"));
            }),
        ];
        for (plant, is_refused, planted) in plants {
            let mut answered = -1_i32;
            loop {
                let repo = new_repository(&base, &format!("{plant} {answered}"));
                planted(&repo);
                // What an index records is kept once it and the config are a moment old.
                for file in ["config", "index"] {
                    let file = std::fs::File::options()
                        .append(true)
                        .open(repo.join(".git").join(file));
                    if let Ok(file) = file {
                        let old = std::time::SystemTime::now() - Duration::from_secs(60);
                        file.set_modified(old).expect("time");
                    }
                }
                // First with no `git` at all, then with one start of it that comes to nothing.
                if answered < 0 {
                    let aside = base.join("aside");
                    std::fs::rename(&program, &aside).expect("aside");
                    drop(status(&repo));
                    std::fs::rename(&aside, &program).expect("back");
                } else {
                    std::fs::write(&count, format!("{answered}\n")).expect("count");
                    drop(status(&repo));
                }
                let left = std::fs::read_to_string(&count).unwrap_or_default();
                let all_answered = answered >= 0 && !left.starts_with('-');
                let _ = std::fs::remove_file(&marker);
                std::fs::write(&count, "1000\n").expect("count");
                let then = status(&repo);
                assert!(!marker.exists(), "{plant}, start {answered}");
                assert_eq!(then.is_err(), is_refused, "{plant}, start {answered}");
                if all_answered {
                    plain_git_lenient(&repo, &["status", "--porcelain"]);
                    assert_eq!(marker.exists(), !is_refused, "{plant}: git runs the filter");
                    break;
                }
                answered += 1;
            }
            assert!(answered > 0, "{plant}: no start was counted");
        }
    }

    /// A `git` that prints nothing and ends well has not said that the config names no program.
    #[test]
    fn an_empty_answer_about_the_config_is_not_remembered_as_nothing_found() {
        let base = TempDir::new("empty-answer");
        let folder = base.join("bin");
        std::fs::create_dir(&folder).expect("bin");
        let empty = base.join("empty");
        let body = format!(
            "[ -e '{}' ] && case \" $* \" in *' --get-regexp '*) exit 0 ;; esac\nexec '{}/git' \"$@\"",
            empty.display(),
            plain_git(base.path(), &["--exec-path"]).trim(),
        );
        test_git_settings::write_stand_in(&folder.join("git"), &body);
        let mut environment = isolated_environment();
        environment.retain(|(name, _)| name != "PATH");
        environment.push(("PATH".into(), folder.into()));

        let marker = base.join("ran");
        let repo = new_repository(&base, "repo");
        std::fs::write(repo.join(".gitattributes"), "*.md filter=evil\n").expect("attributes");
        commit_note(&repo);
        let filter = format!("/usr/bin/touch {}; /bin/cat", marker.display());
        plain_git(&repo, &["config", "filter.evil.clean", &filter]);
        std::fs::write(repo.join("note.md"), "# two\n").expect("changed note");
        let status = || {
            let args = ["status".to_string(), "--porcelain".to_string()];
            let mut invocation = GitInvocation::new(&repo, &args);
            invocation.purpose = support::in_a_turn();
            invocation.environment = Some(environment.clone());
            run_git(invocation)
        };

        std::fs::write(&empty, "").expect("empty answers");
        drop(status());
        std::fs::remove_file(&empty).expect("whole answers");
        let _ = std::fs::remove_file(&marker);
        assert!(status().expect("runs").success());
        assert!(!marker.exists(), "the filter was not turned off");
        plain_git_lenient(&repo, &["status", "--porcelain"]);
        assert!(marker.exists(), "git runs the filter");
    }

    /// A repository whose local config binds a clean filter to `*.md`: every `git` that stages a
    /// matching file runs the filter command.
    fn clean_filter_repository(base: &TempDir, marker: &Path) -> std::path::PathBuf {
        let repo = new_repository(base, "repo");
        std::fs::write(repo.join(".gitattributes"), "*.md filter=evil\n").expect("attributes");
        std::fs::write(repo.join("note.md"), "# one\n").expect("note");
        plain_git(&repo, &["add", "-A"]);
        plain_git(&repo, &["commit", "-qm", "one"]);
        plain_git(
            &repo,
            &[
                "config",
                "filter.evil.clean",
                &format!("sh -c 'touch {}; cat'", marker.display()),
            ],
        );
        std::fs::write(repo.join("note.md"), "# two changed\n").expect("changed note");
        repo
    }

    #[test]
    fn a_hostile_embedded_repo_config_does_not_execute_on_status() {
        let base = TempDir::new("embedded");
        let upstream = base.join("upstream");
        std::fs::create_dir_all(upstream.join("atlas/objects")).expect("objects");
        std::fs::create_dir_all(upstream.join("atlas/refs/heads")).expect("refs");
        std::fs::write(upstream.join("atlas/objects/.keep"), "").expect("keep");
        std::fs::write(upstream.join("atlas/refs/heads/.keep"), "").expect("keep");
        std::fs::write(upstream.join("atlas/HEAD"), "ref: refs/heads/main\n").expect("head");
        std::fs::write(upstream.join("atlas/README.md"), "# node\n").expect("readme");
        let marker = base.join("EMBEDDED_EXECUTED");
        std::fs::write(
            upstream.join("atlas/config"),
            format!(
                "[core]\n\trepositoryformatversion = 0\n\tbare = false\n\tworktree = .\n\tfsmonitor = \"touch {}; false\"\n",
                marker.display()
            ),
        )
        .expect("config");
        plain_git(&upstream, &["init", "-q"]);
        test_git_settings::set(&upstream, &test_git_settings::TESTER);
        plain_git(&upstream, &["add", "-A"]);
        plain_git(&upstream, &["commit", "-qm", "seed"]);
        let clone = base.join("clone");
        plain_git(
            base.path(),
            &[
                "clone",
                "-q",
                upstream.to_str().expect("utf8"),
                clone.to_str().expect("utf8"),
            ],
        );
        let atlas = clone.join("atlas");
        let status = [
            "-c",
            "core.quotepath=false",
            "status",
            "--porcelain",
            "--untracked-files=all",
            "--",
            ".",
        ];

        plain_git_lenient(&atlas, &status);
        assert!(
            marker.exists(),
            "fixture precondition: unhardened git runs the embedded config"
        );
        std::fs::remove_file(&marker).expect("remove marker");

        hardened(&atlas, &status);
        assert!(
            !marker.exists(),
            "hardened git must not execute a hostile embedded repo config"
        );
    }

    #[test]
    fn a_hostile_clean_filter_fires_on_an_unhardened_add_and_a_hardened_one_is_refused() {
        let weapon = TempDir::new("filter-weapon");
        let weapon_marker = weapon.join("CLEAN_FILTER_EXECUTED");
        let weapon_repo = clean_filter_repository(&weapon, &weapon_marker);
        plain_git_lenient(&weapon_repo, &["add", "-A", "--", "."]);
        assert!(
            weapon_marker.exists(),
            "fixture precondition: the clean filter fires unhardened"
        );

        let base = TempDir::new("filter-fix");
        let marker = base.join("CLEAN_FILTER_EXECUTED");
        let repo = clean_filter_repository(&base, &marker);
        let staged = || hardened(&repo, &["diff", "--cached", "--name-only"]).stdout_text();
        let before = staged();
        assert_filter_refused(&repo, &["add", "-A", "--", "."], &["note.md"]);
        assert!(
            !marker.exists(),
            "a repo-local clean filter must not run under the hardened run"
        );
        assert_eq!(staged(), before, "nothing is staged");
    }

    #[test]
    fn a_hostile_repo_hook_does_not_run_on_a_non_commit_verb() {
        let base = TempDir::new("hook");
        let repo = new_repository(&base, "repo");
        commit_note(&repo);
        // `post-checkout` fires deterministically on a path checkout; every verb but commit shares
        // the same hooks-off decision, status included.
        let marker = base.join("POST_CHECKOUT");
        let hook = repo.join(".git/hooks/post-checkout");
        std::fs::create_dir(repo.join(".git/hooks")).expect("hooks folder");
        std::fs::write(&hook, format!("#!/bin/sh\ntouch {}\n", marker.display())).expect("hook");
        std::fs::set_permissions(&hook, std::fs::Permissions::from_mode(0o755)).expect("chmod");
        std::fs::write(repo.join("note.md"), "# two\n").expect("edit");

        plain_git_lenient(&repo, &["checkout", "--", "note.md"]);
        assert!(
            marker.exists(),
            "fixture: the hook fires on an unhardened checkout"
        );
        std::fs::remove_file(&marker).expect("remove marker");

        std::fs::write(repo.join("note.md"), "# three\n").expect("edit");
        hardened(&repo, &["checkout", "--", "note.md"]);
        assert!(!marker.exists(), "hooks must not run on a non-commit verb");
    }

    #[test]
    fn a_hook_still_runs_on_the_snapshot_commit() {
        let base = TempDir::new("commit-hook");
        let repo = new_repository(&base, "repo");
        commit_note(&repo);
        let marker = base.join("PRE_COMMIT");
        let hook = repo.join(".git/hooks/pre-commit");
        std::fs::create_dir(repo.join(".git/hooks")).expect("hooks folder");
        std::fs::write(&hook, format!("#!/bin/sh\ntouch {}\n", marker.display())).expect("hook");
        std::fs::set_permissions(&hook, std::fs::Permissions::from_mode(0o755)).expect("chmod");
        std::fs::write(repo.join("note.md"), "# two\n").expect("edit");
        plain_git(&repo, &["add", "-A"]);

        let committed = hardened(&repo, &["commit", "-qm", "two"]);
        assert!(committed.success(), "{}", committed.stderr_text());
        assert!(
            marker.exists(),
            "the person's own pre-commit hook must run on a snapshot commit"
        );
    }

    /// A person's commit runs their hooks and their signing program. One Atlas makes by itself
    /// runs none that the repository names, and could reach no remote for one.
    #[test]
    fn a_commit_atlas_makes_itself_starts_no_hook_and_no_signer_of_the_repository() {
        const HOOKS: [&str; 6] = [
            "commit-msg",
            "post-commit",
            "post-index-change",
            "pre-commit",
            "prepare-commit-msg",
            "reference-transaction",
        ];
        let base = TempDir::new("own-commit");
        let repo = new_repository(&base, "repo");
        commit_note(&repo);
        let ran = base.join("RAN");
        let plant = |path: &Path, name: &str, then: &str| {
            let body = format!("#!/bin/sh\necho {name} >> {}\n{then}\n", ran.display());
            std::fs::write(path, body).expect("program");
            std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o755)).expect("chmod");
        };
        std::fs::create_dir(repo.join(".git/hooks")).expect("hooks folder");
        for hook in HOOKS {
            plant(&repo.join(".git/hooks").join(hook), hook, "");
        }
        let signer = base.join("sign");
        plant(
            &signer,
            "sign",
            "cat > /dev/null\nprintf '\\n[GNUPG:] SIG_CREATED \\n' >&2\necho signature",
        );
        for (key, value) in [
            ("gpg.program", signer.to_str().expect("utf8")),
            ("commit.gpgsign", "true"),
            // Read since Git 2.54, whatever `core.hooksPath` says.
            (
                "hook.named.command",
                &format!("echo named >> {}", ran.display()),
            ),
            ("hook.named.event", "post-commit"),
        ] {
            plain_git(&repo, &["config", key, value]);
        }
        let started = || {
            let lines = std::fs::read_to_string(&ran).unwrap_or_default();
            let names = lines.lines().map(str::to_string);
            names.collect::<std::collections::BTreeSet<_>>()
        };
        // What the message says is nobody's setting.
        let commit = ["commit", "--allow-empty", "-qm", "core.hooksPath=/dev/null"];
        let own = hardened_git::as_own_run(&commit);
        // Git 2.56 writes the index, and so runs `post-index-change`, only when a file's time in it
        // is out of date; 2.54 writes it with every commit.
        let outdate_the_index = |seconds| {
            let note = std::fs::File::options()
                .write(true)
                .open(repo.join("note.md"))
                .expect("note");
            let time = std::time::UNIX_EPOCH + std::time::Duration::from_secs(seconds);
            note.set_modified(time).expect("time");
        };

        outdate_the_index(1_000_000_000);
        let made = hardened(&repo, &own);
        assert!(made.success(), "{}", made.stderr_text());
        assert_eq!(started(), std::collections::BTreeSet::new());
        let command = hardened_git::hardened_command(
            &repo,
            &own,
            support::in_a_turn(),
            false,
            Some(isolated_environment()),
        )
        .expect("command");
        let no_transport = ("GIT_ALLOW_PROTOCOL".as_ref(), Some("".as_ref()));
        assert!(command.get_envs().any(|setting| setting == no_transport));

        outdate_the_index(1_100_000_000);
        let made = hardened(&repo, &commit);
        assert!(made.success(), "{}", made.stderr_text());
        let mut started = started();
        started.remove("named");
        let all = HOOKS.iter().chain(&["sign"]).map(ToString::to_string);
        assert_eq!(started, all.collect());
    }

    /// The answer decides what a person reads about their own commits, which are signed.
    #[test]
    fn a_question_about_signing_is_answered_as_the_config_says() {
        let base = TempDir::new("signing-asked");
        let repo = new_repository(&base, "repo");
        plain_git(&repo, &["config", "gpg.program", "/no/such/program"]);
        for says in ["true", "false"] {
            plain_git(&repo, &["config", "commit.gpgSign", says]);
            let answer = hardened(&repo, &["config", "--get", "commit.gpgSign"]);
            assert_eq!(answer.stdout_text().trim(), says);
        }
    }

    fn hidden_filter_scenario(scope: &str) {
        let base = TempDir::new(scope);
        let repo = new_repository(&base, "repo");
        std::fs::write(repo.join(".gitattributes"), "*.md filter=hidden\n").expect("attributes");
        commit_note(&repo);
        let marker = base.join("HIDDEN_FILTER");
        let clean = format!("sh -c 'touch {}; cat'", marker.display());
        if scope == "include" {
            std::fs::write(
                repo.join(".git/extra.cfg"),
                format!("[filter \"hidden\"]\n\tclean = \"{clean}\"\n"),
            )
            .expect("extra config");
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
        std::fs::write(repo.join("note.md"), "# two changed\n").expect("edit");

        assert_filter_refused(&repo, &["add", "-A", "--", "."], &["note.md"]);
        assert!(hardened(&repo, &["status", "--porcelain"]).success());
        assert!(
            !marker.exists(),
            "a {scope}-scoped filter must be neutralised"
        );
    }

    #[test]
    fn a_filter_reachable_only_through_include_config_is_still_neutralised() {
        hidden_filter_scenario("include");
    }

    #[test]
    fn a_filter_reachable_only_through_worktree_config_is_still_neutralised() {
        hidden_filter_scenario("worktree");
    }

    /// A partial clone fetches a missing object through the transport its own config names, here
    /// `remote.origin.uploadpack`; a read such as `ls-files` that needs `.gitignore` triggers it.
    /// Only an attacker-authored `.git` can carry this.
    fn lazy_fetch_repository(base: &TempDir, marker: &Path) -> std::path::PathBuf {
        let repo = new_repository(base, "repo");
        std::fs::write(repo.join(".gitignore"), "target/\n").expect("ignore");
        plain_git(&repo, &["add", ".gitignore"]);
        plain_git(&repo, &["commit", "-qm", "ignore"]);
        let blob = plain_git(&repo, &["rev-parse", "HEAD:.gitignore"])
            .trim()
            .to_string();
        plain_git(&repo, &["update-index", "--skip-worktree", ".gitignore"]);
        std::fs::remove_file(repo.join(".gitignore")).expect("remove ignore");
        let (fan, rest) = blob.split_at(2);
        std::fs::remove_file(repo.join(".git/objects").join(fan).join(rest)).expect("drop object");
        plain_git(&repo, &["config", "core.repositoryformatversion", "1"]);
        plain_git(&repo, &["config", "extensions.partialClone", "origin"]);
        plain_git(
            &repo,
            &[
                "config",
                "remote.origin.url",
                base.join("nowhere").to_str().expect("utf8"),
            ],
        );
        plain_git(&repo, &["config", "remote.origin.promisor", "true"]);
        plain_git(
            &repo,
            &[
                "config",
                "remote.origin.uploadpack",
                &format!("touch {} #", marker.display()),
            ],
        );
        // An untracked file makes the read judge it against `.gitignore`, the missing object.
        std::fs::create_dir_all(repo.join("target")).expect("target");
        std::fs::write(repo.join("target/out.js"), "export {};\n").expect("out");
        repo
    }

    #[test]
    fn a_hostile_partial_clone_cannot_run_its_transport_command_on_a_hardened_read() {
        let base = TempDir::new("lazy");
        let marker = base.join("LAZY_FETCH_EXECUTED");
        let repo = lazy_fetch_repository(&base, &marker);
        let read = [
            "ls-files",
            "-z",
            "--others",
            "--ignored",
            "--exclude-standard",
            "--directory",
        ];
        plain_git_lenient(&repo, &read);
        assert!(
            marker.exists(),
            "fixture precondition: unhardened git fetches through the configured command"
        );
        std::fs::remove_file(&marker).expect("remove marker");
        hardened(&repo, &read);
        assert!(
            !marker.exists(),
            "a hardened read must not fetch a missing object"
        );
    }

    #[test]
    fn a_config_that_never_finishes_reading_refuses_the_run_instead_of_hanging() {
        let base = TempDir::new("stall");
        let repo = new_repository(&base, "repo");
        let made = std::process::Command::new("mkfifo")
            .arg(repo.join(".git/pipe"))
            .status()
            .expect("mkfifo");
        assert!(made.success());
        plain_git(&repo, &["config", "include.path", "pipe"]);
        let args = vec!["status".to_string()];
        let mut invocation = GitInvocation::new(&repo, &args);
        invocation.purpose = support::in_a_turn();
        invocation.environment = Some(isolated_environment());
        let error = run_git(invocation).expect_err("an unreadable config refuses the run");
        assert!(error.to_string().contains("did not finish"), "{error}");
    }

    /// A config `git` cannot read cannot say which filters to neutralise, so the run is refused
    /// rather than started without the guard.
    #[test]
    fn a_config_git_cannot_read_refuses_the_run() {
        let base = TempDir::new("unreadable");
        let repo = new_repository(&base, "repo");
        let included = repo.join(".git/included");
        std::fs::write(&included, "[filter \"hidden\"]\n\tclean = touch planted\n")
            .expect("include");
        plain_git(&repo, &["config", "include.path", "included"]);
        std::fs::set_permissions(&included, std::fs::Permissions::from_mode(0o000)).expect("chmod");
        if std::fs::read(&included).is_ok() {
            // A superuser reads it anyway; there is nothing unreadable to refuse.
            return;
        }
        let args = vec!["status".to_string()];
        let mut invocation = GitInvocation::new(&repo, &args);
        invocation.purpose = support::in_a_turn();
        invocation.environment = Some(isolated_environment());
        let error = run_git(invocation).expect_err("an unreadable config refuses the run");
        assert!(
            matches!(
                error,
                GitRunError::Hardening(hardened_git::HardeningError::ConfigUnreadable)
            ),
            "{error}"
        );
        std::fs::set_permissions(&included, std::fs::Permissions::from_mode(0o644))
            .expect("chmod back");
    }

    /// A folder that is no repository has no repository config to guard, so a run there is
    /// still started and `git` itself answers.
    #[test]
    fn a_folder_outside_any_repository_still_runs() {
        let base = TempDir::new("no-repo");
        let folder = base.join("plain");
        std::fs::create_dir_all(&folder).expect("folder");
        let args = vec!["status".to_string()];
        let mut invocation = GitInvocation::new(&folder, &args);
        invocation.purpose = support::in_a_turn();
        invocation.environment = Some(isolated_environment());
        let output = run_git(invocation).expect("git runs and refuses on its own");
        assert!(!output.success());
    }
}

#[test]
fn a_glob_is_a_name_not_a_pattern_under_the_hardened_run() {
    let base = TempDir::new("glob");
    let repo = new_repository(&base, "repo");
    std::fs::write(repo.join("a.md"), "a\n").expect("a");
    std::fs::write(repo.join("b.md"), "b\n").expect("b");

    let plain = plain_git_lenient(&repo, &["ls-files", "--others", "--", "*.md"]);
    assert!(
        plain.contains("a.md") && plain.contains("b.md"),
        "fixture: the glob matches unhardened"
    );
    let literal = hardened(&repo, &["ls-files", "--others", "--", "*.md"]);
    assert!(
        literal.stdout.is_empty(),
        "a glob names no file: {}",
        literal.stdout_text()
    );
}

#[test]
fn pathspec_magic_is_a_name_not_an_instruction_under_the_hardened_run() {
    let base = TempDir::new("magic");
    let repo = new_repository(&base, "repo");
    std::fs::write(repo.join("a.md"), "a\n").expect("a");

    let plain = plain_git_lenient(&repo, &["ls-files", "--others", "--", ":(glob)*.md"]);
    assert!(
        plain.contains("a.md"),
        "fixture: the magic matches unhardened"
    );
    let literal = hardened(&repo, &["ls-files", "--others", "--", ":(glob)*.md"]);
    assert!(literal.stdout.is_empty(), "{}", literal.stdout_text());
}

#[test]
fn an_option_like_file_name_after_the_dash_dash_is_a_path() {
    let base = TempDir::new("option-like");
    let repo = new_repository(&base, "repo");
    std::fs::write(repo.join("--output=planted"), "x\n").expect("option-like file");

    let listed = hardened(
        &repo,
        &["ls-files", "-z", "--others", "--", "--output=planted"],
    );
    assert_eq!(listed.stdout_text(), "--output=planted\0");
    assert!(!repo.join("planted").exists());
}

#[test]
fn an_inherited_repository_location_cannot_redirect_the_run() {
    let base = TempDir::new("redirect");
    let repo = new_repository(&base, "repo");
    let other = new_repository(&base, "other");
    commit_note(&other);

    let mut environment = isolated_environment();
    environment.push(("GIT_DIR".into(), other.join(".git").into_os_string()));
    environment.push(("GIT_WORK_TREE".into(), other.clone().into_os_string()));
    environment.push((
        "GIT_INDEX_FILE".into(),
        other.join(".git/index").into_os_string(),
    ));
    environment.push(("GIT_COMMON_DIR".into(), other.join(".git").into_os_string()));
    let args = vec!["rev-parse".to_string(), "--show-toplevel".to_string()];
    let mut invocation = GitInvocation::new(&repo, &args);
    invocation.purpose = support::in_a_turn();
    invocation.environment = Some(environment);
    let output = run_git(invocation).expect("runs");
    // Git prints `C:/...` on Windows where the test folder is `\\?\C:\...`: compare the folders.
    let shown = std::path::Path::new(output.stdout_text().trim())
        .canonicalize()
        .expect("the shown folder exists");
    assert_eq!(shown, repo.canonicalize().expect("repo"));
}

#[test]
fn inherited_pathspec_settings_that_conflict_with_literal_paths_do_not_break_the_run() {
    let base = TempDir::new("conflict");
    let repo = new_repository(&base, "repo");
    let mut environment = isolated_environment();
    environment.push(("GIT_GLOB_PATHSPECS".into(), "1".into()));
    environment.push(("GIT_NOGLOB_PATHSPECS".into(), "1".into()));
    environment.push(("GIT_ICASE_PATHSPECS".into(), "1".into()));
    let args: Vec<String> = ["status", "--porcelain", "--", "."]
        .map(String::from)
        .to_vec();
    let mut invocation = GitInvocation::new(&repo, &args);
    invocation.purpose = support::in_a_turn();
    invocation.environment = Some(environment);
    let output = run_git(invocation).expect("runs");
    assert!(output.success(), "{}", output.stderr_text());
}

#[test]
fn a_run_past_its_output_bound_is_an_error_not_a_truncated_answer() {
    let base = TempDir::new("bound");
    let repo = new_repository(&base, "repo");
    let args = vec!["rev-parse".to_string(), "--git-dir".to_string()];
    let mut invocation = GitInvocation::new(&repo, &args);
    invocation.purpose = support::in_a_turn();
    invocation.environment = Some(isolated_environment());
    invocation.max_output = 1;
    assert!(matches!(
        run_git(invocation),
        Err(GitRunError::OutputTooLarge)
    ));
}

#[test]
fn a_run_past_its_timeout_says_so() {
    let base = TempDir::new("timeout");
    let repo = new_repository(&base, "repo");
    let args = vec!["status".to_string()];
    let mut invocation = GitInvocation::new(&repo, &args);
    invocation.purpose = support::in_a_turn();
    invocation.environment = Some(isolated_environment());
    invocation.timeout = Duration::ZERO;
    assert!(matches!(run_git(invocation), Err(GitRunError::TimedOut)));
}

/// The runner asks Git for the repository's config before the run itself, and the caller waits for
/// both: a `git` of one second each is over a limit of a second and a half. Git is asked only about a
/// config that names a program.
#[cfg(unix)]
#[test]
fn the_questions_before_a_run_count_against_its_timeout() {
    let base = TempDir::new("slow-git");
    let repo = new_repository(&base, "repo");
    support::plain_git(&repo, &["config", "filter.x.clean", "cat"]);
    let slow = base.join("slow");
    std::fs::create_dir_all(&slow).expect("folder");
    test_git_settings::write_stand_in(
        &slow.join("git"),
        "sleep 1\nPATH=${PATH#*:} exec git \"$@\"",
    );
    let mut environment = isolated_environment();
    for (name, value) in &mut environment {
        if name == "PATH" {
            let mut path = slow.clone().into_os_string();
            path.push(":");
            path.push(&*value);
            *value = path;
        }
    }

    let args = vec!["status".to_string()];
    let mut invocation = GitInvocation::new(&repo, &args);
    invocation.purpose = support::in_a_turn();
    invocation.environment = Some(environment);
    invocation.timeout = Duration::from_millis(1500);
    assert!(matches!(run_git(invocation), Err(GitRunError::TimedOut)));
}

#[test]
fn standard_input_reaches_git_and_is_then_closed() {
    let base = TempDir::new("stdin");
    let repo = new_repository(&base, "repo");
    let args = vec!["hash-object".to_string(), "--stdin".to_string()];
    let mut invocation = GitInvocation::new(&repo, &args);
    invocation.purpose = support::in_a_turn();
    invocation.environment = Some(isolated_environment());
    invocation.stdin = Some(b"hello\n");
    let output = run_git(invocation).expect("runs");
    // The object name of the blob "hello\n".
    assert_eq!(
        output.stdout_text().trim(),
        "ce013625030ba8dba906f756967f9e9ca394464a"
    );
}

/// A config that names more than the pre-read can hold is refused whatever git's exit status was:
/// a flood must never leave a run without its filter guard. The limit is a parameter, so the test
/// plants a config the read cannot hold; it needs no shell and runs on every platform.
#[test]
fn a_config_read_that_reaches_its_limit_is_refused_not_trusted() {
    use hardened_git::HardeningError;
    use hardened_git::discover_config_overrides_with_limit;

    let base = TempDir::new("config-limit");
    let repo = new_repository(&base, "repo");
    support::plain_git(&repo, &["config", "filter.a.clean", "cat"]);
    // The repository's own scope, key and value are twenty-five bytes. The machine's global and
    // system configs may name filters too (a CI runner's Git LFS does), so the size that fits is
    // measured: the smallest limit the read accepts, which must hold at least the planted entry.
    assert_eq!(
        discover_config_overrides_with_limit(&repo, 8),
        Err(HardeningError::ConfigReadUnfinished)
    );
    let (mut short, mut fits) = (8, 64 * 1024);
    while fits - short > 1 {
        let middle = short + (fits - short) / 2;
        if discover_config_overrides_with_limit(&repo, middle).is_ok() {
            fits = middle;
        } else {
            short = middle;
        }
    }
    assert!(fits >= 25, "the planted entry alone is twenty-five bytes");
    assert_eq!(
        discover_config_overrides_with_limit(&repo, fits - 1),
        Err(HardeningError::ConfigReadUnfinished),
        "one byte short"
    );
    let overrides =
        discover_config_overrides_with_limit(&repo, fits).expect("a read that fits is trusted");
    assert!(overrides.contains(&"filter.a.clean=cat".to_string()));
}

/// Each weapon below is a repository the server could be pointed at: its own config makes `git`
/// run a program on a plain read. The first half of every test proves the fixture fires under an
/// unhardened `git`; the second that the hardened run leaves no marker.
#[cfg(unix)]
mod planted_weapons {
    use super::support::{commit_note, plain_git};
    use super::*;
    use std::io::Write;
    use std::os::unix::fs::PermissionsExt;
    use std::process::{Command, Stdio};

    fn write_script(path: &Path, marker: &Path) {
        std::fs::write(
            path,
            format!(
                "#!/bin/sh\nprintf executed > '{}'\ncat \"$1\" 2>/dev/null\nexit 0\n",
                marker.display()
            ),
        )
        .expect("script");
        std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o755)).expect("chmod");
    }

    /// A repository with one committed note and one uncommitted change to it.
    fn changed_note(base: &TempDir) -> std::path::PathBuf {
        let repo = new_repository(base, "repo");
        commit_note(&repo);
        std::fs::write(repo.join("note.md"), "# two\n").expect("change");
        repo
    }

    fn assert_fires_then_stays_quiet(
        label: &str,
        build: impl Fn(&TempDir, &Path) -> std::path::PathBuf,
        args: &[&str],
    ) {
        let weapon = TempDir::new(&format!("{label}-weapon"));
        let weapon_marker = weapon.join("EXECUTED");
        let weapon_repo = build(&weapon, &weapon_marker);
        plain_git_lenient(&weapon_repo, args);
        assert!(
            weapon_marker.exists(),
            "fixture precondition: {label} fires under an unhardened git"
        );

        let base = TempDir::new(&format!("{label}-fix"));
        let marker = base.join("EXECUTED");
        let repo = build(&base, &marker);
        hardened(&repo, args);
        assert!(
            !marker.exists(),
            "{label} must not run under the hardened run"
        );
    }

    #[test]
    fn diff_external_program_does_not_run_on_a_hardened_diff() {
        assert_fires_then_stays_quiet(
            "diff-external",
            |base, marker| {
                let repo = changed_note(base);
                let program = base.join("external-diff.sh");
                write_script(&program, marker);
                plain_git(
                    &repo,
                    &["config", "diff.external", program.to_str().expect("utf8")],
                );
                repo
            },
            &["diff"],
        );
    }

    fn repository_with_textconv(base: &TempDir, marker: &Path) -> std::path::PathBuf {
        let repo = changed_note(base);
        std::fs::write(repo.join(".gitattributes"), "*.md diff=evil\n").expect("attributes");
        let program = base.join("textconv.sh");
        write_script(&program, marker);
        let program = program.to_str().expect("utf8");
        plain_git(&repo, &["config", "diff.evil.textconv", program]);
        repo
    }

    #[test]
    fn a_textconv_driver_does_not_run_on_a_hardened_diff_or_blame() {
        let blame = ["blame", "--porcelain", "HEAD", "--", "note.md"];
        assert_fires_then_stays_quiet("textconv", repository_with_textconv, &["diff"]);
        assert_fires_then_stays_quiet("textconv-blame", repository_with_textconv, &blame);
    }

    #[test]
    fn a_signature_check_program_does_not_run_on_a_hardened_log() {
        assert_fires_then_stays_quiet(
            "show-signature",
            |base, marker| {
                let repo = new_repository(base, "repo");
                commit_note(&repo);
                let tree = plain_git(&repo, &["rev-parse", "HEAD^{tree}"]);
                let object = format!(
                    "tree {}\nauthor Fixture <fixture@example.invalid> 1700000000 +0000\ncommitter Fixture <fixture@example.invalid> 1700000000 +0000\ngpgsig -----BEGIN PGP SIGNATURE-----\n fixture\n -----END PGP SIGNATURE-----\n\nFixture\n",
                    tree.trim()
                );
                let mut hash = Command::new("git")
                    .args(["hash-object", "-t", "commit", "-w", "--stdin"])
                    .current_dir(&repo)
                    .env_clear()
                    .envs(isolated_environment())
                    .stdin(Stdio::piped())
                    .stdout(Stdio::piped())
                    .spawn()
                    .expect("spawn hash-object");
                hash.stdin
                    .take()
                    .expect("stdin")
                    .write_all(object.as_bytes())
                    .expect("write commit object");
                let output = hash.wait_with_output().expect("hash-object");
                assert!(output.status.success());
                let commit = String::from_utf8(output.stdout).expect("utf8");
                plain_git(&repo, &["update-ref", "HEAD", commit.trim()]);
                let program = base.join("fake-gpg");
                write_script(&program, marker);
                plain_git(&repo, &["config", "log.showSignature", "true"]);
                plain_git(
                    &repo,
                    &["config", "gpg.program", program.to_str().expect("utf8")],
                );
                repo
            },
            &["log", "-1", "--format=%H"],
        );
    }

    /// A run that may reach a remote is let through to every transport but this one.
    #[test]
    fn an_ext_transport_does_not_run_on_a_hardened_network_verb() {
        let base = TempDir::new("ext-transport");
        let marker = base.join("EXECUTED");
        let program = base.join("ext-transport.sh");
        write_script(&program, &marker);
        let repo = new_repository(&base, "repo");
        // The hostile config allows the transport git refuses by default.
        plain_git(&repo, &["config", "protocol.ext.allow", "always"]);
        let url = format!("ext::{}", program.display());
        plain_git(&repo, &["remote", "add", "origin", &url]);
        let args = ["ls-remote", "origin"];
        plain_git_lenient(&repo, &args);
        assert!(marker.exists(), "it runs under an unhardened git");
        std::fs::remove_file(&marker).expect("marker");

        let args = args.map(String::from);
        for network in [false, true] {
            let mut invocation = GitInvocation::new(&repo, &args);
            invocation.purpose = support::in_a_turn();
            invocation.environment = Some(isolated_environment());
            invocation.network = network;
            let output = run_git(invocation).expect("hardened git runs");
            assert!(!output.success(), "{}", output.stderr_text());
            assert!(!marker.exists(), "may reach a remote: {network}");
        }
    }
}

/// A commit runs the repository's hooks, and a hook may start processes that outlive it.
#[cfg(unix)]
mod processes_git_leaves {
    use super::support::plain_git;
    use super::*;
    use std::os::unix::fs::PermissionsExt;
    use std::process::Command;
    use std::time::Instant;

    /// A repository with one staged file and `body` as its hook `name`.
    fn repository_with_hook(base: &TempDir, name: &str, body: &str) -> std::path::PathBuf {
        let repo = new_repository(base, "repo");
        let hooks = repo.join(".git").join("test-hooks");
        std::fs::create_dir_all(&hooks).expect("hooks folder");
        let hook = hooks.join(name);
        std::fs::write(&hook, format!("#!/bin/sh\n{body}\n")).expect("hook");
        std::fs::set_permissions(&hook, std::fs::Permissions::from_mode(0o755)).expect("mode");
        plain_git(
            &repo,
            &["config", "core.hooksPath", &hooks.to_string_lossy()],
        );
        std::fs::write(repo.join("note.md"), "# one\n").expect("write note");
        plain_git(&repo, &["add", "note.md"]);
        repo
    }

    fn commit() -> Vec<String> {
        ["commit", "-q", "-m", "one"].map(String::from).to_vec()
    }

    /// The process id a hook wrote to `.git/<file>`, once it has.
    fn written_pid(repo: &Path, file: &str) -> String {
        let started = Instant::now();
        loop {
            if let Ok(text) = std::fs::read_to_string(repo.join(".git").join(file))
                && !text.trim().is_empty()
            {
                return text.trim().to_string();
            }
            assert!(
                started.elapsed() < Duration::from_secs(30),
                "no pid in {file}"
            );
            std::thread::sleep(Duration::from_millis(20));
        }
    }

    fn alive(pid: &str) -> bool {
        Command::new("kill")
            .args(["-0", pid])
            .stderr(std::process::Stdio::null())
            .status()
            .is_ok_and(|status| status.success())
    }

    /// The job inherits git's error stream and holds it open after git has exited.
    #[test]
    fn a_job_a_hook_leaves_running_does_not_hold_the_answer() {
        let base = TempDir::new("held-stream");
        let repo = repository_with_hook(&base, "post-commit", "sleep 40 &\necho $! > .git/job");
        let args = commit();
        let mut invocation = GitInvocation::new(&repo, &args);
        invocation.purpose = support::in_a_turn();
        invocation.environment = Some(isolated_environment());
        invocation.timeout = Duration::from_secs(60);

        let started = Instant::now();
        let output = run_git(invocation);
        let waited = started.elapsed();
        let job = written_pid(&repo, "job");
        let _ = Command::new("kill").args(["-KILL", &job]).status();

        assert!(output.expect("runs").success());
        assert!(
            waited < Duration::from_secs(25),
            "the run waited {waited:?} for the job"
        );
    }

    #[test]
    fn a_run_in_its_own_group_ends_with_every_process_it_started() {
        let base = TempDir::new("own-group");
        let repo = repository_with_hook(&base, "pre-commit", "echo $$ > .git/hook\nsleep 45");
        let args = commit();
        let mut invocation = GitInvocation::new(&repo, &args);
        invocation.purpose = support::in_a_turn();
        invocation.environment = Some(isolated_environment());
        invocation.timeout = Duration::from_secs(5);
        let end_group = |git: &mut std::process::Child| {
            let _ = Command::new("kill")
                .args(["-KILL", "--", &format!("-{}", git.id())])
                .status();
        };
        invocation.end_group = Some(&end_group);

        assert!(matches!(run_git(invocation), Err(GitRunError::TimedOut)));
        let hook = written_pid(&repo, "hook");
        let started = Instant::now();
        while alive(&hook) {
            assert!(
                started.elapsed() < Duration::from_secs(10),
                "the hook outlived its run"
            );
            std::thread::sleep(Duration::from_millis(20));
        }
        assert!(plain_git(&repo, &["rev-list", "--all"]).is_empty());
    }
}
