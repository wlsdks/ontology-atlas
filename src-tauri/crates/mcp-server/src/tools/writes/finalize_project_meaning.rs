//! `finalize_project_meaning`: judge a project's five competency answers against the ontology and the
//! source folder it is connected to, write the receipt that says which body, ontology and source
//! measurement they were judged against, and return the categorical assessment.
//!
//! Given `answers`, the server renders the section itself and replaces only that section of the
//! body as it is now; without them it certifies the body as it stands. A call that certifies the body
//! or replaces answers already there names the revision of the text it read. Every refusal is made
//! before anything is written, except the binding's and the receipt's after the body is on disk:
//! the audit line is left, and the failure says what is written and the call that finishes.

use std::collections::HashMap;
use std::sync::LazyLock;

use build_depth::{
    BuildDepthInput, competency_depth_refusals, measure_build_depth, not_mapped_lines_refusal,
};
use confined_files::SourceFiles;
use meaning_findings::WITNESS_TEXT_MAX_BYTES;
use project_meaning::{
    AnswerRow, AnswerStatus, AssessedProject, Assessment, COMPETENCY_CONTRACT,
    COMPETENCY_EVALUATOR, CompetencyBlock, Inventory, QUESTIONS, QuestionRow, ReceiptSubject,
    SourceFacts, UnresolvedRow, ValidationCounts, finalize_meaning_receipt, has_competency_section,
    parse_competency_markdown, read_meaning_assessment, render_competency_answers,
    structure_readiness, unresolved_competency_rows, with_competency_section,
};
use project_source::{
    BindingsRead, OrderedJson, SourceReceipt, WitnessClaim, read_source_bindings,
    write_source_binding,
};
use regex::Regex;
use repository_survey::Survey;
use serde::Serialize;
use source_reads::ReadsUnder;
use vault_document::LoadedDocument;
use vault_edit::SourceDocument;

use super::concept_effect::effect;
use super::connect_project_source::{Measured, binding_failure, measure_source};
use super::patch_document::{OpenedNode, plan_patch, write_patch};
use super::project_source_selection::{existing_slug, missing_project};
use super::vault_view::VaultView;
use super::write_aftermath::landed_output;
use super::write_gates::require_not_reserved;
use super::write_guard::{NODE, Replaced, SentGuard, revision_of};
use crate::arguments::Arguments;
use crate::audit::{ActivityContent, ShareMeasure, WriteDone, WriteRecord};
use crate::error::ToolError;
use crate::revision::Revision;
use crate::tools::argument_checks::optional_non_blank_text;
use crate::tools::import_scan_target::ScanTarget;
use crate::tools::kept_survey::kept_survey;
use crate::tools::project_meaning_context::{meaning_inventory, project_meaning_context};
use crate::tools::vault_validation_report::build_report;
use crate::write_checkpoint::{Permit, UnaskedVault};
use crate::write_receipts::BindingFile;

const RECEIPT_CONTRACT: &str = "projectMeaningReceipt:v1";
const TOOL: &str = "finalize_project_meaning";

/// What an agent is told when the body's section is not in the layout and `answers` was not sent:
/// the whole answer layout, since the server owns the questions and the section.
fn answers_hint() -> String {
    let questions: Vec<String> = QUESTIONS
        .iter()
        .map(|question| {
            let witnesses: Vec<String> = question
                .required
                .iter()
                .map(|kind| kind.label().to_ascii_lowercase())
                .collect();
            format!(
                "- `{}`: {} Answered cites {}.",
                question.id,
                question.text,
                witnesses.join(", ")
            )
        })
        .collect();
    format!(
        "Call finalize_project_meaning again with `answers`; the server writes the `## Competency answers` section itself. One row per question:\n\n{}\n\n{ANSWER_ROW_GUIDE}",
        questions.join("\n")
    )
}

