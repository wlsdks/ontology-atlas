use std::sync::Arc;

use indexmap::IndexMap;
use serde::Serialize;
#[cfg(feature = "typescript")]
use ts_rs::TS;

/// One node of the graph: a note that names its `kind`, or a name a relation uses that no note
/// defines.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "camelCase")]
pub struct ConceptRow {
    /// `<kind>:<name>`.
    pub id: Arc<str>,
    pub title: Arc<str>,
    /// The shorter name a drawing shows. Absent when it is the title.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript", ts(optional))]
    pub display: Option<Arc<str>>,
    /// Every `display_<locale>` value; the screen picks its language's.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(
        feature = "typescript",
        ts(optional, type = "{ [locale in string]: string }")
    )]
    pub display_locales: Option<IndexMap<String, Arc<str>>>,
    pub kind: Arc<str>,
    /// The projects that contain it, through any number of steps.
    pub project_ids: Vec<Arc<str>>,
    /// The slug of its own note, or of the note that first names it.
    pub source: Arc<str>,
    /// Whether `source` is its own note.
    pub has_own_document: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript", ts(optional))]
    pub summary: Option<Arc<str>>,
    /// Present when there is no summary, yet its note holds prose where a definition belongs.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript", ts(optional, type = "true"))]
    pub summary_unread: Option<bool>,
    /// The name as the relation wrote it, for a concept without its own note.
    #[serde(rename = "ref", skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript", ts(optional))]
    pub reference: Option<Arc<str>>,
    /// `human` or `agent:<name>`. Absent: unknown, never `human`.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript", ts(optional))]
    pub created_by: Option<Arc<str>>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "snake_case")]
pub enum RelationType {
    Contains,
    DependsOn,
    Describes,
    RelatedTo,
    IsA,
}

/// One relation between two concepts. Its id is `<from>--<type>--><to>`, which no other relation
/// of the folder has.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "camelCase")]
pub struct RelationRow {
    pub from: Arc<str>,
    pub to: Arc<str>,
    #[serde(rename = "type")]
    pub relation_type: RelationType,
    /// Why, as the note that declares it says.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript", ts(optional))]
    pub label: Option<Arc<str>>,
    /// The slug of the note that declares it.
    pub source: Arc<str>,
    /// On a containment whose concept sits under another one (`crate::holders`): `from` lists it,
    /// and neither holds nor counts it.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript", ts(optional, type = "true"))]
    pub listed_only: Option<bool>,
}

/// The concepts that have their own note, in all and per kind.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "camelCase")]
pub struct FolderCensus {
    pub source_concept_count: u32,
    #[cfg_attr(feature = "typescript", ts(type = "{ [kind in string]: number }"))]
    pub source_kind_counts: IndexMap<Arc<str>, u32>,
}
