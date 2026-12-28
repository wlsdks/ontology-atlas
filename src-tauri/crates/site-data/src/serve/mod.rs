//! `serve`: the app's three source-text commands, its source search, its map analysis record, activity log and sent log reads and
//! the open folder's name commands answered from bytes the caller holds, so the faked app runtime of
//! the browser tests gives a screen what the app gives it.
//!
//! One request per line, named as the app's command and its arguments are, with the file's bytes in
//! base64 and its modification time instead of a root on disk:
//!
//! ```text
//! {"command":"read_source_units","relativePath":"sources/notes.md","mtimeMs":978307200123,"bytes":"IyBGZWVzCg=="}
//! {"command":"read_source_passage","relativePath":…,"mtimeMs":…,"bytes":…,"anchor":"l3"}
//! {"command":"search_source_units","relativePath":…,"mtimeMs":…,"bytes":…,"needle":"fees"}
//! {"command":"read_map_analysis_record","bytes":…}
//! {"command":"vault_activity_log","bytes":…}
//! {"command":"vault_agent_heartbeat","bytes":…}
//! {"command":"vault_connectors","bytes":…}
//! {"command":"vault_connectors_change","bytes":…,"asked":{"change":{"kind":"remove","id":"c1"},"seen":"0f1e…"}}
//! {"command":"vault_finished_check","bytes":…}
//! {"command":"vault_rounds_ledger","bytes":…}
//! {"command":"vault_sent_log","bytes":…}
//! {"command":"widest_mapped_share","lines":[{"total":40,"offMap":15},null]}
//! {"command":"read_project_source","files":{"shop.md":"LS0t…"},"projectSlug":"shop","scope":…,"inspection":…}
//! {"command":"read_note_texts","texts":["---\ntitle: A\n---\nText"]}
//! {"command":"recorded_unknowns_in_texts","notes":[["domains/shop","---\nkind: domain\n---\n"]]}
//! {"command":"open_lines_in_texts","notes":[["domains/shop","---\nkind: domain\n---\n"]],"locale":"en"}
//! {"command":"for_you_rows_in_texts","notes":[["domains/shop","---\nkind: domain\n---\n"]],"locale":"en","answered":[]}
//! {"command":"document_answers_in_text","text":"---\nkind: domain\n---\n"}
//! {"command":"read_round_texts","pages":[["---\nstatus: draft\n---\n",null]]}
//! {"command":"read_listed_folder","files":[{"relativePath":"shop.md","mtimeMs":1,"bytes":"LS0t…"}]}
//! {"command":"scan_agent_files","files":{"AGENTS.md":"# Guide"},"refused":{},"excludedFolder":null}
//! {"command":"read_harness_experiments","files":{"docs/experiments/2026-12-19-a.md":"---\n…"}}
//! {"command":"read_harness_experiment_text","files":{…},"file":"2026-12-19-a.md"}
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
//! The questions about the folder a window holds (`held_questions.rs`, `evidence.rs`) carry `at`, the open and revision they are asked
//! on, and read the held folder itself. `open_vault_layout` (`layout.rs`) carries its request's
//! bytes beside it.
//!
//! The record's request carries no path: the app reads one fixed file, and a faked folder without it
//! is answered `absent` by the caller. Its bytes are the whole file, read at this program's clock;
//! the faked runtime's records stay under the app's tail bound.
//!
//! A line may start with a number and a space: `7 {"command":…}`. Its answer starts with the same
//! number and is written when it is ready, as the app's commands answer: the line takes its turn,
//! and the work after it runs beside the others (`after_turn.rs`). Lines without one are answered
//! one by one, each before the next is read.
//!
//! One answer per line, in order unless numbered: `{"ok":<reply>}` with the reply the command gives a screen, or
//! `{"error":"<code>: <detail>"}` with the text the command fails with. A line that is no request is
//! answered `request-malformed`, and the next line is read.

