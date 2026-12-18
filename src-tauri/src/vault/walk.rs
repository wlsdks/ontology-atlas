use super::scope::resolve_existing_inside;
use serde::Serialize;
use std::fs;
use std::path::Path;
use std::time::UNIX_EPOCH;
use vault_index::Volume;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct TauriVaultEntry {
    name: String,
    kind: String,
    /// Files only, with `with_stamps`: the directory entry's mtime (ms), length and [`file_id`], so a
    /// caller can tell a changed file from an unchanged one without reading it.
    #[serde(skip_serializing_if = "Option::is_none")]
    last_modified: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    size: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    file_id: Option<u64>,
}

#[cfg(test)]
pub(super) fn metadata_mtime_ms(path: &Path) -> Result<u128, String> {
    let metadata = fs::metadata(path).map_err(|err| err.to_string())?;
    let modified = metadata.modified().map_err(|err| err.to_string())?;
    Ok(modified
        .duration_since(UNIX_EPOCH)
        .map_err(|err| err.to_string())?
        .as_millis())
}

#[tauri::command(async)]
pub(crate) fn list_vault_directory(
    root_path: String,
    relative_path: String,
    include_links: Option<bool>,
    with_stamps: Option<bool>,
) -> Result<Vec<TauriVaultEntry>, String> {
    let dir = resolve_existing_inside(&root_path, &relative_path)?;
    let volume = (with_stamps == Some(true)).then(|| Volume::of(&dir));
    let entries = fs::read_dir(dir).map_err(|err| err.to_string())?;
    let mut out = Vec::new();
    for entry in entries {
        let entry = entry.map_err(|err| err.to_string())?;
        let file_type = entry.file_type().map_err(|err| err.to_string())?;
        let kind = if file_type.is_symlink() {
            if include_links != Some(true) {
                continue;
            }
            "symlink"
        } else if file_type.is_dir() {
            "directory"
        } else if file_type.is_file() {
            "file"
        } else {
            continue;
        };
        let (last_modified, size, file_id) = match &volume {
            Some(volume) if kind == "file" => {
                // `DirEntry::metadata` does not follow a link; a file gone since the listing is skipped.
                let Ok(metadata) = entry.metadata() else {
                    continue;
                };
                (
                    signed_millis(&metadata),
                    Some(metadata.len()),
                    file_id(volume, &metadata),
                )
            }
            _ => (None, None, None),
        };
        out.push(TauriVaultEntry {
            name: entry.file_name().to_string_lossy().to_string(),
            kind: kind.into(),
            last_modified,
            size,
            file_id,
        });
    }
    out.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(out)
}

/// Path and stamp only, never content.
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct VaultStamp {
    pub(super) relative_path: String,
    /// Milliseconds since the epoch, negative before it, as JavaScript's `File.lastModified`.
    last_modified: i64,
    /// From directory metadata; reading the file would undo this command's purpose.
    size: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    file_id: Option<u64>,
}

/// Truncation and pruning are returned, not hidden.
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct VaultFingerprint {
    pub(super) entries: Vec<VaultStamp>,
    truncated: bool,
    pruned_dirs: Vec<String>,
    /// Build output folders the walk skipped that hold notes, so the page can say so.
    skipped_note_dirs: Vec<String>,
}

/// The vault walk's rule lives in `confined-files`, shared with the agent's program and undo; the
/// sweep of temporary files names it from here.
pub(super) use confined_files::{
    VAULT_CACHE_DIR_TAG, VAULT_WALK_MAX_DEPTH,
    vault_walk_skips_folder as vault_walk_skips_directory,
};

/// Anchored at the top level: `notes/sources/a.pdf` is not a raw source.
fn vault_relative_is_source(relative: &str) -> bool {
    confined_files::is_vault_source_path(relative)
}

const VAULT_AGENT_CONFIG_FILES: &[&str] = &[".mcp.json", ".mcp.json.example", ".codex/config.toml"];

