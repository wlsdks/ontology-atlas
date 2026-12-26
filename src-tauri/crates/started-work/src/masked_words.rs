//! A person's words with what may be a secret masked, for the line that is kept of a work and for its
//! branch and folder. In doubt words go: a secret shown stays shown.

use icu_properties::props::{DefaultIgnorableCodePoint, GeneralCategory};
use icu_properties::{CodePointMapData, CodePointSetData};
use secret_text::{MASK, begins_as_token, mask_secrets};

/// What a person calls a secret, in lower case.
const LABELS: [&str; 30] = [
    "password",
    "passwd",
    "passphrase",
    "pwd",
    "token",
    "secret",
    "api key",
    "api-key",
    "api_key",
    "apikey",
    "비밀번호",
    "비번",
    "암호",
    "패스워드",
    "토큰",
    "시크릿",
    "api 키",
    "パスワード",
    "暗証番号",
    "トークン",
    "シークレット",
    "apiキー",
    "密码",
    "密碼",
    "口令",
    "令牌",
    "密钥",
    "密鑰",
    "api密钥",
    "秘密鍵",
];
/// "is", written onto the label.
const GLUED_IS: [&str; 7] = ["는", "은", "は", "是", "为", "為", "が"];
/// So long a run of letters with digits is no word.
const LONGEST_MIXED_WORD: usize = 15;

/// `text` in one spelling, with [`MASK`] for each secret and for what looks like one. Once a mask may
/// have left the end of its secret behind, a space or a line further, nothing after it stays.
pub(crate) fn without_secrets(text: &str) -> String {
    let text = mask_secrets(&visible(&confined_files::composed_name(text)));
    let mut kept = String::with_capacity(text.len());
    let mut rest = text.as_str();
    let mut before = ' ';
    while let Some(next) = rest.chars().next() {
        let Some((from, to)) = secret_at(rest, before) else {
            kept.push(next);
            rest = rest.get(next.len_utf8()..).unwrap_or_default();
            before = next;
            continue;
        };
        kept.push_str(rest.get(..from).unwrap_or_default());
        kept.push_str(MASK);
        rest = rest.get(to..).unwrap_or_default();
        before = ' ';
        let mut after = rest.chars().skip_while(|next| !next.is_alphanumeric());
        if after.next().is_some_and(|next| next.is_ascii()) {
            break;
        }
    }
    kept
}

/// [`mask_secrets`] over several lines, which stay lines: what `without_secrets` is then asked of each.
/// A private key goes whole, and where its end is missing all that follows it.
pub(crate) fn lines_without_secrets(text: &str) -> String {
    const BEGINS: &str = "-----BEGIN ";
    const ENDS: &str = "-----END ";
    const KEY: &str = "PRIVATE KEY-----";
    let mut kept = String::with_capacity(text.len());
    let mut rest = text;
    while let Some((before, key)) = rest.split_once(BEGINS) {
        kept.push_str(before);
        let is_private = key.lines().next().is_some_and(|line| line.contains(KEY));
        if !is_private {
            kept.push_str(BEGINS);
            rest = key;
            continue;
        }
        kept.push_str(MASK);
        let behind = key
            .split_once(ENDS)
            .and_then(|(_, end)| end.split_once(KEY));
        rest = behind.map_or("", |(_, rest)| rest);
    }
    kept.push_str(rest);
    mask_secrets(&kept)
}

/// Without what no person sees, which would part a token from its shape.
fn visible(text: &str) -> String {
    let ignorable = CodePointSetData::new::<DefaultIgnorableCodePoint>();
    let category = CodePointMapData::<GeneralCategory>::new();
    text.chars()
        .filter(|one| {
            let is_unseen = one.is_control()
                || ignorable.contains(*one)
                || category.get(*one) == GeneralCategory::Format;
            one.is_whitespace() || !is_unseen
        })
        .collect()
}

/// Where the secret begins and ends that `text` starts with, or that a label at its start names.
fn secret_at(text: &str, before: char) -> Option<(usize, usize)> {
    if text.starts_with(MASK) {
        return Some((0, MASK.len()));
    }
    if let Some(span) = labelled(text).or_else(|| with_a_login(text)) {
        return Some(span);
    }
    let begins_a_word = !before.is_ascii_alphanumeric();
    (begins_a_word && (begins_as_token(text) || is_no_word(text))).then(|| (0, word_end(text, 0)))
}

