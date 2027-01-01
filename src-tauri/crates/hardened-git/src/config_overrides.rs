//! Turning off every program a repository's own config names for a run this crate starts.
//!
//! `git` runs programs a config names: a filter on add and checkout, a merge driver on a merge, a
//! hook on many verbs. The repository chooses the names and no `git` flag takes a wildcard, so its
//! config is read, and every name found is given a harmless value on the command line, which `git`
//! reads last. The keys are those of gitattributes(5), git-hook(1),
//! git-config(1) and git-lfs-config(5) (`crate::program_keys`).

use std::collections::BTreeSet;
use std::path::{Path, PathBuf};

use crate::HardeningError;
use crate::argv::{is_own_commit, subcommand_at, subcommand_of};
use crate::filter_values::{ContentUse, Guard};
use crate::late_config::setting_read_late;
use crate::named_programs::{
    CONFIG_OUTPUT_LIMIT, ClaimedNames, End, Included, LFS, NamedPrograms, NetworkProgram,
    NetworkPrograms, ReadRepository,
};
use crate::nested_repositories::{NESTED_LIMIT, Reach, programs_in_reach, reach_of};
use crate::pre_read::{
    Environment, NO_MATCHING_KEY, Place, PreRead, pre_read, read_config, read_up_to,
};
use crate::replaced_filters::ReplacedFilters;

/// The `-c` pairs that turn a repository's programs off.
#[derive(Debug, Default, PartialEq, Eq)]
pub(crate) struct ConfigOverrides {
    /// Carried by every run.
    pub(crate) every_verb: Vec<String>,
    /// Carried by every run but a person's commit and a merge marked as theirs, which run their hooks
    /// and sign as they set.
    pub(crate) hooks_off: Vec<String>,
    /// The filters that run in the person's own terminal and not here.
    pub(crate) replaced: ReplacedFilters,
    /// What stands in for one of them asks which `git` started it, so the run has to say
    /// (`crate::environment::show_nesting`).
    pub(crate) asks_who_looks: bool,
}

/// The overrides for the run `args` in `cwd`. `environment` is the one the run starts from.
pub(crate) fn config_overrides_for<S: AsRef<str>>(
    cwd: &Path,
    args: &[S],
    environment: &Environment,
) -> Result<ConfigOverrides, HardeningError> {
    let mut place = Place::of(cwd, args);
    let reach = reach_of(subcommand_of(args));
    let mut programs = programs_in_reach(place.clone(), environment, reach, NESTED_LIMIT)?;
    match OtherCheckout::of(args) {
        OtherCheckout::None => {}
        OtherCheckout::New if programs.included != Included::FilesOfThisCheckout => {}
        // Without a repository there `git` looks for no change.
        OtherCheckout::At(folder) if std::fs::symlink_metadata(folder.join(".git")).is_err() => {}
        OtherCheckout::At(folder) => {
            // What a name comes to is asked there as well: the run itself passes no file through a
            // filter, only the `git status` it starts does.
            place = Place::CheckedOut(folder);
            let reach = Reach::CheckedOut;
            let there = programs_in_reach(place.clone(), environment, reach, NESTED_LIMIT)?;
            programs.merge(&there);
        }
        OtherCheckout::New | OtherCheckout::Unknown => {
            return Err(HardeningError::ConditionalSettings);
        }
    }
    if is_own_commit(args) {
        programs
            .hooks
            .extend(hooks_of_every_scope(&place, environment)?);
    }
    if subcommand_of(args) == Some("config") {
        // It signs nothing, and its answer says how the person's own commits are made.
        programs.signer = false;
    }
    let content = ContentUse::of(cwd, args);
    let mut overrides = overrides_for(
        &place,
        &programs,
        environment,
        CONFIG_OUTPUT_LIMIT,
        &content,
    )?;
    if subcommand_of(args) == Some("merge-tree") {
        let claimed = ClaimedNames::read(&place, environment, CONFIG_OUTPUT_LIMIT)?;
        for key in claimed.persons_merge_drivers()? {
            push_pair(&mut overrides.every_verb, format!("{key}={UNTRIED_MERGE}"));
        }
    }
    Ok(overrides)
}

/// The hooks any config names for `place`, the person's own as well. Read for every such run: what a
/// person's config says may hang on any of the files it includes.
fn hooks_of_every_scope(
    place: &Place,
    environment: &Environment,
) -> Result<BTreeSet<String>, HardeningError> {
    const KEYS: &str = "^hook\\..*\\.(command|event)$";
    let mut hooks = BTreeSet::new();
    read_config(place, environment, KEYS, CONFIG_OUTPUT_LIMIT, |entry| {
        // `-c` ends the key at the first `=`, and an argument here is text.
        let key = std::str::from_utf8(entry.key)
            .ok()
            .filter(|key| !key.contains('='))
            .ok_or(HardeningError::ProgramNameUnspeakable)?;
        let name = key
            .strip_prefix("hook.")
            .and_then(|key| key.rsplit_once('.'));
        hooks.extend(name.map(|(name, _)| name.to_string()));
        Ok(())
    })?;
    Ok(hooks)
}

