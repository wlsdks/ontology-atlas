//! App-owned append-only diagnostic Markdown. A model cannot choose a path,
//! replace a prior run, or use this command to write an ontology concept.

use ::confined_files::frontmatter_tag_is_newer;
use analysis_archive_format::{
    ARCHIVE_DIRECTORY, MAX_RECORD_BYTES, is_record_file_name, is_uuid_v4,
};
use serde::Serialize;
use std::fs;
use std::io::{Read, Write};
#[cfg(windows)]
use std::path::Path;

const ANALYSIS_SCHEMA: &str = "atlas-analysis/v1";

fn validate_file_name(name: &str) -> Result<(), String> {
    if is_record_file_name(name) {
        Ok(())
    } else {
        Err("invalid analysis file name".into())
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AppendResult {
    pub file_name: String,
    pub created: bool,
}

fn header_string(content: &str, key: &str) -> Result<String, String> {
    let header = content
        .strip_prefix("---\n")
        .and_then(|rest| rest.split_once("\n---\n").map(|(header, _)| header))
        .ok_or_else(|| "analysis metadata is missing".to_string())?;
    let prefix = format!("{key}: ");
    let mut matching = header.lines().filter_map(|line| line.strip_prefix(&prefix));
    let value = matching
        .next()
        .ok_or_else(|| format!("analysis metadata is missing {key}"))?;
    if matching.next().is_some() {
        return Err(format!("analysis metadata repeats {key}"));
    }
    serde_json::from_str::<String>(value).map_err(|_| format!("invalid analysis {key}"))
}

fn validate_envelope(file_name: &str, content: &str) -> Result<(), String> {
    validate_file_name(file_name)?;
    if content.len() > MAX_RECORD_BYTES {
        return Err("analysis record exceeds the supported byte budget".into());
    }
    if header_string(content, "analysis_schema")? != ANALYSIS_SCHEMA {
        return Err("unsupported analysis schema".into());
    }
    if !matches!(
        header_string(content, "record_type")?.as_str(),
        "run" | "review"
    ) {
        return Err("unsupported analysis record type".into());
    }
    let id = header_string(content, "id")?;
    if !is_uuid_v4(&id) {
        return Err("analysis id must be a UUIDv4".into());
    }
    let created_at = header_string(content, "created_at")?;
    let parsed = crate::rfc3339::Timestamp::parse(&created_at)
        .ok_or_else(|| "invalid analysis creation time".to_string())?;
    if parsed.to_millis_text() != created_at {
        return Err("analysis creation time must be an exact UTC timestamp".into());
    }
    let expected = format!("{}-{id}.md", created_at.replace([':', '.'], "-"));
    if file_name != expected {
        return Err("analysis file name must match its generated identity".into());
    }
    Ok(())
}

#[tauri::command]
pub(crate) async fn append_analysis_record(
    root_path: String,
    file_name: String,
    content: String,
) -> Result<AppendResult, String> {
    crate::blocking::run_blocking(move || append_after_open(&root_path, file_name, &content, || {}))
        .await
}

#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]
#[tauri::command(async)]
pub(crate) fn read_analysis_record_text(
    root_path: String,
    file_name: String,
) -> Result<String, String> {
    crate::blocking::in_place(|| {
        let text = read_record(&root_path, &file_name)?;
        if frontmatter_tag_is_newer(&text, "analysis_schema", ANALYSIS_SCHEMA) {
            return Err(format!("written-by-newer-atlas: {file_name}"));
        }
        Ok(text)
    })
}

#[cfg(not(unix))]
fn read_record(root_path: &str, file_name: &str) -> Result<String, String> {
    read_portable_record(root_path, file_name)
}

#[cfg(unix)]
fn read_record(root_path: &str, file_name: &str) -> Result<String, String> {
    validate_file_name(file_name)?;
    let root = super::canonical_root(root_path)?;
    let parent =
        crate::confined_files::open_absolute_directory_no_follow(&root.join(ARCHIVE_DIRECTORY))?;
    let name = std::ffi::CString::new(file_name).map_err(|error| error.to_string())?;
    let mut file = crate::directory_handles::open_file_at(&parent, name.as_c_str())
        .map_err(|(_, error)| error.to_string())?;
    let metadata = file.metadata().map_err(|error| error.to_string())?;
    if !metadata.is_file() || metadata.len() > MAX_RECORD_BYTES as u64 {
        return Err("analysis record is not a bounded regular file".into());
    }
    let mut text = String::new();
    (&mut file)
        .take((MAX_RECORD_BYTES + 1) as u64)
        .read_to_string(&mut text)
        .map_err(|error| error.to_string())?;
    if text.len() > MAX_RECORD_BYTES {
        return Err("analysis record exceeds the supported byte budget".into());
    }
    let after = file.metadata().map_err(|error| error.to_string())?;
    if after.len() != metadata.len() || after.modified().ok() != metadata.modified().ok() {
        return Err("analysis record changed while it was read".into());
    }
    Ok(text)
}

// Compile and exercise the Windows fallback in every platform's tests as well.
#[cfg(any(not(unix), test))]
fn read_portable_record(root_path: &str, file_name: &str) -> Result<String, String> {
    validate_file_name(file_name)?;
    let root = super::canonical_root(root_path)?;
    let mut component = root;
    for name in [".ontology-atlas", "analyses", file_name] {
        component.push(name);
        if fs::symlink_metadata(&component)
            .map_err(|error| error.to_string())?
            .file_type()
            .is_symlink()
        {
            return Err("analysis record path must not contain symlinks".into());
        }
    }
    let target =
        super::resolve_existing_inside(root_path, &format!("{ARCHIVE_DIRECTORY}/{file_name}"))?;
    let mut file = fs::File::open(target).map_err(|error| error.to_string())?;
    let metadata = file.metadata().map_err(|error| error.to_string())?;
    if !metadata.is_file() || metadata.len() > MAX_RECORD_BYTES as u64 {
        return Err("analysis record is not a bounded regular file".into());
    }
    let mut text = String::new();
    (&mut file)
        .take((MAX_RECORD_BYTES + 1) as u64)
        .read_to_string(&mut text)
        .map_err(|error| error.to_string())?;
    if text.len() > MAX_RECORD_BYTES {
        return Err("analysis record exceeds the supported byte budget".into());
    }
    let after = file.metadata().map_err(|error| error.to_string())?;
    if after.len() != metadata.len() || after.modified().ok() != metadata.modified().ok() {
        return Err("analysis record changed while it was read".into());
    }
    Ok(text)
}

#[expect(
    clippy::disallowed_methods,
    reason = "the vault was granted where its command began"
)]
fn append_after_open(
    root_path: &str,
    file_name: String,
    content: &str,
    after_open: impl FnOnce(),
) -> Result<AppendResult, String> {
    validate_envelope(&file_name, content)?;
    let root = super::canonical_root(root_path)?;
    if let Some(reason) = super::vault_root_rejection(&root) {
        return Err(format!("vault root is not eligible: {reason}"));
    }
    let relative = format!("{ARCHIVE_DIRECTORY}/{file_name}");
    #[cfg_attr(
        not(unix),
        expect(
            clippy::redundant_clone,
            reason = "the Unix write below reads `root` again"
        )
    )]
    let sidecar = ::confined_files::VaultSidecar::of_real_path(root.clone());
    sidecar.create_folder().map_err(|error| error.to_string())?;

    #[cfg(unix)]
    let created = {
        use std::os::unix::fs::MetadataExt;

        let root_handle = crate::confined_files::open_absolute_directory_no_follow(&root)?;
        let (parent, name) = crate::confined_files::open_entry_parent(&root_handle, &relative)?;
        after_open();
        // The FD pins the destination. A replaced name must not be reported as
        // the file we wrote, even when the old directory is still inside the vault.
        let pinned = parent.metadata().map_err(|error| error.to_string())?;
        let named_path = root.join(ARCHIVE_DIRECTORY);
        let named = fs::symlink_metadata(&named_path).map_err(|error| error.to_string())?;
        if named.file_type().is_symlink()
            || named.dev() != pinned.dev()
            || named.ino() != pinned.ino()
        {
            return Err("analysis directory changed before append".into());
        }
        publish_exclusively(&parent, &name, content)?
    };

    #[cfg(windows)]
    let created = {
        let directory = super::resolve_directory_target_inside(root_path, ARCHIVE_DIRECTORY)?;
        crate::vault::scope::create_directory_inside(root_path, &directory)?;
        let target = super::resolve_write_target_inside(root_path, &relative)?;
        after_open();
        publish_held(&target, content)?
    };

    Ok(AppendResult { file_name, created })
}

