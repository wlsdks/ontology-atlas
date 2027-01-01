//! The programs a repository's own config names.

use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::sync::{Arc, Mutex, OnceLock};

use crate::HardeningError;
use crate::checkout_folders::CheckoutFolders;
use crate::pre_read::{ConfigEntry, Environment, Place, read_config};
use crate::program_keys::pattern;
use crate::repository_files::{ConfigTexts, RepositoryFiles, is_surely_in_none};
use crate::text_files::{NamedTexts, named_by, setting_of};

/// What one read of the program keys may print.
pub(crate) const CONFIG_OUTPUT_LIMIT: u64 = 1024 * 1024;

/// The repository inside another one that names a program.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct InsideRepository {
    /// As a person would look for it from the outer one.
    pub shown: String,
    /// `None` where this crate cannot tell them.
    pub folders: Option<CheckoutFolders>,
}

/// A setting of a repository's own that could start a program in a run with a remote.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NetworkProgram {
    /// As the documentation spells it.
    pub setting: String,
    /// `None` for the repository the run is in.
    pub inside: Option<InsideRepository>,
    /// What it starts. `None` for a setting through which the config itself can change on the way.
    pub command: Option<Vec<u8>>,
}

impl NetworkProgram {
    /// The setting, behind `<folder>: ` for a repository inside this one.
    pub fn shown(&self) -> String {
        match &self.inside {
            Some(inside) => format!("{}: {}", inside.shown, self.setting),
            None => self.setting.clone(),
        }
    }
}

/// What a run with a remote would meet.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NetworkPrograms {
    pub named: Vec<NetworkProgram>,
    /// Those of the repository the run is in. `None` where this crate cannot tell them.
    pub folders: Option<CheckoutFolders>,
    /// Another repository inside may get a run of its own, which takes every `-c` of the outer one.
    pub has_repository_inside: bool,
}

/// The programs a repository's own scopes name, by the name `git` looks them up with.
#[derive(Debug, Default, Clone, PartialEq, Eq)]
pub(crate) struct NamedPrograms {
    /// Each filter, and whether it defines a process filter.
    pub(crate) filters: BTreeMap<String, bool>,
    /// Each merge driver, and whether it only answers "merged" (see [`only_answers_yes`]).
    pub(crate) merge_drivers: BTreeMap<String, bool>,
    pub(crate) hooks: BTreeSet<String>,
    /// Keys of the commands a `git-lfs` extension passes every file through.
    pub(crate) lfs_extensions: BTreeSet<String>,
    /// Keys an empty value turns into a failure to start.
    pub(crate) emptied: BTreeSet<String>,
    pub(crate) alternate_refs_command: bool,
    pub(crate) recent_objects_hook: bool,
    /// Whether one signs commits, as `gpg.program` does.
    pub(crate) signer: bool,
    /// Every setting that names a program for connecting, signing in, signing or moving files, also one
    /// that is there twice: people set them per repository, and without them their fetch or signature
    /// fails without a word, so this crate turns none of them off.
    /// [`crate::repository_network_programs`] names them, and the app's network commands refuse to run.
    pub(crate) network: Vec<NetworkProgram>,
    /// The folders of the repository a walk began at.
    pub(crate) folders: Option<CheckoutFolders>,
    pub(crate) repositories_inside: usize,
    /// Folders the config gives to submodules' repositories (`submodule.<name>.gitdir`).
    pub(crate) module_git_dirs: BTreeSet<Vec<u8>>,
    /// Files `git` reads whole that the config names.
    named_texts: NamedTexts,
    pub(crate) included: Included,
    answered: Answered,
}

/// How much of what was asked about the programs `git` answered.
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
enum Answered {
    #[default]
    Whole,
    /// A read came back without an answer of `git`'s, so they hold for one run only.
    InPart,
}

/// Whether the config includes other files, which then have a say as well.
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub(crate) enum Included {
    #[default]
    Nothing,
    /// It does, so an answer holds for one run only.
    Files,
    /// It does, and what another checkout of the repository includes may differ.
    FilesOfThisCheckout,
}

/// The config scopes the repository controls. `local` covers a name pulled in with
/// `include.path` or `includeIf`, since an included file reports the scope that included it;
/// `worktree` is `.git/config.worktree`, read only when the repository enables it, as `git` does.
/// The person's own global and system scopes are left alone, so their LFS or git-crypt filters and
/// their merge drivers keep working.
pub(crate) const REPOSITORY_SCOPES: [&[u8]; 2] = [b"local", b"worktree"];

