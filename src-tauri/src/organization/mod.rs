//! The organization folder's commands: the Organization screen's one read, the brief before a
//! meeting, the org chart, the report, the deliverables and each one judged line by line, the
//! judge of an agent's write, a person's ruling and its Undo, and the read log. The rules are
//! `organization_documents`; reads run on the folder's read pool, and every write goes through
//! the path a person's save takes, checked against the version that was read.

use std::collections::BTreeSet;

use confined_files::VaultRoot;
use organization_documents::{
    append_read_entry, deliverable, deliverables, judge_write, meeting_brief, overview,
    read_folder, read_sources, refuse_outside_organization, restore_ruled_out, rule_out,
    CurrentFile, Deliverable, Deliverables, MeetingBrief, OrganizationChart, OrganizationReport,
    Overview, RulingRefusal, Unreadable, WriteJudgement, READ_LOG_PATH, READ_LOG_SLUG,
};
use serde::Serialize;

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
/// No deliverable at the path asked for.
const NO_DELIVERABLE: &str = "organization-no-deliverable";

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

/// What is at the vault path `path` before a write, read for the write judge. A file that is
/// there but cannot be read as text is unreadable, never absent.
enum CurrentText {
    Absent,
    Text(String),
    Unreadable(String),
}

impl CurrentText {
    fn read(vault: &VaultRoot, path: &str) -> Self {
        let Some(slug) = path.strip_suffix(".md") else {
            return Self::Absent;
        };
        let snapshot = vault
            .read_path(slug)
            .map_err(|error| error.to_string())
            .and_then(|file| file.read_snapshot().map_err(|error| error.to_string()));
        match snapshot {
            Ok(None) => Self::Absent,
            Ok(Some(snapshot)) => match String::from_utf8(snapshot.bytes) {
                Ok(text) => Self::Text(text),
                Err(_) => Self::Unreadable(Unreadable::NotUtf8.to_string()),
            },
            Err(reason) => Self::Unreadable(reason),
        }
    }

    fn as_current(&self) -> CurrentFile<'_> {
        match self {
            Self::Absent => CurrentFile::Absent,
            Self::Text(text) => CurrentFile::Text(text),
            Self::Unreadable(reason) => CurrentFile::Unreadable(reason),
        }
    }
}

fn ruling_error(refusal: RulingRefusal) -> String {
    match refusal {
        RulingRefusal::NotAnOrganizationDocument(slug) => coded(NOT_A_DOCUMENT, slug),
        other => coded(RULING_REFUSED, other),
    }
}

/// A write prepared from one read: the new text, the claims it changes (`None` for a write that
/// is not a ruling), and the version of the file it was made from (`None` for a file that was not
/// there).
struct PreparedWrite {
    relative_path: String,
    text: String,
    claims: Option<Vec<usize>>,
    read_version: Option<f64>,
}

