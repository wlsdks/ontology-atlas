//! The slug an absorbed section gets: the source's name and the heading, joined by hyphens, and the
//! next free one when a node already holds it.

use answer_format::whitespace::is_whitespace;
use vault_document::nfc;

/// Lower case letters, digits and Hangul syllables of `text`, read composed (NFC) so a heading
/// saved decomposed keeps its syllables, with each run of white space and hyphens as one hyphen
/// and none at either end; every other character is dropped.
pub fn slugify(text: &str) -> String {
    let mut slug = String::new();
    let mut in_gap = false;
    for character in nfc(text).to_lowercase().chars() {
        if character.is_ascii_lowercase()
            || character.is_ascii_digit()
            || ('\u{AC00}'..='\u{D7A3}').contains(&character)
        {
            if in_gap && !slug.is_empty() {
                slug.push('-');
            }
            in_gap = false;
            slug.push(character);
        } else if is_whitespace(character) || character == '-' {
            in_gap = true;
        }
    }
    slug
}

/// `candidate` when free, else `candidate-2` to `candidate-999`; when all are taken, `candidate`.
pub(crate) fn next_free_slug(
    candidate: &str,
    used_in_plan: &[String],
    is_slug_taken: &dyn Fn(&str) -> bool,
) -> String {
    let taken = |slug: &str| used_in_plan.iter().any(|used| used == slug) || is_slug_taken(slug);
    if !taken(candidate) {
        return candidate.to_string();
    }
    (2..1000)
        .map(|number| format!("{candidate}-{number}"))
        .find(|next| !taken(next))
        .unwrap_or_else(|| candidate.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_slug_keeps_letters_digits_hangul_and_hyphens_and_joins_words_with_one_hyphen() {
        assert_eq!(slugify("Git Rules (v2)!"), "git-rules-v2");
        assert_eq!(slugify("  커밋   규칙 "), "커밋-규칙");
        assert_eq!(slugify("!!!"), "");
    }

    /// A heading saved decomposed (NFD), as macOS can hand over Korean text, keeps its syllables,
    /// and a hyphen in the heading never doubles or ends the slug.
    #[test]
    fn a_slug_reads_a_decomposed_heading_composed_and_never_doubles_or_ends_on_a_hyphen() {
        // A two-word Korean heading, each syllable written as its jamo.
        let decomposed =
            "\u{110F}\u{1165}\u{1106}\u{1175}\u{11BA} \u{1100}\u{1172}\u{110E}\u{1175}\u{11A8}";
        assert_ne!(decomposed, "커밋 규칙");
        assert_eq!(slugify(decomposed), "커밋-규칙");
        assert_eq!(slugify("Do - not"), "do-not");
        assert_eq!(slugify("Commit rules -"), "commit-rules");
        assert_eq!(slugify("-Rules--strict-"), "rules-strict");
        assert_eq!(slugify("Rules (–) tests"), "rules-tests");
    }

    #[test]
    fn a_taken_slug_gets_the_next_number() {
        let taken = |slug: &str| slug == "a" || slug == "a-2";
        assert_eq!(next_free_slug("a", &[], &taken), "a-3");
        assert_eq!(next_free_slug("b", &["b".to_string()], &taken), "b-2");
    }
}
