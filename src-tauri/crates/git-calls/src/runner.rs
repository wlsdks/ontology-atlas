use std::ffi::{OsStr, OsString};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::mpsc::{self, RecvTimeoutError};
use std::time::{Duration, Instant};

use act_door::Turn;
use atlas_contract::{Budget, Halt};
use hardened_git::{GitOutput, GitRunError, HardeningError, NetworkProgram, Purpose};
use machine_calls::program_search::{
    Disk, path_without_relative_or_node_modules_bin, program_folders, real_disk,
};

use super::kept_indexes::PageIndexes;
use crate::accepted_keys;
use crate::classify::refused_by_git;
use crate::key_command::KeyPath;
use atlas_contract::coded_error::coded;
use machine_calls::command_output::{self, CaptureError};

use crate::stand_in;

#[cfg(test)]
mod tests;

/// What a read Git refused says of its folder. Neither says that a repository is empty.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Refusal {
    /// A `.git` is there: a repository Git cannot read.
    OfRepository,
    NotRepository,
}

impl Refusal {
    pub fn of<'a>(mut folders: impl Iterator<Item = &'a Path>) -> Self {
        if folders.any(|folder| fs::symlink_metadata(folder.join(".git")).is_ok()) {
            Self::OfRepository
        } else {
            Self::NotRepository
        }
    }

    pub fn code(self) -> &'static str {
        match self {
            Self::OfRepository => "git-refused",
            Self::NotRepository => "not-repository",
        }
    }
}

#[derive(Debug)]
pub struct GitRun {
    pub success: bool,
    pub stdout: String,
    pub stderr: String,
}

impl From<GitOutput> for GitRun {
    fn from(output: GitOutput) -> Self {
        Self {
            success: output.success(),
            stdout: output.stdout_text(),
            stderr: output.stderr_text(),
        }
    }
}

/// A Dock or Finder launch hands the app a minimal PATH, so a commit hook that runs
/// `node` fails with "command not found". Git gets the search path runtime detection
/// rebuilds from known install locations, never from a login shell (see the crate `agent-setup`).
/// Rebuilt for every command (about 40 µs), so a Node installed while the app is open
/// is found by the next commit.
fn git_search_path() -> OsString {
    if let Some(path) = stand_in::search_path() {
        return path;
    }
    let home = machine_calls::home::home_folder();
    search_path_from(home.as_deref(), std::env::var_os("PATH").as_deref())
}

/// The app's own installs are left out: a hook must behave as it does in the terminal.
fn search_path_from(home: Option<&Path>, path_env: Option<&OsStr>) -> OsString {
    let (is_executable, list_dir, read_text) = real_disk();
    let disk = Disk {
        is_executable: &is_executable,
        list_dir: &list_dir,
        read_text: &read_text,
    };
    let dirs = program_folders(home, path_env, &disk);
    path_without_relative_or_node_modules_bin(&dirs)
}

/// This process's environment with the rebuilt search path, the one every app `git` starts from.
/// An empty search path keeps the inherited one: Git with an empty PATH searches its working folder.
fn app_environment() -> Option<Vec<(OsString, OsString)>> {
    let search_path = git_search_path();
    (!search_path.is_empty()).then(|| hardened_git::environment_with_search_path(search_path))
}

/// What the app's `git` starts from: whoever starts one hands this to `hardened-git` first.
pub fn environment_before_hardening() -> Vec<(OsString, OsString)> {
    app_environment().unwrap_or_else(|| std::env::vars_os().collect())
}

/// A repository read through `hardened-git`, started with the search path the app's own runs use
/// so a Dock launch still finds `git`.
pub fn hardened_repository(root: &Path) -> hardened_git::Repository {
    let repository = hardened_git::Repository::at(root);
    let search_path = git_search_path();
    if search_path.is_empty() {
        repository
    } else {
        repository.with_search_path(search_path)
    }
}

/// A config that cannot be read, or that names a program that cannot be turned off, leaves no
/// guard, so the run is refused; so is one that would store or write documents whose filter only
/// the repository's config names.
fn refused(error: HardeningError) -> String {
    match error {
        HardeningError::FilterReplaced(documents) => filter_refusal(&documents),
        HardeningError::ConditionalSettings => CONDITIONAL_SETTINGS.to_string(),
        HardeningError::FilteredFilesUnread => FILTERS_UNREAD.to_string(),
        error => coded("git-command-failed", error),
    }
}

/// The code of a refusal over documents that only this repository's own config passes through a
/// program, to encrypt them for example. Atlas never starts that program (`hardened_git`).
pub(crate) const REPOSITORY_FILTER: &str = "git-repository-filter";
/// The code of a refusal to make a worktree where some settings of the repository's own hold only
/// under a condition: nobody read what they would name there.
pub const CONDITIONAL_SETTINGS: &str = "git-conditional-settings";
/// The code of a refusal where Git could not say which documents such a program covers.
const FILTERS_UNREAD: &str = "git-filters-unread";

/// Whether the repository's own settings are why a run was refused, which the page has words for.
pub fn is_refused_by_settings(error: &str) -> bool {
    [REPOSITORY_FILTER, CONDITIONAL_SETTINGS, FILTERS_UNREAD]
        .iter()
        .any(|code| error.starts_with(code))
}

/// A refusal names this many documents and counts the rest.
const DOCUMENTS_NAMED: usize = 5;

/// The first of `files`, and how many more there are, as the detail of a refusal.
pub(crate) fn named_in_refusal(files: &[String]) -> String {
    let mut named = files
        .iter()
        .take(DOCUMENTS_NAMED)
        .cloned()
        .collect::<Vec<_>>();
    if files.len() > DOCUMENTS_NAMED {
        named.push(format!("+{}", files.len() - DOCUMENTS_NAMED));
    }
    named.join(", ")
}

