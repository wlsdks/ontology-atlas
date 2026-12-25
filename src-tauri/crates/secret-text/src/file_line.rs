//! What one line of a file shows without its secrets. A file is mostly code, where `token = next(it)`
//! or `password: string` says nothing secret, so a name hides its value only where that is written
//! out. `password: swordfish` stays: nothing tells it from a type or a variable.

use super::{MASK, Named, is_secret_value, mask, words_of};

/// `None` for a line that shows no secret, as nearly every one.
pub fn without_secrets(line: &str) -> Option<String> {
    if is_of_a_key(line) {
        let start = line.len() - line.trim_start().len();
        return Some(format!("{}{MASK}", line.get(..start).unwrap_or_default()));
    }
    let of_a_key = key_on_one_line(line);
    let text = of_a_key.as_deref().unwrap_or(line);
    let assigned = without_written_out(text);
    let masked = mask(assigned.as_deref().unwrap_or(text), Named::Left);
    (masked != line).then_some(masked)
}

/// The same of a whole text, whose lines keep their number and their ends.
pub fn text_without_secrets(text: &str) -> String {
    each_line(text, without_secrets)
}

/// The same of a patch as Git prints it, whose lines have a sign in front. A place's heading is a line
/// of the file too, cut to Git's own length.
pub fn patch_without_secrets(patch: &str) -> String {
    let mut is_in_a_place = false;
    each_line(patch, |line| {
        let shown_from = if line.starts_with("@@ ") {
            is_in_a_place = true;
            line.get(3..)?.find("@@")? + 5
        } else if is_in_a_place && line.starts_with(['+', '-', ' ']) {
            1
        } else {
            is_in_a_place &= line.starts_with('\\');
            return None;
        };
        let (kept, text) = line.split_at_checked(shown_from)?;
        Some(format!("{kept}{}", without_secrets(text)?))
    })
}

fn each_line(text: &str, mut masked: impl FnMut(&str) -> Option<String>) -> String {
    let mut shown = String::with_capacity(text.len());
    for line in text.split_inclusive('\n') {
        let (line, end) = match line.strip_suffix('\n') {
            Some(line) => (line, "\n"),
            None => (line, ""),
        };
        match masked(line) {
            Some(masked) => shown.push_str(&masked),
            None => shown.push_str(line),
        }
        shown.push_str(end);
    }
    shown
}

/// A line of a private key: base64 and nothing else, as long as no word and no sum of a file.
fn is_of_a_key(line: &str) -> bool {
    const SHORTEST: usize = 60;
    let line = line.trim();
    let holds = |is: fn(&u8) -> bool| line.as_bytes().iter().any(is);
    line.len() >= SHORTEST
        && line
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'+' | b'/' | b'='))
        && holds(u8::is_ascii_uppercase)
        && holds(u8::is_ascii_lowercase)
        && holds(u8::is_ascii_digit)
}

/// A private key whose line breaks are written `\n`, as a service account's file has it.
fn key_on_one_line(line: &str) -> Option<String> {
    const HEAD_END: &str = "PRIVATE KEY-----";
    let from = line.find("-----BEGIN ")?;
    let body = from + line.get(from..)?.find(HEAD_END)? + HEAD_END.len();
    let rest = line.get(body..)?;
    let length = rest.find(['"', '\'', '`']).unwrap_or(rest.len());
    let holds_text = rest
        .get(..length)?
        .contains(|c: char| c.is_ascii_alphanumeric());
    holds_text.then(|| {
        let after = rest.get(length..).unwrap_or_default();
        format!("{}{MASK}{after}", line.get(..body).unwrap_or_default())
    })
}

/// The line with each value hidden that a secret name is given in it.
fn without_written_out(line: &str) -> Option<String> {
    let start = settings_start(line);
    let mut shown = String::new();
    let mut copied = 0;
    let mut at = 0;
    while let Some(found) = line.get(at..).and_then(|rest| rest.find(['=', ':'])) {
        let sign = at + found;
        at = sign + 1;
        let Some((from, to)) = Given::at(line, sign, start).and_then(|given| given.secret()) else {
            continue;
        };
        shown.push_str(line.get(copied..from).unwrap_or_default());
        shown.push_str(MASK);
        copied = to;
        at = to;
    }
    (copied > 0).then(|| shown + line.get(copied..).unwrap_or_default())
}

