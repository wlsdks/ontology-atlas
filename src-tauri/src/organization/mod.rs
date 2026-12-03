//! The organization folder's commands: the Organization screen's one read, the judge of an
//! agent's write, a person's ruling and its Undo, and the read log. The rules are
//! `organization_documents`; reads run on the folder's read pool, and every write goes through
//! the path a person's save takes, checked against the version that was read.

use std::collections::BTreeSet;

use confined_files::VaultRoot;
use organization_documents::{
    append_read_entry, judge_write, overview, read_folder, read_sources,
    refuse_outside_organization, restore_ruled_out, rule_out, Overview, Problem, RulingRefusal,
    READ_LOG_PATH, READ_LOG_SLUG,
};

use crate::coded_error::coded;
use crate::open_vault::pool::{run_on, Pool};
use crate::vault::create::create_vault_text_file;
use crate::vault::scope::canonical_root;
use crate::vault::write::write_vault_text_file;

/// The file changed on disk between the read a write was made from and the write: read again.
const FILE_CHANGED: &str = "organization-file-changed";
/// The file is not UTF-8 text, so it is not rewritten.
const NOT_UTF8: &str = "organization-not-utf8";
const NOT_A_DOCUMENT: &str = "organization-not-a-document";
const RULING_REFUSED: &str = "organization-ruling-refused";

fn open(root_path: &str) -> Result<VaultRoot, String> {
    let root = canonical_root(root_path)?;
    VaultRoot::open(&root).map_err(|error| error.to_string())
}

/// A file's text and the modification time (whole milliseconds) a write is checked against.
struct ReadText {
    text: String,
    last_modified: f64,
}

/// The text of the vault file `slug` names, `None` when nothing is there. A file that is not
/// UTF-8 is refused, so no write is ever made from a lossy reading of it.
fn read_text(vault: &VaultRoot, slug: &str) -> Result<Option<ReadText>, String> {
    let file = vault.read_path(slug).map_err(|error| error.to_string())?;
    let Some(snapshot) = file.read_snapshot().map_err(|error| error.to_string())? else {
        return Ok(None);
    };
    let last_modified = snapshot.stamp.modified_whole_milliseconds() as f64;
    let text = String::from_utf8(snapshot.bytes).map_err(|_| coded(NOT_UTF8, slug))?;
    Ok(Some(ReadText {
        text,
        last_modified,
    }))
}

fn ruling_error(refusal: RulingRefusal) -> String {
    match refusal {
        RulingRefusal::NotAnOrganizationDocument(slug) => coded(NOT_A_DOCUMENT, slug),
        other => coded(RULING_REFUSED, other),
    }
}

/// A write prepared from one read: the new text, how many claims it changes, and the version of
/// the file it was made from (`None` for a file that was not there).
struct PreparedWrite {
    relative_path: String,
    text: String,
    changed: usize,
    read_version: Option<f64>,
}

/// Writes `prepared` when it changes anything, refusing it when the file is no longer the version
/// it was made from. Answers how many claims it changed.
async fn write_prepared(root_path: String, prepared: PreparedWrite) -> Result<usize, String> {
    if prepared.changed == 0 {
        return Ok(0);
    }
    let changed_on_disk = || coded(FILE_CHANGED, &prepared.relative_path);
    match prepared.read_version {
        Some(version) => {
            write_vault_text_file(
                root_path,
                prepared.relative_path.clone(),
                prepared.text,
                Some(version),
            )
            .await
            .map_err(|error| {
                if error.starts_with("Vault conflict") {
                    changed_on_disk()
                } else {
                    error
                }
            })?;
        }
        None => {
            let created =
                create_vault_text_file(root_path, prepared.relative_path.clone(), prepared.text)
                    .await?;
            if !created {
                return Err(changed_on_disk());
            }
        }
    }
    Ok(prepared.changed)
}

/// The Organization screen's value for the granted folder at `root_path` on `today`. A document
/// that cannot be read is counted in the answer; only a folder that is not granted fails the call.
#[tauri::command]
pub(crate) async fn organization_overview(
    root_path: String,
    today: String,
) -> Result<Overview, String> {
    let vault = open(&root_path)?;
    Ok(run_on(Pool::Read, move || {
        Ok(overview(&read_folder(&vault), &today))
    })
    .await?)
}