fn filter_refusal(documents: &[String]) -> String {
    coded(REPOSITORY_FILTER, named_in_refusal(documents))
}

/// The files `question` asks for, from the top of the repository at `repo_root`.
pub fn filtered_files(
    repo_root: &Path,
    options: &[String],
    question: hardened_git::Filtered<'_>,
) -> Result<Vec<String>, String> {
    hardened_git::filtered_files(repo_root, options, question, app_environment()).map_err(refused)
}

/// Whether some filter of the repository runs in the person's own terminal and not here.
pub fn replaces_a_filter(repo_root: &Path) -> Result<bool, String> {
    hardened_git::replaces_a_filter(repo_root, app_environment()).map_err(refused)
}

/// Whether commits here are signed, but not one Atlas makes by itself.
pub fn would_go_unsigned(repo_root: &Path) -> Result<bool, String> {
    hardened_git::own_commit_goes_unsigned(repo_root, app_environment()).map_err(refused)
}

/// Whether a merge here checks signatures with a program that the repository names.
pub fn merge_starts_named_signer(repo_root: &Path) -> Result<bool, String> {
    hardened_git::merge_starts_named_signer(repo_root, app_environment()).map_err(refused)
}

/// Refuses when there are any of these documents, before a command changes something of its own or
/// says something else about them. The run that would store or write one is refused as well.
pub fn refuse_filtered(documents: &[String]) -> Result<(), String> {
    if documents.is_empty() {
        Ok(())
    } else {
        Err(filter_refusal(documents))
    }
}

/// Every app `git` starts here: `hardened-git`'s one table of arguments, environment and config
/// pre-read, from the app's search path. Hooks stay off for every run but a person's `commit`, which
/// runs their pre-commit hook (see `classify_git_error`), and a merge marked as theirs, and neither starts from [`run_local`]; a
/// local read cannot fetch.
/// A translations folder that cannot exist: Git finds none there and speaks English, while every
/// other program keeps the person's locale.
#[cfg(not(windows))]
pub(crate) const NO_TRANSLATIONS: &str = "/dev/null/no-translations";
#[cfg(windows)]
pub(crate) const NO_TRANSLATIONS: &str = r"C:\Windows\NUL\no-translations";

/// The setting that keeps Git's own words English, the only words `classify_git_error` reads.
/// Hooks run only for a person's commit or merge (`hardened-git`'s argument table), and a hook runs in the person's
/// own locale as in their terminal, so such a run points Git alone away from its translations; any
/// other run reads in the C locale.
fn untranslated(args: &[&str]) -> (&'static str, &'static str) {
    if hardened_git::subcommand_of(args) == Some("commit") || hardened_git::starts_hooks(args) {
        ("GIT_TEXTDOMAINDIR", NO_TRANSLATIONS)
    } else {
        ("LC_ALL", "C")
    }
}

/// A question for `git`, not yet started, which speaks English ([`untranslated`]). The caller adds
/// streams, a deadline and any other narrowing setting.
pub fn git_command(cwd: &Path, args: &[&str]) -> Result<Command, String> {
    let mut command =
        hardened_git::hardened_command(cwd, args, Purpose::Ask, false, app_environment())
            .map_err(refused)?;
    let (name, value) = untranslated(args);
    command.env(name, value);
    Ok(command)
}

/// Refuses where the repository's own settings or files would stop `args`, and starts none of it.
pub fn check_run(cwd: &Path, args: &[&str]) -> Result<(), String> {
    hardened_git::check_run(cwd, args, app_environment()).map_err(refused)
}

/// What `git --version` says.
#[derive(Debug, PartialEq, Eq)]
pub enum GitVersion {
    Said(String),
    /// It ran and said nothing of use, so a `git` is there.
    Unsaid,
    /// None could be started.
    NoGit,
}

/// What `git --version` may print; a line in every `git`.
const VERSION_MAX_BYTES: u64 = 4096;

/// `Err` when it did not answer within what a local read may take.
pub fn git_version() -> Result<GitVersion, String> {
    let printed = command_output::run_up_to(
        git_version_command(),
        unless_stood_in(LOCAL_GIT_READ_DEADLINE),
        VERSION_MAX_BYTES,
    );
    let printed = match printed {
        Ok(printed) => printed,
        Err(CaptureError::TimedOut) => {
            return Err(coded(LocalRun::Read.timeout_code(), "git --version"));
        }
        Err(CaptureError::Unavailable | CaptureError::TooLarge) => return Ok(GitVersion::NoGit),
    };
    let said = String::from_utf8_lossy(&printed.bytes);
    Ok(match said.trim() {
        said if !said.is_empty() && printed.status.is_some_and(|status| status.success()) => {
            GitVersion::Said(said.to_string())
        }
        _ => GitVersion::Unsaid,
    })
}

/// The first two numbers of the version, 0 for each that `git` does not say.
pub fn git_version_numbers() -> Result<(u32, u32), String> {
    let said = match git_version()? {
        GitVersion::Said(said) => said,
        GitVersion::Unsaid => String::new(),
        GitVersion::NoGit => return Err(coded("git-not-runnable", "")),
    };
    // `git version 2.54.0`, and on some systems more after it.
    let version = said.split_ascii_whitespace().nth(2).unwrap_or_default();
    let mut numbers = version.split('.').map(|part| part.parse().unwrap_or(0));
    Ok((numbers.next().unwrap_or(0), numbers.next().unwrap_or(0)))
}

/// `git --version`, the one run that reads no repository and so has no config to guard.
fn git_version_command() -> Command {
    let mut command = Command::new("git");
    machine_calls::no_console::hide_console(&mut command);
    if let Some(environment) = app_environment() {
        command.env_clear().envs(environment);
    }
    command.arg("--version");
    command
}

