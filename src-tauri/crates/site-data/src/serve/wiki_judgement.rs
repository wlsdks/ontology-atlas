//! `wiki_judge_page_write`, answered by the crate the app's command calls, over a folder the caller
//! sends as text instead of one granted on disk.
//!
//! ```text
//! {"command":"wiki_judge_page_write","request":{"rootPath":"/v","filePath":"/v/wiki/a.md","toolKind":"edit","rawInput":{"content":"…"}},"files":{"wiki/a.md":"…"},"sources":["sources/a.pdf"]}
//! ```

use std::collections::{BTreeMap, HashSet};

use serde::Deserialize;
use serde_json::{Map, Value};
use vault_document::Document;
use wiki_pages::{
    ConceptRecord, PageFolder, PageNow, PageWriteVerdict, ToolWrite,
    judge_page_write as judge_write, wiki_page_path_of,
};

/// The folder's raw source folder, which holds no document.
const SOURCES_PREFIX: &str = "sources/";

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct SentPageWrite {
    root_path: String,
    file_path: Option<String>,
    tool_kind: Option<String>,
    raw_input: Map<String, Value>,
    #[serde(default)]
    held: Option<SentHeldView>,
}

#[derive(Debug, Deserialize)]
pub(super) struct SentHeldView {
    page: Option<String>,
    sources: Vec<String>,
}

#[derive(Debug, Deserialize)]
pub(super) struct JudgePageWriteAsked {
    request: SentPageWrite,
    /// Each Markdown file's text by its path in the folder.
    #[serde(default)]
    files: BTreeMap<String, String>,
    /// Every raw source path in the folder.
    #[serde(default)]
    sources: Vec<String>,
}

struct SentFolder<'a> {
    files: &'a BTreeMap<String, String>,
    sources: &'a [String],
}

impl PageFolder for SentFolder<'_> {
    type Error = String;

    fn page_text(&mut self, path: &str) -> Result<Option<String>, String> {
        Ok(self.files.get(path).cloned())
    }

    fn source_paths(&mut self) -> Result<HashSet<String>, String> {
        Ok(self.sources.iter().cloned().collect())
    }

    fn concepts(&mut self) -> Result<Vec<ConceptRecord>, String> {
        Ok(self
            .files
            .iter()
            .filter(|(path, _)| !path.starts_with(SOURCES_PREFIX))
            .filter_map(|(path, text)| {
                let slug = path.strip_suffix(".md")?;
                let document = Document::from_text(text);
                let frontmatter = document.frontmatter();
                Some(ConceptRecord {
                    slug: slug.to_string(),
                    kind: frontmatter.text("kind").map(str::to_string),
                    alias: frontmatter.text("slug").map(str::to_string),
                })
            })
            .collect())
    }
}

/// The app's verdict, or `null` where the app gives none. O(the page, and the folder's documents
/// when the page names a concept).
pub(super) fn judge_page_write(
    asked: &JudgePageWriteAsked,
) -> Result<Option<PageWriteVerdict>, String> {
    let request = &asked.request;
    if request.tool_kind.as_deref() == Some("read") {
        return Ok(None);
    }
    let Some(path) = request
        .file_path
        .as_deref()
        .and_then(|file| wiki_page_path_of(file, &request.root_path))
    else {
        return Ok(None);
    };
    let input = &request.raw_input;
    let text = |key: &str| input.get(key).and_then(Value::as_str);
    let write = ToolWrite {
        content: text("content"),
        old_string: text("old_string"),
        new_string: text("new_string"),
        replace_all: input.get("replace_all") == Some(&Value::Bool(true)),
    };
    let (now, sources) = match &request.held {
        Some(held) => (PageNow::Held(held.page.clone()), held.sources.as_slice()),
        None => (PageNow::InFolder, asked.sources.as_slice()),
    };
    let mut folder = SentFolder {
        files: &asked.files,
        sources,
    };
    judge_write(path, &write, now, &mut folder)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn asked(line: serde_json::Value) -> JudgePageWriteAsked {
        serde_json::from_value(line).unwrap()
    }

    #[test]
    fn a_sent_folder_is_judged_as_the_app_judges_the_disk() {
        let page = "---\ntitle: A\ndescribes:\n  - capabilities/gone\n---\n";
        let verdict = judge_page_write(&asked(serde_json::json!({
            "request": { "rootPath": "/v", "filePath": "/v/wiki/a.md", "toolKind": "edit", "rawInput": { "content": page } },
            "files": { "capabilities/login.md": "---\nkind: capability\n---\n" },
            "sources": [],
        })))
        .unwrap()
        .unwrap();
        assert!(!verdict.ok);
        assert!(
            verdict
                .problems
                .iter()
                .any(|problem| problem.code == "describes-target-missing")
        );
        let outside = judge_page_write(&asked(serde_json::json!({
            "request": { "rootPath": "/v", "filePath": "/v/notes/a.md", "toolKind": "edit", "rawInput": { "content": page } },
        })))
        .unwrap();
        assert!(outside.is_none());
    }
}
