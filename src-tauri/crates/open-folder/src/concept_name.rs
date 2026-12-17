//! The names a concept goes by: the id a reference turns into, and the short name a drawing shows.

use std::borrow::Cow;

use answer_format::whitespace::{is_whitespace, trim};
use vault_document::frontmatter::Frontmatter;

/// The id a name turns into: `Payment Flow` is `payment-flow`. Latin letters, digits, `_` and
/// Hangul syllables stay, spaces become one `-`, and every other character goes.
pub(crate) fn slugify_name(name: &str) -> String {
    let mut slug = String::with_capacity(name.len());
    slug.extend(slug_characters(name));
    slug
}

/// [`slugify_name`] a character at a time, for a question that needs no copy of it.
pub(crate) fn slug_characters(name: &str) -> impl Iterator<Item = char> {
    let mut lowered = name.chars().flat_map(char::to_lowercase);
    let mut is_first = true;
    let mut held = None;
    std::iter::from_fn(move || {
        if held.is_some() {
            return held.take();
        }
        let mut is_after_gap = false;
        loop {
            let character = lowered.next()?;
            let stays = character.is_ascii_alphanumeric()
                || character == '_'
                || matches!(character, '\u{ac00}'..='\u{d7a3}');
            if stays {
                if is_after_gap && !is_first {
                    held = Some(character);
                    return Some('-');
                }
                is_first = false;
                return Some(character);
            }
            is_after_gap |= character == '-' || is_whitespace(character);
        }
    })
}

/// The name a drawing shows for `title`: the frontmatter's `display`, else the title up to its
/// first ` (`, else the title.
pub(crate) fn display_title<'a>(frontmatter: Option<&'a Frontmatter>, title: &'a str) -> &'a str {
    let stated = frontmatter
        .and_then(|frontmatter| frontmatter.text("display"))
        .map(trim)
        .filter(|display| !display.is_empty());
    match (stated, title.find(" (")) {
        (Some(display), _) => display,
        (None, Some(at)) if at > 0 => trim(title.get(..at).unwrap_or(title)),
        _ => title,
    }
}

const CODE_EXTENSIONS: [&str; 27] = [
    "ts", "tsx", "js", "jsx", "mjs", "cjs", "mts", "cts", "md", "mdx", "css", "scss", "json",
    "yaml", "yml", "py", "rs", "go", "java", "rb", "swift", "kt", "vue", "svelte", "html", "sql",
    "sh",
];
const CODE_FOLDERS: [&str; 15] = [
    "src", "app", "apps", "cli", "mcp", "test", "tests", "script", "scripts", "docs", "package",
    "packages", "lib", "internal", "pkg",
];
/// Names that say nothing of what a file does, so its folder names it.
const GENERIC_NAMES: [&str; 16] = [
    "index", "mod", "main", "readme", "src", "lib", "ui", "api", "util", "utils", "core", "base",
    "types", "test", "spec", "skill",
];
const FOLDERS_LOOKED_UP: usize = 2;
/// Only the acronyms code paths here hold: a dictionary would call a person named Ai one.
const ACRONYMS: [&str; 29] = [
    "mcp", "cli", "api", "ui", "ux", "ai", "id", "url", "uri", "http", "https", "json", "yaml",
    "css", "html", "svg", "sql", "npm", "db", "dom", "e2e", "llm", "byok", "opfs", "qa", "rfc",
    "skos", "tsx", "jsx",
];

/// `src/features/user-auth/index.ts` as `User Auth`; `None` for a title that is no code path.
pub(crate) fn code_path_name(title: &str) -> Option<String> {
    let path = trim(title);
    if !path.contains('/') || path.contains(is_whitespace) {
        return None;
    }
    let has_code_folder = path
        .split('/')
        .next()
        .is_some_and(|folder| CODE_FOLDERS.contains(&folder));
    if !has_code_folder && without_code_extension(path) == path {
        return None;
    }
    let mut parts = path.split('/').filter(|part| !part.is_empty()).rev();
    let mut name = without_code_extension(parts.next()?);
    for folder in parts.take(FOLDERS_LOOKED_UP) {
        if !is_generic(name) {
            break;
        }
        name = folder;
    }
    let spaced = words_of_camel_case(name);
    let words: Vec<String> = spaced
        .split(|character| matches!(character, '-' | '_' | '.') || is_whitespace(character))
        .filter(|word| !word.is_empty())
        .map(capitalized)
        .collect();
    (!words.is_empty()).then(|| words.join(" "))
}

fn without_code_extension(name: &str) -> &str {
    name.rsplit_once('.')
        .filter(|(_, extension)| {
            CODE_EXTENSIONS
                .iter()
                .any(|known| extension.eq_ignore_ascii_case(known))
        })
        .map_or(name, |(start, _)| start)
}

fn is_generic(name: &str) -> bool {
    name.encode_utf16().count() <= 3
        || GENERIC_NAMES
            .iter()
            .any(|generic| name.eq_ignore_ascii_case(generic))
}

/// `parseHTTPBody` as `parse HTTPBody`: a space where a small letter meets a capital.
fn words_of_camel_case(name: &str) -> Cow<'_, str> {
    let meets = |(left, right): (u8, u8)| {
        (left.is_ascii_lowercase() || left.is_ascii_digit()) && right.is_ascii_uppercase()
    };
    if !name.bytes().zip(name.bytes().skip(1)).any(meets) {
        return Cow::Borrowed(name);
    }
    let mut spaced = String::with_capacity(name.len() + 4);
    let mut previous = 0;
    for character in name.chars() {
        let byte = u8::try_from(character).unwrap_or_default();
        if meets((previous, byte)) {
            spaced.push(' ');
        }
        spaced.push(character);
        previous = byte;
    }
    Cow::Owned(spaced)
}

fn capitalized(word: &str) -> String {
    let lowered = word.to_lowercase();
    if ACRONYMS.contains(&lowered.as_str()) {
        return lowered.to_uppercase();
    }
    let mut characters = word.chars();
    let Some(first) = characters.next() else {
        return String::new();
    };
    first.to_uppercase().chain(characters).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_name_becomes_the_file_name_it_points_at() {
        for (name, slug) in [
            (" Payment  Flow! ", "payment-flow"),
            ("\u{acb0}\u{c81c} (v2)", "\u{acb0}\u{c81c}-v2"),
            ("--a -- b--", "a-b"),
            ("\u{e9}t\u{e9}_1", "t_1"),
            ("???", ""),
        ] {
            assert_eq!(slugify_name(name), slug);
        }
    }

    #[test]
    fn a_code_path_reads_as_the_words_of_its_name() {
        for (path, name) in [
            ("src/features/user-auth/index.ts", Some("User Auth")),
            (
                ".claude/skills/ontology-sync/SKILL.md",
                Some("Ontology Sync"),
            ),
            ("mcp/src/index.js", Some("MCP")),
            ("src/parseHTTPBody2Json.ts", Some("Parse HTTPBody2 JSON")),
            ("pkg/x/y", Some("Pkg")),
            ("domains/pay", None),
            ("docs/a b.md", None),
            ("src", None),
        ] {
            assert_eq!(code_path_name(path).as_deref(), name, "{path}");
        }
    }
}
