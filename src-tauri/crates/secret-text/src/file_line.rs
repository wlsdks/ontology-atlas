//! What one line of a file shows without its secrets. A file is mostly code, where `token = next(it)`
//! or `password: string` says nothing secret, so a name hides its value only where that is written out.

use super::{MASK, Named, is_secret_value, mask};

/// `None` for a line that shows no secret, as nearly every one.
pub fn without_secrets(line: &str) -> Option<String> {
    if is_of_a_key(line) {
        let start = line.len() - line.trim_start().len();
        return Some(format!("{}{MASK}", line.get(..start).unwrap_or_default()));
    }
    let assigned = written_out(line).map(|(before, after)| format!("{before}{MASK}{after}"));
    let text = assigned.as_deref().unwrap_or(line);
    let masked = mask(text, Named::Left);
    (masked != line).then_some(masked)
}

/// The same of a patch as Git prints it, whose lines have a sign in front.
pub fn patch_without_secrets(patch: &str) -> String {
    let mut shown = String::with_capacity(patch.len());
    for line in patch.split_inclusive('\n') {
        let (text, end) = match line.strip_suffix('\n') {
            Some(text) => (text, "\n"),
            None => (line, ""),
        };
        let signed = text
            .strip_prefix(['+', '-', ' '])
            .filter(|_| !text.starts_with("+++ ") && !text.starts_with("--- "));
        match signed.and_then(|text| Some((text.len(), without_secrets(text)?))) {
            Some((length, masked)) => {
                shown.push_str(text.get(..text.len() - length).unwrap_or_default());
                shown.push_str(&masked);
            }
            None => shown.push_str(text),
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

/// What stands before and after the value of a line that gives a secret name one and does nothing else.
fn written_out(line: &str) -> Option<(&str, &str)> {
    let start = line.trim_start();
    let start = start.strip_prefix("export ").unwrap_or(start);
    let start = start.trim_start_matches(['"', '\'']);
    let of_name =
        |letter: char| letter.is_ascii_alphanumeric() || matches!(letter, '_' | '-' | '.');
    let name_end = start.find(|letter| !of_name(letter))?;
    let (path, rest) = start.split_at(name_end);
    let name = path.rsplit('.').next()?;
    let rest = rest.trim_start_matches(['"', '\'']);
    let sign = rest.trim_start();
    let is_equal = sign.starts_with('=');
    let value = sign.strip_prefix(['=', ':'])?;
    // `NAME=value` as a settings file or a shell has it.
    let is_tight = is_equal && sign.len() == rest.len() && !value.starts_with([' ', '\t']);
    let value = value.trim_start();
    let (written, after) = match value.chars().next()? {
        quote @ ('"' | '\'' | '`') => value.get(1..)?.split_once(quote)?,
        _ => value.split_at(value.find(char::is_whitespace).unwrap_or(value.len())),
    };
    let is_quoted = value.starts_with(['"', '\'', '`']);
    let is_told = if is_quoted {
        written.len() >= 4
    } else if is_tight && !line.starts_with([' ', '\t']) {
        !written.ends_with([',', ';'])
    } else {
        written.contains(|letter: char| letter.is_ascii_digit()) && !written.ends_with([',', ';'])
    };
    let is_plain_text = written.is_ascii()
        && !written.contains(|letter: char| letter.is_whitespace() || "$(){}[]<>".contains(letter));
    (is_told && is_plain_text && !written.is_empty() && is_secret_value(name, written)).then(|| {
        let from = line.len() - value.len() + usize::from(is_quoted);
        let to = from + written.len();
        debug_assert_eq!(to + usize::from(is_quoted) + after.len(), line.len());
        (
            line.get(..from).unwrap_or_default(),
            line.get(to..).unwrap_or_default(),
        )
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_secret_written_out_is_hidden_and_the_rest_of_its_line_stays() {
        for (line, shown) in [
            ("DB_PASSWORD=swordfish", "DB_PASSWORD=••••"),
            ("export API_KEY='ab-12 '", "export API_KEY='ab-12 '"),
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
        assert!(shown.starts_with("--- a/notes.txt\n+++ b/notes.txt\n@@ -1,2 +1,2 @@"));
        assert!(shown.contains("\n one\n-API_KEY=••••\n+API_KEY=••••"));
        assert!(shown.ends_with("\n\\ No newline at end of file"));
        assert_eq!(patch_without_secrets(" a\n+b\n"), " a\n+b\n");
    }
}