/// macOS reports a folder moved in, out or renamed only on the folder's own path, so a walked
/// path that is no longer a regular file counts too.
pub(super) fn vault_change_is_visible(root: &Path, path: &Path) -> bool {
    if path.extension().is_some_and(|ext| ext == "md") {
        return true;
    }
    let Ok(relative) = path.strip_prefix(root) else {
        return false;
    };
    let relative = relative.to_string_lossy().replace('\\', "/");
    if relative.starts_with(".ontology-atlas/")
        || VAULT_AGENT_CONFIG_FILES.contains(&relative.as_str())
    {
        return true;
    }
    let mut parts = relative.split('/');
    let name = parts.next_back().unwrap_or_default();
    if parts.any(confined_files::vault_walk_skips_folder)
        || confined_files::vault_walk_skips_folder(name)
    {
        return false;
    }
    // The cache tag prunes or un-prunes its folder, which only a walk can apply.
    confined_files::walked_kind(&relative, name).is_some()
        || name == VAULT_CACHE_DIR_TAG
        || vault_relative_is_source(&relative)
        || !fs::symlink_metadata(path).is_ok_and(|metadata| metadata.is_file())
}

/// How many `stat` calls the walks of this thread made; a test counts a pass's file system work.
#[cfg(test)]
pub(super) mod stat_count {
    use std::cell::Cell;

    thread_local! {
        static STATS: Cell<usize> = const { Cell::new(0) };
    }

    pub(crate) fn add() {
        STATS.with(|stats| stats.set(stats.get() + 1));
    }

    pub(crate) fn take() -> usize {
        STATS.with(|stats| stats.replace(0))
    }
}

/// One `lstat` of a listed file, relative to its open folder on Unix and free on Windows; `None`
/// for a file held in memory, which this walk of a granted folder never meets.
pub(super) fn listed_metadata(file: &confined_files::WalkedFile<'_>) -> Option<fs::Metadata> {
    #[cfg(test)]
    stat_count::add();
    match &file.entry {
        confined_files::WalkedEntry::Disk(entry) => entry.metadata().ok(),
        confined_files::WalkedEntry::Held(_) => None,
    }
}

/// The file's number on its volume, which a rename carries along: it tells two files apart that share
/// a time and a size and swapped names. Only where the volume vouches for the file (`Stamp`), since a
/// FAT or network volume may renumber a file between two looks; never on Windows, which needs an open.
#[cfg(unix)]
pub(super) fn file_id(volume: &Volume, metadata: &fs::Metadata) -> Option<u64> {
    use std::os::unix::fs::MetadataExt;
    let vouched = volume.stamp_listed(metadata)?.ctime_ns != 0;
    vouched.then(|| metadata.ino())
}

#[cfg(not(unix))]
pub(super) fn file_id(_volume: &Volume, _metadata: &fs::Metadata) -> Option<u64> {
    None
}

/// The modified time in whole milliseconds since the epoch, rounded down, so a file from before
/// 1970 has a negative time instead of failing the walk. `None` where the system keeps none.
pub(super) fn signed_millis(metadata: &fs::Metadata) -> Option<i64> {
    let time = metadata.modified().ok()?;
    let millis = match time.duration_since(UNIX_EPOCH) {
        Ok(after) => i128::try_from(after.as_millis()).ok()?,
        Err(before) => {
            let nanoseconds = i128::try_from(before.duration().as_nanos()).ok()?;
            (-nanoseconds).div_euclid(1_000_000)
        }
    };
    i64::try_from(millis).ok()
}

