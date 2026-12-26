//! The one gate every write tool passes, in the order the checks must run: read-only mode, then a
//! guard that is missing (a person is not asked about a call that cannot run), then the person's
//! consent, then the session's write lock, then the write itself with its reservation rule.
//!
//! A write handler is a function of a [`Permit`], and the only way to one is [`Permit::pass`], which
//! `dispatch` calls for every [`WriteTool`]. A permit asked first (unless the call is
//! a preview, which changes nothing and so asks nobody: [`WriteTool::previews`]), holds the write
//! lock until `dispatch` has recorded the write, and is the only thing that makes a
//! [`WritablePath`] or applies a plan, which it refuses for a preview. No write tool takes a
//! `dryRun` argument. `clippy.toml` disallows the vault's own
//! `write_path` and `writable` and the `confined-files` writers everywhere except this file, so a
//! handler that writes around its permit does not pass clippy, and a tool added later cannot skip a
//! check by forgetting it. The writers other crates keep (a source binding, a meaning receipt, an
//! audit line) are disallowed too, and each call stands where a `Permit` is held and says so with
//! `#[expect]`; a read tool that calls one fails clippy.
//!
//! The lock makes a write tool's read-modify-write one step: two approved calls on one concept run
//! one after the other, so the second reads what the first wrote and neither is lost.

#![expect(
    clippy::disallowed_methods,
    reason = "this file is the one place a write path and a plan are made from the vault"
)]

use std::path::PathBuf;
use std::sync::{Mutex, MutexGuard, PoisonError};

use confined_files::{
    AbsorbedFile, AbsorbedPlace, ApplyOptions, ConfinedPath, PlanEntry, PlannedOperation,
    Reservations, Rewritten, SlugError, VaultRoot, WritablePath, WriteError, WriteErrorClass,
    apply_all_or_nothing,
};

use vault_document::{LoadedVault, ReferenceIndex};
use vault_edit::{SourceDocument, reservation_in};

use crate::arguments::Arguments;
use crate::audit::{ActivityContent, ConceptEffect, ShareCounts, ShareMeasure, WriteRecord};
use crate::consent;
use crate::dispatch::CallContext;
use crate::error::{ErrorCode, ToolError};
use crate::served_versions::{BytesDigest, digest_of};
use crate::tools;
use crate::write_receipts::{BindingFile, EachWrite, Receipts};
use crate::write_tool::WriteTool;

/// The refusal a write gets in read-only mode, whatever it carries.
pub(crate) fn refuse_in_read_only_mode(
    context: &CallContext<'_>,
    tool_name: &str,
) -> Result<(), ToolError> {
    if context.config().modes.read_only {
        return Err(ToolError::new(
            ErrorCode::ReadOnly,
            format!(
                "{tool_name} changes files, and this server runs read-only (OATLAS_READ_ONLY). Nothing was written. Read tools still answer."
            ),
        ));
    }
    Ok(())
}

fn open_vault(context: &CallContext<'_>) -> Result<VaultRoot, ToolError> {
    VaultRoot::open(&context.config().vault_root)
        .map_err(|error| ToolError::failed(error.to_string()))
}

/// The vault as a write may look at it before a person is asked: enough to tell that the call will be
/// refused whatever the answer, and no way to change a file.
pub struct UnaskedVault<'a> {
    root: VaultRoot,
    context: &'a CallContext<'a>,
}

impl UnaskedVault<'_> {
    /// The disk's spelling of an existing slug.
    pub fn disk_slug(&self, name: &str) -> Option<String> {
        self.root.canonical_disk_slug(name)
    }

    pub fn root(&self) -> &VaultRoot {
        &self.root
    }

    /// Every document of the vault; `None` when one cannot be read, which the write itself says.
    pub fn documents(&self) -> Option<LoadedVault> {
        LoadedVault::load(&self.root, self.context.documents()).ok()
    }

    /// The slug `name` means by the rule every reference follows; `None` when it means no node or two.
    pub fn meant_slug(&self, name: &str) -> Option<String> {
        let loaded = self.documents()?;
        ReferenceIndex::new(loaded.documents())
            .resolve_typed(&self.root, name)
            .ok()
            .flatten()
    }

    /// The file of `slug` as the write would read it. `None` for a file the write may not change,
    /// cannot read, or finds reserved for a person: the handler says which, and the answer never
    /// shows a file outside the vault.
    pub fn source(&self, slug: &str) -> Option<SourceDocument> {
        let path = self.root.write_path(slug).ok()?;
        let source = SourceDocument::read(path.as_confined(), slug).ok()?;
        reservation_in(path.as_path(), &source.raw)
            .is_none()
            .then_some(source)
    }
}