#[cfg(unix)]
fn existing_matches(
    parent: &fs::File,
    name: &std::ffi::CStr,
    contents: &str,
) -> Result<bool, String> {
    let mut file = crate::directory_handles::open_file_at(parent, name)
        .map_err(|_| "existing analysis record cannot be read safely".to_string())?;
    let metadata = file.metadata().map_err(|error| error.to_string())?;
    if !metadata.is_file() || metadata.len() != contents.len() as u64 {
        return Err("analysis identity conflict; the existing record was preserved".into());
    }
    let mut existing = String::new();
    (&mut file)
        .take((MAX_RECORD_BYTES + 1) as u64)
        .read_to_string(&mut existing)
        .map_err(|error| error.to_string())?;
    if existing != contents {
        return Err("analysis identity conflict; the existing record was preserved".into());
    }
    Ok(false)
}

#[cfg(unix)]
fn publish_exclusively(
    parent: &fs::File,
    name: &std::ffi::CStr,
    contents: &str,
) -> Result<bool, String> {
    use crate::directory_handles::{create_new_file_at, link_at, remove_file_at};
    use std::os::unix::fs::MetadataExt;
    let temporary_name =
        std::ffi::CString::new(temporary_name()).map_err(|error| error.to_string())?;
    let mut temporary = create_new_file_at(parent, temporary_name.as_c_str(), 0o600)
        .map_err(|error| error.to_string())?;
    let result = (|| -> Result<bool, String> {
        if temporary
            .metadata()
            .map_err(|error| error.to_string())?
            .nlink()
            != 1
        {
            return Err("analysis temporary identity changed".into());
        }
        temporary
            .write_all(contents.as_bytes())
            .map_err(|error| error.to_string())?;
        temporary.sync_all().map_err(|error| error.to_string())?;
        if temporary
            .metadata()
            .map_err(|error| error.to_string())?
            .nlink()
            != 1
        {
            return Err("analysis temporary identity changed".into());
        }
        // linkat publishes a complete inode and cannot replace an existing name.
        match link_at(parent, &temporary_name, name) {
            Ok(()) => {
                parent.sync_all().map_err(|error| error.to_string())?;
                Ok(true)
            }
            Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => {
                existing_matches(parent, name, contents)
            }
            Err(error) => Err(error.to_string()),
        }
    })();
    let removed = remove_file_at(parent, &temporary_name);
    if removed.is_err() && result.is_ok() {
        return Err("analysis temporary cleanup failed; retry the same record".into());
    }
    result
}

