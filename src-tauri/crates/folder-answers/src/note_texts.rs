//! Texts a screen holds, a draft or a page it was handed, read as the notes they would be. A note
//! of the open folder is asked about by its slug instead.

#[cfg(feature = "typescript")]
use open_folder::FrontmatterDiagnostic;
use serde::Serialize;
#[cfg(feature = "typescript")]
use ts_rs::TS;
use vault_document::frontmatter::{Diagnostic, Frontmatter};
use vault_document::{Document, first_heading};

#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "camelCase")]
pub struct NoteText {
    #[cfg_attr(feature = "typescript", ts(type = "Record<string, FrontmatterValue>"))]
    pub frontmatter: Frontmatter,
    /// What the reader could not honour of the frontmatter.
    #[cfg_attr(feature = "typescript", ts(as = "Vec<FrontmatterDiagnostic>"))]
    pub diagnostics: Vec<Diagnostic>,
    /// Everything after the frontmatter, with `\n` line ends.
    pub body: String,
    /// The first `# ` line outside fenced code.
    #[cfg_attr(feature = "typescript", ts(type = "string | null"))]
    pub first_heading: Option<String>,
}

/// O(bytes).
pub fn note_text(text: &str) -> NoteText {
    let document = Document::from_text(text);
    let body = document.body().into_owned();
    NoteText {
        first_heading: first_heading(&body).map(str::to_string),
        diagnostics: document.diagnostics().to_vec(),
        body,
        frontmatter: document.into_frontmatter(),
    }
}