/// Writes `prepared` when it changes anything, refusing it when the file is no longer the version
/// it was made from. Answers the claims it changed.
async fn write_prepared(root_path: String, prepared: PreparedWrite) -> Result<Vec<usize>, String> {
    let PreparedWrite {
        relative_path,
        text,
        claims,
        read_version,
    } = prepared;
    if claims.as_ref().is_some_and(Vec::is_empty) {
        return Ok(Vec::new());
    }
    let changed_on_disk = || coded(FILE_CHANGED, &relative_path);
    match read_version {
        Some(version) => {
            write_vault_text_file(root_path, relative_path.clone(), text, Some(version))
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
            let created = create_vault_text_file(root_path, relative_path.clone(), text).await?;
            if !created {
                return Err(changed_on_disk());
            }
        }
    }
    Ok(claims.unwrap_or_default())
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

/// The brief before a meeting of the seats in `room` (role slugs, in the order the person ticked
/// them) for the granted folder at `root_path` on `today`. A slug that is no seat is dropped; only
/// a folder that is not granted or cannot be opened fails the call.
#[tauri::command]
pub(crate) async fn organization_meeting_brief(
    root_path: String,
    room: Vec<String>,
    today: String,
) -> Result<MeetingBrief, String> {
    let vault = open(&root_path)?;
    Ok(run_on(Pool::Read, move || {
        Ok(meeting_brief(&read_folder(&vault), &room, &today))
    })
    .await?)
}

/// The org chart of the granted folder at `root_path` on `today`: its rooms, seats, what each
/// holds, its goals and what no one holds. Only a folder that is not granted or cannot be opened
/// fails the call.
#[tauri::command]
pub(crate) async fn organization_chart(
    root_path: String,
    today: String,
) -> Result<OrganizationChart, String> {
    let vault = open(&root_path)?;
    Ok(run_on(Pool::Read, move || {
        Ok(organization_documents::organization_chart(
            &read_folder(&vault),
            &today,
        ))
    })
    .await?)
}

/// The report of the granted folder at `root_path` on `today`: its findings for the customer,
/// with no speaker and no spoken words. Only a folder that is not granted or cannot be opened
/// fails the call.
#[tauri::command]
pub(crate) async fn organization_report(
    root_path: String,
    today: String,
) -> Result<OrganizationReport, String> {
    let vault = open(&root_path)?;
    Ok(run_on(Pool::Read, move || {
        Ok(organization_documents::organization_report(
            &read_folder(&vault),
            &today,
        ))
    })
    .await?)
}

/// The deliverables under `deliverables/` of the granted folder at `root_path` on `today`, newest
/// first, each with the count of its lines' marks. Only a folder that is not granted or cannot be
/// opened fails the call.
#[tauri::command]
pub(crate) async fn organization_deliverables(
    root_path: String,
    today: String,
) -> Result<Deliverables, String> {
    let vault = open(&root_path)?;
    Ok(run_on(Pool::Read, move || {
        Ok(deliverables(&read_folder(&vault), &today))
    })
    .await?)
}

/// The deliverable at the vault path `path` (`deliverables/<name>.md`) of the granted folder at
/// `root_path` on `today`, each line judged against the folder.
#[tauri::command]
pub(crate) async fn organization_deliverable(
    root_path: String,
    path: String,
    today: String,
) -> Result<Deliverable, String> {
    let vault = open(&root_path)?;
    run_on(Pool::Read, move || {
        Ok(deliverable(&read_folder(&vault), &path, &today)
            .ok_or_else(|| coded(NO_DELIVERABLE, &path)))
    })
    .await?
}

/// The judgement of an agent writing `text` at the vault path `path`: what refuses it, and what
/// the folder's next read sets aside.
#[tauri::command]
pub(crate) async fn organization_judge_write(
    root_path: String,
    path: String,
    text: String,
) -> Result<WriteJudgement, String> {
    let vault = open(&root_path)?;
    Ok(run_on(Pool::Read, move || {
        let folder = read_folder(&vault);
        let current = CurrentText::read(&vault, &path);
        Ok(judge_write(
            &path,
            &text,
            current.as_current(),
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
        claims: Some(ruled.claims),
        read_version: Some(read.last_modified),
    })
}

/// The Undo of the ruling that wrote `on` into the claims at `claims` of `slug`, made from one
/// read of the document.
fn prepare_restore(
    vault: &VaultRoot,
    slug: &str,
    claims: &[usize],
    on: &str,
) -> Result<PreparedWrite, String> {
    refuse_outside_organization(slug).map_err(ruling_error)?;
    let read = read_text(vault, slug)?
        .ok_or_else(|| ruling_error(RulingRefusal::NoDocument(slug.to_string())))?;
    let restored = restore_ruled_out(slug, &read.text, claims, on).map_err(ruling_error)?;
    Ok(PreparedWrite {
        relative_path: format!("{slug}.md"),
        text: restored.text,
        claims: Some(restored.claims),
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
        claims: None,
        read_version: read.map(|read| read.last_modified),
    })
}

/// What a ruling wrote: the places in the document's `claims` list it ruled out, and the date it
/// wrote on them, which its Undo hands back.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub(crate) struct Ruling {
    claims: Vec<usize>,
    on: String,
}

/// Says `answer` is how it is for `says` on the document `slug`: every other standing answer is
/// ruled out on `today`. Answers the claims ruled out, none when nothing changed.
#[tauri::command]
pub(crate) async fn organization_rule(
    root_path: String,
    slug: String,
    says: String,
    answer: String,
    today: String,
) -> Result<Ruling, String> {
    let vault = open(&root_path)?;
    let on = today.clone();
    let prepared = run_on(Pool::Read, move || {
        Ok(prepare_rule(&vault, &slug, &says, &answer, &today))
    })
    .await??;
    let claims = write_prepared(root_path, prepared).await?;
    Ok(Ruling { claims, on })
}

/// Undoes one ruling: removes `ruled_out` from the claims at `claims` of the document `slug`
/// where it still says `on`. Answers how many claims were restored.
#[tauri::command]
pub(crate) async fn organization_restore(
    root_path: String,
    slug: String,
    claims: Vec<usize>,
    on: String,
) -> Result<usize, String> {
    let vault = open(&root_path)?;
    let prepared = run_on(Pool::Read, move || {
        Ok(prepare_restore(&vault, &slug, &claims, &on))
    })
    .await??;
    Ok(write_prepared(root_path, prepared).await?.len())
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

    fn rule_on(folder: &Folder, slug: &str, answer: &str, today: &str) -> Result<Ruling, String> {
        block_on(organization_rule(
            folder.root(),
            slug.into(),
            "threshold".into(),
            answer.into(),
            today.into(),
        ))
    }

    fn rule(folder: &Folder, slug: &str, answer: &str) -> Result<Ruling, String> {
        rule_on(folder, slug, answer, "2026-11-25")
    }

    fn ruling(claims: &[usize], on: &str) -> Ruling {
        Ruling {
            claims: claims.to_vec(),
            on: on.into(),
        }
    }

    fn restore(folder: &Folder, slug: &str, ruled: &Ruling) -> Result<usize, String> {
        block_on(organization_restore(
            folder.root(),
            slug.into(),
            ruled.claims.clone(),
            ruled.on.clone(),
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

        let ruled = rule(&folder, SLUG, "700").unwrap();
        assert_eq!(ruled, ruling(&[0], "2026-11-25"));
        let file = folder.path(&format!("{SLUG}.md"));
        assert!(std::fs::read_to_string(&file)
            .unwrap()
            .contains("    ruled_out: 2026-11-25\n"));
        assert_eq!(rule(&folder, SLUG, "700"), Ok(ruling(&[], "2026-11-25")));
        assert_eq!(restore(&folder, SLUG, &ruled), Ok(1));
        assert_eq!(std::fs::read_to_string(&file).unwrap(), RULED_DOCUMENT);

        let judged = block_on(organization_judge_write(
            folder.root(),
            "notes.md".into(),
            "x".into(),
        ))
        .unwrap();
        let json = serde_json::to_value(&judged).unwrap();
        assert_eq!(json["refused"][0]["code"], "outside-organization");
        assert_eq!(json["setAside"], serde_json::json!([]));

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
            assert_eq!(
                restore(&folder, slug, &ruling(&[0], "2026-11-21")),
                Err(expected)
            );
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

        assert_eq!(rule(&folder, SLUG, "700"), Ok(ruling(&[0], "2026-11-25")));
        folder.write(
            &format!("{SLUG}.md"),
            std::fs::read(folder.path(&format!("{SLUG}.md")))
                .unwrap()
                .as_slice(),
        );
        let prepared = prepare_restore(&vault, SLUG, &[0], "2026-11-25").unwrap();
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
        assert_eq!(
            restore(&folder, SLUG, &ruling(&[0], "2026-11-25")),
            Err(refused)
        );
        let judged = block_on(organization_judge_write(
            folder.root(),
            format!("{SLUG}.md"),
            RULED_DOCUMENT.into(),
        ))
        .unwrap();
        let codes: Vec<&str> = judged
            .refused
            .iter()
            .map(|problem| problem.code.as_str())
            .collect();
        assert_eq!(codes, ["current-unreadable"]);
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

    #[test]
    fn a_file_in_another_encoding_or_with_broken_yaml_refuses_a_whole_write_over_it() {
        let folder = Folder::plant("current-unreadable");
        // A title and a note written in CP949, the Korean Windows code page: not UTF-8.
        let mut cp949 =
            b"---\ntype: decision\ntitle: \xC7\xD1\xB5\xB5\nsummary: S\nclaims: []\n---\n".to_vec();
        cp949.extend_from_slice(
            b"\n## Summary\n\n## Open questions\n\n## My reading\n\xB3\xBB \xB8\xDE\xB8\xF0\n",
        );
        let broken = "---\ntype: [decision\n---\n\n## My reading\nMine.\n";
        for on_disk in [cp949.as_slice(), broken.as_bytes()] {
            folder.write(&format!("{SLUG}.md"), on_disk);
            let judged = block_on(organization_judge_write(
                folder.root(),
                format!("{SLUG}.md"),
                RULED_DOCUMENT.into(),
            ))
            .unwrap();
            let codes: Vec<&str> = judged
                .refused
                .iter()
                .map(|problem| problem.code.as_str())
                .collect();
            assert_eq!(codes, ["current-unreadable"]);
        }
    }

    #[test]
    fn undo_of_a_later_ruling_keeps_an_earlier_ruling_of_the_same_relation_byte_for_byte() {
        let folder = Folder::plant("two-rulings");
        let file = format!("{SLUG}.md");
        let day_one = rule_on(&folder, SLUG, "700", "2026-11-21").unwrap();
        assert_eq!(day_one, ruling(&[0], "2026-11-21"));
        let after_day_one = std::fs::read_to_string(folder.path(&file)).unwrap();
        let with_a_new_claim = after_day_one.replace(
            "---\n\n## Summary",
            "  - says: threshold\n    value: 900\n    basis: seen\n    when: 2026-11-24\n    source: sources/manual.md\n    quote: \"and now 700\"\n---\n\n## Summary",
        );
        folder.write(&file, with_a_new_claim.as_bytes());
        let day_five = rule_on(&folder, SLUG, "700", "2026-11-25").unwrap();
        assert_eq!(day_five, ruling(&[2], "2026-11-25"));
        assert_eq!(restore(&folder, SLUG, &day_five), Ok(1));
        let undone = std::fs::read_to_string(folder.path(&file)).unwrap();
        assert_eq!(undone, with_a_new_claim);
        assert!(undone.contains("    quote: \"above 500\"\n    ruled_out: 2026-11-21\n"));
    }

    fn copy_folder(from: &Path, to: &Path) {
        std::fs::create_dir_all(to).unwrap();
        for entry in std::fs::read_dir(from).unwrap() {
            let entry = entry.unwrap();
            let target = to.join(entry.file_name());
            if entry.file_type().unwrap().is_dir() {
                copy_folder(&entry.path(), &target);
            } else {
                write_dated_long_ago(&target, &std::fs::read(entry.path()).unwrap());
            }
        }
    }

    #[test]
    fn the_meeting_brief_refuses_a_folder_not_granted_or_missing_and_reads_a_granted_one() {
        let folder = Folder::plant("meeting-brief");
        let brief_of = |root: String| {
            block_on(organization_meeting_brief(
                root,
                vec!["organization/roles/claims-team-lead".into()],
                "2026-11-25".into(),
            ))
        };
        let refused = brief_of(folder.base.join("elsewhere").to_string_lossy().to_string());
        assert_eq!(refused, Err("vault-root-not-granted".to_string()));
        assert!(brief_of(folder.base.join("gone").to_string_lossy().to_string()).is_err());

        let fixture = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("crates/organization-documents/tests/fixtures/folder");
        let _ = std::fs::remove_dir_all(folder.path("organization"));
        copy_folder(&fixture, &folder.vault);
        let json = serde_json::to_value(brief_of(folder.root()).unwrap()).unwrap();
        assert_eq!(
            json["room"],
            serde_json::json!(["organization/roles/claims-team-lead"])
        );
        assert_eq!(json["people"][0]["seat"]["title"], "Claims team lead");
        assert_eq!(json["seats"].as_array().map(Vec::len), Some(4));
    }

    #[test]
    fn the_org_chart_refuses_a_folder_not_granted_or_missing_and_reads_a_granted_one() {
        let folder = Folder::plant("chart");
        let chart = |root: String| block_on(organization_chart(root, "2026-11-25".into()));
        let refused = chart(folder.base.join("elsewhere").to_string_lossy().to_string());
        assert_eq!(refused, Err("vault-root-not-granted".to_string()));
        assert!(chart(folder.base.join("gone").to_string_lossy().to_string()).is_err());

        let fixture = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("crates/organization-documents/tests/fixtures/folder");
        let _ = std::fs::remove_dir_all(folder.path("organization"));
        copy_folder(&fixture, &folder.vault);
        let json = serde_json::to_value(chart(folder.root()).unwrap()).unwrap();
        assert_eq!(json["units"].as_array().map(Vec::len), Some(3));
        assert_eq!(json["seats"].as_array().map(Vec::len), Some(4));
        assert_eq!(
            json["heldByNoOne"][0]["slug"],
            "organization/decisions/vendor-choice"
        );
    }

    #[test]
    fn the_report_refuses_a_folder_not_granted_or_missing_and_reads_a_granted_one() {
        let folder = Folder::plant("report");
        let report = |root: String| block_on(organization_report(root, "2026-11-25".into()));
        let refused = report(folder.base.join("elsewhere").to_string_lossy().to_string());
        assert_eq!(refused, Err("vault-root-not-granted".to_string()));
        assert!(report(folder.base.join("gone").to_string_lossy().to_string()).is_err());

        let fixture = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("crates/organization-documents/tests/fixtures/folder");
        let _ = std::fs::remove_dir_all(folder.path("organization"));
        copy_folder(&fixture, &folder.vault);
        let json = serde_json::to_value(report(folder.root()).unwrap()).unwrap();
        assert_eq!(json["basis"]["claims"], 39);
        assert_eq!(
            json["heldByNoOne"][0]["slug"],
            "organization/decisions/vendor-choice"
        );
    }

    #[test]
    fn the_deliverables_refuse_a_folder_not_granted_and_read_a_granted_one() {
        let folder = Folder::plant("deliverables");
        let list = |root: String| block_on(organization_deliverables(root, "2026-11-25".into()));
        let refused = list(folder.base.join("elsewhere").to_string_lossy().to_string());
        assert_eq!(refused, Err("vault-root-not-granted".to_string()));

        let fixture = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("crates/organization-documents/tests/fixtures/folder");
        let _ = std::fs::remove_dir_all(folder.path("organization"));
        copy_folder(&fixture, &folder.vault);
        let json = serde_json::to_value(list(folder.root()).unwrap()).unwrap();
        assert_eq!(
            json["items"][0]["path"],
            "deliverables/2026-11-25-weekly.md"
        );
        assert_eq!(json["items"].as_array().map(Vec::len), Some(3));

        let one = |path: &str| {
            block_on(organization_deliverable(
                folder.root(),
                path.into(),
                "2026-11-25".into(),
            ))
        };
        let weekly =
            serde_json::to_value(one("deliverables/2026-11-25-weekly.md").unwrap()).unwrap();
        assert_eq!(weekly["forCustomer"], true);
        assert_eq!(weekly["mine"], true);
        assert_eq!(
            one("deliverables/_template.md"),
            Err(coded(NO_DELIVERABLE, "deliverables/_template.md"))
        );
    }

    /// The committed fixture, end to end through the commands the screen calls: a place where
    /// accounts differ is ruled on, leaves the list and dates the paper, and its Undo gives back
    /// the first overview.
    #[test]
    fn ruling_on_the_fixture_and_undoing_it_gives_back_the_first_overview() {
        let folder = Folder::plant("fixture");
        let fixture = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("crates/organization-documents/tests/fixtures/folder");
        let _ = std::fs::remove_dir_all(folder.path("organization"));
        copy_folder(&fixture, &folder.vault);
        let overview_json = || {
            serde_json::to_value(
                block_on(organization_overview(folder.root(), "2026-11-25".into())).unwrap(),
            )
            .unwrap()
        };
        let slug = "organization/decisions/refund-threshold";
        let differs_here = |json: &serde_json::Value| {
            json["accountsDiffer"]
                .as_array()
                .unwrap()
                .iter()
                .any(|row| row["slug"] == slug && row["says"] == "decided_by")
        };
        let first = overview_json();
        assert!(differs_here(&first), "{}", first["accountsDiffer"]);

        let ruled = block_on(organization_rule(
            folder.root(),
            slug.into(),
            "decided_by".into(),
            "organization/roles/finance-lead".into(),
            "2026-11-25".into(),
        ))
        .unwrap();
        assert_eq!(ruled.claims.len(), 1);
        let after = overview_json();
        assert!(!differs_here(&after), "{}", after["accountsDiffer"]);
        let paper: Vec<&serde_json::Value> = after["paperOutOfDate"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|row| row["slug"] == slug && row["says"] == "decided_by")
            .collect();
        assert_eq!(paper.len(), 1, "{}", after["paperOutOfDate"]);
        assert_eq!(paper[0]["why"], "ruledOut");
        assert_eq!(
            paper[0]["now"],
            serde_json::json!(["organization/roles/finance-lead"])
        );

        assert_eq!(restore(&folder, slug, &ruled), Ok(1));
        assert_eq!(overview_json(), first);
    }
}
