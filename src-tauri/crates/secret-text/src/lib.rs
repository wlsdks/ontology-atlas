//! What a command, a target or prose hides: secrets by the name, the option or the shape that gives
//! them away. Read from the text alone, which may be a shell line, a script or a sentence.

use std::iter;

mod file_line;

pub use file_line::{patch_without_secrets, without_secrets};

/// What a secret-named value is shown as.
pub const MASK: &str = "••••";

/// Whether a variable, flag, header or key of this name holds a secret: `*_TOKEN`, `*_KEY`,
/// `*SECRET*`, `*PASSWORD*`, `Authorization`, a cookie and the like. Case and `-`/`_` do not
/// matter. Masking a value that was no secret costs a word; missing one would show it.
pub fn is_secret_name(name: &str) -> bool {
    let name: String = name
        .chars()
        .map(|c| {
            if c == '-' {
                '_'
            } else {
                c.to_ascii_uppercase()
            }
        })
        .collect();
    let name = name.trim_matches('_');
    [
        "SECRET",
        "PASSWORD",
        "PASSWD",
        "PASSPHRASE",
        "CREDENTIAL",
        "PRIVATE_KEY",
    ]
    .iter()
    .any(|part| name.contains(part))
        || ["TOKEN", "_KEY", "APIKEY", "_PAT", "_AUTH", "_PASS", "_PWD"]
            .iter()
            .any(|end| name.ends_with(end))
        || matches!(
            name,
            "AUTHORIZATION" | "PROXY_AUTHORIZATION" | "COOKIE" | "SET_COOKIE" | "AUTH" | "PASS"
        )
}

/// Whether a variable or a header an MCP server is given under this name holds a secret, by the words
/// of the name. A name whose last word says that it is about a secret (`TOKEN_FILE`) holds none.
pub fn is_secret_variable(name: &str) -> bool {
    has_secret_word(&words_of(name))
}

/// The same of a value too: `AUTH=none` and `MAX_TOKENS=4096` hold no secret.
pub fn is_secret_value(name: &str, value: &str) -> bool {
    const PLAIN: [&str; 12] = [
        "0", "1", "true", "false", "on", "off", "yes", "no", "none", "null", "enabled", "disabled",
    ];
    if PLAIN.iter().any(|word| word.eq_ignore_ascii_case(value)) {
        return false;
    }
    let words = words_of(name);
    let may_count = words.last().is_some_and(|word| word == "TOKENS");
    has_secret_word(&words) || (may_count && !is_plain_number(value))
}

/// `apiKey_2` is `API`, `KEY`.
fn words_of(name: &str) -> Vec<String> {
    let mut words = vec![String::new()];
    let mut before = ' ';
    for letter in name.chars() {
        let begins = letter.is_ascii_uppercase() && before.is_ascii_lowercase();
        if begins || !letter.is_ascii_alphanumeric() {
            words.push(String::new());
        }
        if let (true, Some(word)) = (letter.is_ascii_alphanumeric(), words.last_mut()) {
            word.push(letter.to_ascii_uppercase());
        }
        before = letter;
    }
    let without_number = |word: String| {
        word.trim_end_matches(|c: char| c.is_ascii_digit())
            .to_owned()
    };
    words
        .into_iter()
        .map(without_number)
        .filter(|word| !word.is_empty())
        .collect()
}

fn has_secret_word(words: &[String]) -> bool {
    /// Also at the end of a longer word: `GITHUBTOKEN`.
    const ENDINGS: [&str; 14] = [
        "TOKEN",
        "SECRET",
        "SECRETS",
        "PASSWORD",
        "PASSWORDS",
        "PASSWD",
        "PASSPHRASE",
        "CREDENTIAL",
        "CREDENTIALS",
        "APIKEY",
        "APIKEYS",
        "SECRETKEY",
        "PRIVATEKEY",
        "ACCESSKEY",
    ];
    const ANYWHERE: [&str; 5] = ["KEY", "BEARER", "AUTHORIZATION", "COOKIE", "COOKIES"];
    const LAST: [&str; 3] = ["AUTH", "PASS", "KEYS"];
    /// Too short to say it alone: `PWD` is the folder a program runs in.
    const LAST_OF_MORE: [&str; 2] = ["PAT", "PWD"];
    const ABOUT: [&str; 20] = [
        "FILE",
        "PATH",
        "DIR",
        "NAME",
        "TYPE",
        "URL",
        "URI",
        "HOST",
        "PORT",
        "ENDPOINT",
        "ISSUER",
        "LIMIT",
        "COUNT",
        "SIZE",
        "LENGTH",
        "TTL",
        "TIMEOUT",
        "EXPIRY",
        "ALGORITHM",
        "PREFIX",
    ];
    let Some((last, others)) = words.split_last() else {
        return false;
    };
    let (is, ends) = (
        |list: &[&str], word: &String| list.contains(&word.as_str()),
        |word: &String| ENDINGS.iter().any(|end| word.ends_with(end)),
    );
    !is(&ABOUT, last)
        && (words.iter().any(|word| ends(word) || is(&ANYWHERE, word))
            || is(&LAST, last)
            || (!others.is_empty() && is(&LAST_OF_MORE, last)))
}