const ANSWER_ROW_GUIDE: &str = "A row is `{id, status, answer, concepts?, relations?, evidence?, paths?, gap?}`:
- `status`: `answered` when the witnesses back the whole answer, else `partial` or `visible-gap` with `gap`: one line naming what is missing.
- `answer`: plain sentences; no heading and no \"- Label:\" line.
- `concepts`: slugs inside this project. `relations`: `{from, to, type}` with the stored key (`domains`, `capabilities`, `elements`, `depends_on`).
- `evidence`, `paths`: repository-relative files or folders, such as `README.md`; line cites go in the answer.

Finalize measures each named file inside the folder `connect_project_source` bound; it never binds one. An answered `abilities`, `evidence` or `impact` row is held to the coverage each write reports: while it names work, do it or mark the row `partial`.

Example: `{\"projectSlug\":\"billing\",\"answers\":[{\"id\":\"scope\",\"status\":\"answered\",\"answer\":\"Billing lets an operator invoice a customer.\",\"concepts\":[\"billing\"],\"evidence\":[\"README.md\"]}, ...one row for each id above]}`";

#[derive(Serialize)]
struct Finalized<'a> {
    ok: bool,
    changed: bool,
    contract: &'static str,
    #[serde(rename = "projectSlug")]
    project_slug: &'a str,
    #[serde(rename = "bodyDigest")]
    body_digest: &'a str,
    #[serde(rename = "graphHash")]
    graph_hash: &'a str,
    #[serde(rename = "sourceFingerprint")]
    source_fingerprint: &'a str,
    #[serde(rename = "measuredAt")]
    measured_at: &'a str,
    #[serde(rename = "meaningAssessment")]
    meaning_assessment: &'a Assessment,
    /// The revision of the file this call left, when its guard compared the bytes.
    #[serde(skip_serializing_if = "Option::is_none")]
    revision: Option<Revision>,
    #[serde(skip_serializing_if = "Option::is_none")]
    notice: Option<String>,
}

/// Whether the receipt measured, for the ontology as it is now, every path an answer cites.
fn receipt_measures_every_claim(
    receipt: &SourceReceipt,
    graph_hash: &str,
    claims: &[WitnessClaim],
) -> bool {
    if receipt.graph_hash != graph_hash {
        return false;
    }
    let measured: std::collections::HashSet<&str> = receipt
        .witnesses
        .iter()
        .filter(|witness| {
            claims
                .iter()
                .any(|claim| claim.node_slug == witness.node_slug && claim.path == witness.path)
        })
        .map(|witness| witness.path.as_str())
        .collect();
    claims
        .iter()
        .all(|claim| measured.contains(claim.path.as_str()))
}

/// Measures again the folder this project is already bound to, as `connect_project_source`
/// without `rootPath` does; it never chooses or infers a folder. A failure is returned, not
/// thrown: the stored receipt may still resolve every answered row.
fn remeasure_bound_source(
    call: &crate::dispatch::CallContext<'_>,
    project_slug: &str,
    graph_hash: &str,
    claims: &[WitnessClaim],
) -> Result<Measured, String> {
    let bindings = read_source_bindings(&call.config().vault_root);
    let held = match &bindings {
        BindingsRead::Ok(_) => bindings.bound_to(project_slug),
        _ => Vec::new(),
    };
    let [only] = held.as_slice() else {
        return Err(format!(
            "\"{project_slug}\" has no single connected source folder"
        ));
    };
    measure_source(
        call,
        project_slug,
        graph_hash,
        std::path::Path::new(&only.root_path),
        claims,
    )
    .map_err(|error| format!("the connected source folder could not be measured ({error})"))
}

static UNRESOLVED_ROW: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"^no `- (Concepts|Relations|Evidence|Paths):` row")
        .expect("the missing-row pattern is a valid literal")
});

