//! The text of one raw source as a screen asks for it: every citable unit, the passage a citation
//! names, or the file's outline. The rules are `raw-source-text`'s; this module reads the bytes,
//! through the same granted-root and containment checks as `vault::read`.

use std::path::Path;

use organization_documents::SOURCE_MAX_BYTES;
use raw_source_text::{
    read_source_outline as outline_of, read_source_passage as passage_of,
    read_whole_source as units_of, ArchiveFault, SourceOutline, SourcePassage, UnitsError,
    WholeSource,
};
use serde::Serialize;

use crate::blocking::run_blocking;
use crate::coded_error::coded;
use crate::{canonical_root, resolve_existing_inside};

/// The file is over [`SOURCE_MAX_BYTES`]; the detail is its size and the limit, in bytes.
const FILE_TOO_LARGE: &str = "source-file-too-large";
/// The file is small enough but its text is not: a ZIP that unpacks, or repeats itself, past what
/// one read keeps.
const TEXT_TOO_LARGE: &str = "source-text-too-large";
/// A DOCX or XLSX that is not one, or is damaged.
const DAMAGED: &str = "source-damaged";
/// The file was written to during every attempt to read it.
const CHANGING: &str = "source-changing";

/// What was read, and the facts of the very bytes it was read from.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SourceReply<T> {
    sha256: String,
    /// Whole milliseconds since 1970, as every vault read gives a file's time.
    mtime_ms: i128,
    byte_length: usize,
    #[serde(flatten)]
    read: T,
}

/// Every citable unit of the source, with no window.
#[tauri::command]
pub(crate) async fn read_source_units(
    root_path: String,
    relative_path: String,
) -> Result<SourceReply<WholeSource>, String> {
    run_blocking(move || read_source(&root_path, &relative_path, units_of)).await
}

/// The passage `anchor` names in the source.
#[tauri::command]
pub(crate) async fn read_source_passage(
    root_path: String,
    relative_path: String,
    anchor: String,
) -> Result<SourceReply<SourcePassage>, String> {
    run_blocking(move || {
        read_source(&root_path, &relative_path, |bytes, extension| {
            passage_of(bytes, extension, &anchor)
        })
    })
    .await
}

/// The source's headings and sheets.
#[tauri::command]
pub(crate) async fn read_source_outline(
    root_path: String,
    relative_path: String,
) -> Result<SourceReply<SourceOutline>, String> {
    run_blocking(move || read_source(&root_path, &relative_path, outline_of)).await
}

fn read_source<T>(
    root_path: &str,
    relative_path: &str,
    read: impl FnOnce(&[u8], &str) -> Result<T, UnitsError>,
) -> Result<SourceReply<T>, String> {
    let snapshot = read_source_bytes(root_path, relative_path)?;
    // The name the caller gave, not the file a link inside the vault leads to, says the format.
    let extension = Path::new(relative_path)
        .file_name()
        .and_then(|name| name.to_str())
        .and_then(|name| name.rsplit_once('.'))
        .map_or(String::new(), |(_, extension)| extension.to_lowercase());
    Ok(SourceReply {
        read: read(&snapshot.bytes, &extension).map_err(|error| coded(code_of(&error), error))?,
        sha256: ::confined_files::sha256_hex(&snapshot.bytes),
        mtime_ms: snapshot.stamp.modified_whole_milliseconds(),
        byte_length: snapshot.bytes.len(),
    })
}

fn code_of(error: &UnitsError) -> &'static str {
    match error {
        UnitsError::WholePastBudget
        | UnitsError::RowPastBudget { .. }
        | UnitsError::Archive(ArchiveFault::PastUnpackBudget { .. }) => TEXT_TOO_LARGE,
        UnitsError::Archive(_) | UnitsError::MissingPart { .. } => DAMAGED,
    }
}