/// Walks the vault at the canonical `root` by the one vault walk, stamping each listed file. A file
/// gone between the listing and its stamp is left out, as the next walk would leave it.
pub(super) fn walk_vault_stamps(root: &Path) -> Result<VaultFingerprint, String> {
    let mut entries = Vec::new();
    let volume = Volume::of(root);
    let outcome = confined_files::walk_vault_files(root, &mut |file| {
        let Some(metadata) = listed_metadata(&file) else {
            return;
        };
        entries.push(VaultStamp {
            relative_path: file.relative.to_string(),
            last_modified: signed_millis(&metadata).unwrap_or(0),
            size: metadata.len(),
            file_id: file_id(&volume, &metadata),
        });
    })
    .map_err(|err| err.to_string())?;
    Ok(VaultFingerprint {
        entries,
        truncated: outcome.partial.is_some(),
        pruned_dirs: outcome.pruned,
        skipped_note_dirs: outcome.skipped_with_notes,
    })
}

/// Paths and stamps only, in one call instead of reading every body across IPC. The
/// walk rules must match TS exactly or fingerprints diverge; the contract
/// test `tests/contract/vault-format/vault-walk-rules.contract.test.ts` holds both.
#[tauri::command(async)]
pub(crate) fn vault_fingerprint(root_path: String) -> Result<VaultFingerprint, String> {
    let root = resolve_existing_inside(&root_path, "")?;
    walk_vault_stamps(&root)
}

#[cfg(test)]
mod tests {
    #[cfg(unix)]
    use super::*;

    /// A path delta compares these stamps with the last build instead of reading the file.
    #[test]
    fn a_stamped_listing_carries_each_file_s_mtime_and_length_and_nothing_for_folders() {
        let root_temp = tempfile::tempdir().expect("a temporary folder");
        let root = root_temp.path().join("atlas-list-stamps");
        std::fs::create_dir_all(root.join("sources/deck")).unwrap();
        std::fs::write(root.join("sources/brief.pdf"), "four").unwrap();
        let root_path = root.to_string_lossy().to_string();

        let stamped =
            super::list_vault_directory(root_path.clone(), "sources".into(), None, Some(true))
                .unwrap();
        let brief = stamped
            .iter()
            .find(|entry| entry.name == "brief.pdf")
            .unwrap();
        assert_eq!(brief.size, Some(4));
        assert_eq!(
            brief.last_modified,
            i64::try_from(super::metadata_mtime_ms(&root.join("sources/brief.pdf")).unwrap()).ok()
        );
        let deck = stamped.iter().find(|entry| entry.name == "deck").unwrap();
        assert_eq!((deck.last_modified, deck.size), (None, None));
        let plain = super::list_vault_directory(root_path, "sources".into(), None, None).unwrap();
        assert!(
            plain
                .iter()
                .all(|entry| entry.size.is_none() && entry.last_modified.is_none())
        );
    }