/// The vault-open sweep removes a leftover only under a name it recognises.
#[cfg(any(unix, test))]
fn temporary_name() -> String {
    ::confined_files::next_create_temporary_name()
}

/// Windows lacks `openat`: the record's folder is held open and checked on its handle, and the
/// record is created through it, never over a name already taken, so a junction swapped in after
/// the path was resolved carries nothing out of the vault. A taken name is read while the folder
/// is held, so it cannot be moved away meanwhile.
#[cfg(windows)]
fn publish_held(target: &Path, contents: &str) -> Result<bool, String> {
    let (folder, name) = crate::vault::scope::held_parent(target)?;
    let created = folder
        .create_file_with(name, |file| file.write_all(contents.as_bytes()))
        .map_err(|error| error.to_string())?;
    if created == ::confined_files::Created::New {
        return Ok(true);
    }
    let metadata = fs::symlink_metadata(target).map_err(|error| error.to_string())?;
    if !metadata.is_file()
        || metadata.len() != contents.len() as u64
        || fs::read_to_string(target).map_err(|error| error.to_string())? != contents
    {
        return Err("analysis identity conflict; the existing record was preserved".into());
    }
    drop(folder);
    Ok(false)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A save cut short at quit leaves this file; the next vault open must remove it.
    #[test]
    fn a_leftover_archive_temporary_is_removed_by_the_vault_open_sweep() {
        let root_temp = tempfile::tempdir().expect("a temporary folder");
        let root = root_temp.path().join(format!(
            "atlas-analysis-leftover-{}-{}",
            std::process::id(),
            temporary_name()
        ));
        let leftover = root.join(ARCHIVE_DIRECTORY).join(temporary_name());
        fs::create_dir_all(leftover.parent().unwrap()).unwrap();
        fs::write(&leftover, "partial").unwrap();
        let root = crate::verbatim::canonicalize(root).unwrap();
        let later = std::time::SystemTime::now()
            + crate::vault::temporary_files::sweep::STALE_AFTER
            + std::time::Duration::from_secs(1);
        let removed = crate::vault::temporary_files::sweep::sweep_stale_temporaries(
            &root,
            later,
            crate::vault::temporary_files::sweep::STALE_AFTER,
        );
        assert_eq!(removed, 1);
    }

    /// Shadows the command so each test also drives its blocking-pool dispatch.
    fn append_analysis_record(
        root_path: String,
        file_name: String,
        content: String,
    ) -> Result<AppendResult, String> {
        tauri::async_runtime::block_on(super::append_analysis_record(root_path, file_name, content))
    }

    fn fixture() -> (crate::test_folder::TestFolder, String, String) {
        let root = crate::test_folder::TestFolder::new("analysis");
        let name = "2026-09-05T08-00-00-000Z-95f4ba81-41f7-483b-a617-2a4be815be32.md".to_string();
        let body = "---\nanalysis_schema: \"atlas-analysis/v1\"\nrecord_type: \"run\"\nid: \"95f4ba81-41f7-483b-a617-2a4be815be32\"\ncreated_at: \"2026-09-05T08:00:00.000Z\"\n---\nOriginal answer\n".to_string();
        (root, name, body)
    }

    #[test]
    fn a_newer_analysis_record_is_kept_as_it_is() {
        let newer = include_str!("../tests/fixtures/format-plus-one/analysis-record.md");
        let (root, name, body) = fixture();
        let path = root.to_string_lossy().to_string();
        let record = root.join(ARCHIVE_DIRECTORY).join(&name);
        fs::create_dir_all(record.parent().unwrap()).unwrap();
        fs::write(&record, newer).unwrap();

        assert!(append_analysis_record(path.clone(), name.clone(), body).is_err());
        assert_eq!(fs::read_to_string(&record).unwrap(), newer);
        let refused = read_analysis_record_text(path, name).unwrap_err();
        assert!(refused.starts_with("written-by-newer-atlas"), "{refused}");
    }

    #[test]
    fn append_is_create_only_and_identical_retries_are_idempotent() {
        let (root, name, body) = fixture();
        let path = root.to_string_lossy().to_string();
        assert!(
            append_analysis_record(path.clone(), name.clone(), body.clone())
                .unwrap()
                .created
        );
        assert!(
            !append_analysis_record(path.clone(), name.clone(), body.clone())
                .unwrap()
                .created
        );
        assert!(
            append_analysis_record(path, name.clone(), body.replace("Original", "Modified"))
                .is_err()
        );
        assert_eq!(
            fs::read_to_string(root.join(ARCHIVE_DIRECTORY).join(name)).unwrap(),
            body
        );
        assert_eq!(
            fs::read_dir(root.join(ARCHIVE_DIRECTORY)).unwrap().count(),
            1
        );
        assert_eq!(
            read_analysis_record_text(root.to_string_lossy().to_string(), analysis_name()).unwrap(),
            body
        );
        fs::remove_dir_all(root).unwrap();
    }

    fn analysis_name() -> String {
        "2026-09-05T08-00-00-000Z-95f4ba81-41f7-483b-a617-2a4be815be32.md".into()
    }

    #[test]
    fn portable_reader_uses_confined_existing_paths_and_a_bounded_payload() {
        let (root, name, body) = fixture();
        let path = root.to_string_lossy().to_string();
        assert!(read_portable_record(&path, &name).is_err());
        assert!(!root.join(".ontology-atlas").exists());
        append_analysis_record(path.clone(), name.clone(), body.clone()).unwrap();
        assert_eq!(read_portable_record(&path, &name).unwrap(), body);
        assert!(read_portable_record(&path, &format!("../{name}")).is_err());
        fs::write(
            root.join(ARCHIVE_DIRECTORY).join(&name),
            vec![b'x'; MAX_RECORD_BYTES + 1],
        )
        .unwrap();
        assert!(read_portable_record(&path, &name).is_err());
        fs::remove_dir_all(root).unwrap();
    }

    /// The file behind the link is a record that reads, so only the link is refused.
    #[cfg(unix)]
    #[test]
    fn no_reader_follows_a_linked_record_even_inside_the_vault() {
        let (root, name, body) = fixture();
        let record = root.join(ARCHIVE_DIRECTORY).join(&name);
        fs::create_dir_all(root.join(ARCHIVE_DIRECTORY)).unwrap();
        fs::write(&record, &body).unwrap();
        let path = root.to_string_lossy().into_owned();
        let read = || {
            [
                read_analysis_record_text(path.clone(), name.clone()),
                read_portable_record(&path, &name),
            ]
        };
        assert_eq!(read(), [Ok(body.clone()), Ok(body)]);
        fs::rename(&record, root.join("original.md")).unwrap();
        std::os::unix::fs::symlink(root.join("original.md"), &record).unwrap();
        assert_eq!(read().map(|text| text.is_err()), [true, true]);
    }

    #[test]
    fn record_reads_do_not_create_directories_and_bound_the_payload() {
        let (root, name, body) = fixture();
        assert!(
            read_analysis_record_text(root.to_string_lossy().to_string(), name.clone()).is_err()
        );
        assert!(!root.join(".ontology-atlas").exists());
        append_analysis_record(root.to_string_lossy().to_string(), name.clone(), body).unwrap();
        fs::write(
            root.join(ARCHIVE_DIRECTORY).join(&name),
            vec![b'x'; MAX_RECORD_BYTES + 1],
        )
        .unwrap();
        assert!(read_analysis_record_text(root.to_string_lossy().to_string(), name).is_err());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn generated_name_and_envelope_are_required_before_any_write() {
        let (root, name, body) = fixture();
        assert!(
            append_analysis_record(
                root.to_string_lossy().to_string(),
                format!("../{name}"),
                body.clone()
            )
            .is_err()
        );
        assert!(
            append_analysis_record(
                root.to_string_lossy().to_string(),
                name,
                body.replace("atlas-analysis/v1", "unknown")
            )
            .is_err()
        );
        assert!(!root.join(ARCHIVE_DIRECTORY).exists());
        fs::remove_dir_all(root).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn symlink_archive_and_replaced_parent_cannot_redirect_append() {
        use std::os::unix::fs::symlink;
        let (root, name, body) = fixture();
        let outside = root.join("outside");
        fs::create_dir_all(&outside).unwrap();
        fs::create_dir_all(root.join(".ontology-atlas")).unwrap();
        symlink(&outside, root.join(ARCHIVE_DIRECTORY)).unwrap();
        assert!(
            append_analysis_record(
                root.to_string_lossy().to_string(),
                name.clone(),
                body.clone()
            )
            .is_err()
        );
        fs::remove_file(root.join(ARCHIVE_DIRECTORY)).unwrap();
        fs::create_dir(root.join(ARCHIVE_DIRECTORY)).unwrap();
        let moved = root.join("original-analyses");
        let result =
            append_after_open(root.to_string_lossy().as_ref(), name.clone(), &body, || {
                fs::rename(root.join(ARCHIVE_DIRECTORY), &moved).unwrap();
                symlink(&outside, root.join(ARCHIVE_DIRECTORY)).unwrap();
            });
        assert!(result.is_err());
        assert!(!outside.join(name).exists());
        assert_eq!(fs::read_dir(moved).unwrap().count(), 0);
        fs::remove_dir_all(root).unwrap();
    }

    /// A junction swapped in for the archive folder after its path was checked: the append is
    /// refused, and nothing reaches the folder the junction leads to.
    #[cfg(windows)]
    #[test]
    fn on_windows_a_junction_swapped_in_after_the_check_is_refused_outside() {
        use crate::test_folder::{carried_out, swap_in_junction};
        let (root, name, body) = fixture();
        let archive = root.join(ARCHIVE_DIRECTORY);
        let outside = root.join("outside");
        fs::create_dir_all(&archive).unwrap();
        fs::create_dir_all(&outside).unwrap();

        let result = append_after_open(root.to_string_lossy().as_ref(), name, &body, || {
            swap_in_junction(&archive, &root.join("original-analyses"), &outside);
        });

        assert_eq!(
            carried_out(&archive, &outside),
            Vec::<std::ffi::OsString>::new()
        );
        assert_eq!(
            result.map(|appended| appended.created),
            Err("resolved path must stay inside the selected vault".to_string())
        );
    }
}
