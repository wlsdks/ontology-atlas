//! The text of one raw source as a screen asks for it: every citable unit, or the passage a
//! citation names. The rules are `raw-source-text`'s; this module reads the bytes,
//! through the same granted-root and containment checks as `vault::read`.

use raw_source_text::{
    SourceFile, SourceFormat, SourcePassage, SourceReply, UnitsError, WholeSource,
    read_source_passage as passage_of, read_whole_source as units_of, refuse_past_limit, reply_for,
};

use command_pool::run_blocking;
use granted_vault::GrantedVault;

/// The file was written to during every attempt to read it.
const CHANGING: &str = "source-changing";

/// Every citable unit of the source, with no window.
#[tauri::command]
pub async fn read_source_units(
    root_path: String,
    relative_path: String,
) -> Result<SourceReply<WholeSource>, String> {
    run_blocking(move || read_source(&root_path, &relative_path, units_of)).await
}

/// The passage `anchor` names in the source.
#[tauri::command]
pub async fn read_source_passage(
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

/// The bytes at each end of a PDF that are looked at. PDF readers search backwards for the end mark
/// past whatever follows it (a sector of zeros, a mail program's lines); this is as far as is searched
/// here, since a file cut short holds no end mark however far one looks.
const PDF_END_BYTES: usize = 1024 * 1024;
/// A PDF's header stands near its start: readers allow a few bytes before it.
const PDF_HEADER_BYTES: usize = 8 * 1024;
const PDF_DAMAGED: &str = "source-damaged-pdf: it has no PDF header or no end";

/// Whether a file named `.pdf` starts as a PDF and was written to its end. A download cut short has no
/// end mark, or only the one a PDF made for the web carries near its start, with more objects after
/// it. Nothing else of the file is judged: no crate here reads a PDF's text.
fn is_whole_pdf(ends: &confined_files::FileEnds) -> bool {
    let holds = |bytes: &[u8], mark: &[u8]| bytes.windows(mark.len()).any(|at| at == mark);
    let after_last = |mark: &[u8]| {
        let at = ends.end.windows(mark.len()).rposition(|at| at == mark)?;
        ends.end.get(at + mark.len()..)
    };
    let header = ends.start.get(..PDF_HEADER_BYTES).unwrap_or(&ends.start);
    holds(header, b"%PDF-")
        && after_last(b"%%EOF")
            .or_else(|| after_last(b"startxref"))
            .is_some_and(|rest| !holds(rest, b" obj"))
}

fn read_source<T>(
    root_path: &str,
    relative_path: &str,
    read: impl FnOnce(&[u8], &str) -> Result<T, UnitsError>,
) -> Result<SourceReply<T>, String> {
    let version = read_version(root_path, relative_path)?;
    let file = SourceFile {
        relative_path,
        bytes: &version.bytes,
        byte_length: version.stamp.size(),
        sha256: version.sha256,
        mtime_ms: version.stamp.modified_whole_milliseconds(),
    };
    reply_for(file, read).map_err(|refusal| refusal.to_string())
}

/// One version of a source file.
struct SourceVersion {
    /// Empty when the format has no reader: the file was hashed, and not held.
    bytes: Vec<u8>,
    sha256: String,
    stamp: confined_files::FileStamp,
}

/// A granted folder whose sources are read; each file is checked against it as it is asked for.
pub(crate) struct SourceFolder {
    granted: GrantedVault,
    vault: confined_files::VaultRoot,
    /// Listed once for the request, however many files it opens.
    names: confined_files::NamesOnDisk,
}

impl SourceFolder {
    /// Refuses a folder the person did not grant.
    pub(crate) fn open(root_path: &str) -> Result<Self, String> {
        let granted = GrantedVault::named(root_path)?;
        let vault = granted.open().map_err(|error| error.to_string())?;
        let names = confined_files::NamesOnDisk::of(&vault);
        Ok(Self {
            granted,
            vault,
            names,
        })
    }

    pub(crate) fn path(&self) -> &std::path::Path {
        self.vault.path()
    }

    /// The file at `relative_path` in whichever Unicode form the disk spells it, which no `..`, absolute path or link may lead out of the folder.
    fn file(&self, relative_path: &str) -> Result<confined_files::ConfinedPath, String> {
        self.granted
            .existing_among(&self.names, relative_path)?
            .strip_prefix(self.vault.path())
            .ok()
            .and_then(|relative| self.vault.confined_file(relative))
            .ok_or_else(|| "resolved path must stay inside the selected vault".to_string())
    }

    /// Which version of the file is there now, without opening it.
    pub(crate) fn stamp(&self, relative_path: &str) -> Result<confined_files::FileStamp, String> {
        stamp_of(&self.file(relative_path)?)
    }

    /// One version of the file, its bytes in memory.
    pub(crate) fn snapshot(
        &self,
        relative_path: &str,
    ) -> Result<confined_files::FileSnapshot, String> {
        let file = self.file(relative_path)?;
        // Asked before the read, so a file of any size is refused without being held in memory.
        refuse_past_limit(relative_path, stamp_of(&file)?.size())
            .map_err(|refusal| refusal.to_string())?;
        file.read_snapshot()
            .map_err(read_failure)?
            .ok_or_else(missing)
    }
}

fn stamp_of(file: &confined_files::ConfinedPath) -> Result<confined_files::FileStamp, String> {
    file.stamp().map_err(read_failure)?.ok_or_else(missing)
}

/// Gone since the containment check, or a folder or a pipe: what a missing file answers.
fn missing() -> String {
    std::io::Error::from_raw_os_error(2).to_string()
}

fn read_failure(error: confined_files::StableReadError) -> String {
    match error {
        confined_files::StableReadError::Unstable => CHANGING.to_string(),
        confined_files::StableReadError::Io(error) => error.to_string(),
    }
}

/// One version of the file at `relative_path` below the granted `root_path`.
fn read_version(root_path: &str, relative_path: &str) -> Result<SourceVersion, String> {
    let folder = SourceFolder::open(root_path)?;
    let format = SourceFormat::of_file(relative_path);
    if !format.has_reader() {
        let is_pdf = format == SourceFormat::Pdf;
        let read = folder
            .file(relative_path)?
            .hash_snapshot_if(if is_pdf { PDF_END_BYTES } else { 0 }, &|ends| {
                !is_pdf || is_whole_pdf(ends)
            })
            .map_err(read_failure)?
            .ok_or_else(missing)?;
        let confined_files::HashedIf::Hashed(hash) = read else {
            return Err(PDF_DAMAGED.to_string());
        };
        return Ok(SourceVersion {
            bytes: Vec::new(),
            sha256: hash.sha256,
            stamp: hash.stamp,
        });
    }
    let snapshot = folder.snapshot(relative_path)?;
    Ok(SourceVersion {
        sha256: confined_files::sha256_hex(&snapshot.bytes),
        bytes: snapshot.bytes,
        stamp: snapshot.stamp,
    })
}

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};

    use raw_source_text::SOURCE_MAX_BYTES;

    use super::*;
    use granted_vault::EnforcedScope;
    use test_folder::TestFolder;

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
        ];
        // `printf '# Fees\n\nCards settle on T+2.\nTransfers settle the same day.\n' | shasum -a 256`
        let sha256 = "af48913f7cc36994a47c9b1d1f4f7db8bf1a261d7f29c872f153b1dfcf2d95f7";
        for reply in &replies {
            assert_eq!(reply["sha256"], sha256);
            assert_eq!(reply["byteLength"], NOTES.len());
            assert_eq!(reply["mtimeMs"], 978_307_200_123_i64);
            assert_eq!(reply["format"], "text");
        }
        let [units, passage] = &replies;
        assert_eq!(
            units["units"][1],
            json!({ "anchor": "l3", "text": "Cards settle on T+2.", "kind": "line" })
        );
        assert_eq!(passage["state"], "resolved");
        assert_eq!(passage["cited"][0]["text"], "Cards settle on T+2.");
        assert_eq!(passage["after"][0]["anchor"], "l4");
        assert_eq!(passage["unitCount"], 3);
    }

    /// A page names a file composed; the disk may hold the name decomposed, or the other way round.
    #[test]
    fn a_file_is_read_by_either_form_of_its_name() {
        let vault = Vault::new();
        let forms = [
            "sources/\u{d68c}\u{c758}.md",
            "sources/\u{1112}\u{116c}\u{110b}\u{1174}.md",
        ];
        for on_disk in forms {
            let file = vault.folder.join("vault").join(on_disk);
            std::fs::write(&file, b"minutes").unwrap();
            for asked in forms {
                let source = SourceFolder::open(&vault.root()).unwrap();
                assert_eq!(source.snapshot(asked).unwrap().bytes, b"minutes");
            }
            std::fs::remove_file(file).unwrap();
        }
    }

    /// macOS and Linux allow a backslash in a name, and a badly made archive brings such files.
    #[cfg(unix)]
    #[test]
    fn a_backslash_in_a_name_asked_for_is_a_letter_and_never_a_folder() {
        tempfile::allow_names_windows_cannot_have();
        let vault = Vault::new();
        let sources = vault.folder.join("vault/sources");
        std::fs::create_dir(sources.join("x")).unwrap();
        let asked = ["x\\a.txt", "x\\\u{d68c}.txt"];
        for name in asked {
            std::fs::write(sources.join(name), b"the one asked for").unwrap();
        }
        // First alone, then beside the file a replaced backslash would lead to.
        for beside in [false, true] {
            if beside {
                std::fs::write(sources.join("x/a.txt"), b"another").unwrap();
                std::fs::write(sources.join("x/\u{d68c}.txt"), b"another").unwrap();
            }
            for name in asked {
                let source = SourceFolder::open(&vault.root()).unwrap();
                let read = source.snapshot(&format!("sources/{name}")).unwrap();
                assert_eq!(read.bytes, b"the one asked for", "{name}");
            }
        }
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
        let file = std::fs::File::create(vault.folder.join("vault/sources/rates.csv")).unwrap();
        file.set_len(SOURCE_MAX_BYTES + 1).unwrap();
        assert_eq!(
            vault.units("sources/rates.csv").unwrap_err(),
            "source-file-too-large: 104857601 > 104857600"
        );
    }

    #[test]
    fn source_text_of_a_format_with_no_reader_is_answered_at_any_size() {
        let vault = Vault::new();
        let path = vault.folder.join("vault/sources/scan.raw");
        std::fs::File::create(path)
            .unwrap()
            .set_len(SOURCE_MAX_BYTES + 1)
            .unwrap();
        let root = vault.root();
        let reply = read_source(&root, "sources/scan.raw", |bytes, extension| {
            assert!(bytes.is_empty(), "the file was held in memory");
            passage_of(bytes, extension, "p2")
        });
        let reply = serde_json::to_value(reply.unwrap()).unwrap();
        assert_eq!(reply["format"], "binary");
        assert_eq!(reply["state"], "no-text");
        assert_eq!(reply["byteLength"], SOURCE_MAX_BYTES + 1);
        // `head -c 104857601 /dev/zero | shasum -a 256`
        let sha256 = "7f12a2ac8cc123711b92c20e22583eaa49582c52a8c1f3050f81dd1aa6591007";
        assert_eq!(reply["sha256"], sha256);
    }

    #[test]
    fn a_pdf_without_its_header_or_its_end_is_named_damaged() {
        let vault = Vault::new();
        let file = vault.folder.join("vault/sources/plan.pdf");
        let whole = [
            &b"%PDF-1.7\n"[..],
            &vec![b'x'; 20_000],
            b"\nstartxref\n9\n%%EOF\n",
        ]
        .concat();
        let cut_short = &whole[..15_000];
        let padded = [&whole[..], &vec![0; 300_000]].concat();
        // A PDF made for the web ends its first page with a mark of its own.
        let first_page_only = [&whole[..], b"12 0 obj\n<< /Length 9 >>\nstream\nxx"].concat();
        for (bytes, is_whole) in [
            (&whole[..], true),
            (&padded, true),
            (b"%PDF-1.4 %%EOF", true),
            (cut_short, false),
            (&first_page_only, false),
            (b"<html>Sign in</html>", false),
            (b"", false),
        ] {
            std::fs::write(&file, bytes).unwrap();
            let read = vault.units("sources/plan.pdf");
            let expected = if is_whole {
                Ok("pdf")
            } else {
                Err(PDF_DAMAGED)
            };
            let told = read.as_ref().map(|reply| reply["format"].as_str().unwrap());
            assert_eq!(told.map_err(|refused| &**refused), expected);
        }
    }

    /// Sparse, and past what a machine hashes in a minute: only a read of its ends can answer.
    #[cfg(unix)]
    #[test]
    fn a_huge_pdf_without_its_end_is_named_damaged_from_its_two_ends() {
        use std::io::Write;
        let vault = Vault::new();
        let path = vault.folder.join("vault/sources/huge.pdf");
        let mut file = std::fs::File::create(path).unwrap();
        file.write_all(b"%PDF-1.7\n").unwrap();
        file.set_len(1 << 40).unwrap();
        assert_eq!(vault.units("sources/huge.pdf").unwrap_err(), PDF_DAMAGED);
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
    }
}