/// The fields of `answers[i]` a list of witness problems points at, once each, in the order found.
fn unresolved_fields(problems: &[String]) -> Vec<String> {
    let mut fields: Vec<String> = Vec::new();
    for problem in problems {
        let field = if let Some(found) = UNRESOLVED_ROW.captures(problem) {
            found[1].to_lowercase()
        } else if problem.starts_with("concept ") {
            "concepts".to_string()
        } else if problem.contains("relation") {
            "relations".to_string()
        } else if problem.starts_with("evidence ") {
            "evidence".to_string()
        } else if problem.starts_with("path ") {
            "paths".to_string()
        } else {
            continue;
        };
        if !fields.contains(&field) {
            fields.push(field);
        }
    }
    fields
}

/// Why finalize refuses an answered row whose witnesses do not resolve, one line per row, each
/// naming the field of `answers` to change.
fn competency_refusal(
    rows: &[UnresolvedRow],
    answer_indexes: Option<&HashMap<String, usize>>,
    measurement_failure: Option<&str>,
) -> String {
    let mut message = vec![format!(
        "finalize_project_meaning blocked: {} answered row(s) cite witnesses that do not resolve. Nothing was written.",
        rows.len()
    )];
    if let Some(failure) = measurement_failure {
        message.push(format!("Newly cited files were not measured: {failure}. Call connect_project_source with the folder's rootPath and confirm: true."));
    }
    for row in rows {
        let reasons: Vec<String> = row
            .problems
            .iter()
            .map(|problem| {
                if measurement_failure.is_some() {
                    problem.clone()
                } else {
                    problem.replace(
                        " is not a measured source witness",
                        " is not a file in the connected source folder",
                    )
                }
            })
            .collect();
        let reasons = reasons.join("; ");
        let Some(indexes) = answer_indexes else {
            message.push(format!("- {}: {reasons}. Repair that row, or pass `answers` and finalize rewrites the section.", row.id));
            continue;
        };
        let at = format!(
            "answers[{}]",
            indexes.get(&row.id).copied().unwrap_or_default()
        );
        let fields: Vec<String> = unresolved_fields(&row.problems)
            .into_iter()
            .map(|field| format!("{at}.{field}"))
            .collect();
        let change = if fields.is_empty() {
            at.clone()
        } else {
            fields.join(" or ")
        };
        message.push(format!(
            "- {at} {}: {reasons}. Change {change}, or set its status \"partial\" with a gap.",
            row.id
        ));
    }
    message.join("\n")
}

fn depth_refusal(refusals: &[String], answers_given: bool) -> String {
    let fallback = if answers_given {
        "Make the call each row names and finalize again, or set that row's status \"partial\" with a gap."
    } else {
        "Make the call each row names and finalize again; marking a row partial is the fallback when the map cannot be repaired."
    };
    let mut lines = vec![format!(
        "finalize_project_meaning blocked: {} answered row(s) claim more than the map holds. Nothing was written.",
        refusals.len()
    )];
    lines.extend(refusals.iter().cloned());
    lines.push(fallback.to_string());
    lines.join("\n")
}

