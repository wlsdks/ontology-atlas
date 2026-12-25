//! Which lines of a Markdown text are fenced code, by CommonMark's rule for what opens and closes
//! a fence: only a bare run of the same mark, at least as long as the opening one, closes it. So an
//! example that itself shows a fence stays code to its own end.

use std::ops::Range;

use crate::whitespace::trim;

/// What one line of a Markdown text is.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FencedLine {
    Outside,
    /// It opens or closes a fence.
    Mark,
    Code,
}

/// Reads a text line by line. A fence that never closes holds the rest of the text.
#[derive(Debug, Default)]
pub struct CodeFences {
    open: Option<Fence>,
}

impl CodeFences {
    /// What `line`, the next one of the text, is.
    pub fn read(&mut self, line: &str) -> FencedLine {
        match &self.open {
            Some(fence) if fence.is_closed_by(line) => {
                self.open = None;
                FencedLine::Mark
            }
            Some(_) => FencedLine::Code,
            None => {
                self.open = Fence::opened_by(line);
                match self.open {
                    Some(_) => FencedLine::Mark,
                    None => FencedLine::Outside,
                }
            }
        }
    }
}

/// An open fence. Its indent may be of any depth, since a fence in a list item is indented with
/// the item.
#[derive(Debug)]
struct Fence {
    mark: char,
    length: usize,
}

impl Fence {
    /// The run of three or more fence marks `line` starts with, and what follows the run.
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

/// The byte ranges of one line that lie outside its code spans. A run of backticks opens a span that
/// the next run of the same length closes; one that nothing closes is text.
pub fn outside_code_spans(line: &str) -> Vec<Range<usize>> {
    let runs = backtick_runs(line);
    let mut outside = Vec::new();
    let mut text_start = 0;
    let mut from = 0;
    while let Some(opening) = runs.get(from) {
        let closing = runs
            .iter()
            .enumerate()
            .skip(from + 1)
            .find(|(_, run)| run.len() == opening.len());
        from += 1;
        if let Some((at, closing)) = closing {
            outside.push(text_start..opening.start);
            text_start = closing.end;
            from = at + 1;
        }
    }
    outside.push(text_start..line.len());
    outside
}

fn backtick_runs(line: &str) -> Vec<Range<usize>> {
    let mut runs: Vec<Range<usize>> = Vec::new();
    for (at, _) in line.match_indices('`') {
        match runs.last_mut() {
            Some(run) if run.end == at => run.end = at + 1,
            _ => runs.push(at..at + 1),
        }
    }
    runs
}

#[cfg(test)]
mod tests {
    use super::*;
    use FencedLine::{Code, Mark, Outside};

    fn read(text: &str) -> Vec<FencedLine> {
        let mut fences = CodeFences::default();
        text.lines().map(|line| fences.read(line)).collect()
    }

    #[test]
    fn a_shorter_run_or_the_other_mark_inside_a_fence_is_code() {
        assert_eq!(
            read("````markdown\n```\n# Example\n```\n````\nafter"),
            [Mark, Code, Code, Code, Mark, Outside]
        );
        assert_eq!(
            read("```\n~~~\n```\n~~~ sh\n```\n~~~~"),
            [Mark, Code, Mark, Mark, Code, Mark]
        );
    }

    #[test]
    fn a_closing_run_has_nothing_after_it() {
        assert_eq!(
            read("```sh\n``` sh\n```  \nafter"),
            [Mark, Code, Mark, Outside]
        );
    }

    #[test]
    fn a_line_of_inline_code_opens_nothing_and_an_indented_fence_does() {
        assert_eq!(
            read("```one line```\nafter\n    ```\ncode"),
            [Outside, Outside, Mark, Code]
        );
    }

    #[test]
    fn a_code_span_ends_at_the_next_run_of_its_length() {
        let outside = |line: &str| -> Vec<String> {
            let ranges = outside_code_spans(line).into_iter();
            ranges.map(|text| line[text].to_string()).collect()
        };
        assert_eq!(outside("a `b` ``c ` d`` e"), ["a ", " ", " e"]);
        assert_eq!(outside("a ` b"), ["a ` b"]);
        assert_eq!(outside("한 `글` 끝"), ["한 ", " 끝"]);
    }
}
