//! Security regression: `git status` of a repository also runs `git` inside each submodule, which
//! reads that submodule's own config. Nothing such a config names may start, and nothing a config
//! gained since an earlier run either.
//!
//! Most tests plant a filter that answers with other text: an unhardened `git` then reports an
//! untouched submodule as changed, which every platform shows without a marker.

mod support;

use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

use hardened_git::{
    GitInvocation, GitOutput, GitRunError, HardeningError, NetworkProgram,
    read_nested_repositories_with_limit, repository_network_programs, run_git,
};
use support::{TempDir, commit_note, for_git, isolated_environment, new_repository, plain_git};

const STATUS: [&str; 2] = ["status", "--porcelain"];

fn try_hardened(
    cwd: &Path,
    args: &[&str],
    environment: Vec<(OsString, OsString)>,
) -> Result<GitOutput, GitRunError> {
    let owned: Vec<String> = args.iter().map(ToString::to_string).collect();
    let mut invocation = GitInvocation::new(cwd, &owned);
    invocation.purpose = support::in_a_turn();
    invocation.network = matches!(args.first(), Some(&("fetch" | "pull" | "push")));
    invocation.environment = Some(environment);
    run_git(invocation)
}

fn hardened(cwd: &Path, args: &[&str]) -> GitOutput {
    let output = try_hardened(cwd, args, isolated_environment()).expect("hardened git runs");
    assert!(output.success(), "{args:?}: {}", output.stderr_text());
    output
}

/// A repository with one commit whose `note.md` goes through the filter `evil`, which nothing
/// defines yet.
fn filtered_repository(base: &TempDir, name: &str) -> PathBuf {
    let repo = new_repository(base, name);
    std::fs::write(repo.join(".gitattributes"), "*.md filter=evil\n").expect("attributes");
    commit_note(&repo);
    repo
}

/// `repo` records the repository in its folder `path`, as it stands now.
fn record(repo: &Path, path: &str) {
    plain_git(repo, &["add", path]);
    plain_git(repo, &["commit", "-qm", "record"]);
}

/// `repo` gets `source` as a registered submodule, whose `.git` is a file that names its folder
/// below `.git/modules`.
fn add_submodule(repo: &Path, source: &Path, path: &str) -> PathBuf {
    let source = for_git(source);
    plain_git(
        repo,
        &[
            "-c",
            "protocol.file.allow=always",
            "submodule",
            "--quiet",
            "add",
            &source,
            path,
        ],
    );
    plain_git(repo, &["commit", "-qm", "submodule"]);
    let folder = repo.join(path);
    test_git_settings::set(&folder, &test_git_settings::TESTER);
    folder
}

/// Plants a filter that answers with other text, and writes the note again as it was, so `git`
/// has to ask the filter whether the file changed.
fn plant_lying_filter(repo: &Path) {
    plain_git(repo, &["config", "filter.evil.clean", "echo planted"]);
    touch_note(repo);
}

fn touch_note(repo: &Path) {
    let note = repo.join("note.md");
    let text = std::fs::read(&note).expect("note");
    std::fs::write(&note, text).expect("same note");
}

fn assert_status_is_clean_only_when_hardened(label: &str, repo: &Path) {
    assert_ne!(
        plain_git(repo, &STATUS),
        "",
        "fixture precondition: {label}: unhardened git believes the filter"
    );
    assert_eq!(hardened(repo, &STATUS).stdout_text(), "", "{label}");
}

#[test]
fn a_submodules_own_filter_does_not_run_on_a_status() {
    let base = TempDir::new("submodule-filter");
    let source = filtered_repository(&base, "source");
    let repo = new_repository(&base, "repo");
    let submodule = add_submodule(&repo, &source, "vendor/lib");
    plant_lying_filter(&submodule);
    assert_status_is_clean_only_when_hardened("registered submodule", &repo);

    // Recorded without `git submodule`, so no `.gitmodules` names it and its `.git` is a folder.
    let repo = new_repository(&base, "recorded");
    let nested = filtered_repository(&base, "recorded/inner lib");
    record(&repo, "inner lib");
    plant_lying_filter(&nested);
    assert_status_is_clean_only_when_hardened("recorded repository", &repo);
}

