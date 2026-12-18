//! Markdown as a list shows it: without its marks, on one line, cut at a word.

use answer_format::utf16;
use answer_format::whitespace::{collapse_whitespace, is_whitespace, trim};

/// Longest excerpt in UTF-16 units, as the screens count it.
const EXCERPT_MAX: usize = 320;
/// A cut looks back for a space only this far into the text.
const EXCERPT_MIN: usize = EXCERPT_MAX * 6 / 10;
/// Longest text between two underscores that still reads as emphasis.
const EMPHASIS_MAX: usize = 401;

/// `markdown`, a paragraph or a whole body, as plain text of at most `EXCERPT_MAX` units and an
/// ellipsis; code blocks, headings and images are left out. O(markdown).
pub fn excerpt(markdown: &str) -> String {
    let text = without_fences(markdown);
    let text = kept_lines(&text, |line| !is_heading(line));
    let text = without_links(&text);
    let text = kept_lines(&text, |line| !is_table_rule(line));
    let text = cells_apart(&text);
    let lines: Vec<String> = text
        .split('\n')
        .map(|line| without_marks(without_item_mark(line)))
        .collect();
    let text = collapse_whitespace(&lines.join("\n"));
    let text = one_dot_between(&text);
    let is_edge = |character| is_whitespace(character) || character == '\u{b7}';
    cut(trim(text.trim_matches(is_edge)))
}

/// `text` with each line `is_kept` refuses left empty.
fn kept_lines(text: &str, is_kept: impl Fn(&str) -> bool) -> String {
    let lines: Vec<&str> = text
        .split('\n')
        .map(|line| if is_kept(line) { line } else { "" })
        .collect();
    lines.join("\n")
}

fn is_heading(line: &str) -> bool {
    let after = line.trim_start_matches('#');
    after.len() < line.len() && after.starts_with(is_whitespace)
}

/// A line without the `-` or bullet that opens it. Its `#` stays: `path.tsx#Symbol` is content.
fn without_item_mark(line: &str) -> &str {
    line.trim_start_matches(is_whitespace)
        .strip_prefix(['-', '\u{2022}'])
        .filter(|rest| rest.starts_with(is_whitespace))
        .map_or(line, |rest| rest.trim_start_matches(is_whitespace))
}

fn cut(text: &str) -> String {
    if utf16::len(text) <= EXCERPT_MAX {
        return text.to_string();
    }
    let cut = utf16::prefix(text, EXCERPT_MAX);
    let at_word = cut
        .rfind(' ')
        .and_then(|space| cut.get(..space))
        .filter(|words| utf16::len(words) > EXCERPT_MIN)
        .unwrap_or(cut);
    let kept = at_word.trim_end_matches(|character| {
        is_whitespace(character) || matches!(character, '\u{b7}' | ',' | '.' | ':' | ';')
    });
    format!("{kept}\u{2026}")
}

/// Drops each ```` ```…``` ```` that closes.
fn without_fences(text: &str) -> String {
    let mut kept = String::with_capacity(text.len());
    let mut rest = text;
    while let Some((before, opened)) = rest.split_once("```") {
        let Some((_, after)) = opened.split_once("```") else {
            break;
        };
        kept.push_str(before);
        rest = after;
    }
    kept.push_str(rest);
    kept
}

/// `![image](address)` goes, `[text](address)` becomes its text.
fn without_links(text: &str) -> String {
    let without_images = replace_links(text, "![", true, |_| "");
    replace_links(&without_images, "[", false, |shown| shown)
}

/// Replaces each `<opening>shown](address)`; `may_be_empty` lets either part be. An opening before
/// the `]` of one that fails has the same `]`, so the text up to it is passed over once.
fn replace_links(
    text: &str,
    opening: &str,
    may_be_empty: bool,
    replacement: impl for<'a> Fn(&'a str) -> &'a str,
) -> String {
    let mut kept = String::with_capacity(text.len());
    let mut rest = text;
    while let Some((before, opened)) = rest.split_once(opening) {
        let Some((shown, after)) = opened.split_once(']') else {
            break;
        };
        let link = after.strip_prefix('(').map(|after| after.split_once(')'));
        match link {
            Some(None) => break,
            Some(Some((address, after)))
                if may_be_empty || !(shown.is_empty() || address.is_empty()) =>
            {
                kept.push_str(before);
                kept.push_str(replacement(shown));
                rest = after;
            }
            _ => {
                let passed = rest.len() - after.len();
                kept.push_str(rest.get(..passed).unwrap_or_default());
                rest = after;
            }
        }
    }
    kept.push_str(rest);
    kept
}

/// Only dashes, pipes, colons and spaces, with two dashes together.
fn is_table_rule(text: &str) -> bool {
    text.contains("--")
        && text
            .chars()
            .all(|character| is_whitespace(character) || matches!(character, '|' | ':' | '-'))
}

