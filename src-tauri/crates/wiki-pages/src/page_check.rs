//! One wiki page against its contract: no `kind:`, the required fields, a list for `describes:`,
//! the five sections in order, a citation on every fact, and every citation well formed, declared
//! and (when the folder's sources are known) present. Pure and linear: one parse, one pass per
//! section, one lookup per citation.

use std::collections::{HashMap, HashSet};

use answer_format::whitespace::trim;
use icu_normalizer::ComposingNormalizerBorrowed;
use vault_document::Document;
use vault_document::frontmatter::{Frontmatter, Value};

use crate::concept_index::{ConceptIndex, Named};
use crate::page_links::page_links;
use crate::problem::Problem;
use crate::wiki_template::{
    REQUIRED_FIELDS, SECTION_ORDER, WIKI_SOURCES_DIR, citation_shaped, cited_places, has_citation,
    is_whole_citation,
};

/// One source a page's body cites, and where in it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CitedSource {
    pub path: String,
    /// The distinct anchors, in the order the body cites them.
    pub anchors: Vec<String>,
}

/// Each source once, in whichever Unicode form a citation spells it. O(citations).
fn cited_in(body: &str) -> Vec<CitedSource> {
    let mut cited: Vec<CitedSource> = Vec::new();
    let mut at: HashMap<String, usize> = HashMap::new();
    let mut seen: HashSet<(usize, &str)> = HashSet::new();
    for (path, anchor) in cited_places(body) {
        let index = *at.entry(recorded_path(path)).or_insert_with_key(|path| {
            cited.push(CitedSource {
                path: path.clone(),
                anchors: Vec::new(),
            });
            cited.len() - 1
        });
        if seen.insert((index, anchor))
            && let Some(source) = cited.get_mut(index)
        {
            source.anchors.push(anchor.to_string());
        }
    }
    cited
}

/// What judging one page found, and the facts the folder is judged from.
pub struct PageCheck {
    pub problems: Vec<Problem>,
    /// The distinct declared sources, the first being the primary.
    pub sources: Vec<String>,
    /// Each distinct link target with the file line it first appears on.
    pub links: Vec<(String, usize)>,
}

fn is_fence(line: &str) -> bool {
    let rest = line.trim_start_matches(answer_format::whitespace::is_whitespace);
    rest.starts_with("```") || rest.starts_with("~~~")
}

/// Sources a page names, as [`recorded_path`] reads each: a list, or one non-blank text.
fn declared_sources(frontmatter: &Frontmatter) -> Vec<String> {
    match frontmatter.get("sources") {
        Some(Value::List(items)) => items.iter().map(|item| recorded_path(item)).collect(),
        Some(Value::Text(text)) if !trim(text).is_empty() => vec![recorded_path(text)],
        _ => Vec::new(),
    }
}

fn distinct(items: &[String]) -> Vec<String> {
    let mut kept: Vec<String> = Vec::new();
    for item in items {
        if !kept.contains(item) {
            kept.push(item.clone());
        }
    }
    kept
}

struct Section {
    title: String,
    /// The file line of the heading.
    line: usize,
}

/// Level-2 headings in order. The line that opens a fence is skipped; the one that closes it is
/// read as an ordinary line.
fn read_sections(lines: &[&str], offset: usize) -> Vec<Section> {
    let mut found = Vec::new();
    let mut in_fence = false;
    for (index, line) in lines.iter().enumerate() {
        if is_fence(line) {
            in_fence = !in_fence;
        }
        if in_fence {
            continue;
        }
        let Some(rest) = line.strip_prefix("##") else {
            continue;
        };
        let spaced = rest.trim_start_matches(answer_format::whitespace::is_whitespace);
        if spaced.len() == rest.len() || trim(spaced).is_empty() {
            continue;
        }
        found.push(Section {
            title: trim(spaced).to_string(),
            line: offset + index + 1,
        });
    }
    found
}

struct Bullet {
    text: String,
    line: usize,
}