/// `deadline`, or the one a test put in its place for the calling thread.
fn unless_stood_in(deadline: Duration) -> Duration {
    stand_in::deadline().unwrap_or(deadline)
}

/// What a `git` that stays on this computer does, which says how long it may take.
#[derive(Clone, Copy)]
pub enum LocalRun<'turn> {
    /// It answers a question and changes nothing: `hardened-git` refuses any other command.
    Read,
    /// It changes files, the index, a ref or a setting, in this turn.
    Write(&'turn Turn),
}

impl LocalRun<'_> {
    /// A read has what `hardened-git` gives its own: enough for a large repository that no cache
    /// holds yet. A write has what fetching an agent has: a worktree of a large repository takes
    /// minutes on a slow disk, and one ended on the way could never be made.
    const fn longest(self) -> Duration {
        match self {
            Self::Read => Duration::from_mins(2),
            Self::Write(_) => Duration::from_mins(20),
        }
    }

    fn purpose(self) -> Purpose {
        match self {
            Self::Read => Purpose::Ask,
            Self::Write(turn) => Purpose::change(turn),
        }
    }

    fn deadline(self) -> Duration {
        unless_stood_in(self.longest())
    }

    /// All it prints, within its time.
    fn terms(self) -> RunTerms<'static> {
        RunTerms {
            max_output: usize::MAX,
            ..RunTerms::within(self.purpose(), self.deadline())
        }
    }

    /// The code of a run ended at its deadline: only a write may have changed something.
    pub const fn timeout_code(self) -> &'static str {
        match self {
            Self::Read => "git-read-timeout",
            Self::Write(_) => "git-timeout",
        }
    }
}

/// One `git` that reaches no remote, with all it printed, ended past the time `kind` may take.
/// `Err` only when it could not run, was refused or was ended. A commit made here is one Atlas makes
/// by itself, over files an agent may have written: it runs no hook and no signing program of the
/// repository, and none without a name and an email is made (`hardened_git::as_own_run`).
pub fn run_local(cwd: &Path, kind: LocalRun<'_>, args: &[&str]) -> Result<GitOutput, String> {
    run_local_with(cwd, kind, args, None, None)
}

/// [`run_local`] that reads `stdin`. Names go in and out as bytes.
pub fn run_local_with_input(
    cwd: &Path,
    kind: LocalRun<'_>,
    args: &[&str],
    stdin: &[u8],
) -> Result<GitOutput, String> {
    run_local_with(cwd, kind, args, Some(stdin), None)
}

/// [`run_local`] with these variables in place of the ones Atlas was started with; `None` is one that
/// is not set.
pub fn run_local_with_variables(
    cwd: &Path,
    kind: LocalRun<'_>,
    args: &[&str],
    variables: &[(&str, Option<OsString>)],
) -> Result<GitOutput, String> {
    let terms = RunTerms {
        variables,
        ..kind.terms()
    };
    run_own(cwd, kind, args, terms)
}

fn run_local_with(
    cwd: &Path,
    kind: LocalRun<'_>,
    args: &[&str],
    stdin: Option<&[u8]>,
    index_file: Option<&Path>,
) -> Result<GitOutput, String> {
    let terms = RunTerms {
        stdin,
        index_file,
        ..kind.terms()
    };
    run_own(cwd, kind, args, terms)
}

/// Every local run Atlas starts for itself, whichever way its terms were given. A commit the person
/// makes does not pass here: see [`run_git_until_stopped`].
fn run_own(
    cwd: &Path,
    kind: LocalRun<'_>,
    args: &[&str],
    terms: RunTerms<'_>,
) -> Result<GitOutput, String> {
    let args = &hardened_git::as_own_run(args);
    run_in_own_group(cwd, args, terms).map_err(|failed| failed.into_code(args, kind.timeout_code()))
}

/// A local change with its failure as it was, for [`super::changed`].
pub(crate) fn run_own_change(
    turn: &Turn,
    cwd: &Path,
    args: &[&str],
) -> Result<GitOutput, GitRunError> {
    let args = &hardened_git::as_own_run(args);
    run_in_own_group(cwd, args, LocalRun::Write(turn).terms()).map_err(|FailedRun(error, _)| error)
}

/// A local question, answered in text.
pub fn run_git(cwd: &Path, args: &[&str]) -> Result<GitRun, String> {
    run_local(cwd, LocalRun::Read, args).map(GitRun::from)
}

/// A local change, in the caller's turn, as every run below that takes one.
pub fn run_git_write(turn: &Turn, cwd: &Path, args: &[&str]) -> Result<GitRun, String> {
    run_local(cwd, LocalRun::Write(turn), args).map(GitRun::from)
}

/// [`run_git_write`] that reads `stdin`, answered as `git` printed it.
pub fn run_git_write_with_input(
    turn: &Turn,
    cwd: &Path,
    args: &[&str],
    stdin: &[u8],
) -> Result<GitOutput, String> {
    run_local_with_input(cwd, LocalRun::Write(turn), args, stdin)
}

/// Generous so a slow first pull finishes; it bounds a remote that accepts the
/// connection and then never answers, since git has no timeout of its own.
const NETWORK_GIT_DEADLINE: Duration = Duration::from_secs(120);

/// What a deadline run may print on each stream before it is refused: far above any commit, pull
/// or push answer, and any report a hook prints.
const DEADLINE_RUN_MAX_OUTPUT: usize = 64 * 1024 * 1024;