/// `true` says "keep our version of this file" to a merge, a common idiom, and `:` is the shell's
/// own word for it. Neither is a program of the repository, so such a driver stays as it is.
#[must_use]
pub fn only_answers_yes(driver: &[u8]) -> bool {
    matches!(driver.trim_ascii(), b"true" | b":")
}

impl NamedPrograms {
    /// The programs the repository's own scopes name at `place`.
    pub(crate) fn read(
        place: &Place,
        environment: &Environment,
        limit: u64,
    ) -> Result<Self, HardeningError> {
        let mut programs = Self::default();
        let mut names_text: BTreeSet<&'static str> = BTreeSet::new();
        let is_answered = read_config(place, environment, &pattern(), limit, |entry| {
            if !REPOSITORY_SCOPES.contains(&entry.scope) {
                return Ok(());
            }
            if let Some(setting) = setting_of(entry.key) {
                names_text.insert(setting);
                return Ok(());
            }
            programs.add(&entry)
        })?;
        if !is_answered {
            programs.answered = Answered::InPart;
        }
        for setting in names_text {
            let text = named_by(setting, place, environment)?;
            if !text.is_sure {
                programs.answered = Answered::InPart;
            }
            if let Some(path) = text.path {
                programs.named_texts.insert(setting, path);
            }
        }
        Ok(programs)
    }

    fn add(&mut self, entry: &ConfigEntry<'_>) -> Result<(), HardeningError> {
        let Some(dot) = entry.key.iter().position(|byte| *byte == b'.') else {
            return Ok(());
        };
        let section = entry.key.get(..dot).unwrap_or_default();
        let name = entry.key.get(dot + 1..).unwrap_or_default();
        // These name no program to turn off, so any name they hold is fine.
        match section {
            b"include" | b"includeif" => {
                let found = if section == b"includeif" || entry.scope == b"worktree" {
                    Included::FilesOfThisCheckout
                } else {
                    Included::Files
                };
                self.included = self.included.max(found);
                return Ok(());
            }
            b"submodule" => {
                self.module_git_dirs.insert(entry.value.to_vec());
                return Ok(());
            }
            b"credential" | b"gpg" => {
                self.signer |= section == b"gpg";
                self.name_network_program(entry);
                return Ok(());
            }
            b"remote" => {
                self.name_network_program(entry);
                // A helper is looked up on the search path, where only the person installs, unless
                // its name holds a separator: then `git` starts that file of the working tree.
                let is_path = entry.value.iter().any(|byte| matches!(byte, b'/' | b'\\'));
                if !(entry.key.ends_with(b".vcs") && is_path) {
                    return Ok(());
                }
            }
            b"alias" if !name.starts_with(b"remote-") && !name.starts_with(b"credential-") => {
                return Ok(());
            }
            // `git-lfs` reads a key in any case.
            b"lfs" => {
                let name = name.to_ascii_lowercase();
                let is = |start: &[u8], ends: [&[u8]; 2]| {
                    name.starts_with(start) && ends.iter().any(|end| name.ends_with(end))
                };
                if name.ends_with(b"standalonetransferagent")
                    || is(b"customtransfer.", [b".path", b".args"])
                {
                    self.name_network_program(entry);
                    return Ok(());
                }
                if !is(b"extension.", [b".clean", b".smudge"]) {
                    return Ok(());
                }
            }
            _ => {}
        }
        // `-c` ends the key at the first `=`, and an argument here is text, so a key with an `=` or
        // with other bytes cannot be turned off, while `git` would still run what it names.
        let key = std::str::from_utf8(entry.key)
            .ok()
            .filter(|key| !key.contains('='))
            .ok_or(HardeningError::ProgramNameUnspeakable)?;
        let Some((section, rest)) = key.split_once('.') else {
            return Ok(());
        };
        // An empty name is a name: `[merge ""]` answers `merge=` in the attributes.
        match (section, rest.rsplit_once('.')) {
            ("filter", Some((name, last))) => {
                *self.filters.entry(name.to_string()).or_default() |= last == "process";
            }
            ("merge", Some((name, _))) => {
                // `git` takes the last value.
                let only_answers = only_answers_yes(entry.value);
                self.merge_drivers.insert(name.to_string(), only_answers);
            }
            ("hook", Some((name, _))) => {
                self.hooks.insert(name.to_string());
            }
            ("lfs", _) => {
                self.lfs_extensions.insert(key.to_string());
            }
            ("alias" | "remote", _) => {
                self.emptied.insert(key.to_string());
            }
            ("core", None) if rest == "alternaterefscommand" => self.alternate_refs_command = true,
            ("core", None) => self.name_network_program(entry),
            ("gc", None) => self.recent_objects_hook = true,
            _ => {}
        }
        Ok(())
    }