/// The refusals an answered row meets in the map's depth and in the project's `Not mapped yet`
/// lines, in one message so a builder repairs them in one round; `None` when every row passes.
fn depth_message(
    call: &crate::dispatch::CallContext<'_>,
    documents: &[LoadedDocument],
    project_slug: &str,
    project_body: &str,
    answered: &[&str],
    answers_given: bool,
) -> Result<Option<String>, ToolError> {
    let config = call.config();
    let target = if config.repo_grounded {
        Some(ScanTarget::allow_named(call, None, "repoRoot")?)
    } else {
        None
    };
    let disk = target
        .as_ref()
        .filter(|target| !target.reads_census())
        .map(|target| target.source_with_limit(WITNESS_TEXT_MAX_BYTES));
    let census = match &target {
        Some(target) if target.reads_census() => Some(target.census_run()?),
        _ => None,
    };
    let source: Option<&dyn SourceFiles> = match (&disk, &census) {
        (Some(disk), _) => Some(disk),
        (None, Some(census)) => Some(census),
        (None, None) => None,
    };
    let survey: Option<std::sync::Arc<Survey>> = target
        .as_ref()
        .filter(|_| source.is_some())
        .and_then(|target| kept_survey(call, target, &[]).ok());
    let reads: Option<ReadsUnder> = target.as_ref().map(|target| {
        if target.reads_census() {
            ReadsUnder {
                reads: HashMap::new(),
                cited: HashMap::new(),
            }
        } else {
            call.source_reads().reads_under(target.source_root())
        }
    });
    let surveyed = survey
        .as_deref()
        .filter(|survey| !survey.collection.units.is_empty());
    let with_bodies = documents
        .iter()
        .map(LoadedDocument::with_its_body)
        .collect::<Result<Vec<_>, _>>()?;
    let depth = measure_build_depth(&BuildDepthInput {
        documents: &with_bodies,
        survey: surveyed,
        reads: reads.as_ref(),
        source: surveyed.and(source),
    });
    let refusals = competency_depth_refusals(answered, &depth);
    let lines = not_mapped_lines_refusal(project_slug, project_body, &depth);
    if refusals.is_empty() && lines.is_none() {
        return Ok(None);
    }
    let mut message: Vec<String> = Vec::new();
    if !refusals.is_empty() {
        message.push(depth_refusal(&refusals, answers_given));
    }
    message.extend(lines);
    Ok(Some(message.join("\n")))
}

fn answered_ids(rows: &[AnswerRow]) -> Vec<&'static str> {
    rows.iter()
        .filter(|row| row.status == AnswerStatus::Answered)
        .map(|row| row.id)
        .collect()
}

/// The competency block of the rows the body holds, as the inventory it is judged against.
fn competency_of(rows: &[AnswerRow], graph_hash: &str, inventory: &Inventory) -> CompetencyBlock {
    CompetencyBlock {
        contract: COMPETENCY_CONTRACT.to_string(),
        receipt_version: 1,
        evaluator: COMPETENCY_EVALUATOR.to_string(),
        graph_hash: Some(graph_hash.to_string()),
        inventory: Some(inventory.clone()),
        questions: rows.iter().map(QuestionRow::of).collect(),
        body_matches_receipt: None,
    }
}

fn body_of(document: &LoadedDocument) -> Result<String, ToolError> {
    Ok(document.body()?.into_owned())
}

/// The audit line the written body earns. A call that fails after the body landed leaves the line
/// of what it wrote all the same (`dispatch`).
fn body_record(slug: &str, share: ShareMeasure) -> WriteRecord {
    WriteRecord::Wrote {
        activity: ActivityContent {
            target: slug.to_string(),
            summary: format!("finalize_project_meaning {slug} competency answers"),
            why: None,
            logged_as: None,
        },
        concepts: effect(&[], &[slug], &[]),
        share,
    }
}

fn replaced_body_documents(
    documents: &[LoadedDocument],
    project_slug: &str,
    body: &str,
) -> Vec<LoadedDocument> {
    documents
        .iter()
        .map(|document| {
            if document.slug() == project_slug {
                document.with_body(body)
            } else {
                document.clone()
            }
        })
        .collect()
}

/// What the call asks for, each argument checked.
struct Call {
    project_name: String,
    guard: SentGuard,
    answers: Option<SentAnswers>,
}

struct SentAnswers {
    rows: OrderedJson,
    /// The `## Competency answers` section the rows are written as.
    section: String,
}

fn read_call(arguments: &Arguments) -> Result<Call, ToolError> {
    let project_name = optional_non_blank_text(arguments, "projectSlug")?;
    let guard = SentGuard::of(arguments, NODE)?;
    let Some(project_name) = project_name else {
        return Err(ToolError::invalid("projectSlug is required."));
    };
    let answers = match arguments.read::<OrderedJson>("answers")? {
        Some(rows) => {
            let section = render_competency_answers(&rows)
                .map_err(ToolError::invalid)?
                .section;
            Some(SentAnswers { rows, section })
        }
        None => None,
    };
    Ok(Call {
        project_name,
        guard,
        answers,
    })
}

