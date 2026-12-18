//! `serve`: the app's three source-text commands, its source search, its map analysis record read and
//! the open folder's name commands answered from bytes the caller holds, so the faked app runtime of
//! the browser tests gives a screen what the app gives it.
//!
//! One request per line, named as the app's command and its arguments are, with the file's bytes in
//! base64 and its modification time instead of a root on disk:
//!
//! ```text
//! {"command":"read_source_units","relativePath":"sources/notes.md","mtimeMs":978307200123,"bytes":"IyBGZWVzCg=="}
//! {"command":"read_source_passage","relativePath":…,"mtimeMs":…,"bytes":…,"anchor":"l3"}
//! {"command":"read_source_outline","relativePath":…,"mtimeMs":…,"bytes":…}
//! {"command":"search_source_units","relativePath":…,"mtimeMs":…,"bytes":…,"needle":"fees"}
//! {"command":"read_map_analysis_record","bytes":…}
//! {"command":"widest_mapped_share","lines":[{"total":40,"offMap":15},null]}
//! {"command":"read_project_source","files":{"shop.md":"LS0t…"},"projectSlug":"shop","scope":…,"inspection":…}
//! {"command":"read_note_texts","texts":["---\ntitle: A\n---\nText"]}
//! {"command":"recorded_unknowns_in_texts","notes":[["domains/shop","---\nkind: domain\n---\n"]]}
//! {"command":"read_round_texts","pages":[["---\nstatus: draft\n---\n",null]]}
//! {"command":"read_listed_folder","files":[{"relativePath":"shop.md","mtimeMs":1,"bytes":"LS0t…"}]}
//! {"command":"scan_agent_files","files":{"AGENTS.md":"# Guide"},"refused":{},"excludedFolder":null}
//! ```
//!
//! The app searches many files a request; here it is one file a line, answered with its part of the
//! app's reply (`matches` and `unit`) or `null` when nothing in it matches.
//!
//! The open folder's `open_vault_start`, `open_vault_changed` and `open_vault_resync` lines are in
//! `open_folder.rs`: the folder is sent once and held, as the app holds it.
//!
//! The other `open_vault_*` lines are in `name_search.rs`: they ask the names a held folder told, by
//! the `snapshot` number its answer gave, as the app's searches read its held folder's names. The
//! `open_vault_snapshot` line, which the app no longer has, still holds a snapshot's bytes for the
//! callers that build names without a folder. The program remembers the last few between lines.
//! Everything else a line asks, it carries.
//!
//! The editor's saves (`vault_edit.rs`), the wiki page-write verdict (`wiki_judgement.rs`), the
//! meaning-transition record (`meaning_transition.rs`) and a turn's baseline (`task_baseline.rs`)
//! each answer their own commands' lines.
//!
//! The questions about the folder a window holds (`graph_answers.rs`, `validation.rs`, `library.rs`,
//! `evidence.rs`, `tree_facts.rs`) carry `at`, the open and revision they are asked
//! on, and read the held folder itself. `open_vault_layout` (`layout.rs`) carries its request's
//! bytes beside it.
//!
//! The record's request carries no path: the app reads one fixed file, and a faked folder without it
//! is answered `absent` by the caller. Its bytes are the whole file, read at this program's clock;
//! the faked runtime's records stay under the app's tail bound.
//!
//! One answer per line, in order: `{"ok":<reply>}` with the reply the command gives a screen, or
//! `{"error":"<code>: <detail>"}` with the text the command fails with. A line that is no request is
//! answered `request-malformed`, and the next line is read.

use std::io::{self, BufRead, Write};

use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use map_analysis_record::{widest_share, MapAnalysisShare};
use raw_source_text::{read_source_outline, read_source_passage, read_whole_source};
use serde::{Deserialize, Serialize};