/// The checkout, other than the one the run starts in, where it has a `git` read the settings.
enum OtherCheckout {
    None,
    /// The one `git worktree add` makes.
    New,
    /// The one `git worktree remove` looks for changes in, unless it is forced.
    At(PathBuf),
    /// The same, where the words do not say which one it is.
    Unknown,
}

impl OtherCheckout {
    fn of<S: AsRef<str>>(args: &[S]) -> Self {
        let words = args.iter().skip(subcommand_at(args).unwrap_or(args.len()));
        let words: Vec<&str> = words.map(AsRef::as_ref).collect();
        match words.as_slice() {
            ["worktree", "list" | "lock" | "unlock" | "prune", ..]
            | ["worktree", "remove", "--force", _] => Self::None,
            // `git` takes any other name for each worktree whose path ends in it.
            ["worktree", "remove", path] if Path::new(path).is_absolute() => Self::At(path.into()),
            ["worktree", "remove", ..] => Self::Unknown,
            ["worktree", ..] => Self::New,
            _ => Self::None,
        }
    }
}

/// Refuses where a new checkout could be read under settings that nobody read for it.
pub(crate) fn refuse_unread_settings(
    cwd: &Path,
    environment: &Environment,
) -> Result<(), HardeningError> {
    config_overrides_for(cwd, &["worktree", "add"], environment).map(|_| ())
}

/// Every setting of the repository in `cwd`, or of one inside it, that would start a program in the
/// network run `args` and that this crate does not turn off: one for connecting, signing in,
/// signing or moving large files, such as `core.sshCommand`, and for a pull one through which the
/// config can change on the way (`crate::late_config`). None when only the person's own config
/// names one. The caller refuses the run, unless the person accepted the only one of each repository.
/// `environment` is the one the run would start from; `None` is this process's.
pub fn repository_network_programs<S: AsRef<str>>(
    cwd: &Path,
    args: &[S],
    environment: Option<Vec<(std::ffi::OsString, std::ffi::OsString)>>,
) -> Result<NetworkPrograms, HardeningError> {
    let environment = environment.unwrap_or_else(|| std::env::vars_os().collect());
    let place = Place::of(cwd, args);
    let read = programs_in_reach(place, &environment, Reach::Kept, NESTED_LIMIT)?;
    let has_repository_inside = read.repositories_inside > 0;
    let folders = read.folders;
    let mut named = read.network;
    if subcommand_of(args) == Some("pull") {
        let late = setting_changed_on_the_way(cwd, Some(environment))?;
        named.extend(late.map(|setting| NetworkProgram {
            setting,
            inside: None,
            command: None,
        }));
    }
    Ok(NetworkPrograms {
        named,
        folders,
        has_repository_inside,
    })
}

/// The half of [`repository_network_programs`] that a run which writes a commit's files into `cwd` meets
/// also where it asks no remote: the setting through which those files could change the config that a
/// program started after them reads.
pub fn setting_changed_on_the_way(
    cwd: &Path,
    environment: Option<Vec<(std::ffi::OsString, std::ffi::OsString)>>,
) -> Result<Option<String>, HardeningError> {
    let environment = environment.unwrap_or_else(|| std::env::vars_os().collect());
    let outer = ReadRepository::at(&Place::Around(cwd.to_path_buf()), &environment)?;
    match &outer.files {
        Some(files) => setting_read_late(cwd, files, &outer.programs, &environment),
        None => Ok(None),
    }
}

/// Whether commits in `cwd` are signed but one [`as_own_run`](crate::as_own_run) marks would not be:
/// the repository's own config names a program that signs. `environment` as for
/// [`repository_network_programs`].
pub fn own_commit_goes_unsigned(
    cwd: &Path,
    environment: Option<Vec<(std::ffi::OsString, std::ffi::OsString)>>,
) -> Result<bool, HardeningError> {
    beside_named_signer(cwd, environment, "commit.gpgSign", |answer| {
        answer.is_some_and(|read| read.output == b"true\n")
    })
}

/// Whether a `git merge` in `cwd` starts a program that the repository's own config names, to check the
/// signature of what it merges (`merge.verifySignatures`, whoever set it). An answer that did not come
/// counts as yes. `environment` as for [`repository_network_programs`].
pub fn merge_starts_named_signer(
    cwd: &Path,
    environment: Option<Vec<(std::ffi::OsString, std::ffi::OsString)>>,
) -> Result<bool, HardeningError> {
    let is_off = |read: PreRead<Vec<u8>>| read.code == NO_MATCHING_KEY || read.output == b"false\n";
    beside_named_signer(cwd, environment, "merge.verifySignatures", |answer| {
        !answer.is_some_and(is_off)
    })
}