use std::collections::BTreeMap;
use std::io::{self, BufRead, Write};
use std::sync::mpsc;

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use folder_answers::FolderRows;
use folder_answers::graph;
use folder_answers::library::HeldNotes;
use folder_answers::tree_facts;
use folder_answers::validation::{self, FolderAsked};
use map_analysis_record::{MapAnalysisShare, widest_share};
use raw_source_text::{read_source_passage, read_whole_source};
use serde::{Deserialize, Serialize};
use vault_records::activity::ActivityLog;
use vault_records::agent_work::AgentWork;
use vault_records::collections::CollectionsFile;
use vault_records::connectors::{ConnectorsChangeAsked, ConnectorsFile};
use vault_records::finished_check::FinishedCheckRead;
use vault_records::heartbeat::HeartbeatRead;
use vault_records::ledger::RoundsLedger;

use self::after_turn::{Pool, Pools, Reply, Written};
use self::agent_files::{
    ExperimentsAsked, ScanAsked, answer_experiment_text, answer_experiments, answer_scan,
};
use self::document_rank::{RankDocumentsRequest, rank_documents};
use self::open_folder::{HeldAt, HeldFolders};
use self::project_source::{
    MeasureAsked, ProjectAsked, SentFiles, answer_bindings, answer_measurement, answer_proposal,
    answer_reading,
};
use self::question_desk::{QuestionDeskRequest, SentDeskFile, question_desk};
use self::source_text::{
    SentFile, answer_analyses, answer_map_analysis_record, answer_read, answer_record,
    answer_search, answer_sent_log, connectors_change,
};
use crate::name_search::{
    HeldSnapshots, NameFilterRequest, RankProjectsRequest, SearchRequest, SimilarTitleRequest,
};

