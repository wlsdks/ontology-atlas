//! The line a project counts its unmapped areas on, which the MCP server writes
//! (`build-depth/src/not_mapped_lines.rs`; `tests/fixtures/not-mapped-line-cases.mjs` is the table
//! every reader answers).

use answer_format::whitespace::is_whitespace;

use crate::rows::NotMappedAreas;

/// The largest whole number a double holds exactly, as the WebView reads it.
const SAFE_INTEGER_MAX: u64 = (1 << 53) - 1;

/// The counts of the first `Not mapped yet:` line under `## Uncertainty`; `None` when there is
/// none, when it names no abilities, or when its counts cannot be true. O(body).
pub(super) fn areas(body: &str) -> Option<NotMappedAreas> {
    let line = body
        .split('\n')
        .skip_while(|line| !is_uncertainty_heading(line))
        .skip(1)
        .take_while(|line| !starts_a_section(line))
        .find_map(summary)?;
    let (areas, abilities) = (line.areas, line.abilities?);
    let is_true = |(remaining, total): (u64, u64)| {
        total > 0 && remaining <= total && total <= SAFE_INTEGER_MAX
    };
    (is_true(areas) && is_true(abilities)).then_some(NotMappedAreas {
        remaining: areas.0,
        total: areas.1,
        abilities_uncovered: abilities.0,
        abilities_total: abilities.1,
    })
}

fn starts_a_section(line: &str) -> bool {
    line.strip_prefix("##")
        .is_some_and(|rest| rest.starts_with(is_whitespace))
}

fn is_uncertainty_heading(line: &str) -> bool {
    starts_a_section(line)
        && line
            .trim_start_matches('#')
            .trim_matches(is_whitespace)
            .eq_ignore_ascii_case("uncertainty")
}

struct Summary {
    areas: (u64, u64),
    /// Absent in the earlier form, which counted areas alone.
    abilities: Option<(u64, u64)>,
}

/// `- Not mapped yet: 3 of 12 areas, 40 of 210 abilities.`, the mark optional.
fn summary(line: &str) -> Option<Summary> {
    let line = line.trim_start_matches(is_whitespace);
    let rest = line
        .strip_prefix(['-', '*', '+'])
        .filter(|rest| rest.starts_with(is_whitespace))
        .map_or(line, |rest| rest.trim_start_matches(is_whitespace));
    let rest = after_word(rest, "Not mapped yet:")?;
    let (areas, rest) = counts(rest.trim_start_matches(is_whitespace))?;
    let rest = after_word(rest, "areas").or_else(|| after_word(rest, "area"))?;
    let abilities = rest.strip_prefix(',').and_then(|rest| {
        let (abilities, rest) = counts(rest.trim_start_matches(is_whitespace))?;
        after_word(rest, "abilities").map(|_| abilities)
    });
    Some(Summary { areas, abilities })
}

/// `N of M ` and what follows it; a count too large for a `u64` reads as the largest.
fn counts(text: &str) -> Option<((u64, u64), &str)> {
    let (first, rest) = number(text)?;
    let rest = after_word(after_spaces(rest)?, "of")?;
    let (second, rest) = number(after_spaces(rest)?)?;
    Some(((first, second), after_spaces(rest)?))
}

fn number(text: &str) -> Option<(u64, &str)> {
    let rest = text.trim_start_matches(|character: char| character.is_ascii_digit());
    let digits = text.get(..text.len() - rest.len())?;
    (!digits.is_empty()).then(|| (digits.parse().unwrap_or(u64::MAX), rest))
}

fn after_spaces(text: &str) -> Option<&str> {
    let rest = text.trim_start_matches(is_whitespace);
    (rest.len() < text.len()).then_some(rest)
}

/// `text` past `word` in any letter case, unless the word goes on.
fn after_word<'a>(text: &'a str, word: &str) -> Option<&'a str> {
    let (start, rest) = text.split_at_checked(word.len())?;
    (start.eq_ignore_ascii_case(word) && !(word.ends_with(is_word) && rest.starts_with(is_word)))
        .then_some(rest)
}

fn is_word(character: char) -> bool {
    character.is_ascii_alphanumeric() || character == '_'
}
