//! The name of the code that makes a note's row, so a build whose parser changed never reads rows
//! an older build kept (`rows_cache.rs`). `build.rs` takes it over every source file of the crates
//! a row is made by and the locked dependency versions; no crate version names it, and nothing is
//! bumped by hand. Shared with `build.rs` through `#[path]`, so the test runs the same code.

// It reads this repository's own sources at build time, never a vault.
#![expect(
    clippy::disallowed_methods,
    reason = "reads the repository's sources, not a vault"
)]

use std::io;
use std::path::{Path, PathBuf};

/// The folders, below the crates folder, whose sources make a row.
pub const ROW_MAKERS: [&str; 6] = [
    "open-folder/src",
    "vault-document/src",
    "answer-format/src",
    "iso-time/src",
    "project-source/src",
    "confined-files/src",
];

/// Two FNV-1a hashes from different starts: a name, not a defence, so no hashing crate is linked.
struct Name([u64; 2]);

impl Name {
    const PRIME: u64 = 0x0000_0100_0000_01b3;

    fn new() -> Self {
        Self([0xcbf2_9ce4_8422_2325, 0x6c62_272e_07bb_0142])
    }

    fn add(&mut self, bytes: &[u8]) {
        for hash in &mut self.0 {
            for byte in bytes {
                *hash ^= u64::from(*byte);
                *hash = hash.wrapping_mul(Self::PRIME);
            }
            // A part ends where the next begins: "ab"+"c" names other code than "a"+"bc".
            *hash ^= 0xff;
            *hash = hash.wrapping_mul(Self::PRIME);
        }
    }

    fn hex(&self) -> String {
        format!("{:016x}{:016x}", self.0[0], self.0[1])
    }
}

fn files_under(folder: &Path, found: &mut Vec<PathBuf>) -> io::Result<()> {
    for entry in std::fs::read_dir(folder)? {
        let path = entry?.path();
        if path.is_dir() {
            files_under(&path, found)?;
        } else {
            found.push(path);
        }
    }
    Ok(())
}

/// The name of the row makers under `crates` with the lockfile `lock`: every file's path below
/// `crates` and its bytes, in path order, then the lockfile. O(bytes).
pub fn producer_name(crates: &Path, folders: &[&str], lock: &Path) -> io::Result<String> {
    let mut name = Name::new();
    for folder in folders {
        let mut files = Vec::new();
        files_under(&crates.join(folder), &mut files)?;
        files.sort();
        for file in files {
            let relative = file.strip_prefix(crates).unwrap_or(&file);
            name.add(relative.to_string_lossy().replace('\\', "/").as_bytes());
            name.add(&std::fs::read(&file)?);
        }
    }
    name.add(&std::fs::read(lock)?);
    Ok(name.hex())
}
