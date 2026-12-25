//! What `agent_brief` carries of its project beyond the graph: the project's source view, the call
//! that performs its next action, and the meaning assessment judged against the brief's own
//! structural readiness. Read from the same context `health` judges a project's meaning from.

use answer_format::json::{RawJson, to_raw};
use ontology_graph::ProjectMeaningAttachment;
use project_meaning::{AssessedProject, SourceFacts, read_meaning_assessment};
use serde::Serialize;

use super::project_meaning_context::ProjectMeaningContext;
use super::project_source_remedy::project_source_remedy;
use crate::dispatch::CallContext;
use crate::error::ToolError;

fn raw<T: Serialize>(value: &T) -> Result<Box<RawJson>, ToolError> {
    to_raw(value).map_err(|error| ToolError::failed(error.to_string()))
}

/// The project's source and meaning for a brief whose structural readiness is `structure_status`.
pub fn agent_brief_meaning(
    call: &CallContext<'_>,
    context: &ProjectMeaningContext<'_>,
    project_slug: &str,
    structure_status: &str,
) -> Result<ProjectMeaningAttachment, ToolError> {
    let body = context
        .scope
        .documents
        .iter()
        .find(|document| document.slug() == project_slug)
        .map(|document| document.body())
        .transpose()?;
    let source = SourceFacts::of_view(&context.view);
    let assessment = read_meaning_assessment(
        &call.config().vault_root,
        &AssessedProject {
            project_slug,
            project_body: body.as_deref(),
            graph_hash: context.graph_hash.as_deref(),
            structure_status: Some(structure_status),
            source: &source,
            inventory: context.inventory.as_ref().ok(),
        },
    );
    Ok(ProjectMeaningAttachment {
        project_source: raw(&context.view)?,
        project_source_remedy: raw(&project_source_remedy(&context.view))?,
        meaning_assessment: raw(&assessment)?,
        is_current: assessment.status == "verified_current",
        top_gap: assessment.top_gap.as_ref().map(|gap| gap.id.clone()),
    })
}