fn word_end(text: &str, from: usize) -> usize {
    let word = text.get(from..).unwrap_or_default();
    word.find(char::is_whitespace)
        .map_or(text.len(), |length| from + length)
}

fn is_no_word(text: &str) -> bool {
    let run = || text.bytes().take_while(u8::is_ascii_alphanumeric);
    run().count() > LONGEST_MIXED_WORD
        && run().any(|byte| byte.is_ascii_digit())
        && run().any(|byte| byte.is_ascii_alphabetic())
}

/// What a label is given: after `:` or `=` whatever stands there; after a space or "is" only what looks
/// like a secret, as people write more about tokens and passwords than they paste.
fn labelled(text: &str) -> Option<(usize, usize)> {
    const IS: &str = "is";
    let label = LABELS.iter().find_map(|label| {
        let said = text.get(..label.len())?;
        said.eq_ignore_ascii_case(label).then_some(label.len())
    })?;
    let after = text.get(label..)?;
    let glued = GLUED_IS.iter().find_map(|word| after.strip_prefix(word));
    if glued.is_none() && !after.starts_with(is_joint) {
        return None;
    }
    let mut value = past_joints(glued.unwrap_or(after));
    if let Some(told) = value
        .get(..IS.len())
        .filter(|word| word.eq_ignore_ascii_case(IS))
        .and_then(|word| value.get(word.len()..))
        .filter(|told| told.starts_with(is_joint))
    {
        value = past_joints(told);
    }
    if value.is_empty() || value.starts_with(MASK) {
        return None;
    }
    let from = text.len() - value.len();
    let is_given = text.get(label..from)?.contains([':', '=', '：', '＝']);
    let to = word_end(text, from);
    (is_given || looks_like_a_secret(text.get(from..to)?)).then_some((from, to))
}

fn is_joint(next: char) -> bool {
    next.is_whitespace() || ":=：＝\"'`([{<「『“‘".contains(next)
}

/// From the next word on that has a letter or a digit, or a mask.
fn past_joints(text: &str) -> &str {
    let mut rest = text.trim_start_matches(is_joint);
    loop {
        let end = word_end(rest, 0);
        let word = rest.get(..end).unwrap_or_default();
        if word.is_empty() || word.contains(char::is_alphanumeric) || word.starts_with(MASK) {
            return rest;
        }
        rest = rest
            .get(end..)
            .unwrap_or_default()
            .trim_start_matches(is_joint);
    }
}

/// A digit, a symbol that no word has, or a capital after its first letter beside small ones.
fn looks_like_a_secret(word: &str) -> bool {
    let word = word
        .split(|next: char| !next.is_ascii() && !next.is_alphanumeric())
        .next()
        .unwrap_or_default();
    // Closing marks, and the particle after a word in Latin letters.
    let word = if word.starts_with(|next: char| next.is_ascii()) {
        word.trim_end_matches(|next: char| !next.is_ascii_alphanumeric())
    } else {
        word.trim_end_matches(|next: char| !next.is_alphanumeric())
    };
    let mut before = None;
    let has_a_symbol = word.chars().any(|next| {
        let is_in_a_word = match before.replace(next) {
            Some(before) => "-'.,/".contains(next) || (next == '(' && !before.is_ascii()),
            None => false,
        };
        next.is_ascii_punctuation() && !is_in_a_word
    });
    let is_mixed = |part: &str| {
        part.chars().skip(1).any(char::is_uppercase) && part.contains(char::is_lowercase)
    };
    has_a_symbol
        || word.contains(char::is_numeric)
        || word
            .split(|next: char| next.is_ascii_punctuation())
            .any(is_mixed)
}

/// What stands before the `@` of an address, or may stand there: a password can hold a `/`, and the
/// rest of it may be the next word.
fn with_a_login(text: &str) -> Option<(usize, usize)> {
    const AFTER_SCHEME: &str = "://";
    let address = text.strip_prefix(AFTER_SCHEME)?;
    let mut words = address.splitn(3, char::is_whitespace);
    let (own, next) = (words.next()?, words.next().unwrap_or_default());
    let host = own.split(['/', '?', '#']).next().unwrap_or_default();
    let port = host.split_once(':').map_or("", |(_, port)| port);
    let is_doubtful =
        own.contains('@') || next.contains('@') || !port.bytes().all(|byte| byte.is_ascii_digit());
    (is_doubtful && !own.is_empty()).then(|| (AFTER_SCHEME.len(), AFTER_SCHEME.len() + own.len()))
}

#[cfg(test)]
mod tests;