    /// Keeps the setting as the documentation spells it. The name between its ends is left out: a
    /// credential's may hold an address with a password.
    fn name_network_program(&mut self, entry: &ConfigEntry<'_>) {
        let key = entry.key;
        let is = |start: &[u8], end: &[u8]| key.starts_with(start) && key.ends_with(end);
        let setting = match key {
            b"core.sshcommand" => "core.sshCommand",
            b"core.gitproxy" => "core.gitProxy",
            b"gpg.program" => "gpg.program",
            b"gpg.ssh.defaultkeycommand" => "gpg.ssh.defaultKeyCommand",
            _ if is(b"lfs.", b".path") => "lfs.customtransfer.<name>.path",
            _ if is(b"lfs.", b".args") => "lfs.customtransfer.<name>.args",
            _ if is(b"lfs.", b"standalonetransferagent") => "lfs.standalonetransferagent",
            _ if is(b"gpg.", b".program") => "gpg.<format>.program",
            _ if is(b"credential.", b"helper") => "credential.helper",
            _ if is(b"remote.", b".vcs") => "remote.<name>.vcs",
            _ if is(b"remote.", b".uploadpack") => "remote.<name>.uploadpack",
            _ => "remote.<name>.receivepack",
        };
        self.network.push(NetworkProgram {
            setting: setting.to_string(),
            inside: None,
            command: Some(entry.value.to_vec()),
        });
    }

    pub(crate) fn include_other_files(&self) -> bool {
        self.included > Included::Nothing
    }

    /// Whether the text of the config alone decides them.
    fn may_be_kept(&self) -> bool {
        self.answered == Answered::Whole && !self.include_other_files()
    }

    /// Adds what `other`, another repository of the run, names and a run turns off. Its merge drivers stay
    /// out: no run of this crate merges inside a submodule.
    pub(crate) fn merge(&mut self, other: &Self) {
        for (name, has_process) in &other.filters {
            *self.filters.entry(name.clone()).or_default() |= has_process;
        }
        self.lfs_extensions
            .extend(other.lfs_extensions.iter().cloned());
        self.hooks.extend(other.hooks.iter().cloned());
        self.emptied.extend(other.emptied.iter().cloned());
        self.alternate_refs_command |= other.alternate_refs_command;
        self.recent_objects_hook |= other.recent_objects_hook;
    }

    /// Adds what `other`, the repository `inside` this one, names for a run with a remote.
    pub(crate) fn name_those_inside(&mut self, other: &Self, inside: &InsideRepository) {
        self.repositories_inside += 1;
        self.network
            .extend(other.network.iter().map(|named| NetworkProgram {
                inside: Some(inside.clone()),
                ..named.clone()
            }));
    }
}

/// What the reads of one place found, and the config texts it holds for.
struct Kept {
    files: Arc<RepositoryFiles>,
    programs: Option<(ConfigTexts, Arc<NamedPrograms>)>,
}

fn kept() -> &'static Mutex<HashMap<Place, Kept>> {
    static KEPT: OnceLock<Mutex<HashMap<Place, Kept>>> = OnceLock::new();
    KEPT.get_or_init(Mutex::default)
}

/// A repository this crate reads before a run.
pub(crate) struct ReadRepository {
    /// `None` outside any repository.
    pub(crate) files: Option<Arc<RepositoryFiles>>,
    pub(crate) programs: Arc<NamedPrograms>,
}

impl ReadRepository {
    pub(crate) fn checkout_folders(&self) -> Option<CheckoutFolders> {
        self.files.as_ref()?.checkout_folders()
    }

    /// The programs `place` names, from the last read when every file that decided it says what it
    /// said then. `None` where a repository inside another was expected and `git` finds none, so it
    /// does not run there.
    pub(crate) fn inside(
        place: &Place,
        environment: &Environment,
    ) -> Result<Option<Self>, HardeningError> {
        Self::at(place, environment).map(|read| read.files.is_some().then_some(read))
    }

