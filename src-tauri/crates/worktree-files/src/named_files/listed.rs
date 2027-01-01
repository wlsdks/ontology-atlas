//! The names below one folder: those Git tracks or would track, or in a folder without Git those a short
//! walk finds.

use std::collections::{BTreeSet, VecDeque};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use actor_kit::{Earlier, Source};
use atlas_contract::Why;
use confined_files::{composed_name, folded_name, is_credential_name, is_hidden_name};
use git_calls::runner::{Refusal, git_command};
use machine_calls::command_output;

use crate::file_pulse::counts::SKIPPED_FOLDERS;

/// Git is ended after so long, and nothing is listed.
pub(super) const GIT_LISTS_WITHIN: Duration = Duration::from_secs(4);
/// Some 500,000 names. Of more, those that Git printed first are listed.
const BYTES_READ: u64 = 32 * 1024 * 1024;
/// A walk ends after so long, or so many entries, with what it found.
const WALKS_FOR: Duration = Duration::from_secs(2);
const ENTRIES_WALKED: usize = 100_000;
/// Beside `.env…` and what `is_credential_name` knows. Folded.
const KEEPS_SECRETS: [&str; 15] = [
    ".aws",
    ".docker",
    ".git-credentials",
    ".gnupg",
    ".htpasswd",
    ".kube",
    ".netrc",
    ".npmrc",
    ".pgpass",
    ".pypirc",
    ".ssh",
    ".yarnrc.yml",
    "_netrc",
    "kubeconfig",
    ".git",
];

/// Password stores, private keys, and what Terraform keeps secrets in.
const SECRET_ENDINGS: [&str; 7] = [
    ".gpg",
    ".kdbx",
    ".p8",
    ".ppk",
    ".tfstate",
    ".tfvars",
    ".tfvars.json",
];

/// The one reader of the names below a folder.
pub(super) struct NamesBelow(pub(super) PathBuf);

impl Source for NamesBelow {
    type Reading = Vec<String>;
    type Needs = ();

    fn needs(&mut self) -> impl Future<Output = Result<(), Why>> + Send {
        std::future::ready(Ok(()))
    }

    fn read(&mut self, (): (), _: Option<Earlier<'_, Vec<String>>>) -> Result<Vec<String>, Why> {
        listed(&self.0)
    }
}

/// Each name once and in order, with every folder on the way to one.
pub(super) fn listed(folder: &Path) -> Result<Vec<String>, Why> {
    Ok(with_their_folders(names_in(folder)?))
}

fn names_in(folder: &Path) -> Result<Vec<String>, Why> {
    if Refusal::of(folder.ancestors()) == Refusal::NotRepository {
        let until = Instant::now() + WALKS_FOR;
        return Ok(walked(folder, ENTRIES_WALKED, || Instant::now() < until));
    }
    let kinds = [
        "ls-files",
        "-z",
        "--cached",
        "--others",
        "--exclude-standard",
    ];
    let printed = git_command(folder, &kinds)
        .ok()
        .and_then(|command| command_output::run_up_to(command, GIT_LISTS_WITHIN, BYTES_READ).ok())
        .filter(|printed| printed.status.is_none_or(|status| status.success()));
    let Some(printed) = printed else {
        return Err(Why::Failed);
    };
    // What stands behind the last NUL was cut off.
    let whole = printed
        .bytes
        .iter()
        .rposition(|byte| *byte == 0)
        .unwrap_or(0);
    let names = printed
        .bytes
        .get(..whole)
        .unwrap_or_default()
        .split(|byte| *byte == 0);
    Ok(names
        .filter_map(|name| std::str::from_utf8(name).ok())
        .map(str::to_owned)
        .collect())
}

/// The nearest first. No link is followed, and a folder whose list is in the cloud is not asked for it.
pub(super) fn walked(
    folder: &Path,
    entries: usize,
    mut has_time: impl FnMut() -> bool,
) -> Vec<String> {
    let mut names = Vec::new();
    let mut waiting = VecDeque::from([String::new()]);
    let mut left = entries;
    while let Some(within) = waiting.pop_front() {
        let Ok(listed) = fs::read_dir(folder.join(&within)) else {
            continue;
        };
        for entry in listed.flatten() {
            if left == 0 || !has_time() {
                return names;
            }
            left -= 1;
            let (name, metadata) = (entry.file_name(), entry.metadata());
            let (Some(name), Ok(metadata)) = (name.to_str(), metadata) else {
                continue;
            };
            if is_hidden_name(name) {
                continue;
            }
            if !metadata.is_dir() {
                names.push(format!("{within}{name}"));
            } else if !SKIPPED_FOLDERS.contains(&name)
                && !confined_files::is_only_in_the_cloud(&metadata)
            {
                waiting.push_back(format!("{within}{name}/"));
            }
        }
    }
    names
}

fn keeps_a_secret(name: &str) -> bool {
    let folded = folded_name(name);
    folded.starts_with(".env")
        || KEEPS_SECRETS.contains(&folded.as_str())
        || is_service_account_key(&folded)
        || ["id_dsa", "id_ecdsa", "id_ed25519", "id_rsa"]
            .iter()
            .any(|start| folded.starts_with(start))
        || folded.contains(".tfstate.")
        || SECRET_ENDINGS.iter().any(|end| folded.ends_with(end))
        || is_credential_name(name)
}

/// Code may be called so too, and a key is always JSON.
fn is_service_account_key(folded: &str) -> bool {
    folded.ends_with(".json")
        && ["serviceaccount", "service-account", "service_account"]
            .iter()
            .any(|name| folded.contains(name))
}

/// A quote would end the name where a program reads it, and a break would end its line.
fn can_be_written(name: &str) -> bool {
    !name.contains(|one: char| one == '"' || one.is_control())
}

fn with_their_folders(names: Vec<String>) -> Vec<String> {
    let mut all = BTreeSet::new();
    for name in names {
        if !can_be_written(&name) || name.split('/').any(keeps_a_secret) {
            continue;
        }
        // The Mac finds a file by either form of its letters, and the programs draw the composed one.
        let name = if cfg!(target_os = "macos") {
            composed_name(&name).into_owned()
        } else {
            name
        };
        for (at, _) in name.rmatch_indices('/') {
            // What is there already came with the folders above it.
            if !all.insert(name[..=at].to_owned()) {
                break;
            }
        }
        all.insert(name);
    }
    all.into_iter().collect()
}