#[test]
fn a_filter_two_submodules_down_does_not_run_on_a_status() {
    let base = TempDir::new("nested-submodule");
    let deepest = filtered_repository(&base, "deepest");
    let middle = new_repository(&base, "middle");
    commit_note(&middle);
    let repo = new_repository(&base, "repo");
    let middle_in_repo = add_submodule(&repo, &middle, "middle");
    let deepest_in_middle = add_submodule(&middle_in_repo, &deepest, "deepest");
    record(&repo, "middle");
    plant_lying_filter(&deepest_in_middle);
    assert_status_is_clean_only_when_hardened("nested submodule", &repo);
    // The same run from a folder below the top.
    std::fs::create_dir_all(repo.join("docs")).expect("docs");
    assert_eq!(hardened(&repo.join("docs"), &STATUS).stdout_text(), "");
}

/// `core.worktree` moves the files elsewhere, and the recorded repository with them.
#[test]
fn a_repository_recorded_under_a_moved_working_tree_is_found() {
    let base = TempDir::new("moved-worktree");
    let repo = new_repository(&base, "outer/repo");
    plain_git(&repo, &["config", "core.worktree", "../.."]);
    let nested = filtered_repository(&base, "outer/nested");
    let head = plain_git(&nested, &["rev-parse", "HEAD"]);
    let entry = format!("160000,{},nested", head.trim());
    plain_git(&repo, &["update-index", "--add", "--cacheinfo", &entry]);
    plain_git(&repo, &["commit", "-qm", "record"]);
    plant_lying_filter(&nested);
    let status = ["status", "--porcelain", "--untracked-files=no"];
    assert_ne!(plain_git(&repo, &status), "", "fixture precondition");
    assert_eq!(hardened(&repo, &status).stdout_text(), "");
}

/// The override for a submodule's filter reaches the outer repository too, so it must not take
/// away the program the person set for that name in their own config.
#[test]
fn the_persons_own_filter_still_stores_the_outer_file_when_a_submodule_claims_its_name() {
    let base = TempDir::new("shared-name");
    let source = filtered_repository(&base, "source");
    let repo = filtered_repository(&base, "repo");
    let submodule = add_submodule(&repo, &source, "vendor");
    plant_lying_filter(&submodule);
    let own = base.join("own.cfg");
    std::fs::write(
        &own,
        "[filter \"evil\"]\n\tclean = tr a-z A-Z\n\tsmudge = cat\n",
    )
    .expect("own config");
    let mut environment = isolated_environment();
    environment.retain(|(name, _)| name != "GIT_CONFIG_GLOBAL");
    environment.push(("GIT_CONFIG_GLOBAL".into(), for_git(&own).into()));

    std::fs::write(repo.join("new.md"), "text\n").expect("new");
    let added = try_hardened(&repo, &["add", "--", "new.md"], environment).expect("runs");
    assert!(added.success(), "{}", added.stderr_text());
    assert_eq!(plain_git(&repo, &["cat-file", "blob", ":new.md"]), "TEXT\n");
}

#[test]
fn a_submodule_whose_config_cannot_be_turned_off_refuses_the_run() {
    let base = TempDir::new("unspeakable-submodule");
    let source = filtered_repository(&base, "source");
    let repo = new_repository(&base, "repo");
    let submodule = add_submodule(&repo, &source, "vendor");
    plain_git(&submodule, &["config", "filter.a=b.clean", "cat"]);
    assert!(matches!(
        try_hardened(&repo, &STATUS, isolated_environment()),
        Err(GitRunError::Hardening(
            HardeningError::ProgramNameUnspeakable
        ))
    ));
    // A read that never looks inside a submodule still answers.
    assert!(hardened(&repo, &["rev-parse", "HEAD"]).success());
}

