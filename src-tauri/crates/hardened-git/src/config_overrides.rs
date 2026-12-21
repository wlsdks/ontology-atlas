//! Turning off every program a repository's own config names for a run this crate starts.
//!
//! `git` runs programs a config names: a filter on add and checkout, a merge driver on a merge, a
//! hook on many verbs. The repository chooses the names and no `git` flag takes a wildcard, so its
//! config is read, and every name found is given a harmless value on the command line, which `git`
//! reads last. The keys are those of gitattributes(5), git-hook(1),
//! git-config(1) and git-lfs-config(5) (`crate::program_keys`).

use std::path::Path;

use crate::HardeningError;
use crate::argv::subcommand_of;
use crate::late_config::setting_read_late;
use crate::named_programs::{CONFIG_OUTPUT_LIMIT, NamedPrograms, PersonsPrograms, ReadRepository};
use crate::nested_repositories::{NESTED_LIMIT, Reach, programs_in_reach, reach_of};
use crate::pre_read::{Environment, Place};

/// The `-c` pairs that turn a repository's programs off.
#[derive(Debug, Default, PartialEq, Eq)]
pub(crate) struct ConfigOverrides {
    /// Carried by every run.
    pub(crate) every_verb: Vec<String>,
    /// Carried by every run but the snapshot commit, which runs the person's hooks.
    pub(crate) hooks_off: Vec<String>,
}

/// The overrides for a run of `subcommand` in `cwd`. `environment` is the one the run starts from.
pub(crate) fn config_overrides_for(
    cwd: &Path,
    subcommand: Option<&str>,
    environment: &Environment,
) -> Result<ConfigOverrides, HardeningError> {
    let programs = programs_in_reach(cwd, environment, reach_of(subcommand), NESTED_LIMIT)?;
    overrides_for(cwd, &programs, environment, CONFIG_OUTPUT_LIMIT)
}

/// The setting of the repository in `cwd`, or of one inside it, that would start a program in the
/// network run `args` and that this crate does not turn off: one for connecting, signing in,
/// signing or moving large files, such as `core.sshCommand`, and for a pull one through which the
/// config can change on the way (`crate::late_config`). `None` when only the person's own config
/// names one. The caller refuses the run. `environment` is the one the run would start from; `None`
/// is this process's.
pub fn repository_network_program<S: AsRef<str>>(
    cwd: &Path,
    args: &[S],
    environment: Option<Vec<(std::ffi::OsString, std::ffi::OsString)>>,
) -> Result<Option<String>, HardeningError> {
    let environment = environment.unwrap_or_else(|| std::env::vars_os().collect());
    let programs = programs_in_reach(cwd, &environment, Reach::Kept, NESTED_LIMIT)?;
    if programs.network.is_some() || subcommand_of(args) != Some("pull") {
        return Ok(programs.network);
    }
    let outer = ReadRepository::at(&Place::Around(cwd.to_path_buf()), &environment)?;
    match &outer.files {
        Some(files) => setting_read_late(cwd, files, &outer.programs, &environment),
        None => Ok(None),
    }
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
    overrides_for(cwd, &programs, &environment, CONFIG_OUTPUT_LIMIT)
        .map(|overrides| overrides.every_verb)
}

/// Whether the repositories inside the one in `cwd` can be read when at most `limit` are allowed.
#[cfg(feature = "test-hooks")]
#[doc(hidden)]
pub fn read_nested_repositories_with_limit(cwd: &Path, limit: usize) -> Result<(), HardeningError> {
    let environment: Vec<_> = std::env::vars_os().collect();
    programs_in_reach(cwd, &environment, Reach::Kept, limit).map(|_| ())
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

fn push_pair(pairs: &mut Vec<String>, pair: impl Into<String>) {
    pairs.push("-c".to_string());
    pairs.push(pair.into());
}

/// One value serves every repository a run enters, so a name a submodule claims is overridden in
/// the outer one too. Where the person's own config gives the name a program, that program is the
/// value: their LFS still stores what it stored.
fn overrides_for(
    cwd: &Path,
    programs: &NamedPrograms,
    environment: &Environment,
    limit: u64,
) -> Result<ConfigOverrides, HardeningError> {
    let mut overrides = ConfigOverrides::default();
    let every_verb = &mut overrides.every_verb;
    let replaced: Vec<&String> = programs
        .merge_drivers
        .iter()
        .filter_map(|(name, only_answers)| (!only_answers).then_some(name))
        .collect();
    let claims_none =
        programs.filters.is_empty() && programs.lfs_extensions.is_empty() && replaced.is_empty();
    let own = if claims_none {
        PersonsPrograms::default()
    } else {
        PersonsPrograms::read(&Place::Around(cwd.to_path_buf()), environment, limit)?
    };
    for (name, has_process) in &programs.filters {
        // Identity clean and smudge satisfy even a required filter (git-crypt).
        for part in ["clean", "smudge"] {
            let key = format!("filter.{name}.{part}");
            let value = own.get(&key).unwrap_or("cat");
            push_pair(every_verb, format!("{key}={value}"));
        }
        // Empty the process filter only when one is defined, so `git` falls back to the clean and
        // smudge above; an empty `process=` on a clean-only filter breaks a required one.
        let key = format!("filter.{name}.process");
        if let Some(value) = own.get(&key).or_else(|| has_process.then_some("")) {
            push_pair(every_verb, format!("{key}={value}"));
        }
    }
    for key in &programs.lfs_extensions {
        // `git-lfs` writes no extension down for a command that changes nothing.
        push_pair(
            every_verb,
            format!("{key}={}", own.get(key).unwrap_or("cat")),
        );
    }
    for name in replaced {
        let key = format!("merge.{name}.driver");
        let value = own.get(&key).unwrap_or(TEXT_MERGE);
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
    Ok(overrides)
}