/// What `says` makes of `setting`, a yes or no of any config; `false` where the repository's own names no
/// program that signs.
fn beside_named_signer(
    cwd: &Path,
    environment: Option<Vec<(std::ffi::OsString, std::ffi::OsString)>>,
    setting: &str,
    says: impl FnOnce(Option<PreRead<Vec<u8>>>) -> bool,
) -> Result<bool, HardeningError> {
    let environment = environment.unwrap_or_else(|| std::env::vars_os().collect());
    let place = Place::Around(cwd.to_path_buf());
    if !ReadRepository::at(&place, &environment)?.programs.signer {
        return Ok(false);
    }
    let asks = ["config", "--type=bool", "--get", setting];
    let answer = pre_read(&place, &environment, &asks, |stdout| {
        read_up_to(stdout, CONFIG_OUTPUT_LIMIT)
    })?;
    Ok(says(answer))
}

/// The overrides every verb carries in `cwd`, from this process's environment, reading the config
/// up to `limit` bytes. The limit is a parameter so a test can plant a config the read cannot hold.
#[cfg(feature = "test-hooks")]
#[doc(hidden)]
pub fn discover_config_overrides_with_limit(
    cwd: &Path,
    limit: u64,
) -> Result<Vec<String>, HardeningError> {
    let environment: Vec<_> = std::env::vars_os().collect();
    let place = Place::Around(cwd.to_path_buf());
    let programs = NamedPrograms::read(&place, &environment, limit)?;
    let content = ContentUse::Compares;
    overrides_for(
        &place,
        &programs,
        &environment,
        CONFIG_OUTPUT_LIMIT,
        &content,
    )
    .map(|overrides| overrides.every_verb)
}

/// Whether the repositories inside the one in `cwd` can be read when at most `limit` are allowed.
#[cfg(feature = "test-hooks")]
#[doc(hidden)]
pub fn read_nested_repositories_with_limit(cwd: &Path, limit: usize) -> Result<(), HardeningError> {
    let environment: Vec<_> = std::env::vars_os().collect();
    let place = Place::Around(cwd.to_path_buf());
    programs_in_reach(place, &environment, Reach::Kept, limit).map(|_| ())
}

/// A merge driver that merges as `git` does without one. No config value unnames a driver, and an
/// empty one stops the merge, so the command is `git`'s own text merge, with the marker length and
/// labels `git` hands a driver (`%L`, `%X`, `%S`, `%Y`) and the diff algorithm its merge uses. The
/// result is written over `%A`, conflict markers included.
///
/// `git merge-file` answers with the number of conflicts; 129 says this `git` is older than 2.44,
/// which had neither the option nor the labels. Any other answer from 128 up is a merge it could
/// not do, a binary file above all: `%A` still holds this side whole, so the answer is "conflict",
/// as `git`'s own merge answers there.
const TEXT_MERGE: &str = "m() { git merge-file --marker-size %L \"$@\" %A %O %B; }; \
     m --diff-algorithm histogram -L %X -L %S -L %Y; s=$?; \
     if [ $s -eq 129 ]; then m -L ours -L base -L theirs; s=$?; fi; \
     if [ $s -ge 128 ]; then s=1; fi; exit $s";

/// Stands in for the person's own merge driver where `git` only looks at a merge (`merge-tree`). A
/// driver may write the file in the folder itself (`%P`), as one for lock files does, and a look
/// would leave that edit behind. What the driver would make of the text is then not known, so the
/// file counts as written and in conflict. This side's text and a line is neither side's own, and
/// stays close enough to both that `git` still finds the file where one of them moved it.
const UNTRIED_MERGE: &str = "echo atlas >> %A; exit 1";

fn push_pair(pairs: &mut Vec<String>, pair: impl Into<String>) {
    pairs.push("-c".to_string());
    pairs.push(pair.into());
}

