//! The organization folder's commands: the Organization screen's one read, the brief before a
//! meeting, the org chart, the report, the map (`map.rs`) and what a person makes by hand on it
//! (`hand.rs`), the jobs a person taught the AI (`jobs.rs`, read by `operations/`), the measures (`measures.rs`), each process's flow (`flow.rs`), Today and how sure
//! each answer is (`today.rs`), the deliverables and each one judged line by line, the judge of an
//! agent's write, a person's ruling and its Undo, and the read log. The rules
//! are `organization_documents`; questions run on the read pool, what a
//! write is prepared or judged from on the folder pool, and every write goes
//! through the path a person's save takes, checked against the text that was read.

pub mod agent_write;
pub mod flow;
pub mod hand;
pub mod jobs;
pub mod map;
pub mod measures;
pub mod operations;
pub mod reads;
pub mod today;

use std::collections::BTreeSet;

use confined_files::{VaultRoot, composed_name};
use organization_documents::{
    CurrentFile, Day, Deliverables, FolderRead, MeetingBrief, OrganizationChart,
    OrganizationReport, Overview, READ_LOG_PATH, READ_LOG_SLUG, RuleOutAsk, Ruled, RulesFolder,
    RulingRefusal, Unreadable, WriteJudgement, append_quoted_entry, append_read_entry,
    ask_rule_out, deliverables, is_read_time, judge_write, meeting_brief, overview, read_folder,
    read_sources, reads_back_as_written, refuse_outside_organization, restore_ruled_out,
    rule_answer_out, rule_out, tell_taught_jobs,
};
use serde::Serialize;

use crate::open_vault::{Pool, run_on};
use atlas_contract::coded_error::coded;
use granted_vault::{
    CheckedWriteError, GrantedVault, SaveOver, create_vault_text_file,
    write_vault_text_file_checked,
};

/// The file changed on disk between the read a write was made from and the write: read again.
const FILE_CHANGED: &str = "organization-file-changed";
/// The file is not UTF-8 text, so it is not rewritten.
const NOT_UTF8: &str = "organization-not-utf8";
const NOT_A_DOCUMENT: &str = "organization-not-a-document";
const RULING_REFUSED: &str = "organization-ruling-refused";
/// What an Undo would take back is no longer as it was written, as a hand write's Undo says it.
const CHANGED_SINCE: &str = "organization-hand-changed-since";
/// The day sent is not a calendar day written `YYYY-MM-DD` (for the read log, that day then an
/// ISO-8601 time), so nothing can be judged or dated on it.
const BAD_TODAY: &str = "organization-bad-today";

/// `today` as the day a command reads or writes on, or the coded refusal: every command that takes
/// a day calls this first, so no builder ever compares or writes a day the page sent malformed.
fn day_of(today: &str) -> Result<Day, String> {
    Day::parse(today).ok_or_else(|| coded(BAD_TODAY, today))
}

fn open(root_path: &str) -> Result<VaultRoot, String> {
    let root = GrantedVault::named(root_path)?;
    root.open().map_err(|error| error.to_string())
}

/// The text of the vault file `slug` names, `None` when nothing is there. A file that is not
/// UTF-8 is refused, so no write is ever made from a lossy reading of it.
fn read_text(vault: &VaultRoot, slug: &str) -> Result<Option<String>, String> {
    let file = vault.read_path(slug).map_err(|error| error.to_string())?;
    let Some(snapshot) = file.read_snapshot().map_err(|error| error.to_string())? else {
        return Ok(None);
    };
    String::from_utf8(snapshot.bytes)
        .map(Some)
        .map_err(|_| coded(NOT_UTF8, slug))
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
        RulingRefusal::ChangedSinceAsked(slug) => coded(FILE_CHANGED, format!("{slug}.md")),
        RulingRefusal::ChangedSinceRuled(slug) => coded(CHANGED_SINCE, format!("{slug}.md")),
        other => coded(RULING_REFUSED, other),
    }
}

/// A write prepared from one read: the new text, the claims it changes (`None` for a write that
/// is not a ruling), and the text of the file it was made from (`None` for a file that was not
/// there).
struct PreparedWrite {
    relative_path: String,
    text: String,
    claims: Option<Vec<String>>,
    read: Option<String>,
}