/// The write a finalize stopped at, after the project's body may have been written.
enum Stopped {
    AtBinding,
    AtReceipt { binding_written: bool },
}

#[expect(
    clippy::option_option,
    reason = "the outer None is not asked or not read, the inner None is asked and empty"
)]
/// What a finalize had written when its binding or its receipt could not be: the body or not, and
/// the revision the call may answer for it.
struct Unfinished<'a> {
    slug: &'a str,
    /// `Some` once this call wrote the body, with its revision where a guard proved it was read.
    body: Option<Option<Revision>>,
}

impl Unfinished<'_> {
    /// `cause`, with what is written, what is not, and the call that finishes the finalize. A call
    /// that wrote the body names the revision it left or the read that gives it, so the call that
    /// finishes is not refused for the answers this one wrote.
    fn answer(&self, cause: &ToolError, stopped: &Stopped) -> ToolError {
        let slug = self.slug;
        let mut written: Vec<String> = Vec::new();
        if self.body.is_some() {
            written.push(format!("the `## Competency answers` section of \"{slug}\""));
        }
        if matches!(
            stopped,
            Stopped::AtReceipt {
                binding_written: true
            }
        ) {
            written.push("its source binding, measured again".to_string());
        }
        let written = if written.is_empty() {
            "nothing".to_string()
        } else {
            written.join(" and ")
        };
        let not_written = match stopped {
            Stopped::AtBinding => "its source binding and its meaning receipt",
            Stopped::AtReceipt { .. } => "its meaning receipt",
        };
        let next = match self.body {
            None => format!("call {TOOL} again as sent."),
            Some(Some(revision)) => format!(
                "call {TOOL} with {{\"projectSlug\":\"{slug}\",\"expected_revision\":\"{revision}\"}} and no `answers`: the body holds them."
            ),
            Some(None) => format!(
                "read \"{slug}\" with get_concepts and call {TOOL} with its revision as `expected_revision` and no `answers`: the body holds them."
            ),
        };
        let cause_text = cause.message().trim_end();
        let stop = if cause_text.ends_with('.') { "" } else { "." };
        ToolError::new(
            cause.code(),
            format!(
                "{cause_text}{stop} {TOOL} stopped before it was done. Written: {written}. Not written: {not_written}, so \"{slug}\" is not finalized. Once that is repaired, {next}"
            ),
        )
    }
}

/// What a finalize stands for of `source`: the body it certifies, or the answers it replaces. `None`
/// for the first answers of a project, which replace no text.
fn replaced_by(answers: Option<&SentAnswers>, source: &SourceDocument) -> Option<Replaced> {
    match answers {
        None => Some(Replaced::CertifiedBody),
        Some(_) => has_competency_section(&source.body()).then_some(Replaced::Answers),
    }
}

/// The refusal of a finalize that certifies a body or replaces answers and names no version of them,
/// made before anyone is asked. `None` for a call that is refused for another reason after the
/// question.
pub fn missing_guard(vault: &UnaskedVault<'_>, arguments: &Arguments) -> Option<ToolError> {
    let call = read_call(arguments).ok()?;
    let slug = vault.meant_slug(&call.project_name)?;
    let source = vault.source(&slug)?;
    if source.document.frontmatter().text("kind") != Some("project") {
        return None;
    }
    let replaced = replaced_by(call.answers.as_ref(), &source);
    call.guard.missing(&slug, replaced.as_ref(), &source)
}

