//! What each write tool left on the disk, told to the program that started the server and to nobody else: a
//! line for each file, with the hashes of its text before and after, and one as the call is done. Atlas names a file for it by
//! [`FILE_VARIABLE`] where it keeps an undo of the agent's turn: a file that holds what a receipt says was
//! written by this server, whoever else saves in the folder. No answer to the agent says anything of it, and
//! without the variable nothing is written.
//!
//! A receipt proves nothing by itself: Atlas takes back only what the disk holds still. Whoever could forge
//! one is a program of the same account, which could write the note as well.

use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, PoisonError};

use answer_format::json::to_string;
use confined_files::{
    PlanEntry, PlannedOperation, Rewritten, StoodThere, VaultRoot, segments_below, sha256_hex,
};
use serde::Serialize;

pub const FILE_VARIABLE: &str = "OATLAS_WRITE_RECEIPTS";

/// Beside the notes, and changed outside a plan.
#[derive(Debug, Clone, Copy)]
pub(crate) enum BindingFile {
    Sources,
    Meaning,
}

impl BindingFile {
    const fn path(self) -> &'static str {
        match self {
            Self::Sources => ".ontology-atlas/project-sources.json",
            Self::Meaning => ".ontology-atlas/project-meaning.json",
        }
    }
}

/// Whether Atlas can tell from the receipts of a call all that it wrote.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum EachWrite {
    HasAReceipt,
    MayLackOne,
}

/// `None` is no file.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
struct Receipt {
    /// Below the vault, with `/` between its parts.
    path: String,
    before: Option<String>,
    after: Option<String>,
}

/// Those of one call.
pub(crate) struct Receipts {
    file: PathBuf,
    vault: PathBuf,
    left: Mutex<Left>,
}

struct Left {
    receipts: Vec<Receipt>,
    each_write: EachWrite,
}

fn hash_of(text: &str) -> String {
    sha256_hex(text.as_bytes())
}

impl Receipts {
    pub(crate) fn of_a_call(file: &Path, vault: &VaultRoot) -> Self {
        Self {
            file: file.to_path_buf(),
            vault: vault.path().to_path_buf(),
            left: Mutex::new(Left {
                receipts: Vec::new(),
                each_write: EachWrite::HasAReceipt,
            }),
        }
    }

    fn left(&self) -> MutexGuard<'_, Left> {
        self.left.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// By the texts that the write itself read and left: another program writes these files too.
    pub(crate) fn wrote_binding(&self, binding: BindingFile, wrote: &Rewritten) {
        let before = match &wrote.over {
            StoodThere::NoFile => None,
            StoodThere::Text(text) => Some(hash_of(text)),
            StoodThere::NotRead => return self.lack_one(),
        };
        self.left().receipts.push(Receipt {
            path: binding.path().to_owned(),
            before,
            after: Some(hash_of(&wrote.leaves)),
        });
    }

    pub(crate) fn lack_one(&self) {
        self.left().each_write = EachWrite::MayLackOne;
    }

    /// What `plan` leaves once it is applied. A file outside the vault has no undo.
    pub(crate) fn of_plan(&self, plan: &[PlanEntry]) -> PlanReceipts {
        let files = plan.iter().filter_map(|entry| {
            let path = segments_below(&self.vault, entry.path.as_confined().as_path())?;
            Some(Receipt {
                path: path.join("/"),
                before: entry.replaces().map(hash_of),
                after: match &entry.operation {
                    PlannedOperation::Write { content } => Some(hash_of(content)),
                    PlannedOperation::Delete => None,
                },
            })
        });
        PlanReceipts(files.collect())
    }

    pub(crate) fn landed(&self, plan: PlanReceipts) {
        self.left().receipts.extend(plan.0);
    }

    /// Before the answer. One that cannot be left costs the person a question about the file, no more.
    pub(crate) fn leave(self) -> EachWrite {
        let left = self.left.into_inner();
        let left = left.unwrap_or_else(PoisonError::into_inner);
        if tell(&self.file, &left.receipts) {
            left.each_write
        } else {
            EachWrite::MayLackOne
        }
    }
}

/// The last line of each call, of one that wrote nothing too. Without it Atlas asks about what the call may
/// have changed.
#[derive(Serialize)]
struct Finished {
    finished: bool,
}

pub(crate) fn call_finished(file: &Path) {
    tell(file, &[Finished { finished: true }]);
}

fn tell(file: &Path, lines: &[impl Serialize]) -> bool {
    let lines: Result<Vec<String>, _> = lines.iter().map(to_string).collect();
    let told = lines
        .map_err(std::io::Error::other)
        .and_then(|lines| append(file, &lines));
    if let Err(error) = &told {
        eprintln!("[ontology-atlas-mcp] no receipt of what was written: {error}");
    }
    told.is_ok()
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

#[cfg(test)]
#[expect(
    clippy::disallowed_methods,
    reason = "a test builds its folders with the standard library"
)]
mod tests {
    use super::*;

    #[test]
    fn a_binding_that_another_program_writes_meanwhile_is_not_the_call_s() {
        let folder = tempfile::tempdir().unwrap();
        let vault = folder.path().join("vault");
        let binding = vault.join(BindingFile::Meaning.path());
        std::fs::create_dir_all(binding.parent().unwrap()).unwrap();
        std::fs::write(&binding, "before").unwrap();
        let file = folder.path().join("written.jsonl");
        std::fs::write(&file, "").unwrap();
        let of_a_call = || Receipts::of_a_call(&file, &VaultRoot::open(&vault).unwrap());

        let receipts = of_a_call();
        std::fs::write(&binding, "by another program").unwrap();
        assert_eq!(receipts.leave(), EachWrite::HasAReceipt);
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "");

        let receipts = of_a_call();
        let mut wrote = Rewritten {
            over: StoodThere::Text("by another program".into()),
            leaves: "by the call".into(),
        };
        receipts.wrote_binding(BindingFile::Meaning, &wrote);
        assert_eq!(receipts.leave(), EachWrite::HasAReceipt);
        let left = std::fs::read_to_string(&file).unwrap();
        let hashes = [&hash_of("by another program"), &hash_of("by the call")];
        assert!(hashes.iter().all(|hash| left.contains(*hash)), "{left}");

        let receipts = of_a_call();
        wrote.over = StoodThere::NotRead;
        receipts.wrote_binding(BindingFile::Meaning, &wrote);
        assert_eq!(receipts.leave(), EachWrite::MayLackOne);
    }
}
