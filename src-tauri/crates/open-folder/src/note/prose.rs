use answer_format::whitespace::{collapse_whitespace, is_line_terminator, is_whitespace, trim};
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

/// Whether the body holds prose where a definition belongs: before its first `##`, or under the
/// first heading that names one. Asked when the first paragraph could not be read, so nobody is
/// told a definition is missing while one stands in the note. O(body).
pub(super) fn holds_a_definition(body: &str) -> bool {
    #[derive(PartialEq)]
    enum Place {
        Lead,
        Definition,
        Elsewhere,
    }
    let mut place = Place::Lead;
    let mut definition_found = false;
    let mut fenced = false;
    for raw in body.split('\n') {
        let line = trim(raw);
        if line.starts_with("```") || line.starts_with("~~~") {
            fenced = !fenced;
            continue;
        }
        if !fenced {
            if let Some(heading) = section_heading(line) {
                place = if !definition_found && names_a_definition(heading) {
                    definition_found = true;
                    Place::Definition
                } else {
                    Place::Elsewhere
                };
                continue;
            }
            if line
                .strip_prefix('#')
                .is_some_and(|rest| rest.starts_with(is_whitespace))
            {
                place = Place::Lead;
                continue;
            }
            if line.is_empty() || line.contains(META_MODEL_REFERENCE) {
                continue;
            }
        }
        if place != Place::Elsewhere {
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
