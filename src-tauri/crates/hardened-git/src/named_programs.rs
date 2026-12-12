//! The programs a repository's own config names.

use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::sync::{Arc, Mutex, OnceLock};

use crate::pre_read::{read_config, ConfigEntry, Environment, Place};
use crate::repository_files::{RepositoryFiles, Watched};
use crate::HardeningError;

/// What one read of the program keys may print.
pub(crate) const CONFIG_OUTPUT_LIMIT: u64 = 1024 * 1024;

/// The programs a repository's own scopes name, by the name `git` looks them up with.
#[derive(Debug, Default, Clone, PartialEq, Eq)]
pub(crate) struct NamedPrograms {
    /// Each filter, and whether it defines a process filter.
    pub(crate) filters: BTreeMap<String, bool>,
    pub(crate) merge_drivers: BTreeSet<String>,
    pub(crate) hooks: BTreeSet<String>,
    /// Keys an empty value turns into a failure to start.
    pub(crate) emptied: BTreeSet<String>,
    pub(crate) alternate_refs_command: bool,
    pub(crate) recent_objects_hook: bool,
    /// The first setting that names a program for connecting, signing in or signing.
    pub(crate) network: Option<String>,
    /// Folders the config gives to submodules' repositories (`submodule.<name>.gitdir`).
    pub(crate) module_git_dirs: BTreeSet<Vec<u8>>,
    /// Another file has a say, so the answer holds for one run only.
    includes: bool,
}

/// The config scopes the repository controls. `local` covers a name pulled in with
/// `include.path` or `includeIf`, since an included file reports the scope that included it;
/// `worktree` is `.git/config.worktree`, read only when the repository enables it, as `git` does.
/// The person's own global and system scopes are left alone, so their LFS or git-crypt filters and
/// their merge drivers keep working.
const REPOSITORY_SCOPES: [&[u8]; 2] = [b"local", b"worktree"];

/// The keys that name a program for a verb this crate's callers run, and those that say where
/// else to look. Section and last part are in lower case, as `git config` prints them.
///
/// `git` starts a remote or credential helper as `git remote-<helper>`, and an alias answers for a
/// helper that is not installed, so an alias by such a name is a program too.
///
/// The last three lines are the programs a network run connects, signs in and signs with. People
/// set them per repository, and without them their fetch or signature fails, so this crate turns
/// none of them off: [`crate::repository_network_program`] names the first one found, and the
/// app's network commands refuse to run.
const PROGRAM_KEYS: &str = "^(filter\\..*|merge\\..*\\.driver|hook\\..*|\
     alias\\.(remote|credential)-.*|\
     core\\.alternaterefscommand|gc\\.recentobjectshook|\
     include\\.path|includeif\\..*\\.path|submodule\\..*\\.gitdir|\
     core\\.(sshcommand|gitproxy)|credential\\..*helper|\
     remote\\..*\\.(vcs|uploadpack|receivepack)|\
     gpg\\.program|gpg\\..*\\.program|gpg\\.ssh\\.defaultkeycommand)$";

impl NamedPrograms {
    /// The programs the repository's own scopes name at `place`.
    pub(crate) fn read(
        place: &Place,
        environment: &Environment,
        limit: u64,
    ) -> Result<Self, HardeningError> {
        let mut programs = Self::default();
        read_config(place, environment, PROGRAM_KEYS, limit, |entry| {
            if REPOSITORY_SCOPES.contains(&entry.scope) {
                programs.add(&entry)
            } else {
                Ok(())
            }
        })?;
        Ok(programs)
    }

