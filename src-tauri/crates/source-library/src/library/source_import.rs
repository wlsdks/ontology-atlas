//! Copies offered files into the vault's `sources/` folder and reports each result.

use std::collections::HashMap;
use std::fs;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use granted_vault::GrantedVault;

use super::import_destination::{SOURCES_DIR, refuse_linked_folder};
use super::import_run::ImportRun;
use super::import_undo::{WrittenByImport, remember_import};
use super::note_vault::BroughtCopies;
use super::running_imports::{ImportingFolder, running_imports};
use super::source_offer::{SourceOffer, take_source_offer};

#[derive(Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceImportResult {
    pub picked_name: String,
    /// `added` · `duplicate` · `renamed` · `replaced` · `failed`; only a note-vault copy is
    /// `replaced`.
    pub status: String,
    /// For `duplicate`, the file that already held these bytes.
    pub relative_path: Option<String>,
    pub sha256: Option<String>,
    pub size: Option<u64>,
    pub reason: Option<String>,
}

/// How one import reports and stops. Each call owns its flag, so a page's Stop reaches
/// only the copy it started; the flag is read between files, so a file is never cut.
#[derive(Default)]
pub(crate) struct ImportControl<'a> {
    /// The page's name for this import, by which it may ask to take it back.
    pub(crate) id: &'a str,
    pub(crate) stop: Option<&'a AtomicBool>,
    pub(crate) progress: Option<&'a dyn Fn(usize, usize)>,
}

#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]
/// Never overwrites and refuses a second copy of the same bytes; only a note-vault scan's
/// offers replace an earlier copy at their own path (`note_vault.rs`). Nothing is written
/// beside the copy, since a sidecar index would be a second canonical store
/// (`.claude/rules/forbidden.md`); what a note vault's bring wrote is kept in
/// `.ontology-atlas/` (`note_vault/copies_record.rs`), which decides only what a later bring may
/// replace.
#[tauri::command(async)]
pub fn import_source_files(
    root_path: String,
    source_paths: Vec<String>,
    import_id: String,
) -> Result<Vec<SourceImportResult>, String> {
    actor_kit::blocking::in_place(|| {
        let Some(_folder) = ImportingFolder::claim(GrantedVault::named(&root_path)?.into_path())
        else {
            return Err("import-already-running".into());
        };
        import_sources(
            &root_path,
            &source_paths,
            &ImportControl {
                id: &import_id,
                ..ImportControl::default()
            },
        )
    })
}

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceImportProgress {
    pub done: usize,
    pub total: usize,
}

/// A 2,000-file copy sends about this many updates a second, not one per file.
const PROGRESS_INTERVAL: std::time::Duration = std::time::Duration::from_millis(100);

#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]
/// Copies offered paths into `sources/`, each under the folders Rust recorded when it
/// offered the path, and streams how many are done. Off the main thread, so input stays live.
#[tauri::command(async)]
pub fn import_offered_sources(
    root_path: String,
    source_paths: Vec<String>,
    import_id: String,
    progress: tauri::ipc::Channel<SourceImportProgress>,
) -> Result<Vec<SourceImportResult>, String> {
    actor_kit::blocking::in_place(|| {
        let Some(_folder) = ImportingFolder::claim(GrantedVault::named(&root_path)?.into_path())
        else {
            return Err("import-already-running".into());
        };
        let stop = Arc::new(AtomicBool::new(false));
        running_imports()
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .insert(import_id.clone(), stop.clone());
        let last_sent = std::cell::Cell::new(None::<std::time::Instant>);
        let report = |done: usize, total: usize| {
            let now = std::time::Instant::now();
            let recent = last_sent
                .get()
                .is_some_and(|at| now.duration_since(at) < PROGRESS_INTERVAL);
            if done < total && recent {
                return;
            }
            last_sent.set(Some(now));
            let _ = progress.send(SourceImportProgress { done, total });
        };
        let outcome = import_sources(
            &root_path,
            &source_paths,
            &ImportControl {
                id: &import_id,
                stop: Some(&stop),
                progress: Some(&report),
            },
        );
        running_imports()
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .remove(&import_id);
        outcome
    })
}

pub(crate) fn import_sources(
    root_path: &str,
    source_paths: &[String],
    control: &ImportControl,
) -> Result<Vec<SourceImportResult>, String> {
    let folder = SOURCES_DIR;
    // Every offer is spent before any refusal, so a refused pick never stays importable.
    let mut resolved: HashMap<String, SourceOffer> = HashMap::new();
    for source_path in source_paths {
        if !resolved.contains_key(source_path)
            && let Some(offer) = take_source_offer(source_path)
        {
            resolved.insert(source_path.clone(), offer);
        }
    }
    let root = GrantedVault::named(root_path)?;
    let target = root.join(folder);
    refuse_linked_folder(&target)?;
    let mut written = WrittenByImport::default();
    if !target.exists() {
        fs::create_dir_all(&target).map_err(|err| err.to_string())?;
        written.made_folder(&root, &target);
    }
    let mut run = ImportRun {
        root_path,
        folder,
        existing: None,
        root,
        target,
        landed: HashMap::new(),
        folder_names: HashMap::new(),
        brought: BroughtCopies::default(),
        written,
    };
    let total = source_paths.len();
    let mut results = Vec::with_capacity(total);
    for (index, source_path) in source_paths.iter().enumerate() {
        if control
            .stop
            .is_some_and(|stop| stop.load(Ordering::Relaxed))
        {
            break;
        }
        results.push(run.copy_one(source_path, resolved.get(source_path)));
        if let Some(progress) = control.progress {
            progress(index + 1, total);
        }
    }
    run.brought.record(&run.root);
    remember_import(&run.root, control.id, run.written);
    Ok(results)
}

#[cfg(test)]
mod tests;
