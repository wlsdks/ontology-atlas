//! App-owned immutable meaning-transition evidence. Callers select a vault,
//! never an archive path; artifacts become durable before a record is visible.
#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]

pub(crate) mod append;
mod confined;
mod envelope;
pub(crate) mod read;
pub(crate) mod record;

use serde::{Deserialize, Serialize};
#[cfg(unix)]
use std::fs;

const RECORD_LIMIT: usize = 1_000_000;
const ARTIFACT_LIMIT: usize = 1_000_000;

/// Without a stable vault identity no archive entry point reads or writes, and no member is made.
#[cfg(not(unix))]
const UNAVAILABLE: &str = "meaning transition archival is unavailable on this platform because stable vault identity is not implemented";

use crate::vault::GrantedVault;
const DIRECTORY: &str = ".ontology-atlas/meaning-transitions";
const ARTIFACT_DIRECTORY: &str = ".ontology-atlas/meaning-transitions/artifacts";

#[derive(Debug, Clone, Deserialize, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct MeaningTransitionRootIdentity {
    canonical_path: String,
    #[cfg(unix)]
    device: u64,
    #[cfg(unix)]
    inode: u64,
}

#[tauri::command]
pub(crate) fn observe_meaning_transition_root(
    root_path: String,
) -> Result<MeaningTransitionRootIdentity, String> {
    observed(&root_path).map(|(_, identity)| identity)
}

fn observed(root_path: &str) -> Result<(GrantedVault, MeaningTransitionRootIdentity), String> {
    let root = GrantedVault::named(root_path)?;
    if let Some(reason) = crate::vault::vault_root_rejection(&root) {
        return Err(format!("vault root is not eligible: {reason}"));
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        let metadata = fs::metadata(&root).map_err(|error| error.to_string())?;
        let identity = MeaningTransitionRootIdentity {
            canonical_path: root.to_string_lossy().into_owned(),
            device: metadata.dev(),
            inode: metadata.ino(),
        };
        Ok((root, identity))
    }
    #[cfg(not(unix))]
    {
        let _ = root;
        Err(UNAVAILABLE.into())
    }
}

fn checked_root(
    root_path: &str,
    expected: &MeaningTransitionRootIdentity,
) -> Result<GrantedVault, String> {
    let (root, identity) = observed(root_path)?;
    if &identity != expected {
        return Err("selected vault identity changed".into());
    }
    Ok(root)
}

#[cfg(test)]
mod tests;