/// Where a line's own text begins, past what a settings file, a shell or a list puts before a name.
fn settings_start(line: &str) -> usize {
    const BEFORE: [&str; 9] = [
        "\u{feff}", "#", "//", ";", "- ", "export ", "ENV ", "ARG ", "set ",
    ];
    let mut rest = line.trim_start();
    while let Some(shorter) = BEFORE.iter().find_map(|word| rest.strip_prefix(word)) {
        rest = shorter.trim_start();
    }
    line.len() - rest.len()
}

/// A name, the `=` or `:` after it and what follows.
struct Given<'a> {
    line: &'a str,
    name: &'a str,
    /// The letter before the name and its quote.
    before: Option<char>,
    begins_the_line: bool,
    is_name_quoted: bool,
    /// `NAME=value` as a settings file or a shell has it.
    is_tight: bool,
    /// Where the value begins, with its quote.
    value_at: usize,
}

impl<'a> Given<'a> {
    fn at(line: &'a str, sign: usize, start: usize) -> Option<Self> {
        let (before, rest) = line.split_at_checked(sign)?;
        let is_equal = rest.starts_with('=');
        let rest = rest.get(1..)?;
        let is_no_sign = if is_equal {
            rest.starts_with(['=', '>', '~']) || before.ends_with(['=', '!', '<', '>'])
        } else {
            rest.starts_with([':', '=', '/']) || before.ends_with(':')
        };
        if is_no_sign {
            return None;
        }
        let named = before.trim_end();
        let is_spaced = named.len() < before.len() || rest.starts_with([' ', '\t']);
        let named = named.strip_suffix([':', '?']).unwrap_or(named).trim_end();
        let (mut name, mut name_at, mut is_name_quoted) = name_before(named)?;
        if let Some(typed) = typed_name(named).filter(|_| is_equal) {
            (name, name_at, is_name_quoted) = typed;
        }
        let mut letters = line.get(..name_at)?.chars().rev();
        let is_choice = is_name_quoted && !is_equal && {
            let mut before = letters
                .clone()
                .skip_while(|c| c.is_whitespace() || "\"'".contains(*c));
            before.next() == Some('?')
        };
        if is_choice {
            return None;
        }
        let value = rest.trim_start();
        Some(Self {
            line,
            name,
            before: letters.next(),
            // An attribute of a page: `data-token="--panel-width"`.
            begins_the_line: name_at <= start + usize::from(is_name_quoted)
                && !name.starts_with("data-"),
            is_name_quoted,
            is_tight: is_equal && !is_spaced,
            value_at: line.len() - value.len(),
        })
    }

    /// Where the value stands that is hidden.
    fn secret(&self) -> Option<(usize, usize)> {
        let value = self.line.get(self.value_at..)?;
        // Before the value is read, so a long line of no secret name costs one look at each name.
        is_secret_value(self.name, "?").then_some(())?;
        let is_capital = !self.name.contains(|c: char| c.is_ascii_lowercase());
        let is_setting = is_capital && self.is_tight;
        let (written, from, is_quoted) = match value.chars().next()? {
            quote @ ('"' | '\'' | '`') => {
                let text = value.get(1..)?;
                let end = closing(text, quote).unwrap_or(text.trim_end().len());
                let after = text.get(end + 1..).unwrap_or_default();
                // `'oauth' | 'token'` is a type.
                if after.trim_start().starts_with('|') && !is_setting {
                    return None;
                }
                (text.get(..end)?, self.value_at + 1, true)
            }
            _ if is_setting && self.begins_the_line => {
                let end = value.find(" #").unwrap_or(value.len());
                (value.get(..end)?.trim_end(), self.value_at, false)
            }
            _ => {
                let ends =
                    |c: char| c.is_whitespace() || (!self.begins_the_line && "\"'`;&".contains(c));
                let end = value.find(ends).unwrap_or(value.len());
                (value.get(..end)?, self.value_at, false)
            }
        };
        let (written, from) = match self.credentials(value, written, from, is_quoted) {
            Some(credentials) => {
                return Some(credentials).filter(|(from, to)| {
                    let text = self.line.get(*from..*to).unwrap_or_default();
                    text.len() >= 8 && !is_wording(text) && !is_reference(text)
                });
            }
            None => (written, from),
        };
        let has_digit = written.contains(|c: char| c.is_ascii_digit());
        let is_told = if is_setting && (self.begins_the_line || is_quoted) {
            !written.ends_with([',', ';']) || has_digit
        } else if !written.is_ascii() || written.contains(char::is_whitespace) {
            false
        } else if is_quoted {
            written.len() >= 4
                && (self.begins_the_line || self.is_name_quoted || !is_wording(written))
        } else if self.begins_the_line {
            let is_code = written.contains(['(', ')', '[', ']', '{', '}', '<', '>']);
            !is_code && !written.ends_with([',', ';']) && (self.is_tight || has_digit)
        } else {
            let follows = |c: char| ";&?:/".contains(c) || (is_capital && c.is_whitespace());
            self.is_tight && has_digit && self.before.is_some_and(follows)
        };
        let is_secret = is_told
            && !written.is_empty()
            && !is_reference(written)
            && !is_version(written)
            && self.names_a_secret(written, is_setting && has_digit, is_setting);
        is_secret.then_some((from, from + written.len()))
    }

