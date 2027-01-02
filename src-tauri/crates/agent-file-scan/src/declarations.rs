//! The text a rule, Git hook, check script or workflow writes about where it applies, quoted so a
//! reader can judge it. Where an agent file stands is never read as its scope.

use std::borrow::Borrow;
use std::sync::LazyLock;

use answer_format::whitespace::trim;
use regex::Regex;
use serde::Serialize;
use vault_document::Document;
use vault_document::frontmatter::Value;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "kebab-case")]
pub enum DeclarationOrigin {
    Rule,
    GitHook,
    Script,
    Workflow,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct ScopeDeclaration {
    pub id: String,
    pub origin: DeclarationOrigin,
    /// Quoted from the file; empty for a rule with no `paths:`, which loads every session.
    pub declaration: String,
}

/// `.` in these patterns, as `[^\n\r\u{2028}\u{2029}]`, stops where a JavaScript `.` does.
fn pattern(source: &str) -> Regex {
    Regex::new(source).expect("a scope pattern of this module is a valid literal")
}

static LIST_ITEM: LazyLock<Regex> =
    LazyLock::new(|| pattern(r"\A[ \t]+-[ \t]*([^\n\r\u{2028}\u{2029}]+?)[ \t]*\z"));
static ANCHORED: LazyLock<Regex> = LazyLock::new(|| {
    pattern(r"\^\(?([A-Za-z0-9_][A-Za-z0-9_.\\\-]*(?:\|[A-Za-z0-9_][A-Za-z0-9_.\\\-]*)*)\)?/")
});
static QUOTED: LazyLock<Regex> =
    LazyLock::new(|| pattern(r#"["']([A-Za-z0-9_][A-Za-z0-9_.\-]*(?:/[A-Za-z0-9_.*\-]+)+/?)["']"#));
static WORKFLOW_LIST: LazyLock<Regex> = LazyLock::new(|| {
    pattern(
        r"(?m)(?:^|[\r\u{2028}\u{2029}])[ \t]+paths:[ \t]*\r?\n((?:[ \t]+-[ \t]*[^\n\r\u{2028}\u{2029}]*\r?\n?)+)",
    )
});

/// One quote mark off each end, matched or not.
fn without_quotes(text: &str) -> &str {
    let text = text.strip_prefix(['"', '\'']).unwrap_or(text);
    text.strip_suffix(['"', '\'']).unwrap_or(text)
}

fn items(block: &str) -> impl Iterator<Item = &str> {
    block
        .split('\n')
        // Git for Windows writes a checkout's lines with one.
        .map(|line| line.strip_suffix('\r').unwrap_or(line))
        .filter_map(|line| Some(LIST_ITEM.captures(line)?.get(1)?.as_str()))
}

/// The parts of `globs` between the commas outside `{…}`: `src/*.{ts,tsx}` is one glob.
fn split_outside_braces(globs: &str) -> impl Iterator<Item = &str> {
    let mut open_braces = 0_usize;
    globs.split(move |character| {
        match character {
            '{' => open_braces += 1,
            '}' => open_braces = open_braces.saturating_sub(1),
            _ => {}
        }
        character == ',' && open_braces == 0
    })
}

/// The globs of a rule's `paths:`, as a list or on its line, in order; none means it always
/// loads. O(text).
pub fn rule_globs(text: &str) -> Vec<String> {
    let document = Document::from_text(text);
    let globs: Vec<&str> = match document.frontmatter().get("paths") {
        Some(Value::List(globs)) => globs.iter().map(String::as_str).collect(),
        Some(Value::Text(globs)) => split_outside_braces(globs).collect(),
        _ => Vec::new(),
    };
    globs
        .into_iter()
        .map(|glob| without_quotes(trim(glob)))
        .filter(|glob| !glob.is_empty())
        .map(str::to_owned)
        .collect()
}

/// A glob's folders before its first wildcard segment (`src/**` is `src`).
fn literal_prefix(glob: &str) -> String {
    glob.split('/')
        .take_while(|segment| !segment.contains(['*', '?', '[', ']', '{', '}']))
        .filter(|segment| !segment.is_empty() && *segment != ".")
        .collect::<Vec<_>>()
        .join("/")
}

/// The anchored filters (`^src/`) and quoted paths a script writes, each once; it over-collects.
/// O(text) and the few scopes it finds.
pub fn script_path_scopes(text: &str) -> Vec<String> {
    let mut scopes: Vec<String> = Vec::new();
    let mut add = |scope: String| {
        if !scope.is_empty() && !scopes.contains(&scope) {
            scopes.push(scope);
        }
    };
    for alternatives in ANCHORED
        .captures_iter(text)
        .filter_map(|found| found.get(1))
    {
        for alternative in alternatives.as_str().split('|') {
            add(alternative.replace('\\', ""));
        }
    }
    for path in QUOTED.captures_iter(text).filter_map(|found| found.get(1)) {
        let scope = literal_prefix(path.as_str());
        if scope.contains('/') {
            add(scope);
        }
    }
    scopes
}

/// The `paths:` filters of a workflow's triggers, above `jobs:`; a job's own text is never read as
/// a filter. O(text).
pub fn workflow_path_filters(yaml: &str) -> Vec<&str> {
    let triggers = yaml.split("\njobs:").next().unwrap_or_default();
    WORKFLOW_LIST
        .captures_iter(triggers)
        .filter_map(|found| found.get(1))
        .flat_map(|block| items(block.as_str()))
        .map(without_quotes)
        .collect()
}

/// `paths: a · b`, or nothing for no filter.
pub(crate) fn paths_line<Glob: Borrow<str>>(globs: &[Glob]) -> String {
    if globs.is_empty() {
        String::new()
    } else {
        format!("paths: {}", globs.join(" · "))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_rule_is_scoped_by_every_way_its_paths_are_written() {
        for (written, globs) in [
            ("paths:\n- \"src/**\"\n- app/**", &["src/**", "app/**"][..]),
            ("paths:\n  # the screens\n  - src/**", &["src/**"]),
            ("paths:\n  - src/**\n\n  - app/**", &["src/**", "app/**"]),
            (
                "paths: src/**/*.{ts,tsx}, app/**",
                &["src/**/*.{ts,tsx}", "app/**"],
            ),
            ("paths: [src/**, \"app/**\"]", &["src/**", "app/**"]),
            ("description: always", &[]),
        ] {
            let text = format!("---\n{written}\n---\n\n# Rule\n");
            assert_eq!(rule_globs(&text), globs, "{text:?}");
            let windows = text.replace('\n', "\r\n");
            assert_eq!(rule_globs(&windows), globs, "{windows:?}");
        }
    }
}