/// Refuses when the repository's own config, or a submodule's, would start a program in the network
/// run `args`: one to connect, sign in, sign or move large files with, or one that a pull itself
/// could name on the way. A folder received with its `.git` would choose what runs. The person's own
/// config keeps working, and so does the one key the person chose for this repository in Atlas, where
/// nothing else is named.
pub fn refuse_named_program(cwd: &Path, args: &[&str]) -> Result<(), String> {
    let named = named_programs(cwd, args)?;
    let Some(first) = named.first() else {
        return Ok(());
    };
    match only_key(&named) {
        Some(key) if accepted_keys::accepted_in(cwd) == Some(key.command()) => {
            if key.is_there() {
                Ok(())
            } else {
                Err(coded("git-key-gone", key.as_str()))
            }
        }
        _ => Err(coded("network-local-command-config", &first.setting)),
    }
}

/// What the repository's own config, or a submodule's, would start in the network run `args`.
pub fn named_programs(cwd: &Path, args: &[&str]) -> Result<Vec<NetworkProgram>, String> {
    hardened_git::repository_network_programs(cwd, args, app_environment()).map_err(refused)
}

/// The key, where the one thing that `named` starts is `ssh` in the fixed form.
pub fn only_key(named: &[NetworkProgram]) -> Option<KeyPath> {
    let [only] = named else {
        return None;
    };
    let command = std::str::from_utf8(only.command.as_deref()?).ok()?;
    (only.setting == "core.sshCommand")
        .then(|| KeyPath::of_command(command))
        .flatten()
}

/// [`refuse_named_program`] for a merge that asks no remote: only what a commit could change on the way.
pub fn refuse_setting_changed_on_the_way(cwd: &Path) -> Result<(), String> {
    match hardened_git::setting_changed_on_the_way(cwd, app_environment()).map_err(refused)? {
        Some(setting) => Err(coded("network-local-command-config", setting)),
        None => Ok(()),
    }
}

/// Spawns so the wait has a deadline and the whole attempt is ended on expiry. Every run that
/// reaches a remote starts here, and none does past [`refuse_named_program`].
pub fn run_network_git(turn: &Turn, cwd: &Path, args: &[&str]) -> Result<GitRun, String> {
    run_network_git_bytes(cwd, Purpose::change(turn), args).map(GitRun::from)
}

/// [`run_network_git`] for a run nobody pressed: given up after `longest`, and ended as soon as `stop`
/// answers true, so that no press waits behind it.
pub fn run_network_git_until(
    turn: &Turn,
    cwd: &Path,
    args: &[&str],
    longest: Duration,
    stop: &dyn Fn() -> bool,
) -> Result<StoppableRun, String> {
    refuse_named_program(cwd, args)?;
    let began = Instant::now();
    // The group is ended at its own clock; this one is for a start or an end the system holds.
    let is_held = || began.elapsed() > longest.saturating_add(ENDING);
    let terms = RunTerms {
        network: true,
        stop: Some(&|| stop() || is_held()),
        ..RunTerms::within(Purpose::change(turn), longest)
    };
    match run_in_own_group(cwd, args, terms) {
        Ok(output) => Ok(StoppableRun::Finished(output.into())),
        Err(FailedRun(GitRunError::Stopped, _)) if !is_held() => Ok(StoppableRun::Stopped),
        Err(failed) => Err(failed.into_code(args, "git-network-timeout")),
    }
}

/// What a pull asks without a turn, each a read of Git's.
#[derive(Debug, Clone, Copy)]
pub enum NetworkQuestion {
    CatFile,
    Diff,
    /// It keeps the merge it tries as objects that nothing names.
    MergeTree,
}

/// A question that may have to fetch what a clone without all its content lacks, answered as `git`
/// printed it: a file's name is any bytes.
pub fn ask_with_network(
    cwd: &Path,
    question: NetworkQuestion,
    args: &[&str],
) -> Result<GitOutput, String> {
    let verb = match question {
        NetworkQuestion::CatFile => "cat-file",
        NetworkQuestion::Diff => "diff",
        NetworkQuestion::MergeTree => "merge-tree",
    };
    run_network_git_bytes(cwd, Purpose::Ask, &[&[verb], args].concat())
}

fn run_network_git_bytes(cwd: &Path, purpose: Purpose, args: &[&str]) -> Result<GitOutput, String> {
    refuse_named_program(cwd, args)?;
    run_with_network(cwd, purpose, args)
}

/// Runs `git merge` as the second half of a pull: past every refusal a pull itself meets, since it
/// writes the same files, and with a network, which a clone without all its content fetches from.
pub fn run_merge_half_of_pull(turn: &Turn, cwd: &Path, args: &[&str]) -> Result<GitRun, String> {
    refuse_named_program(cwd, &["pull"])?;
    run_with_network(cwd, Purpose::change(turn), args).map(GitRun::from)
}

/// Network verbs are fetch/pull, never commit, so hooks stay off (a `pull` must not run a hostile
/// `post-merge`/`post-checkout` hook just because the user clicked it); they keep transports and
/// lose only `ext::`. The `ssh` or `remote-https` git starts is ended with it.
fn run_with_network(cwd: &Path, purpose: Purpose, args: &[&str]) -> Result<GitOutput, String> {
    let terms = RunTerms {
        network: true,
        ..RunTerms::within(purpose, NETWORK_GIT_DEADLINE)
    };
    run_in_own_group(cwd, args, terms)
        .map_err(|failed| failed.into_code(args, "git-network-timeout"))
}

/// A local command that may start the person's hooks or the program they sign with (a commit) and so
/// may never return: on Unix it runs in its own process group, and on expiry the group is ended with
/// every program it started.
pub fn run_git_with_deadline(
    turn: &Turn,
    cwd: &Path,
    args: &[&str],
    deadline: Duration,
) -> Result<GitRun, String> {
    let kind = LocalRun::Write(turn);
    match run_in_own_group(cwd, args, RunTerms::within(kind.purpose(), deadline)) {
        Ok(output) => Ok(output.into()),
        Err(failed) => Err(failed.into_code(args, kind.timeout_code())),
    }
}

