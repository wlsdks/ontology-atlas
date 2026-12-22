//! Splitting a document at its `##` headings. `###` and deeper stay in their section, and a heading
//! inside a fenced code block never splits, so a `## comment` in a shell block is not a section.

use std::sync::LazyLock;

use answer_format::whitespace::trim;
use regex::Regex;
use vault_document::{Document, RawShape};

use crate::JS_SPACE;

/// A character that is not a line break, as JavaScript's `.` reads it.
const NOT_BREAK: &str = r"[^\n\r\x{2028}\x{2029}]";

static TITLE_LINE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(&format!(r"^#[{JS_SPACE}]+({NOT_BREAK}+?)[{JS_SPACE}]*$")).expect("title pattern")
});
static SECTION_LINE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(&format!(r"^##[{JS_SPACE}]+({NOT_BREAK}+?)[{JS_SPACE}]*$")).expect("section pattern")
});

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RawSection {
    pub heading: String,
    pub body: String,
    /// The section as the source wrote it, byte for byte: from its heading line to the end of its
    /// last line holding more than white space, that line's break excluded.
    pub raw: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DocumentSections {
    /// The YAML block that opens the file, through its closing line, byte for byte; empty when none
    /// does. None of its lines is a title or a section.
    pub frontmatter: String,
    /// The first `# ` line before the first `##`.
    pub title: Option<String>,
    /// What stands before the first `##`, the title line excluded.
    pub intro: String,
    pub sections: Vec<RawSection>,
}

/// `text` split into its frontmatter, its title, its introduction and its sections.
pub fn split_document(text: &str) -> DocumentSections {
    let (frontmatter, text) = text.split_at(frontmatter_end(text));
    let lines = lines_of(text);
    let starts: Vec<usize> = std::iter::once(0)
        .chain(text.match_indices('\n').map(|(at, _)| at + 1))
        .collect();
    let mut in_fence = vec![false; lines.len()];
    let mut open: Option<Fence> = None;
    for (line, fenced) in lines.iter().zip(&mut in_fence) {
        *fenced = true;
        match &open {
            Some(fence) if fence.is_closed_by(line) => open = None,
            Some(_) => {}
            None => {
                open = Fence::opened_by(line);
                *fenced = open.is_some();
            }
        }
    }
    let heading_at = |index: usize, pattern: &Regex| -> Option<String> {
        if in_fence.get(index).copied().unwrap_or(true) {
            return None;
        }
        pattern
            .captures(lines.get(index)?)
            .and_then(|found| found.get(1))
            .map(|name| trim(name.as_str()).to_string())
    };
    let first_section = (0..lines.len()).find(|&index| heading_at(index, &SECTION_LINE).is_some());
    let preamble_end = first_section.unwrap_or(lines.len());
    let title_at = (0..preamble_end).find(|&index| heading_at(index, &TITLE_LINE).is_some());
    let title = title_at.and_then(|index| heading_at(index, &TITLE_LINE));
    let intro = lines
        .iter()
        .take(preamble_end)
        .enumerate()
        .filter(|(index, _)| Some(*index) != title_at)
        .map(|(_, line)| *line)
        .collect::<Vec<_>>()
        .join("\n");
    let mut sections = Vec::new();
    let mut index = preamble_end;
    while index < lines.len() {
        let Some(heading) = heading_at(index, &SECTION_LINE) else {
            index += 1;
            continue;
        };
        let mut next = index + 1;
        while next < lines.len() && heading_at(next, &SECTION_LINE).is_none() {
            next += 1;
        }
        let body_lines = lines.get(index + 1..next).unwrap_or_default();
        let last = (index..next)
            .rev()
            .find(|&at| lines.get(at).is_some_and(|line| !trim(line).is_empty()))
            .unwrap_or(index);
        let raw = starts
            .get(index)
            .zip(starts.get(last).zip(lines.get(last)))
            .and_then(|(&start, (&from, line))| text.get(start..from + line.len()))
            .unwrap_or_default();
        sections.push(RawSection {
            heading,
            body: trim(&body_lines.join("\n")).to_string(),
            raw: raw.to_string(),
        });
        index = next;
    }
    DocumentSections {
        frontmatter: frontmatter.to_string(),
        title,
        intro: trim(&intro).to_string(),
        sections,
    }
}

/// Where the block a vault reader takes for frontmatter ends; 0 when no block opens the file.
fn frontmatter_end(text: &str) -> usize {
    let document = Document::from_text(text);
    match document.shape() {
        RawShape::Framed => document.body_range().start,
        RawShape::Empty | RawShape::Plain | RawShape::Unclosed => 0,
    }
}

/// An open code fence, by CommonMark's rule for what opens and closes one. Its indent may be of any
/// depth, since a fence in a list item is indented with the item.
struct Fence {
    mark: char,
    length: usize,
}

impl Fence {
    /// The run of three or more fence characters `line` starts with, and what follows the run.
    fn run(line: &str) -> Option<(Self, &str)> {
        let text = trim(line);
        let mark = text
            .chars()
            .next()
            .filter(|&mark| matches!(mark, '`' | '~'))?;
        let after = text.trim_start_matches(mark);
        let length = text.len() - after.len();
        (length >= 3).then_some((Self { mark, length }, after))
    }

    fn opened_by(line: &str) -> Option<Self> {
        let (fence, info) = Self::run(line)?;
        (fence.mark == '~' || !info.contains('`')).then_some(fence)
    }

    fn is_closed_by(&self, line: &str) -> bool {
        Self::run(line).is_some_and(|(run, after)| {
            run.mark == self.mark && run.length >= self.length && after.is_empty()
        })
    }
}

/// Lines split at `\n`, each losing one `\r` before it; a lone `\r` stays in its line.
fn lines_of(text: &str) -> Vec<&str> {
    text.split('\n')
        .map(|line| line.strip_suffix('\r').unwrap_or(line))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_heading_inside_a_fence_is_code_and_deeper_headings_stay_in_their_section() {
        let text =
            "# Title\nintro\n## Rules\n```sh\n## not a heading\n```\n### Deeper\nbody\n## Other\nx";
        let split = split_document(text);
        assert_eq!(split.title.as_deref(), Some("Title"));
        assert_eq!(split.intro, "intro");
        let headings: Vec<&str> = split.sections.iter().map(|s| s.heading.as_str()).collect();
        assert_eq!(headings, ["Rules", "Other"]);
        assert_eq!(
            split.sections[0].body,
            "```sh\n## not a heading\n```\n### Deeper\nbody"
        );
    }

    #[test]
    fn blank_lines_around_a_body_are_trimmed_and_a_title_in_a_preamble_fence_is_code() {
        let split = split_document(
            "# Demo Guide\n\n> One-line intro.\n\n## Git workflow\n\nCommit messages must follow the convention.\n\n## Quick start\n\nRun `pnpm install`.\n",
        );
        assert_eq!(split.title.as_deref(), Some("Demo Guide"));
        assert_eq!(split.intro, "> One-line intro.");
        let pairs: Vec<(&str, &str)> = split
            .sections
            .iter()
            .map(|s| (s.heading.as_str(), s.body.as_str()))
            .collect();
        assert_eq!(
            pairs,
            [
                (
                    "Git workflow",
                    "Commit messages must follow the convention."
                ),
                ("Quick start", "Run `pnpm install`.")
            ]
        );

        let headless = split_document("Just a paragraph with no headings at all.\n");
        assert_eq!(headless.title, None);
        assert_eq!(headless.intro, "Just a paragraph with no headings at all.");
        assert!(headless.sections.is_empty());

        let fenced = split_document(
            "```sh\n# install with a curl one-liner\necho skip\n```\n\n# Actual Title\n\n## Rules\n\nbody\n",
        );
        assert_eq!(fenced.title.as_deref(), Some("Actual Title"));
        assert_eq!(
            fenced.intro,
            "```sh\n# install with a curl one-liner\necho skip\n```"
        );
        assert_eq!(fenced.sections.len(), 1);
        assert_eq!(fenced.sections[0].body, "body");
    }

    #[test]
    fn only_a_bare_run_of_the_same_character_and_at_least_the_length_closes_a_fence() {
        let headings = |text: &str| -> Vec<String> {
            split_document(text)
                .sections
                .into_iter()
                .map(|section| section.heading)
                .collect()
        };
        for inner in ["```", "~~~~", "````sh", "```` x"] {
            let text = format!("## Rules\n````md\n{inner}\n## code\n{inner}\n````  \n## Other\nx");
            assert_eq!(headings(&text), ["Rules", "Other"], "{inner}");
        }
        assert_eq!(
            headings("## Rules\n~~~\n## code\n~~~~~\n## Other\nx"),
            ["Rules", "Other"],
            "a longer run closes"
        );
        assert_eq!(
            headings("## Rules\n```npm test``` runs them\n## Other\nx"),
            ["Rules", "Other"],
            "inline code opens no fence"
        );
    }

    #[test]
    fn carriage_returns_before_line_breaks_do_not_end_up_in_headings() {
        let split = split_document("## Rules\r\nbody\r\n");
        assert_eq!(split.sections[0].heading, "Rules");
        assert_eq!(split.sections[0].body, "body");
    }
}