use self::agent_files::{answer_scan, ScanAsked};
use self::document_rank::{rank_documents, RankDocumentsRequest};
use self::open_folder::{HeldAt, HeldFolders};
use self::project_source::{
    answer_bindings, answer_measurement, answer_proposal, answer_reading, MeasureAsked,
    ProjectAsked, SentFiles,
};
use self::question_desk::{question_desk, QuestionDeskRequest, SentDeskFile};
use self::source_text::{answer_map_analysis_record, answer_read, answer_search, SentFile};
use crate::name_search::{
    HeldSnapshots, NameFilterRequest, RankProjectsRequest, SearchRequest, SimilarTitleRequest,
};

mod agent_files;
mod document_rank;
mod evidence;
mod graph_answers;
mod held_texts;
mod layout;
mod library;
mod meaning_transition;
mod open_folder;
mod project_source;
mod question_desk;
mod source_text;
mod task_baseline;
mod tree_facts;
mod validation;
mod vault_edit;
mod wiki_judgement;

/// The line is not JSON, names no command here, or lacks an argument.
const MALFORMED: &str = "request-malformed";

#[derive(Debug, Deserialize)]
#[serde(tag = "command")]
enum Request {
    #[serde(rename = "read_source_units")]
    Units(SentFile),
    #[serde(rename = "read_source_passage")]
    Passage {
        #[serde(flatten)]
        file: SentFile,
        anchor: String,
    },
    #[serde(rename = "read_source_outline")]
    Outline(SentFile),
    #[serde(rename = "search_source_units")]
    SourceSearch {
        #[serde(flatten)]
        file: SentFile,
        needle: String,
    },
    #[serde(rename = "read_map_analysis_record")]
    MapAnalysisRecord { bytes: String },
    #[serde(rename = "widest_mapped_share")]
    WidestMappedShare {
        lines: Vec<Option<MapAnalysisShare>>,
    },
    #[serde(rename = "open_vault_snapshot")]
    Snapshot { bytes: String, base: Option<u32> },
    #[serde(rename = "open_vault_search")]
    Search {
        snapshot: u32,
        request: SearchRequest,
    },
    #[serde(rename = "open_vault_name_filter")]
    NameFilter {
        snapshot: u32,
        request: NameFilterRequest,
    },
    #[serde(rename = "open_vault_similar_title")]
    SimilarTitle {
        snapshot: u32,
        request: SimilarTitleRequest,
    },
    #[serde(rename = "open_vault_rank_projects")]
    RankProjects {
        snapshot: u32,
        request: RankProjectsRequest,
    },
    #[serde(rename = "open_vault_start")]
    OpenStart { files: Vec<::open_folder::SentFile> },
    #[serde(rename = "open_vault_changed", rename_all = "camelCase")]
    OpenChanged {
        open_id: u32,
        files: Vec<::open_folder::SentFile>,
        /// A save of the app's own, as its editor commands tell it.
        #[serde(default)]
        own: bool,
    },
    #[serde(rename = "open_vault_resync", rename_all = "camelCase")]
    OpenResync { open_id: u32 },
    #[serde(rename = "read_project_source_bindings")]
    ProjectSourceBindings { files: SentFiles },
    #[serde(rename = "read_project_source")]
    ProjectSource(ProjectAsked),
    #[serde(rename = "propose_project_source")]
    ProposeProjectSource(ProjectAsked),
    #[serde(rename = "measure_project_source")]
    MeasureProjectSource(MeasureAsked),
    #[serde(rename = "scan_agent_files")]
    ScanAgentFiles(ScanAsked),
    #[serde(rename = "open_vault_rank_documents")]
    RankDocuments {
        snapshot: u32,
        request: RankDocumentsRequest,
        /// By position written as text: a tagged line reads no number as a key.
        #[serde(default)]
        files: std::collections::BTreeMap<String, String>,
    },
    #[serde(rename = "open_vault_question_desk")]
    QuestionDesk {
        snapshot: u32,
        request: QuestionDeskRequest,
        /// By path, each page and source the app would read.
        #[serde(default)]
        files: std::collections::BTreeMap<String, SentDeskFile>,
    },
    #[serde(rename = "vault_edit_frontmatter")]
    VaultEditFrontmatter(vault_edit::FrontmatterAsked),
    #[serde(rename = "vault_edit_body")]
    VaultEditBody(vault_edit::BodyAsked),
    #[serde(rename = "vault_edit_new_file")]
    VaultEditNewFile(vault_edit::NewFileAsked),
    #[serde(rename = "vault_edit_rename")]
    VaultEditRename(vault_edit::RenameAsked),
    #[serde(rename = "vault_edit_slug")]
    VaultEditSlug(vault_edit::SlugAsked),
    #[serde(rename = "vault_edit_text")]
    VaultEditText(vault_edit::TextAsked),
    #[serde(rename = "vault_edit_check_text")]
    VaultEditCheckText(vault_edit::CheckTextAsked),
    #[serde(rename = "vault_edit_description")]
    VaultEditDescription(vault_edit::DescriptionAsked),
    #[serde(rename = "vault_edit_evidence_mark")]
    VaultEditEvidenceMark(vault_edit::EvidenceMarkAsked),
    #[serde(rename = "vault_edit_patch_preview")]
    VaultEditPatchPreview(vault_edit::PatchPreviewAsked),
    #[serde(rename = "read_note_texts")]
    NoteTexts { texts: Vec<String> },
    #[serde(rename = "recorded_unknowns_in_texts")]
    UnknownsInTexts { notes: Vec<(String, String)> },
    #[serde(rename = "read_round_texts")]
    RoundTexts {
        pages: Vec<(String, Option<String>)>,
    },
    #[serde(rename = "read_listed_folder")]
    ListedFolder { files: Vec<::open_folder::SentFile> },
    #[serde(rename = "wiki_judge_page_write")]
    WikiJudgePageWrite(wiki_judgement::JudgePageWriteAsked),
    #[serde(rename = "meaning_transition_prepare")]
    MeaningTransitionPrepare(meaning_transition::PrepareAsked),
    #[serde(rename = "meaning_transition_verify")]
    MeaningTransitionVerify(meaning_transition::VerifyAsked),
    #[serde(rename = "meaning_transition_parse")]
    MeaningTransitionParse(meaning_transition::ParseAsked),
    #[serde(rename = "acp_task_baseline_capture")]
    AcpTaskBaselineCapture(task_baseline::CaptureAsked),
    #[serde(rename = "open_vault_layout")]
    OpenVaultLayout {
        at: HeldAt,
        #[serde(flatten)]
        asked: layout::LayoutAsked,
    },
    #[serde(rename = "open_vault_reach")]
    OpenVaultReach {
        at: HeldAt,
        #[serde(flatten)]
        asked: graph_answers::ReachAsked,
    },
    #[serde(rename = "open_vault_health")]
    OpenVaultHealth {
        at: HeldAt,
        #[serde(flatten)]
        asked: graph_answers::HealthAsked,
    },
    #[serde(rename = "open_vault_changes")]
    OpenVaultChanges {
        at: HeldAt,
        #[serde(flatten)]
        asked: graph_answers::ChangesAsked,
    },
    #[serde(rename = "open_vault_validation")]
    OpenVaultValidation {
        at: HeldAt,
        #[serde(flatten)]
        asked: validation::ValidationAsked,
    },
    #[serde(rename = "open_vault_line_cite")]
    OpenVaultLineCite {
        at: HeldAt,
        #[serde(flatten)]
        asked: validation::LineCiteAsked,
    },
    #[serde(rename = "open_vault_library")]
    OpenVaultLibrary {
        at: HeldAt,
        #[serde(flatten)]
        asked: library::LibraryAsked,
    },
    #[serde(rename = "open_vault_evidence_states")]
    OpenVaultEvidenceStates {
        at: HeldAt,
        #[serde(flatten)]
        asked: evidence::EvidenceStatesAsked,
    },
    #[serde(rename = "open_vault_doc_dates")]
    OpenVaultDocDates {
        at: HeldAt,
        #[serde(flatten)]
        asked: evidence::DocDatesAsked,
    },
    #[serde(rename = "open_vault_tree_facts")]
    OpenVaultTreeFacts {
        at: HeldAt,
        #[serde(flatten)]
        asked: tree_facts::TreeFactsAsked,
    },
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "lowercase")]
enum Answer<T> {
    Ok(T),
    Error(String),
}