/// The problems of an agent writing `text` at the vault path `path`; empty when it may.
#[tauri::command]
pub(crate) async fn organization_judge_write(
    root_path: String,
    path: String,
    text: String,
) -> Result<Vec<Problem>, String> {
    let vault = open(&root_path)?;
    Ok(run_on(Pool::Read, move || {
        let folder = read_folder(&vault);
        let on_disk = path
            .strip_suffix(".md")
            .and_then(|slug| read_text(&vault, slug).ok().flatten());
        Ok(judge_write(
            &path,
            &text,
            on_disk.as_ref().map(|read| read.text.as_str()),
            &folder,
            |cited| read_sources(&vault, cited),
        ))
    })
    .await?)
}

/// The ruling of `says` on `slug` as `answer`, made from one read of the document.
fn prepare_rule(
    vault: &VaultRoot,
    slug: &str,
    says: &str,
    answer: &str,
    today: &str,
) -> Result<PreparedWrite, String> {
    refuse_outside_organization(slug).map_err(ruling_error)?;
    let read = read_text(vault, slug)?
        .ok_or_else(|| ruling_error(RulingRefusal::NoDocument(slug.to_string())))?;
    let folder = read_folder(vault);
    let folder_text = folder
        .document(slug)
        .map(|document| document.document.raw.as_str());
    if folder_text != Some(read.text.as_str()) {
        return Err(coded(FILE_CHANGED, format!("{slug}.md")));
    }
    let ruled = rule_out(&folder, slug, says, answer, today).map_err(ruling_error)?;
    Ok(PreparedWrite {
        relative_path: format!("{slug}.md"),
        text: ruled.text,
        changed: ruled.changed,
        read_version: Some(read.last_modified),
    })
}

/// The Undo of the rulings of `says` on `slug`, made from one read of the document.
fn prepare_restore(vault: &VaultRoot, slug: &str, says: &str) -> Result<PreparedWrite, String> {
    refuse_outside_organization(slug).map_err(ruling_error)?;
    let read = read_text(vault, slug)?
        .ok_or_else(|| ruling_error(RulingRefusal::NoDocument(slug.to_string())))?;
    let restored = restore_ruled_out(slug, &read.text, says).map_err(ruling_error)?;
    Ok(PreparedWrite {
        relative_path: format!("{slug}.md"),
        text: restored.text,
        changed: restored.changed,
        read_version: Some(read.last_modified),
    })
}

/// The read log with one entry appended, made from one read of it.
fn prepare_log_entry(
    vault: &VaultRoot,
    sources: &[String],
    writer: &str,
    at: &str,
) -> Result<PreparedWrite, String> {
    let read = read_text(vault, READ_LOG_SLUG)?;
    Ok(PreparedWrite {
        relative_path: READ_LOG_PATH.to_string(),
        text: append_read_entry(
            read.as_ref().map(|read| read.text.as_str()),
            at,
            sources,
            writer,
        ),
        changed: 1,
        read_version: read.map(|read| read.last_modified),
    })
}

/// Says `answer` is how it is for `says` on the document `slug`: every other standing answer is
/// ruled out on `today`. Answers how many claims were ruled out.
#[tauri::command]
pub(crate) async fn organization_rule(
    root_path: String,
    slug: String,
    says: String,
    answer: String,
    today: String,
) -> Result<usize, String> {
    let vault = open(&root_path)?;
    let prepared = run_on(Pool::Read, move || {
        Ok(prepare_rule(&vault, &slug, &says, &answer, &today))
    })
    .await??;
    write_prepared(root_path, prepared).await
}

/// Undoes the rulings of `says` on the document `slug`. Answers how many claims were restored.
#[tauri::command]
pub(crate) async fn organization_restore(
    root_path: String,
    slug: String,
    says: String,
) -> Result<usize, String> {
    let vault = open(&root_path)?;
    let prepared = run_on(Pool::Read, move || {
        Ok(prepare_restore(&vault, &slug, &says))
    })
    .await??;
    write_prepared(root_path, prepared).await
}

/// Appends one entry to `organization/_log.md`: `sources` were read at `at` by `writer`.
#[tauri::command]
pub(crate) async fn organization_log_read(
    root_path: String,
    sources: Vec<String>,
    writer: String,
    at: String,
) -> Result<(), String> {
    let vault = open(&root_path)?;
    let unique: BTreeSet<String> = sources.into_iter().collect();
    let sources: Vec<String> = unique.into_iter().collect();
    let prepared = run_on(Pool::Read, move || {
        Ok(prepare_log_entry(&vault, &sources, &writer, &at))
    })
    .await??;
    write_prepared(root_path, prepared).await.map(|_| ())
}

#[cfg(test)]
mod tests {
    use std::path::{Path, PathBuf};
    use std::time::{Duration, UNIX_EPOCH};

    use super::*;
    use crate::vault::grants::EnforcedScope;
    use tauri::async_runtime::block_on;