/// Proof that a write passed read-only mode and consent for this call, and the right to be the one
/// write in progress.
pub struct Permit<'a> {
    context: &'a CallContext<'a>,
    tool: WriteTool,
    is_preview: bool,
    vault: VaultRoot,
    /// What a person said yes to on the card for this call; `None` when none was asked.
    approval: Option<consent::Approval>,
    /// Every file a plan of this call left changed, in the order they landed: what the audit line of
    /// a call that fails after one of them names (`dispatch`).
    landed: Mutex<Vec<ConfinedPath>>,
    receipts: Option<Receipts>,
    /// Held until the permit is dropped, which `dispatch` does after the audit lines are written.
    _write_lock: MutexGuard<'a, ()>,
}

/// A plan the vault now holds: from here the call is done. What a write does after its last plan
/// (reading the vault again, measuring the share, writing the answer) takes this value and gives back
/// the answer, not a `Result` (`write_aftermath`), so none of it can turn a landed write into a
/// failure or cost it its audit line.
#[must_use = "a write that landed answers through its aftermath"]
pub struct Landed<'p> {
    permit: &'p Permit<'p>,
}

impl<'p> Landed<'p> {
    pub fn permit(&self) -> &'p Permit<'p> {
        self.permit
    }
}

impl<'a> Permit<'a> {
    /// Runs the checks. `Err` is the answer of a write that did not happen.
    pub(crate) fn pass(
        context: &'a CallContext<'a>,
        tool: WriteTool,
        arguments: &Arguments,
    ) -> Result<Self, ToolError> {
        refuse_in_read_only_mode(context, tool.name())?;
        if consent::asks_for(context, tool, arguments)
            && let Ok(root) = open_vault(context)
            && let Some(refusal) =
                tools::missing_guard(tool, &UnaskedVault { root, context }, arguments)
        {
            return Err(refusal);
        }
        let approval = consent::ask_before_writing(context, tool, arguments)?;
        // After the question, which can take minutes: nothing else waits behind a person's answer.
        let write_lock = context.lock_writes();
        let vault = open_vault(context)?;
        let receipts = context.config().receipts.as_deref();
        Ok(Self {
            context,
            tool,
            is_preview: tool.previews(arguments),
            receipts: receipts.map(|file| Receipts::of_a_call(file, &vault)),
            vault,
            approval,
            landed: Mutex::new(Vec::new()),
            _write_lock: write_lock,
        })
    }

    pub fn tool(&self) -> WriteTool {
        self.tool
    }

