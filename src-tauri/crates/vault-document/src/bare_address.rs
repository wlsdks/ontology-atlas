//! Web addresses a sentence holds with no mark around them (`https://a.b/c`, `www.a.b`), found as
//! GitHub's Markdown finds them. It takes one as it stands, so a backslash inside is a letter of the
//! address: an answer is written without any there, and none is taken out when it is read. An email
//! needs no such care, since none is found where a backslash stands and its letters read the same.

/// No host name is longer (RFC 1035 allows 255 bytes). Longer letters are words, so that a text of
/// failed hosts (`_www._www.…`) is not read to its end again from each of them.
const HOST_MAX: usize = 255;

/// Where the address that begins at byte `at` of `text` ends, the punctuation that closes it
/// included; `None` where none begins, found within `HOST_MAX` characters. O(length of the address).
pub fn bare_address_end(text: &str, at: usize) -> Option<usize> {
    let rest = text.get(at..)?;
    if is_refused(host_of(opening_at(text, at)?.domain)?) {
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

/// Where a backslash keeps the words at byte `at` from being read as an address once their own marks
/// have one: `www.a_` is none for its `_`, and `www.a\_` would be. `None` where they need no such care.
pub fn false_address_mark(text: &str, at: usize) -> Option<usize> {
    let Opening { mark, domain } = opening_at(text, at)?;
    let Some(host) = host_of(domain) else {
        return Some(mark);
    };
    let is_letter = |character: Option<char>| character.is_some_and(char::is_alphanumeric);
    let is_marked = || {
        host.match_indices('_').any(|(at, _)| {
            !is_letter(host.get(..at).and_then(|text| text.chars().next_back()))
                || !is_letter(host.get(at + 1..).and_then(|text| text.chars().next()))
        })
    };
    (is_refused(host) && is_marked()).then_some(mark)
}

/// The start of an address: where the punctuation that makes it one stands, and what follows it.
struct Opening<'text> {
    mark: usize,
    domain: &'text str,
}

fn opening_at(text: &str, at: usize) -> Option<Opening<'_>> {
    let before = text.get(..at)?.chars().next_back();
    let rest = text.get(at..)?;
    if starts_with_word(rest, "www.") {
        let stands_alone = before.is_none_or(|before| {
            before.is_whitespace() || matches!(before, '(' | '*' | '_' | '[' | ']' | '~')
        });
        return stands_alone.then_some(Opening {
            mark: at + "www".len(),
            domain: rest,
        });
    }
    let scheme = ["https://", "http://"]
        .into_iter()
        .find(|scheme| starts_with_word(rest, scheme))?;
    let domain = rest.get(scheme.len()..)?;
    let is_inside_a_word = before.is_some_and(|before| before.is_ascii_alphabetic());
    (!is_inside_a_word && domain.starts_with(char::is_alphanumeric)).then_some(Opening {
        mark: at + scheme.len() - "://".len(),
        domain,
    })
}

/// The host `domain` begins with, or `None` for one too long to be any.
fn host_of(domain: &str) -> Option<&str> {
    let mut ahead = domain.char_indices();
    let end = ahead.by_ref().take(HOST_MAX).find(|(_, character)| {
        !character.is_alphanumeric() && !matches!(character, '-' | '.' | '_')
    });
    match end {
        Some((end, _)) => domain.get(..end),
        None => ahead.next().is_none().then_some(domain),
    }
}

fn is_refused(host: &str) -> bool {
    host.rsplit('.').take(2).any(|part| part.contains('_'))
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
            (&format!("www.{}", "a".repeat(252)), 0, None),
        ] {
            let found = bare_address_end(text, at).and_then(|end| text.get(at..end));
            assert_eq!(found, address, "{text}");
        }
    }
}
