//! Where the `path:` of a node goes when a merge removes that node. A node holds one `path:`, so the
//! survivor takes it where it has none of its own and else names it in one line of its body, as it
//! does the paths that node had kept from merges before. Inline code in a body is read as code the
//! node stands for where it holds a folder and an extension; any other path is kept for the reader.

use answer_format::code_fence::{CodeFences, FencedLine};
use answer_format::whitespace::{collapse_whitespace, trim};
use vault_document::{Document, MERGED_PATH_LINE, lead_paragraph, recorded_titles};

use crate::document_edit::EditRefusal;
use crate::node_fields::NodeFields;
use crate::person_answer::with_block_under_lead;
use crate::setting::Setting;
use crate::value_edit::edit_text;

/// The paths a merge would lose, and where the survivor keeps each.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct AbsorbedPaths {
    /// Becomes the survivor's own `path:`.
    pub moved: Option<String>,
    /// The survivor has a `path:`, or is of a kind that holds none: a line of its body each.
    pub noted: Vec<String>,
}

impl AbsorbedPaths {
    /// `from_body` is the absorbed node's body, whose lines of earlier merges go on with it. What the
    /// survivor names as its own already is left out. O(length of `from_body` + paths²), and a node
    /// names a handful of paths.
    pub fn of(from: &NodeFields, from_body: &str, into: &NodeFields) -> Self {
        let own = written_paths(into);
        let mut left: Vec<String> = Vec::new();
        let mut keep = |path: String| {
            if !own.contains(&path) && !left.contains(&path) {
                left.push(path);
            }
        };
        let key_paths = written_paths(from);
        let has_key_path = key_paths.iter().any(|path| !own.contains(path));
        key_paths.into_iter().for_each(&mut keep);
        from_body.lines().filter_map(noted_path).for_each(&mut keep);

        let is_free = match into.get("path") {
            None | Some(Setting::Null | Setting::Text(_) | Setting::List(_)) => own.is_empty(),
            Some(_) => false,
        };
        let holds_a_path = matches!(into.node_kind(), Some("capability" | "element"));
        let moved = (is_free && holds_a_path && has_key_path).then(|| left.remove(0));
        Self { moved, noted: left }
    }

    /// `raw`, the survivor's text, with each path kept in it. A line that stands there already, from
    /// the same merge cut short, is not written twice. O(length of `raw` × paths).
    pub fn kept_in(&self, raw: &str) -> Result<String, EditRefusal> {
        let text = match &self.moved {
            Some(path) => edit_text(raw, "path", Some(path))?,
            None => raw.to_string(),
        };
        Ok(self
            .noted
            .iter()
            .fold(text, |text, path| with_line(&text, &noted_line(path))))
    }
}

/// The paths the `path:` key holds, a list's entries each, on one line.
fn written_paths(fields: &NodeFields) -> Vec<String> {
    let texts = match fields.get("path") {
        Some(Setting::Text(path)) => vec![path.as_str()],
        Some(Setting::List(items)) => items.iter().filter_map(Setting::as_text).collect(),
        _ => Vec::new(),
    };
    texts
        .into_iter()
        .map(|path| trim(&collapse_whitespace(path)).to_string())
        .filter(|path| !path.is_empty())
        .collect()
}

fn noted_line(path: &str) -> String {
    let (start, end) = MERGED_PATH_LINE;
    format!("{start}{}{end}", code(path))
}

/// The path a line of an earlier merge names: what [`noted_line`] wrote.
fn noted_path(line: &str) -> Option<String> {
    let (start, end) = MERGED_PATH_LINE;
    let marked = trim(line).strip_prefix(start)?.strip_suffix(end)?;
    let marks = marked.len() - marked.trim_start_matches('`').len();
    let path = marked.get(marks..marked.len().checked_sub(marks)?)?;
    let path = trim(path);
    (marks > 0 && !path.is_empty()).then(|| path.to_string())
}