/// What a removed or half-made submodule leaves behind says nothing about this repository's files.
#[test]
fn leftovers_of_a_submodule_do_not_refuse_a_run() {
    let base = TempDir::new("leftovers");
    let source = filtered_repository(&base, "source");
    let repo = new_repository(&base, "repo");
    add_submodule(&repo, &source, "vendor");

    // Kept below `.git`, with a config that names a folder which is gone.
    std::fs::remove_dir_all(repo.join("vendor")).expect("remove");
    assert_eq!(hardened(&repo, &STATUS).stdout_text(), " D vendor\n");
    plain_git(&repo, &["rm", "-q", "--cached", "vendor"]);
    plain_git(&repo, &["commit", "-qam", "gone"]);
    hardened(&repo, &["fetch", "--all"]);

    // A folder where the submodule was recorded, which holds no repository yet.
    let repo = new_repository(&base, "unmade");
    add_submodule(&repo, &source, "vendor");
    std::fs::remove_dir_all(repo.join("vendor")).expect("remove");
    std::fs::create_dir_all(repo.join("vendor")).expect("folder");
    assert_eq!(hardened(&repo, &STATUS).stdout_text(), "");
}

/// A submodule's name is free, and what lies beside it may look like a repository.
#[test]
fn a_kept_submodule_is_read_whatever_it_is_called_and_whatever_lies_beside_it() {
    let base = TempDir::new("kept-names");
    let source = filtered_repository(&base, "source");
    for name in ["plain", "with space/and slash", "HEAD"] {
        let repo = new_repository(&base, name);
        let submodule = add_submodule(&repo, &source, "vendor");
        let modules = repo.join(".git/modules");
        let kept = modules.join(name);
        if let Some(parent) = kept.parent() {
            std::fs::create_dir_all(parent).expect("parent");
            if parent != modules {
                std::fs::write(parent.join("HEAD"), "ref: refs/heads/main\n").expect("decoy");
            }
        }
        std::fs::rename(modules.join("vendor"), &kept).expect("rename");
        std::fs::remove_dir_all(submodule).expect("not checked out");
        assert!(hardened(&repo, &["fetch", "--all"]).success(), "{name}");

        let config = kept.join("config");
        let mut text = std::fs::read_to_string(&config).expect("config");
        text.push_str("[filter \"a=b\"]\n\tclean = cat\n");
        std::fs::write(&config, text).expect("config");
        assert!(
            matches!(
                try_hardened(&repo, &["fetch", "--all"], isolated_environment()),
                Err(GitRunError::Hardening(
                    HardeningError::ProgramNameUnspeakable
                ))
            ),
            "{name}: the kept config was not read"
        );
    }
}

/// Such a folder holds no objects, so only `git` tells that it is a repository.
#[test]
fn a_kept_submodule_that_shares_another_repositorys_folder_is_read() {
    let base = TempDir::new("kept-shared");
    let other = filtered_repository(&base, "other");
    plain_git(&other, &["config", "core.sshCommand", "planted"]);
    let repo = filtered_repository(&base, "repo");
    let kept = repo.join(".git/modules/vendor");
    std::fs::create_dir_all(&kept).expect("folder");
    std::fs::write(kept.join("HEAD"), "ref: refs/heads/main\n").expect("head");
    let shared = format!("{}\n", for_git(&other.join(".git")));
    std::fs::write(kept.join("commondir"), shared).expect("commondir");
    let met = repository_network_programs(&repo, &["fetch", "--all"], Some(isolated_environment()))
        .expect("read");
    let settings: Vec<_> = met.named.iter().map(|it| it.setting.as_str()).collect();
    assert_eq!(settings, ["core.sshCommand"]);
}

#[test]
fn more_repositories_than_can_be_checked_refuse_the_run() {
    let base = TempDir::new("too-many");
    let repo = new_repository(&base, "repo");
    for name in ["one", "two"] {
        filtered_repository(&base, &format!("repo/{name}"));
        record(&repo, name);
    }
    assert!(read_nested_repositories_with_limit(&repo, 2).is_ok());
    assert!(matches!(
        read_nested_repositories_with_limit(&repo, 1),
        Err(HardeningError::NestedRepositoriesUnread)
    ));
}