    const RULED_DOCUMENT: &str = "---\ntype: decision\ntitle: Threshold\nsummary: When.\nclaims:\n  - says: threshold\n    value: 500\n    basis: written\n    when: 2025-06-01\n    source: sources/manual.md\n    quote: \"above 500\"\n  - says: threshold\n    value: 700\n    basis: seen\n    when: 2026-11-20\n    source: sources/manual.md\n    quote: \"now 700\"\n---\n\n## Summary\n\n## Open questions\n\n## My reading\n";
    const SLUG: &str = "organization/decisions/threshold";

    /// A granted folder holding one decision and two sources, removed when dropped. Every file
    /// is dated long ago, so a write made during the test always moves its modification time.
    struct Folder {
        base: PathBuf,
        vault: PathBuf,
        _scope: EnforcedScope,
    }

    impl Folder {
        fn plant(name: &str) -> Self {
            let base = std::env::temp_dir()
                .join(format!("atlas-organization-{name}-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&base);
            let vault = base.join("vault");
            std::fs::create_dir_all(vault.join("organization/decisions")).unwrap();
            std::fs::create_dir_all(vault.join("sources")).unwrap();
            std::fs::create_dir_all(base.join("elsewhere")).unwrap();
            std::fs::write(vault.join("sources/manual.md"), "above 500, and now 700.\n").unwrap();
            std::fs::write(vault.join("sources/unread.md"), "nothing cited\n").unwrap();
            let vault = std::fs::canonicalize(vault).unwrap();
            let folder = Self {
                _scope: EnforcedScope::granting(std::slice::from_ref(&vault)),
                base,
                vault,
            };
            folder.write(&format!("{SLUG}.md"), RULED_DOCUMENT.as_bytes());
            folder
        }

        fn root(&self) -> String {
            self.vault.to_string_lossy().to_string()
        }

        fn path(&self, relative: &str) -> PathBuf {
            self.vault.join(relative)
        }

        /// Writes `bytes` dated long ago.
        fn write(&self, relative: &str, bytes: &[u8]) {
            write_dated_long_ago(&self.path(relative), bytes);
        }

        fn open(&self) -> VaultRoot {
            open(&self.root()).unwrap()
        }
    }

    fn write_dated_long_ago(path: &Path, bytes: &[u8]) {
        std::fs::write(path, bytes).unwrap();
        let file = std::fs::File::options().write(true).open(path).unwrap();
        file.set_modified(UNIX_EPOCH + Duration::from_secs(1_000_000_000))
            .unwrap();
    }

    impl Drop for Folder {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.base);
        }
    }

    fn rule(folder: &Folder, slug: &str, answer: &str) -> Result<usize, String> {
        block_on(organization_rule(
            folder.root(),
            slug.into(),
            "threshold".into(),
            answer.into(),
            "2026-11-25".into(),
        ))
    }

    fn restore(folder: &Folder, slug: &str) -> Result<usize, String> {
        block_on(organization_restore(
            folder.root(),
            slug.into(),
            "threshold".into(),
        ))
    }

    #[test]
    fn an_ungranted_folder_is_refused_and_a_granted_one_is_read_ruled_restored_and_logged() {
        let folder = Folder::plant("round-trip");
        let refused = block_on(organization_overview(
            folder.base.join("elsewhere").to_string_lossy().to_string(),
            "2026-11-25".into(),
        ))
        .unwrap_err();
        assert!(refused.contains("not-granted"), "{refused}");

        let answer = block_on(organization_overview(folder.root(), "2026-11-25".into())).unwrap();
        let json = serde_json::to_value(&answer).unwrap();
        assert_eq!(json["documentsRead"], 1);
        assert_eq!(json["accountsDiffer"][0]["between"][0], "written-seen");
        assert_eq!(
            json["sourcesUnread"],
            serde_json::json!(["sources/unread.md"])
        );

        assert_eq!(rule(&folder, SLUG, "700"), Ok(1));
        let file = folder.path(&format!("{SLUG}.md"));
        assert!(std::fs::read_to_string(&file)
            .unwrap()
            .contains("    ruled_out: 2026-11-25\n"));
        assert_eq!(rule(&folder, SLUG, "700"), Ok(0));
        assert_eq!(restore(&folder, SLUG), Ok(1));
        assert_eq!(std::fs::read_to_string(&file).unwrap(), RULED_DOCUMENT);

        let problems = block_on(organization_judge_write(
            folder.root(),
            "notes.md".into(),
            "x".into(),
        ))
        .unwrap();
        assert_eq!(problems[0].code, "outside-organization");

        for _ in 0..2 {
            block_on(organization_log_read(
                folder.root(),
                vec!["sources/unread.md".into()],
                "agent:test".into(),
                "2026-11-25T10:00:00Z".into(),
            ))
            .unwrap();
        }
        let log = std::fs::read_to_string(folder.path(READ_LOG_PATH)).unwrap();
        assert_eq!(log.matches("] read | 1 source | agent:test").count(), 2);
        let answer = block_on(organization_overview(folder.root(), "2026-11-25".into())).unwrap();
        assert!(answer.sources_unread.is_empty());
    }

