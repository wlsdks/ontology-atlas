//! What one line of a file shows without its secrets. A file is mostly code, where `token = next(it)`
//! or `password: string` says nothing secret, so a name hides its value only where that is written
//! out. `password: swordfish` stays: nothing tells it from a type or a variable. So does a secret that
//! is a call's argument, or that follows its name after a space alone.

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
            // An empty line stands in a place too: `diff.suppressBlankEmpty` leaves out its sign.
            is_in_a_place &= !line.starts_with("diff ");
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

#[derive(Clone, Copy, PartialEq, Eq)]
enum Sign {
    /// `NAME=value` as a settings file or a shell has it.
    Tight,
    /// `name = value`.
    Equal,
    Colon,
}

/// A name, the sign after it and what follows.
struct Given<'a> {
    line: &'a str,
    name: &'a str,
    /// The letter before the name and its quote.
    before: Option<char>,
    begins_the_line: bool,
    is_name_quoted: bool,
    sign: Sign,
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
        // `is_hidden ? "password" : "text"`.
        let is_choice = is_name_quoted && !is_equal && {
            let quoted = named.get(..named.len() - 1)?;
            let opens = quoted.rfind(['"', '\''])?;
            quoted.get(..opens)?.trim_end().ends_with('?')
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
            sign: match (is_equal, is_spaced) {
                (true, false) => Sign::Tight,
                (true, true) => Sign::Equal,
                (false, _) => Sign::Colon,
            },
            value_at: line.len() - value.len(),
        })
    }

    /// Where the value stands that is hidden. It is judged by its first letters alone, so a line of many
    /// names costs no more than those for each.
    fn secret(&self) -> Option<(usize, usize)> {
        const JUDGED: usize = 512;
        let value = self.line.get(self.value_at..)?;
        is_secret_value(self.name, "?").then_some(())?;
        let near = value.get(..value.floor_char_boundary(JUDGED))?;
        let quote = near
            .chars()
            .next()
            .filter(|c| matches!(c, '"' | '\'' | '`'));
        let from = self.value_at + usize::from(quote.is_some());
        let value = value.get(usize::from(quote.is_some())..)?;
        let near = near.get(usize::from(quote.is_some())..)?;
        let end = |text: &str| self.end_of_value(text, quote);
        let near_end = end(near);
        let written = near.get(..near_end)?;
        if let Some((scheme, rest)) = self.credentials(near, written, quote) {
            let is_told = rest.len() >= 8 && !is_wording(rest) && !is_reference(rest, quote);
            let from = from + scheme;
            return is_told.then(|| {
                (
                    from,
                    from + end_of_credentials(value.get(scheme..).unwrap_or_default()),
                )
            });
        }
        // `'oauth' | 'token'` is a type.
        let after = near.get(near_end + 1..).unwrap_or_default();
        if quote.is_some() && !self.is_setting() && after.trim_start().starts_with('|') {
            return None;
        }
        self.gives_a_secret(written, quote).then(|| {
            let is_whole = near_end < near.len() || near.len() == value.len();
            (from, from + if is_whole { near_end } else { end(value) })
        })
    }

    /// `API_KEY=…`, as a settings file or a shell has it and code hardly ever.
    fn is_setting(&self) -> bool {
        self.sign == Sign::Tight && !self.name.contains(|c: char| c.is_ascii_lowercase())
    }

    fn end_of_value(&self, text: &str, quote: Option<char>) -> usize {
        if let Some(end) = quote.and_then(|quote| closing(text, quote)) {
            return end;
        }
        let end = match quote {
            Some(_) => None,
            None if self.sign == Sign::Tight && self.begins_the_line => text.find(" #"),
            None => text.find(|c: char| {
                c.is_whitespace() || (!self.begins_the_line && "\"'`;&".contains(c))
            }),
        };
        let text = text.get(..end.unwrap_or(text.len())).unwrap_or_default();
        text.trim_end().len()
    }

    fn gives_a_secret(&self, written: &str, quote: Option<char>) -> bool {
        let is_setting = self.is_setting();
        let has_digit = written.contains(|c: char| c.is_ascii_digit());
        let is_told = if is_setting && (self.begins_the_line || quote.is_some()) {
            !written.ends_with([',', ';']) || has_digit
        } else if !written.is_ascii() {
            false
        } else if quote.is_some() {
            let has_space = written.contains(char::is_whitespace);
            let is_odd = has_digit || written.contains(['@', '#', '$', '%', '^', '&', '*']);
            written.len() >= 4
                && (is_odd || !has_space)
                && (self.begins_the_line || self.is_name_quoted || !is_wording(written))
        } else if self.begins_the_line {
            let is_code = written.contains(['(', ')', '[', ']', '{', '}', '<', '>'])
                || (self.sign == Sign::Equal && is_path(written));
            !is_code && !written.ends_with([',', ';']) && (self.sign == Sign::Tight || has_digit)
        } else {
            let is_capital = !self.name.contains(|c: char| c.is_ascii_lowercase());
            let follows = |c: char| ";&?:/".contains(c) || (is_capital && c.is_whitespace());
            self.sign == Sign::Tight && has_digit && self.before.is_some_and(follows)
        };
        is_told
            && !written.is_empty()
            && !is_reference(written, quote)
            && !is_version(written)
            && self.names_a_secret(written, is_setting && has_digit, is_setting)
    }

    /// The length of the scheme and the credentials after it: `Authorization: Bearer …`.
    fn credentials<'t>(
        &self,
        near: &'t str,
        written: &'t str,
        quote: Option<char>,
    ) -> Option<(usize, &'t str)> {
        let is_header = self.name.to_ascii_uppercase().ends_with("AUTHORIZATION");
        let text = if quote.is_some() { written } else { near };
        let (scheme, rest) = text.split_once(' ').filter(|_| is_header)?;
        let is_scheme = ["bearer", "basic", "token"]
            .iter()
            .any(|known| known.eq_ignore_ascii_case(scheme));
        let rest = rest.get(..end_of_credentials(rest))?;
        is_scheme.then_some((scheme.len() + 1, rest))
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
        /// The name of a thing about a secret: `API_KEY_HEADER`.
        const ABOUT: [&str; 4] = ["LEN", "REF", "HEADER", "FIELD"];
        let words = words_of(self.name);
        let is_about = words
            .last()
            .is_some_and(|word| ABOUT.contains(&word.as_str()));
        if is_about || !is_secret_value(self.name, value) {
            return false;
        }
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

fn end_of_credentials(text: &str) -> usize {
    text.find(|c: char| c.is_whitespace() || "\"'`,".contains(c))
        .unwrap_or(text.len())
}

/// `self.token2`: a value that code reads elsewhere.
fn is_path(text: &str) -> bool {
    text.contains('.') && text.split('.').all(is_identifier)
}

fn is_identifier(text: &str) -> bool {
    text.starts_with(|c: char| c.is_ascii_alphabetic() || c == '_')
        && text
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'_')
}