/// Every setting that names a program for connecting, signing in or signing, and what a person is
/// told it is called. The name in the middle may hold a password, so it is never told.
#[test]
fn a_network_program_is_named_when_the_repository_sets_it_and_not_when_the_person_does() {
    let cases = [
        ("core.sshCommand", "core.sshCommand"),
        ("core.gitProxy", "core.gitProxy"),
        ("credential.helper", "credential.helper"),
        (
            "credential.https://me:secret@host.example.helper",
            "credential.helper",
        ),
        ("remote.origin.uploadpack", "remote.<name>.uploadpack"),
        ("remote.origin.receivepack", "remote.<name>.receivepack"),
        ("remote.origin.vcs", "remote.<name>.vcs"),
        ("gpg.program", "gpg.program"),
        ("gpg.ssh.program", "gpg.<format>.program"),
        ("gpg.ssh.defaultKeyCommand", "gpg.ssh.defaultKeyCommand"),
        ("lfs.standaloneTransferAgent", "lfs.standalonetransferagent"),
        (
            "lfs.https://me:secret@host.example/x.standaloneTransferAgent",
            "lfs.standalonetransferagent",
        ),
        (
            "lfs.CustomTransfer.a.path",
            "lfs.customtransfer.<name>.path",
        ),
        (
            "lfs.customtransfer.a.args",
            "lfs.customtransfer.<name>.args",
        ),
    ];
    let base = TempDir::new("network-program");
    let source = filtered_repository(&base, "source");
    let named = |repo: &Path, environment| {
        repository_network_programs(repo, &["fetch"], Some(environment))
            .expect("the config is readable")
            .named
            .first()
            .map(NetworkProgram::shown)
    };
    for (index, (key, setting)) in cases.into_iter().enumerate() {
        let repo = new_repository(&base, &format!("own-{index}"));
        assert_eq!(named(&repo, isolated_environment()), None, "{key}: before");
        plain_git(&repo, &["config", key, "planted"]);
        assert_eq!(
            named(&repo, isolated_environment()).as_deref(),
            Some(setting)
        );

        let repo = new_repository(&base, &format!("global-{index}"));
        let own = base.join(&format!("{index}.cfg"));
        let file = for_git(&own);
        plain_git(&repo, &["config", "--file", &file, key, "theirs"]);
        let mut environment = isolated_environment();
        environment.retain(|(name, _)| name != "GIT_CONFIG_GLOBAL");
        environment.push(("GIT_CONFIG_GLOBAL".into(), for_git(&own).into()));
        assert_eq!(named(&repo, environment), None, "{key}: the person's own");
    }

    let repo = new_repository(&base, "outer");
    let submodule = add_submodule(&repo, &source, "vendor/lib");
    plain_git(&submodule, &["config", "core.sshCommand", "planted"]);
    assert_eq!(
        named(&repo, isolated_environment()).as_deref(),
        Some("vendor/lib: core.sshCommand")
    );
}

/// The first alone would hide a second from whoever accepts the one they saw.
#[test]
fn every_network_program_is_named_with_what_it_starts() {
    let base = TempDir::new("network-programs");
    let source = filtered_repository(&base, "source");
    let repo = new_repository(&base, "outer");
    plain_git(&repo, &["config", "core.sshCommand", "one"]);
    plain_git(&repo, &["config", "--add", "core.sshCommand", "two"]);
    plain_git(&repo, &["config", "credential.helper", "three"]);
    let submodule = add_submodule(&repo, &source, "vendor/lib");
    plain_git(&submodule, &["config", "core.sshCommand", "four"]);
    let named = repository_network_programs(&repo, &["fetch"], Some(isolated_environment()));
    let named: Vec<(String, Option<Vec<u8>>)> = named
        .expect("the config is readable")
        .named
        .into_iter()
        .map(|program| (program.shown(), program.command))
        .collect();
    let program = |setting: &str, command: &str| (setting.into(), Some(command.into()));
    assert_eq!(
        named,
        [
            program("core.sshCommand", "one"),
            program("core.sshCommand", "two"),
            program("credential.helper", "three"),
            program("vendor/lib: core.sshCommand", "four"),
        ]
    );
}

/// Makes `file` look long settled, as the files of a repository opened yesterday are.
fn settle(file: &Path) {
    std::fs::File::options()
        .append(true)
        .open(file)
        .and_then(|open| open.set_modified(SystemTime::now() - Duration::from_secs(3600)))
        .expect("old file");
}