    pub fn context(&self) -> &CallContext<'a> {
        self.context
    }

    /// The vault to read from.
    pub fn vault(&self) -> &VaultRoot {
        &self.vault
    }

    /// Whether a person accepted the consent card for this call, which names what it does: a call
    /// that was not asked (consent off, or a preview) has no such yes.
    pub fn consented(&self) -> bool {
        self.approval.is_some()
    }

    /// Refuses a file other than the one the card showed. The card names where the typed path
    /// really led when it was asked; a link retargeted while the person decided leads elsewhere
    /// now, and a yes to the first file is no yes to the second. A call that was not asked has no
    /// card to differ from.
    pub fn ensure_card_named(&self, found: &AbsorbedPlace) -> Result<(), ToolError> {
        let Some(approval) = &self.approval else {
            return Ok(());
        };
        if approval.absorbed_place.as_ref() == Some(found) {
            return Ok(());
        }
        Err(ToolError::new(
            ErrorCode::VaultConflict,
            "The file this path leads to is not the one the question named, so nothing was \
             rewritten. Run absorb_document again to be asked about the file it leads to now.",
        ))
    }

    /// The file a slug names, as a path this write may change.
    pub fn write_path(&self, slug: &str) -> Result<WritablePath, SlugError> {
        self.vault.write_path(slug)
    }

    /// A file already read from the vault, as a path this write may change.
    pub fn writable(&self, file: &ConfinedPath) -> Result<WritablePath, SlugError> {
        self.vault.writable(file)
    }

    /// The document `absorb_document` rewrites, which lies outside the vault: the opened file has
    /// already refused every name and text a rewrite may not touch.
    pub fn absorbed_source(&self, file: &AbsorbedFile) -> WritablePath {
        file.writable_source()
    }

    /// The copy of that document kept beside it.
    pub fn absorbed_backup(&self, file: &AbsorbedFile) -> WritablePath {
        file.writable_backup()
    }

    /// Applies `plan` all or nothing, then keeps what each file now is as this session's version of
    /// it, so the time a write answers with is checked against the bytes it wrote
    /// (`served_versions`). `reservations` is the tool's statement of how a file reserved for a
    /// person is read; a plan that would rewrite one is refused.
    pub fn apply(
        &self,
        plan: Vec<PlanEntry>,
        reservations: Reservations<'_>,
    ) -> Result<Landed<'_>, ToolError> {
        if self.is_preview {
            return Err(ToolError::failed(format!(
                "{} was called for a preview, so nothing was written. Send confirm: true to write.",
                self.tool.name()
            )));
        }
        let options = ApplyOptions::new(reservations);
        let outcomes: Vec<(ConfinedPath, Option<BytesDigest>)> = plan
            .iter()
            .map(|entry| {
                let digest = match &entry.operation {
                    PlannedOperation::Write { content } => Some(digest_of(content.as_bytes())),
                    PlannedOperation::Delete => None,
                };
                (entry.path.as_confined().clone(), digest)
            })
            .collect();
        #[cfg(feature = "test-hooks")]
        let options = ApplyOptions {
            before_entry: Some(&crate::planted_edits::before_entry),
            after_check: Some(&crate::planted_edits::after_check),
            ..options
        };
        let receipts = self.receipts.as_ref();
        let receipts = receipts.map(|receipts| (receipts, receipts.of_plan(&plan)));
        apply_all_or_nothing(plan, &options).map_err(|error| {
            // Files a rollback could not put back hold this call's content: they landed.
            if let WriteError::Inconsistent { unrecovered, .. } = &error {
                self.lacks_a_receipt();
                self.note_landed(
                    outcomes
                        .iter()
                        .filter(|(file, _)| unrecovered.iter().any(|left| left == file.as_path()))
                        .map(|(file, _)| file.clone()),
                );
            }
            failure_answer(&error)
        })?;
        self.note_landed(outcomes.iter().map(|(file, _)| file.clone()));
        if let Some((receipts, of_the_plan)) = receipts {
            receipts.landed(of_the_plan);
        }
        #[cfg(feature = "test-hooks")]
        crate::planted_edits::after_commit(outcomes.first().map(|(file, _)| file.as_path()));
        let served = self.context.served();
        for (file, digest) in outcomes {
            let Some(slug) = self.vault.slug_of(&file) else {
                continue;
            };
            match (digest, file.modified_time()) {
                (Some(digest), Some(modified)) => served.note(&slug, modified, digest),
                _ => served.forget(&slug),
            }
        }
        Ok(Landed { permit: self })
    }

    /// Once nothing more is written, and before the answer.
    pub(crate) fn leave_receipts(&mut self) -> EachWrite {
        let receipts = self.receipts.take();
        receipts.map_or(EachWrite::HasAReceipt, Receipts::leave)
    }

    pub(crate) fn lacks_a_receipt(&self) {
        if let Some(receipts) = &self.receipts {
            receipts.lack_one();
        }
    }

    pub(crate) fn wrote_binding(&self, binding: BindingFile, wrote: &Rewritten) {
        if let Some(receipts) = &self.receipts {
            receipts.wrote_binding(binding, wrote);
        }
    }

    fn note_landed(&self, files: impl IntoIterator<Item = ConfinedPath>) {
        self.landed
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .extend(files);
    }

    /// The line a call leaves when it fails after a plan of it landed: the files are changed whatever
    /// the answer says. `None` while nothing landed, and only then is the share measured. A file
    /// still there is one the call changed, a file gone one it removed; one outside the vault (an
    /// absorbed document) is named by its path.
    pub(crate) fn landed_record(
        &self,
        measure: impl FnOnce() -> ShareCounts,
    ) -> Option<WriteRecord> {
        let landed = self
            .landed
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .clone();
        if landed.is_empty() {
            return None;
        }
        let mut names: Vec<String> = Vec::new();
        let (mut changed, mut removed) = (Vec::new(), Vec::new());
        for file in &landed {
            let slug = self.vault.slug_of(file);
            let name = slug
                .clone()
                .unwrap_or_else(|| file.as_path().display().to_string());
            if names.contains(&name) {
                continue;
            }
            names.push(name);
            match slug {
                Some(slug) if file.exists() => changed.push(slug),
                Some(slug) => removed.push(slug),
                None => {}
            }
        }
        let counts = measure();
        Some(WriteRecord::Wrote {
            activity: ActivityContent {
                target: match names.as_slice() {
                    [only] => only.clone(),
                    _ => "(batch)".to_string(),
                },
                summary: format!(
                    "{} failed after it wrote {}",
                    self.tool.name(),
                    names.join(", ")
                ),
                why: None,
                logged_as: None,
            },
            concepts: ConceptEffect::new(Vec::new(), changed, removed),
            share: ShareMeasure::Measure(Box::new(move || counts)),
        })
    }
}