#[expect(
    clippy::too_many_lines,
    reason = "one ordered flow: every refusal precedes the first write"
)]
pub fn call(permit: &Permit<'_>, arguments: &Arguments) -> Result<WriteDone, ToolError> {
    let call = permit.context();
    let Call {
        project_name,
        guard,
        answers,
    } = read_call(arguments)?;
    let answers_given = answers.is_some();

    let view = VaultView::read(permit)?;
    let Some(slug) = existing_slug(view.root(), view.documents(), &project_name)? else {
        return Err(missing_project(&project_name));
    };
    let Some(project_document) = view
        .document(&slug)
        .filter(|document| document.frontmatter().text("kind") == Some("project"))
    else {
        return Err(ToolError::invalid(format!(
            "{TOOL} requires a kind: project node; received \"{slug}\"."
        )));
    };
    if answers_given {
        require_not_reserved(Some(project_document), TOOL)?;
    }
    let opened = OpenedNode::open(permit, &view, &slug)?;
    let replaced = replaced_by(answers.as_ref(), &opened.source);
    let notice = if replaced.is_some() {
        guard.check(
            permit,
            &slug,
            replaced.as_ref(),
            opened.file(),
            &opened.source,
        )?;
        guard.notice()
    } else {
        guard.not_compared_beside_first_answers()
    };
    // The text the caller read, then the text its answers leave.
    let mut left_revision = replaced
        .filter(|_| guard.compares_bytes())
        .map(|_| revision_of(&opened.source));

    let report = build_report(call, view.root(), view.documents(), None)?;
    if report.list.summary.error_files > 0 {
        return Err(ToolError::failed(format!(
            "{TOOL} blocked: validate_vault found {} file(s) with errors. Repair them before finalizing.",
            report.list.summary.error_files
        )));
    }

    let disk_body = opened.source.body();
    let project_body = match &answers {
        Some(answers) => with_competency_section(&disk_body, &answers.section),
        None => disk_body.clone(),
    };
    let documents = if project_body == body_of(project_document)? {
        view.documents().to_vec()
    } else {
        replaced_body_documents(view.documents(), &slug, &project_body)
    };
    let graph = call
        .compiled_graph()
        .of(view.documents())
        .map_err(|error| ToolError::failed(error.to_string()))?;
    let validation = ValidationCounts {
        error_files: report.list.summary.error_files,
        warning_files: report.list.summary.warning_files,
        path_drifts: report.frame.path_drift.drifts.len(),
    };
    let structure = structure_readiness(&graph, validation);
    let context = project_meaning_context(call, &graph, &documents, &slug, Some(&project_body))?;
    let inventory = match (&context.graph_hash, &context.inventory) {
        (Some(_), Ok(inventory)) => inventory,
        (_, Err(unavailable)) => {
            return Err(ToolError::failed(format!(
                "{TOOL} blocked: current project witness inventory is unavailable ({}).",
                unavailable.reason()
            )));
        }
        (None, Ok(_)) => {
            return Err(ToolError::failed(format!(
                "{TOOL} blocked: current project witness inventory is unavailable (invalid_graph_hash)."
            )));
        }
    };
    let Some(graph_hash) = context.graph_hash.clone() else {
        return Err(ToolError::failed(format!(
            "{TOOL} blocked: current project witness inventory is unavailable (invalid_graph_hash)."
        )));
    };
    let Some(stored_receipt) = context.view.receipt.as_ref() else {
        return Err(ToolError::failed(format!(
            "{TOOL} blocked: a valid project source receipt is required first. Call connect_project_source({{projectSlug:\"{slug}\", confirm:true}})."
        )));
    };
    let competency = parse_competency_markdown(&project_body).map_err(|fault| {
        if answers_given {
            ToolError::invalid(format!("{TOOL} could not render `answers`: {}", fault.0))
        } else {
            ToolError::failed(format!("{}. {}", fault.0, answers_hint()))
        }
    })?;

    let mut remeasured: Option<Measured> = None;
    let mut measurement_failure: Option<String> = None;
    if !receipt_measures_every_claim(stored_receipt, &graph_hash, &context.claims) {
        match remeasure_bound_source(call, &slug, &graph_hash, &context.claims) {
            Ok(measured) => remeasured = Some(measured),
            Err(failure) => measurement_failure = Some(failure),
        }
    }
    let rebuilt: Option<Inventory> = match &remeasured {
        Some(measured) => {
            let built = meaning_inventory(
                call,
                &graph,
                &slug,
                &context.scope,
                Some(&project_body),
                Some(&measured.receipt),
            );
            match built {
                Ok(inventory) => Some(inventory),
                Err(unavailable) => {
                    return Err(ToolError::failed(format!(
                        "{TOOL} blocked: the measured witness inventory is unavailable ({}).",
                        unavailable.reason()
                    )));
                }
            }
        }
        None => None,
    };
    let judged_inventory = rebuilt.as_ref().unwrap_or(inventory);

    let answer_indexes: Option<HashMap<String, usize>> =
        match answers.as_ref().map(|sent| &sent.rows) {
            Some(OrderedJson::List(rows)) => Some(
                rows.iter()
                    .enumerate()
                    .filter_map(|(index, row)| match row.get("id") {
                        Some(OrderedJson::Text(id)) => Some((id.clone(), index)),
                        _ => None,
                    })
                    .collect(),
            ),
            _ => None,
        };
    let unresolved =
        unresolved_competency_rows(&competency_of(&competency, &graph_hash, judged_inventory));
    if !unresolved.is_empty() {
        let message = competency_refusal(
            &unresolved,
            answer_indexes.as_ref(),
            measurement_failure.as_deref(),
        );
        // The rows to change are the call's own `answers`, or lines of the body on disk.
        return Err(if answers_given {
            ToolError::invalid(message)
        } else {
            ToolError::failed(message)
        });
    }
    // An `answered` the map contradicts: most entry files never read this session, units or entry
    // points no node places, or almost no dependency recorded.
    if let Some(message) = depth_message(
        call,
        &documents,
        &slug,
        &project_body,
        &answered_ids(&competency),
        answers_given,
    )? {
        return Err(ToolError::failed(message));
    }

    let vault = &call.config().vault_root;
    let mut stored_body = project_body.clone();
    let mut body_landed = None;
    if answers_given && project_body != disk_body {
        // Planned from the text the answers were judged with, so an edit made since is refused at
        // the commit and not written over.
        let (patched, landed) = write_patch(
            permit,
            plan_patch(&view, &slug, opened, &Vec::new(), Some(&project_body))?,
        )?;
        left_revision = left_revision.map(|_| patched.revision);
        // The body as stored, read back; the body written when the vault cannot be read now. A body
        // that writes back as the same bytes was not written, and earns no line.
        if let Some(landed) = landed {
            stored_body = landed
                .view()
                .and_then(|after| {
                    after
                        .document(&slug)
                        .and_then(|stored| body_of(stored).ok())
                })
                .unwrap_or_else(|| project_body.clone());
            body_landed = Some(landed);
        }
    }
    // The body is on disk; the finalize is done once the binding and the receipt are too, and a
    // failure of either says what landed and the call that finishes it.
    let unfinished = Unfinished {
        slug: &slug,
        body: body_landed.as_ref().map(|_| left_revision),
    };
    if let Some(measured) = &remeasured {
        #[expect(
            clippy::disallowed_methods,
            reason = "`call` holds this write's Permit"
        )]
        let wrote =
            write_source_binding(vault, &measured.binding(&slug), false).map_err(|failure| {
                unfinished.answer(&binding_failure(TOOL, failure), &Stopped::AtBinding)
            })?;
        permit.wrote_binding(BindingFile::Sources, &wrote);
    }
    let source_fingerprint = remeasured
        .as_ref()
        .map_or(stored_receipt.source_fingerprint.as_str(), |measured| {
            measured.receipt.source_fingerprint.as_str()
        })
        .to_string();
    let measured_at = answer_format::iso_time::to_iso_string(crate::audit::now_ms());
    #[expect(
        clippy::disallowed_methods,
        reason = "`call` holds this write's Permit"
    )]
    let (receipt, wrote) = finalize_meaning_receipt(
        vault,
        &ReceiptSubject {
            project_slug: &slug,
            project_body: &stored_body,
            graph_hash: &graph_hash,
            source_fingerprint: &source_fingerprint,
            measured_at: &measured_at,
        },
    )
    .map_err(|failure| {
        let stopped = Stopped::AtReceipt {
            binding_written: remeasured.is_some(),
        };
        unfinished.answer(&ToolError::failed(failure.0), &stopped)
    })?;
    permit.wrote_binding(BindingFile::Meaning, &wrote);

    let assessment = if remeasured.is_some() {
        // The vault as the writes left it; the documents the answers were judged with, which hold
        // the same body, when it cannot be read now.
        let after = VaultView::read(permit).ok();
        let after = after
            .as_ref()
            .map_or(documents.as_slice(), VaultView::documents);
        let fresh = project_meaning_context(call, &graph, after, &slug, Some(&stored_body))?;
        let source = SourceFacts::of_view(&fresh.view);
        let inventory = fresh.inventory.as_ref().ok();
        read_meaning_assessment(
            vault,
            &AssessedProject {
                project_slug: &slug,
                project_body: Some(&stored_body),
                graph_hash: fresh.graph_hash.as_deref(),
                structure_status: Some(structure),
                source: &source,
                inventory,
            },
        )
    } else {
        let source = SourceFacts::of_view(&context.view);
        read_meaning_assessment(
            vault,
            &AssessedProject {
                project_slug: &slug,
                project_body: Some(&stored_body),
                graph_hash: Some(&graph_hash),
                structure_status: Some(structure),
                source: &source,
                inventory: Some(inventory),
            },
        )
    };
    let answer = Finalized {
        ok: true,
        changed: true,
        contract: RECEIPT_CONTRACT,
        project_slug: &slug,
        body_digest: &receipt.body_digest,
        graph_hash: &receipt.graph_hash,
        source_fingerprint: &receipt.source_fingerprint,
        measured_at: &receipt.measured_at,
        meaning_assessment: &assessment,
        revision: left_revision,
        notice,
    };
    let record = match &body_landed {
        Some(landed) => body_record(&slug, landed.share()),
        None => WriteRecord::Nothing,
    };
    Ok(WriteDone {
        output: landed_output(&answer),
        record,
    })
}

