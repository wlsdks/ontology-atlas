//! The fields of a node the depth checks read: its kind, its `path:` and the references it lists.

use answer_format::code_fence::{CodeFences, FencedLine};
use vault_document::LoadedDocument;

/// The node's `kind:`, trimmed; empty when it has none.
pub(crate) fn kind_of(document: &LoadedDocument) -> &str {
    document
        .frontmatter()
        .text("kind")
        .map_or("", answer_format::whitespace::trim)
}

/// The file or folder the node's `path:` names, without a leading `./`.
pub(crate) fn node_path(document: &LoadedDocument) -> Option<String> {
    let path = answer_format::whitespace::trim(document.frontmatter().text("path")?);
    (!path.is_empty()).then(|| path.strip_prefix("./").unwrap_or(path).to_string())
}

/// Every non-empty reference listed under `keys`, in the order of `keys`.
pub(crate) fn refs_of<'a>(document: &'a LoadedDocument, keys: &[&str]) -> Vec<&'a str> {
    keys.iter()
        .flat_map(|key| document.frontmatter().list(key).unwrap_or_default())
        .map(|reference| answer_format::whitespace::trim(reference.as_str()))
        .filter(|reference| !reference.is_empty())
        .collect()
}

/// The name of the `## ` heading `line` is, or `None` for any other line.
fn section_heading(line: &str) -> Option<&str> {
    let name = line.strip_prefix("##")?;
    name.starts_with(char::is_whitespace).then(|| name.trim())
}

/// The text under the `## heading` of `body`, up to the next `## ` heading or the end; empty
/// when there is none. The heading matches in any letter case; a line of a code block is none.
pub(crate) fn section_of<'a>(body: &'a str, heading: &str) -> &'a str {
    let mut fences = CodeFences::default();
    let mut start = None;
    let mut offset = 0;
    for line in body.split_inclusive('\n') {
        let name = match fences.read(line) {
            FencedLine::Outside => section_heading(line),
            FencedLine::Mark | FencedLine::Code => None,
        };
        match (start, name) {
            (Some(start), Some(_)) => return body.get(start..offset).unwrap_or_default(),
            (None, Some(name)) if name.eq_ignore_ascii_case(heading) => {
                start = Some(offset + line.len());
            }
            _ => {}
        }
        offset += line.len();
    }
    start.map_or_default(|start| body.get(start..).unwrap_or_default())
}

/// Wording a node uses for a subject it only outlined; read under `## Uncertainty` alone.
pub(crate) fn says_outlined_only(body: &str) -> bool {
    static OUTLINED_ONLY: std::sync::LazyLock<regex::Regex> = std::sync::LazyLock::new(|| {
        crate::line_cites::pattern(
            r"(?i-u)\b(?:outlined only|only outlined|outline only|outlined,? (?:but )?(?:the )?(?:body |bodies )?(?:not read|unread)|bod(?:y|ies) (?:was |were |is |are )?(?:not read|unread)|unread|not opened)\b",
        )
    });
    OUTLINED_ONLY.is_match(section_of(body, "Uncertainty"))
}

/// The first node of kind `project`.
pub(crate) fn project_of(documents: &[LoadedDocument]) -> Option<&LoadedDocument> {
    documents
        .iter()
        .find(|document| kind_of(document) == "project")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_heading_shown_in_a_code_block_neither_opens_nor_ends_a_section() {
        let body = "```md\n## Uncertainty\nan example\n```\n\n## Uncertainty\nread in part\n\n```md\n## Excludes\n```\nand not run\n\n## Excludes\nnothing\n";
        assert_eq!(
            section_of(body, "uncertainty"),
            "read in part\n\n```md\n## Excludes\n```\nand not run\n\n"
        );
        assert_eq!(section_of(body, "Excludes"), "nothing\n");
        assert_eq!(section_of(body, "Includes"), "");
    }
}