/// The bullets under `title`; a wrapped bullet continues on indented lines and the citation sits
/// on the last of them, so the whole item is judged.
fn section_bullets(
    lines: &[&str],
    offset: usize,
    sections: &[Section],
    title: &str,
) -> Vec<Bullet> {
    let Some(at) = sections.iter().position(|section| section.title == title) else {
        return Vec::new();
    };
    let start = sections.get(at).map_or(0, |section| section.line - offset);
    let end = sections
        .get(at + 1)
        .map_or(usize::MAX, |next| next.line - offset - 1);
    let mut bullets: Vec<Bullet> = Vec::new();
    let mut in_fence = false;
    let mut index = start;
    while index < lines.len() && index <= end {
        let line = lines.get(index).copied().unwrap_or_default();
        index += 1;
        if is_fence(line) {
            in_fence = !in_fence;
        }
        if in_fence {
            continue;
        }
        let indented = line
            .chars()
            .next()
            .is_some_and(answer_format::whitespace::is_whitespace);
        let unindented = line.trim_start_matches(answer_format::whitespace::is_whitespace);
        let is_bullet = unindented.strip_prefix(['-', '*']).is_some_and(|rest| {
            let spaced = rest.trim_start_matches(answer_format::whitespace::is_whitespace);
            spaced.len() < rest.len() && !spaced.is_empty()
        });
        if is_bullet {
            bullets.push(Bullet {
                text: line.to_string(),
                line: offset + index,
            });
        } else if indented
            && !unindented.is_empty()
            && let Some(last) = bullets.last_mut()
        {
            last.text.push('\n');
            last.text.push_str(line);
        }
    }
    bullets
}

/// A path a page records or cites, as every list of the folder's files names it: trimmed and
/// composed, since a page written on macOS may spell Hangul decomposed.
pub fn recorded_path(text: &str) -> String {
    ComposingNormalizerBorrowed::new_nfc()
        .normalize(trim(text))
        .into_owned()
}

fn describes_problems(entries: &[String], concepts: &ConceptIndex<'_>) -> Vec<Problem> {
    let mut seen: HashSet<String> = HashSet::new();
    let mut problems = Vec::new();
    for entry in entries {
        let named = concepts.resolve(entry);
        if matches!(named, Named::Concept(_)) {
            continue;
        }
        let target = recorded_path(entry);
        if !seen.insert(target.clone()) {
            continue;
        }
        let message = match named {
            Named::Ambiguous => format!(
                "`{target}` under `describes:` matches more than one document by its last part, so it names no one concept. Write the concept's full slug."
            ),
            Named::Missing => format!(
                "`{target}` under `describes:` names no concept in this folder. Remove it, or name a concept that exists by its slug."
            ),
            _ => format!(
                "`{target}` under `describes:` is a wiki page or the vault README, not a concept. `describes:` names `kind:` nodes only."
            ),
        };
        problems.push(Problem::new(
            "describes-target-missing",
            message,
            None,
            "describes-target-missing",
            vec![("target", target)],
        ));
    }
    problems
}

fn truncation_problems(frontmatter: &Frontmatter, declared: &HashSet<&str>) -> Vec<Problem> {
    if !frontmatter.contains_key("sources_truncated") {
        return Vec::new();
    }
    let listed: Option<Vec<String>> = match frontmatter.get("sources_truncated") {
        Some(Value::List(items)) => Some(items.iter().map(|item| recorded_path(item)).collect()),
        Some(Value::Text(text)) if !trim(text).is_empty() => Some(vec![recorded_path(text)]),
        _ => None,
    };
    let Some(listed) = listed else {
        return vec![Problem::new(
            "bad-truncation-record",
            "`sources_truncated:` is a list of the paths in `sources:` that were read only in part. This value is not a list of paths, so it records no boundary at all.",
            None,
            "bad-truncation-record-shape",
            Vec::new(),
        )];
    };
    listed
        .into_iter()
        .filter(|path| !declared.contains(path.as_str()))
        .map(|path| {
            Problem::new(
                "bad-truncation-record",
                format!("`{path}` is under `sources_truncated:` but not under `sources:`. The key says which of this page's own sources stop short, so a path the page does not cite names a boundary no reader can place."),
                None,
                "bad-truncation-record-path",
                vec![("path", path)],
            )
        })
        .collect()
}

