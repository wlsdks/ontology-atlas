//! The argument list of a hardened `git` run.

use std::ffi::OsString;
use std::path::Path;

use crate::HardeningError;
use crate::config_overrides::config_overrides_for;
use crate::purpose::Index;
use crate::replaced_filters::refuse_filtered_files;

/// `safe.bareRepository=explicit` refuses a bare or embedded repository committed as tracked files
/// (which would also deliver that repository's config); `core.fsmonitor=false` blocks the
/// fsmonitor hook that fires on `status` with no click.
pub(crate) const BASE_HARDENING: [&str; 4] = [
    "-c",
    "safe.bareRepository=explicit",
    "-c",
    "core.fsmonitor=false",
];

/// Every path handed to `git` is a name a vault, repository or page chose, never pathspec magic or
/// a glob. `git` refuses this beside an inherited glob, noglob or icase setting, so a run is
/// spawned with [`crate::git_env`].
pub(crate) const LITERAL_PATHSPECS: &str = "--literal-pathspecs";

/// `check-ignore` refuses every path under literal pathspecs ("pathspec magic not supported by
/// this command"), so it runs without the flag. Its caller sends each name as `./<name>`, which
/// `git` reads as a plain path: magic must start the name.
const REFUSES_LITERAL_PATHSPECS: [&str; 1] = ["check-ignore"];

/// Settings that would change an answer, or have `git` read a file for nothing.
///
/// A person's `log.follow=true` makes `git log -- <one path>` follow renames, so a file's history
/// would silently include the history of the file it was renamed from. Every read asks for the
/// history of the name it gave, whatever the person configured.
///
/// `diff.orderFile` and `mailmap.file` each name a file that `git` reads whole, however long it is,
/// and the repository's config may name any: the first on `diff`, `log`, `status` and `commit`, of
/// which the last two have no option to say no, the second on every `log`, `show` and `blame`, which
/// does not know `log.mailmap`. `mailmap.blob` names a content of the repository read the same way, and
/// an empty one names none. `git` itself reads `/dev/null` as "no order", on Windows too.
///
/// No setting keeps `git` from the `.mailmap` of the working tree where an answer asks for a mapped
/// name (`%aN`, `%aE`): such a caller looks first whether that is an ordinary file it can bound.
const READ_HARDENING: [&str; 10] = [
    "-c",
    "log.follow=false",
    "-c",
    "log.mailmap=false",
    "-c",
    "mailmap.file=/dev/null",
    "-c",
    "mailmap.blob=",
    "-c",
    "diff.orderFile=/dev/null",
];

/// Repository hooks run a repository-controlled command (`post-index-change` on `status`,
/// `post-checkout` on `restore`, `post-merge` on `pull`), so they are disabled for every run this
/// module builds except a person's commit, which must run their own pre-commit hook, and a merge a
/// caller marked as the person's own ([`as_persons_merge`]). The one run built elsewhere is the worktree a person starts work in (`crate::persons_worktree`). This setting
/// covers the hook files; a hook a config names is turned off by name (`crate::config_overrides`).
const HOOKS_HARDENING: [&str; 2] = ["-c", NO_HOOK_FILES];
const NO_HOOK_FILES: &str = "core.hooksPath=/dev/null";

/// What marks a commit Atlas makes by itself, before the verb. Without the second `git` makes a
/// missing name and email up from the account and the computer.
pub(crate) const OWN_COMMIT: [&str; 4] = ["-c", NO_HOOK_FILES, "-c", "user.useConfigOnly=true"];

/// `args` as a run Atlas makes by itself. Its commit starts no hook, whoever's config names it, and
/// no signing program the repository names, reaches no remote, and is refused by `git` where nobody
/// set a name and an email. Every other verb runs without the repository's hooks anyway.
pub fn as_own_run<'a>(args: &[&'a str]) -> Vec<&'a str> {
    let is_commit = subcommand_of(args) == Some("commit");
    let mark = OWN_COMMIT.iter().filter(|_| is_commit);
    mark.chain(args).copied().collect()
}

/// Whether `args` is a commit [`as_own_run`] marked. Only what stands before the verb says so: a
/// message is any text.
pub(crate) fn is_own_commit<S: AsRef<str>>(args: &[S]) -> bool {
    let mut before = args.iter().take(subcommand_at(args).unwrap_or_default());
    subcommand_of(args) == Some("commit") && before.any(|word| word.as_ref() == NO_HOOK_FILES)
}

