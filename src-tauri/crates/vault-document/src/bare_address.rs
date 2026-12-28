//! Web addresses a sentence holds with no mark around them (`https://a.b/c`, `www.a.b`), found as
//! GitHub's Markdown finds them. It takes one as it stands, so a backslash inside is a letter of the
//! address: an answer is written without any there, and none is taken out when it is read. An email
//! needs no such care, since none is found where a backslash stands and its letters read the same.

/// Where the address that begins at byte `at` of `text` ends, the punctuation that closes it
/// included; `None` where none begins. O(length of the address).
pub fn bare_address_end(text: &str, at: usize) -> Option<usize> {
    let before = text.get(..at)?.chars().next_back();
    let rest = text.get(at..)?;
    let domain = if starts_with_word(rest, "www.") {
        let stands_alone = before.is_none_or(|before| {
            before.is_whitespace() || matches!(before, '(' | '*' | '_' | '[' | ']' | '~')
        });
        stands_alone.then_some(rest)?
    } else {
        let scheme = ["https://", "http://"]
            .into_iter()
            .find(|scheme| starts_with_word(rest, scheme))?;
        if before.is_some_and(|before| before.is_ascii_alphabetic()) {
            return None;
        }
        let domain = rest.get(scheme.len()..)?;
        domain
            .starts_with(char::is_alphanumeric)
            .then_some(domain)?
    };
    let host = domain
        .split(|character: char| {
            !character.is_alphanumeric() && !matches!(character, '-' | '.' | '_')
        })
        .next()?;
    if host.rsplit('.').take(2).any(|part| part.contains('_')) {
        return None;
    }
    let end = rest
        .char_indices()
        .find(|&(at, character)| {
            character.is_whitespace()
                || character == '<'
                || (character == ']' && rest.get(at + 1..).is_some_and(opens_link))
        })
        .map_or(rest.len(), |(end, _)| end);
    Some(at + end)
}

fn opens_link(after_bracket: &str) -> bool {
    after_bracket.starts_with(['(', '['])
}

fn starts_with_word(text: &str, word: &str) -> bool {
    text.get(..word.len())
        .is_some_and(|start| start.eq_ignore_ascii_case(word))
}

#[cfg(test)]
mod tests {
    use super::bare_address_end;

    #[test]
    fn an_address_runs_to_the_next_space_and_begins_where_a_word_does() {
        for (text, at, address) in [
            (
                "https://a.com/s?q=1&b=2 x",
                0,
                Some("https://a.com/s?q=1&b=2"),
            ),
            ("(HTTP://a.com/_next/x).", 1, Some("HTTP://a.com/_next/x).")),
            ("참고:https://a.com/*을 봐", 7, Some("https://a.com/*을")),
            ("*www.a.com*", 1, Some("www.a.com*")),
            ("https://a.com<b>", 0, Some("https://a.com")),
            ("https://a.com](*x*)", 0, Some("https://a.com")),
            ("xhttps://a.com", 1, None),
            ("awww.a.com", 1, None),
            ("https://", 0, None),
            ("https://*a*", 0, None),
            ("https://a_b.com/_c_", 0, None),
        ] {
            let found = bare_address_end(text, at).and_then(|end| text.get(at..end));
            assert_eq!(found, address, "{text}");
        }
    }
}