fn section_order_problem(sections: &[Section]) -> Option<Problem> {
    let found: Vec<&str> = sections
        .iter()
        .map(|section| section.title.as_str())
        .collect();
    let in_expected: Vec<&str> = found
        .iter()
        .copied()
        .filter(|title| SECTION_ORDER.contains(title))
        .collect();
    if in_expected == SECTION_ORDER {
        return None;
    }
    let missing: Vec<&str> = SECTION_ORDER
        .iter()
        .copied()
        .filter(|title| !found.contains(title))
        .collect();
    if missing.is_empty() {
        let expected = SECTION_ORDER.join(" \u{2192} ");
        let seen = in_expected.join(" \u{2192} ");
        return Some(Problem::new(
            "section-order",
            format!("The five sections must appear in this order: {expected}. Found: {seen}."),
            None,
            "section-order-sequence",
            vec![("expected", expected), ("found", seen)],
        ));
    }
    let headings: Vec<String> = SECTION_ORDER
        .iter()
        .map(|title| format!("## {title}"))
        .collect();
    let missing = missing.join(", ");
    Some(Problem::new(
        "section-order",
        format!(
            "The page needs all five sections in order ({}). Missing: {missing}. An empty section is kept, not dropped \u{2014} it says \"nothing here\", which a missing one does not.",
            headings.join(", ")
        ),
        None,
        "section-order-missing",
        vec![("missing", missing)],
    ))
}

/// What one version of a page gives every later judgement. The problems no folder input changes
/// are kept apart from what the folder decides, so a new concept or source judges a page again
/// without its text.
#[derive(Debug, Clone)]
pub struct PageFacts {
    /// The problems named before those of `describes:`.
    head: Vec<Problem>,
    /// The entries under `describes:`, empty when it is no list.
    pub describes: Vec<String>,
    tail: Vec<Problem>,
    /// Each distinct cited path in the order the body cites them.
    pub cited: Vec<CitedSource>,
    /// The distinct declared sources, the first being the primary.
    pub sources: Vec<String>,
    /// Each distinct link target with the file line it first appears on.
    pub links: Vec<(String, usize)>,
}

impl PageFacts {
    /// One parse and one pass per section. O(page bytes).
    pub fn read(raw: &str) -> Self {
        read_page(raw)
    }

    /// The page's problems in one folder. `known_sources`, given, makes a citation of a path
    /// nobody has a problem; omitted, citations are checked against the page's own `sources:` only.
    /// `concepts`, given, makes each `describes:` entry name a `kind:` node; omitted, `describes:`
    /// is not checked. O(problems + entries + cited paths).
    pub fn problems(
        &self,
        known_sources: Option<&HashSet<String>>,
        concepts: Option<&ConceptIndex<'_>>,
    ) -> Vec<Problem> {
        let mut problems = self.head.clone();
        if let Some(concepts) = concepts {
            problems.extend(describes_problems(&self.describes, concepts));
        }
        problems.extend(self.tail.iter().cloned());
        problems.extend(self.cited_problems(known_sources));
        problems
    }

    fn cited_problems<'a>(
        &'a self,
        known_sources: Option<&'a HashSet<String>>,
    ) -> impl Iterator<Item = Problem> + 'a {
        let declared: HashSet<&str> = self.sources.iter().map(String::as_str).collect();
        self.cited.iter().filter_map(move |CitedSource { path, .. }| {
            let absent = known_sources.is_some_and(|known| !known.contains(path));
            if !absent && declared.contains(path.as_str()) {
                return None;
            }
            let (message, key) = if absent {
                (
                    format!(
                        "`{path}` is cited but is not in this folder. A citation a reader cannot open is not a citation."
                    ),
                    "citation-target-missing-folder",
                )
            } else {
                (
                    format!(
                        "`{path}` is cited but is not listed in this page's `sources:`. Add it there with its sha256, or fix the citation."
                    ),
                    "citation-target-missing-sources",
                )
            };
            Some(Problem::new(
                "citation-target-missing",
                message,
                None,
                key,
                vec![("path", path.clone())],
            ))
        })
    }
}

#[expect(
    clippy::implicit_hasher,
    reason = "every caller passes the default hasher; a hasher parameter would add nothing"
)]
/// [`PageFacts::read`] and [`PageFacts::problems`] for a page judged once.
pub fn check_page(
    raw: &str,
    known_sources: Option<&HashSet<String>>,
    concepts: Option<&ConceptIndex<'_>>,
) -> PageCheck {
    let facts = PageFacts::read(raw);
    PageCheck {
        problems: facts.problems(known_sources, concepts),
        sources: facts.sources,
        links: facts.links,
    }
}

/// A mark shaped like a citation that names no place, and the file line it starts on.
struct UnreadMark {
    text: String,
    line: usize,
}