    /// The same for the repository around a folder, or for a folder outside any. Refused when `git`
    /// would read a file there without end.
    pub(crate) fn at(place: &Place, environment: &Environment) -> Result<Self, HardeningError> {
        let read = Self::of_programs(place, environment)?;
        if let Some(files) = &read.files {
            files.refuse_unbounded_texts(place, environment, &read.programs.named_texts)?;
        }
        Ok(read)
    }

    fn of_programs(place: &Place, environment: &Environment) -> Result<Self, HardeningError> {
        let mut known = None;
        if let Some(entry) = kept().lock().ok().as_ref().and_then(|all| all.get(place))
            && entry.files.is_still_here()
        {
            known = Some((Arc::clone(&entry.files), entry.programs.clone()));
        }
        // No config is a repository's there, so none names a program.
        if let Place::Around(folder) = place
            && known.is_none()
            && is_surely_in_none(folder)
        {
            return Ok(Self {
                files: None,
                programs: Arc::default(),
            });
        }
        let (files, last) = match known {
            Some((files, last)) => (Some(files), last),
            None => (
                RepositoryFiles::locate(place, environment)?.map(Arc::new),
                None,
            ),
        };
        let Some(files) = files else {
            let is_outer = matches!(place, Place::Around(_) | Place::Named(..));
            return Ok(Self {
                files: None,
                programs: Arc::new(if is_outer {
                    NamedPrograms::read(place, environment, CONFIG_OUTPUT_LIMIT)?
                } else {
                    NamedPrograms::default()
                }),
            });
        };
        let texts = files.config_texts();
        if let (Some(now), Some((then, programs))) = (&texts, last)
            && *now == then
        {
            return Ok(Self {
                files: Some(files),
                programs,
            });
        }
        let stamps = files.config_stamps();
        let programs = Arc::new(match &texts {
            Some(texts) if texts.name_no_program() => NamedPrograms::default(),
            _ => NamedPrograms::read(place, environment, CONFIG_OUTPUT_LIMIT)?,
        });
        // A config that was written while `git` read it may have said something else to `git`.
        let is_what_git_read = files.config_stamps() == stamps && files.config_texts() == texts;
        let keep = is_what_git_read && programs.may_be_kept();
        if let Ok(mut all) = kept().lock()
            && files.may_be_kept()
        {
            all.insert(
                place.clone(),
                Kept {
                    files: Arc::clone(&files),
                    programs: texts
                        .filter(|_| keep)
                        .map(|texts| (texts, Arc::clone(&programs))),
                },
            );
        }
        Ok(Self {
            files: Some(files),
            programs,
        })
    }

    /// The files, when what they decide may be kept beyond this run.
    pub(crate) fn lasting_files(&self) -> Option<&Arc<RepositoryFiles>> {
        self.files
            .as_ref()
            .filter(|files| files.may_be_kept() && self.programs.may_be_kept())
    }
}

/// What the config gives the names a repository claims: the person's own scopes, and the
/// repository's.
#[derive(Debug, Default)]
pub(crate) struct ClaimedNames {
    person: BTreeMap<String, String>,
    repository: BTreeMap<String, String>,
    /// The person's own config names a merge driver in bytes that are no text.
    has_unspeakable_driver: bool,
}

/// The filter `git lfs install` names, whose files the extensions of `git-lfs` apply to.
pub(crate) const LFS: &str = "lfs";

/// Which end of a filter content passes through: `clean` when `git` stores a file, `smudge` when it
/// writes one.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum End {
    Clean,
    Smudge,
}

impl End {
    pub(crate) fn key(self, filter: &str) -> String {
        let end = match self {
            Self::Clean => "clean",
            Self::Smudge => "smudge",
        };
        format!("filter.{filter}.{end}")
    }
}