    /// The credentials after their scheme: `Authorization: Bearer …`.
    fn credentials(
        &self,
        value: &str,
        written: &str,
        from: usize,
        is_quoted: bool,
    ) -> Option<(usize, usize)> {
        let is_header = self.name.to_ascii_uppercase().ends_with("AUTHORIZATION");
        let text = if is_quoted { written } else { value };
        let (scheme, rest) = text.split_once(' ').filter(|_| is_header)?;
        let is_scheme = ["bearer", "basic", "token"]
            .iter()
            .any(|known| known.eq_ignore_ascii_case(scheme));
        let from = from + scheme.len() + 1;
        let end = rest.find(|c: char| c.is_whitespace() || "\"'`,".contains(c));
        is_scheme.then(|| (from, from + end.unwrap_or(rest.len())))
    }

    /// `KEY`, `AUTH` and a cookie name many things in code, so each needs more than its name.
    fn names_a_secret(&self, value: &str, may_be_any_key: bool, is_setting: bool) -> bool {
        const KEYS_OF: [&str; 12] = [
            "API",
            "ACCESS",
            "SECRET",
            "PRIVATE",
            "ENCRYPTION",
            "SIGNING",
            "MASTER",
            "AUTH",
            "SSH",
            "DEPLOY",
            "LICENSE",
            "APP",
        ];
        if !is_secret_value(self.name, value) {
            return false;
        }
        let words = words_of(self.name);
        let is_key = |word: &String| matches!(word.as_str(), "KEY" | "KEYS");
        let is_cookie = |word: &String| matches!(word.as_str(), "COOKIE" | "COOKIES");
        let is_weak = |word: &String| matches!(word.as_str(), "AUTH" | "PASS");
        let others = || {
            words
                .iter()
                .filter(|word| !is_key(word) && !is_cookie(word))
        };
        let strong = others()
            .filter(|word| !is_weak(word))
            .cloned()
            .collect::<Vec<_>>();
        super::has_secret_word(&strong)
            || words.windows(2).any(
                |pair| matches!(pair, [of, key] if is_key(key) && KEYS_OF.contains(&of.as_str())),
            )
            || (words.iter().any(is_key) && may_be_any_key)
            || (words.iter().any(is_cookie) && value.contains('='))
            || (words.last().is_some_and(is_weak) && (is_setting || !is_wording(value)))
    }
}

/// The name a text ends with, where it begins, and whether it stands in quotes.
fn name_before(text: &str) -> Option<(&str, usize, bool)> {
    let bare = text.strip_suffix(['"', '\'']).unwrap_or(text);
    let of_name = |c: char| c.is_ascii_alphanumeric() || matches!(c, '_' | '-');
    let name = bare.trim_end_matches(of_name);
    let is_quoted = bare.len() < text.len();
    let at = name.len();
    let path = bare
        .trim_end_matches(|c: char| of_name(c) || c == '.')
        .len();
    let name = bare.get(at..).filter(|name| !name.is_empty())?;
    Some((name, if is_quoted { at } else { path }, is_quoted))
}

/// `API_KEY` of `API_KEY: &str`, which `=` and a value follow.
fn typed_name(text: &str) -> Option<(&str, usize, bool)> {
    const LONGEST_TYPE: usize = 64;
    let mut from = text.len().saturating_sub(LONGEST_TYPE);
    while !text.is_char_boundary(from) {
        from += 1;
    }
    let (at, _) = text.get(from..)?.rmatch_indices(": ").next()?;
    let (named, of) = text.split_at_checked(from + at)?;
    let is_type = !of.contains(['"', '\'', '`', ',', '(', '{', ';', '=']);
    name_before(named).filter(|_| is_type)
}