/// A malformed citation is reported, or `[[src:plan.pdf]]` reads as prose and an ungrounded claim
/// passes the fact check. Fenced text is quoted: a page may show a wrong citation to explain it.
fn unread_marks(body: &str, body_lines: &[&str], frontmatter_lines: usize) -> Vec<UnreadMark> {
    if !body.contains("src:") {
        return Vec::new();
    }
    // A fenced line is left blank, so no mark is read in it or across it.
    let mut unfenced = String::with_capacity(body.len());
    let mut in_fence = false;
    for line in body_lines {
        let fence = is_fence(line);
        in_fence ^= fence;
        if !fence && !in_fence {
            unfenced.push_str(line);
        }
        unfenced.push('\n');
    }
    let mut marks = Vec::new();
    let (mut counted_to, mut line) = (0, frontmatter_lines + 1);
    for (start, whole) in citation_shaped(&unfenced) {
        line += unfenced
            .get(counted_to..start)
            .map_or(0, |passed| passed.matches('\n').count());
        counted_to = start;
        if !is_whole_citation(whole) {
            marks.push(UnreadMark {
                text: whole.to_string(),
                line,
            });
        }
    }
    marks
}

fn unread_mark_problem(mark: UnreadMark) -> Problem {
    let UnreadMark { text: whole, line } = mark;
    let line = Some(line);
    if whole.contains('\n') {
        let whole = whole.lines().map(str::trim).collect::<Vec<_>>().join(" ");
        return Problem::new(
            "bad-citation",
            format!(
                "`{whole}` is broken over two lines, so no reader finds the place it names. Write the whole `[[src:{WIKI_SOURCES_DIR}/<path>#<anchor>]]` on one line."
            ),
            line,
            "bad-citation-broken",
            vec![("text", whole)],
        );
    }
    let message = format!(
        "`{whole}` is not a citation this format can resolve. The shape is `[[src:{WIKI_SOURCES_DIR}/<path>#<anchor>]]`, where the anchor is p<n>, s<n>, s<n>r<n>, r<n>, l<n>, or h:<heading-slug>."
    );
    match in_small_letters(&whole) {
        Some(right) => Problem::new(
            "bad-citation",
            format!("{message} Its place is written in capitals: write `{right}`."),
            line,
            "bad-citation-capitals",
            vec![("text", whole), ("right", right)],
        ),
        None => Problem::new(
            "bad-citation",
            message,
            line,
            "bad-citation",
            vec![("text", whole)],
        ),
    }
}

fn read_page(raw: &str) -> PageFacts {
    let document = Document::from_text(raw);
    let frontmatter = document.frontmatter();
    let body_range = document.body_range();
    let body = raw.get(body_range.clone()).unwrap_or_default();
    let frontmatter_lines = if raw.starts_with("---") {
        raw.get(..body_range.start)
            .map_or(0, |head| head.matches('\n').count())
    } else {
        0
    };
    let body_lines: Vec<&str> = body.split('\n').collect();
    let mut problems: Vec<Problem> = Vec::new();

    if frontmatter.contains_key("kind") {
        problems.push(Problem::new(
            "kind-present",
            "A wiki page must not carry `kind:`. That key is what puts a document in the graph, and a wiki page is a write-up about sources, not a reviewed concept. Remove it, or move the file out of `wiki/` if it really is a node.",
            None,
            "kind-present",
            Vec::new(),
        ));
    }
    for field in &REQUIRED_FIELDS {
        if !frontmatter.contains_key(field.key) {
            problems.push(Problem::new(
                format!("missing-field:{}", field.key),
                format!("`{}:` is missing. {}", field.key, field.description),
                None,
                "missing-field",
                vec![("field", field.key.to_string())],
            ));
        }
    }
    if frontmatter.contains_key("describes") && frontmatter.list("describes").is_none() {
        problems.push(Problem::new(
            "bad-describes",
            "`describes:` is not a list. Write each concept's slug as a list item (`describes:` then `  - capabilities/<name>`), or `describes: []` when no concept fits. A single value is not read as a link, and a rename cannot rewrite it.",
            None,
            "bad-describes",
            Vec::new(),
        ));
    }
    let describes = frontmatter.list("describes").unwrap_or_default().to_vec();
    let head = std::mem::take(&mut problems);

    let sections = read_sections(&body_lines, frontmatter_lines);
    problems.extend(section_order_problem(&sections));

    let declared_list = declared_sources(frontmatter);
    let declared: HashSet<&str> = declared_list.iter().map(String::as_str).collect();
    problems.extend(truncation_problems(frontmatter, &declared));

    let unread = unread_marks(body, &body_lines, frontmatter_lines);
    for bullet in section_bullets(&body_lines, frontmatter_lines, &sections, "Facts") {
        let last_line = bullet.line + bullet.text.matches('\n').count();
        // A mark that cannot be read is named as that below, not as a fact with no source.
        if !has_citation(&bullet.text)
            && !unread
                .iter()
                .any(|mark| (bullet.line..=last_line).contains(&mark.line))
        {
            problems.push(Problem::new(
                "uncited-fact",
                "Every bullet under `## Facts` ends in at least one citation (`[[src:sources/<file>#p12]]`). A claim a reader cannot check against one place in one document belongs under `## Not in sources`.",
                Some(bullet.line),
                "uncited-fact",
                Vec::new(),
            ));
        }
    }

    problems.extend(unread.into_iter().map(unread_mark_problem));

    PageFacts {
        head,
        describes,
        tail: problems,
        cited: cited_in(body),
        sources: distinct(&declared_list),
        links: page_links(body, frontmatter_lines),
    }
}