/// The line goes under the first paragraph or, without one, before the first section: a body often
/// ends in `## Uncertainty`, whose items are read as what nobody knows.
fn with_line(raw: &str, line: &str) -> String {
    let document = Document::from_text(raw);
    let start = document.body_range().start;
    let body = raw.get(start..).unwrap_or_default();
    let mut fences = CodeFences::default();
    let (mut earlier_end, mut first_section) = (None, None);
    let mut at = start;
    for held in body.split_inclusive('\n') {
        let words = trim(held);
        let is_prose = matches!(fences.read(words), FencedLine::Outside);
        if first_section.is_none() && is_prose && words.starts_with("## ") {
            first_section = Some(at);
        }
        at += held.len();
        if words == line {
            return raw.to_string();
        }
        if noted_path(words).is_some() {
            earlier_end = Some(at);
        }
    }
    let ending = document.line_ending();
    if let Some(at) = earlier_end {
        let (before, after) = raw.split_at(at);
        let close = if before.ends_with('\n') { "" } else { ending };
        return format!("{before}{close}{line}{ending}{after}");
    }
    let has_lead =
        lead_paragraph(&document.body(), &recorded_titles(document.frontmatter())).is_some();
    match first_section.filter(|_| !has_lead) {
        Some(at) => {
            let (before, after) = raw.split_at(at);
            format!("{before}{line}{ending}{ending}{after}")
        }
        None => with_block_under_lead(raw, vec![line.to_string()]),
    }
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
        let body = Document::from_text(from).body().to_string();
        let paths = AbsorbedPaths::of(&fields(from), &body, &fields(into));
        (paths != AbsorbedPaths::default()).then(|| paths.kept_in(into).unwrap())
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
        let (_, end) = MERGED_PATH_LINE;
        let head = "---\r\nkind: element\r\npath: a.rs\r\n---\r\n\r\nBody.\r\n\r\n";
        assert_eq!(
            two,
            format!(
                "{head}- Also in `src/old.rs`{end}\r\n- Also in `` b`c.rs ``{end}\r\n\r\n## Uncertainty\r\n"
            )
        );
    }

    #[test]
    fn what_the_removed_node_kept_from_earlier_merges_goes_on_with_it() {
        let first = kept(OLD, "---\nkind: element\npath: a`b.rs\n---\n\nBody.\n").unwrap();
        let second = kept(&first, "---\nkind: element\npath: c.rs\n---\n\nBody.\n").unwrap();
        for path in ["`` a`b.rs ``", "`src/old.rs`"] {
            assert_eq!(
                second.matches(&format!("- Also in {path}, ")).count(),
                1,
                "{second}"
            );
        }
        assert_eq!(kept(&first, &second), Some(second.clone()));
    }

    #[test]
    fn each_path_of_a_list_is_kept_and_one_on_two_lines_stands_on_one() {
        let list = "---\nkind: element\npath: [a.rs, b.rs]\n---\n";
        let text = kept(list, "---\nkind: element\n---\n\nBody.\n").unwrap();
        assert!(text.contains("\npath: a.rs\n"), "{text}");
        assert!(text.contains("- Also in `b.rs`, "), "{text}");
        let broken = "---\nkind: element\npath: \"a\\nb\"\n---\n";
        let text = kept(broken, "---\nkind: element\npath: c.rs\n---\n\nBody.\n").unwrap();
        assert!(text.contains("- Also in `a b`, "), "{text}");
        assert_eq!(kept(broken, &text), Some(text.clone()));
    }

    #[test]
    fn a_body_that_opens_with_no_paragraph_takes_the_line_before_its_first_section() {
        let text = kept(
            OLD,
            "---\nkind: element\npath: a.rs\n---\n\n| a |\n|---|\n\n## Uncertainty\n\n- Not read.\n",
        )
        .unwrap();
        assert!(
            text.ends_with("this one.\n\n## Uncertainty\n\n- Not read.\n"),
            "{text}"
        );
    }

    /// The line is no definition: a node without one is still seen to have none.
    #[test]
    fn the_line_is_not_read_as_a_definition() {
        for body in [
            "",
            "\n",
            "\n# X\n",
            "\n## Uncertainty\n\n- Not read.\n",
            "\n## Definition\n",
        ] {
            let text = kept(
                OLD,
                &format!("---\nkind: element\npath: a.rs\ntitle: X\n---\n{body}"),
            )
            .unwrap();
            let lead = vault_document::lead_paragraph(&Document::from_text(&text).body(), &["X"]);
            assert_eq!(lead.map(|lead| lead.text).as_deref(), Some(""), "{text}");
            let document = Document::from_text(&text);
            let findings =
                vault_document::body_findings("element", "elements/x", "X", &document.body());
            assert!(
                findings
                    .iter()
                    .any(|finding| finding.code == "definition-missing"),
                "{text}"
            );
            let line = text.find("- Also in").unwrap();
            assert!(
                text.find("## Uncertainty").is_none_or(|at| line < at),
                "{text}"
            );
        }
    }
}