/// Answers every line of `input` until it ends. O(the line's bytes) a line, then the read's own cost.
pub(crate) fn answer_lines(input: &mut dyn BufRead, output: &mut dyn Write) -> io::Result<()> {
    let mut line = Vec::new();
    let mut snapshots = HeldSnapshots::default();
    let mut folders = HeldFolders::default();
    while input.read_until(b'\n', &mut line)? > 0 {
        let mut answer = answer_line(&line, &mut snapshots, &mut folders)?;
        answer.push(b'\n');
        output.write_all(&answer)?;
        output.flush()?;
        line.clear();
    }
    Ok(())
}

fn answer_line(
    line: &[u8],
    snapshots: &mut HeldSnapshots,
    folders: &mut HeldFolders,
) -> serde_json::Result<Vec<u8>> {
    match serde_json::from_slice(line) {
        Ok(Request::Units(file)) => answer_read(&file, read_whole_source),
        Ok(Request::Passage { file, anchor }) => answer_read(&file, |bytes, extension| {
            read_source_passage(bytes, extension, &anchor)
        }),
        Ok(Request::Outline(file)) => answer_read(&file, read_source_outline),
        Ok(Request::SourceSearch { file, needle }) => answer_search(&file, &needle),
        Ok(Request::MapAnalysisRecord { bytes }) => answer_map_analysis_record(&bytes),
        Ok(Request::WidestMappedShare { lines }) => {
            serde_json::to_vec(&Answer::Ok(widest_share(&lines)))
        }
        Ok(Request::Snapshot { bytes, base }) => match STANDARD.decode(bytes) {
            Ok(body) => answered(snapshots.hold(&body, base)),
            Err(error) => malformed(&error),
        },
        Ok(Request::Search { snapshot, request }) => answered(snapshots.search(snapshot, request)),
        Ok(Request::NameFilter { snapshot, request }) => answered(
            snapshots
                .filter_names(snapshot, request)
                .map(|reply| STANDARD.encode(reply)),
        ),
        Ok(Request::SimilarTitle { snapshot, request }) => {
            answered(snapshots.similar_title(snapshot, request))
        }
        Ok(Request::RankProjects { snapshot, request }) => {
            answered(snapshots.rank_projects(snapshot, request))
        }
        Ok(Request::OpenStart { files }) => answered(folders.start(&files, snapshots)),
        Ok(Request::OpenChanged {
            open_id,
            files,
            own,
        }) => answered(folders.changed(open_id, &files, own, snapshots)),
        Ok(Request::OpenResync { open_id }) => answered(folders.resync(open_id, snapshots)),
        Ok(Request::ProjectSourceBindings { files }) => answered(answer_bindings(&files)),
        Ok(Request::ProjectSource(asked)) => answered(answer_reading(asked)),
        Ok(Request::ProposeProjectSource(asked)) => answered(answer_proposal(asked)),
        Ok(Request::MeasureProjectSource(asked)) => answered(answer_measurement(asked)),
        Ok(Request::ScanAgentFiles(asked)) => answered(answer_scan(asked)),
        Ok(Request::RankDocuments {
            snapshot,
            request,
            files,
        }) => answered(rank_documents(snapshots, snapshot, request, &files)),
        Ok(Request::QuestionDesk {
            snapshot,
            request,
            files,
        }) => answered(question_desk(snapshots, snapshot, request, &files)),
        Ok(Request::VaultEditFrontmatter(asked)) => answered(vault_edit::frontmatter(asked)),
        Ok(Request::VaultEditBody(asked)) => answered(vault_edit::body(asked)),
        Ok(Request::VaultEditNewFile(asked)) => answered(vault_edit::new_file(asked)),
        Ok(Request::VaultEditRename(asked)) => answered(vault_edit::rename(asked)),
        Ok(Request::VaultEditSlug(asked)) => answered(vault_edit::slug(asked)),
        Ok(Request::VaultEditText(asked)) => answered(vault_edit::text(asked)),
        Ok(Request::VaultEditCheckText(asked)) => answered(vault_edit::check_text(asked)),
        Ok(Request::VaultEditDescription(asked)) => answered(vault_edit::description(asked)),
        Ok(Request::VaultEditEvidenceMark(asked)) => answered(vault_edit::evidence_mark(asked)),
        Ok(Request::VaultEditPatchPreview(asked)) => answered(vault_edit::patch_preview(asked)),
        Ok(Request::NoteTexts { texts }) => answered(held_texts::note_texts(&texts)),
        Ok(Request::UnknownsInTexts { notes }) => answered(held_texts::unknowns(notes)),
        Ok(Request::RoundTexts { pages }) => answered(held_texts::round_texts(&pages)),
        Ok(Request::ListedFolder { files }) => answered(held_texts::listed_folder(&files)),
        Ok(Request::WikiJudgePageWrite(asked)) => answered(wiki_judgement::judge_page_write(asked)),
        Ok(Request::MeaningTransitionPrepare(asked)) => {
            answered(meaning_transition::prepare(asked))
        }
        Ok(Request::MeaningTransitionVerify(asked)) => answered(meaning_transition::verify(asked)),
        Ok(Request::MeaningTransitionParse(asked)) => answered(meaning_transition::parse(asked)),
        Ok(Request::AcpTaskBaselineCapture(asked)) => answered(task_baseline::capture(asked)),
        Ok(Request::OpenVaultLayout { at, asked }) => {
            answered(folders.ask(at, |folder| layout::layout(folder, &asked)))
        }
        Ok(Request::OpenVaultReach { at, asked }) => {
            answered(folders.ask(at, |folder| graph_answers::reach(folder, asked)))
        }
        Ok(Request::OpenVaultHealth { at, asked }) => {
            answered(folders.ask(at, |folder| graph_answers::health(folder, asked)))
        }
        Ok(Request::OpenVaultChanges { at, asked }) => {
            answered(folders.ask(at, |folder| graph_answers::changes(folder, asked)))
        }
        Ok(Request::OpenVaultValidation { at, asked }) => {
            answered(folders.ask(at, |folder| validation::validation(folder, asked)))
        }
        Ok(Request::OpenVaultLineCite { at, asked }) => {
            answered(folders.ask(at, |folder| validation::line_cite(folder, asked)))
        }
        Ok(Request::OpenVaultLibrary { at, asked }) => {
            answered(folders.ask(at, |folder| library::library(folder, asked)))
        }
        Ok(Request::OpenVaultEvidenceStates { at, asked }) => {
            answered(folders.ask(at, |folder| evidence::evidence_states(folder, asked)))
        }
        Ok(Request::OpenVaultDocDates { at, asked }) => {
            answered(folders.ask(at, |folder| evidence::doc_dates(folder, asked)))
        }
        Ok(Request::OpenVaultTreeFacts { at, asked }) => {
            answered(folders.ask(at, |folder| tree_facts::tree_facts(folder, asked)))
        }
        Err(error) => malformed(&error),
    }
}

/// A command's reply, or the text it fails with.
fn answered<T: Serialize, E: ToString>(reply: Result<T, E>) -> serde_json::Result<Vec<u8>> {
    serde_json::to_vec(&match reply {
        Ok(reply) => Answer::Ok(reply),
        Err(error) => Answer::Error(error.to_string()),
    })
}

fn malformed(error: &dyn std::fmt::Display) -> serde_json::Result<Vec<u8>> {
    serde_json::to_vec(&Answer::<()>::Error(format!("{MALFORMED}: {error}")))
}