/// A local question that `git` reads from `stdin`, answered as it printed it.
pub fn run_git_with_input(cwd: &Path, args: &[&str], stdin: &[u8]) -> Result<GitOutput, String> {
    run_local_with_input(cwd, LocalRun::Read, args, stdin)
}

/// A local question that a page asks again and again, over one of `indexes`. A step that goes on to
/// change files by the answer asks [`run_local`].
pub fn run_repeated_question(
    cwd: &Path,
    args: &[&str],
    indexes: &PageIndexes,
) -> Result<GitOutput, String> {
    let kind = LocalRun::Read;
    let terms = RunTerms {
        indexes: Some(indexes),
        ..kind.terms()
    };
    run_own(cwd, kind, args, terms)
}

/// A local question about the index in `index_file`, as `git` spells it from `cwd`, in place of the
/// repository's own.
pub fn run_git_on_index(
    cwd: &Path,
    args: &[&str],
    index_file: &Path,
    stdin: &[u8],
) -> Result<GitOutput, String> {
    run_local_with(cwd, LocalRun::Read, args, Some(stdin), Some(index_file))
}

/// A local change made with the index in `index_file` in place of the repository's own, and with these
/// `variables`, as [`run_local_with_variables`] takes them. It may keep objects; the index of the
/// repository stays as it is.
pub fn run_git_write_on_index(
    turn: &Turn,
    cwd: &Path,
    args: &[&str],
    index_file: &Path,
    stdin: &[u8],
    variables: &[(&str, Option<OsString>)],
) -> Result<GitOutput, String> {
    let kind = LocalRun::Write(turn);
    let terms = RunTerms {
        stdin: Some(stdin),
        index_file: Some(index_file),
        variables,
        ..kind.terms()
    };
    run_own(cwd, kind, args, terms)
}

/// A change of `index_file` and of the files in `cwd`, whose Git has `held` open as its input: a lock on
/// that file lasts until both Atlas and that Git ended.
pub(crate) fn run_git_write_held(
    turn: &Turn,
    cwd: &Path,
    args: &[&str],
    index_file: &Path,
    held: &std::fs::File,
) -> Result<GitOutput, String> {
    let kind = LocalRun::Write(turn);
    let terms = RunTerms {
        held: Some(held),
        index_file: Some(index_file),
        ..kind.terms()
    };
    run_own(cwd, kind, args, terms)
}

/// How a run the person may stop ended.
#[derive(Debug)]
pub enum StoppableRun {
    Finished(GitRun),
    /// It was ended before `git` answered. What it had done by then stays done: a commit stopped in
    /// its `post-commit` hook is made, so the caller asks the repository.
    Stopped,
}

/// The one run no clock ends: a person's commit, or a merge `hardened_git::as_persons_merge` marked,
/// whose hooks and signing may take as long as they need while
/// the page says that they run and offers Stop. Once `stop` answers true, its group is ended as an
/// expired run's is and the caller has its answer within [`ENDING`], also when the system holds the
/// start or the end of `git`. One that is stopped before it began starts nothing.
pub fn run_git_until_stopped(
    turn: &Turn,
    cwd: &Path,
    args: &[&str],
    stdin: &[u8],
    stop: &dyn Fn() -> bool,
) -> Result<StoppableRun, String> {
    let kind = LocalRun::Write(turn);
    let terms = RunTerms {
        stdin: Some(stdin),
        stop: Some(stop),
        ..RunTerms::within(kind.purpose(), Duration::MAX)
    };
    match run_in_own_group(cwd, args, terms) {
        Ok(output) => Ok(StoppableRun::Finished(output.into())),
        Err(FailedRun(GitRunError::Stopped, _)) => Ok(StoppableRun::Stopped),
        Err(failed) => Err(failed.into_code(args, kind.timeout_code())),
    }
}

/// What a run gets beside its arguments, and when it is ended.
#[derive(Clone, Copy)]
struct RunTerms<'a> {
    purpose: Purpose,
    network: bool,
    stdin: Option<&'a [u8]>,
    held: Option<&'a std::fs::File>,
    index_file: Option<&'a Path>,
    /// For a question asked again and again.
    indexes: Option<&'a PageIndexes>,
    variables: &'a [(&'a str, Option<OsString>)],
    max_output: usize,
    deadline: Duration,
    /// Asked while the caller waits, for a run that a person ends.
    stop: Option<&'a dyn Fn() -> bool>,
}

impl RunTerms<'_> {
    const fn within(purpose: Purpose, deadline: Duration) -> Self {
        Self {
            purpose,
            network: false,
            stdin: None,
            held: None,
            index_file: None,
            indexes: None,
            variables: &[],
            max_output: DEADLINE_RUN_MAX_OUTPUT,
            deadline,
            stop: None,
        }
    }
}

/// Why a run gave no output, and the deadline it had.
struct FailedRun(GitRunError, Duration);

impl FailedRun {
    /// The failure as the coded string the page reads; `timeout_code` names an expired run.
    fn into_code(self, args: &[&str], timeout_code: &str) -> String {
        let label = hardened_git::subcommand_of(args).unwrap_or("command");
        match self.0 {
            GitRunError::Hardening(error) => refused(error),
            GitRunError::Spawn(error) => coded("git-not-runnable", error),
            GitRunError::TimedOut | GitRunError::Stopped => {
                let deadline = self.1.as_secs();
                coded(
                    timeout_code,
                    format!("git {label} did not finish within {deadline}s"),
                )
            }
            GitRunError::OutputTooLarge => coded(
                "git-command-failed",
                format!(
                    "git {label} printed more than {} MiB",
                    DEADLINE_RUN_MAX_OUTPUT >> 20
                ),
            ),
        }
    }
}

