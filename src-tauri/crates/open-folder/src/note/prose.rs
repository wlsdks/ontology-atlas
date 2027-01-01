use answer_format::code_fence::{CodeFences, FencedLine};
use answer_format::whitespace::{collapse_whitespace, is_line_terminator, is_whitespace, trim};
use vault_document::is_merged_path_line;
use vault_document::starter_body::META_MODEL_REFERENCE;

/// The headings that name a definition (`DEFINITION_HEADINGS` in
/// `vault-document/src/meaning_wording.rs`, whose section reader is private to that crate).
const DEFINITION_HEADINGS: [&str; 5] = [
    "definition",
    "summary",
    "what it is",
    "what this is",
    "overview",
];

#[derive(Debug, Default, PartialEq)]
enum Place {
    #[default]
    Lead,
    Definition,
    Elsewhere,
}

/// Where a body's definition belongs: before its first `##`, or under the first heading that names
/// one. Follows a body read line by line.
#[derive(Debug, Default)]
pub struct DefinitionPlace {
    place: Place,
    definition_found: bool,
}

impl DefinitionPlace {
    /// Reads one trimmed line outside a code block; whether it is a heading.
    pub fn read_heading(&mut self, line: &str) -> bool {
        if let Some(heading) = section_heading(line) {
            self.place = if !self.definition_found && names_a_definition(heading) {
                self.definition_found = true;
                Place::Definition
            } else {
                Place::Elsewhere
            };
            return true;
        }
        let is_title = line
            .strip_prefix('#')
            .is_some_and(|rest| rest.starts_with(is_whitespace));
        if is_title {
            self.place = Place::Lead;
        }
        is_title
    }

    /// Whether what stands here is where a definition belongs.
    pub fn is_here(&self) -> bool {
        self.place != Place::Elsewhere
    }
}

/// Whether the body holds prose where a definition belongs. Asked when the first paragraph could not be read, so nobody is
/// told a definition is missing while one stands in the note. O(body).
pub(super) fn holds_a_definition(body: &str) -> bool {
    let mut place = DefinitionPlace::default();
    let mut fences = CodeFences::default();
    for raw in body.split('\n') {
        let line = trim(raw);
        let is_passed_over = match fences.read(line) {
            FencedLine::Mark => true,
            FencedLine::Code => false,
            FencedLine::Outside => {
                place.read_heading(line)
                    || line.is_empty()
                    || line.contains(META_MODEL_REFERENCE)
                    || is_merged_path_line(line)
            }
        };
        if is_passed_over {
            continue;
        }
        if place.is_here() {
            return true;
        }
    }
    false
}

/// The text of a `##` to `######` line.
fn section_heading(line: &str) -> Option<&str> {
    let rest = line.trim_start_matches('#');
    let text = rest.trim_start_matches(is_whitespace);
    ((2..=6).contains(&(line.len() - rest.len()))
        && text.len() < rest.len()
        && !text.contains(is_line_terminator))
    .then_some(text)
}

fn names_a_definition(heading: &str) -> bool {
    let unmarked = heading.replace(['`', '*', '_', '#'], "");
    let without_space = unmarked.trim_end_matches(is_whitespace);
    let bare = without_space.trim_end_matches([':', '\u{ff1a}', '.', ',']);
    let named = collapse_whitespace(bare).to_lowercase();
    // Between spaces, so `summary` is found in `in summary` and not in `summaryless`.
    let spaced = format!(" {named} ");
    DEFINITION_HEADINGS
        .iter()
        .any(|name| spaced.contains(&format!(" {name} ")))
}

/// Whether the body cites lines it read: a path, then `:L` and a number (`src/pay.ts:L40-L52`).
/// The path holds a `/` or a `.`, so `Note:L1` is no cite. O(body).
pub(super) fn cites_read_lines(body: &str) -> bool {
    body.split(|character: char| {
        is_whitespace(character)
            || matches!(
                character,
                '`' | '\'' | '"' | '(' | ')' | '[' | ']' | '<' | '>' | ',' | ';' | '|'
            )
    })
    .any(|token| {
        let Some(path_end) = token.find(['.', '/']) else {
            return false;
        };
        token.match_indices(":L").any(|(at, mark)| {
            at > path_end
                && token
                    .get(at + mark.len()..)
                    .is_some_and(|rest| rest.starts_with(|digit: char| digit.is_ascii_digit()))
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_cite_is_a_path_and_a_line() {
        assert!(cites_read_lines("Reads (`src/a.ts:L10-L20`)."));
        assert!(cites_read_lines("a.ts:L3"));
        assert!(!cites_read_lines("Note:L1, a.ts :L3 and a.ts:Lx"));
    }

    #[test]
    fn prose_under_a_definition_heading_counts() {
        assert!(holds_a_definition("- a list first"));
        assert!(holds_a_definition("## In summary:\n\n> quoted"));
        assert!(holds_a_definition("## Includes\n\n# Again\n\ntext"));
        assert!(!holds_a_definition("# Title\n\n## Includes\n\ntext"));
        assert!(!holds_a_definition(
            "## Definition\n\n## Definition\n\ntext"
        ));
    }
}
