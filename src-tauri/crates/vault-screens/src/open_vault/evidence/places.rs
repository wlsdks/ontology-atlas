//! Where a file stands on the map, for a caller that is no page.

#[cfg(test)]
mod tests;

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;

use folder_answers::evidence::{Belonging, ConceptNames, Placing};
use tauri::{Manager, Runtime};

use super::{GitRead, HeldFileConcepts, Look, READS, code_facts, file_concepts};
use crate::open_vault::protocol::OpenVaultIdentity;
use crate::open_vault::session::HeldFolders;

/// The folder a window holds, and the page's count of the times it had Git read again.
#[derive(Debug, Clone, Copy)]
pub struct HeldMap {
    pub open_id: u32,
    pub revision: u32,
    pub look: u32,
}

/// For each file, by the absolute paths it has and had, its place on the map `window` holds; `None`
/// when that folder is not held at that revision, or could not be read.
///
/// It waits for the folder and so runs on a thread that may. What Git said of moved files is used
/// where a screen has it read already; no Git is started for it.
pub fn places_of_files<R: Runtime>(
    app: &impl Manager<R>,
    window: &str,
    map: HeldMap,
    files: &[Vec<String>],
) -> Option<Vec<Placing>> {
    placed(&app.state::<HeldFolders>(), window, map, files)
}

/// Where files stand, and where the code of concepts lies.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct FilesAndCode {
    /// In the order of the files that were asked for.
    pub files: Vec<Belonging>,
    /// By the slug of each concept that was asked for and is on the map: the whole paths of its files and
    /// folders and of those of all it contains, in the code folder and not in its worktrees. The code folder
    /// is spelled as [`confined_files::real_path`] gives it.
    pub code_of: HashMap<String, Vec<PathBuf>>,
}

/// [`places_of_files`] with those of `concepts` that have each file, and where the code of each lies.
pub fn belongings_of_files<R: Runtime>(
    app: &impl Manager<R>,
    window: &str,
    map: HeldMap,
    files: &[Vec<String>],
    concepts: &[String],
) -> Option<FilesAndCode> {
    files_and_code(&app.state::<HeldFolders>(), window, map, files, concepts)
}

/// The uids of the concepts of the map `window` holds; `None` as for [`places_of_files`].
pub fn concept_names<R: Runtime>(
    app: &impl Manager<R>,
    window: &str,
    map: HeldMap,
) -> Option<Arc<ConceptNames>> {
    let (held, _) = held_at(&app.state::<HeldFolders>(), window, map)?;
    Some(held.rows.concept_names())
}

fn files_and_code(
    folders: &HeldFolders,
    window: &str,
    map: HeldMap,
    files: &[Vec<String>],
    concepts: &[String],
) -> Option<FilesAndCode> {
    let (held, read) = held_at(folders, window, map)?;
    let reach = held.rows.reach_of(held.folders.choice(), concepts);
    let told = held.folders.with_current(
        |folders| {
            let code = code_facts(read.as_deref());
            held.concepts.belongings(folders, code, files, &reach)
        },
        |told| !told.iter().any(|one| one.place == Placing::OutsideCode),
    );
    let mut roots: HashMap<usize, Option<PathBuf>> = HashMap::new();
    let mut whole = |(source, path): (usize, String)| {
        let root = roots.entry(source).or_insert_with(|| {
            let root = held.folders.root_of(source)?;
            Some(confined_files::real_path(&root).unwrap_or(root))
        });
        Some(root.as_ref()?.join(path))
    };
    let code_of = reach.into_iter().map(|(slug, reach)| {
        let paths = reach.paths.into_iter().filter_map(&mut whole);
        (slug, paths.collect())
    });
    Some(FilesAndCode {
        code_of: code_of.collect(),
        files: told,
    })
}

fn placed(
    folders: &HeldFolders,
    window: &str,
    map: HeldMap,
    files: &[Vec<String>],
) -> Option<Vec<Placing>> {
    let (held, read) = held_at(folders, window, map)?;
    Some(held.folders.with_current(
        |folders| {
            let code = code_facts(read.as_deref());
            held.concepts.places(folders, code, files)
        },
        |told| !told.contains(&Placing::OutsideCode),
    ))
}

/// The tables of the folder `window` holds, and what Git said where that is read already.
fn held_at(
    folders: &HeldFolders,
    window: &str,
    map: HeldMap,
) -> Option<(Arc<HeldFileConcepts>, Option<Arc<GitRead>>)> {
    let at = OpenVaultIdentity {
        open_id: map.open_id,
        revision: map.revision,
    };
    let held = file_concepts(folders, window, at, map.look);
    let held = tauri::async_runtime::block_on(held).ok()?;
    let look = Look {
        open_id: map.open_id,
        revision: map.revision,
        look: map.look,
    };
    Some((held, READS.finished(window, look)))
}