/// Ends the process group `git` leads, so that it takes its locks away first.
fn end_group(git: &mut std::process::Child) {
    #[cfg(unix)]
    machine_calls::signal::end_group(git, machine_calls::signal::GROUP_END_WAIT);
    #[cfg(not(unix))]
    let _ = git;
}

/// What the caller waits past a deadline for the group to be ended: more than the group
/// gets to end by itself.
const ENDING: Duration = Duration::from_secs(6);
#[cfg(unix)]
const _: () = assert!(ENDING.as_secs() > machine_calls::signal::GROUP_END_WAIT.as_secs());

/// How often a run that a person may stop is asked whether they did.
const STOP_ASKED: Duration = Duration::from_millis(20);

/// Which runs a step of a quit ends.
enum Ended {
    UnderWay,
    AndLater,
}

static BEGUN: AtomicU64 = AtomicU64::new(0);
static ENDED_UP_TO: AtomicU64 = AtomicU64::new(0);
static UNDER_WAY: AtomicUsize = AtomicUsize::new(0);

/// A run by its number, from its press until its group is gone.
struct UnderWay(u64);

impl UnderWay {
    fn begins() -> Self {
        UNDER_WAY.fetch_add(1, Ordering::SeqCst);
        Self(BEGUN.fetch_add(1, Ordering::SeqCst) + 1)
    }

    fn is_ended(&self) -> bool {
        self.0 <= ENDED_UP_TO.load(Ordering::SeqCst)
    }
}

impl Drop for UnderWay {
    fn drop(&mut self) {
        UNDER_WAY.fetch_sub(1, Ordering::SeqCst);
    }
}

/// Each step ends the process groups of the runs under way, as one that a person stopped is ended, so
/// that none goes on without Atlas, and says how long their callers need. A second step ends what
/// cleans up after the first and every later run, before it starts.
pub fn end_runs() -> impl Iterator<Item = Duration> {
    let steps = [Ended::UnderWay, Ended::AndLater].into_iter();
    steps.filter_map(|which| {
        let up_to = match which {
            Ended::UnderWay => BEGUN.load(Ordering::SeqCst),
            Ended::AndLater => u64::MAX,
        };
        ENDED_UP_TO.fetch_max(up_to, Ordering::SeqCst);
        let ended = UNDER_WAY.load(Ordering::SeqCst);
        (ended > 0).then(|| {
            log::warn!("the quit ends {ended} git run(s)");
            ENDING
        })
    })
}

fn run_in_own_group(
    cwd: &Path,
    args: &[&str],
    terms: RunTerms<'_>,
) -> Result<GitOutput, FailedRun> {
    let given_up = Arc::new(AtomicBool::new(false));
    let run = GroupRun::new(cwd, args, terms, Arc::clone(&given_up));
    let left =
        hardened_git::last_moment().map(|moment| moment.saturating_duration_since(Instant::now()));
    let longest = terms.deadline.min(left.unwrap_or(terms.deadline));
    let longest = longest.saturating_add(ENDING);
    let last_moment = run.last_moment;
    let run = move || hardened_git::ending_by(last_moment, || run.run());
    let answer = match terms.stop {
        None => answered_within(longest, &given_up, run),
        Some(stop) => answered_until(stop, &given_up, run),
    };
    answer.map_err(|error| FailedRun(error, terms.deadline))
}

/// What `run` answers on a thread of its own, never waited for past `longest`: a start or an end
/// the system holds cannot be cut short from here. Such a run is left behind and told through
/// `given_up`, so a `git` that starts after all is ended.
fn answered_within<T: Send + 'static>(
    longest: Duration,
    given_up: &AtomicBool,
    run: impl FnOnce() -> Result<T, GitRunError> + Send + 'static,
) -> Result<T, GitRunError> {
    let answered = on_its_own_thread(run)?;
    taken(answered.recv_timeout(longest)).unwrap_or_else(|| {
        given_up.store(true, Ordering::Relaxed);
        Err(GitRunError::TimedOut)
    })
}

/// [`answered_within`] for a run that ends when `stop` answers true, asked here and not on the run's
/// thread, which the system may hold.
fn answered_until<T: Send + 'static>(
    stop: &dyn Fn() -> bool,
    given_up: &AtomicBool,
    run: impl FnOnce() -> Result<T, GitRunError> + Send + 'static,
) -> Result<T, GitRunError> {
    if stop() {
        return Err(GitRunError::Stopped);
    }
    let answered = on_its_own_thread(run)?;
    loop {
        if let Some(answer) = taken(answered.recv_timeout(STOP_ASKED)) {
            return answer;
        }
        if stop() {
            given_up.store(true, Ordering::Relaxed);
            return taken(answered.recv_timeout(ENDING)).unwrap_or(Err(GitRunError::Stopped));
        }
    }
}

type Answered<T> = mpsc::Receiver<Result<T, GitRunError>>;

fn on_its_own_thread<T: Send + 'static>(
    run: impl FnOnce() -> Result<T, GitRunError> + Send + 'static,
) -> Result<Answered<T>, GitRunError> {
    let (answer, answered) = mpsc::channel();
    std::thread::Builder::new()
        .name("git-run".into())
        .spawn(move || {
            let _ = answer.send(run());
        })
        .map_err(GitRunError::Spawn)?;
    Ok(answered)
}

/// What the run answered, `None` when it has not yet.
fn taken<T>(
    answer: Result<Result<T, GitRunError>, RecvTimeoutError>,
) -> Option<Result<T, GitRunError>> {
    match answer {
        Ok(answer) => Some(answer),
        Err(RecvTimeoutError::Timeout) => None,
        Err(RecvTimeoutError::Disconnected) => Some(Err(GitRunError::Spawn(
            std::io::Error::other("the run ended without an answer"),
        ))),
    }
}