/// A failed write as the agent reads it: the public code of its class and the words of the error.
/// A rollback that could not finish is no refusal, whatever stopped the write: the vault is left
/// changed, so it is a `tool_error` that names the files to look at.
fn failure_answer(error: &WriteError) -> ToolError {
    if let WriteError::Inconsistent { cause, unrecovered } = &error {
        return ToolError::failed(left_changed(cause, unrecovered));
    }
    let code = match error.class() {
        WriteErrorClass::VaultConflict => ErrorCode::VaultConflict,
        WriteErrorClass::AlreadyExists => ErrorCode::AlreadyExists,
        WriteErrorClass::ToolError => ErrorCode::ToolError,
    };
    ToolError::new(code, error.to_string())
}

/// What a write whose rollback could not finish says: the vault is left changed, the files that
/// hold this call's content, how to see and restore them, then the step that failed. A refusal's
/// own words ("the vault is unchanged") are not repeated, since here they are not true.
fn left_changed(cause: &WriteError, unrecovered: &[PathBuf]) -> String {
    let listed = |paths: &[PathBuf]| {
        paths
            .iter()
            .map(|path| path.display().to_string())
            .collect::<Vec<_>>()
            .join("\n  ")
    };
    let failed = match cause {
        WriteError::ChangedOnDisk(paths) => format!(
            "another program changed or deleted these files while the call wrote them:\n  {}",
            listed(paths)
        ),
        WriteError::Appeared(paths) => format!(
            "these files appeared while the call was to create them:\n  {}",
            listed(paths)
        ),
        other => other.to_string(),
    };
    format!(
        "The write stopped partway and its rollback could not finish, so the vault is left changed: \
these files still hold what this call wrote:\n  {}\n\
Read them before writing again; if the vault is a git repository, `git diff` shows exactly what \
changed and `git checkout -- <path>` restores it. The step failed because {failed}",
        listed(unrecovered)
    )
}

#[cfg(test)]
mod tests {
    use std::io;

    use confined_files::{IoFailure, ReservedForPerson, VaultConflict};

    use super::*;

    #[test]
    fn a_failed_write_answers_with_the_public_code_of_its_class_even_after_a_rollback() {
        let stale = || {
            WriteError::Conflict(VaultConflict {
                slug: "a".to_string(),
                expected_modified: None,
                current_modified: None,
            })
        };
        let taken = || {
            WriteError::Io(IoFailure::new(
                "open",
                PathBuf::from("a.md"),
                io::Error::from(io::ErrorKind::AlreadyExists),
            ))
        };
        let rolled_back = |cause| WriteError::RolledBack {
            cause: Box::new(cause),
        };
        assert_eq!(failure_answer(&stale()).code(), ErrorCode::VaultConflict);
        assert_eq!(failure_answer(&taken()).code(), ErrorCode::AlreadyExists);
        assert_eq!(
            failure_answer(&rolled_back(stale())).code(),
            ErrorCode::VaultConflict
        );
        let reserved = WriteError::Reserved(ReservedForPerson {
            slug: "a".to_string(),
            note: None,
        });
        assert_eq!(failure_answer(&reserved).code(), ErrorCode::ToolError);
        assert_eq!(
            failure_answer(&WriteError::ChangedOnDisk(vec![PathBuf::from("a.md")])).code(),
            ErrorCode::VaultConflict
        );
        assert_eq!(
            failure_answer(&rolled_back(WriteError::Appeared(vec![PathBuf::from(
                "a.md"
            )])))
            .code(),
            ErrorCode::AlreadyExists
        );
        let left = failure_answer(&WriteError::Inconsistent {
            cause: Box::new(stale()),
            unrecovered: vec![PathBuf::from("b.md")],
        });
        assert_eq!(left.code(), ErrorCode::ToolError);
        assert!(
            left.message().contains("left changed"),
            "{}",
            left.message()
        );
        assert!(left.message().contains("\n  b.md\n"), "{}", left.message());
    }
}