/// One version of the file at `relative_path` below the granted `root_path`, which no `..`, absolute
/// path or link may lead out of.
fn read_source_bytes(
    root_path: &str,
    relative_path: &str,
) -> Result<::confined_files::FileSnapshot, String> {
    let path = resolve_existing_inside(root_path, relative_path)?;
    let vault = ::confined_files::VaultRoot::open(&canonical_root(root_path)?)
        .map_err(|error| error.to_string())?;
    let file = path
        .strip_prefix(vault.path())
        .ok()
        .and_then(|relative| vault.confined_file(relative))
        .ok_or("resolved path must stay inside the selected vault")?;
    // Gone since the containment check, or a folder or a pipe: what a missing file answers.
    let missing = || std::io::Error::from_raw_os_error(2).to_string();
    let refusal = |error: ::confined_files::StableReadError| match error {
        ::confined_files::StableReadError::Unstable => CHANGING.to_string(),
        ::confined_files::StableReadError::Io(error) => error.to_string(),
    };
    // Asked before the read, so a file of any size is refused without being held in memory.
    let size = file.stamp().map_err(refusal)?.ok_or_else(missing)?.size();
    if size > SOURCE_MAX_BYTES {
        return Err(coded(
            FILE_TOO_LARGE,
            format!("{size} > {SOURCE_MAX_BYTES}"),
        ));
    }
    file.read_snapshot().map_err(refusal)?.ok_or_else(missing)
}

#[cfg(test)]
mod tests {
    use serde_json::{json, Value};

    use super::*;
    use crate::test_folder::TestFolder;
    use crate::vault::grants::EnforcedScope;

    const NOTES: &str = "# Fees\n\nCards settle on T+2.\nTransfers settle the same day.\n";

    /// A folder holding a granted vault with `sources/notes.md`, and `outside.md` beside the vault.
    struct Vault {
        folder: TestFolder,
        _scope: EnforcedScope,
    }

    impl Vault {
        fn new() -> Self {
            let folder = TestFolder::canonical("source-text");
            let vault = folder.join("vault");
            std::fs::create_dir_all(vault.join("sources")).unwrap();
            std::fs::write(vault.join("sources/notes.md"), NOTES).unwrap();
            std::fs::write(folder.join("outside.md"), "# Not the vault's\n").unwrap();
            Self {
                _scope: EnforcedScope::granting(std::slice::from_ref(&vault)),
                folder,
            }
        }

        fn root(&self) -> String {
            self.folder.join("vault").to_string_lossy().to_string()
        }

        fn units(&self, relative: &str) -> Result<Value, String> {
            read_source(&self.root(), relative, units_of)
                .map(|reply| serde_json::to_value(reply).unwrap())
        }
    }

    #[test]
    fn source_text_replies_carry_the_facts_of_the_bytes_they_were_read_from() {
        let vault = Vault::new();
        let file = vault.folder.join("vault/sources/notes.md");
        std::fs::File::options()
            .write(true)
            .open(&file)
            .unwrap()
            .set_modified(
                std::time::UNIX_EPOCH + std::time::Duration::from_nanos(978_307_200_123_999_999),
            )
            .unwrap();
        let root = vault.root();
        let relative = "sources/notes.md";
        let passage = read_source(&root, relative, |bytes, extension| {
            passage_of(bytes, extension, "l3")
        });
        let replies = [
            vault.units(relative).unwrap(),
            serde_json::to_value(passage.unwrap()).unwrap(),
            serde_json::to_value(read_source(&root, relative, outline_of).unwrap()).unwrap(),
        ];
        // `printf '# Fees\n\nCards settle on T+2.\nTransfers settle the same day.\n' | shasum -a 256`
        let sha256 = "af48913f7cc36994a47c9b1d1f4f7db8bf1a261d7f29c872f153b1dfcf2d95f7";
        for reply in &replies {
            assert_eq!(reply["sha256"], sha256);
            assert_eq!(reply["byteLength"], NOTES.len());
            assert_eq!(reply["mtimeMs"], 978_307_200_123_i64);
            assert_eq!(reply["format"], "text");
        }
        let [units, passage, outline] = &replies;
        assert_eq!(
            units["units"][1],
            json!({ "anchor": "l3", "text": "Cards settle on T+2.", "kind": "line" })
        );
        assert_eq!(passage["state"], "resolved");
        assert_eq!(passage["cited"][0]["text"], "Cards settle on T+2.");
        assert_eq!(passage["after"][0]["anchor"], "l4");
        assert_eq!(passage["unitCount"], 3);
        assert_eq!(
            outline["headings"],
            json!([{ "anchor": "l1", "title": "Fees" }])
        );
        assert_eq!(outline["unreadable"], false);
    }

