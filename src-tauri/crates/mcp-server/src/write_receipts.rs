//! What each write tool left on the disk, told to the program that started the server and to nobody else: a
//! line for each file, with the hashes of its text before and after. Atlas names a file for it by
//! [`FILE_VARIABLE`] where it keeps an undo of the agent's turn: a file that holds what a receipt says was
//! written by this server, whoever else saves in the folder. No answer to the agent says anything of it, and
//! without the variable nothing is written.
//!
//! A receipt proves nothing by itself: Atlas takes back only what the disk holds still. Whoever could forge
//! one is a program of the same account, which could write the note as well.

use std::path::{Path, PathBuf};
use std::sync::{Mutex, PoisonError};

use answer_format::json::to_string;
use confined_files::{
    PlanEntry, PlannedOperation, VaultRoot, VaultSidecar, segments_below, sha256_hex,
};
use serde::Serialize;

pub const FILE_VARIABLE: &str = "OATLAS_WRITE_RECEIPTS";

/// The two files beside the notes that a write tool changes outside a plan.
const BINDINGS: [(&str, &str); 2] = [
    (
        "project-sources.json",
        ".ontology-atlas/project-sources.json",
    ),
    (
        "project-meaning.json",
        ".ontology-atlas/project-meaning.json",
    ),
];
const LONGEST_BINDING: u64 = 16 * 1024 * 1024;

/// `None` is no file.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
struct Receipt {
    /// Below the vault, with `/` between its parts.
    path: String,
    before: Option<String>,
    after: Option<String>,
}

/// Those of one call. The write lock is held as long, so no other call of this server writes meanwhile.
pub(crate) struct Receipts {
    file: PathBuf,
    vault: PathBuf,
    bindings_before: [Option<String>; 2],
    of_plans: Mutex<Vec<Receipt>>,
}

fn bindings(vault: &Path) -> [Option<String>; 2] {
    let sidecar = VaultSidecar::new(vault.to_path_buf());
    BINDINGS.map(|(name, _)| {
        let stored = sidecar.read_text(name, LONGEST_BINDING).ok()??;
        Some(sha256_hex(stored.text.as_bytes()))
    })
}

impl Receipts {
    pub(crate) fn of_a_call(file: &Path, vault: &VaultRoot) -> Self {
        let vault = vault.path().to_path_buf();
        Self {
            file: file.to_path_buf(),
            bindings_before: bindings(&vault),
            vault,
            of_plans: Mutex::default(),
        }
    }

    /// What `plan` leaves once it is applied. A file outside the vault has no undo.
    pub(crate) fn of_plan(&self, plan: &[PlanEntry]) -> PlanReceipts {
        let files = plan.iter().filter_map(|entry| {
            let path = segments_below(&self.vault, entry.path.as_confined().as_path())?;
            let hash = |text: &str| sha256_hex(text.as_bytes());
            Some(Receipt {
                path: path.join("/"),
                before: entry.replaces().map(hash),
                after: match &entry.operation {
                    PlannedOperation::Write { content } => Some(hash(content)),
                    PlannedOperation::Delete => None,
                },
            })
        });
        PlanReceipts(files.collect())
    }

    pub(crate) fn landed(&self, plan: PlanReceipts) {
        let of_plans = self.of_plans.lock();
        of_plans
            .unwrap_or_else(PoisonError::into_inner)
            .extend(plan.0);
    }

    /// Before the answer. One that cannot be left costs the person a question about the file, no more.
    pub(crate) fn leave(self) {
        let mut receipts = self
            .of_plans
            .into_inner()
            .unwrap_or_else(PoisonError::into_inner);
        let after = bindings(&self.vault);
        for (((_, path), before), after) in BINDINGS.iter().zip(self.bindings_before).zip(after) {
            if before != after {
                let path = (*path).to_owned();
                receipts.push(Receipt {
                    path,
                    before,
                    after,
                });
            }
        }
        let lines: Result<Vec<String>, _> = receipts.iter().map(to_string).collect();
        let left = lines
            .map_err(std::io::Error::other)
            .and_then(|lines| append(&self.file, &lines));
        if let Err(error) = left {
            eprintln!("[ontology-atlas-mcp] no receipt of what was written: {error}");
        }
    }
}

pub(crate) struct PlanReceipts(Vec<Receipt>);

/// Whoever named the file made it: one that is not there is not made anew.
#[expect(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    reason = "it lies outside the vault, where whoever started the server named it"
)]
fn append(file: &Path, lines: &[String]) -> std::io::Result<()> {
    use std::io::Write as _;

    if lines.is_empty() {
        return Ok(());
    }
    let mut text = lines.join("\n");
    text.push('\n');
    let mut file = std::fs::OpenOptions::new().append(true).open(file)?;
    file.write_all(text.as_bytes())
}
