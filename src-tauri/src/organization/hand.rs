//! What a person makes by hand in an organization folder: on the map a new document and a relation
//! resting on one typed sentence, on the Measures tab a measure's value resting on one the same
//! way and a target for a measure that has none, on Today the end of a promise, and the Undo of
//! any of them. The rules are `organization_documents::hand_write`;
//! every file of one call is prepared from one read and checked against that read's text when it
//! is written, and when a later file of the call fails the earlier ones are taken back, so a
//! relation is never half written.

use std::collections::HashMap;

use confined_files::{RawSourcePath, RawSourceReadRefusal, VaultRoot};
use organization_documents::{
    ClosingRequest, Day, DocumentType, FileNow, FileWrite, HandReceipt, HandRefusal, HandWrite,
    READ_LOG_SLUG, ReadingRequest, RelationRequest, STATE, TargetRequest, close_promise,
    new_document, new_reading, new_relation, new_target, read_folder, relation_choices,
    undo_hand_write,
};
use serde::Serialize;

use super::{FILE_CHANGED, NOT_UTF8, day_of, open, read_text};
use crate::coded_error::coded;
use crate::open_vault::{Pool, run_on};
use crate::vault::{
    CheckedWriteError, GrantedVault, SaveOver, create_vault_text_file, ensure_vault_directory,
    normalize_relative_path, remove_vault_entry_checked, write_vault_text_file_checked,
};

/// A later file of a call failed and an earlier one could not be taken back: the paths left as the
/// call wrote them.
const HALF_WRITTEN: &str = "organization-hand-half-written";

#[expect(
    clippy::needless_pass_by_value,
    reason = "passed to `map` or `map_err` as a function, which hands over its argument"
)]
/// `organization-hand-<code>`, with the refusal's machine fact behind it.
fn hand_error(refusal: HandRefusal) -> String {
    coded(
        &format!("organization-hand-{}", refusal.code()),
        refusal.detail(),
    )
}

/// The largest note read back: a note this app wrote is a heading and one quote, far below it.
const NOTE_MAX_BYTES: u64 = 64 * 1024;

/// The text of the folder file `path`, `None` when nothing is there. A note under `sources/` is
/// read by the vault's confined raw-source reader, which the slug reader is not: it refuses a
/// path that runs through a link and a file over [`NOTE_MAX_BYTES`].
fn read_file(vault: &VaultRoot, path: &str) -> Result<Option<String>, String> {
    if !path.starts_with("sources/") {
        let slug = path.strip_suffix(".md").unwrap_or(path);
        return read_text(vault, slug);
    }
    let source = RawSourcePath::parse(path).map_err(|refusal| refusal.to_string())?;
    let bytes = match vault.read_raw_source(&source, NOTE_MAX_BYTES) {
        Ok(bytes) => bytes,
        Err(RawSourceReadRefusal::NotFound) => return Ok(None),
        Err(RawSourceReadRefusal::NotRegular | RawSourceReadRefusal::Changed) => {
            return Err(coded(FILE_CHANGED, path));
        }
        Err(refusal) => return Err(refusal.to_string()),
    };
    String::from_utf8(bytes)
        .map(Some)
        .map_err(|_| coded(NOT_UTF8, path))
}

/// Whether anything is at the folder path `path`; a path that cannot be looked at counts as
/// taken, so a name is never given to a place that may hold something.
pub(super) fn taken(root_path: &str, path: &str) -> bool {
    let Ok(relative) = normalize_relative_path(path) else {
        return true;
    };
    let Ok(root) = GrantedVault::named(root_path) else {
        return true;
    };
    match std::fs::symlink_metadata(root.join(relative)) {
        Ok(_) => true,
        Err(error) => error.kind() != std::io::ErrorKind::NotFound,
    }
}

/// Each file of `write`, read again now: a file that is no longer the text the write was made
/// from is refused as changed.
pub(super) fn prepare_files(vault: &VaultRoot, write: HandWrite) -> Result<Vec<FileWrite>, String> {
    write
        .files
        .into_iter()
        .map(|file| {
            if read_file(vault, &file.path)? != file.before {
                return Err(coded(FILE_CHANGED, &file.path));
            }
            Ok(file)
        })
        .collect()
}

fn parent_of(path: &str) -> Option<&str> {
    path.rsplit_once('/').map(|(parent, _)| parent)
}