/// A table's cells as words with a dot between them.
fn cells_apart(text: &str) -> String {
    let mut cells = text.split('|');
    let mut apart = cells.next().unwrap_or_default().to_string();
    for cell in cells {
        apart.truncate(apart.trim_end_matches(is_whitespace).len());
        apart.push_str(" \u{b7} ");
        apart.push_str(cell.trim_start_matches(is_whitespace));
    }
    apart
}

/// A code span keeps its inside as written; outside one, emphasis and quote marks go.
fn without_marks(text: &str) -> String {
    let mut kept = String::with_capacity(text.len());
    let mut rest = text;
    while let Some((before, opened)) = rest.split_once('`') {
        let Some((code, after)) = opened.split_once('`') else {
            break;
        };
        kept.push_str(&without_emphasis(before));
        kept.push_str(code);
        rest = after;
    }
    kept.push_str(&without_emphasis(rest));
    kept
}

fn without_emphasis(text: &str) -> String {
    let text = text.replace(['*', '`', '>'], "");
    let is_word = |character: char| character.is_alphanumeric() || character == '_';
    let mut kept = String::with_capacity(text.len());
    let mut at = 0;
    while let Some(found) = text.get(at..).and_then(|rest| rest.find('_')) {
        let open = at + found;
        let before = text.get(..open).unwrap_or_default();
        let opened = text.get(open..).unwrap_or_default();
        kept.push_str(text.get(at..open).unwrap_or_default());
        let after_marks = opened.trim_start_matches('_');
        let marks = opened.len() - after_marks.len();
        let emphasised = (!before.ends_with(is_word) && marks <= 2)
            .then(|| after_marks.split_once('_'))
            .flatten()
            .filter(|(inner, _)| {
                !inner.starts_with(is_whitespace)
                    && !inner.ends_with(is_whitespace)
                    && !inner.is_empty()
                    && inner.chars().count() <= EMPHASIS_MAX
            })
            .and_then(|(inner, _)| {
                let closing = after_marks.get(inner.len()..)?;
                let after = closing.trim_start_matches('_');
                (closing.len() - after.len() == marks && !after.starts_with(is_word))
                    .then_some((inner, after))
            });
        match emphasised {
            // `__init__` is a name; `__two words__` is emphasis.
            Some((inner, after)) if marks == 1 || inner.contains(is_whitespace) => {
                kept.push_str(inner);
                at = text.len() - after.len();
            }
            Some((_, after)) => {
                let end = text.len() - after.len();
                kept.push_str(text.get(open..end).unwrap_or_default());
                at = end;
            }
            None => {
                let end = open + marks;
                kept.push_str(text.get(open..end).unwrap_or_default());
                at = end;
            }
        }
    }
    kept.push_str(text.get(at..).unwrap_or_default());
    kept
}

/// Two or more dots in a row, spaces between them, as one.
fn one_dot_between(text: &str) -> String {
    let mut kept = String::with_capacity(text.len());
    let mut rest = text;
    while let Some((before, after)) = rest.split_once('\u{b7}') {
        kept.push_str(before);
        kept.push('\u{b7}');
        let after_dots =
            after.trim_start_matches(|character| is_whitespace(character) || character == '\u{b7}');
        let skipped = after
            .get(..after.len() - after_dots.len())
            .unwrap_or_default();
        if skipped.contains('\u{b7}') {
            kept.push(' ');
            rest = after_dots;
        } else {
            rest = after;
        }
    }
    kept.push_str(rest);
    kept
}

#[cfg(test)]
mod tests {
    use super::excerpt;

    /// Recorded from `buildExcerpt` (`src/shared/lib/vault-document/parse-frontmatter.ts`).
    #[test]
    fn marks_go_and_words_stay() {
        for (paragraph, expected) in [
            ("A **bold** _claim_ with `a_b_c`", "A bold claim with a_b_c"),
            (
                "__init__ and __two words__ and _private",
                "__init__ and two words and _private",
            ),
            ("_a_b_ snake_case_name _x _", "_a_b_ snake_case_name _x _"),
            ("[text](a.md) ![i](b.png) [x] (y)", "text [x] (y)"),
            ("a | b || c", "a \u{b7} b \u{b7} c"),
            ("> \u{2022} quoted `code > x`", "\u{2022} quoted code > x"),
            ("```a``` after", "after"),
            ("path.tsx#Symbol", "path.tsx#Symbol"),
            (
                "# Title\n\nFirst **line**\nsecond.\n\n```ts\n# no\n```\n\n- one\n- two\n",
                "First line second. one two",
            ),
            (
                "| a | b |\n| --- | :-: |\n| c | d |\n",
                "a \u{b7} b \u{b7} c \u{b7} d",
            ),
        ] {
            assert_eq!(excerpt(paragraph), expected, "{paragraph}");
        }
    }

    #[test]
    fn a_long_paragraph_is_cut_at_a_word() {
        let cut = excerpt(&"word ".repeat(100));
        assert_eq!(cut, format!("{}\u{2026}", ["word"; 64].join(" ")));
        let unbroken = excerpt(&"\u{1f642}".repeat(400));
        assert_eq!(unbroken, format!("{}\u{2026}", "\u{1f642}".repeat(160)));
    }
}