/// The pairs for one filter a repository names. Where the person's own config gives it a program,
/// that program is the value: their LFS still stores what it stored. An end without one passes the
/// content on as it is where the run only compares; where the run would store or write files, what
/// stands in for it stores nothing new and stops `git` (`crate::filter_values`).
fn push_filter(
    pairs: &mut Vec<String>,
    replaced: &mut ReplacedFilters,
    (name, has_process): (&String, bool),
    claimed: &ClaimedNames,
    content: &ContentUse,
) {
    let process = format!("filter.{name}.process");
    // No value takes a `process` back, and beside an empty one `git` starts no other program.
    let mut process_value = claimed
        .persons(&process)
        .or_else(|| has_process.then_some(""));
    let process_emptied = process_value.is_some_and(str::is_empty);
    let is_replaced =
        [End::Clean, End::Smudge].map(|end| claimed.is_replaced(name, end, process_emptied));
    let guard = content.guard(name).filter(|_| is_replaced != [false; 2]);
    for (end, is_replaced) in [End::Clean, End::Smudge].into_iter().zip(is_replaced) {
        let key = end.key(name);
        let mut value = claimed.persons(&key).unwrap_or("cat");
        if is_replaced {
            replaced.at(end).insert(name.clone());
            if let Some(guard) = &guard {
                value = guard.at(end);
            }
        }
        push_pair(pairs, format!("{key}={value}"));
    }
    if let (Some(guard), true) = (&guard, process_emptied) {
        process_value = Some(&guard.process);
    }
    if let Some(value) = process_value {
        push_pair(pairs, format!("{process}={value}"));
    }
    // `git` stops at a required filter that started nothing or failed, and passes the content on at
    // any other.
    if guard.is_some() || process_emptied {
        push_pair(pairs, format!("filter.{name}.required={}", guard.is_some()));
    }
}

/// The pairs that keep the person's own `git-lfs` from being asked at all: it stops at an extension
/// it cannot start, also for a file `git` only looks at.
fn push_guard(pairs: &mut Vec<String>, name: &str, guard: &Guard) {
    for end in [End::Clean, End::Smudge] {
        push_pair(pairs, format!("{}={}", end.key(name), guard.at(end)));
    }
    push_pair(pairs, format!("filter.{name}.process={}", guard.process));
    push_pair(pairs, format!("filter.{name}.required=true"));
}

/// One value serves every repository a run enters, so a name a submodule claims is overridden in
/// the outer one too.
fn overrides_for(
    place: &Place,
    programs: &NamedPrograms,
    environment: &Environment,
    limit: u64,
    content: &ContentUse,
) -> Result<ConfigOverrides, HardeningError> {
    let mut overrides = ConfigOverrides::default();
    let every_verb = &mut overrides.every_verb;
    let drivers: Vec<&String> = programs
        .merge_drivers
        .iter()
        .filter_map(|(name, only_answers)| (!only_answers).then_some(name))
        .collect();
    let claims_none =
        programs.filters.is_empty() && programs.lfs_extensions.is_empty() && drivers.is_empty();
    let claimed = if claims_none {
        ClaimedNames::default()
    } else {
        ClaimedNames::read(place, environment, limit)?
    };
    for (name, has_process) in &programs.filters {
        push_filter(
            every_verb,
            &mut overrides.replaced,
            (name, *has_process),
            &claimed,
            content,
        );
    }
    for key in &programs.lfs_extensions {
        let end = if key.ends_with(".smudge") {
            End::Smudge
        } else {
            End::Clean
        };
        // `git-lfs` writes no extension down for a command that changes nothing, and stops at one
        // that fails.
        let mut value = claimed.persons(key).unwrap_or("cat");
        if claimed.is_extension_replaced(key) {
            overrides.replaced.at(end).insert(LFS.to_string());
            if *content != ContentUse::Compares {
                value = "false";
            }
        }
        push_pair(every_verb, format!("{key}={value}"));
    }
    if !overrides.replaced.at(End::Clean).is_empty() {
        for setting in content.merge_settings() {
            push_pair(every_verb, *setting);
        }
        overrides.asks_who_looks = content.asks_who_looks();
    }
    if overrides.replaced.is_at_both_ends(LFS)
        && let Some(guard) = content.guard(LFS)
    {
        push_guard(every_verb, LFS, &guard);
    }
    for name in drivers {
        let key = format!("merge.{name}.driver");
        let value = claimed.persons(&key).unwrap_or(TEXT_MERGE);
        push_pair(every_verb, format!("{key}={value}"));
        // Two common ancestors are merged first, without a person to ask: the built-in merge then
        // keeps the older binary file, which a driver cannot know to do.
        push_pair(every_verb, format!("merge.{name}.recursive=text"));
    }
    for key in &programs.emptied {
        push_pair(every_verb, format!("{key}="));
    }
    if programs.alternate_refs_command {
        // Prints no ref, so a fetch offers fewer commits as already held and still succeeds.
        push_pair(every_verb, "core.alternateRefsCommand=:");
    }
    if programs.recent_objects_hook {
        // The hook is a list no value resets, so the clean-up that runs it does not start. The
        // person's own `git` still cleans up.
        push_pair(every_verb, "maintenance.auto=false");
    }
    for name in &programs.hooks {
        push_pair(
            &mut overrides.hooks_off,
            format!("hook.{name}.enabled=false"),
        );
    }
    if programs.signer {
        // Another program in its place could sign with a key nobody chose for this repository.
        push_pair(&mut overrides.hooks_off, "commit.gpgSign=false");
    }
    Ok(overrides)
}