    fn add(&mut self, entry: &ConfigEntry<'_>) -> Result<(), HardeningError> {
        let Some(dot) = entry.key.iter().position(|byte| *byte == b'.') else {
            return Ok(());
        };
        let section = entry.key.get(..dot).unwrap_or_default();
        // These name no program to turn off, so any name they hold is fine.
        match section {
            b"include" | b"includeif" => {
                self.includes = true;
                return Ok(());
            }
            b"submodule" => {
                self.module_git_dirs.insert(entry.value.to_vec());
                return Ok(());
            }
            b"credential" | b"gpg" => {
                self.name_network_program(entry.key);
                return Ok(());
            }
            b"remote" => {
                self.name_network_program(entry.key);
                // A helper is looked up on the search path, where only the person installs, unless
                // its name holds a separator: then `git` starts that file of the working tree.
                let is_path = entry.value.iter().any(|byte| matches!(byte, b'/' | b'\\'));
                if !(entry.key.ends_with(b".vcs") && is_path) {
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
                self.merge_drivers.insert(name.to_string());
            }
            ("hook", Some((name, _))) => {
                self.hooks.insert(name.to_string());
            }
            ("alias" | "remote", _) => {
                self.emptied.insert(key.to_string());
            }
            ("core", None) if rest == "alternaterefscommand" => self.alternate_refs_command = true,
            ("core", None) => self.name_network_program(entry.key),
            ("gc", None) => self.recent_objects_hook = true,
            _ => {}
        }
        Ok(())
    }

    /// Keeps the setting as the documentation spells it. The name between its ends is left out: a
    /// credential's may hold an address with a password.
    fn name_network_program(&mut self, key: &[u8]) {
        let is = |start: &[u8], end: &[u8]| key.starts_with(start) && key.ends_with(end);
        let setting = match key {
            b"core.sshcommand" => "core.sshCommand",
            b"core.gitproxy" => "core.gitProxy",
            b"gpg.program" => "gpg.program",
            b"gpg.ssh.defaultkeycommand" => "gpg.ssh.defaultKeyCommand",
            _ if is(b"gpg.", b".program") => "gpg.<format>.program",
            _ if is(b"credential.", b"helper") => "credential.helper",
            _ if is(b"remote.", b".vcs") => "remote.<name>.vcs",
            _ if is(b"remote.", b".uploadpack") => "remote.<name>.uploadpack",
            _ => "remote.<name>.receivepack",
        };
        self.network.get_or_insert_with(|| setting.to_string());
    }

    /// Adds what `other`, the repository in `folder` inside this one, names.
    pub(crate) fn merge(&mut self, other: &Self, folder: &str) {
        for (name, has_process) in &other.filters {
            *self.filters.entry(name.clone()).or_default() |= has_process;
        }
        self.merge_drivers
            .extend(other.merge_drivers.iter().cloned());
        self.hooks.extend(other.hooks.iter().cloned());
        self.emptied.extend(other.emptied.iter().cloned());
        self.alternate_refs_command |= other.alternate_refs_command;
        self.recent_objects_hook |= other.recent_objects_hook;
        if self.network.is_none() {
            self.network = other
                .network
                .as_ref()
                .map(|setting| format!("{folder}: {setting}"));
        }
    }
}

/// What the reads of one place found, and the files it holds for.
struct Kept {
    files: Arc<RepositoryFiles>,
    programs: Option<(Watched, Arc<NamedPrograms>)>,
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
    /// The programs `place` names, from the last read when every file that decided it is as it
    /// was then. `None` where a repository inside another was expected and `git` finds none, so it
    /// does not run there.
    pub(crate) fn inside(
        place: &Place,
        environment: &Environment,
    ) -> Result<Option<Self>, HardeningError> {
        Self::at(place, environment).map(|read| read.files.is_some().then_some(read))
    }

    /// The same for the repository around a folder, or for a folder outside any.
    pub(crate) fn at(place: &Place, environment: &Environment) -> Result<Self, HardeningError> {
        let mut known = None;
        if let Some(entry) = kept().lock().ok().as_ref().and_then(|all| all.get(place)) {
            if entry.files.is_still_here() {
                if let Some((watched, programs)) = &entry.programs {
                    if watched.is_unchanged() {
                        return Ok(Self {
                            files: Some(Arc::clone(&entry.files)),
                            programs: Arc::clone(programs),
                        });
                    }
                }
                known = Some(Arc::clone(&entry.files));
            }
        }
        let files = match known {
            Some(files) => Some(files),
            None => RepositoryFiles::locate(place, environment)?.map(Arc::new),
        };
        if files.is_none() && !matches!(place, Place::Around(_)) {
            return Ok(Self {
                files,
                programs: Arc::default(),
            });
        }
        // Before the read, so a file that changes during it no longer matches its stamp.
        let watched = files
            .as_ref()
            .filter(|files| files.may_be_kept())
            .map(|files| files.config_stamps());
        let programs = Arc::new(NamedPrograms::read(
            place,
            environment,
            CONFIG_OUTPUT_LIMIT,
        )?);
        if let (Some(files), Some(watched), Ok(mut all)) = (&files, watched, kept().lock()) {
            let keep = !programs.includes && watched.is_settled();
            all.insert(
                place.clone(),
                Kept {
                    files: Arc::clone(files),
                    programs: keep.then(|| (watched, Arc::clone(&programs))),
                },
            );
        }
        Ok(Self { files, programs })
    }

    /// The files, when what they decide may be kept beyond this run.
    pub(crate) fn lasting_files(&self) -> Option<&RepositoryFiles> {
        self.files
            .as_deref()
            .filter(|files| files.may_be_kept() && !self.programs.includes)
    }
}

/// The programs the person's own config gives to names a repository claims as well.
#[derive(Debug, Default)]
pub(crate) struct PersonsPrograms {
    values: BTreeMap<String, String>,
}

impl PersonsPrograms {
    /// Read for every run: what a person's config says may hang on any of the files it includes.
    pub(crate) fn read(
        place: &Place,
        environment: &Environment,
        limit: u64,
    ) -> Result<Self, HardeningError> {
        const KEYS: &str = "^(filter\\..*\\.(clean|smudge|process)|merge\\..*\\.driver)$";
        let mut own = Self::default();
        read_config(place, environment, KEYS, limit, |entry| {
            // A claimed name is text (see `NamedPrograms::add`), so another one is of no use here.
            let Ok(key) = std::str::from_utf8(entry.key) else {
                return Ok(());
            };
            if !REPOSITORY_SCOPES.contains(&entry.scope) {
                let value = std::str::from_utf8(entry.value)
                    .map_err(|_| HardeningError::ProgramNameUnspeakable)?;
                own.values.insert(key.to_string(), value.to_string());
            }
            Ok(())
        })?;
        Ok(own)
    }

    pub(crate) fn get(&self, key: &str) -> Option<&str> {
        self.values.get(key).map(String::as_str)
    }
}