/// The citation as it should read, when only the capitals of its place (`#L3`) keep it from being one.
fn in_small_letters(citation: &str) -> Option<String> {
    let (path, place) = citation.rsplit_once('#')?;
    let right = format!("{path}#{}", place.to_ascii_lowercase());
    is_whole_citation(&right).then_some(right)
}

#[cfg(test)]
mod tests {
    use super::*;

    const FIT: &str = "---\ntitle: Plan\ncreated_by: human\ncompiled_at: 2026-01-01T00:00:00Z\nsources:\n  - sources/notes.md\nsource_hash:\n  sources/notes.md: abc\nstatus: draft\nsummary: A plan.\n---\n\n## Summary\n\nx\n\n## Facts\n\n- A claim. [[src:sources/notes.md#p1]]\n\n## Decisions\n\n## Open questions\n\n## Not in sources\n";

    fn codes(raw: &str) -> Vec<String> {
        check_page(raw, None, None)
            .problems
            .into_iter()
            .map(|problem| problem.code)
            .collect()
    }

    #[test]
    fn each_cited_source_carries_its_distinct_places_in_the_order_cited() {
        let raw = "A [[src:sources/a.md#l3]] b [[src:sources/b.md#p1]] c [[src:sources/a.md#l3]] d [[src:sources/a.md#h:fees]] e [[src:sources/a.md]]";
        let cited = PageFacts::read(raw).cited;
        let told: Vec<(&str, Vec<&str>)> = cited
            .iter()
            .map(|one| {
                (
                    &*one.path,
                    one.anchors.iter().map(|anchor| &**anchor).collect(),
                )
            })
            .collect();
        assert_eq!(
            told,
            [
                ("sources/a.md", vec!["l3", "h:fees"]),
                ("sources/b.md", vec!["p1"])
            ]
        );
    }

    #[test]
    fn a_page_that_follows_the_template_has_no_problem() {
        assert_eq!(codes(FIT), Vec::<String>::new());
    }

    #[test]
    fn an_uncited_fact_a_bad_citation_and_a_kind_are_each_named_with_their_line() {
        let broken = FIT
            .replace("title: Plan\n", "title: Plan\nkind: element\n")
            .replace(
                "- A claim. [[src:sources/notes.md#p1]]",
                "- A claim.\n- Another. [[src:plan.pdf]]",
            );
        let check = check_page(&broken, None, None);
        let found: Vec<(&str, Option<usize>)> = check
            .problems
            .iter()
            .map(|problem| (problem.code.as_str(), problem.line))
            .collect();
        assert_eq!(
            found,
            [
                ("kind-present", None),
                ("uncited-fact", Some(20)),
                ("bad-citation", Some(21)),
            ]
        );
    }

    #[test]
    fn a_citation_broken_over_two_lines_is_one_fault_wherever_it_breaks() {
        const WHOLE: &str = "[[src:sources/notes.md#p1]]";
        for broken in [
            "[[src:sources/notes.md\n  #p1]]",
            "[[src:\n  sources/notes.md]]",
            "[[src:\n  sources/notes.md#p1]]",
            "[[src:sources/refund\n  policy.md]]",
            "[[src:sources/refund\r\n  policy.md#p1]]",
            "[[src:sources/notes.md#\n  p1]]",
            "[[src:sources/notes.md#p1\n  ]]",
            "[[src:sources/notes.md#p1]\n  ]",
            "[\n  [src:sources/notes.md#p1]]",
            // A next line that is not indented is still the bullet's in Markdown.
            "[[src:\nsources/notes.md#p1]]",
        ] {
            let check = check_page(&FIT.replace(WHOLE, broken), None, None);
            let [problem] = check.problems.as_slice() else {
                panic!("{broken:?}: one fault, not {:?}", check.problems);
            };
            let told = (problem.code.as_str(), problem.line);
            assert_eq!(told, ("bad-citation", Some(19)), "{broken:?}");
            let detail = problem.detail.as_ref().unwrap();
            assert_eq!(detail.key, "bad-citation-broken");
            assert!(!problem.message.contains('\n'), "{broken:?}");
        }
    }

