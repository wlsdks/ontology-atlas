//! The app editor's slug rule: the name a person's title becomes in a file name. It keeps every
//! Unicode letter and digit, so a Greek, Devanagari or Japanese title keeps its words, where the
//! agent's rule keeps only `a-z`, `0-9` and Hangul syllables. The agent's rule is a public contract
//! of the MCP server and is not this one; the two answer different callers.
//!
//! The rule reads as JavaScript wrote it: the text is trimmed of JavaScript's white space, lower
//! cased, stripped of everything that is not a letter, a digit, white space or `-`, and every run of
//! white space and of `-` becomes one `-`. A `-` at either end stays.

use std::sync::LazyLock;

use regex::Regex;

/// What JavaScript's `\s` and `String.prototype.trim` read as white space: Unicode `Zs`, the
/// ASCII controls tab to carriage return, the line and paragraph separators and the byte-order
/// mark. Unicode's own `White_Space` differs by U+0085 (not here) and U+FEFF (here).
const JS_WHITE_SPACE: &str = r"\t\n\x0B\x0C\r\x20\xA0\x{1680}\x{2000}-\x{200A}\x{2028}\x{2029}\x{202F}\x{205F}\x{3000}\x{FEFF}";

fn is_js_white_space(character: char) -> bool {
    matches!(
        character,
        '\t' | '\n' | '\u{0B}' | '\u{0C}' | '\r' | ' ' | '\u{A0}' | '\u{1680}' | '\u{2000}'
            ..='\u{200A}'
                | '\u{2028}'
                | '\u{2029}'
                | '\u{202F}'
                | '\u{205F}'
                | '\u{3000}'
                | '\u{FEFF}'
    )
}

static DROPPED: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(&format!(r"[^\p{{L}}\p{{N}}{JS_WHITE_SPACE}-]"))
        .expect("the dropped-character class is a valid literal")
});

static WHITE_RUN: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(&format!("[{JS_WHITE_SPACE}]+")).expect("the white-space class is a valid literal")
});

static DASH_RUN: LazyLock<Regex> =
    LazyLock::new(|| Regex::new("-+").expect("the dash run is a valid literal"));

/// `input` trimmed as JavaScript trims.
fn js_trim(input: &str) -> &str {
    input.trim_matches(is_js_white_space)
}

/// The file name part a title becomes: `Pay: by card` → `pay-by-card`; letters and digits of every script stay.
/// Empty when the title holds no letter or digit.
pub fn editor_slug(input: &str) -> String {
    let lowered = js_trim(input).to_lowercase();
    let kept = DROPPED.replace_all(&lowered, "");
    let dashed = WHITE_RUN.replace_all(&kept, "-");
    DASH_RUN.replace_all(&dashed, "-").into_owned()
}

/// A `domain:` reference as the editor writes it: the domain note's own address
/// (`domains/inquiry-processing`) with only its last part made a slug, slashes and a `.md` at the
/// ends dropped. A bare name stays bare, since its folder may not exist; a last part with no letter
/// or digit is kept as written. Empty for an empty input.
pub fn editor_domain_ref(input: &str) -> String {
    let trimmed = js_trim(input).trim_matches('/');
    let trimmed = match trimmed.len().checked_sub(3) {
        Some(at)
            if trimmed
                .get(at..)
                .is_some_and(|end| end.eq_ignore_ascii_case(".md")) =>
        {
            trimmed.get(..at).unwrap_or_default()
        }
        _ => trimmed,
    };
    if trimmed.is_empty() {
        return String::new();
    }
    let mut segments: Vec<&str> = trimmed
        .split('/')
        .map(js_trim)
        .filter(|segment| !segment.is_empty())
        .collect();
    let tail_written = segments.pop().unwrap_or(trimmed);
    let made = editor_slug(tail_written);
    let made = made.trim_matches('-');
    let tail = if made.is_empty() { tail_written } else { made };
    if segments.is_empty() {
        tail.to_string()
    } else {
        format!("{}/{tail}", segments.join("/"))
    }
}

/// The folder the editor creates a node of `kind` in: `capabilities`, `elements`, `domains`,
/// `projects`, or the kind with an `s`.
pub fn editor_kind_folder(kind: &str) -> String {
    match kind {
        "capability" => "capabilities".to_string(),
        "element" => "elements".to_string(),
        "domain" => "domains".to_string(),
        "project" => "projects".to_string(),
        other => format!("{other}s"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Each title and the slug the TypeScript rule (`slugify.ts`) gave it under Node 24.
    const SLUGS: &[(&str, &str)] = &[
        ("Pay: by card", "pay-by-card"),
        ("  Hello  World  ", "hello-world"),
        ("결제 흐름", "결제-흐름"),
        ("ΟΔΟΣ", "οδος"),
        ("Ünïcödé — Straße", "ünïcödé-straße"),
        ("a--b", "a-b"),
        ("-x-", "-x-"),
        ("C++ / Rust", "c-rust"),
        ("नमस्ते दुनिया", "नमसत-दनय"),
        ("e\u{301}clair", "eclair"),
        ("\u{FEFF}bom\u{85}nel", "bomnel"),
        ("İstanbul", "istanbul"),
        ("١٢٣ abc", "١٢٣-abc"),
        ("tab\there", "tab-here"),
        ("日本語のテキスト", "日本語のテキスト"),
        ("", ""),
        ("!!!", ""),
        ("x\u{A0}y", "x-y"),
        ("Ⅻ roman", "ⅻ-roman"),
        ("ⓐ circled", "-circled"),
    ];

    #[test]
    fn every_title_gets_the_slug_the_typescript_rule_gave_it() {
        for (title, slug) in SLUGS {
            assert_eq!(editor_slug(title), *slug, "{title:?}");
        }
    }

    #[test]
    fn a_domain_reference_keeps_its_folder_and_slugs_its_last_part() {
        let cases = [
            ("Billing", "billing"),
            ("domains/Inquiry Processing", "domains/inquiry-processing"),
            ("/domains/x.md/", "domains/x"),
            ("a/ /b", "a/b"),
            ("!!!", "!!!"),
            ("folder/!!!", "folder/!!!"),
            ("  ", ""),
            ("domains/billing.MD", "domains/billing"),
        ];
        for (written, expected) in cases {
            assert_eq!(editor_domain_ref(written), expected, "{written:?}");
        }
    }

    #[test]
    fn a_kind_names_its_folder() {
        assert_eq!(editor_kind_folder("capability"), "capabilities");
        assert_eq!(editor_kind_folder("document"), "documents");
        assert_eq!(editor_kind_folder("project"), "projects");
    }
}
