//! Which files a text names: the one reader of a path out of prose. What it gives is a spelling, not
//! a file; the caller knows whether a repository holds it or ever did.

use confined_files::names_hidden_or_credential_file;

const MAX_NAMED_BYTES: usize = 256;
const OPENING_MARKS: [char; 9] = ['(', '[', '{', '<', '"', '\'', '*', '\u{201c}', '\u{2018}'];
const CLOSING_MARKS: [char; 15] = [
    '.', ',', ':', ';', '!', '?', ')', ']', '}', '>', '"', '\'', '*', '\u{201d}', '\u{2019}',
];

/// The paths `text` names, as often as it names them: a `/` and an extension between spaces and
/// backticks, or the target of a Markdown link, without the marks around it and the lines cited
/// after it (`:L12-L30`, `:42`, `#L3`). One with a hidden or credential part is left out here, so no
/// caller can look for it or repeat it. O(text).
pub fn named_files(text: &str) -> impl Iterator<Item = &str> {
    text.split(|letter: char| letter == '`' || letter.is_whitespace())
        .filter_map(named_file)
}

fn named_file(token: &str) -> Option<&str> {
    let token = token.rsplit_once("](").map_or(token, |(_, target)| target);
    let token = without_particle(token.trim_start_matches(OPENING_MARKS));
    let path = without_lines(token.trim_end_matches(CLOSING_MARKS));
    let path = path.trim_end_matches(CLOSING_MARKS);
    let path = path.strip_prefix("./").unwrap_or(path);
    if path.len() > MAX_NAMED_BYTES || path.starts_with('-') || path.contains(['\\', '\0']) {
        return None;
    }
    let (folders, name) = path.rsplit_once('/')?;
    let has_extension = name
        .rsplit_once('.')
        .is_some_and(|(stem, extension)| !stem.is_empty() && !extension.is_empty());
    let is_path = has_extension
        && folders
            .split('/')
            .all(|part| !matches!(part, "" | "." | ".."))
        && !names_hidden_or_credential_file(path);
    is_path.then_some(path)
}

/// `token` up to where its extension leaves ASCII: Korean writes a particle against the name
/// (`src/a.ts` and then an ending), Japanese and Chinese a full stop. An extension that begins in another
/// script is a name's own.
fn without_particle(token: &str) -> &str {
    let name_at = token.rfind('/').map_or(0, |slash| slash + 1);
    let ends = token
        .get(name_at..)
        .and_then(|name| name.rfind('.'))
        .map(|dot| name_at + dot + 1)
        .and_then(|from| {
            let extension = token.get(from..)?;
            let ascii = extension.find(|letter: char| !letter.is_ascii())?;
            (ascii > 0).then_some(from + ascii)
        });
    ends.and_then(|ends| token.get(..ends)).unwrap_or(token)
}

/// `token` without the lines cited at its end.
fn without_lines(token: &str) -> &str {
    let mut path = token;
    while let Some((before, lines)) = path.rsplit_once([':', '#']) {
        if !are_lines(lines) {
            break;
        }
        path = before;
    }
    path
}

/// `L12`, `12`, `L12-L30` or `12-30`.
fn are_lines(text: &str) -> bool {
    let is_line = |text: &str| {
        let digits = text.strip_prefix('L').unwrap_or(text);
        !digits.is_empty() && digits.bytes().all(|byte| byte.is_ascii_digit())
    };
    match text.split_once('-') {
        Some((first, last)) => is_line(first) && is_line(last),
        None => is_line(text),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn named(text: &str) -> Vec<&str> {
        named_files(text).collect()
    }

    #[test]
    fn a_path_is_read_out_of_the_marks_around_it() {
        for text in [
            "`src/a.ts`",
            "./src/a.ts",
            "src/a.ts.",
            "`src/a.ts:L12-L30`.",
            "src/a.ts:L12);",
            "`src/a.ts`:L12",
            "src/a.ts:12-30,",
            "src/a.ts:12:5",
            "src/a.ts#L3-L9",
            // A particle or a full stop written against the name, as Korean and Japanese do.
            "`src/a.ts`\u{c758}",
            "src/a.ts\u{c758}",
            "src/a.ts\u{3002}",
            "(src/a.ts:L12-L30)",
            "\"src/a.ts\",",
            "**src/a.ts**",
            "<src/a.ts>",
            "[src/a.ts]",
            "{src/a.ts}!",
            "[rules](src/a.ts).",
            "[the rules](src/a.ts:L12)",
        ] {
            assert_eq!(named(text), ["src/a.ts"], "{text}");
        }
        assert_eq!(named("src/a.ts:Lx"), ["src/a.ts:Lx"], "no line suffix");
        assert_eq!(named("src/(app)/[id].ts"), ["src/(app)/[id].ts"]);
        let korean = "src/\u{ce74}\u{b4dc}.ts";
        assert_eq!(named(korean), [korean], "a name of another script is whole");
    }

    #[test]
    fn what_is_no_path_or_must_not_be_named_is_left_out() {
        let long = format!("src/{}.ts", "a".repeat(300));
        for text in [
            "a.ts",
            "and/or",
            "/etc/hosts.txt",
            "../src/a.ts",
            "src/../a.ts",
            "src//a.ts",
            "https://example.com/a.html",
            "src/.ts",
            "src/a.",
            "-x/a.ts",
            "secrets/.env",
            "src/.env.local",
            ".github/workflows/ci.yml",
            "deploy/secrets/prod.yml",
            "keys/server.pem",
            long.as_str(),
        ] {
            assert_eq!(named(text), [""; 0], "{text}");
        }
    }
}