    /// The falsifier of the one walk rule: a note one of the three walks lists and another does
    /// not. The app's walk, the agent's program (`VaultRoot::markdown_files`) and undo's tracked
    /// check are asked about the same planted vault.
    #[test]
    fn the_app_the_agent_and_undo_see_the_same_notes() {
        let root_temp = tempfile::tempdir().expect("a temporary folder");
        let root = root_temp.path().join("atlas-one-walk");
        let deep = (0..super::VAULT_WALK_MAX_DEPTH)
            .map(|level| format!("d{level}"))
            .collect::<Vec<_>>()
            .join("/");
        let planted = [
            "a.md".to_string(),
            "notes/b.md".into(),
            "build/notes.md".into(),
            "dist/c.md".into(),
            "out/d.md".into(),
            "node_modules/pkg/e.md".into(),
            ".hidden/f.md".into(),
            "cache/CACHEDIR.TAG".into(),
            "cache/g.md".into(),
            format!("{deep}/kept.md"),
            format!("{deep}/deeper/left.md"),
        ];
        for relative in &planted {
            let path = root.join(relative);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, "# note").unwrap();
        }
        let root = std::fs::canonicalize(&root).unwrap();
        let fingerprint = super::walk_vault_stamps(&root).unwrap();
        // No note is left out unsaid: the app and the agent both name the build output folders
        // that hold notes, and both say the walk stopped short of the deepest folder.
        let told = ["build".to_string(), "dist".into(), "out".into()];
        assert_eq!(fingerprint.skipped_note_dirs, told, "the app's notice");
        assert!(fingerprint.truncated, "the app's notice");
        let listing = confined_files::VaultRoot::open(&root)
            .unwrap()
            .markdown_listing();
        assert_eq!(
            listing.notice().skipped_folders_with_notes,
            told,
            "the agent's notice"
        );
        assert_eq!(
            listing.notice().partial,
            Some(confined_files::WalkPartial::Depth),
            "the agent's notice"
        );
        let app: Vec<String> = fingerprint
            .entries
            .into_iter()
            .map(|stamp| stamp.relative_path)
            .filter(|path| path.ends_with(".md"))
            .collect();
        let vault = confined_files::VaultRoot::open(&root).unwrap();
        let mut agent: Vec<String> = vault
            .markdown_files()
            .iter()
            .map(|file| {
                // Both sides canonical: on Windows the listing and `canonicalize` spell the same
                // folder differently (a `\\?\` prefix), so only canonical forms compare.
                std::fs::canonicalize(file.as_path())
                    .unwrap()
                    .strip_prefix(&root)
                    .unwrap()
                    .to_string_lossy()
                    .replace('\\', "/")
            })
            .collect();
        agent.sort();
        let mut undo: Vec<String> = planted
            .iter()
            .filter(|path| path.ends_with(".md") && agent_undo::tracks(&root, path))
            .cloned()
            .collect();
        undo.sort();
        let mut expected = vec![
            "a.md".to_string(),
            "notes/b.md".into(),
            format!("{deep}/kept.md"),
        ];
        expected.sort();
        let mut app_sorted = app.clone();
        app_sorted.sort();
        assert_eq!(app_sorted, expected, "the app's walk");
        assert_eq!(agent, expected, "the agent's walk");
        assert_eq!(undo, expected, "undo's tracked check");
    }

    /// A file from before 1970 has a negative time, and a file gone between the listing and its
    /// stamp is left out; neither fails the fingerprint.
    #[test]
    fn a_file_from_before_1970_is_stamped_and_the_walk_goes_on() {
        let root_temp = tempfile::tempdir().expect("a temporary folder");
        let root = root_temp.path().join("atlas-walk-1960");
        std::fs::create_dir_all(root.join("notes")).unwrap();
        std::fs::write(root.join("notes/a.md"), "# A").unwrap();
        std::fs::write(root.join("b.md"), "# B").unwrap();
        let old = std::time::UNIX_EPOCH - std::time::Duration::from_millis(315_619_200_000 + 1);
        std::fs::File::options()
            .write(true)
            .open(root.join("notes/a.md"))
            .unwrap()
            .set_modified(old)
            .unwrap();
        let root = std::fs::canonicalize(&root).unwrap();
        let stamps = super::walk_vault_stamps(&root).unwrap();
        let stamp = stamps
            .entries
            .iter()
            .find(|stamp| stamp.relative_path == "notes/a.md")
            .unwrap();
        assert_eq!(stamp.last_modified, -315_619_200_001);
        assert_eq!(stamps.entries.len(), 2);
        let listed = super::list_vault_directory(
            root.to_string_lossy().into(),
            "notes".into(),
            None,
            Some(true),
        )
        .unwrap();
        assert_eq!(listed[0].last_modified, Some(-315_619_200_001));
    }

    #[cfg(unix)]
    #[test]
    fn a_file_gone_between_the_listing_and_its_stamp_is_left_out() {
        let root_temp = tempfile::tempdir().expect("a temporary folder");
        let root = root_temp.path().join("atlas-walk-gone");
        std::fs::create_dir_all(&root).unwrap();
        std::fs::write(root.join("a.md"), "# A").unwrap();
        std::fs::write(root.join("b.md"), "# B").unwrap();
        let mut entries = Vec::new();
        confined_files::walk_vault_files(&root, &mut |file| {
            if file.relative == "a.md" {
                std::fs::remove_file(root.join("b.md")).unwrap();
            }
            if let Some(metadata) = super::listed_metadata(&file) {
                entries.push((file.relative.to_string(), metadata.len()));
            }
        })
        .unwrap();
        assert_eq!(entries, [("a.md".to_string(), 3)]);
    }

    #[test]
    fn the_watcher_reports_what_a_refresh_reads_and_nothing_under_git() {
        let root_temp = tempfile::tempdir().expect("a temporary folder");
        let root = root_temp.path().join("atlas-watch-filter");
        for dir in [
            "notes/sources",
            "features",
            ".git/objects/ab",
            "node_modules/pkg",
            "capabilities",
            "cache",
        ] {
            std::fs::create_dir_all(root.join(dir)).unwrap();
        }
        for file in [
            "cache/CACHEDIR.TAG",
            "notes/sources/a.pdf",
            "notes/todo.txt",
            ".git/index",
            ".git/objects/ab/cdef.png",
            "node_modules/pkg/logo.png",
            ".DS_Store",
            "capabilities/.draft.png",
        ] {
            std::fs::write(root.join(file), b"x").unwrap();
        }
        let visible = |relative: &str| super::vault_change_is_visible(&root, &root.join(relative));
        for path in [
            "capabilities/a.md",
            ".claude/skills/x.md",
            "assets/diagram.PNG",
            "sources/scan.pdf",
            ".ontology-atlas/activity.jsonl",
            ".ontology-atlas/agent-activity.json",
            ".mcp.json",
            ".codex/config.toml",
            "features",
            "drafts",
            "cache/CACHEDIR.TAG",
        ] {
            assert!(visible(path), "{path} changes what the screen shows");
        }
        for path in [
            ".git",
            ".git/index",
            ".git/objects/ab/cdef.png",
            "node_modules",
            "node_modules/pkg/logo.png",
            "notes/sources/a.pdf",
            "notes/todo.txt",
            ".DS_Store",
            "capabilities/.draft.png",
        ] {
            assert!(!visible(path), "{path} changes nothing on screen");
        }
    }

    #[cfg(unix)]
    #[test]
    fn list_vault_directory_reports_symbolic_links_only_when_asked_and_never_follows_them() {
        use std::os::unix::fs::symlink;

        let nonce = std::time::SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let root_temp = tempfile::tempdir().expect("a temporary folder");
        let root = root_temp
            .path()
            .join(format!("ontology-atlas-list-links-{nonce}"));
        let outside_temp = tempfile::tempdir().expect("a temporary folder");
        let outside = outside_temp
            .path()
            .join(format!("ontology-atlas-list-links-outside-{nonce}"));
        fs::create_dir_all(root.join("wiki/team")).unwrap();
        fs::create_dir_all(&outside).unwrap();
        fs::write(root.join("wiki/plan.md"), "plan").unwrap();
        fs::write(outside.join("secret.md"), "secret").unwrap();
        symlink(outside.join("secret.md"), root.join("wiki/escape.md")).unwrap();
        symlink(&outside, root.join("wiki/elsewhere")).unwrap();
        let root_path = root.to_string_lossy().to_string();

        let named = |entries: Vec<TauriVaultEntry>| {
            entries
                .into_iter()
                .map(|entry| format!("{}:{}", entry.name, entry.kind))
                .collect::<Vec<_>>()
        };
        assert_eq!(
            named(list_vault_directory(root_path.clone(), "wiki".into(), None, None).unwrap()),
            vec!["plan.md:file", "team:directory"]
        );
        assert_eq!(
            named(
                list_vault_directory(root_path.clone(), "wiki".into(), Some(true), None).unwrap()
            ),
            vec![
                "elsewhere:symlink",
                "escape.md:symlink",
                "plan.md:file",
                "team:directory"
            ]
        );

        fs::remove_dir_all(root).ok();
    }
}