mod after_turn;
mod agent_files;
mod document_rank;
mod evidence;
mod held_questions;
mod held_texts;
mod layout;
mod meaning_transition;
mod open_folder;
mod project_source;
mod question_desk;
mod source_text;
mod task_baseline;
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
    #[serde(rename = "search_source_units")]
    SourceSearch {
        #[serde(flatten)]
        file: SentFile,
        needle: String,
    },
    #[serde(rename = "read_map_analysis_record")]
    MapAnalysisRecord { bytes: String },
    #[serde(rename = "vault_activity_log")]
    ActivityLog { bytes: String },
    #[serde(rename = "vault_agent_work")]
    AgentWork { bytes: String },
    #[serde(rename = "vault_analyses")]
    Analyses {
        /// The text of each file of the archive, by its name.
        files: BTreeMap<String, String>,
    },
    #[serde(rename = "vault_collections")]
    Collections { bytes: String },
    #[serde(rename = "vault_connectors")]
    Connectors { bytes: String },
    #[serde(rename = "vault_connectors_change")]
    ConnectorsChange {
        /// None while there is no file.
        bytes: Option<String>,
        asked: ConnectorsChangeAsked,
    },
    #[serde(rename = "vault_agent_heartbeat")]
    Heartbeat { bytes: String },
    #[serde(rename = "vault_finished_check")]
    FinishedCheck { bytes: String },
    #[serde(rename = "vault_rounds_ledger")]
    RoundsLedger { bytes: String },
    #[serde(rename = "vault_sent_log")]
    SentLog { bytes: String },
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
    /// What Git says of the open from now on, for questions that carry no history of their own: a
    /// large folder's is sent once. The app has no such command.
    #[serde(rename = "open_vault_history", rename_all = "camelCase")]
    OpenHistory {
        open_id: u32,
        history: evidence::SentHistory,
    },
    #[serde(rename = "read_project_source_bindings")]
    ProjectSourceBindings {
        files: SentFiles,
        #[serde(default)]
        gone: Vec<String>,
    },
    #[serde(rename = "read_project_source")]
    ProjectSource(ProjectAsked),
    #[serde(rename = "propose_project_source")]
    ProposeProjectSource(ProjectAsked),
    #[serde(rename = "measure_project_source")]
    MeasureProjectSource(MeasureAsked),
    #[serde(rename = "scan_agent_files")]
    ScanAgentFiles(ScanAsked),
    #[serde(rename = "read_harness_experiments")]
    HarnessExperiments(ExperimentsAsked),
    #[serde(rename = "read_harness_experiment_text")]
    HarnessExperimentText(ExperimentsAsked),
    #[serde(rename = "open_vault_rank_documents")]
    RankDocuments {
        snapshot: u32,
        request: RankDocumentsRequest,
        /// By position written as text: a tagged line reads no number as a key.
        #[serde(default)]
        files: BTreeMap<String, String>,
    },
    #[serde(rename = "open_vault_question_desk")]
    QuestionDesk {
        snapshot: u32,
        request: QuestionDeskRequest,
        /// By path, each page and source the app would read.
        #[serde(default)]
        files: BTreeMap<String, SentDeskFile>,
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
    #[serde(rename = "vault_edit_moved_text")]
    VaultEditMovedText(vault_edit::MovedTextAsked),
    #[serde(rename = "vault_edit_description")]
    VaultEditDescription(vault_edit::DescriptionAsked),
    #[serde(rename = "vault_answered_text")]
    VaultAnsweredText(vault_edit::AnswerAsked),
    #[serde(rename = "vault_edit_evidence_mark")]
    VaultEditEvidenceMark(vault_edit::EvidenceMarkAsked),
    #[serde(rename = "vault_edit_patch_preview")]
    VaultEditPatchPreview(vault_edit::PatchPreviewAsked),
    #[serde(rename = "read_note_texts")]
    NoteTexts { texts: Vec<String> },
    #[serde(rename = "recorded_unknowns_in_texts")]
    UnknownsInTexts { notes: Vec<(String, String)> },
    #[serde(rename = "open_lines_in_texts")]
    OpenLinesInTexts {
        notes: Vec<(String, String)>,
        locale: String,
    },
    #[serde(rename = "for_you_rows_in_texts")]
    ForYouInTexts {
        notes: Vec<(String, String)>,
        locale: String,
        #[serde(default)]
        answered: Vec<String>,
    },
    #[serde(rename = "document_answers_in_text")]
    AnswersInText { text: String },
    #[serde(rename = "settled_answers_in_texts")]
    SettledInTexts {
        notes: Vec<(String, String)>,
        locale: String,
    },
    #[serde(rename = "read_round_texts")]
    RoundTexts {
        pages: Vec<(String, Option<String>)>,
    },
    #[serde(rename = "read_listed_folder")]
    ListedFolder { files: Vec<::open_folder::SentFile> },
    #[serde(rename = "read_picked_folder")]
    PickedFolder { files: Vec<::open_folder::SentFile> },
    #[serde(rename = "read_project_outline")]
    ProjectOutline {
        files: Vec<::open_folder::SentFile>,
        of: folder_answers::project_outline::OutlineOf,
    },
    #[serde(rename = "wiki_judge_page_write")]
    WikiJudgePageWrite(wiki_judgement::JudgePageWriteAsked),
    #[serde(rename = "meaning_transition_prepare")]
    MeaningTransitionPrepare(meaning_transition::PrepareAsked),
    #[serde(rename = "meaning_transition_verify")]
    MeaningTransitionVerify(meaning_transition::VerifyAsked),
    #[serde(rename = "meaning_transition_parse")]
    MeaningTransitionParse(meaning_transition::ParseAsked),
    #[serde(rename = "acp_task_baseline_capture")]
    AgentTaskBaselineCapture(task_baseline::CaptureAsked),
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
        asked: held_questions::ReachAsked,
    },
    #[serde(rename = "open_vault_health")]
    OpenVaultHealth { at: HeldAt },
    #[serde(rename = "open_vault_changes")]
    OpenVaultChanges {
        at: HeldAt,
        #[serde(flatten)]
        asked: held_questions::ChangesAsked,
    },
    #[serde(rename = "open_vault_validation")]
    OpenVaultValidation {
        at: HeldAt,
        #[serde(flatten)]
        asked: held_questions::ValidationAsked,
    },
    #[serde(rename = "open_vault_line_cite")]
    OpenVaultLineCite {
        at: HeldAt,
        #[serde(flatten)]
        asked: held_questions::LineCiteAsked,
    },
    #[serde(rename = "open_vault_library")]
    OpenVaultLibrary {
        at: HeldAt,
        #[serde(flatten)]
        asked: held_questions::LibraryAsked,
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
        asked: held_questions::TreeFactsAsked,
    },
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "lowercase")]
enum Answer<T> {
    Ok(T),
    Error(String),
}