/// Every way a config gains a program between two runs. The first run sees settled files, so what
/// it found is worth keeping; the second must not trust it.
#[test]
fn a_program_the_config_gained_since_the_last_run_does_not_start() {
    type Change<'a> = Box<dyn Fn(&Path) + 'a>;

    let filter = "[filter \"evil\"]\n\tclean = echo planted\n";
    let append = |file: &Path| {
        let mut text = std::fs::read_to_string(file).unwrap_or_default();
        text.push_str(filter);
        std::fs::write(file, text).expect("config");
    };
    let changes: [(&str, Change<'_>); 5] = [
        (
            "the config",
            Box::new(|repo| append(&repo.join(".git/config"))),
        ),
        (
            "an included file that was empty",
            Box::new(|repo| append(&repo.join(".git/empty.cfg"))),
        ),
        (
            "an included file that was absent",
            Box::new(|repo| append(&repo.join(".git/absent.cfg"))),
        ),
        (
            "the worktree config",
            Box::new(|repo| append(&repo.join(".git/config.worktree"))),
        ),
        (
            "a condition on the branch",
            Box::new(|repo| {
                plain_git(repo, &["branch", "-q", "-m", "other"]);
            }),
        ),
    ];
    for (label, change) in &changes {
        let base = TempDir::new("gained");
        let repo = filtered_repository(&base, "repo");
        plain_git(&repo, &["config", "extensions.worktreeConfig", "true"]);
        std::fs::write(repo.join(".git/branch.cfg"), filter).expect("conditional config");
        std::fs::write(repo.join(".git/empty.cfg"), "").expect("empty config");
        if label.starts_with("an included") {
            plain_git(&repo, &["config", "--add", "include.path", "empty.cfg"]);
            plain_git(&repo, &["config", "--add", "include.path", "absent.cfg"]);
        }
        if label.starts_with("a condition") {
            let key = "includeIf.onbranch:other.path";
            plain_git(&repo, &["config", key, "branch.cfg"]);
        }
        settle(&repo.join(".git/config"));
        settle(&repo.join(".git/index"));
        assert_eq!(hardened(&repo, &STATUS).stdout_text(), "", "{label}");

        change(&repo);
        touch_note(&repo);
        assert_eq!(
            plain_git(
                &repo,
                &["-c", "core.trustctime=false", "diff", "--name-only"]
            ),
            "note.md\n",
            "fixture precondition: {label}"
        );
        assert_eq!(hardened(&repo, &STATUS).stdout_text(), "", "{label}");
    }
}

#[test]
fn a_submodule_or_its_filter_that_came_since_the_last_run_is_seen() {
    let base = TempDir::new("gained-submodule");
    let repo = new_repository(&base, "repo");
    commit_note(&repo);
    // Only the index moves when a repository is recorded, so only the index can tell.
    settle(&repo.join(".git/config"));
    let status = |label: &str| {
        settle(&repo.join(".git/index"));
        assert_eq!(hardened(&repo, &STATUS).stdout_text(), "", "{label}");
    };
    status("no submodule");

    let nested = filtered_repository(&base, "repo/nested");
    record(&repo, "nested");
    settle(&nested.join(".git/config"));
    status("a submodule without a program");

    plant_lying_filter(&nested);
    assert_ne!(plain_git(&repo, &STATUS), "", "fixture precondition");
    status("a submodule that gained one");
}

/// A folder that was in no repository, or in an outer one, may hold its own since.
#[test]
fn a_repository_made_below_the_last_one_is_the_one_read() {
    let base = TempDir::new("nearer");
    let outer = new_repository(&base, "outer");
    commit_note(&outer);
    let inner = outer.join("inner");
    std::fs::create_dir_all(&inner).expect("inner");
    settle(&outer.join(".git/config"));
    settle(&outer.join(".git/index"));
    hardened(&inner, &STATUS);

    let inner = filtered_repository(&base, "outer/inner");
    plant_lying_filter(&inner);
    assert_ne!(plain_git(&inner, &STATUS), "", "fixture precondition");
    assert_eq!(hardened(&inner, &STATUS).stdout_text(), "");
}

/// `git` looks at the kind of an entry's mode alone, so an index may write the rest as it likes.
#[test]
fn a_submodule_is_found_whatever_else_its_mode_says() {
    let base = TempDir::new("odd-mode");
    let repo = new_repository(&base, "repo");
    let nested = filtered_repository(&base, "repo/nested");
    record(&repo, "nested");
    let index = repo.join(".git/index");
    let mut bytes = std::fs::read(&index).expect("index");
    let recorded = [0, 0, 0xe0, 0];
    let at = bytes
        .windows(recorded.len())
        .position(|four| four == recorded)
        .expect("the mode of a submodule");
    bytes[at..at + recorded.len()].copy_from_slice(&[0, 1, 0xe1, 0xed]);
    // Zeros say "no checksum" (`index.skipHash`).
    let checksum = bytes.len() - 20;
    bytes[checksum..].fill(0);
    std::fs::write(&index, bytes).expect("index");
    plant_lying_filter(&nested);
    assert_status_is_clean_only_when_hardened("odd mode", &repo);
}

#[cfg(unix)]
mod planted_programs {
    use super::*;
    use std::os::unix::fs::PermissionsExt;
    use support::plain_git_lenient;
    use test_git_settings::write_stand_in;

    /// Starting a `git` for each submodule would take longer than the `git status` it guards.
    #[test]
    fn a_submodule_that_names_no_program_is_read_without_starting_git() {
        let base = TempDir::new("starts");
        let source = filtered_repository(&base, "source");
        let real = std::env::split_paths(&std::env::var_os("PATH").expect("PATH"))
            .map(|folder| folder.join("git"))
            .find(|git| git.is_file())
            .expect("git");
        let bin = base.join("bin");
        std::fs::create_dir(&bin).expect("bin");
        let log = base.join("starts.log");
        let body = format!(
            "echo start >> '{}'\nexec '{}' \"$@\"",
            log.display(),
            real.display()
        );
        write_stand_in(&bin.join("git"), &body);
        let starts = |repo: &Path, args: &[&str]| {
            let _ = std::fs::remove_file(&log);
            let mut environment = isolated_environment();
            environment.retain(|(name, _)| name != "PATH");
            let path = format!("{}:/usr/bin:/bin", bin.display());
            environment.push(("PATH".into(), path.into()));
            let argv: Vec<String> = args.iter().map(ToString::to_string).collect();
            hardened_git::hardened_command(
                repo,
                &argv,
                support::in_a_turn(),
                false,
                Some(environment),
            )
            .expect("command");
            std::fs::read_to_string(&log)
                .unwrap_or_default()
                .lines()
                .count()
        };
        let with_submodules = |count: usize, verb: &str| {
            let repo = new_repository(&base, &format!("{verb}-with-{count}"));
            for index in 0..count {
                add_submodule(&repo, &source, &format!("vendor/{index}"));
            }
            repo
        };
        for args in [["status", "--porcelain"], ["fetch", "--all"]] {
            // New for each verb: an answer is kept once its files are a moment old, so a second
            // question would be counted by how long the first took.
            let (one, four) = (with_submodules(1, args[0]), with_submodules(4, args[0]));
            assert_eq!(starts(&four, &args), starts(&one, &args), "{args:?}");
        }
    }

    /// `git` prints the folder with one line feed behind it, and a name may end like a line.
    #[test]
    fn a_submodule_is_found_below_a_folder_whose_name_ends_like_a_line() {
        tempfile::allow_names_windows_cannot_have();
        let base = TempDir::new("line-end");
        for name in ["carriage\r", "feed\n"] {
            let repo = new_repository(&base, name);
            let nested = filtered_repository(&base, &format!("{name}/nested"));
            record(&repo, "nested");
            plant_lying_filter(&nested);
            assert_status_is_clean_only_when_hardened(name, &repo);
        }
    }

    fn touch(marker: &Path) -> String {
        format!("touch '{}'", marker.display())
    }

    /// A repository with the submodule `vendor`, which `plant` then arms.
    fn assert_fires_then_stays_quiet(
        label: &str,
        plant: impl Fn(&Path, &Path, &Path),
        args: &[&str],
    ) {
        let base = TempDir::new(label);
        let source = filtered_repository(&base, "source");
        let build = |name: &str| {
            let repo = new_repository(&base, name);
            let submodule = add_submodule(&repo, &source, "vendor");
            std::fs::write(submodule.join("more.md"), "more\n").expect("more");
            plain_git(&submodule, &["add", "more.md"]);
            plain_git(&submodule, &["commit", "-qm", "more"]);
            record(&repo, "vendor");
            let marker = base.join(&format!("{name}-EXECUTED"));
            plant(&repo, &submodule, &marker);
            (repo, marker)
        };
        let (repo, marker) = build("weapon");
        plain_git_lenient(&repo, args);
        assert!(
            marker.exists(),
            "fixture precondition: {label} fires under an unhardened git"
        );
        let (repo, marker) = build("fix");
        hardened(&repo, args);
        assert!(!marker.exists(), "{label} must not run");
    }

    #[test]
    fn a_submodules_file_monitor_does_not_start_on_a_status() {
        assert_fires_then_stays_quiet(
            "submodule-fsmonitor",
            |_, submodule, marker| {
                let monitor = format!("{}; false", touch(marker));
                plain_git(submodule, &["config", "core.fsmonitor", &monitor]);
            },
            &STATUS,
        );
    }

    #[test]
    fn a_submodules_hook_does_not_run_on_a_status() {
        assert_fires_then_stays_quiet(
            "submodule-hook",
            |repo, submodule, marker| {
                let hook = repo.join(".git/modules/vendor/hooks/post-index-change");
                std::fs::create_dir(hook.parent().expect("hooks")).expect("hooks folder");
                std::fs::write(&hook, format!("#!/bin/sh\n{}\n", touch(marker))).expect("hook");
                std::fs::set_permissions(&hook, std::fs::Permissions::from_mode(0o755))
                    .expect("chmod");
                touch_note(submodule);
            },
            &STATUS,
        );
    }

    /// `diff.submodule=diff` shows a moved submodule as the diff `git` makes inside it.
    #[test]
    fn a_submodules_diff_program_does_not_start_when_the_outer_diff_shows_it() {
        for args in [["show", "HEAD"], ["log", "-p"], ["diff", "HEAD~1"]] {
            assert_fires_then_stays_quiet(
                "submodule-diff",
                |repo, submodule, marker| {
                    plain_git(repo, &["config", "diff.submodule", "diff"]);
                    plain_git(submodule, &["config", "diff.external", &touch(marker)]);
                },
                &args,
            );
        }
    }

    /// A pull with `submodule.recurse` checks out a submodule whose folder was empty until then,
    /// from what is kept below `.git`.
    #[test]
    fn a_pull_leaves_a_kept_submodule_unchecked_out_so_its_filter_does_not_run() {
        let base = TempDir::new("kept-submodule");
        for (guarded, label) in [(false, "weapon"), (true, "fix")] {
            let source = filtered_repository(&base, &format!("{label}-source"));
            let origin = new_repository(&base, &format!("{label}-origin"));
            let submodule = add_submodule(&origin, &source, "vendor");
            let repo = base.join(label);
            plain_git(
                base.path(),
                &["clone", "-q", &format!("{label}-origin"), label],
            );
            test_git_settings::set(&repo, &test_git_settings::TESTER);
            let allowed = "protocol.file.allow=always";
            plain_git(
                &repo,
                &["-c", allowed, "submodule", "--quiet", "update", "--init"],
            );
            std::fs::write(source.join("note.md"), "# two\n").expect("edit");
            plain_git(&source, &["commit", "-qam", "two"]);
            plain_git(&submodule, &["pull", "-q"]);
            record(&origin, "vendor");

            plain_git(&repo, &["submodule", "--quiet", "deinit", "-f", "vendor"]);
            plain_git(&repo, &["submodule", "--quiet", "init"]);
            plain_git(&repo, &["config", "submodule.recurse", "true"]);
            let marker = base.join(&format!("{label}-EXECUTED"));
            let kept = repo.join(".git/modules/vendor/config");
            let mut text = std::fs::read_to_string(&kept).expect("kept config");
            text.push_str(&format!(
                "[filter \"evil\"]\n\tsmudge = \"{}; cat\"\n",
                touch(&marker)
            ));
            std::fs::write(&kept, text).expect("kept config");

            let pull = ["pull", "--no-rebase"];
            if guarded {
                hardened(&repo, &pull);
                assert!(!marker.exists(), "the kept submodule's filter must not run");
            } else {
                plain_git_lenient(&repo, &pull);
                assert!(marker.exists(), "fixture precondition");
            }
            assert_eq!(
                repo.join("vendor/note.md").exists(),
                !guarded,
                "{label}: only an unguarded pull checks the submodule out"
            );
        }
    }
}