/// Writes `prepared` when it changes anything, refusing it when the file no longer holds the text
/// it was made from. Answers the claims it changed.
async fn write_prepared(root_path: String, prepared: PreparedWrite) -> Result<Vec<String>, String> {
    let PreparedWrite {
        relative_path,
        text,
        claims,
        read,
    } = prepared;
    if claims.as_ref().is_some_and(Vec::is_empty) {
        return Ok(Vec::new());
    }
    let changed_on_disk = || coded(FILE_CHANGED, &relative_path);
    if let Some(before) = read {
        write_vault_text_file_checked(
            root_path,
            relative_path.clone(),
            text,
            SaveOver::Text(before),
        )
        .await
        .map_err(|error| match error {
            CheckedWriteError::Conflict(_) => changed_on_disk(),
            CheckedWriteError::Other(words) => words,
        })?;
    } else {
        let created = create_vault_text_file(root_path, relative_path.clone(), text).await?;
        if !created {
            return Err(changed_on_disk());
        }
    }
    Ok(claims.unwrap_or_default())
}

/// The Organization screen's value for the granted folder at `root_path` on `today`. A document
/// that cannot be read is counted in the answer; only a folder that is not granted fails the call.
#[tauri::command]
pub async fn organization_overview(root_path: String, today: String) -> Result<Overview, String> {
    let today = day_of(&today)?;
    let vault = open(&root_path)?;
    Ok(run_on(Pool::Read, move || {
        let mut answer = overview(&read_folder(&vault), &today);
        // Jobs that cannot be listed leave every work unmarked: the folder is still answered.
        tell_taught_jobs(&mut answer, &RulesFolder::read(&vault).unwrap_or_default());
        Ok(answer)
    })
    .await?)
}