/// Answers every line of `input` until it ends, the last before it returns. O(the line's bytes) a
/// line, then the read's own cost.
pub(crate) fn answer_lines(
    input: &mut dyn BufRead,
    output: &mut (dyn Write + Send),
) -> io::Result<()> {
    let (answers, written) = mpsc::channel::<(Option<u64>, Vec<u8>)>();
    std::thread::scope(|scope| {
        let writing = scope.spawn(move || write_answers(&written, output));
        let read = read_lines(input, answers);
        match writing.join() {
            Ok(wrote) => wrote.and(read),
            Err(panic) => std::panic::resume_unwind(panic),
        }
    })
}

/// Ends once every line read was answered: each answer still on its way holds a sender.
fn write_answers(
    answers: &mpsc::Receiver<(Option<u64>, Vec<u8>)>,
    output: &mut (dyn Write + Send),
) -> io::Result<()> {
    for (number, answer) in answers {
        if let Some(number) = number {
            write!(output, "{number} ")?;
        }
        output.write_all(&answer)?;
        output.write_all(b"\n")?;
        output.flush()?;
    }
    Ok(())
}

#[expect(
    clippy::needless_pass_by_value,
    reason = "dropping the sender when the input ends is what closes the answers channel"
)]
fn read_lines(
    input: &mut dyn BufRead,
    answers: mpsc::Sender<(Option<u64>, Vec<u8>)>,
) -> io::Result<()> {
    let mut line = Vec::new();
    let mut snapshots = HeldSnapshots::default();
    let mut folders = HeldFolders::default();
    let pools = Pools::start();
    while input.read_until(b'\n', &mut line)? > 0 {
        let (number, request) = numbered(&line);
        let answers = answers.clone();
        let tell = move |written: Written| {
            let answer = written.unwrap_or_else(|error| unwritable(&error));
            // The writer ends early only when the caller is gone.
            let _ = answers.send((number, answer));
        };
        match answer_line(request, &mut snapshots, &mut folders) {
            Reply::After(pool, work) if number.is_some() => pools.run(pool, work, tell),
            reply => tell(reply.written()),
        }
        line.clear();
    }
    Ok(())
}

/// The number a line starts with, and the request after it.
fn numbered(line: &[u8]) -> (Option<u64>, &[u8]) {
    let mut parts = line.splitn(2, |&byte| byte == b' ');
    let number = parts
        .next()
        .and_then(|digits| std::str::from_utf8(digits).ok()?.parse().ok());
    match (number, parts.next()) {
        (Some(number), Some(request)) => (Some(number), request),
        _ => (None, line),
    }
}

