//! The text a rule, Git hook, check script or workflow writes about where it applies, quoted so a
//! reader can judge it. Where an agent file stands is never read as its scope.

use std::sync::LazyLock;

use answer_format::whitespace::trim;
use regex::Regex;
use serde::Serialize;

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

static FRONTMATTER: LazyLock<Regex> = LazyLock::new(|| pattern(r"\A---\n((?s:.*?))\n---"));
static RULE_LIST: LazyLock<Regex> = LazyLock::new(|| {
    pattern(
        r"(?m)(?:^|[\r\u{2028}\u{2029}])paths:[ \t]*\n((?:[ \t]+-[ \t]*[^\n\r\u{2028}\u{2029}]*\n?)+)",
    )
});
static RULE_INLINE: LazyLock<Regex> = LazyLock::new(|| {
    pattern(
        r"(?m)(?:^|[\r\u{2028}\u{2029}])paths:[ \t]*([^\s\u{feff}][^\n\r\u{2028}\u{2029}]*?)[ \t]*(?:$|[\r\u{2028}\u{2029}])",
    )
});
static LIST_ITEM: LazyLock<Regex> =
    LazyLock::new(|| pattern(r"\A[ \t]+-[ \t]*([^\n\r\u{2028}\u{2029}]+?)[ \t]*\z"));
static ANCHORED: LazyLock<Regex> = LazyLock::new(|| {
    pattern(r"\^\(?([A-Za-z0-9_][A-Za-z0-9_.\\\-]*(?:\|[A-Za-z0-9_][A-Za-z0-9_.\\\-]*)*)\)?/")
});
static QUOTED: LazyLock<Regex> =
    LazyLock::new(|| pattern(r#"["']([A-Za-z0-9_][A-Za-z0-9_.\-]*(?:/[A-Za-z0-9_.*\-]+)+/?)["']"#));
static WORKFLOW_LIST: LazyLock<Regex> = LazyLock::new(|| {
    pattern(
        r"(?m)(?:^|[\r\u{2028}\u{2029}])[ \t]+paths:[ \t]*\n((?:[ \t]+-[ \t]*[^\n\r\u{2028}\u{2029}]*\n?)+)",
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
        .filter_map(|line| Some(LIST_ITEM.captures(line)?.get(1)?.as_str()))
}

/// The globs of a rule's `paths:`, as a list or on its line, in order; none means it always
/// loads. O(text).
pub fn rule_globs(text: &str) -> Vec<&str> {
    let Some(frontmatter) = FRONTMATTER.captures(text).and_then(|found| found.get(1)) else {
        return Vec::new();
    };
    let frontmatter = frontmatter.as_str();
    if let Some(block) = RULE_LIST
        .captures(frontmatter)
        .and_then(|found| found.get(1))
    {
        return items(block.as_str())
            .map(|item| without_quotes(trim(item)))
            .collect();
    }
    let Some(inline) = RULE_INLINE
        .captures(frontmatter)
        .and_then(|found| found.get(1))
    else {
        return Vec::new();
    };
    let list = inline.as_str();
    let list = list.strip_prefix('[').unwrap_or(list);
    let list = list.strip_suffix(']').unwrap_or(list);
    without_quotes(trim(list))
        .split(',')
        .map(|glob| without_quotes(trim(glob)))
        .filter(|glob| !glob.is_empty())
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
pub(crate) fn paths_line(globs: &[&str]) -> String {
    if globs.is_empty() {
        String::new()
    } else {
        format!("paths: {}", globs.join(" · "))
    }
}
