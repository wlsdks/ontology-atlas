//! Hashes files natively, so a scan of cited sources never sends file bytes over IPC.
#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]

use std::fs;
use std::path::Path;

use ::confined_files::copy_hashing;

use crate::vault::GrantedVault;

fn hash_file(mut file: fs::File) -> Result<String, String> {
    copy_hashing(&mut file, &mut std::io::sink())
        .map(|(hash, _)| hash)
        .map_err(|err| err.to_string())
}

pub(crate) fn hash_path(path: &Path) -> Result<String, String> {
    hash_file(fs::File::open(path).map_err(|err| err.to_string())?)
}

/// The most files one call hashes: every byte of each is read before it answers.
pub(crate) const FILES_PER_HASH_CALL_MAX: usize = 256;
/// A call named more than [`FILES_PER_HASH_CALL_MAX`] files.
const TOO_MANY_FILES: &str = "too-many-files";

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultFileHash {
    pub relative_path: String,
    /// `None` when unreadable or when two files have the name, so an unreadable source never reads as compiled.
    pub sha256: Option<String>,
}

#[tauri::command(async)]
pub fn hash_vault_files(
    root_path: String,
    relative_paths: Vec<String>,
) -> Result<Vec<VaultFileHash>, String> {
    crate::blocking::in_place(|| {
        if relative_paths.len() > FILES_PER_HASH_CALL_MAX {
            return Err(TOO_MANY_FILES.into());
        }
        // A folder that cannot be opened makes each of its files unreadable, as below.
        let names = GrantedVault::named(&root_path).and_then(|vault| vault.names());
        let mut hashes = Vec::with_capacity(relative_paths.len());
        for relative_path in relative_paths {
            let sha256 = names
                .as_ref()
                .map_err(Clone::clone)
                .and_then(|names| {
                    GrantedVault::named(&root_path)?.open_file_among(names, &relative_path)
                })
                .and_then(hash_file)
                .ok();
            hashes.push(VaultFileHash {
                relative_path,
                sha256,
            });
        }
        Ok(hashes)
    })
}

#[cfg(test)]
mod tests;