impl ClaimedNames {
    /// Read for every run: what a person's config says may hang on any of the files it includes.
    pub(crate) fn read(
        place: &Place,
        environment: &Environment,
        limit: u64,
    ) -> Result<Self, HardeningError> {
        const KEYS: &str = "^((filter|lfs)\\..*\\.(clean|smudge)|filter\\..*\\.(process|required)|merge\\..*\\.driver)$";
        let mut claimed = Self::default();
        read_config(place, environment, KEYS, limit, |entry| {
            let is_of_repository = REPOSITORY_SCOPES.contains(&entry.scope);
            // A claimed name is text (see `NamedPrograms::add`), so another one is of use only to
            // a run that keeps the person's own drivers off.
            let Ok(key) = std::str::from_utf8(entry.key) else {
                claimed.has_unspeakable_driver |=
                    !is_of_repository && entry.key.starts_with(b"merge.");
                return Ok(());
            };
            if is_of_repository {
                // Never handed to `git`, only compared.
                let value = String::from_utf8_lossy(entry.value).into_owned();
                claimed.repository.insert(key.to_string(), value);
            } else {
                let value = std::str::from_utf8(entry.value)
                    .map_err(|_| HardeningError::ProgramNameUnspeakable)?;
                claimed.person.insert(key.to_string(), value.to_string());
            }
            Ok(())
        })?;
        Ok(claimed)
    }

    /// The program the person's own config gives `key`.
    pub(crate) fn persons(&self, key: &str) -> Option<&str> {
        self.person.get(key).map(String::as_str)
    }

    /// The keys of the merge drivers that would start a program of the person's own. Refused when
    /// one of the names is one `git -c` cannot spell.
    pub(crate) fn persons_merge_drivers(&self) -> Result<Vec<&str>, HardeningError> {
        let answers_yes = |driver: &String| only_answers_yes(driver.as_bytes());
        let drivers = self.person.iter().filter(|(key, driver)| {
            let repositorys = self.repository.get(*key);
            key.starts_with("merge.")
                && !answers_yes(driver)
                && !repositorys.is_some_and(answers_yes)
        });
        let keys: Vec<&str> = drivers.map(|(key, _)| key.as_str()).collect();
        if self.has_unspeakable_driver || keys.iter().any(|key| key.contains('=')) {
            return Err(HardeningError::ProgramNameUnspeakable);
        }
        Ok(keys)
    }

    /// What `git` itself would use for `key`: the repository's value goes before the person's.
    fn effective(&self, key: &str) -> Option<&str> {
        self.repository
            .get(key)
            .map(String::as_str)
            .or_else(|| self.persons(key))
    }

    /// Whether content passes `end` of `filter` through a program in the person's own terminal and
    /// through none here. `process_emptied` says that this crate gives the filter an empty
    /// `process`, beside which `git` runs neither `clean` nor `smudge`.
    pub(crate) fn is_replaced(&self, filter: &str, end: End, process_emptied: bool) -> bool {
        let process = format!("filter.{filter}.process");
        let command = end.key(filter);
        // A person's `cat` stands in for no other program.
        let named =
            |value: Option<&str>| value.is_some_and(|value| !["", "cat"].contains(&value.trim()));
        let persons_runs = named(self.persons(&process))
            || (!process_emptied
                && self.persons(&process).is_none()
                && named(self.persons(&command)));
        if persons_runs {
            return false;
        }
        match (self.effective(&process), self.effective(&command)) {
            (Some(program), _) if !program.is_empty() => true,
            // With no program at all `git` passes the content on, or stops where one is required.
            (Some(_), _) | (None, None | Some("")) => self.is_required(filter),
            (None, Some(command)) => command.trim() != "cat",
        }
    }

    /// Whether the person's own `git-lfs` would pass its files through the program `key` names, an
    /// extension only the repository has.
    pub(crate) fn is_extension_replaced(&self, key: &str) -> bool {
        let runs_lfs = ["process", "clean", "smudge"]
            .iter()
            .filter_map(|end| self.persons(&format!("filter.{LFS}.{end}")))
            .any(|program| !program.is_empty());
        let program = self.effective(key).unwrap_or_default().trim();
        runs_lfs && self.persons(key).is_none() && !["", "cat"].contains(&program)
    }

    fn is_required(&self, filter: &str) -> bool {
        self.effective(&format!("filter.{filter}.required"))
            .is_some_and(|value| {
                !["false", "no", "off", "0"].contains(&value.to_ascii_lowercase().as_str())
            })
    }