/// The brief before a meeting of the seats in `room` (role slugs, in the order the person ticked
/// them) for the granted folder at `root_path` on `today`. A slug that is no seat is dropped; only
/// a folder that is not granted or cannot be opened fails the call.
#[tauri::command]
pub async fn organization_meeting_brief(
    root_path: String,
    room: Vec<String>,
    today: String,
) -> Result<MeetingBrief, String> {
    let today = day_of(&today)?;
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
pub async fn organization_chart(
    root_path: String,
    today: String,
) -> Result<OrganizationChart, String> {
    let today = day_of(&today)?;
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
pub async fn organization_report(
    root_path: String,
    today: String,
) -> Result<OrganizationReport, String> {
    let today = day_of(&today)?;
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
/// first, each with the count of its lines' marks and judged whole, all from one read of the
/// folder. Only a folder that is not granted or cannot be opened fails the call.
#[tauri::command]
pub async fn organization_deliverables(
    root_path: String,
    today: String,
) -> Result<Deliverables, String> {
    let today = day_of(&today)?;
    let vault = open(&root_path)?;
    Ok(run_on(Pool::Read, move || {
        Ok(deliverables(&read_folder(&vault), &today))
    })
    .await?)
}

/// The judgement of an agent writing `text` at the vault path `path`: what refuses it, and what
/// the folder's next read sets aside.
#[tauri::command]
pub async fn organization_judge_write(
    root_path: String,
    path: String,
    text: String,
) -> Result<WriteJudgement, String> {
    let vault = open(&root_path)?;
    Ok(run_on(Pool::Folder, move || {
        let current = CurrentText::read(&vault, &path);
        Ok(judged(&vault, &path, &text, &current))
    })
    .await?)
}

/// What stands against leaving `text` at `path`, where `current` is now.
fn judged(vault: &VaultRoot, path: &str, text: &str, current: &CurrentText) -> WriteJudgement {
    let folder = read_folder(vault);
    let sources = |cited| read_sources(vault, cited);
    judge_write(path, text, current.as_current(), &folder, sources)
}

/// The ruling `rule` makes on `slug`, made from one read of the document.
fn prepare_ruling(
    vault: &VaultRoot,
    slug: &str,
    rule: impl FnOnce(FolderRead) -> Result<Ruled, RulingRefusal>,
) -> Result<PreparedWrite, String> {
    refuse_outside_organization(slug).map_err(ruling_error)?;
    let read = read_text(vault, slug)?
        .ok_or_else(|| ruling_error(RulingRefusal::NoDocument(slug.to_string())))?;
    let folder = read_folder(vault);
    let folder_text = folder
        .document(slug)
        .map(|document| document.document.raw.as_str());
    if folder_text != Some(read.as_str()) {
        return Err(coded(FILE_CHANGED, format!("{slug}.md")));
    }
    let ruled = rule(folder).map_err(ruling_error)?;
    Ok(PreparedWrite {
        relative_path: format!("{slug}.md"),
        text: ruled.text,
        claims: Some(ruled.ids),
        read: Some(read),
    })
}

/// The ruling of `says` on `slug` as `answer`, by a person who saw the claims `shown`.
fn prepare_rule(
    vault: &VaultRoot,
    slug: &str,
    says: &str,
    answer: &str,
    shown: &[String],
    today: &Day,
) -> Result<PreparedWrite, String> {
    prepare_ruling(vault, slug, |folder| {
        rule_out(folder, slug, says, answer, shown, today)
    })
}

/// The ruling that `answer` is not so for `says` on `slug`, as `asked` told the person.
fn prepare_rule_out(
    vault: &VaultRoot,
    slug: &str,
    says: &str,
    answer: &str,
    asked: &RuleOutAsk,
    today: &Day,
) -> Result<PreparedWrite, String> {
    prepare_ruling(vault, slug, |folder| {
        rule_answer_out(folder, slug, says, answer, asked, today)
    })
}

/// The Undo of the ruling that wrote `on` into the claims of `slug` that `claims` identify, made
/// from one read of the document.
fn prepare_restore(
    vault: &VaultRoot,
    slug: &str,
    claims: &[String],
    on: &str,
) -> Result<PreparedWrite, String> {
    refuse_outside_organization(slug).map_err(ruling_error)?;
    let read = read_text(vault, slug)?
        .ok_or_else(|| ruling_error(RulingRefusal::NoDocument(slug.to_string())))?;
    let restored = restore_ruled_out(slug, &read, claims, on).map_err(ruling_error)?;
    Ok(PreparedWrite {
        relative_path: format!("{slug}.md"),
        text: restored.text,
        claims: Some(restored.ids),
        read: Some(read),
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
        text: append_read_entry(read.as_deref(), at, sources, writer),
        claims: None,
        read,
    })
}

/// What a ruling wrote: what identifies each claim it ruled out, and the date it
/// wrote on them, which its Undo hands back.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Ruling {
    claims: Vec<String>,
    on: String,
}

/// Says `answer` is how it is for `says` on the document `slug`: every other answer that stands, or
/// would once those are gone, is ruled out on `today`. `shown` is the `claimIds` of every answer to
/// `says` as the screen's overview gave them; other claims by now are refused. Answers the claims
/// ruled out, none when nothing changed.
#[tauri::command]
pub async fn organization_rule(
    root_path: String,
    slug: String,
    says: String,
    answer: String,
    shown: Vec<String>,
    today: String,
) -> Result<Ruling, String> {
    let today = day_of(&today)?;
    let vault = open(&root_path)?;
    let on = today.to_string();
    let prepared = run_on(Pool::Folder, move || {
        Ok(prepare_rule(&vault, &slug, &says, &answer, &shown, &today))
    })
    .await??;
    let claims = write_prepared(root_path, prepared).await?;
    Ok(Ruling { claims, on })
}

/// What [`organization_rule_out`] would do, for the question asked before it: the claims it would
/// mark and the other answers that would stand again. `shown` is the answer's `claimIds` as the
/// screen's overview gave them; an answer whose claims are others by now is refused. Writes nothing.
#[tauri::command]
pub async fn organization_ask_rule_out(
    root_path: String,
    slug: String,
    says: String,
    answer: String,
    shown: Vec<String>,
    today: String,
) -> Result<RuleOutAsk, String> {
    let today = day_of(&today)?;
    let vault = open(&root_path)?;
    run_on(Pool::Folder, move || {
        Ok(match refuse_outside_organization(&slug) {
            Ok(()) => ask_rule_out(read_folder(&vault), &slug, &says, &answer, &shown, &today),
            Err(refusal) => Err(refusal),
        })
    })
    .await?
    .map_err(ruling_error)
}

/// Says `answer` is not so for `says` on the document `slug`: the claims that give it are ruled out
/// on `today`, and stay in the file. Refused when the answer does not stand, or when this would do
/// anything but what `asked` ([`organization_ask_rule_out`]) said. Answers the claims ruled out,
/// which [`organization_restore`] puts back. Only a person's press calls it.
#[tauri::command]
pub async fn organization_rule_out(
    root_path: String,
    slug: String,
    says: String,
    answer: String,
    asked: RuleOutAsk,
    today: String,
) -> Result<Ruling, String> {
    let today = day_of(&today)?;
    let vault = open(&root_path)?;
    let on = today.to_string();
    let prepared = run_on(Pool::Folder, move || {
        Ok(prepare_rule_out(
            &vault, &slug, &says, &answer, &asked, &today,
        ))
    })
    .await??;
    let claims = write_prepared(root_path, prepared).await?;
    Ok(Ruling { claims, on })
}

/// Undoes one ruling: removes `ruled_out` from every claim of the document `slug` that `claims`
/// identify, or is refused, changing nothing, when one of them no longer stands as that ruling on
/// `on` left it.
#[tauri::command]
pub async fn organization_restore(
    root_path: String,
    slug: String,
    claims: Vec<String>,
    on: String,
) -> Result<(), String> {
    let vault = open(&root_path)?;
    let prepared = run_on(Pool::Folder, move || {
        Ok(prepare_restore(&vault, &slug, &claims, &on))
    })
    .await??;
    write_prepared(root_path, prepared).await.map(drop)
}

/// Appends one entry to `organization/_log.md`: `sources` were read at `at` by `writer`. Only a
/// source the folder lists, under a name an entry can hold, is logged, and nothing is written
/// when none is left; those that a claim quotes now are named as quoted too, so that an undo of the
/// claims offers them again. An `at` that is not a day then a time is refused.
#[tauri::command]
pub async fn organization_log_read(
    root_path: String,
    sources: Vec<String>,
    writer: String,
    at: String,
) -> Result<(), String> {
    if !is_read_time(&at) {
        return Err(coded(BAD_TODAY, &at));
    }
    let vault = open(&root_path)?;
    let prepared = run_on(Pool::Folder, move || {
        let listed: BTreeSet<String> = vault.raw_source_paths().paths.into_iter().collect();
        let sources: BTreeSet<String> = sources
            .iter()
            .map(|source| composed_name(source).into_owned())
            .filter(|source| listed.contains(source) && reads_back_as_written(source))
            .collect();
        let sources: Vec<String> = sources.into_iter().collect();
        Ok(if sources.is_empty() {
            Ok(None)
        } else {
            prepare_log_entry(&vault, &sources, &writer, &at).map(|mut prepared| {
                let quoted = read_folder(&vault).quoted_sources();
                let quoted: Vec<String> = sources
                    .into_iter()
                    .filter(|source| quoted.contains(source))
                    .collect();
                if !quoted.is_empty() {
                    prepared.text = append_quoted_entry(&prepared.text, &at, &quoted, &writer);
                }
                Some(prepared)
            })
        })
    })
    .await??;
    match prepared {
        Some(prepared) => write_prepared(root_path, prepared).await.map(|_| ()),
        None => Ok(()),
    }
}

#[cfg(test)]
mod tests {
    use std::path::{Path, PathBuf};
    use std::time::{Duration, UNIX_EPOCH};

    use super::*;
    use granted_vault::EnforcedScope;
    use tauri::async_runtime::block_on;
    use test_folder::rewrite_keeping_its_time;

    pub(super) const RULED_DOCUMENT: &str = "---\ntype: decision\ntitle: Threshold\nsummary: When.\nclaims:\n  - says: threshold\n    value: 500\n    basis: written\n    when: 2025-06-01\n    source: sources/manual.md\n    quote: \"above 500\"\n  - says: threshold\n    value: 700\n    basis: seen\n    when: 2026-11-20\n    source: sources/manual.md\n    quote: \"now 700\"\n---\n\n## Summary\n\n## Open questions\n\n## My reading\n";
    pub(super) const SLUG: &str = "organization/decisions/threshold";

    /// A granted folder holding one decision and two sources, removed when dropped. Every file
    /// is dated long ago, so a write made during the test always moves its modification time.
    pub(super) struct Folder {
        base: test_folder::TestFolder,
        vault: PathBuf,
        _scope: EnforcedScope,
    }

    impl Folder {
        pub(in crate::organization) fn plant(name: &str) -> Self {
            let base = test_folder::TestFolder::new(&format!("organization-{name}"));
            let vault = base.join("vault");
            std::fs::create_dir_all(vault.join("organization/decisions")).unwrap();
            std::fs::create_dir_all(vault.join("sources")).unwrap();
            std::fs::create_dir_all(base.join("elsewhere")).unwrap();
            std::fs::write(vault.join("sources/manual.md"), "above 500, and now 700.\n").unwrap();
            std::fs::write(vault.join("sources/unread.md"), "nothing cited\n").unwrap();
            let vault = confined_files::verbatim::canonicalize(vault).unwrap();
            let folder = Self {
                _scope: EnforcedScope::granting(std::slice::from_ref(&vault)),
                base,
                vault,
            };
            folder.write(&format!("{SLUG}.md"), RULED_DOCUMENT.as_bytes());
            folder
        }

        pub(in crate::organization) fn root(&self) -> String {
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

    /// What identifies the claims of `says` on `slug` the overview shows: those of `answer`, or all.
    fn shown(
        folder: &Folder,
        slug: &str,
        says: &str,
        answer: Option<&str>,
        today: &str,
    ) -> Vec<String> {
        let Ok(overview) = block_on(organization_overview(folder.root(), today.into())) else {
            return vec![];
        };
        overview
            .documents
            .iter()
            .filter(|document| document.slug == slug)
            .flat_map(|document| &document.relations)
            .filter(|relation| relation.says == says)
            .flat_map(|relation| &relation.answers)
            .filter(|given| {
                answer.is_none_or(|answer| given.to.as_ref().unwrap_or(&given.answer) == answer)
            })
            .flat_map(|given| given.claim_ids.clone())
            .collect()
    }

    fn rule_to(
        folder: &Folder,
        slug: &str,
        says: &str,
        answer: &str,
        today: &str,
    ) -> Result<Ruling, String> {
        block_on(organization_rule(
            folder.root(),
            slug.into(),
            says.into(),
            answer.into(),
            shown(folder, slug, says, None, today),
            today.into(),
        ))
    }

    fn rule_on(folder: &Folder, slug: &str, answer: &str, today: &str) -> Result<Ruling, String> {
        rule_to(folder, slug, "threshold", answer, today)
    }

    fn rule(folder: &Folder, slug: &str, answer: &str) -> Result<Ruling, String> {
        rule_on(folder, slug, answer, "2026-11-25")
    }

    fn not_so_to(
        folder: &Folder,
        slug: &str,
        says: &str,
        answer: &str,
    ) -> Result<(RuleOutAsk, Ruling), String> {
        let (root, day) = (folder.root(), "2026-11-25".to_string());
        let shown = shown(folder, slug, says, Some(answer), &day);
        let asked = block_on(organization_ask_rule_out(
            root,
            slug.into(),
            says.into(),
            answer.into(),
            shown,
            day.clone(),
        ))?;
        let ruled = rule_out_as(folder, slug, says, answer, &asked, &day)?;
        Ok((asked, ruled))
    }

    fn rule_out_as(
        folder: &Folder,
        slug: &str,
        says: &str,
        answer: &str,
        asked: &RuleOutAsk,
        today: &str,
    ) -> Result<Ruling, String> {
        block_on(organization_rule_out(
            folder.root(),
            slug.into(),
            says.into(),
            answer.into(),
            asked.clone(),
            today.into(),
        ))
    }

    fn ask_with_nothing_shown(folder: &Folder, today: &str) -> Result<RuleOutAsk, String> {
        block_on(organization_ask_rule_out(
            folder.root(),
            SLUG.into(),
            "threshold".into(),
            "700".into(),
            vec![],
            today.into(),
        ))
    }

    /// Asks as the panel does, then says it is not so.
    fn not_so(folder: &Folder, slug: &str, answer: &str) -> Result<Ruling, String> {
        not_so_to(folder, slug, "threshold", answer).map(|(_, ruled)| ruled)
    }

    /// The ruling that marked the claims at `places` of `text` on `on`.
    fn ruling_in(text: &str, places: &[usize], on: &str) -> Ruling {
        let document =
            organization_documents::OrganizationDocument::read(text.to_string()).unwrap();
        Ruling {
            claims: places
                .iter()
                .map(|place| document.claims()[*place].identity())
                .collect(),
            on: on.into(),
        }
    }

    fn ruling(places: &[usize], on: &str) -> Ruling {
        ruling_in(RULED_DOCUMENT, places, on)
    }

    fn restore(folder: &Folder, slug: &str, ruled: &Ruling) -> Result<(), String> {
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
        assert!(
            std::fs::read_to_string(&file)
                .unwrap()
                .contains("    ruled_out: 2026-11-25\n")
        );
        assert_eq!(rule(&folder, SLUG, "700"), Ok(ruling(&[], "2026-11-25")));
        assert_eq!(restore(&folder, SLUG, &ruled), Ok(()));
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

    /// A day sent unpadded, with another separator, a time-zone suffix, a five-digit year, a
    /// non-ASCII digit or empty is refused by each of the eighteen commands that read or write on a
    /// day, before anything is read or written: compared as text, `2026-12-1` would put every
    /// December due date before the 10th past due, and a ruling would write it into the file.
    #[test]
    fn every_command_on_a_day_refuses_a_day_not_written_yyyy_mm_dd_and_writes_nothing() {
        let folder = Folder::plant("bad-today");
        let file = folder.path(&format!("{SLUG}.md"));
        let wrong_days = [
            "2026-12-1",
            "2026/12/01",
            "2026-12-01Z",
            "12026-12-01",
            "2026-12-0\u{661}",
            "",
        ];
        for wrong in wrong_days {
            let root = folder.root();
            let day = || wrong.to_string();
            let some = |text: &str| Some(text.to_string());
            let nothing = RuleOutAsk::default();
            let answers: [Result<(), String>; 18] = [
                block_on(organization_overview(root.clone(), day())).map(drop),
                block_on(organization_meeting_brief(root.clone(), vec![], day())).map(drop),
                block_on(organization_chart(root.clone(), day())).map(drop),
                block_on(organization_report(root.clone(), day())).map(drop),
                block_on(organization_deliverables(root.clone(), day())).map(drop),
                rule_on(&folder, SLUG, "700", wrong).map(drop),
                ask_with_nothing_shown(&folder, wrong).map(drop),
                rule_out_as(&folder, SLUG, "threshold", "700", &nothing, wrong).map(drop),
                block_on(map::organization_map(root.clone(), day(), vec![])).map(drop),
                block_on(map::organization_map_ways(
                    root.clone(),
                    day(),
                    SLUG.into(),
                    SLUG.into(),
                    false,
                ))
                .map(drop),
                block_on(flow::organization_flow(root.clone(), day())).map(drop),
                block_on(measures::organization_measures(root.clone(), day())).map(drop),
                block_on(today::organization_today(root.clone(), day(), None, None)).map(drop),
                block_on(today::organization_certainty(root.clone(), day())).map(drop),
                block_on(hand::organization_add_document(
                    root.clone(),
                    "decision".into(),
                    "Vendor".into(),
                    day(),
                ))
                .map(drop),
                block_on(hand::organization_add_relation(
                    root.clone(),
                    SLUG.into(),
                    "decided_by".into(),
                    SLUG.into(),
                    "seen".into(),
                    None,
                    "2026-11-20".into(),
                    "It was so.".into(),
                    day(),
                ))
                .map(drop),
                block_on(hand::organization_add_reading(
                    root.clone(),
                    SLUG.into(),
                    "Cases".into(),
                    "3".into(),
                    "seen".into(),
                    None,
                    "2026-11-20".into(),
                    None,
                    "Three cases.".into(),
                    day(),
                ))
                .map(drop),
                block_on(hand::organization_set_target(
                    root,
                    SLUG.into(),
                    "Cases".into(),
                    "at_most".into(),
                    "3".into(),
                    some("2026-11-20"),
                    "seen".into(),
                    None,
                    "At most three.".into(),
                    day(),
                ))
                .map(drop),
            ];
            for (at, answer) in answers.into_iter().enumerate() {
                assert_eq!(
                    answer,
                    Err(coded(BAD_TODAY, wrong)),
                    "command {at} on {wrong:?}"
                );
            }
        }
        assert_eq!(std::fs::read_to_string(&file).unwrap(), RULED_DOCUMENT);
        assert!(!folder.path(READ_LOG_PATH).exists());
        assert!(!folder.path("organization/decisions/vendor.md").exists());
    }

    /// The log names only what the folder lists, and a time that is not a day then a time is
    /// refused: one with a line break would start a line of its own and log a file as read.
    #[test]
    fn the_read_log_names_only_listed_sources_and_refuses_a_time_it_cannot_hold() {
        let folder = Folder::plant("log-shape");
        let log = |sources: &[&str], at: &str| {
            block_on(organization_log_read(
                folder.root(),
                sources.iter().map(|source| (*source).to_string()).collect(),
                "agent:test".into(),
                at.into(),
            ))
        };
        let forged = "2026-11-25\n- sources/manual.md";
        assert_eq!(
            log(&["sources/unread.md"], forged),
            Err(coded(BAD_TODAY, forged))
        );
        assert!(!folder.path(READ_LOG_PATH).exists());

        log(
            &["sources/unread.md", "sources/nowhere.md"],
            "2026-11-25T10:00:00.000Z",
        )
        .unwrap();
        log(&["sources/nowhere.md"], "2026-11-25").unwrap();
        let written = std::fs::read_to_string(folder.path(READ_LOG_PATH)).unwrap();
        assert_eq!(
            organization_documents::read_log_sources(&written)
                .into_iter()
                .collect::<Vec<_>>(),
            ["sources/unread.md"]
        );
        assert_eq!(written.matches("] read |").count(), 1, "{written}");
    }

    #[test]
    fn a_source_whose_claims_were_undone_is_offered_again_and_one_read_for_nothing_is_not() {
        let folder = Folder::plant("log-undone");
        let unread = || {
            let read = block_on(organization_overview(folder.root(), "2026-11-26".into()));
            serde_json::to_value(read.unwrap()).unwrap()["sourcesUnread"].clone()
        };
        block_on(organization_log_read(
            folder.root(),
            vec!["sources/unread.md".into(), "sources/manual.md".into()],
            "agent:test".into(),
            "2026-11-25T10:00:00.000Z".into(),
        ))
        .unwrap();
        assert_eq!(unread(), serde_json::json!([]));
        std::fs::remove_file(folder.path(&format!("{SLUG}.md"))).unwrap();
        assert_eq!(unread(), serde_json::json!(["sources/manual.md"]));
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
    fn an_answer_that_is_not_so_is_marked_once_and_restored_to_the_same_bytes() {
        let folder = Folder::plant("not-so");
        let file = folder.path(&format!("{SLUG}.md"));
        let text = || std::fs::read_to_string(&file).unwrap();
        let ruled = not_so(&folder, SLUG, "700").unwrap();
        assert_eq!(ruled, ruling(&[1], "2026-11-25"));
        let marked = text();
        assert_eq!(
            marked,
            RULED_DOCUMENT.replace(
                "    quote: \"now 700\"\n",
                "    quote: \"now 700\"\n    ruled_out: 2026-11-25\n"
            )
        );
        // Pressed again, and an answer nobody gave: neither stands, and the file is not touched.
        for answer in ["700", "900"] {
            let refused = not_so(&folder, SLUG, answer).unwrap_err();
            assert!(refused.starts_with(RULING_REFUSED), "{refused}");
        }
        assert_eq!(text(), marked);
        assert_eq!(restore(&folder, SLUG, &ruled), Ok(()));
        assert_eq!(text(), RULED_DOCUMENT);
    }

    #[test]
    fn an_answer_that_is_not_so_is_refused_outside_the_granted_folder_and_its_documents() {
        let folder = Folder::plant("not-so-outside");
        let elsewhere = folder.base.join("elsewhere");
        let refused = block_on(organization_rule_out(
            elsewhere.to_string_lossy().to_string(),
            SLUG.into(),
            "threshold".into(),
            "700".into(),
            RuleOutAsk::default(),
            "2026-11-25".into(),
        ));
        assert_eq!(refused, Err("vault-root-not-granted".to_string()));
        for slug in ["capabilities/x", "organization/_log", "../elsewhere/x"] {
            assert_eq!(
                not_so(&folder, slug, "700"),
                Err(coded(NOT_A_DOCUMENT, slug))
            );
            let asked = RuleOutAsk::default();
            assert_eq!(
                rule_out_as(&folder, slug, "threshold", "700", &asked, "2026-11-25"),
                Err(coded(NOT_A_DOCUMENT, slug))
            );
        }
    }

    /// The person was asked about one claim; the file then changed before the press, or a claim of
    /// the ruling before the Undo. Both are refused and the file is left as it is.
    #[test]
    fn a_not_so_and_its_undo_are_refused_once_their_claims_are_others() {
        let folder = Folder::plant("not-so-others");
        let file = folder.path(&format!("{SLUG}.md"));
        let (asked, ruled) = not_so_to(&folder, SLUG, "threshold", "700").unwrap();
        assert_eq!(asked.claims, ruled.claims);
        let edited = std::fs::read_to_string(&file)
            .unwrap()
            .replace("now 700", "now some 700");
        folder.write(&format!("{SLUG}.md"), edited.as_bytes());
        assert_eq!(
            restore(&folder, SLUG, &ruled),
            Err(coded(CHANGED_SINCE, format!("{SLUG}.md")))
        );
        assert_eq!(std::fs::read_to_string(&file).unwrap(), edited);

        let again = "  - says: threshold\n    value: 700\n    basis: written\n    when: 2026-11-24\n    source: sources/manual.md\n    quote: \"and now 700\"\n---\n\n## Summary";
        let grown = RULED_DOCUMENT.replace("---\n\n## Summary", again);
        folder.write(&format!("{SLUG}.md"), grown.as_bytes());
        assert_eq!(
            rule_out_as(&folder, SLUG, "threshold", "700", &asked, "2026-11-25"),
            Err(coded(FILE_CHANGED, format!("{SLUG}.md")))
        );
        assert_eq!(std::fs::read_to_string(&file).unwrap(), grown);
    }

    #[test]
    fn a_change_between_the_read_and_a_not_so_is_refused_not_overwritten() {
        let folder = Folder::plant("not-so-changed");
        let day = Day::parse("2026-11-25").unwrap();
        let asked = RuleOutAsk {
            claims: ruling(&[1], "2026-11-25").claims,
            stands_again: vec![],
        };
        let vault = folder.open();
        let prepared = prepare_rule_out(&vault, SLUG, "threshold", "700", &asked, &day).unwrap();
        let edited = RULED_DOCUMENT.replace("title: Threshold", "title: Limit");
        let file = folder.path(&format!("{SLUG}.md"));
        rewrite_keeping_its_time(&file, edited.as_bytes());
        assert_eq!(
            block_on(write_prepared(folder.root(), prepared)),
            Err(coded(FILE_CHANGED, format!("{SLUG}.md")))
        );
        assert_eq!(std::fs::read_to_string(&file).unwrap(), edited);
    }

    #[test]
    fn a_relation_that_is_not_so_leaves_the_map_and_the_flow_until_it_is_restored() {
        let folder = Folder::plant("not-so-map");
        let fixture = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../organization-documents/tests/fixtures/flow-folder");
        copy_folder(&fixture, &folder.vault);
        let from = "organization/work/register-the-claim";
        let day = || "2026-11-25".to_string();
        let drawn = || {
            let map = block_on(map::organization_map(folder.root(), day(), vec![])).unwrap();
            let flow = block_on(flow::organization_flow(folder.root(), day())).unwrap();
            let map = serde_json::to_value(&map).unwrap();
            let next: Vec<serde_json::Value> = map["links"]
                .as_array()
                .unwrap()
                .iter()
                .filter(|link| link["from"] == from && link["says"] == "then")
                .map(|link| link["to"].clone())
                .collect();
            (next, serde_json::to_value(&flow).unwrap())
        };
        let before = drawn();
        let to = before.0[0].as_str().unwrap().to_string();
        let (_, ruled) = not_so_to(&folder, from, "then", &to).unwrap();
        assert_eq!(ruled.claims.len(), 1);
        let after = drawn();
        assert_eq!(after.0, before.0[1..], "only the relation picked goes");
        assert_ne!(after.1, before.1);
        assert_eq!(restore(&folder, from, &ruled), Ok(()));
        assert_eq!(drawn(), before);
    }

    /// Each change keeps the file's time, as one inside the clock's grain does: only the text the
    /// write was made from can see it.
    #[test]
    fn a_change_between_the_read_and_the_write_is_refused_not_overwritten() {
        let folder = Folder::plant("changed");
        let vault = folder.open();
        let changed = coded(FILE_CHANGED, format!("{SLUG}.md"));
        let edited_by_an_agent = RULED_DOCUMENT.replace("title: Threshold", "title: Limit");

        let day = Day::parse("2026-11-25").unwrap();
        let shown = shown(&folder, SLUG, "threshold", None, "2026-11-25");
        let prepared = prepare_rule(&vault, SLUG, "threshold", "700", &shown, &day).unwrap();
        rewrite_keeping_its_time(
            &folder.path(&format!("{SLUG}.md")),
            edited_by_an_agent.as_bytes(),
        );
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
        let prepared = prepare_restore(
            &vault,
            SLUG,
            &ruling(&[0], "2026-11-25").claims,
            "2026-11-25",
        )
        .unwrap();
        rewrite_keeping_its_time(
            &folder.path(&format!("{SLUG}.md")),
            edited_by_an_agent.as_bytes(),
        );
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
                vec!["sources/unread.md".into()],
                "agent:test".into(),
                "2026-11-25T10:00:00Z".into(),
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
        assert_eq!(day_five, ruling_in(&with_a_new_claim, &[2], "2026-11-25"));
        assert_eq!(restore(&folder, SLUG, &day_five), Ok(()));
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
            .join("../organization-documents/tests/fixtures/folder");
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
            .join("../organization-documents/tests/fixtures/folder");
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
            .join("../organization-documents/tests/fixtures/folder");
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
            .join("../organization-documents/tests/fixtures/folder");
        let _ = std::fs::remove_dir_all(folder.path("organization"));
        copy_folder(&fixture, &folder.vault);
        let json = serde_json::to_value(list(folder.root()).unwrap()).unwrap();
        assert_eq!(
            json["items"][0]["path"],
            "deliverables/2026-11-25-weekly.md"
        );
        assert_eq!(json["items"].as_array().map(Vec::len), Some(3));

        let weekly = &json["documents"][0];
        assert_eq!(weekly["path"], "deliverables/2026-11-25-weekly.md");
        assert_eq!(weekly["forCustomer"], true);
        assert_eq!(weekly["mine"], true);
        assert_eq!(json["documents"].as_array().map(Vec::len), Some(3));
    }

    /// The committed fixture, end to end through the commands the screen calls: a place where
    /// accounts differ is ruled on, leaves the list and dates the paper, and its Undo gives back
    /// the first overview.
    #[test]
    fn ruling_on_the_fixture_and_undoing_it_gives_back_the_first_overview() {
        let folder = Folder::plant("fixture");
        let fixture = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../organization-documents/tests/fixtures/folder");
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

        let to = "organization/roles/finance-lead";
        let ruled = rule_to(&folder, slug, "decided_by", to, "2026-11-25").unwrap();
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

        assert_eq!(restore(&folder, slug, &ruled), Ok(()));
        assert_eq!(overview_json(), first);
    }
}
