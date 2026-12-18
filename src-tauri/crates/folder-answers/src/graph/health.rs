//! The folder's health: the six checks the MCP server's `health` runs, over the held notes.

use std::sync::Arc;

use ontology_graph::{HealthVerdict, folder_health};
use open_folder::DocumentRow;
use serde::Serialize;
#[cfg(feature = "typescript")]
use ts_rs::TS;
use vault_document::frontmatter::Frontmatter;
use vault_document::{Issue, VaultNote, validate_frontmatter};

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "camelCase")]
pub struct FolderHealthAnswer {
    /// `healthy`, or `needs_attention` when a check warns or fails.
    #[cfg_attr(feature = "typescript", ts(type = "\"healthy\" | \"needs_attention\""))]
    pub status: &'static str,
    pub checks: Vec<HealthCheck>,
    /// The count of dependency cycles is a floor: the search spent its budget.
    pub dependency_cycles_partial: bool,
    /// The slugs of the groups nothing joins to the largest one, the largest first.
    pub islands: Vec<Vec<String>>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "camelCase")]
pub struct HealthCheck {
    #[cfg_attr(
        feature = "typescript",
        ts(
            type = "\"vault_present\" | \"compile_issues\" | \"unresolved_edges\" | \"dependency_cycles\" | \"relation_recommendations\" | \"components\""
        )
    )]
    pub id: &'static str,
    #[cfg_attr(
        feature = "typescript",
        ts(type = "\"pass\" | \"warn\" | \"fail\" | \"info\"")
    )]
    pub status: &'static str,
    pub count: usize,
}

/// A held note with what is wrong of it.
struct JudgedNote<'a> {
    row: &'a DocumentRow,
    issues: Vec<Issue>,
}

impl VaultNote for JudgedNote<'_> {
    fn slug(&self) -> &str {
        &self.row.slug
    }

    fn frontmatter(&self) -> &Frontmatter {
        &self.row.frontmatter
    }

    fn issues(&self) -> &[Issue] {
        &self.issues
    }
}

fn judged(row: &Arc<DocumentRow>) -> JudgedNote<'_> {
    JudgedNote {
        row,
        issues: validate_frontmatter(&row.frontmatter, &row.diagnostics, None),
    }
}

/// The health of the notes a folder holds (`OpenFolder::notes`). O(notes and their references)
/// beside the cycle search, which its budget bounds: the one answer here that can outlast a frame,
/// so the app takes a handle on each note and works it out beside the folder's queue.
pub fn health(notes: &[Arc<DocumentRow>]) -> FolderHealthAnswer {
    let notes: Vec<JudgedNote<'_>> = notes.iter().map(judged).collect();
    let health = folder_health(&notes);
    FolderHealthAnswer {
        status: health.status,
        checks: health
            .checks
            .iter()
            .map(|&HealthVerdict { id, status, count }| HealthCheck { id, status, count })
            .collect(),
        dependency_cycles_partial: health.dependency_cycles_partial,
        islands: health
            .islands
            .iter()
            .map(|group| group.iter().map(|slug| (*slug).to_string()).collect())
            .collect(),
    }
}