    #[test]
    fn a_broken_citation_is_named_outside_the_facts_and_never_in_quoted_text() {
        let broken = "[[src:sources/notes.md\n#p1]]";
        let decided = FIT.replace(
            "## Decisions\n",
            &format!("## Decisions\n\n- So. {broken}\n"),
        );
        assert_eq!(codes(&decided), ["bad-citation"]);
        let quoted = FIT.replace(
            "## Decisions\n",
            &format!("## Decisions\n\n```\n{broken}\n```\n"),
        );
        assert_eq!(codes(&quoted), Vec::<String>::new());
        let two_paragraphs = FIT.replace("## Decisions\n", "## Decisions\n\n[[src:\n\nx]]\n");
        assert_eq!(codes(&two_paragraphs), Vec::<String>::new());
    }

    #[test]
    fn a_place_in_capitals_is_one_fault_that_says_how_to_write_it() {
        let check = check_page(&FIT.replace("#p1", "#L3"), None, None);
        let [problem] = check.problems.as_slice() else {
            panic!("one fault, not {:?}", check.problems);
        };
        assert_eq!(
            (problem.code.as_str(), problem.line),
            ("bad-citation", Some(19))
        );
        let detail = problem.detail.as_ref().unwrap();
        assert_eq!(detail.key, "bad-citation-capitals");
        assert!(
            problem
                .message
                .ends_with("write `[[src:sources/notes.md#l3]]`.")
        );
    }

    /// macOS tools leave Hangul decomposed: a page may cite, declare and mark a source as cut short
    /// in either form, each in its own, and it is one source.
    #[test]
    fn a_source_is_one_in_either_form_of_its_name() {
        const COMPOSED: &str = "sources/\u{d68c}\u{c758}.md";
        const DECOMPOSED: &str = "sources/\u{1112}\u{116c}\u{110b}\u{1174}.md";
        let known: HashSet<String> = HashSet::from([COMPOSED.to_string()]);
        for declared in [COMPOSED, DECOMPOSED] {
            for cited in [COMPOSED, DECOMPOSED] {
                let page = FIT
                    .replace("[[src:sources/notes.md", &format!("[[src:{cited}"))
                    .replace("sources/notes.md", declared)
                    .replace(
                        "status: draft\n",
                        &format!("sources_truncated:\n  - {cited}\nstatus: draft\n"),
                    )
                    .replace(
                        "## Decisions\n",
                        &format!("## Decisions\n\n- So. [[src:{COMPOSED}#p1]]\n"),
                    );
                let check = check_page(&page, Some(&known), None);
                assert!(
                    check.problems.is_empty(),
                    "{declared:?} {cited:?}: {:?}",
                    check.problems
                );
                assert_eq!(check.sources, [COMPOSED]);
                assert_eq!(PageFacts::read(&page).cited.len(), 1);
            }
        }
    }

    #[test]
    fn a_cited_source_the_folder_lacks_is_named_once_however_often_it_is_cited() {
        let twice = FIT.replace(
            "## Decisions\n",
            "## Decisions\n\n- Again. [[src:sources/notes.md#p2]]\n",
        );
        let known: HashSet<String> = HashSet::new();
        let check = check_page(&twice, Some(&known), None);
        let missing: Vec<&str> = check.problems.iter().map(|p| p.code.as_str()).collect();
        assert_eq!(missing, ["citation-target-missing"]);
    }

    #[test]
    fn sections_out_of_order_or_missing_are_two_different_sentences() {
        let swapped = FIT
            .replace("## Facts", "## Tmp")
            .replace("## Decisions", "## Facts")
            .replace("## Tmp", "## Decisions");
        assert_eq!(
            check_page(&swapped, None, None).problems[0]
                .detail
                .as_ref()
                .map(|d| d.key),
            Some("section-order-sequence")
        );
        let dropped = FIT.replace("## Not in sources\n", "");
        assert_eq!(
            check_page(&dropped, None, None).problems[0]
                .detail
                .as_ref()
                .map(|d| d.key),
            Some("section-order-missing")
        );
    }
}