/// Writes one file as `file` says, refused when it no longer holds the text `file.before` names.
async fn write_one(root_path: &str, file: &FileWrite) -> Result<(), String> {
    let path = file.path.clone();
    let changed = || coded(FILE_CHANGED, &path);
    match (&file.before, &file.after) {
        (None, Some(text)) => {
            if let Some(parent) = parent_of(&path) {
                ensure_vault_directory(root_path.to_string(), parent.to_string()).await?;
            }
            let created =
                create_vault_text_file(root_path.to_string(), path.clone(), text.clone()).await?;
            if created { Ok(()) } else { Err(changed()) }
        }
        (Some(before), after) => {
            let over = SaveOver::Text(before.clone());
            let (root, path) = (root_path.to_string(), path.clone());
            let done = match after {
                Some(text) => write_vault_text_file_checked(root, path, text.clone(), over).await,
                None => remove_vault_entry_checked(root, path, over).await,
            };
            done.map_err(|error| match error {
                CheckedWriteError::Conflict(_) => changed(),
                CheckedWriteError::Other(words) => words,
            })
        }
        (None, None) => Ok(()),
    }
}

/// Takes back, last first, the files of a call already written. Stops at the first it cannot,
/// since a later file can rest on an earlier one (the document's new claim cites the note), and
/// answers the paths left as the call wrote them: that one and every one before it.
async fn take_back(root_path: &str, done: Vec<FileWrite>) -> Vec<String> {
    let mut failed = Vec::new();
    let mut last_first = done.into_iter().rev();
    while let Some(write) = last_first.next() {
        // Taken back only while the file still holds exactly what the call wrote.
        let inverse = FileWrite {
            path: write.path,
            before: write.after,
            after: write.before,
        };
        if write_one(root_path, &inverse).await.is_err() {
            failed.push(inverse.path);
            failed.extend(last_first.map(|write| write.path));
            break;
        }
    }
    failed
}

/// Writes every file in order; when one fails, the ones before it are taken back.
pub(super) async fn write_all(root_path: &str, files: Vec<FileWrite>) -> Result<(), String> {
    let mut done = Vec::with_capacity(files.len());
    for file in files {
        match write_one(root_path, &file).await {
            Ok(()) => done.push(file),
            Err(error) => {
                let failed = take_back(root_path, done).await;
                return Err(if failed.is_empty() {
                    error
                } else {
                    coded(HALF_WRITTEN, failed.join(" "))
                });
            }
        }
    }
    Ok(())
}

/// A document made by hand: its slug, and the receipt its Undo hands back.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AddedDocument {
    slug: String,
    receipt: HandReceipt,
}

/// A relation made by hand: the note it rests on, and the receipt its Undo hands back.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AddedRelation {
    note: String,
    receipt: HandReceipt,
}

fn prepare_add_document(
    vault: &VaultRoot,
    root_path: &str,
    kind: &str,
    title: &str,
    today: &Day,
) -> Result<(String, HandReceipt, Vec<FileWrite>), String> {
    let folder = read_folder(vault);
    let made = new_document(&folder, kind, title, today, |path| taken(root_path, path))
        .map_err(hand_error)?;
    let receipt = made.write.receipt();
    Ok((made.slug, receipt, prepare_files(vault, made.write)?))
}