/// The name a text ends with, where it begins, and whether it stands in quotes.
fn name_before(text: &str) -> Option<(&str, usize, bool)> {
    let text = text.strip_suffix(']').unwrap_or(text);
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
fn is_reference(value: &str, quote: Option<char>) -> bool {
    let is_whole = |open, close| value.starts_with(open) && value.ends_with(close);
    let first = value.split_whitespace().next().unwrap_or_default();
    let named = first.strip_prefix('$').filter(|_| quote != Some('\''));
    let is_argument = |name: &str| name.len() == 1 && "@*0123456789".contains(name);
    value.contains("${")
        || value.contains("{{")
        || value.starts_with("$(")
        || is_whole("{", "}")
        || is_whole("<", ">")
        || is_whole("%", "%")
        || named.is_some_and(|name| is_identifier(name) || is_argument(name))
        || value.starts_with("process.env.")
}

/// A password in an address that another place gives: `${pass}`, `<password>`, `%s`, `$PASS`.
pub(super) fn is_filled_in(password: &str) -> bool {
    let is_format = password.len() == 2 && password.starts_with('%');
    is_format || password.starts_with('{') || is_reference(password, None)
}

/// `^9.0.2`, `0.18`, `>=1.2.0-beta.1`: a package may be named after what it handles.
fn is_version(value: &str) -> bool {
    const LONGEST: usize = 24;
    let number = value.trim_start_matches(['^', '~', '>', '<', '=', 'v']);
    let main = number.split(['-', '+']).next().unwrap_or_default();
    let is_here = value.starts_with("workspace:");
    is_here
        || value.len() <= LONGEST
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
            ("DB_PASSWORD='$ecretPass1'", "DB_PASSWORD='••••'"),
            ("db_password=correct horse battery", "db_password=••••"),
            (
                "  \"password\": \"p@ss word 1\",",
                "  \"password\": \"••••\",",
            ),
            (
                "DATABASE_URL=postgres://shop:%40hunter2@db/shop",
                "DATABASE_URL=postgres://shop:••••@db/shop",
            ),
            (
                "os.environ[\"API_KEY\"] = \"abcd1234\"",
                "os.environ[\"API_KEY\"] = \"••••\"",
            ),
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
            "t(is_held ? \"files.secret\" : \"files.noLines\")",
            "token = self.token2",
            "TOKEN=$1",
            "  \"jsonwebtoken\": \"workspace:*\",",
            "API_KEY_HEADER=\"X-Api-Key-2\"",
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
        let unsigned = "@@ -1,3 +1,3 @@\n a\n\n-API_KEY=abcd1234\n";
        assert!(patch_without_secrets(unsigned).ends_with("\n a\n\n-API_KEY=••••\n"));
        let comment = "@@ -1 +0,0 @@\n--- postgres://u:hunter2@db/x\n";
        let hidden = "@@ -1 +0,0 @@\n--- postgres://u:••••@db/x\n";
        assert_eq!(patch_without_secrets(comment), hidden);
    }

    /// Judging each value to its end took 12 s for half of this, and four times that for twice as much.
    #[test]
    fn a_long_line_of_names_costs_a_look_at_each() {
        for part in [
            "password:",
            "Authorization:",
            "api_key=x1,",
            "token=\"a b ",
            "://a:$(@",
        ] {
            let line = part.repeat(200_000 / part.len());
            let begun = std::time::Instant::now();
            without_secrets(&line);
            let took = begun.elapsed();
            assert!(took.as_secs() < 10, "{part}: {took:?}");
        }
        let long = format!("API_KEY=\"{}\";", "ab1/".repeat(500));
        assert_eq!(without_secrets(&long).as_deref(), Some("API_KEY=\"••••\";"));
    }
}