/// One run through `hardened_git::run_git` in a process group of its own, ended with the group
/// at the deadline; a process it leaves running cannot hold the answer. It owns all it
/// needs, so that the caller can leave it. On Windows the group is a job `git` is placed in before
/// its first instruction ([`TreeJob`]): a run that times out or is stopped ends the job and every
/// program in it, and any other run leaves what it started running, as the Unix group is left. A
/// job ends at once, so there a `git` that held a lock leaves it on disk.
///
/// [`TreeJob`]: machine_calls::job::TreeJob
struct GroupRun {
    under_way: UnderWay,
    cwd: PathBuf,
    args: Vec<String>,
    purpose: Purpose,
    network: bool,
    stdin: Option<Vec<u8>>,
    held: Option<std::io::Result<std::fs::File>>,
    index_file: Option<PathBuf>,
    indexes: PageIndexes,
    max_output: usize,
    deadline: Duration,
    environment: Vec<(OsString, OsString)>,
    /// Of the question the caller asks it for.
    last_moment: Option<Instant>,
    /// Nobody waits for it any more.
    given_up: Arc<AtomicBool>,
}

impl GroupRun {
    fn new(cwd: &Path, args: &[&str], terms: RunTerms<'_>, given_up: Arc<AtomicBool>) -> Self {
        let mut environment = environment_before_hardening();
        let (name, value) = untranslated(args);
        let own = [(name, Some(OsString::from(value)))];
        for (name, value) in own.iter().chain(terms.variables) {
            environment.retain(|(present, _)| present != name);
            environment.extend(value.clone().map(|value| (OsString::from(name), value)));
        }
        Self {
            under_way: UnderWay::begins(),
            cwd: cwd.to_path_buf(),
            args: args.iter().map(|arg| (*arg).to_string()).collect(),
            purpose: terms.purpose,
            network: terms.network,
            stdin: terms.stdin.map(<[u8]>::to_vec),
            held: terms.held.map(std::fs::File::try_clone),
            index_file: terms.index_file.map(Path::to_path_buf),
            indexes: terms.indexes.cloned().unwrap_or_default(),
            max_output: terms.max_output,
            deadline: terms.deadline,
            environment,
            last_moment: hardened_git::last_moment(),
            given_up,
        }
    }

    fn run(self) -> Result<GitOutput, GitRunError> {
        let under_way = self.under_way;
        let given_up = || self.given_up.load(Ordering::Relaxed) || under_way.is_ended();
        let mut invocation = hardened_git::GitInvocation::new(&self.cwd, &self.args);
        invocation.purpose = self.purpose;
        invocation.network = self.network;
        invocation.max_output = self.max_output;
        invocation.timeout = self.deadline;
        invocation.stop = Some(&given_up);
        invocation.stdin = self.stdin.as_deref();
        invocation.held = self.held.transpose().map_err(GitRunError::Spawn)?;
        invocation.index_file = self.index_file.as_deref();
        invocation.kept = self.indexes.kept();
        invocation.end_group = Some(&end_group);
        invocation.environment = Some(self.environment);
        #[cfg(windows)]
        let answer = {
            use machine_calls::job::TreeJob;
            let job = std::cell::OnceCell::new();
            let hold = |git: &std::process::Child| {
                let _ = job.set(TreeJob::hold(git)?);
                Ok(())
            };
            invocation.on_spawn = Some(hardened_git::ResumeSuspended(&hold));
            let answer = hardened_git::run_git(invocation);
            if let Some(job) = job.into_inner() {
                let ended = match &answer {
                    Err(GitRunError::TimedOut | GitRunError::Stopped) => job.end(),
                    _ => job.release(),
                };
                if let Err(error) = ended {
                    log::warn!("git's job could not be closed as asked: {error}");
                }
            }
            answer
        };
        #[cfg(not(windows))]
        let answer = hardened_git::run_git(invocation);
        answer
    }
}

/// What a local read that names files printed. Their names are bytes, each ended by a NUL.
pub fn file_names(cwd: &Path, args: &[&str]) -> Result<Vec<Vec<u8>>, String> {
    let output = run_local(cwd, LocalRun::Read, args)?;
    if !output.success() {
        let said = output.stderr_text();
        return Err(refused_by_git(said.lines().next().unwrap_or_default()));
    }
    let names = output.stdout.split(|byte| *byte == 0);
    Ok(names
        .filter(|name| !name.is_empty())
        .map(<[u8]>::to_vec)
        .collect())
}

/// How long one local Git read may run before its process group is ended.
const LOCAL_GIT_READ_DEADLINE: Duration = Duration::from_secs(10);

/// Why a local read gave no text.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LocalReadFailure {
    /// No `git` program on the path.
    Missing,
    /// `git` exists but could not be started.
    Unstartable,
    /// Git printed more than a read may hold.
    TooLarge,
    /// Git ran and refused, or its config could not be read.
    Refused,
}

impl LocalReadFailure {
    /// Git ran and refused what it was asked, or its config could not be read: it was not late.
    pub fn is_refusal(halt: &Halt<Self>) -> bool {
        matches!(halt, Halt::Refused(Self::Refused))
    }
}

/// What a local read printed, through the hardened runner (no hooks, no fsmonitor, no bare
/// repository planted in the tree, no lazy fetch or transport, no diff, textconv or signature
/// program the repository names), ended with the program it started within about six seconds of
/// `budget` being spent: ending a group takes that long when it does not end by itself. A config
/// that cannot be read refuses the read. One that did not finish reading, within limits of its own,
/// makes it late: that says nothing of the repository, whatever is left of `budget`.
pub fn local_git_read(
    cwd: &Path,
    args: &[&str],
    budget: &Budget,
) -> Result<String, Halt<LocalReadFailure>> {
    read_within(
        cwd,
        args,
        RunTerms::within(Purpose::Ask, budget.left()?),
        budget,
    )
}