/// The names whose value Atlas never took from a vault's file, some of them no secret's.
pub fn names_a_credential(name: &str) -> bool {
    const PARTS: [&str; 11] = [
        "token",
        "secret",
        "password",
        "passwd",
        "credential",
        "apikey",
        "api-key",
        "authorization",
        "bearer",
        "_key",
        "key_",
    ];
    let name = name.to_ascii_lowercase();
    let is_in_word =
        |byte: Option<&u8>| byte.is_some_and(|byte| byte.is_ascii_alphanumeric() || *byte == b'_');
    name.ends_with("key")
        || PARTS.iter().any(|part| name.contains(part))
        || name.match_indices("key").any(|(at, key)| {
            let (before, rest) = name.as_bytes().split_at(at);
            !is_in_word(before.last()) && !is_in_word(rest.get(key.len()))
        })
}

/// Whether the text shows a secret: a token by its shape, a password in an address, or the value of a
/// name or an option that says it is one.
pub fn holds_secret(text: &str) -> bool {
    mask_secrets(text) != text
}

/// `API_TOKENS` holds secrets and `max_tokens` a count, so its value decides.
fn may_count_tokens(name: &str) -> bool {
    let name = name.to_ascii_uppercase().replace('-', "_");
    name.trim_end_matches('_').ends_with("_TOKENS")
}

/// `4096`, `200_000`, `200,000`, `32k`.
fn is_plain_number(value: &str) -> bool {
    let digits = value.strip_suffix(['k', 'K', 'm', 'M']).unwrap_or(value);
    digits.starts_with(|c: char| c.is_ascii_digit())
        && digits
            .bytes()
            .all(|byte| byte.is_ascii_digit() || matches!(byte, b'_' | b','))
}

/// Names whose value runs to the end of its quote or line, spaces included (`Bearer x`).
fn is_header_name(name: &str) -> bool {
    let upper = name.to_ascii_uppercase().replace('-', "_");
    matches!(
        upper.as_str(),
        "AUTHORIZATION" | "PROXY_AUTHORIZATION" | "COOKIE" | "SET_COOKIE"
    )
}

/// Prefixes of tokens that are secrets by their shape alone, whatever names them.
const TOKEN_PREFIXES: &[&str] = &[
    "github_pat_",
    "ghp_",
    "gho_",
    "ghu_",
    "ghs_",
    "ghr_",
    "glpat-",
    "xoxb-",
    "xoxp-",
    "xoxa-",
    "sk_live_",
    "sk_test_",
    "sk-",
    "npm_",
    "ntn_",
    "lin_api_",
    "secret_",
    "AKIA",
    "AIza",
];
/// How a JSON Web Token begins, and any other JSON object in base64.
const JSON_TOKEN_START: &str = "eyJ";
/// A token shape needs at least this many characters after its prefix.
const TOKEN_MIN_TAIL: usize = 16;

/// Whether `text` begins as a token does, however little of it follows: a line break or a space may have
/// cut it. `secret_rotation` and `sk-learn` are names.
pub fn begins_as_token(text: &str) -> bool {
    let begins = TOKEN_PREFIXES.iter().chain([&JSON_TOKEN_START]);
    begins
        .filter_map(|prefix| text.strip_prefix(prefix))
        .any(|tail| {
            let own = tail.bytes().take_while(|byte| is_name_byte(*byte));
            own.into_iter()
                .any(|byte| byte.is_ascii_digit() || byte.is_ascii_uppercase())
        })
}

/// The byte at `index`, or NUL past the end: no rule here matches NUL.
pub fn byte_at(bytes: &[u8], index: usize) -> u8 {
    bytes.get(index).copied().unwrap_or(0)
}

pub fn is_name_byte(byte: u8) -> bool {
    byte.is_ascii_alphanumeric() || byte == b'_' || byte == b'-'
}

/// Characters that end an unquoted value.
fn ends_value(byte: u8) -> bool {
    byte.is_ascii_whitespace()
        || matches!(
            byte,
            b'"' | b'\'' | b';' | b'&' | b'|' | b')' | b'(' | b',' | b'}' | b']' | b'<' | b'>'
        )
}

/// The text with every secret-named value, URL password and token-shaped word replaced by
/// `MASK`: `NAME=value`, `NAME: value`, `"name": "value"`, `--name value`, `--name=value`,
/// `Authorization: Bearer …` to its quote or line end, `scheme://user:password@`, `eyJ…`, and
/// what `SECRET_OPTIONS` lists. O(length) but for an `@` looked for within `PASSWORD_MAX_BYTES`.
pub fn mask_secrets(text: &str) -> String {
    mask(text, Named::Masked)
}