#[cfg(test)]
mod tests {
    use super::{Stopped, Unfinished};
    use crate::error::ToolError;

    #[test]
    fn a_finalize_stopped_at_its_binding_says_nothing_landed_and_to_call_again_as_sent() {
        let unfinished = Unfinished {
            slug: "shop",
            body: None,
        };
        let said = unfinished.answer(&ToolError::failed("disk full"), &Stopped::AtBinding);
        let message = said.message();
        assert!(message.starts_with("disk full. "), "{message}");
        assert!(message.contains("Written: nothing."), "{message}");
        assert!(
            message.contains("Not written: its source binding and its meaning receipt"),
            "{message}"
        );
        assert!(
            message.ends_with("call finalize_project_meaning again as sent."),
            "{message}"
        );
    }

    #[test]
    fn a_finalize_stopped_at_its_receipt_names_the_binding_it_measured_again() {
        let unfinished = Unfinished {
            slug: "shop",
            body: Some(None),
        };
        let stopped = Stopped::AtReceipt {
            binding_written: true,
        };
        let message = unfinished.answer(&ToolError::failed("x."), &stopped);
        assert!(
            message.message().contains(
                "Written: the `## Competency answers` section of \"shop\" and its source binding, measured again."
            ),
            "{}",
            message.message()
        );
    }
}