/// Where the quote closes, past each one that a backslash keeps open.
fn closing(text: &str, quote: char) -> Option<usize> {
    let mut is_kept = false;
    text.char_indices().find_map(|(at, letter)| {
        let closes = letter == quote && !is_kept;
        is_kept = letter == '\\' && !is_kept;
        closes.then_some(at)
    })
}

/// Letters and what joins them alone, as a name or a word of the interface: `nav.menu`, `updated_at`.
fn is_wording(text: &str) -> bool {
    text.bytes()
        .all(|byte| byte.is_ascii_alphabetic() || matches!(byte, b'_' | b'-' | b'.' | b'/' | b':'))
}

/// A value that another place gives: `$NAME`, `${NAME}`, `$(command)`, `%NAME%`, `{{ name }}`, `<name>`.
fn is_reference(value: &str) -> bool {
    let is_whole = |open, close| value.starts_with(open) && value.ends_with(close);
    let named = |name: &str| {
        name.starts_with(|c: char| c.is_ascii_alphabetic() || c == '_')
            && name
                .bytes()
                .all(|byte| byte.is_ascii_alphanumeric() || byte == b'_')
    };
    let first = value.split_whitespace().next().unwrap_or_default();
    value.contains("${")
        || value.contains("{{")
        || value.starts_with("$(")
        || is_whole("{", "}")
        || is_whole("<", ">")
        || is_whole("%", "%")
        || first.strip_prefix('$').is_some_and(named)
        || value.starts_with("process.env.")
}

