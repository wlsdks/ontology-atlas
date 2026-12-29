//! Text by others, made fit to draw as one line.

const CUT: char = '…';

/// Without control characters, without marks that hide in a text or turn the letters around them, and at most `most` characters.
pub(super) fn shown_text(text: &str, most: usize) -> String {
    let mut letters = text.chars().filter(|letter| !is_removed(*letter));
    let mut shown: String = letters.by_ref().take(most).collect();
    if letters.next().is_some() {
        shown.pop();
        shown.push(CUT);
    }
    shown
}

fn is_removed(letter: char) -> bool {
    letter.is_control()
        || matches!(
            letter,
            '\u{00ad}' | '\u{061c}' | '\u{180e}' | '\u{200b}' | '\u{200e}' | '\u{200f}' | '\u{2028}'..='\u{202e}'
                | '\u{2060}'..='\u{206f}' | '\u{feff}' | '\u{e0000}'..='\u{e007f}'
        )
}

/// `address` where it lies below this repository's page on github.com, whose name GitHub spells in its
/// own capitals.
pub(super) fn page_of(repository: &str, address: &str) -> Option<String> {
    let below = format!("https://github.com/{repository}/");
    let start = address.get(..below.len())?;
    let rest = address.get(below.len()..)?;
    let is_below = start.eq_ignore_ascii_case(&below)
        && address.len() <= 500
        && !rest.contains("..")
        && rest
            .bytes()
            .all(|letter| letter.is_ascii_alphanumeric() || b"/-_.#?=&:".contains(&letter));
    is_below.then(|| address.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn text_by_others_keeps_one_line_and_its_length() {
        assert_eq!(shown_text("a\u{202e}b\u{7}\nc\u{2066}", 10), "abc");
        assert_eq!(
            shown_text("p\u{ad}a\u{2060}s\u{180e}s\u{e0041}", 10),
            "pass"
        );
        assert_eq!(shown_text("가나다라", 4), "가나다라");
        assert_eq!(shown_text("가나다라마", 4), "가나다…");
    }

    #[test]
    fn an_address_stays_only_below_the_repository_it_was_asked_of() {
        let kept = "https://github.com/Owner/Name/actions/runs/1";
        assert_eq!(page_of("owner/name", kept).as_deref(), Some(kept));
        for other in [
            "https://github.com/owner/name-two/actions/runs/1",
            "https://github.com/owner/name/../../evil/page",
            "https://github.com.evil.test/owner/name/",
            "http://github.com/owner/name/actions",
            "https://github.com/owner/name/a b",
            "javascript:alert(1)",
            "",
        ] {
            assert_eq!(page_of("owner/name", other), None, "{other}");
        }
    }
}