/// What becomes of a value that only its name or its option calls secret.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Named {
    Masked,
    Left,
}

fn mask(text: &str, named: Named) -> String {
    let bytes = text.as_bytes();
    let mut out = String::with_capacity(text.len());
    let mut copied = 0;
    let mut index = 0;
    let mut quotes = Quotes::default();
    let mut programs = Programs::default();
    // A value to mask further on: the user's name in front of it may be a token.
    let mut ahead: Option<Span> = None;
    while index < bytes.len() {
        let mut end = index + 1;
        let span = if ahead.as_ref().is_some_and(|ahead| ahead.from <= index) {
            ahead.take()
        } else if starts_word(bytes, index) {
            end = name_end(bytes, index);
            let name = &text[index..end];
            let token = token_shaped(bytes, index, name);
            if let Some(ahead) = &ahead {
                token.map(|token| token.before(ahead))
            } else {
                programs.note(name);
                let is_a_token = token.as_ref().is_some_and(|token| token.from == index);
                let value = if named == Named::Masked && !is_a_token {
                    option_value(bytes, index, name, &programs, &mut quotes)
                        .or_else(|| named_value(text, end, name, &mut quotes))
                } else {
                    None
                };
                match (token, value) {
                    // `-uTOKEN:password` holds both.
                    (Some(token), Some(value)) if token.to <= value.from => {
                        ahead = Some(value);
                        Some(token)
                    }
                    (token, value) => value.or(token),
                }
            }
        } else if ahead.is_none() && bytes.get(index..).unwrap_or_default().starts_with(b"://") {
            url_password(bytes, index + 3, &mut quotes).filter(|span| {
                let password = text.get(span.from..span.to).unwrap_or_default();
                named == Named::Masked || !file_line::is_filled_in(password)
            })
        } else {
            None
        };
        match span {
            Some(span) if span.from > end => {
                ahead = Some(span);
                index = end;
            }
            Some(Span { from, to, joint }) => {
                out.push_str(&text[copied..from]);
                out.push_str(MASK);
                out.push_str(&joint);
                copied = to;
                index = to;
            }
            None => index = end,
        }
    }
    out.push_str(&text[copied..]);
    out
}

fn starts_word(bytes: &[u8], at: usize) -> bool {
    is_name_byte(byte_at(bytes, at)) && (at == 0 || !is_name_byte(byte_at(bytes, at - 1)))
}

fn name_end(bytes: &[u8], from: usize) -> usize {
    let name = bytes.iter().skip(from);
    from + name.take_while(|byte| is_name_byte(**byte)).count()
}

/// What is masked, and the quotes put back so the rest of the text still reads as it did.
struct Span {
    from: usize,
    to: usize,
    joint: String,
}

impl Span {
    fn before(self, ahead: &Self) -> Self {
        Self {
            to: self.to.min(ahead.from),
            ..self
        }
    }
}

/// The part of a word that is a secret by its shape alone: all of it, what follows an option's letter
/// (`-uTOKEN`) or an escaped character (`%3ATOKEN`), or a JSON Web Token anywhere.
fn token_shaped(bytes: &[u8], at: usize, word: &str) -> Option<Span> {
    let after_options = SECRET_OPTIONS
        .iter()
        .filter_map(|option| option.end_in(word));
    let begins = iter::once(0)
        .chain(escape_end(bytes, at))
        .chain(after_options)
        .find(|from| word.get(*from..).is_some_and(is_prefixed_token));
    let (from, to) = if let Some(from) = begins {
        let word_end = at + word.len();
        let json_end = word
            .find(JSON_TOKEN_START)
            .map(|json| json_token_end(bytes, at + json));
        (at + from, json_end.unwrap_or(word_end).max(word_end))
    } else {
        let from = at + word.find(JSON_TOKEN_START)?;
        let to = json_token_end(bytes, from);
        if to - from < JSON_TOKEN_START.len() + TOKEN_MIN_TAIL {
            return None;
        }
        (from, to)
    };
    Some(Span {
        from,
        to,
        joint: String::new(),
    })
}

/// How much of the word at `at` belongs to an escaped character it stands in: `3A` of `%3A`, `n` of `\n`.
fn escape_end(bytes: &[u8], at: usize) -> Option<usize> {
    let word = bytes.get(at..)?;
    match (
        at.checked_sub(1).map(|before| byte_at(bytes, before))?,
        word,
    ) {
        (b'%', [high, low, ..]) if high.is_ascii_hexdigit() && low.is_ascii_hexdigit() => Some(2),
        (b'\\', [b'n' | b'r' | b't', ..]) => Some(1),
        _ => None,
    }
}