#[expect(
    clippy::too_many_lines,
    reason = "kept whole until the function-size follow-up splits it"
)]
fn answer_line(line: &[u8], snapshots: &mut HeldSnapshots, folders: &mut HeldFolders) -> Reply {
    match serde_json::from_slice(line) {
        Ok(Request::Units(file)) => Reply::Now(answer_read(&file, read_whole_source)),
        Ok(Request::Passage { file, anchor }) => {
            Reply::Now(answer_read(&file, |bytes, extension| {
                read_source_passage(bytes, extension, &anchor)
            }))
        }
        Ok(Request::SourceSearch { file, needle }) => Reply::Now(answer_search(&file, &needle)),
        Ok(Request::MapAnalysisRecord { bytes }) => Reply::Now(answer_map_analysis_record(&bytes)),
        Ok(Request::AgentWork { bytes }) => Reply::Now(answer_record::<AgentWork>(&bytes)),
        Ok(Request::Collections { bytes }) => Reply::Now(answer_record::<CollectionsFile>(&bytes)),
        Ok(Request::Analyses { files }) => Reply::Now(answer_analyses(&files)),
        Ok(Request::Connectors { bytes }) => Reply::Now(answer_record::<ConnectorsFile>(&bytes)),
        Ok(Request::ConnectorsChange { bytes, asked }) => {
            answered(connectors_change(bytes.as_deref(), &asked))
        }
        Ok(Request::ActivityLog { bytes }) => Reply::Now(answer_record::<ActivityLog>(&bytes)),
        Ok(Request::Heartbeat { bytes }) => Reply::Now(answer_record::<HeartbeatRead>(&bytes)),
        Ok(Request::FinishedCheck { bytes }) => {
            Reply::Now(answer_record::<FinishedCheckRead>(&bytes))
        }
        Ok(Request::RoundsLedger { bytes }) => Reply::Now(answer_record::<RoundsLedger>(&bytes)),
        Ok(Request::SentLog { bytes }) => Reply::Now(answer_sent_log(&bytes)),
        Ok(Request::WidestMappedShare { lines }) => answered::<_, &str>(Ok(widest_share(&lines))),
        Ok(Request::Snapshot { bytes, base }) => match STANDARD.decode(bytes) {
            Ok(body) => answered(snapshots.hold(&body, base)),
            Err(error) => Reply::Now(malformed(&error)),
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
        Ok(Request::OpenHistory { open_id, history }) => {
            answered(folders.keep_history(open_id, history))
        }
        Ok(Request::ProjectSourceBindings { files, gone }) => {
            answered(answer_bindings(&files, &gone))
        }
        Ok(Request::ProjectSource(asked)) => answered(answer_reading(asked)),
        Ok(Request::ProposeProjectSource(asked)) => answered(answer_proposal(asked)),
        Ok(Request::MeasureProjectSource(asked)) => answered(answer_measurement(asked)),
        Ok(Request::ScanAgentFiles(asked)) => answered(answer_scan(asked)),
        Ok(Request::HarnessExperiments(asked)) => {
            answered(Ok::<_, String>(answer_experiments(&asked)))
        }
        Ok(Request::HarnessExperimentText(asked)) => answered(answer_experiment_text(asked)),
        Ok(Request::RankDocuments {
            snapshot,
            request,
            files,
        }) => answered(rank_documents(snapshots, snapshot, &request, &files)),
        Ok(Request::QuestionDesk {
            snapshot,
            request,
            files,
        }) => answered(question_desk(snapshots, snapshot, &request, &files)),
        Ok(Request::VaultEditFrontmatter(asked)) => answered(vault_edit::frontmatter(&asked)),
        Ok(Request::VaultEditBody(asked)) => answered(vault_edit::body(asked)),
        Ok(Request::VaultEditNewFile(asked)) => answered(vault_edit::new_file(asked)),
        Ok(Request::VaultEditRename(asked)) => answered(vault_edit::rename(asked)),
        Ok(Request::VaultEditSlug(asked)) => answered(vault_edit::slug(asked)),
        Ok(Request::VaultEditText(asked)) => answered(vault_edit::text(&asked)),
        Ok(Request::VaultEditCheckText(asked)) => answered(vault_edit::check_text(&asked)),
        Ok(Request::VaultEditMovedText(asked)) => answered(vault_edit::moved_text(&asked)),
        Ok(Request::VaultEditDescription(asked)) => answered(vault_edit::description(&asked)),
        Ok(Request::VaultAnsweredText(asked)) => answered(vault_edit::answer(&asked)),
        Ok(Request::VaultEditEvidenceMark(asked)) => answered(vault_edit::evidence_mark(&asked)),
        Ok(Request::VaultEditPatchPreview(asked)) => answered(vault_edit::patch_preview(&asked)),
        Ok(Request::NoteTexts { texts }) => answered(held_texts::note_texts(&texts)),
        Ok(Request::UnknownsInTexts { notes }) => answered(held_texts::unknowns(notes)),
        Ok(Request::OpenLinesInTexts { notes, locale }) => {
            answered(held_texts::open(notes, &locale))
        }
        Ok(Request::ForYouInTexts {
            notes,
            locale,
            answered: named,
        }) => answered(held_texts::for_you(notes, &locale, &named)),
        Ok(Request::AnswersInText { text }) => answered(held_texts::document_answers(&text)),
        Ok(Request::SettledInTexts { notes, locale }) => {
            answered(held_texts::settled(&notes, &locale))
        }
        Ok(Request::RoundTexts { pages }) => answered(held_texts::round_texts(&pages)),
        Ok(Request::ListedFolder { files }) => answered(held_texts::listed_folder(&files)),
        Ok(Request::PickedFolder { files }) => answered(held_texts::picked_folder(&files)),
        Ok(Request::ProjectOutline { files, of }) => {
            answered(held_texts::project_outline(&files, of))
        }
        Ok(Request::WikiJudgePageWrite(asked)) => {
            answered(wiki_judgement::judge_page_write(&asked))
        }
        Ok(Request::MeaningTransitionPrepare(asked)) => {
            answered(meaning_transition::prepare(&asked))
        }
        Ok(Request::MeaningTransitionVerify(asked)) => answered(meaning_transition::verify(&asked)),
        Ok(Request::MeaningTransitionParse(asked)) => answered(meaning_transition::parse(&asked)),
        Ok(Request::AgentTaskBaselineCapture(asked)) => answered(task_baseline::capture(asked)),
        Ok(Request::OpenVaultLayout { at, asked }) => Reply::after(
            Pool::Layout,
            folders.ask(at, |folder| layout::taken(folder, &asked)),
            |taken| taken.answer(),
        ),
        Ok(Request::OpenVaultReach { at, asked }) => {
            rows_then(folders, at, move |rows| graph::reach(rows, &asked.question))
        }
        Ok(Request::OpenVaultHealth { at }) => Reply::after(
            Pool::Read,
            folders.ask(at, |folder| Ok(folder.notes().to_vec())),
            |notes| Ok::<_, &str>(graph::health(&notes)),
        ),
        Ok(Request::OpenVaultChanges { at, asked }) => rows_then(folders, at, move |rows| {
            graph::changes(rows, asked.question)
        }),
        Ok(Request::OpenVaultValidation { at, asked }) => Reply::after(
            Pool::Search,
            folders.ask(at, |folder| Ok(validation::ask(folder, asked.ask))),
            FolderAsked::answer,
        ),
        Ok(Request::OpenVaultLineCite { at, asked }) => Reply::after(
            Pool::Search,
            folders.ask(at, |folder| validation::ask_code_entry(folder, &asked.slug)),
            |taken| Ok::<_, &str>(taken.answer()),
        ),
        Ok(Request::OpenVaultLibrary { at, asked }) => Reply::after(
            Pool::Read,
            folders.ask(at, |folder| Ok(HeldNotes::of(folder))),
            |held| held_questions::library(held, asked),
        ),
        Ok(Request::OpenVaultEvidenceStates { at, asked }) => Reply::after(
            Pool::Blocking,
            folders.ask_with_history(at, asked.history, asked.uncommitted),
            move |(rows, git)| {
                Ok::<_, &str>(evidence::evidence_states(
                    &rows,
                    git.as_ref(),
                    &asked.question,
                ))
            },
        ),
        Ok(Request::OpenVaultDocDates { at, asked }) => Reply::after(
            Pool::Blocking,
            folders.ask_with_history(at, asked.history, asked.uncommitted),
            move |(rows, git)| {
                Ok::<_, &str>(evidence::doc_dates(&rows, git.as_ref(), &asked.question))
            },
        ),
        Ok(Request::OpenVaultTreeFacts { at, asked }) => rows_then(folders, at, move |rows| {
            tree_facts::tree_facts(rows, asked.question)
        }),
        Err(error) => Reply::Now(malformed(&error)),
    }
}

/// The rows of the folder held at `at`, taken in turn, and `work` on them where the app does it.
fn rows_then<R: Serialize>(
    folders: &mut HeldFolders,
    at: HeldAt,
    work: impl FnOnce(&FolderRows) -> R + Send + 'static,
) -> Reply {
    let taken = folders.ask(at, |folder| Ok(FolderRows::of(folder)));
    Reply::after(Pool::Read, taken, |rows| Ok::<_, &str>(work(&rows)))
}

/// A command's reply, or the text it fails with.
fn answered<T: Serialize, E: ToString>(reply: Result<T, E>) -> Reply {
    Reply::Now(written(reply))
}

fn written<T: Serialize, E: ToString>(reply: Result<T, E>) -> Written {
    serde_json::to_vec(&match reply {
        Ok(reply) => Answer::Ok(reply),
        Err(error) => Answer::Error(error.to_string()),
    })
}

fn malformed(error: &dyn std::fmt::Display) -> Written {
    written::<(), _>(Err(format!("{MALFORMED}: {error}")))
}

/// The answer where a reply is no JSON, which the caller reads as a fault of this program.
fn unwritable(error: &serde_json::Error) -> Vec<u8> {
    format!(
        "{{\"error\":\"{MALFORMED}: the reply is no JSON at line {}\"}}",
        error.line()
    )
    .into_bytes()
}
