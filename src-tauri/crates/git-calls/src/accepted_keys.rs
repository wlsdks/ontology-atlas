//! Which repository may sign in with which key, as the person chose it in Atlas. What a page or the
//! repository says of it counts for nothing.

use std::collections::BTreeMap;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;

use confined_files::{
    StoredError, StoredRecord, read_stored, real_path, replace_stored, repository_folder,
};
use hardened_git::CheckoutFolders;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use crate::key_command::KeyPath;

const FILE: &str = "git-accepted-keys.json";
const FORMAT: u32 = 1;
const FORMAT_FIELD: &str = "format";

static KEPT_IN: OnceLock<PathBuf> = OnceLock::new();

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
struct Accepted {
    format: u32,
    /// The exact `core.sshCommand`, by the real path of what all worktrees of a repository share.
    #[serde(default)]
    repositories: BTreeMap<PathBuf, String>,
    /// What a newer Atlas added, written back as found.
    #[serde(flatten)]
    later: Map<String, Value>,
}

/// Keeps the acceptances in `folder` from here on. Without this call none is ever there.
pub fn keep_in(folder: &Path) {
    let _ = KEPT_IN.set(folder.join(FILE));
}

fn read(file: &Path) -> io::Result<StoredRecord<Accepted>> {
    read_stored(file, FORMAT_FIELD, FORMAT, |bytes| {
        serde_json::from_slice(bytes)
    })
}

/// The `core.sshCommand` accepted for the repository around `folder`, which says nothing of whether
/// `folder` may use it. A file that cannot be read accepts nothing.
pub fn accepted_in(folder: &Path) -> Option<String> {
    accepted(KEPT_IN.get()?, &repository_folder(folder))
}

/// What was accepted for the repository of `checkout`, where its settings are that repository's own.
pub(crate) fn accepted_for(checkout: &CheckoutFolders) -> Option<String> {
    checkout.are_of_one_repository().then_some(())?;
    accepted(KEPT_IN.get()?, &real_path(&checkout.common_dir).ok()?)
}

fn accepted(file: &Path, repository: &Path) -> Option<String> {
    let mut kept = read(file).ok()?.own()?.into_inner();
    kept.repositories.remove(repository)
}

/// Accepts `key` for the repository around `folder`, or takes the acceptance away.
pub fn accept(folder: &Path, key: Option<&KeyPath>) -> Result<(), StoredError> {
    let file = KEPT_IN.get();
    let file = file.ok_or_else(|| io::Error::from(io::ErrorKind::NotFound))?;
    keep(file, folder, key)
}

fn keep(file: &Path, folder: &Path, key: Option<&KeyPath>) -> Result<(), StoredError> {
    const TRIES: usize = 3;
    let repository = repository_folder(folder);
    let wanted = key.map(KeyPath::command);
    let mut left = TRIES;
    loop {
        left -= 1;
        let found = read(file)?;
        if matches!(found, StoredRecord::Absent) && wanted.is_none() {
            return Ok(());
        }
        let mut kept = found.or_first(Accepted::default)?;
        if kept.repositories.get(&repository) == wanted.as_ref() {
            return Ok(());
        }
        kept.format = FORMAT;
        match &wanted {
            Some(command) => kept
                .repositories
                .insert(repository.clone(), command.clone()),
            None => kept.repositories.remove(&repository),
        };
        let bytes = serde_json::to_vec_pretty(&*kept).map_err(io::Error::from)?;
        match replace_stored(file, &mut kept, &bytes) {
            Ok(_) => return Ok(()),
            Err(StoredError::Changed) if left > 0 => {}
            Err(error) => return Err(error),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn key(name: &str) -> KeyPath {
        KeyPath::of(&std::env::temp_dir().join(name)).unwrap()
    }

    #[test]
    fn a_repository_has_the_last_key_it_was_given_and_no_other_has_it() {
        let folder = tempfile::tempdir().unwrap();
        let file = folder.path().join(FILE);
        let (one, other) = (folder.path().join("one"), folder.path().join("other"));
        keep(&file, &one, None).unwrap();
        assert!(!file.exists());
        for name in ["first", "second"] {
            keep(&file, &one, Some(&key(name))).unwrap();
            assert_eq!(
                accepted(&file, &repository_folder(&one)),
                Some(key(name).command())
            );
        }
        assert_eq!(accepted(&file, &repository_folder(&other)), None);
        keep(&file, &one, None).unwrap();
        assert_eq!(accepted(&file, &repository_folder(&one)), None);
    }

    #[test]
    fn a_newer_file_of_accepted_keys_is_kept_as_it_is() {
        let folder = tempfile::tempdir().unwrap();
        let file = folder.path().join(FILE);
        let repository = repository_folder(folder.path());
        let newer = serde_json::json!({ "format": 2, "repositories": { repository.to_str().unwrap(): key("a").command() } });
        std::fs::write(&file, newer.to_string()).unwrap();
        assert_eq!(accepted(&file, &repository), None);
        assert!(keep(&file, folder.path(), Some(&key("b"))).is_err());
        assert!(keep(&file, folder.path(), None).is_err());
        assert_eq!(std::fs::read_to_string(&file).unwrap(), newer.to_string());
    }
}