fn is_prefixed_token(word: &str) -> bool {
    TOKEN_PREFIXES
        .iter()
        .find_map(|prefix| Some((*prefix, word.strip_prefix(prefix)?)))
        .is_some_and(|(prefix, tail)| {
            // `secret_rotation_handler` is a name.
            let may_be_a_name = matches!(prefix, "secret_" | "npm_");
            tail.len() >= TOKEN_MIN_TAIL && !(may_be_a_name && tail.contains(['_', '-']))
        })
}

/// A quote as it is written: a double one within double quotes has a backslash.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Quote {
    Single,
    Double,
    Escaped,
}

impl Quote {
    fn at(bytes: &[u8], at: usize, around: Option<Self>) -> Option<Self> {
        match byte_at(bytes, at) {
            b'\'' => Some(Self::Single),
            b'"' => Some(Self::Double),
            b'\\' if around == Some(Self::Double) && byte_at(bytes, at + 1) == b'"' => {
                Some(Self::Escaped)
            }
            _ => None,
        }
    }

    fn text(self) -> &'static str {
        match self {
            Self::Single => "'",
            Self::Double => "\"",
            Self::Escaped => "\\\"",
        }
    }
}

/// The quote the text stands in, followed as it is read. An apostrophe in prose counts as one, so
/// `walk_word` believes it only where a quote can close.
#[derive(Default)]
struct Quotes {
    at: usize,
    open: Option<Quote>,
}

impl Quotes {
    /// The quote open around `to`, which is never before an earlier one.
    fn around(&mut self, bytes: &[u8], to: usize) -> Option<Quote> {
        while self.at < to {
            let quote = Quote::at(bytes, self.at, None);
            if quote.is_some() && (self.open.is_none() || self.open == quote) {
                self.open = if self.open.is_none() { quote } else { None };
            } else if byte_at(bytes, self.at) == b'\\' && self.open != Some(Quote::Single) {
                self.at += 1;
            }
            self.at += 1;
        }
        self.open
    }
}

fn ends_word(byte: u8) -> bool {
    byte.is_ascii_whitespace() || matches!(byte, b';' | b'&' | b'|' | b'(' | b')' | b'<' | b'>')
}

/// What may follow a quote that closes; a NUL is the text's end.
fn follows_quoted(byte: u8) -> bool {
    ends_word(byte) || matches!(byte, 0 | b',' | b'}' | b']' | b':' | b'.' | b'`' | b'\\')
}

/// One shell word from `start`, adjoining quoted parts and `$(…)` included, in a text whose quote
/// `around` is open: where it ends, or `until` when that comes first, and the word's own quote
/// open there. A quote that never closes ends with its line. In doubt the word goes on: a mask too
/// long costs a word, one too short shows a secret.
fn walk_word(
    bytes: &[u8],
    start: usize,
    around: Option<Quote>,
    until: usize,
) -> (usize, Option<Quote>) {
    let mut open: Option<(Quote, usize)> = None;
    let mut at = start;
    while at < until {
        if let Some(quote) = Quote::at(bytes, at, around) {
            let after = at + quote.text().len();
            match open {
                Some((held, _)) if held == quote => open = None,
                Some(_) => {}
                None if around == Some(quote) && follows_quoted(byte_at(bytes, after)) => {
                    return (at, None);
                }
                None => open = Some((quote, at)),
            }
            at = after;
            continue;
        }
        let in_single = open.is_some_and(|(quote, _)| quote == Quote::Single);
        match byte_at(bytes, at) {
            b'\\' if !in_single => at += 2,
            b'$' if !in_single && byte_at(bytes, at + 1) == b'(' => {
                at = substitution_end(bytes, at + 1);
            }
            b'`' if open.is_none() && follows_quoted(byte_at(bytes, at + 1)) => return (at, None),
            byte if open.is_none() && ends_word(byte) => return (at, None),
            _ => at += 1,
        }
    }
    match open {
        Some((quote, opened)) if until >= bytes.len() => {
            let line = bytes.get(opened..).unwrap_or_default();
            let length = line.iter().position(|byte| *byte == b'\n');
            (
                length.map_or(bytes.len(), |length| opened + length),
                Some(quote),
            )
        }
        _ => (at.min(until), open.map(|(quote, _)| quote)),
    }
}

/// How far into a word the `:` or `=` after a name is looked for.
const NAME_MAX_BYTES: usize = 256;
/// How far after that the `@` is, past a password as long as a registry's token.
const PASSWORD_MAX_BYTES: usize = 4096;

fn find_within(bytes: &[u8], from: usize, max: usize, wanted: u8) -> Option<usize> {
    let mut near = bytes.get(from..).unwrap_or_default().iter().take(max);
    Some(from + near.position(|byte| *byte == wanted)?)
}