/// Adds a document of `type` titled `title` on `today`, with no claims.
#[tauri::command]
pub(crate) async fn organization_add_document(
    root_path: String,
    r#type: String,
    title: String,
    today: String,
) -> Result<AddedDocument, String> {
    let today = day_of(&today)?;
    let vault = open(&root_path)?;
    let root = root_path.clone();
    let (slug, receipt, files) = run_on(Pool::Folder, move || {
        Ok(prepare_add_document(&vault, &root, &r#type, &title, &today))
    })
    .await??;
    write_all(&root_path, files).await?;
    Ok(AddedDocument { slug, receipt })
}

#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]
/// The relations a document of `from_type` may say of a document of `to_type`, in the table's
/// order: what the hand form offers.
#[tauri::command]
pub(crate) fn organization_relation_choices(
    from_type: String,
    to_type: String,
) -> Result<Vec<String>, String> {
    let parse = |name: &str| {
        DocumentType::parse(name).ok_or_else(|| hand_error(HandRefusal::Type(name.to_string())))
    };
    Ok(relation_choices(parse(&from_type)?, parse(&to_type)?)
        .into_iter()
        .map(str::to_string)
        .collect())
}

/// What a person typed into the relation form.
struct RelationForm {
    from: String,
    says: String,
    to: String,
    basis: String,
    by: Option<String>,
    when: String,
    sentence: String,
    today: Day,
}

fn prepare_add_relation(
    vault: &VaultRoot,
    root_path: &str,
    form: &RelationForm,
) -> Result<(String, HandReceipt, Vec<FileWrite>), String> {
    let folder = read_folder(vault);
    let log = read_text(vault, READ_LOG_SLUG)?;
    let is_taken = |path: &str| taken(root_path, path);
    let (note, write) = if form.says == STATE {
        let request = ClosingRequest {
            promise: &form.from,
            state: &form.to,
            basis: &form.basis,
            by: form.by.as_deref(),
            when: &form.when,
            sentence: &form.sentence,
            today: &form.today,
        };
        let closed =
            close_promise(&folder, log.as_deref(), &request, is_taken).map_err(hand_error)?;
        (closed.note, closed.write)
    } else {
        let request = RelationRequest {
            from: &form.from,
            says: &form.says,
            to: &form.to,
            basis: &form.basis,
            by: form.by.as_deref(),
            when: &form.when,
            sentence: &form.sentence,
            today: &form.today,
        };
        let made = new_relation(&folder, log.as_deref(), &request, is_taken).map_err(hand_error)?;
        (made.note, made.write)
    };
    let receipt = write.receipt();
    Ok((note, receipt, prepare_files(vault, write)?))
}

/// States that `from` `says` `to`, as `basis` (`said` by the role `by`, or `seen`) on `when`, in
/// one `sentence`, on `today`: a note under `sources/notes/`, the claim on `from` quoting it, and
/// the read log naming it, written together. A promise's `state` is a relation whose answer is a
/// word: `to` is then `done` or `dropped`, and the promise closes.
#[expect(
    clippy::too_many_arguments,
    reason = "each argument is a named field of the command the WebView sends"
)]
#[tauri::command]
pub(crate) async fn organization_add_relation(
    root_path: String,
    from: String,
    says: String,
    to: String,
    basis: String,
    by: Option<String>,
    when: String,
    sentence: String,
    today: String,
) -> Result<AddedRelation, String> {
    let today = day_of(&today)?;
    let vault = open(&root_path)?;
    let root = root_path.clone();
    let form = RelationForm {
        from,
        says,
        to,
        basis,
        by,
        when,
        sentence,
        today,
    };
    let (note, receipt, files) = run_on(Pool::Folder, move || {
        Ok(prepare_add_relation(&vault, &root, &form))
    })
    .await??;
    write_all(&root_path, files).await?;
    Ok(AddedRelation { note, receipt })
}

/// A measure's value made by hand: the note it rests on, the measure's name as the reading
/// carries it, and the receipt its Undo hands back.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AddedReading {
    note: String,
    name: String,
    receipt: HandReceipt,
}

/// What a person typed into the value form.
struct ReadingForm {
    goal: String,
    name: String,
    value: String,
    basis: String,
    by: Option<String>,
    when: String,
    sample: Option<String>,
    sentence: String,
    today: Day,
}

fn prepare_add_reading(
    vault: &VaultRoot,
    root_path: &str,
    form: &ReadingForm,
) -> Result<(String, String, HandReceipt, Vec<FileWrite>), String> {
    let folder = read_folder(vault);
    let log = read_text(vault, READ_LOG_SLUG)?;
    let request = ReadingRequest {
        goal: &form.goal,
        name: &form.name,
        value: &form.value,
        basis: &form.basis,
        by: form.by.as_deref(),
        when: &form.when,
        sample: form.sample.as_deref(),
        sentence: &form.sentence,
        today: &form.today,
    };
    let made = new_reading(&folder, log.as_deref(), &request, |path| {
        taken(root_path, path)
    })
    .map_err(hand_error)?;
    let receipt = made.write.receipt();
    Ok((
        made.note,
        made.name,
        receipt,
        prepare_files(vault, made.write)?,
    ))
}