/// Whether `args` is a commit without that mark: the one run that starts hooks, the repository's and
/// the person's, and a signing program whoever names it. A press alone does not make one: Atlas
/// marks a commit whose words and content are its own, though a person asked for it.
pub(crate) fn is_persons_commit<S: AsRef<str>>(args: &[S]) -> bool {
    subcommand_of(args) == Some("commit") && !is_own_commit(args)
}

/// What marks a merge the person pressed for, before the verb. `git` knows no such setting: it is
/// there so that no other merge, a pull's among them, starts what the repository names.
const PERSONS_MERGE: &str = "atlas.merge=persons";

/// `args`, a `git merge`, as the person's own: it starts the hooks and signs as their settings say,
/// as [`is_persons_commit`] does, and is refused by `git` where nobody set a name and an email. All
/// else a pull may not do, it may not either.
pub fn as_persons_merge<'a>(args: &[&'a str]) -> Vec<&'a str> {
    let mark = ["-c", PERSONS_MERGE, "-c", "user.useConfigOnly=true"];
    mark.iter().chain(args).copied().collect()
}

/// Whether `args` is a merge [`as_persons_merge`] marked.
pub(crate) fn is_persons_merge<S: AsRef<str>>(args: &[S]) -> bool {
    let mut before = args.iter().take(subcommand_at(args).unwrap_or_default());
    subcommand_of(args) == Some("merge") && before.any(|word| word.as_ref() == PERSONS_MERGE)
}

/// Whether `args` starts the hooks and the signing program a config names, whoever's it is.
pub fn starts_hooks<S: AsRef<str>>(args: &[S]) -> bool {
    is_persons_commit(args) || is_persons_merge(args)
}

/// `ext::` transports run an arbitrary command; a hostile remote URL must not reach one. A pull
/// leaves a submodule's files alone, as `git` does unless a setting says otherwise: the pull may be
/// what records the submodule, and then its config was not among those read before the run.
///
/// A pull can write a file the config is read from, so nothing starts after it that would read the
/// config again: no automatic clean-up, and no stash of unsaved edits, whose files `git` would
/// filter anew. With such edits a pull stops where it would overwrite them, as it does by default.
const NETWORK_HARDENING: [&str; 12] = [
    "-c",
    "protocol.ext.allow=never",
    "-c",
    "submodule.recurse=false",
    "-c",
    "maintenance.auto=false",
    "-c",
    "gc.auto=0",
    "-c",
    "merge.autoStash=false",
    "-c",
    "rebase.autoStash=false",
];

const DIFF_FAMILY: [&str; 3] = ["diff", "log", "show"];
/// Reads each line through the `textconv` of the file's driver too, and reads whole every file that
/// `blame.ignoreRevsFile` names; an empty value of that setting does not take back an earlier one.
const BLAME: &str = "blame";
const SIGNATURE_FAMILY: [&str; 2] = ["log", "show"];
const NETWORK_SUBCOMMANDS: [&str; 5] = ["fetch", "pull", "push", "clone", "ls-remote"];

/// What stands right before the verb, after any setting of the caller's.
///
/// `git diff` leaves out a file that was only touched and then writes the index for it, which one
/// setting turns off together. The repository's own index is never written: the lock would fail a
/// `git add` somebody makes meanwhile. An index of the run's own may be, whatever the person set, but
/// not in the two parts of a split one, of which `git` puts the second in the repository's folder.
fn index_settings(verb: Option<&str>, index: Index) -> &'static [&'static str] {
    match (index, verb) {
        (Index::OfTheRepository, Some("diff")) => &["-c", "diff.autoRefreshIndex=false"],
        (Index::OfTheRepository, _) => &[],
        (Index::OfTheRun, _) => &[
            "-c",
            "diff.autoRefreshIndex=true",
            "-c",
            "core.splitIndex=false",
        ],
        (Index::Kept(question), _) => question.settings(),
    }
}

/// The first token that is not an option: the `git` subcommand. `-c key=value` pairs are skipped.
pub fn subcommand_of<S: AsRef<str>>(args: &[S]) -> Option<&str> {
    args.get(subcommand_at(args)?).map(AsRef::as_ref)
}