/// `^9.0.2`, `0.18`, `>=1.2.0-beta.1`: a package may be named after what it handles.
fn is_version(value: &str) -> bool {
    const LONGEST: usize = 24;
    let number = value.trim_start_matches(['^', '~', '>', '<', '=', 'v']);
    let main = number.split(['-', '+']).next().unwrap_or_default();
    value.len() <= LONGEST
        && main.contains('.')
        && main
            .split('.')
            .all(|part| !part.is_empty() && part.bytes().all(|byte| byte.is_ascii_digit()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_secret_written_out_is_hidden_and_the_rest_of_its_line_stays() {
        for (line, shown) in [
            ("DB_PASSWORD=swordfish", "DB_PASSWORD=••••"),
            ("export API_KEY='ab-12 '", "export API_KEY='••••'"),
            ("DB_PASSWORD=\"p@$$w0rd!\"", "DB_PASSWORD=\"••••\""),
            ("DB_PASSWORD='Xy$12(ab)'", "DB_PASSWORD='••••'"),
            ("DB_PASSWORD=p@$$w0rd\r", "DB_PASSWORD=••••\r"),
            (
                "DB_PASSWORD=correct horse battery # mine",
                "DB_PASSWORD=•••• # mine",
            ),
            ("DB_PASSWORD=\"correct horse", "DB_PASSWORD=\"••••"),
            ("\u{feff}# API_KEY=abcd1234", "\u{feff}# API_KEY=••••"),
            ("  - API_KEY=abcd1234", "  - API_KEY=••••"),
            ("  - password: hunter2", "  - password: ••••"),
            ("ENV API_KEY=abcd1234", "ENV API_KEY=••••"),
            (
                "docker run -e API_KEY=abcd1234 shop",
                "docker run -e API_KEY=•••• shop",
            ),
            (
                "//registry.npmjs.org/:_authToken=abcd-1234",
                "//registry.npmjs.org/:_authToken=••••",
            ),
            (
                "{\"user\":\"a\",\"password\":\"swordfish\",\"token\":\"a\\\"b1\"}",
                "{\"user\":\"a\",\"password\":\"••••\",\"token\":\"••••\"}",
            ),
            (
                "Server=db;User Id=sa;Password=Hunter2!;",
                "Server=db;User Id=sa;Password=••••;",
            ),
            (
                "https://shop.test/?user=a&password=hunter2",
                "https://shop.test/?user=a&password=••••",
            ),
            (
                "curl -H \"Authorization: Bearer abcd1234efgh\"",
                "curl -H \"Authorization: Bearer ••••\"",
            ),
            (
                "const API_KEY: &str = \"abcd-1234\";",
                "const API_KEY: &str = \"••••\";",
            ),
            ("apiKey := \"abcd-1234\"", "apiKey := \"••••\""),
            (
                "\"private_key\": \"-----BEGIN PRIVATE KEY-----\\nMIIEvQ\\n-----END PRIVATE KEY-----\\n\",",
                "\"private_key\": \"-----BEGIN PRIVATE KEY-----••••\",",
            ),
            ("export API_KEY='ab-1234'", "export API_KEY='••••'"),
            (
                "STRIPE_SECRET=\"whsec_1\" # live",
                "STRIPE_SECRET=\"••••\" # live",
            ),
            ("  \"apiKey\": \"abcd-efgh\",", "  \"apiKey\": \"••••\","),
            ("  password: hunter2", "  password: ••••"),
            (
                "spring.datasource.password=abc",
                "spring.datasource.password=••••",
            ),
            ("client_secret = \"abcdef\"", "client_secret = \"••••\""),
            (
                "const it = \"ghp_abcdefghijklmnopqrstuvwxyz0123456789\";",
                "const it = \"••••\";",
            ),
            (
                "url: postgres://shop:hunter2@db/shop",
                "url: postgres://shop:••••@db/shop",
            ),
            (
                "MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQC7VJTUt9Us8cKj",
                "••••",
            ),
        ] {
            let told = without_secrets(line);
            assert_eq!(told.as_deref().unwrap_or(line), shown);
        }
    }

    #[test]
    fn code_and_prose_that_only_name_a_secret_stay_as_they_are() {
        for line in [
            "    const token = await readToken();",
            "token = next(tokens)",
            "    token=token,",
            "    password: string;",
            "  password: string",
            "password: &str,",
            "  apiKey: process.env.API_KEY,",
            "API_KEY=$(pass show api)",
            "API_KEY=${API_KEY}",
            "API_KEY=",
            "MAX_TOKENS=4096",
            "    key: \"created_at\",",
            "  \"key\": \"src/a2.ts\",",
            "  \"jsonwebtoken\": \"^9.0.2\",",
            "cookie = \"0.18\"",
            "  js-tokens: 4.0.0",
            "  labelKey: 'nav.settingsMenu.canvasBgLabel',",
            "  auth: 'oauth' | 'token2' | 'none';",
            "pub(super) npm_dependency_cutoff: Option<String>,",
            "const PASSWORD_FIELD = \"password\";",
            "`postgres://${user}:${pass}@${host}`",
            "headers: { Authorization: `Bearer ${token2}` },",
            "-----BEGIN PRIVATE KEY-----",
            "type={secret ? 'password' : 'text'}",
            "data-token=\"--panel-width\"",
            "if token1 == \"abcd1234\" {",
            "TOKEN=\"$TOKEN\" run",
            "AUTH=none",
            "if (password === other) return;",
            "  \"password\": \"비밀번호를 입력하세요\",",
            "  \"token\": \"Paste the token here\",",
            "The password: ask Kim for it.",
            "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
            "  resolved \"https://registry.npmjs.org/a/-/a-1.0.0.tgz\"",
            "",
        ] {
            assert_eq!(without_secrets(line), None, "{line}");
        }
    }

    #[test]
    fn a_patch_keeps_its_signs_its_heads_and_its_ends() {
        let patch = "--- a/notes.txt\n+++ b/notes.txt\n@@ -1,2 +1,2 @@ API_KEY=x1234567\n one\n-API_KEY=old-1234\n+API_KEY=new-1234\r\n\\ No newline at end of file";
        let shown = patch_without_secrets(patch);
        assert!(!shown.contains("old-1234") && !shown.contains("new-1234"));
        let heads = "--- a/notes.txt\n+++ b/notes.txt\n@@ -1,2 +1,2 @@ API_KEY=••••\n";
        assert!(shown.starts_with(heads), "{shown}");
        assert!(shown.contains("\n one\n-API_KEY=••••\n+API_KEY=••••"));
        assert!(shown.ends_with("\n\\ No newline at end of file"));
        let comment = "@@ -1 +0,0 @@\n--- postgres://u:hunter2@db/x\n";
        let hidden = "@@ -1 +0,0 @@\n--- postgres://u:••••@db/x\n";
        assert_eq!(patch_without_secrets(comment), hidden);
    }
}