    /// The filters that pass `end` through a program, whoever names it.
    pub(crate) fn filters_through_a_program(&self, end: End) -> BTreeSet<String> {
        self.person
            .keys()
            .chain(self.repository.keys())
            .filter_map(|key| Some(key.strip_prefix("filter.")?.rsplit_once('.')?.0))
            .filter(|filter| {
                let process = self.effective(&format!("filter.{filter}.process"));
                let command = self.effective(&end.key(filter));
                process
                    .or(command)
                    .is_some_and(|program| !program.is_empty() && program.trim() != "cat")
            })
            .map(str::to_string)
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::program_keys::{may_hold_one, samples};
    use std::path::Path;
    use std::time::SystemTime;

    fn git(repo: &Path, args: &[&str]) {
        let done = std::process::Command::new("git")
            .args(args)
            .current_dir(repo)
            .status();
        assert!(done.expect("git").success(), "{args:?}");
    }

    /// Goes through the table, so a key added there is held to this too: the text that names it is
    /// not passed over, `git` finds it by the pattern, and it comes to something.
    #[test]
    fn every_key_of_the_table_is_seen_in_the_text_found_by_git_and_acted_on() {
        for key in samples() {
            let folder = tempfile::tempdir().expect("folder");
            let repo = folder.path();
            git(repo, &["init", "-q"]);
            let config = repo.join(".git/config");
            let text = || std::fs::read(&config).expect("config");
            assert!(!may_hold_one(&text()), "{key}: a new repository names none");
            git(repo, &["config", &key, "some/value"]);
            assert!(may_hold_one(&text()), "{key}: passed over");
            assert!(
                may_hold_one(&text().to_ascii_uppercase()),
                "{key}: in capitals"
            );

            let environment: Vec<_> = std::env::vars_os().collect();
            let place = Place::Around(repo.to_path_buf());
            let programs = NamedPrograms::read(&place, &environment, CONFIG_OUTPUT_LIMIT);
            assert_ne!(
                programs.expect("config"),
                NamedPrograms::default(),
                "{key}: without effect"
            );
        }
    }

    /// Every tool call on a folder without a repository asked four times over that there is none.
    #[cfg(unix)]
    #[test]
    fn a_folder_surely_in_no_repository_is_read_without_a_start() {
        use std::os::unix::fs::PermissionsExt;
        let base = tempfile::tempdir().expect("folder");
        let (bin, folder) = (base.path().join("bin"), base.path().join("folder"));
        for made in [&bin, &folder] {
            std::fs::create_dir(made).expect("folder");
        }
        let program = bin.join("git");
        let started = bin.join("started");
        let text = format!("#!/bin/sh\necho >> '{}'\nexit 3\n", started.display());
        std::fs::write(&program, text).expect("program");
        let mode = std::fs::Permissions::from_mode(0o755);
        std::fs::set_permissions(&program, mode).expect("mode");
        let environment = [("PATH".into(), bin.into_os_string())];
        let read = || ReadRepository::at(&Place::Around(folder.clone()), &environment);

        let outside = read().expect("nothing to ask");
        assert!(outside.files.is_none() && *outside.programs == NamedPrograms::default());
        assert!(!started.exists(), "git was started");
        std::fs::write(folder.join(".git"), "gitdir: elsewhere\n").expect("file");
        assert!(read().is_err() && started.exists(), "only git can tell");
    }

    /// A file system may keep times as coarse as two seconds, so that a write leaves no stamp.
    #[test]
    fn a_config_is_read_again_when_its_text_changed_and_nothing_else_tells() {
        let folder = tempfile::tempdir().expect("folder");
        let repo = folder.path();
        git(repo, &["init", "-q"]);
        let config = repo.join(".git/config");
        let environment: Vec<_> = std::env::vars_os().collect();
        let place = Place::Around(repo.to_path_buf());
        let read = || {
            let read = ReadRepository::at(&place, &environment).expect("config");
            read.programs
        };
        let written = SystemTime::now();
        let filter = |name: &str| {
            std::fs::write(&config, format!("[filter \"{name}\"]\n\tclean = x\n")).expect("config");
            let config = std::fs::File::options().append(true).open(&config);
            config
                .and_then(|it| it.set_modified(written))
                .expect("time");
        };
        filter("one");
        let first = read();
        assert!(first.filters.contains_key("one"));
        assert!(
            Arc::ptr_eq(&first, &read()),
            "the same text is not asked about again"
        );
        filter("two");
        assert!(read().filters.contains_key("two"));
        std::fs::write(&config, "").expect("config");
        assert_eq!(*read(), NamedPrograms::default());
    }
}