/// [`local_git_read`] of a question about main. `None` where Git refused it.
pub fn answer_about_main(
    cwd: &Path,
    question: &main_line::Question<'_>,
    budget: &Budget,
) -> Result<Option<String>, Halt<LocalReadFailure>> {
    let set = question.variables.iter();
    let variables: Vec<_> = set
        .map(|(name, value)| (*name, Some(value.clone())))
        .collect();
    let terms = RunTerms {
        stdin: question.stdin,
        variables: &variables,
        ..RunTerms::within(Purpose::Ask, budget.left()?)
    };
    match read_within(cwd, question.args, terms, budget) {
        Err(halt) if LocalReadFailure::is_refusal(&halt) => Ok(None),
        answered => answered.map(Some),
    }
}

/// [`local_git_read`] for a question a page asks again and again, over one of `indexes`.
pub fn repeated_local_git_read(
    cwd: &Path,
    args: &[&str],
    indexes: &PageIndexes,
    budget: &Budget,
) -> Result<String, Halt<LocalReadFailure>> {
    let terms = RunTerms {
        indexes: Some(indexes),
        ..RunTerms::within(Purpose::Ask, budget.left()?)
    };
    read_within(cwd, args, terms, budget)
}

fn read_within(
    cwd: &Path,
    args: &[&str],
    terms: RunTerms<'_>,
    budget: &Budget,
) -> Result<String, Halt<LocalReadFailure>> {
    match run_in_own_group(cwd, args, terms).map_err(|failed| failed.0) {
        Ok(output) if output.success() => Ok(output.stdout_text()),
        Ok(_) => Err(Halt::Refused(LocalReadFailure::Refused)),
        Err(
            GitRunError::TimedOut
            | GitRunError::Stopped
            | GitRunError::Hardening(HardeningError::ConfigReadUnfinished),
        ) => Err(Halt::Late),
        Err(GitRunError::Hardening(_)) => {
            budget.left()?;
            Err(Halt::Refused(LocalReadFailure::Refused))
        }
        Err(GitRunError::Spawn(error)) if error.kind() == std::io::ErrorKind::NotFound => {
            Err(Halt::Refused(LocalReadFailure::Missing))
        }
        Err(GitRunError::Spawn(_)) => Err(Halt::Refused(LocalReadFailure::Unstartable)),
        Err(GitRunError::OutputTooLarge) => Err(Halt::Refused(LocalReadFailure::TooLarge)),
    }
}

/// [`local_git_read`] for a caller whose own answer has no deadline: this one read has
/// [`LOCAL_GIT_READ_DEADLINE`].
pub fn lone_local_git_read(cwd: &Path, args: &[&str]) -> Result<String, Halt<LocalReadFailure>> {
    local_git_read(cwd, args, &lone_read_budget())
}

pub(crate) fn lone_read_budget() -> Budget {
    Budget::of(unless_stood_in(LOCAL_GIT_READ_DEADLINE))
}

pub struct BoundedLines {
    pub success: bool,
    /// The first lines, within `max_lines` and `max_bytes`.
    pub kept: String,
    /// Lines read; a lower bound when the output passed `ceiling` bytes and Git was stopped.
    pub lines: usize,
    pub cut: bool,
}

/// A local read whose output is kept only up to `max_lines` and `max_bytes` and read at most
/// to `ceiling` bytes, so a huge diff never sits whole in memory.
pub fn run_git_read_lines_bounded(
    cwd: &Path,
    args: &[&str],
    max_lines: usize,
    max_bytes: usize,
    ceiling: usize,
) -> Result<BoundedLines, String> {
    let printed = command_output::run_up_to(
        git_command(cwd, args)?,
        LocalRun::Read.deadline(),
        ceiling as u64,
    )
    .map_err(not_captured)?;
    let mut answer = BoundedLines {
        success: printed.status.is_none_or(|status| status.success()),
        kept: String::new(),
        lines: 0,
        cut: false,
    };
    for line in printed.bytes.split_inclusive(|byte| *byte == b'\n') {
        let text = String::from_utf8_lossy(line);
        let line = text.strip_suffix('\n').unwrap_or(&text);
        let line = line.strip_suffix('\r').unwrap_or(line);
        if !answer.cut {
            if answer.lines >= max_lines || answer.kept.len() + line.len() + 1 > max_bytes {
                answer.cut = true;
            } else {
                answer.kept.push_str(line);
                answer.kept.push('\n');
            }
        }
        answer.lines += 1;
    }
    answer.cut |= printed.status.is_none();
    Ok(answer)
}

/// A local read that gives `take` what Git prints as it comes, until `take` has enough: Git is ended
/// there, and that is a success. `limit` is what the caller has left for its answer; a read's own
/// deadline without one.
pub fn run_git_while(
    cwd: &Path,
    args: &[&str],
    limit: Option<Duration>,
    take: impl FnMut(&[u8]) -> bool,
) -> Result<bool, String> {
    let limit = limit.unwrap_or_else(|| LocalRun::Read.deadline());
    let command = git_command(cwd, args)?;
    let ended = command_output::run_while(command, limit, take);
    let status = ended.map_err(not_captured)?;
    Ok(status.is_none_or(|status| status.success()))
}

fn not_captured(error: CaptureError) -> String {
    match error {
        CaptureError::TimedOut => coded(LocalRun::Read.timeout_code(), ""),
        CaptureError::Unavailable | CaptureError::TooLarge => coded("git-not-runnable", ""),
    }
}
