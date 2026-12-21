//! The frontmatter's lines with their byte places in the file, for the two edits that add or
//! remove whole lines inside it (a ruling and a hand-written claim), and the read-back both make:
//! nothing but the claims changed. Whether a claim can take a line is each edit's own question.

use std::ops::Range;

use crate::organization_document::OrganizationDocument;

/// The frontmatter's lines, numbered from 1 as a claim's `line` is. A line past them is refused:
/// it has no place, so no edit is made there.
pub(crate) struct RegionLines<'a> {
    raw: &'a str,
    /// The byte range of each line in the file, its ending included.
    lines: Vec<Range<usize>>,
}

impl<'a> RegionLines<'a> {
    pub(crate) fn of(document: &'a OrganizationDocument) -> Self {
        let mut lines = Vec::new();
        let mut start = document.region.start;
        for line in document.region_text().split_inclusive('\n') {
            lines.push(start..start + line.len());
            start += line.len();
        }
        Self {
            raw: &document.raw,
            lines,
        }
    }

    /// How many lines the frontmatter has.
    pub(crate) fn count(&self) -> usize {
        self.lines.len()
    }

    /// The byte range of `line`, its ending included.
    pub(crate) fn range(&self, line: usize) -> Option<Range<usize>> {
        line.checked_sub(1)
            .and_then(|at| self.lines.get(at))
            .cloned()
    }

    pub(crate) fn end_of(&self, line: usize) -> Option<usize> {
        self.range(line).map(|range| range.end)
    }

    /// The line without its ending.
    pub(crate) fn text(&self, line: usize) -> Option<&'a str> {
        self.range(line)
            .and_then(|range| self.raw.get(range))
            .map(|text| text.trim_end_matches(['\n', '\r']))
    }

    /// How many spaces the line starts with.
    pub(crate) fn indent(&self, line: usize) -> Option<usize> {
        self.text(line)
            .map(|text| text.len() - text.trim_start_matches(' ').len())
    }

    /// Neither blank nor a comment.
    pub(crate) fn is_content(&self, line: usize) -> bool {
        self.text(line).is_some_and(|text| {
            let trimmed = text.trim();
            !trimmed.is_empty() && !trimmed.starts_with('#')
        })
    }

    /// The lines a block list item whose keys stand at `column` occupies: `first`, then every
    /// line indented at least as far, or blank, or a comment.
    pub(crate) fn item_lines(&self, first: usize, column: usize) -> Range<usize> {
        let mut end = first + 1;
        while end <= self.count()
            && (!self.is_content(end) || self.indent(end).is_some_and(|indent| indent >= column))
        {
            end += 1;
        }
        first..end
    }

    /// The last line of `lines` that is content, else the first.
    pub(crate) fn last_content(&self, lines: Range<usize>) -> usize {
        let first = lines.start;
        lines
            .rev()
            .find(|line| self.is_content(*line))
            .unwrap_or(first)
    }
}

/// Whether `after`, an edit of `before`, keeps every byte outside the frontmatter and every key
/// but `claims` with its value.
pub(crate) fn only_claims_differ(
    before: &OrganizationDocument,
    after: &OrganizationDocument,
) -> bool {
    let other_keys = |document: &OrganizationDocument| {
        document
            .keys
            .iter()
            .filter(|(key, _)| key != "claims")
            .cloned()
            .collect::<Vec<_>>()
    };
    let outside_unchanged = before.raw.get(..before.region.start)
        == after.raw.get(..after.region.start)
        && before.raw.get(before.region.end..) == after.raw.get(after.region.end..);
    outside_unchanged && other_keys(before) == other_keys(after)
}

#[cfg(test)]
mod tests {
    use super::*;

    const TEXT: &str = "---\r\ntype: decision\r\nclaims:\r\n  - says: threshold\r\n    value: 1\r\n    # a note\r\n\r\n  - says: decided_by\r\n---\r\nBody.\r\n";

    #[test]
    fn a_line_past_the_frontmatter_has_no_place() {
        let document = OrganizationDocument::read(TEXT.to_string()).unwrap();
        let lines = RegionLines::of(&document);
        assert_eq!(lines.count(), 7);
        assert_eq!(lines.text(1), Some("type: decision"));
        for line in [0, lines.count() + 1] {
            assert_eq!(lines.range(line), None);
            assert_eq!(lines.end_of(line), None);
            assert_eq!(lines.text(line), None);
            assert!(!lines.is_content(line));
        }
    }

    #[test]
    fn an_item_runs_over_its_deeper_blank_and_comment_lines_and_ends_on_its_last_content() {
        let document = OrganizationDocument::read(TEXT.to_string()).unwrap();
        let lines = RegionLines::of(&document);
        let item = lines.item_lines(3, 4);
        assert_eq!(item, 3..7);
        assert_eq!(lines.last_content(item), 4);
        assert_eq!(lines.item_lines(7, 4), 7..8);
    }
}