/// The part of an option's value that is secret.
#[derive(Clone, Copy)]
enum Part {
    Whole,
    /// `name:password`.
    AfterColon,
    /// `name:password@host`.
    BeforeHost,
    /// A cookie when it holds `=`, else the name of a file of them.
    Cookie,
}

/// The secret part of the word at `start`.
fn secret_part(bytes: &[u8], start: usize, around: Option<Quote>, part: Part) -> Option<Span> {
    let bytes = match part {
        // No further than its `@` may be, or a line of many addresses is read to its end for each.
        Part::BeforeHost => bytes
            .get(..start + NAME_MAX_BYTES + PASSWORD_MAX_BYTES)
            .unwrap_or(bytes),
        Part::Whole | Part::AfterColon | Part::Cookie => bytes,
    };
    let from = match part {
        Part::Whole | Part::Cookie => {
            start + Quote::at(bytes, start, around).map_or(0, |quote| quote.text().len())
        }
        Part::AfterColon | Part::BeforeHost => find_within(bytes, start, NAME_MAX_BYTES, b':')? + 1,
    };
    match part {
        Part::Cookie => {
            find_within(bytes, start, NAME_MAX_BYTES, b'=')?;
        }
        // An address with a scheme is `url_password`'s.
        Part::BeforeHost => {
            find_within(bytes, from, PASSWORD_MAX_BYTES, b'@')
                .filter(|_| byte_at(bytes, from) != b'/')?;
        }
        Part::Whole | Part::AfterColon => {}
    }
    let (mut end, _) = walk_word(bytes, start, around, bytes.len());
    // A quoted address may hold a `;` or `&`; its `@` says how far the password goes.
    while matches!(part, Part::BeforeHost)
        && around.is_some()
        && matches!(
            byte_at(bytes, end),
            b';' | b'&' | b'|' | b'(' | b')' | b'<' | b'>'
        )
    {
        end = walk_word(bytes, end + 1, around, bytes.len()).0;
    }
    let word = bytes.get(from..end)?;
    let to = match part {
        Part::BeforeHost => from + word.iter().rposition(|byte| *byte == b'@')?,
        Part::Cookie if !word.contains(&b'=') => return None,
        Part::Whole | Part::AfterColon | Part::Cookie => end,
    };
    let (_, at_from) = walk_word(bytes, start, around, from);
    let (_, at_to) = walk_word(bytes, start, around, to);
    // `"$NAME:x"` keeps its closing quote and `"$NAME":x` has none to keep.
    let joint = if at_from == at_to {
        String::new()
    } else {
        [at_from, at_to]
            .iter()
            .flatten()
            .map(|quote| quote.text())
            .collect()
    };
    (from < to).then_some(Span { from, to, joint })
}

/// The word `login` counts only after one of these.
const HAS_LOGIN: &[&str] = &["docker", "podman"];
const LOGIN: &str = "login";
const MYSQL: &[&str] = &[
    "mysql",
    "mysqldump",
    "mysqladmin",
    "mariadb",
    "mariadb-dump",
];

/// An option whose value is a secret or holds one, though its name does not say so.
struct SecretOption {
    /// The programs it is known from, seen earlier in the text; none: known by its own name.
    programs: &'static [&'static str],
    name: &'static str,
    part: Part,
    /// Only a value in the same word is one: `mysql -p db` asks for a password and opens `db`.
    joined: bool,
}

const fn secret_option(
    programs: &'static [&'static str],
    name: &'static str,
    part: Part,
) -> SecretOption {
    SecretOption {
        programs,
        name,
        part,
        joined: false,
    }
}

const SECRET_OPTIONS: &[SecretOption] = &[
    secret_option(&[], "--user", Part::AfterColon),
    secret_option(&[], "--proxy-user", Part::AfterColon),
    secret_option(&[], "--proxy", Part::BeforeHost),
    secret_option(&[], "--preproxy", Part::BeforeHost),
    secret_option(&[], "--oauth2-bearer", Part::Whole),
    secret_option(&["curl"], "-u", Part::AfterColon),
    secret_option(&["curl"], "-U", Part::AfterColon),
    secret_option(&["curl"], "-x", Part::BeforeHost),
    secret_option(&["curl"], "-b", Part::Cookie),
    secret_option(&["sshpass", LOGIN], "-p", Part::Whole),
    SecretOption {
        joined: true,
        ..secret_option(MYSQL, "-p", Part::Whole)
    },
];

/// Options without a value that may stand before a letter above in one word, as in `-sSu`: curl's,
/// which hold the other programs' too.
const FLAGS: &[u8] = b"0123456#BGIJLNOSZafgijklnpqsv";

/// The names seen so far that `SECRET_OPTIONS` knows options from. One stays for the rest of the
/// text: a `|` or `;` may stand inside a quoted argument.
#[derive(Default)]
struct Programs<'a>(Vec<&'a str>);

