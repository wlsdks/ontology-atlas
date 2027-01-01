//! What a run with a remote may sign in with, where the repository itself says how.

use std::path::Path;

use atlas_contract::coded_error::coded;
use hardened_git::{CheckoutFolders, NetworkProgram, NetworkPrograms};

use super::{app_environment, refused};
use crate::accepted_keys;
use crate::key_command::{KeyFile, KeyPath};

const SSH_COMMAND: &str = "core.sshCommand";

/// Refuses when the repository's own config, or a submodule's, would start a program in the network
/// run `args`: one to connect, sign in, sign or move large files with, or one that a pull itself
/// could name on the way. A folder received with its `.git` would choose what runs. The person's own
/// config keeps working, and so does the one key the person chose in Atlas for the repository that
/// names it, where that one names nothing else.
pub fn refuse_named_program(cwd: &Path, args: &[&str]) -> Result<(), String> {
    accepted_sign_in(cwd, args).map(|_| ())
}

/// What a run that passed [`refuse_named_program`] is started with.
pub(super) enum SignIn {
    /// The settings say it, as they stand when Git reads them.
    AsSet,
    /// This `core.sshCommand`, whatever the repository's file says by then.
    Accepted(String),
}

impl SignIn {
    pub(super) fn before(self, args: &[&str]) -> Vec<String> {
        let accepted = match self {
            Self::AsSet => None,
            Self::Accepted(command) => Some(["-c".into(), format!("{SSH_COMMAND}={command}")]),
        };
        let args = args.iter().map(|word| (*word).to_string());
        accepted.into_iter().flatten().chain(args).collect()
    }
}

/// The accepted command is not pinned where another repository inside may get a run of its own: Git
/// hands a `-c` on to that one, where it would win over the key chosen there.
pub(super) fn accepted_sign_in(cwd: &Path, args: &[&str]) -> Result<SignIn, String> {
    let met = programs_met(cwd, args)?;
    if let Some(first) = unaccepted(&met).first() {
        return Err(coded("network-local-command-config", first.shown()));
    }
    for named in &met.named {
        let Some(key) = key_of(named) else { continue };
        match key.file() {
            KeyFile::Usable => {}
            KeyFile::Gone => return Err(coded("git-key-gone", key.as_str())),
            KeyFile::OpenToOthers => return Err(coded("git-key-open", key.as_str())),
        }
    }
    Ok(match only_key(&met.named) {
        Some(key) if !met.has_repository_inside => SignIn::Accepted(key.command()),
        _ => SignIn::AsSet,
    })
}

fn programs_met(cwd: &Path, args: &[&str]) -> Result<NetworkPrograms, String> {
    hardened_git::repository_network_programs(cwd, args, app_environment()).map_err(refused)
}

/// Without the one key of each repository that was accepted for it and stands alone there.
fn unaccepted(met: &NetworkPrograms) -> Vec<NetworkProgram> {
    let named = &met.named;
    let is_accepted = |program: &NetworkProgram| {
        let mut same = named.iter().filter(|other| other.inside == program.inside);
        let is_alone = same.next().is_some() && same.next().is_none();
        let folders = match &program.inside {
            Some(inside) => &inside.folders,
            None => &met.folders,
        };
        let accepted = folders.as_ref().and_then(accepted_keys::accepted_for);
        is_alone && accepted.is_some() && key_of(program).map(|key| key.command()) == accepted
    };
    let left = named.iter().filter(|program| !is_accepted(program));
    left.cloned().collect()
}

/// The key that can be accepted for the repository in `cwd`: the one thing it names, in settings
/// that are its own.
pub fn acceptable_key(cwd: &Path, args: &[&str]) -> Result<Option<KeyPath>, String> {
    let met = programs_met(cwd, args)?;
    let folders = met.folders.as_ref();
    let is_own = folders.is_some_and(CheckoutFolders::are_of_one_repository);
    Ok(only_key(&met.named).filter(|_| is_own))
}

/// What the repository's own config, or a submodule's, would start in the network run `args` and
/// [`refuse_named_program`] refuses.
pub fn refused_programs(cwd: &Path, args: &[&str]) -> Result<Vec<NetworkProgram>, String> {
    programs_met(cwd, args).map(|met| unaccepted(&met))
}

/// The key, where `named` is `ssh` in the fixed form.
fn key_of(named: &NetworkProgram) -> Option<KeyPath> {
    let command = std::str::from_utf8(named.command.as_deref()?).ok()?;
    (named.setting == SSH_COMMAND)
        .then(|| KeyPath::of_command(command))
        .flatten()
}

/// The key, where the one thing that the repository itself names is `ssh` in the fixed form.
fn only_key(named: &[NetworkProgram]) -> Option<KeyPath> {
    let mut own = named.iter().filter(|program| program.inside.is_none());
    match (own.next(), own.next()) {
        (Some(only), None) => key_of(only),
        _ => None,
    }
}