/// Where [`subcommand_of`] is; the options before it are `git`'s own.
pub(crate) fn subcommand_at<S: AsRef<str>>(args: &[S]) -> Option<usize> {
    let mut skip_value = false;
    for (at, arg) in args.iter().enumerate() {
        let arg = arg.as_ref();
        if skip_value {
            skip_value = false;
            continue;
        }
        if arg == "-c" {
            skip_value = true;
            continue;
        }
        if arg.starts_with('-') {
            continue;
        }
        return Some(at);
    }
    None
}

/// `diff`, `log` and `show` honour `diff.external`, per-driver `textconv` (`blame` too) and (for
/// `log` and `show`) a signature program, all commands the repository's config supplies; each is disabled
/// right after the subcommand. `diff.submodule=diff` would show a moved submodule as a diff made
/// inside it, with that repository's own programs, so the two commits are named instead.
pub fn with_diff_family_guard<S: AsRef<str>>(args: &[S]) -> Vec<String> {
    let mut out: Vec<String> = Vec::with_capacity(args.len() + 4);
    let mut guarded = false;
    let mut skip_value = false;
    for arg in args {
        let arg = arg.as_ref();
        out.push(arg.to_string());
        if guarded {
            continue;
        }
        if skip_value {
            skip_value = false;
            continue;
        }
        if arg == "-c" {
            skip_value = true;
            continue;
        }
        if arg.starts_with('-') {
            continue;
        }
        if DIFF_FAMILY.contains(&arg) {
            out.push("--no-ext-diff".to_string());
            out.push("--no-textconv".to_string());
            out.push("--submodule=short".to_string());
        }
        if arg == BLAME {
            out.push("--no-textconv".to_string());
            out.push("--no-ignore-revs-file".to_string());
        }
        if SIGNATURE_FAMILY.contains(&arg) {
            out.push("--no-show-signature".to_string());
        }
        guarded = true;
    }
    out
}