/// States that `goal`'s measure `name` was `value` on `when`, as `basis` (`said` by the role
/// `by`, or `seen`), over `sample` cases when given, in one `sentence`, on `today`: a note under
/// `sources/notes/`, the `reading` on the goal quoting it, and the read log naming it, written
/// together.
#[expect(
    clippy::too_many_arguments,
    reason = "each argument is a named field of the command the WebView sends"
)]
#[tauri::command]
pub(crate) async fn organization_add_reading(
    root_path: String,
    goal: String,
    name: String,
    value: String,
    basis: String,
    by: Option<String>,
    when: String,
    sample: Option<String>,
    sentence: String,
    today: String,
) -> Result<AddedReading, String> {
    let today = day_of(&today)?;
    let vault = open(&root_path)?;
    let root = root_path.clone();
    let form = ReadingForm {
        goal,
        name,
        value,
        basis,
        by,
        when,
        sample,
        sentence,
        today,
    };
    let (note, name, receipt, files) = run_on(Pool::Folder, move || {
        Ok(prepare_add_reading(&vault, &root, &form))
    })
    .await??;
    write_all(&root_path, files).await?;
    Ok(AddedReading {
        note,
        name,
        receipt,
    })
}

/// What a person typed into the target form.
struct TargetForm {
    goal: String,
    name: String,
    bound: String,
    value: String,
    judged: Option<String>,
    basis: String,
    by: Option<String>,
    sentence: String,
    today: Day,
}

fn prepare_set_target(
    vault: &VaultRoot,
    root_path: &str,
    form: &TargetForm,
) -> Result<(String, String, HandReceipt, Vec<FileWrite>), String> {
    let folder = read_folder(vault);
    let log = read_text(vault, READ_LOG_SLUG)?;
    let request = TargetRequest {
        goal: &form.goal,
        name: &form.name,
        bound: &form.bound,
        value: &form.value,
        judged: form.judged.as_deref(),
        basis: &form.basis,
        by: form.by.as_deref(),
        sentence: &form.sentence,
        today: &form.today,
    };
    let made = new_target(&folder, log.as_deref(), &request, |path| {
        taken(root_path, path)
    })
    .map_err(hand_error)?;
    let receipt = made.write.receipt();
    Ok((
        made.note,
        made.name,
        receipt,
        prepare_files(vault, made.write)?,
    ))
}

/// Sets `goal`'s measure `name`, which has no target, to be `bound` (`at_most` or `at_least`)
/// `value`, judged on `judged` when given, as heard (`said` by the role `by`) or `seen` today, in
/// one `sentence`: a note under `sources/notes/`, the target on the goal quoting it, and the read
/// log naming it, written together. Answers as a value does: the note, the name, the receipt.
#[expect(
    clippy::too_many_arguments,
    reason = "each argument is a named field of the command the WebView sends"
)]
#[tauri::command]
pub(crate) async fn organization_set_target(
    root_path: String,
    goal: String,
    name: String,
    bound: String,
    value: String,
    judged: Option<String>,
    basis: String,
    by: Option<String>,
    sentence: String,
    today: String,
) -> Result<AddedReading, String> {
    let today = day_of(&today)?;
    let vault = open(&root_path)?;
    let root = root_path.clone();
    let form = TargetForm {
        goal,
        name,
        bound,
        value,
        judged,
        basis,
        by,
        sentence,
        today,
    };
    let (note, name, receipt, files) = run_on(Pool::Folder, move || {
        Ok(prepare_set_target(&vault, &root, &form))
    })
    .await??;
    write_all(&root_path, files).await?;
    Ok(AddedReading {
        note,
        name,
        receipt,
    })
}

fn prepare_undo(vault: &VaultRoot, receipt: &HandReceipt) -> Result<Vec<FileWrite>, String> {
    let paths = receipt
        .created
        .iter()
        .map(|file| &file.path)
        .chain(receipt.changed.iter().map(|file| &file.path));
    let now: HashMap<String, Result<Option<String>, String>> = paths
        .map(|path| (path.clone(), read_file(vault, path)))
        .collect();
    let folder = read_folder(vault);
    let undo = undo_hand_write(receipt, &folder, |path| match now.get(path) {
        Some(Ok(Some(text))) => FileNow::Text(text),
        Some(Ok(None)) | None => FileNow::Absent,
        Some(Err(_)) => FileNow::Unreadable,
    })
    .map_err(hand_error)?;
    prepare_files(vault, undo)
}

/// Undoes the hand write `receipt` describes, only while every file it names still holds the
/// text that write left; otherwise nothing changes and the answer names the changed file.
#[tauri::command]
pub(crate) async fn organization_undo_hand_write(
    root_path: String,
    receipt: HandReceipt,
) -> Result<(), String> {
    let vault = open(&root_path)?;
    let files = run_on(Pool::Folder, move || Ok(prepare_undo(&vault, &receipt))).await??;
    write_all(&root_path, files).await
}

