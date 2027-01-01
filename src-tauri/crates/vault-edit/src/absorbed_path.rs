//! Where the `path:` of a node goes when a merge removes that node. A node holds one `path:`, so the
//! survivor takes it where it has none of its own and else names it in one line of its body.
//! Inline code in a body is read as code the node stands for, so what asks for its files finds it.

use answer_format::whitespace::trim;
use vault_document::Document;

use crate::document_edit::EditRefusal;
use crate::node_fields::NodeFields;
use crate::person_answer::with_block_under_lead;
use crate::setting::Setting;
use crate::value_edit::edit_text;

/// What ends the line, by which a later merge finds the lines of earlier ones.
const LINE_END: &str = ", the path of a concept merged into this one.";

/// The `path:` a merge would lose, and where the survivor keeps it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum AbsorbedPath {
    /// It becomes the survivor's own `path:`.
    Moved(String),
    /// The survivor has a `path:`, or is of a kind that holds none: a line of its body.
    Noted(String),
}

impl AbsorbedPath {
    /// `None` when `from` names no path, or the survivor names the same one already.
    pub fn of(from: &NodeFields, into: &NodeFields) -> Option<Self> {
        let path = from
            .text("path")
            .map(trim)
            .filter(|path| !path.is_empty())?;
        let is_free = match into.get("path") {
            None | Some(Setting::Null) => true,
            Some(Setting::Text(own)) if trim(own) == path => return None,
            Some(Setting::Text(own)) => trim(own).is_empty(),
            Some(Setting::List(items)) => items.is_empty(),
            Some(_) => false,
        };
        let holds_a_path = matches!(into.node_kind(), Some("capability" | "element"));
        Some(if is_free && holds_a_path {
            Self::Moved(path.to_string())
        } else {
            Self::Noted(path.to_string())
        })
    }

    /// `raw`, the survivor's text, with the path kept in it. A line that stands there already, from
    /// the same merge cut short, is not written twice. O(length of `raw`).
    pub fn kept_in(&self, raw: &str) -> Result<String, EditRefusal> {
        match self {
            Self::Moved(path) => edit_text(raw, "path", Some(path)),
            Self::Noted(path) => Ok(with_line(
                raw,
                &format!("- Also in {}{LINE_END}", code(path)),
            )),
        }
    }
}

/// The line goes under the first paragraph, never last: a body often ends in `## Uncertainty`, whose
/// items are read as what nobody knows. As a list item it is not taken for the definition either.
fn with_line(raw: &str, line: &str) -> String {
    let document = Document::from_text(raw);
    let start = document.body_range().start;
    let body = raw.get(start..).unwrap_or_default();
    let mut earlier_end = None;
    let mut at = start;
    for held in body.split_inclusive('\n') {
        at += held.len();
        let words = trim(held);
        if words == line {
            return raw.to_string();
        }
        if words.starts_with("- Also in ") && words.ends_with(LINE_END) {
            earlier_end = Some(at);
        }
    }
    let Some(at) = earlier_end else {
        return with_block_under_lead(raw, vec![line.to_string()]);
    };
    let (before, after) = raw.split_at(at);
    let ending = document.line_ending();
    let close = if before.ends_with('\n') { "" } else { ending };
    format!("{before}{close}{line}{ending}{after}")
}

/// `path` as inline code, whose marks are longer than any run of backticks in it.
fn code(path: &str) -> String {
    let longest = path
        .split(|character| character != '`')
        .map(str::len)
        .max()
        .unwrap_or_default();
    if longest == 0 {
        return format!("`{path}`");
    }
    let marks = "`".repeat(longest + 1);
    format!("{marks} {path} {marks}")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn kept(from: &str, into: &str) -> Option<String> {
        let fields =
            |raw: &str| NodeFields::from_frontmatter(Document::from_text(raw).frontmatter());
        AbsorbedPath::of(&fields(from), &fields(into)).map(|path| path.kept_in(into).unwrap())
    }

    const OLD: &str = "---\nkind: element\npath: src/old.rs\n---\n";

    #[test]
    fn a_free_path_takes_it_and_a_kind_that_holds_none_names_it_in_its_body() {
        for free in ["", "path:\n", "path: ''\n", "path: []\n"] {
            let text = kept(OLD, &format!("---\nkind: capability\n{free}---\n\nBody.\n")).unwrap();
            assert_eq!(
                text, "---\nkind: capability\npath: src/old.rs\n---\n\nBody.\n",
                "{free:?}"
            );
        }
        let text = kept(OLD, "---\nkind: domain\n---\n\nBody.\n").unwrap();
        assert!(!text.contains("\npath:"), "{text}");
        assert!(text.contains("- Also in `src/old.rs`, "), "{text}");
    }

    #[test]
    fn a_path_of_another_shape_stays_as_written() {
        let text = kept(
            OLD,
            "---\nkind: element\npath: [a.rs, b.rs]\n---\n\nBody.\n",
        )
        .unwrap();
        assert!(text.contains("\npath: [a.rs, b.rs]\n"), "{text}");
        assert!(text.contains("- Also in `src/old.rs`, "), "{text}");
    }

    #[test]
    fn nothing_is_kept_of_no_path_or_the_same_one() {
        let into = "---\nkind: element\npath: src/old.rs\n---\n";
        assert_eq!(kept(OLD, into), None);
        assert_eq!(kept("---\nkind: element\n---\n", into), None);
        assert_eq!(kept("---\nkind: element\npath: ' '\n---\n", into), None);
    }

    #[test]
    fn each_merge_adds_its_line_once_below_the_earlier_ones_in_the_files_own_line_ends() {
        let into =
            "---\r\nkind: element\r\npath: a.rs\r\n---\r\n\r\nBody.\r\n\r\n## Uncertainty\r\n";
        let one = kept(OLD, into).unwrap();
        assert_eq!(kept(OLD, &one).unwrap(), one);
        let two = kept("---\nkind: element\npath: b`c.rs\n---\n", &one).unwrap();
        let head = "---\r\nkind: element\r\npath: a.rs\r\n---\r\n\r\nBody.\r\n\r\n";
        assert_eq!(
            two,
            format!(
                "{head}- Also in `src/old.rs`{LINE_END}\r\n- Also in `` b`c.rs ``{LINE_END}\r\n\r\n## Uncertainty\r\n"
            )
        );
    }

    /// The line is no definition: a node without one is still seen to have none.
    #[test]
    fn the_line_is_not_read_as_the_first_paragraph() {
        for body in ["", "\n", "\n# X\n", "\n## Uncertainty\n\n- Not read.\n"] {
            let text = kept(
                OLD,
                &format!("---\nkind: element\npath: a.rs\ntitle: X\n---\n{body}"),
            )
            .unwrap();
            let lead = vault_document::lead_paragraph(&Document::from_text(&text).body(), &["X"]);
            assert_eq!(lead.map(|lead| lead.text).as_deref(), Some(""), "{text}");
            let line = text.find("- Also in").unwrap();
            assert!(
                text.find("## Uncertainty").is_none_or(|at| line < at),
                "{text}"
            );
        }
    }
}