impl<'a> Programs<'a> {
    fn note(&mut self, name: &'a str) {
        if HAS_LOGIN.contains(&name) {
            self.0.retain(|seen| *seen != LOGIN);
        } else if name == LOGIN {
            if !self.0.iter().any(|seen| HAS_LOGIN.contains(seen)) {
                return;
            }
        } else if !SECRET_OPTIONS
            .iter()
            .any(|option| option.programs.contains(&name))
        {
            return;
        }
        if !self.0.contains(&name) {
            self.0.push(name);
        }
    }

    fn have(&self, option: &SecretOption) -> bool {
        option.programs.is_empty() || option.programs.iter().any(|name| self.0.contains(name))
    }
}

/// The secret an option of the table holds, when `word` at `at` is one: in the same word, behind
/// other flags, after `=`, or in the next word of a shell line or of a script's list of arguments.
fn option_value(
    bytes: &[u8],
    at: usize,
    word: &str,
    programs: &Programs,
    quotes: &mut Quotes,
) -> Option<Span> {
    let (option, name_end) = SECRET_OPTIONS
        .iter()
        .filter(|option| programs.have(option))
        .find_map(|option| Some((option, option.end_in(word)?)))?;
    if name_end < word.len() {
        let around = quotes.around(bytes, at + name_end);
        return secret_part(bytes, at + name_end, around, option.part);
    }
    let next = NextValue::after(bytes, at + name_end, quotes);
    if option.joined && next.apart {
        return None;
    }
    next.secret(bytes, option.part)
}

/// The value that follows an option, in its word or the next.
struct NextValue {
    start: usize,
    /// It lies before this: the text's end, or its own quote's in a list.
    end: usize,
    around: Option<Quote>,
    /// Something stands between the two.
    apart: bool,
}

impl NextValue {
    /// In a script's list of arguments, where the option's own quote closes at `at`, the value is
    /// what the next quotes hold and no more.
    fn after(bytes: &[u8], at: usize, quotes: &mut Quotes) -> Self {
        let around = quotes.around(bytes, at);
        let own_quote = around.is_some()
            && Quote::at(bytes, at, None) == around
            && follows_quoted(byte_at(bytes, at + 1));
        let mut start = at + usize::from(own_quote);
        loop {
            match byte_at(bytes, start) {
                b' ' | b'\t' | b'=' | b',' => start += 1,
                b'\\' if byte_at(bytes, start + 1) == b'\n' => start += 2,
                _ => break,
            }
        }
        let apart = start > at;
        let mut end = bytes.len();
        if own_quote && is_quote(byte_at(bytes, start)) {
            let quote = byte_at(bytes, start);
            let mut at = start + 1;
            while at < bytes.len() && byte_at(bytes, at) != quote {
                at += if byte_at(bytes, at) == b'\\' { 2 } else { 1 };
            }
            end = end.min(at + 1);
        }
        let around = quotes.around(bytes, start);
        Self {
            start,
            end,
            around,
            apart,
        }
    }

    fn secret(&self, bytes: &[u8], part: Part) -> Option<Span> {
        secret_part(bytes.get(..self.end)?, self.start, self.around, part)
    }
}

impl SecretOption {
    /// Where this option ends in `word`, if `word` gives it.
    fn end_in(&self, word: &str) -> Option<usize> {
        if self.name.starts_with("--") {
            return (word == self.name).then_some(word.len());
        }
        let letter = self.name.strip_prefix('-')?;
        let letters = word.strip_prefix('-')?;
        let before = letters.find(letter)?;
        letters
            .bytes()
            .take(before)
            .all(|flag| FLAGS.contains(&flag))
            .then_some(1 + before + letter.len())
    }
}

/// After `://`: the password in `user:password@`.
fn url_password(bytes: &[u8], from: usize, quotes: &mut Quotes) -> Option<Span> {
    let ends_host = |byte: &u8| matches!(byte, b'/' | b'?' | b'#');
    let colon = find_within(bytes, from, NAME_MAX_BYTES, b':')?;
    let at = find_within(bytes, colon, PASSWORD_MAX_BYTES, b'@')?;
    if bytes.get(from..at)?.iter().any(ends_host) {
        return None;
    }
    let around = quotes.around(bytes, from);
    secret_part(bytes, from, around, Part::BeforeHost)
}

/// The value of a name that says it is a secret.
fn named_value(text: &str, end: usize, name: &str, quotes: &mut Quotes) -> Option<Span> {
    let counts = may_count_tokens(name);
    if !counts && !is_secret_name(name) {
        return None;
    }
    secret_value(text.as_bytes(), end, name, quotes)
        .filter(|span| !counts || !is_plain_number(&text[span.from..span.to]))
}

/// Where a token starting at `from` ends: its base64 parts and the dots between them.
fn json_token_end(bytes: &[u8], from: usize) -> usize {
    let mut end = from;
    while is_name_byte(byte_at(bytes, end))
        || matches!(byte_at(bytes, end), b'.' | b'+' | b'/' | b'=')
    {
        end += 1;
    }
    end
}