/// The full argument list for a hardened `git` run against `cwd`. `args` is the subcommand and its
/// arguments, without a leading `-C`; `environment` is the one the run starts from, so the config
/// pre-read finds the same `git` and the same global config. Fails when the repository's config
/// cannot be read in time or cannot be read at all, and when the run would store or write a file
/// whose filter only that config names (`crate::replaced_filters`). Beside it, whether the run has
/// to say how deep each `git` is nested (`crate::environment::show_nesting`): without that, `git`
/// stops at a file it could pass over. `index` is the one the run reads.
pub(crate) fn hardened_git_argv<S: AsRef<str>>(
    cwd: &Path,
    args: &[S],
    index: Index,
    network: bool,
    environment: &[(OsString, OsString)],
) -> Result<(Vec<OsString>, bool), HardeningError> {
    let subcommand = subcommand_of(args);
    let is_network = network || subcommand.is_some_and(|name| NETWORK_SUBCOMMANDS.contains(&name));
    let mut command_line: Vec<OsString> = Vec::with_capacity(args.len() + 16);
    command_line.extend(BASE_HARDENING.iter().map(OsString::from));
    if !subcommand.is_some_and(|name| REFUSES_LITERAL_PATHSPECS.contains(&name)) {
        command_line.push(OsString::from(LITERAL_PATHSPECS));
    }
    command_line.extend(READ_HARDENING.iter().map(OsString::from));
    let overrides = config_overrides_for(cwd, args, environment)?;
    refuse_filtered_files(cwd, args, &overrides.replaced, environment)?;
    if !starts_hooks(args) {
        command_line.extend(HOOKS_HARDENING.iter().map(OsString::from));
        command_line.extend(overrides.hooks_off.iter().map(OsString::from));
    }
    // A merge writes the files a pull does, whoever began it.
    if is_network || subcommand == Some("merge") {
        command_line.extend(NETWORK_HARDENING.iter().map(OsString::from));
    }
    command_line.extend(overrides.every_verb.iter().map(OsString::from));
    command_line.push(OsString::from("-C"));
    command_line.push(
        crate::git_folder::git_folder(cwd)
            .as_os_str()
            .to_os_string(),
    );
    let mut words = with_diff_family_guard(args);
    let verb = subcommand_at(args).unwrap_or(words.len());
    let settings = index_settings(subcommand, index);
    words.splice(verb..verb, settings.iter().map(ToString::to_string));
    command_line.extend(words.into_iter().map(OsString::from));
    Ok((command_line, overrides.asks_who_looks))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn built<S: AsRef<str>>(
        cwd: &Path,
        args: &[S],
        network: bool,
    ) -> Result<Vec<OsString>, HardeningError> {
        let environment: Vec<(OsString, OsString)> = std::env::vars_os().collect();
        hardened_git_argv(cwd, args, Index::OfTheRepository, network, &environment)
            .map(|(argv, _)| argv)
    }

    fn strings(argv: &[OsString]) -> Vec<String> {
        argv.iter()
            .map(|item| item.to_string_lossy().into_owned())
            .collect()
    }

    #[test]
    fn the_subcommand_is_the_first_token_that_is_not_an_option_or_a_config_value() {
        assert_eq!(
            subcommand_of(&["-c", "core.quotepath=false", "status"]),
            Some("status")
        );
        assert_eq!(
            subcommand_of(&["--no-optional-locks", "log", "-1"]),
            Some("log")
        );
        assert_eq!(subcommand_of::<&str>(&[]), None);
        assert_eq!(subcommand_of(&["--version"]), None);
    }

    #[test]
    fn blame_loses_its_repository_supplied_program_and_file() {
        assert_eq!(
            with_diff_family_guard(&["blame", "--porcelain", "HEAD"]),
            [
                "blame",
                "--no-textconv",
                "--no-ignore-revs-file",
                "--porcelain",
                "HEAD"
            ]
        );
    }

    #[test]
    fn diff_log_and_show_lose_their_repository_supplied_programs() {
        assert_eq!(
            with_diff_family_guard(&["diff", "--cached"]),
            [
                "diff",
                "--no-ext-diff",
                "--no-textconv",
                "--submodule=short",
                "--cached"
            ]
        );
        assert_eq!(
            with_diff_family_guard(&["-c", "a=b", "log", "-1"]),
            [
                "-c",
                "a=b",
                "log",
                "--no-ext-diff",
                "--no-textconv",
                "--submodule=short",
                "--no-show-signature",
                "-1"
            ]
        );
        assert_eq!(
            with_diff_family_guard(&["show", "HEAD"]),
            [
                "show",
                "--no-ext-diff",
                "--no-textconv",
                "--submodule=short",
                "--no-show-signature",
                "HEAD"
            ]
        );
    }

    #[test]
    fn a_word_that_names_a_diff_verb_after_the_subcommand_is_left_alone() {
        assert_eq!(
            with_diff_family_guard(&["status", "--", "diff", "log"]),
            ["status", "--", "diff", "log"]
        );
        assert_eq!(
            with_diff_family_guard(&["rev-parse", "show"]),
            ["rev-parse", "show"]
        );
    }

    #[test]
    fn option_like_and_magic_paths_stay_verbatim_after_the_dash_dash_and_the_folder() {
        let hostile = [
            "--output=/tmp/planted",
            "-rf",
            ":(top)x",
            ":(attr:filter=evil)*",
            "*.md",
            "--upload-pack=touch /tmp/planted",
        ];
        let mut args = vec!["ls-files", "-z", "--"];
        args.extend(hostile);
        let cwd = std::env::temp_dir();
        let command_line = strings(&built(&cwd, &args, false).expect("argv"));
        let literal = command_line
            .iter()
            .position(|a| a == "--literal-pathspecs")
            .expect("literal");
        let folder = command_line.iter().position(|a| a == "-C").expect("-C");
        let subcommand = command_line
            .iter()
            .position(|a| a == "ls-files")
            .expect("subcommand");
        assert!(
            literal < folder && folder < subcommand,
            "global options precede the subcommand"
        );
        assert_eq!(command_line[folder + 1], cwd.to_string_lossy());
        assert_eq!(command_line[subcommand..], args);
    }

    #[test]
    fn a_folder_that_looks_like_an_option_is_one_value_of_dash_c() {
        let argv = strings(&built(Path::new("--git-dir=/etc"), &["status"], false).expect("argv"));
        let folder = argv.iter().position(|a| a == "-C").expect("-C");
        assert_eq!(argv[folder + 1], "--git-dir=/etc");
        assert_eq!(argv[folder + 2], "status");
    }

    #[test]
    fn every_verb_but_the_snapshot_commit_runs_with_hooks_off() {
        let cwd = std::env::temp_dir();
        let status = strings(&built(&cwd, &["status"], false).expect("argv"));
        assert!(status.contains(&"core.hooksPath=/dev/null".to_string()));
        let commit = strings(&built(&cwd, &["commit", "-m", "x"], false).expect("argv"));
        assert!(!commit.contains(&"core.hooksPath=/dev/null".to_string()));
        // Every worktree but the one a person starts work in, which `crate::persons_worktree` adds.
        let worktree = [
            "worktree",
            "add",
            "--no-track",
            "-b",
            "a",
            "/nowhere",
            "HEAD",
        ];
        let worktree = strings(&built(&cwd, &worktree, false).expect("argv"));
        assert!(worktree.contains(&"core.hooksPath=/dev/null".to_string()));
        // A global option before the subcommand does not make `commit` look like another verb.
        let spaced = strings(&built(&cwd, &["-c", "a=b", "commit"], false).expect("argv"));
        assert!(!spaced.contains(&"core.hooksPath=/dev/null".to_string()));
    }

    #[test]
    fn of_the_merges_only_the_persons_own_starts_hooks_and_it_has_all_else_of_a_pull() {
        let cwd = std::env::temp_dir();
        let no_hooks = NO_HOOK_FILES.to_string();
        let args = ["merge", "-m", PERSONS_MERGE, "x"];
        let persons = as_persons_merge(&args);
        let persons = strings(&built(&cwd, &persons, false).expect("argv"));
        assert!(!persons.contains(&no_hooks));
        for setting in NETWORK_HARDENING {
            assert!(persons.contains(&setting.to_string()), "{setting}");
        }
        // What a message says marks nothing, and neither does the mark before another verb.
        let status = as_persons_merge(&["status"]);
        for other in [&args[..], &["merge", "x"], &["pull", ".", "x"], &status] {
            let line = strings(&built(&cwd, other, true).expect("argv"));
            assert!(line.contains(&no_hooks), "{other:?}");
        }
    }

    #[test]
    fn only_check_ignore_runs_without_literal_pathspecs() {
        let cwd = std::env::temp_dir();
        let literal = "--literal-pathspecs".to_string();
        let ignore =
            strings(&built(&cwd, &["check-ignore", "-z", "--stdin"], false).expect("argv"));
        assert!(!ignore.contains(&literal));
        assert!(ignore.contains(&"core.hooksPath=/dev/null".to_string()));
        let status = strings(&built(&cwd, &["status"], false).expect("argv"));
        assert!(status.contains(&literal));
    }

    #[test]
    fn a_network_verb_cannot_reach_an_ext_transport() {
        let cwd = std::env::temp_dir();
        for verb in ["fetch", "pull", "push", "clone", "ls-remote"] {
            let argv = strings(&built(&cwd, &[verb], false).expect("argv"));
            assert!(
                argv.contains(&"protocol.ext.allow=never".to_string()),
                "{verb}"
            );
        }
        let status = strings(&built(&cwd, &["status"], false).expect("argv"));
        assert!(!status.contains(&"protocol.ext.allow=never".to_string()));
        let forced = strings(&built(&cwd, &["status"], true).expect("argv"));
        assert!(forced.contains(&"protocol.ext.allow=never".to_string()));
    }

    #[test]
    fn every_run_refuses_a_bare_repository_the_fsmonitor_hook_and_a_followed_rename() {
        let argv = strings(&built(&std::env::temp_dir(), &["status"], false).expect("argv"));
        assert!(argv.starts_with(&[
            "-c".to_string(),
            "safe.bareRepository=explicit".to_string(),
            "-c".to_string(),
            "core.fsmonitor=false".to_string(),
        ]));
        for setting in [
            "log.follow=false",
            "log.mailmap=false",
            "mailmap.file=/dev/null",
            "mailmap.blob=",
            "diff.orderFile=/dev/null",
        ] {
            assert!(argv.contains(&setting.to_string()), "{setting}");
        }
    }
}