    #[test]
    fn a_slug_outside_an_organization_folder_is_neither_ruled_nor_restored() {
        let folder = Folder::plant("outside");
        std::fs::create_dir_all(folder.path("capabilities")).unwrap();
        let concept =
            "---\nkind: capability\nclaims:\n  - says: threshold\n    ruled_out: 2026-11-21\n---\n";
        folder.write("capabilities/x.md", concept.as_bytes());
        for slug in ["capabilities/x", "organization/_log"] {
            let expected = format!("{NOT_A_DOCUMENT}: {slug}");
            assert_eq!(rule(&folder, slug, "700"), Err(expected.clone()));
            assert_eq!(restore(&folder, slug), Err(expected));
        }
        assert_eq!(
            std::fs::read_to_string(folder.path("capabilities/x.md")).unwrap(),
            concept
        );
    }

    #[test]
    fn a_change_between_the_read_and_the_write_is_refused_not_overwritten() {
        let folder = Folder::plant("changed");
        let vault = folder.open();
        let changed = coded(FILE_CHANGED, format!("{SLUG}.md"));
        let edited_by_an_agent = RULED_DOCUMENT.replace("title: Threshold", "title: Limit");

        let prepared = prepare_rule(&vault, SLUG, "threshold", "700", "2026-11-25").unwrap();
        std::fs::write(folder.path(&format!("{SLUG}.md")), &edited_by_an_agent).unwrap();
        assert_eq!(
            block_on(write_prepared(folder.root(), prepared)),
            Err(changed.clone())
        );
        assert_eq!(
            std::fs::read_to_string(folder.path(&format!("{SLUG}.md"))).unwrap(),
            edited_by_an_agent
        );

        assert_eq!(rule(&folder, SLUG, "700"), Ok(1));
        folder.write(
            &format!("{SLUG}.md"),
            std::fs::read(folder.path(&format!("{SLUG}.md")))
                .unwrap()
                .as_slice(),
        );
        let prepared = prepare_restore(&vault, SLUG, "threshold").unwrap();
        std::fs::write(folder.path(&format!("{SLUG}.md")), &edited_by_an_agent).unwrap();
        assert_eq!(
            block_on(write_prepared(folder.root(), prepared)),
            Err(changed)
        );

        let prepared =
            prepare_log_entry(&vault, &["sources/a.md".into()], "agent:test", "at").unwrap();
        std::fs::write(folder.path(READ_LOG_PATH), "# Read log\n").unwrap();
        assert_eq!(
            block_on(write_prepared(folder.root(), prepared)),
            Err(coded(FILE_CHANGED, READ_LOG_PATH))
        );
    }

    #[test]
    fn a_file_that_is_not_utf8_is_refused_rather_than_rewritten() {
        let folder = Folder::plant("not-utf8");
        let mut bytes = RULED_DOCUMENT
            .replace("title: Threshold", "title: Threshold X")
            .into_bytes();
        let invalid_at = bytes.iter().position(|byte| *byte == b'X').unwrap();
        bytes[invalid_at] = 0xFF;
        folder.write(&format!("{SLUG}.md"), &bytes);
        folder.write(READ_LOG_PATH, b"# Read log\n\xFF\n");

        let refused = coded(NOT_UTF8, SLUG);
        assert_eq!(rule(&folder, SLUG, "700"), Err(refused.clone()));
        assert_eq!(restore(&folder, SLUG), Err(refused));
        assert_eq!(
            block_on(organization_log_read(
                folder.root(),
                vec!["sources/a.md".into()],
                "agent:test".into(),
                "at".into(),
            )),
            Err(coded(NOT_UTF8, READ_LOG_SLUG))
        );
        assert_eq!(
            std::fs::read(folder.path(&format!("{SLUG}.md"))).unwrap(),
            bytes
        );
        let answer = block_on(organization_overview(folder.root(), "2026-11-25".into())).unwrap();
        assert_eq!((answer.documents_read, answer.documents_unreadable), (0, 1));
    }
}