#[cfg(test)]
mod tests {
    use std::path::{Path, PathBuf};
    use std::time::{Duration, UNIX_EPOCH};

    use super::*;
    use crate::open_vault::while_every_thread_is_busy;
    use crate::test_folder::rewrite_keeping_its_time;
    use crate::vault::EnforcedScope;
    use organization_documents::{READ_LOG_PATH, overview};
    use tauri::async_runtime::block_on;

    const LEAD: &str = "organization/roles/claims-team-lead";
    const FINANCE_LEAD: &str = "organization/roles/finance-lead";
    const VENDOR: &str = "organization/decisions/vendor-choice";
    const TODAY: &str = "2026-12-05";

    /// A granted copy of the crate's fixture folder and a read log, every file dated long ago so a
    /// write made during the test always moves its modification time. Removed when dropped.
    struct Folder {
        #[cfg_attr(
            not(unix),
            allow(
                dead_code,
                reason = "holds the folder for the test; only the Unix link tests read it"
            )
        )]
        base: crate::test_folder::TestFolder,
        vault: PathBuf,
        _scope: EnforcedScope,
    }

    impl Folder {
        fn plant(name: &str) -> Self {
            let base = crate::test_folder::TestFolder::new(&format!("organization-hand-{name}"));
            let vault = base.join("vault");
            let fixture = Path::new(env!("CARGO_MANIFEST_DIR"))
                .join("crates/organization-documents/tests/fixtures/folder");
            copy_dated_long_ago(&fixture, &vault);
            dated_long_ago(&vault.join(READ_LOG_PATH), b"# Read log\n");
            let vault = crate::verbatim::canonicalize(vault).unwrap();
            Self {
                _scope: EnforcedScope::granting(std::slice::from_ref(&vault)),
                base,
                vault,
            }
        }

        fn root(&self) -> String {
            self.vault.to_string_lossy().to_string()
        }

        fn text(&self, path: &str) -> Option<String> {
            std::fs::read_to_string(self.vault.join(path)).ok()
        }

        fn texts(&self, paths: &[&str]) -> Vec<Option<String>> {
            paths.iter().map(|path| self.text(path)).collect()
        }
    }

    fn dated_long_ago(path: &Path, bytes: &[u8]) {
        std::fs::write(path, bytes).unwrap();
        let file = std::fs::File::options().write(true).open(path).unwrap();
        file.set_modified(UNIX_EPOCH + Duration::from_secs(1_000_000_000))
            .unwrap();
    }

    fn copy_dated_long_ago(from: &Path, to: &Path) {
        std::fs::create_dir_all(to).unwrap();
        for entry in std::fs::read_dir(from).unwrap() {
            let entry = entry.unwrap();
            let target = to.join(entry.file_name());
            if entry.file_type().unwrap().is_dir() {
                copy_dated_long_ago(&entry.path(), &target);
            } else {
                dated_long_ago(&target, &std::fs::read(entry.path()).unwrap());
            }
        }
    }

    fn form(sentence: &str) -> RelationForm {
        RelationForm {
            from: VENDOR.into(),
            says: "decided_by".into(),
            to: FINANCE_LEAD.into(),
            basis: "said".into(),
            by: Some(LEAD.into()),
            when: "2026-12-04".into(),
            sentence: sentence.into(),
            today: Day::parse(TODAY).unwrap(),
        }
    }

    fn add_relation(folder: &Folder, form: RelationForm) -> Result<AddedRelation, String> {
        add_relation_at(folder.root(), form)
    }

    fn add_relation_at(root: String, form: RelationForm) -> Result<AddedRelation, String> {
        block_on(organization_add_relation(
            root,
            form.from,
            form.says,
            form.to,
            form.basis,
            form.by,
            form.when,
            form.sentence,
            form.today.to_string(),
        ))
    }

    const NOTE: &str = "sources/notes/2026-12-04-1.md";
    const VENDOR_FILE: &str = "organization/decisions/vendor-choice.md";

    /// Every screen's question may be running; a person's write does not wait for one.
    #[test]
    fn a_relation_is_written_while_questions_hold_every_read_thread() {
        let folder = Folder::plant("busy");
        let (done, written) = std::sync::mpsc::channel();
        let root = folder.root();
        let added = while_every_thread_is_busy(Pool::Read, || {
            std::thread::spawn(move || {
                let form = form("Finance lead: the vendor is my call.");
                let _ = done.send(add_relation_at(root, form));
            });
            written.recv_timeout(Duration::from_secs(20))
        });
        assert_eq!(added.expect("written in time").unwrap().note, NOTE);
    }

    #[test]
    fn a_relation_is_written_read_as_standing_and_undone_byte_for_byte() {
        let folder = Folder::plant("relation");
        let files = [NOTE, VENDOR_FILE, READ_LOG_PATH];
        let before = folder.texts(&files);
        let added = add_relation(&folder, form("Finance lead: the vendor is my call.")).unwrap();
        assert_eq!(added.note, NOTE);
        let json = serde_json::to_value(&added).unwrap();
        assert_eq!(json["receipt"]["created"][0]["path"], NOTE);
        assert_eq!(json["receipt"]["changed"][0]["path"], VENDOR_FILE);
        assert_eq!(json["receipt"]["changed"][1]["path"], READ_LOG_PATH);

        let answer = block_on(crate::organization::organization_overview(
            folder.root(),
            TODAY.into(),
        ))
        .unwrap();
        assert!(answer.problems.is_empty(), "{:?}", answer.problems);
        assert!(!answer.sources_unread.contains(&NOTE.to_string()));
        let vault = open(&folder.root()).unwrap();
        let read = read_folder(&vault);
        let claims = &read.document(VENDOR).unwrap().judgement.claims;
        assert_eq!(claims.len(), 1);
        assert!(claims[0].quote_checked);
        let today = Day::parse(TODAY).unwrap();
        assert!(overview(&read, &today).sources_unread.is_empty());

        let edited = folder.text(VENDOR_FILE).unwrap();
        std::fs::write(folder.vault.join(VENDOR_FILE), format!("{edited}\nMine.\n")).unwrap();
        let refused = block_on(organization_undo_hand_write(
            folder.root(),
            added.receipt.clone(),
        ));
        assert_eq!(
            refused,
            Err(format!("organization-hand-changed-since: {VENDOR_FILE}"))
        );
        assert!(
            folder.text(NOTE).is_some(),
            "a refused undo changes nothing"
        );
        std::fs::write(folder.vault.join(VENDOR_FILE), edited).unwrap();

        block_on(organization_undo_hand_write(folder.root(), added.receipt)).unwrap();
        assert_eq!(folder.texts(&files), before);
    }

    #[test]
    fn a_failed_later_write_takes_the_earlier_ones_of_the_call_back() {
        let folder = Folder::plant("take-back");
        let vault = open(&folder.root()).unwrap();
        let files = [NOTE, VENDOR_FILE, READ_LOG_PATH];

        // The document changes after the read, keeping its time: the note written first is
        // removed again.
        let (_, _, prepared) =
            prepare_add_relation(&vault, &folder.root(), &form("The vendor is my call.")).unwrap();
        let by_an_agent = folder
            .text(VENDOR_FILE)
            .unwrap()
            .replace("Vendor choice", "Vendor");
        rewrite_keeping_its_time(&folder.vault.join(VENDOR_FILE), by_an_agent.as_bytes());
        let before = folder.texts(&files);
        assert_eq!(
            block_on(write_all(&folder.root(), prepared)),
            Err(coded(FILE_CHANGED, VENDOR_FILE))
        );
        assert_eq!(folder.texts(&files), before);

        // The log changes after the read, keeping its time: the document and the note are both
        // taken back.
        dated_long_ago(&folder.vault.join(VENDOR_FILE), by_an_agent.as_bytes());
        let (_, _, prepared) =
            prepare_add_relation(&vault, &folder.root(), &form("The vendor is my call.")).unwrap();
        rewrite_keeping_its_time(&folder.vault.join(READ_LOG_PATH), b"# Read log\n\n");
        let before = folder.texts(&files);
        assert_eq!(
            block_on(write_all(&folder.root(), prepared)),
            Err(coded(FILE_CHANGED, READ_LOG_PATH))
        );
        assert_eq!(folder.texts(&files), before);
        assert!(!folder.vault.join(NOTE).exists());
    }

    #[test]
    fn a_take_back_that_fails_on_the_document_keeps_the_note_its_claim_cites() {
        let folder = Folder::plant("take-back-stops");
        let vault = open(&folder.root()).unwrap();
        let (_, _, prepared) =
            prepare_add_relation(&vault, &folder.root(), &form("The vendor is my call.")).unwrap();
        let mut done = Vec::new();
        for file in prepared.into_iter().take(2) {
            block_on(write_one(&folder.root(), &file)).unwrap();
            done.push(file);
        }
        // Someone edits the document between its write and the take-back, inside the time the
        // write left: it cannot be taken back, so the note its new claim cites must stay.
        let edited = format!("{}\nMine.\n", folder.text(VENDOR_FILE).unwrap());
        rewrite_keeping_its_time(&folder.vault.join(VENDOR_FILE), edited.as_bytes());
        let left = block_on(take_back(&folder.root(), done));
        assert_eq!(left, vec![VENDOR_FILE.to_string(), NOTE.to_string()]);
        assert!(folder.text(NOTE).is_some());
        assert_eq!(folder.text(VENDOR_FILE), Some(edited));
    }

    #[cfg(unix)]
    #[test]
    fn on_unix_undo_naming_a_note_under_a_linked_notes_folder_reads_and_removes_nothing_outside() {
        let folder = Folder::plant("linked-notes");
        let outside = folder.base.join("outside");
        std::fs::create_dir_all(&outside).unwrap();
        let text = "2026-12-04\n\nSomeone else's file.\n";
        std::fs::write(outside.join("2026-12-04-1.md"), text).unwrap();
        std::os::unix::fs::symlink(&outside, folder.vault.join("sources/notes")).unwrap();
        let receipt = HandReceipt {
            created: vec![organization_documents::CreatedFile {
                path: NOTE.into(),
                version: organization_documents::version_of(text),
            }],
            changed: Vec::new(),
        };
        assert_eq!(
            block_on(organization_undo_hand_write(folder.root(), receipt)),
            Err(format!("organization-hand-changed-since: {NOTE}"))
        );
        assert_eq!(
            std::fs::read_to_string(outside.join("2026-12-04-1.md")).unwrap(),
            text
        );
    }

    #[test]
    fn a_promise_is_closed_leaves_today_and_is_undone_byte_for_byte() {
        const PROMISE: &str = "organization/commitments/ledger-access";
        const PROMISE_FILE: &str = "organization/commitments/ledger-access.md";
        let folder = Folder::plant("close-promise");
        let files = [NOTE, PROMISE_FILE, READ_LOG_PATH];
        let before = folder.texts(&files);
        let close = |when: &str| {
            block_on(organization_add_relation(
                folder.root(),
                PROMISE.into(),
                "state".into(),
                "done".into(),
                "said".into(),
                Some(FINANCE_LEAD.into()),
                when.into(),
                "You are in the ledger now.".into(),
                TODAY.into(),
            ))
        };
        let is_open = || {
            let today = crate::organization::today::organization_today(
                folder.root(),
                TODAY.into(),
                None,
                None,
            );
            let promises = block_on(today).unwrap().promises;
            promises
                .iter()
                .any(|promise| promise.commitment.slug == PROMISE)
        };
        assert!(is_open());
        assert_eq!(
            close("2026-11-11").unwrap_err(),
            "organization-hand-newer-state: 2026-11-12"
        );
        assert_eq!(folder.texts(&files), before, "a refusal writes nothing");

        let closed = close("2026-12-04").unwrap();
        assert_eq!(closed.note, NOTE);
        assert!(!is_open());
        assert!(folder.text(NOTE).unwrap().contains("Finance lead"));

        block_on(organization_undo_hand_write(folder.root(), closed.receipt)).unwrap();
        assert_eq!(folder.texts(&files), before);
        assert!(is_open());
    }

    const GOAL: &str = "organization/goals/faster-refunds";
    const GOAL_FILE: &str = "organization/goals/faster-refunds.md";

    fn reading_form(value: &str) -> ReadingForm {
        ReadingForm {
            goal: GOAL.into(),
            name: "days to pay".into(),
            value: value.into(),
            basis: "said".into(),
            by: Some(LEAD.into()),
            when: "2026-12-04".into(),
            sample: Some("12".into()),
            sentence: "It took nine days to pay last week.".into(),
            today: Day::parse(TODAY).unwrap(),
        }
    }

    fn add_reading(folder: &Folder, form: ReadingForm) -> Result<AddedReading, String> {
        block_on(organization_add_reading(
            folder.root(),
            form.goal,
            form.name,
            form.value,
            form.basis,
            form.by,
            form.when,
            form.sample,
            form.sentence,
            form.today.to_string(),
        ))
    }

    #[test]
    fn a_reading_is_written_read_as_standing_and_undone_byte_for_byte() {
        let folder = Folder::plant("reading");
        let files = [NOTE, GOAL_FILE, READ_LOG_PATH];
        let before = folder.texts(&files);
        let refused = add_reading(&folder, reading_form("about 9"));
        assert_eq!(
            refused.unwrap_err(),
            "organization-hand-not-a-number: about 9"
        );
        assert_eq!(folder.texts(&files), before, "a refusal writes nothing");

        let added = add_reading(&folder, reading_form("9")).unwrap();
        assert_eq!(
            (added.note.as_str(), added.name.as_str()),
            (NOTE, "days to pay")
        );
        let json = serde_json::to_value(&added).unwrap();
        assert_eq!(json["receipt"]["created"][0]["path"], NOTE);
        assert_eq!(json["receipt"]["changed"][0]["path"], GOAL_FILE);
        assert_eq!(json["receipt"]["changed"][1]["path"], READ_LOG_PATH);

        let measures = block_on(crate::organization::measures::organization_measures(
            folder.root(),
            TODAY.into(),
        ))
        .unwrap();
        let goal = measures
            .goals
            .iter()
            .find(|goal| goal.slug == GOAL)
            .unwrap();
        let measure = &goal.measures[0];
        assert_eq!(measure.name, "days to pay");
        assert_eq!(measure.readings.len(), 1);
        assert_eq!(
            (measure.readings[0].value.0, measure.readings[0].sample),
            (9.0, Some(12))
        );
        assert_eq!(measure.readings[0].source, NOTE);

        block_on(organization_undo_hand_write(folder.root(), added.receipt)).unwrap();
        assert_eq!(folder.texts(&files), before);
        let measures = block_on(crate::organization::measures::organization_measures(
            folder.root(),
            TODAY.into(),
        ))
        .unwrap();
        assert!(measures.goals.iter().all(|goal| goal.slug != GOAL));
    }

    #[test]
    fn a_document_is_added_and_undone_and_refusals_arrive_coded() {
        let folder = Folder::plant("document");
        let added = block_on(organization_add_document(
            folder.root(),
            "system".into(),
            "Payment gateway".into(),
            TODAY.into(),
        ))
        .unwrap();
        assert_eq!(added.slug, "organization/systems/payment-gateway");
        let path = format!("{}.md", added.slug);
        assert!(
            folder
                .text(&path)
                .unwrap()
                .starts_with("---\ntype: system\n")
        );
        let taken = block_on(organization_add_document(
            folder.root(),
            "system".into(),
            "payment  GATEWAY".into(),
            TODAY.into(),
        ));
        assert_eq!(
            taken.unwrap_err(),
            "organization-hand-title-taken: organization/systems/payment-gateway"
        );
        block_on(organization_undo_hand_write(folder.root(), added.receipt)).unwrap();
        assert!(folder.text(&path).is_none());

        // A title in Hangul names its file on disk, and that file is undone like any other.
        let named = block_on(organization_add_document(
            folder.root(),
            "role".into(),
            "\u{ACB0}\u{C81C} \u{B2F4}\u{B2F9}".into(),
            TODAY.into(),
        ))
        .unwrap();
        assert_eq!(
            named.slug,
            "organization/roles/\u{ACB0}\u{C81C}-\u{B2F4}\u{B2F9}"
        );
        let named_path = format!("{}.md", named.slug);
        assert!(
            folder
                .text(&named_path)
                .unwrap()
                .starts_with("---\ntype: role\n")
        );
        block_on(organization_undo_hand_write(folder.root(), named.receipt)).unwrap();
        assert!(folder.text(&named_path).is_none());

        let written = add_relation(
            &folder,
            RelationForm {
                basis: "written".into(),
                by: None,
                ..form("The manual says so.")
            },
        );
        assert_eq!(written.unwrap_err(), "organization-hand-written-by-hand");
        assert_eq!(
            organization_relation_choices("goal".into(), "role".into()),
            Ok(vec!["wanted_by".to_string(), "opposed_by".to_string()])
        );
        assert_eq!(
            organization_relation_choices("person".into(), "role".into()),
            Err("organization-hand-type: person".to_string())
        );
    }
}
