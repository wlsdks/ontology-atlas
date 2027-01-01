use std::sync::Arc;

use serde::Serialize;
#[cfg(feature = "typescript")]
use ts_rs::TS;
use vault_document::frontmatter::{Diagnostic, Frontmatter};
use vault_document::schema::Currentness;

/// A note as lists, the graph and the map need it; its text stays on disk. Its own modification
/// time travels apart when nothing else of the row changed (`RowChanges::saved`).
#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "camelCase")]
pub struct DocumentRow {
    /// The path without `.md`.
    pub slug: Arc<str>,
    pub path: Arc<str>,
    pub title: Arc<str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript", ts(optional))]
    pub description: Option<Arc<str>>,
    pub tags: Vec<Arc<str>>,
    #[cfg_attr(feature = "typescript", ts(type = "Record<string, FrontmatterValue>"))]
    pub frontmatter: Frontmatter,
    /// What the parser could not read of the frontmatter.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    #[cfg_attr(
        feature = "typescript",
        ts(optional, as = "Option<Vec<FrontmatterDiagnostic>>")
    )]
    pub diagnostics: Vec<Diagnostic>,
    /// The file opens with `---` and no line closes it, so no key of it was read.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript", ts(optional, type = "true"))]
    pub frontmatter_unclosed: Option<bool>,
    /// The file holds bytes that are not UTF-8, so what they say was not read.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript", ts(optional, type = "true"))]
    pub not_utf8: Option<bool>,
    /// The whole first paragraph; a concept's summary on every surface.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript", ts(optional))]
    pub definition_preview: Option<Arc<str>>,
    /// Present when there is no preview, yet the body holds prose where a definition belongs.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript", ts(optional, type = "true"))]
    pub definition_unread: Option<bool>,
    /// Source paths a project's competency block names. Absent: not a project.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript", ts(optional))]
    pub meaning_evidence_paths: Option<Vec<String>>,
    /// Meaning finding codes. Absent: not a concept.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript", ts(optional, type = "Array<string>"))]
    pub meaning_findings: Option<Vec<&'static str>>,
    /// Whether a capability's body cites read lines (`path:L12`). Absent: not a capability.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript", ts(optional))]
    pub cites_read_lines: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript", ts(optional))]
    pub not_mapped_areas: Option<NotMappedAreas>,
    /// The slugs the body links to, in the order it names them.
    pub links_out: Vec<Arc<str>>,
    /// The files a concept's text names, each once, in one Unicode form: what a changed file is looked
    /// up in (`folder-answers`, `file_concepts.rs`). Empty for a note of no kind. The page reads none.
    #[serde(skip)]
    #[cfg_attr(feature = "typescript", ts(skip))]
    pub files_named: Vec<Arc<str>>,
    /// Whole milliseconds since 1970, of the version the row was read from; a save passes it back
    /// to notice an edit made elsewhere. `updatedAt` is this time written as ISO.
    #[cfg_attr(feature = "typescript", ts(type = "number"))]
    pub mtime: i64,
    /// Whether a person's approval still describes the note, judged on the text the row was read
    /// from (`review_currentness`); the palette's Review filter reads it. The page reads none.
    #[serde(skip)]
    #[cfg_attr(feature = "typescript", ts(skip))]
    pub review: Currentness,
}

impl DocumentRow {
    /// Whether only the time of the save tells the two apart.
    pub(crate) fn says_the_same_as(&self, other: &Self) -> bool {
        // Named one by one, so a new field is compared or fails to compile.
        let Self {
            slug,
            path,
            title,
            description,
            tags,
            frontmatter,
            diagnostics,
            frontmatter_unclosed,
            not_utf8,
            definition_preview,
            definition_unread,
            meaning_evidence_paths,
            meaning_findings,
            cites_read_lines,
            not_mapped_areas,
            links_out,
            files_named,
            mtime: _,
            review,
        } = self;
        *slug == other.slug
            && *path == other.path
            && *title == other.title
            && *description == other.description
            && *tags == other.tags
            && *frontmatter == other.frontmatter
            && *diagnostics == other.diagnostics
            && *frontmatter_unclosed == other.frontmatter_unclosed
            && *not_utf8 == other.not_utf8
            && *definition_preview == other.definition_preview
            && *definition_unread == other.definition_unread
            && *meaning_evidence_paths == other.meaning_evidence_paths
            && *meaning_findings == other.meaning_findings
            && *cites_read_lines == other.cites_read_lines
            && *not_mapped_areas == other.not_mapped_areas
            && *links_out == other.links_out
            && *files_named == other.files_named
            && *review == other.review
    }
}

/// How much of a repository a project records as not on the map yet: areas, and the abilities in
/// them.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "camelCase")]
pub struct NotMappedAreas {
    #[cfg_attr(feature = "typescript", ts(type = "number"))]
    pub remaining: u64,
    #[cfg_attr(feature = "typescript", ts(type = "number"))]
    pub total: u64,
    #[cfg_attr(feature = "typescript", ts(type = "number"))]
    pub abilities_uncovered: u64,
    #[cfg_attr(feature = "typescript", ts(type = "number"))]
    pub abilities_total: u64,
}

/// A line of the frontmatter the parser could not honour.
#[cfg(feature = "typescript")]
#[derive(TS)]
#[allow(
    dead_code,
    reason = "names the JSON that `vault_document::frontmatter::Diagnostic` writes, for the bindings"
)]
pub struct FrontmatterDiagnostic {
    code: String,
    line: u32,
    message: String,
}

/// What a frontmatter key holds, as JSON. The vault format has no null and no nested list.
#[cfg(feature = "typescript")]
#[derive(TS)]
#[ts(untagged)]
#[allow(
    dead_code,
    reason = "names the JSON that `vault_document::frontmatter::Value` writes, for the bindings"
)]
pub enum FrontmatterValue {
    Text(String),
    Number(f64),
    Flag(bool),
    List(Vec<String>),
    #[ts(type = "{ [key in string]: string | number | boolean }")]
    Map(()),
}