    #[test]
    fn source_text_outside_the_granted_vault_is_refused() {
        let vault = Vault::new();
        let absolute = vault
            .folder
            .join("outside.md")
            .to_string_lossy()
            .to_string();
        let inside = vault.folder.join("vault/sources/notes.md");
        for escape in [
            "../outside.md",
            "sources/../../outside.md",
            absolute.as_str(),
            &inside.to_string_lossy(),
        ] {
            let refused = vault.units(escape).unwrap_err();
            assert!(refused.contains("stay inside"), "{escape}: {refused}");
        }
        let ungranted = vault.folder.to_string_lossy().to_string();
        assert_eq!(
            read_source(&ungranted, "outside.md", units_of).unwrap_err(),
            "vault-root-not-granted"
        );
    }

    #[cfg(unix)]
    #[test]
    fn source_text_behind_a_link_that_leaves_the_vault_is_refused() {
        use std::os::unix::fs::symlink;
        let vault = Vault::new();
        let sources = vault.folder.join("vault/sources");
        symlink(vault.folder.join("outside.md"), sources.join("file.md")).unwrap();
        symlink(&*vault.folder, sources.join("folder")).unwrap();
        for escape in ["sources/file.md", "sources/folder/outside.md"] {
            let refused = vault.units(escape).unwrap_err();
            assert!(refused.contains("stay inside"), "{escape}: {refused}");
        }
        // A link that stays inside is read, as every vault read does, in the format of its own name.
        symlink(sources.join("notes.md"), sources.join("table.csv")).unwrap();
        assert_eq!(vault.units("sources/table.csv").unwrap()["format"], "csv");
    }

    #[test]
    fn source_text_of_a_file_over_the_limit_is_refused_with_its_own_code() {
        let vault = Vault::new();
        // Sparse, and zeros: past the limit only its size is asked for.
        let file = std::fs::File::create(vault.folder.join("vault/sources/scan.pdf")).unwrap();
        file.set_len(SOURCE_MAX_BYTES + 1).unwrap();
        assert_eq!(
            vault.units("sources/scan.pdf").unwrap_err(),
            "source-file-too-large: 67108865 > 67108864"
        );
        file.set_len(SOURCE_MAX_BYTES).unwrap();
        let read = vault.units("sources/scan.pdf").unwrap();
        assert_eq!(read["format"], "pdf");
        assert_eq!(read["units"], json!([]));
    }

    #[test]
    fn source_text_that_cannot_be_read_says_which_way() {
        let vault = Vault::new();
        let sources = vault.folder.join("vault/sources");
        std::fs::write(sources.join("broken.docx"), "not a ZIP file, only its name").unwrap();
        let damaged = vault.units("sources/broken.docx").unwrap_err();
        assert!(damaged.starts_with("source-damaged: "), "{damaged}");
        let missing = std::io::Error::from_raw_os_error(2).to_string();
        for absent in ["sources/none.md", "sources"] {
            assert_eq!(vault.units(absent).unwrap_err(), missing, "{absent}");
        }
        for error in [
            UnitsError::WholePastBudget,
            UnitsError::RowPastBudget {
                anchor: "s1r1".into(),
            },
            UnitsError::Archive(ArchiveFault::PastUnpackBudget {
                name: "word/document.xml".into(),
            }),
        ] {
            assert_eq!(code_of(&error), "source-text-too-large", "{error}");
        }
    }
}