/// The value a secret name at `name_end` holds, or `None` when nothing follows it.
fn secret_value(bytes: &[u8], name_end: usize, name: &str, quotes: &mut Quotes) -> Option<Span> {
    let span = |from: usize, to: usize| {
        (from < to).then(|| Span {
            from,
            to,
            joint: String::new(),
        })
    };
    let flag = name.starts_with('-');
    let mut at = name_end;
    // `"api_key": "x"`: a quote closing the name, and `{\"api_key\": \"x\"}` inside a string.
    at += opened_quote(bytes, at).map_or(0, |(length, _)| length);
    // `password = "x"`: a name written as in a program or a settings file.
    if !flag {
        let past_blanks = skip_blanks(bytes, at);
        if matches!(bytes.get(past_blanks), Some(b'=' | b':')) {
            at = past_blanks;
        }
    }
    let separator = bytes.get(at).copied();
    let spaced = matches!(bytes.get(at + 1), Some(b' ' | b'\t'));
    match separator {
        Some(b'=' | b':') => {
            at += 1;
            // `password == "x"`: a comparison names the value too.
            if separator == Some(b'=') && byte_at(bytes, at) == b'=' {
                at += 1;
            }
            at = skip_blanks(bytes, at);
        }
        // `--token value`, `"--token", "value"`
        Some(b' ' | b'\t' | b',') if flag => {
            let next = NextValue::after(bytes, name_end, quotes);
            if byte_at(bytes, next.start) == b'-' {
                return None;
            }
            return next.secret(bytes, Part::Whole);
        }
        _ => return None,
    }
    // In JSON, YAML and prose a `,` ends a value; in a shell word it does not.
    let inner = quoted_value(bytes, at);
    let is_program_text = inner.is_some() && spaced;
    if separator != Some(b':') && !is_header_name(name) && !is_program_text {
        let word = secret_part(bytes, at, quotes.around(bytes, at), Part::Whole)?;
        // `TOKEN=\"a b\"c`: the shell that reads the inner string takes both.
        return match inner {
            Some((start, end)) if start == at + 2 && end > word.to => span(start, end),
            _ => Some(word),
        };
    }
    if let Some((start, end)) = inner {
        return span(start, end);
    }
    let start = at;
    let mut end = start;
    if is_header_name(name) {
        while end < bytes.len() && !matches!(byte_at(bytes, end), b'"' | b'\'' | b'\n' | b'\r') {
            end += 1;
        }
    } else {
        while end < bytes.len() && !ends_value(byte_at(bytes, end)) {
            end += 1;
        }
    }
    span(start, end)
}

/// Where the value between the quotes that open at `at` starts and ends, plain or behind backslashes.
fn quoted_value(bytes: &[u8], at: usize) -> Option<(usize, usize)> {
    let (length, quote) = opened_quote(bytes, at)?;
    let start = at + length;
    let mut end = start;
    while end < bytes.len() && byte_at(bytes, end) != b'\n' {
        if opened_quote(bytes, end) == Some((length, quote)) {
            break;
        }
        end += match byte_at(bytes, end) {
            // `\\\"` inside `\"…\"`: what the inner string escapes, itself escaped.
            b'\\' if length == 2 && bytes.get(end + 1..end + 3) == Some(br"\\") => 4,
            b'\\' => 2,
            _ => 1,
        };
    }
    Some((start, end.min(bytes.len())))
}

/// The quote at `at`, plain or behind a backslash: its length in bytes and its character.
fn opened_quote(bytes: &[u8], at: usize) -> Option<(usize, u8)> {
    let length = if bytes.get(at) == Some(&b'\\') { 2 } else { 1 };
    let quote = *bytes.get(at + length - 1)?;
    is_quote(quote).then_some((length, quote))
}

fn skip_blanks(bytes: &[u8], from: usize) -> usize {
    let blanks = bytes.iter().skip(from);
    from + blanks
        .take_while(|byte| matches!(byte, b' ' | b'\t'))
        .count()
}

fn is_quote(byte: u8) -> bool {
    byte == b'"' || byte == b'\''
}

