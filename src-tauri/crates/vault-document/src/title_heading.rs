//! The names a note goes by: its frontmatter's, and the heading its body opens with.

use answer_format::whitespace::{is_line_terminator, is_whitespace, trim};

use crate::frontmatter::{Frontmatter, Value};

/// The text of the first `# ` line outside fenced code: a `# comment` in a snippet is no title.
pub fn first_heading(body: &str) -> Option<&str> {
    let mut in_code = false;
    for line in body.split('\n') {
        if line.starts_with("```") {
            in_code = !in_code;
        } else if !in_code && let Some(text) = line.strip_prefix('#').and_then(heading_text) {
            return Some(text);
        }
    }
    None
}

/// What follows the `#` of a title line, after at least one space. `None` when it is no title.
pub(crate) fn heading_text(after_mark: &str) -> Option<&str> {
    if !after_mark.starts_with(is_whitespace) {
        return None;
    }
    let text = after_mark.trim_start_matches(is_whitespace);
    if text.is_empty() {
        // Only spaces: the first parts the mark from the rest, which is then the title.
        let mut spaces = after_mark.chars();
        let last = spaces.next_back();
        return (last.is_some_and(|last| !is_line_terminator(last)) && spaces.next().is_some())
            .then_some(text);
    }
    (!text.contains(is_line_terminator)).then(|| trim(text))
}

/// Every name the frontmatter gives the note; a first heading that repeats one is its title.
pub fn recorded_titles(frontmatter: &Frontmatter) -> Vec<&str> {
    frontmatter
        .iter()
        .filter(|(key, _)| key.as_str() == "title" || key.as_str().starts_with("display_"))
        .filter_map(|(_, value)| Value::as_text(value))
        .map(trim)
        .collect()
}
