//! Hashes files natively, so a scan of cited sources never sends file bytes over IPC.
#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]

use std::fs;
use std::path::Path;

use sha2::{Digest, Sha256};

use crate::lower_hex::lower_hex;
use crate::vault::GrantedVault;

#[expect(
    clippy::large_stack_arrays,
    reason = "a 64 KiB read buffer fits the stack of every thread that runs it"
)]
/// 64 KiB chunks keep a 200 MB scan out of resident memory.
pub(crate) fn copy_hashing(
    input: &mut impl std::io::Read,
    output: &mut impl std::io::Write,
) -> std::io::Result<(String, u64)> {
    let mut hasher = Sha256::new();
    let mut buffer = [0_u8; 64 * 1024];
    let mut length = 0_u64;
    loop {
        let read = match input.read(&mut buffer) {
            Ok(0) => break,
            Ok(read) => read,
            Err(error) if error.kind() == std::io::ErrorKind::Interrupted => continue,
            Err(error) => return Err(error),
        };
        let chunk = buffer.get(..read).ok_or_else(|| {
            std::io::Error::other("a read returned more bytes than the buffer holds")
        })?;
        hasher.update(chunk);
        output.write_all(chunk)?;
        length += read as u64;
    }
    Ok((lower_hex(&hasher.finalize()), length))
}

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