/// Where a `(…)` opened at `open` closes, past nested parentheses and quotes; the text's end if
/// it never does.
pub fn substitution_end(bytes: &[u8], open: usize) -> usize {
    let mut depth = 0usize;
    let mut at = open;
    while at < bytes.len() {
        match byte_at(bytes, at) {
            b'(' => depth += 1,
            b')' => {
                depth = depth.saturating_sub(1);
                if depth == 0 {
                    return at + 1;
                }
            }
            b'\\' => at += 1,
            quote @ (b'\'' | b'"') => {
                at += 1;
                while at < bytes.len() && byte_at(bytes, at) != quote {
                    if quote == b'"' && byte_at(bytes, at) == b'\\' {
                        at += 1;
                    }
                    at += 1;
                }
            }
            _ => {}
        }
        at += 1;
    }
    bytes.len()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_variables_name_is_judged_by_its_words() {
        for name in [
            "GH_PAT",
            "COOKIE",
            "DB_PASS",
            "KEY_ID",
            "bearer",
            "X-Api-Key",
            "apiKey",
            "accessToken",
            "GITHUBTOKEN",
            "TOKEN_2",
            "API_KEYS",
            "X-Auth",
            "OLD_DB_PWD",
            "AWS_SECRET_ACCESS_KEY",
        ] {
            assert!(is_secret_variable(name), "{name}");
        }
        for name in [
            "PATH",
            "PWD",
            "PAT",
            "NODE_ENV",
            "DATABASE_URL",
            "COMPASS",
            "TOKENIZER",
            "MONKEY",
            "TOKEN_FILE",
            "MAX_TOKENS",
            "KEYBOARD",
            "SECRETARY",
            "AUTH_MODE",
            "KEY_PATH",
            "",
        ] {
            assert!(!is_secret_variable(name), "{name}");
        }
        assert!(!is_secret_name("tokens") && !is_secret_name("key"));
    }

    #[test]
    fn a_plain_word_or_a_count_under_a_secrets_name_is_no_secret() {
        for (name, value) in [
            ("AUTH", "none"),
            ("PASS", "1"),
            ("COOKIE", "Off"),
            ("MAX_TOKENS", "4096"),
        ] {
            assert!(!is_secret_value(name, value), "{name}");
        }
        for (name, value) in [
            ("PASS", "1234"),
            ("MY_TOKENS", "ab,cd"),
            ("AUTH", "nonesuch"),
        ] {
            assert!(is_secret_value(name, value), "{name}");
        }
    }

    #[test]
    fn a_token_is_known_by_its_prefix() {
        for prefix in ["ntn_", "secret_", "lin_api_"] {
            assert!(
                holds_secret(&format!("{prefix}{}", "a1".repeat(12))),
                "{prefix}"
            );
        }
        assert!(!holds_secret("run secret_rotation_handler_task"));
        assert!(!holds_secret("tool -disk-cache-of-the-whole-build"));
        assert!(!holds_secret("the word eyJhbGci starts like a token"));
    }

    #[test]
    fn a_token_after_an_escaped_character_is_hidden() {
        let token = format!("ghp_{}", "aB3".repeat(12));
        for before in [
            "https://me%3A",
            "https://host/?next=%2Fa%3Ftoken%3D",
            r"first\n",
            r"a\t",
        ] {
            let shown = mask_secrets(&format!("echo {before}{token} after"));
            assert_eq!(shown, format!("echo {before}•••• after"));
        }
    }

    #[test]
    fn a_token_that_holds_a_json_token_is_hidden_to_the_end_of_both() {
        let token = "secret_eyJhbGciOiJkaXIiLCJlbmMiOiJB.ZW5jcnlwdGVka2V5.aXZpdg.dGFn";
        for before in ["", "%3D"] {
            let shown = mask_secrets(&format!("say {before}{token} after"));
            assert_eq!(shown, format!("say {before}•••• after"));
        }
    }

    #[test]
    fn a_password_that_is_a_token_is_hidden_once() {
        let token = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIx.c2ln";
        assert_eq!(
            mask_secrets(&format!("mysql -p{token} shop")),
            "mysql -p•••• shop"
        );
    }

    #[test]
    fn a_token_in_the_place_of_a_user_is_hidden_with_the_password() {
        let token = format!("ghp_{}", "a1B2".repeat(9));
        for (address, shown) in [
            (
                format!("https://{token}:x-oauth-basic@host/a.git"),
                "https://••••:••••@host/a.git",
            ),
            (
                format!("https://{token}:@host/a.git"),
                "https://••••:@host/a.git",
            ),
            (
                format!("https://{token}@host/a.git"),
                "https://••••@host/a.git",
            ),
            (
                format!("https://me:{token}@host/a.git"),
                "https://me:••••@host/a.git",
            ),
            (
                "https://token:a,b@host".to_owned(),
                "https://token:••••@host",
            ),
        ] {
            assert_eq!(mask_secrets(&address), shown);
            assert_eq!(without_secrets(&address).as_deref(), Some(shown));
        }
        for (option, shown) in [("-u ", "-u ••••:••••"), ("--user=", "--user=••••:••••")]
        {
            let command = format!("curl {option}{token}:x-oauth-basic https://host");
            assert_eq!(mask_secrets(&command), format!("curl {shown} https://host"));
            let line = without_secrets(&command).unwrap_or_default();
            assert!(!line.contains(&token), "{line}");
        }
    }
}
