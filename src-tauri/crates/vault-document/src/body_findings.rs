//! What the body of a node leaves unsaid: a definition, each side of its boundary, what the writer
//! did not check, and exclusions that are really evidence limits. Advisory, never a refusal.
//!
//! The reader here is line based on purpose: a vault's bodies are short and written by agents to a
//! template, and the verdict must be the one the app's own twin of this check gives. The template
//! the starter body comes from ([`crate::starter_body`]) is what tells a filled slot from an empty
//! one.

use answer_format::code_fence::{CodeFences, FencedLine};
use std::borrow::Cow;
use std::collections::{HashMap, HashSet};
use std::sync::LazyLock;

use crate::search_text::is_letter_or_digit;
use answer_format::whitespace::{collapse_whitespace, is_line_terminator, is_whitespace, trim};

use crate::meaning_wording::{
    BoundarySide, DEFINITION_HEADINGS, EXCLUDES_HEADINGS, INCLUDES_HEADINGS, UNCERTAINTY_HEADINGS,
    boundary_missing, definition_missing, epistemic_exclusion, uncertainty_missing,
};
use crate::schema::KNOWN_KINDS;
use crate::starter_body::{META_MODEL_REFERENCE, starter_body};

/// Words of prose a definition needs: about the shortest English sentence that carries both halves
/// of a definition. Lower passes a restated title; higher accuses a terse real one.
const DEFINITION_MIN_WORDS: usize = 8;

/// Words a definition must add beyond the title; length alone cannot tell circular from terse.
const DEFINITION_MIN_NOVEL_WORDS: usize = 6;

/// Grammar words, so restating the title around them still counts as restating.
const DEFINITION_STOP_WORDS: [&str; 12] = [
    "a", "an", "the", "of", "and", "or", "for", "to", "in", "on", "is", "are",
];

/// Examples a message gives before it says "and N more".
const REFERENCE_SAMPLE_LIMIT: usize = 5;

/// One thing the body leaves unsaid: its code, what it is about, and the sentence that says it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BodyFinding {
    pub code: &'static str,
    pub message: String,
}

fn is_definition_kind(kind: &str) -> bool {
    matches!(kind, "domain" | "capability" | "element")
}

fn is_boundary_kind(kind: &str) -> bool {
    matches!(kind, "domain" | "capability")
}

fn is_epistemic_kind(kind: &str) -> bool {
    matches!(kind, "domain" | "capability" | "element" | "project")
}

/// `\s+` collapsed to one space, trimmed and lowercased.
fn fold(text: &str) -> String {
    crate::search_text::lowercase(&collapse_whitespace(text))
}

/// A list marker (`-`, `*`, `+`, `1.`, `1)`) or a blockquote caret off the start of one line.
fn strip_marker(line: &str) -> &str {
    let rest = line.trim_start_matches(is_whitespace);
    let after_marker = if let Some(rest) = rest.strip_prefix(['-', '*', '+', '>']) {
        rest
    } else {
        let digits = rest.chars().take_while(char::is_ascii_digit).count();
        match rest
            .get(digits..)
            .and_then(|after| after.strip_prefix(['.', ')']))
        {
            Some(after) if digits > 0 => after,
            _ => rest,
        }
    };
    trim(after_marker.trim_start_matches(is_whitespace))
}

/// The word tokens of a folded text, punctuation and markup dropped. Lowercasing is left to
/// `fold`, over the whole text, because a final sigma lowercases by what stands beside it.
fn word_tokens(folded: &str) -> impl Iterator<Item = &str> {
    folded
        .split(|character: char| !is_letter_or_digit(character))
        .filter(|token| !token.is_empty())
}

/// Whether a folded text holds `wanted` distinct tokens that are no stop word and not in the
/// title, so one new word repeated does not pass; stops at the `wanted`th, O(tokens read).
fn has_novel_words(folded: &str, title_words: &HashSet<&str>, wanted: usize) -> bool {
    let mut novel: HashSet<&str> = HashSet::with_capacity(wanted);
    word_tokens(folded)
        .filter(|token| !DEFINITION_STOP_WORDS.contains(token) && !title_words.contains(token))
        .any(|token| {
            novel.insert(token);
            novel.len() >= wanted
        })
}

fn word_count(text: &str) -> usize {
    text.split(is_whitespace)
        .filter(|token| token.chars().any(is_letter_or_digit))
        .count()
}

/// The starter line every template ends with; counting it would let an empty node pass on
/// boilerplate.
pub(crate) fn is_schema_furniture(line: &str) -> bool {
    // A search for the long reference costs a setup per line; a line without its `#` cannot hold it.
    line.contains('#') && line.contains(META_MODEL_REFERENCE)
}

/// What the line starts and ends with that a merge leaves in the body of the node that stays, around
/// the `path:` of the node it removed.
pub const MERGED_PATH_LINE: (&str, &str) = (
    "- Also in ",
    ", the path of a concept merged into this one.",
);

/// Whether a trimmed line is one a merge left: it names code and defines nothing.
pub fn is_merged_path_line(line: &str) -> bool {
    line.starts_with(MERGED_PATH_LINE.0) && line.ends_with(MERGED_PATH_LINE.1)
}

#[derive(Clone, Debug, PartialEq)]
struct Section {
    /// The heading as [`heading_names`] reads it, normalized once.
    named: String,
    lines: Vec<String>,
}

/// The prose before the first `##` and the sections after it. The `#` title is neither (it repeats
/// `title`), and fenced code is skipped so a `##` inside a snippet invents no section.
#[derive(Clone, Debug, PartialEq)]
struct BodySections {
    lead: Vec<String>,
    sections: Vec<Section>,
}

/// `^(#{2,6})\s+(.*)$` on a trimmed line: the heading text.
pub(crate) fn section_heading(line: &str) -> Option<&str> {
    let hashes = line
        .chars()
        .take_while(|character| *character == '#')
        .count();
    if !(2..=6).contains(&hashes) {
        return None;
    }
    let rest = line.get(hashes..)?;
    let text = rest.trim_start_matches(is_whitespace);
    (text.len() < rest.len() && !text.chars().any(is_line_terminator)).then(|| trim(text))
}

/// `^#\s+`: the title line.
pub(crate) fn is_title_line(line: &str) -> bool {
    line.strip_prefix('#')
        .and_then(|rest| rest.chars().next())
        .is_some_and(is_whitespace)
}

fn parse_sections(body: &str) -> BodySections {
    let mut lead = Vec::new();
    let mut sections: Vec<Section> = Vec::new();
    let mut in_section = false;
    let mut fences = CodeFences::default();
    for raw in body.split('\n') {
        let line = trim(raw);
        match fences.read(line) {
            FencedLine::Mark => continue,
            FencedLine::Code => {
                push_line(&mut lead, &mut sections, in_section, line);
                continue;
            }
            FencedLine::Outside => {}
        }
        if let Some(heading) = section_heading(line) {
            sections.push(Section {
                named: normalize_heading(heading),
                lines: Vec::new(),
            });
            in_section = true;
            continue;
        }
        if is_title_line(line) {
            in_section = false;
            continue;
        }
        if line.is_empty() || is_schema_furniture(line) || is_merged_path_line(line) {
            continue;
        }
        push_line(&mut lead, &mut sections, in_section, line);
    }
    BodySections { lead, sections }
}

fn push_line(lead: &mut Vec<String>, sections: &mut [Section], in_section: bool, line: &str) {
    match sections.last_mut().filter(|_| in_section) {
        Some(section) => section.lines.push(line.to_string()),
        None => lead.push(line.to_string()),
    }
}

/// A heading with markup and one trailing run of punctuation taken off, folded.
fn normalize_heading(heading: &str) -> String {
    let unmarked: String = heading
        .chars()
        .filter(|character| !matches!(character, '`' | '*' | '_' | '#'))
        .collect();
    let without_space = unmarked.trim_end_matches(is_whitespace);
    let without_punctuation = without_space.trim_end_matches([':', '\u{ff1a}', '.', ',']);
    let stripped = if without_punctuation.len() < without_space.len() {
        without_punctuation
    } else {
        unmarked.as_str()
    };
    fold(stripped)
}

pub(crate) fn heading_names(heading: &str, synonyms: &[&str]) -> bool {
    normalized_names(&normalize_heading(heading), synonyms)
}

/// Whether a heading is `name` itself, markup and a trailing colon aside. `name` is lower case.
pub(crate) fn is_section_named(heading: &str, name: &str) -> bool {
    normalize_heading(heading) == name
}

/// Whether a normalized heading is one of `synonyms` or holds one between spaces.
fn normalized_names(normalized: &str, synonyms: &[&str]) -> bool {
    synonyms.iter().any(|name| names_word(normalized, name))
}

/// `text` is `name`, or starts with `"{name} "`, ends with `" {name}"` or holds `" {name} "`;
/// every space is tried as the one before it. O(spaces × name).
fn names_word(text: &str, name: &str) -> bool {
    let followed_by_space = |rest: &str| rest.starts_with(' ');
    text == name
        || text.strip_prefix(name).is_some_and(followed_by_space)
        || text
            .strip_suffix(name)
            .is_some_and(|rest| rest.ends_with(' '))
        || text.match_indices(' ').any(|(space, _)| {
            text.get(space + 1..)
                .and_then(|rest| rest.strip_prefix(name))
                .is_some_and(followed_by_space)
        })
}

/// The section stating this side of the boundary. The negative side is tested first: "out of
/// scope" contains "scope", or `## Out of scope` reads as Includes.
fn boundary_section(sections: &[Section], side: BoundarySide) -> Option<&Section> {
    for section in sections {
        if normalized_names(&section.named, &EXCLUDES_HEADINGS) {
            if side == BoundarySide::Excludes {
                return Some(section);
            }
            continue;
        }
        if side == BoundarySide::Includes && normalized_names(&section.named, &INCLUDES_HEADINGS) {
            return Some(section);
        }
    }
    None
}

struct View {
    parsed: BodySections,
    starter: Cow<'static, Starter>,
}

/// A kind's starter body as read for a title, and its placeholder lines.
#[derive(Clone, Debug, PartialEq)]
struct Starter {
    /// The starter's lead folded, when it has one: a lead that still holds it is the template's.
    folded_lead: Option<String>,
    placeholders: HashSet<String>,
}

impl Starter {
    fn of(kind: &str, title: &str) -> Self {
        let sections = starter_body(kind, title).map(|text| parse_sections(&text));
        let lead = sections
            .as_ref()
            .map_or_default(|starter| starter.lead.join(" "));
        Self {
            folded_lead: (!lead.is_empty()).then(|| fold(&lead)),
            placeholders: placeholders_of(sections.as_ref()),
        }
    }
}

/// The starter of each known kind for a title on one line, built once: such a title fills only
/// the `# ` line, which is skipped, or reads as `#` when it trims to nothing. A title with a line
/// break is read with its own starter.
static KIND_STARTERS: LazyLock<HashMap<&'static str, [Starter; 2]>> = LazyLock::new(|| {
    KNOWN_KINDS
        .iter()
        .map(|kind| (*kind, [Starter::of(kind, "T"), Starter::of(kind, "")]))
        .collect()
});

fn starter_for(kind: &str, title: &str) -> Cow<'static, Starter> {
    let kept = KIND_STARTERS
        .get(kind)
        .filter(|_| !title.contains('\n'))
        .map(|[titled, untitled]| {
            if trim(title).is_empty() {
                untitled
            } else {
                titled
            }
        });
    match kept {
        Some(starter) => Cow::Borrowed(starter),
        None => Cow::Owned(Starter::of(kind, title)),
    }
}

fn view_of(kind: &str, title: &str, body: &str) -> View {
    View {
        parsed: parse_sections(body),
        starter: starter_for(kind, title),
    }
}

/// The lines of a starter body's sections, folded without their markers: a line of a node that
/// still reads as one of them is a slot nobody filled.
fn placeholders_of(starter: Option<&BodySections>) -> HashSet<String> {
    let mut placeholders: HashSet<String> = starter
        .iter()
        .flat_map(|starter| starter.sections.iter())
        .flat_map(|section| section.lines.iter())
        .map(|line| fold(strip_marker(line)))
        .collect();
    placeholders.remove("");
    placeholders
}

/// The placeholder lines of `kind`'s starter body; none for a kind without one.
pub(crate) fn kind_placeholders(kind: &str) -> &'static HashSet<String> {
    static NONE: LazyLock<HashSet<String>> = LazyLock::new(HashSet::new);
    KIND_STARTERS
        .get(kind)
        .map_or(&NONE, |[_, untitled]| &untitled.placeholders)
}

/// `<…>` somewhere in the text: `<[^>]*>`.
fn without_angle_slots(text: &str) -> Option<String> {
    let mut replaced = String::with_capacity(text.len());
    let mut found = false;
    let mut rest = text;
    while let Some(open) = rest.find('<') {
        let after = rest.get(open + 1..).unwrap_or_default();
        match after.find('>') {
            Some(close) => {
                replaced.push_str(rest.get(..open).unwrap_or_default());
                replaced.push(' ');
                rest = after.get(close + 1..).unwrap_or_default();
                found = true;
            }
            None => break,
        }
    }
    replaced.push_str(rest);
    found.then_some(replaced)
}

/// Is this line still a slot? Either untouched (matches the template) or reworded around a
/// surviving `<…>` slot, which a counter reads as filled.
pub(crate) fn is_placeholder_line(line: &str, placeholders: &HashSet<String>) -> bool {
    let text = strip_marker(line);
    let folded = fold(text);
    if folded.is_empty() || placeholders.contains(&folded) {
        return true;
    }
    match without_angle_slots(text) {
        Some(without_slots) => word_count(&without_slots) < 3,
        None => false,
    }
}

fn content_lines<'a>(
    section: Option<&'a Section>,
    placeholders: &'a HashSet<String>,
) -> impl Iterator<Item = &'a str> {
    section
        .into_iter()
        .flat_map(|section| section.lines.iter().map(String::as_str))
        .filter(|line| !line.is_empty() && !is_placeholder_line(line, placeholders))
}

/// Whether a section holds a line that is not a slot; stops at the first.
fn has_content(section: Option<&Section>, placeholders: &HashSet<String>) -> bool {
    content_lines(section, placeholders).next().is_some()
}

fn definition_section(sections: &[Section]) -> Option<&Section> {
    sections
        .iter()
        .find(|section| normalized_names(&section.named, &DEFINITION_HEADINGS))
}

fn definition_is_missing(title: &str, view: &View) -> bool {
    let lead_text = view.parsed.lead.join(" ");
    let folded_lead = fold(&lead_text);
    let lead_is_starter = view
        .starter
        .folded_lead
        .as_ref()
        .is_some_and(|starter| folded_lead.contains(starter.as_str()));
    let stated = content_lines(
        definition_section(&view.parsed.sections),
        &view.starter.placeholders,
    )
    .map(strip_marker)
    .collect::<Vec<_>>()
    .join(" ");
    let folded_title = fold(title);
    let title_words: HashSet<&str> = word_tokens(&folded_title).collect();
    let lead_defines = !lead_is_starter
        && word_count(&lead_text) >= DEFINITION_MIN_WORDS
        && has_novel_words(&folded_lead, &title_words, DEFINITION_MIN_NOVEL_WORDS);
    // The stated text is folded only when it is long enough and the lead did not define.
    let stated_defines = || {
        word_count(&stated) >= DEFINITION_MIN_WORDS
            && has_novel_words(&fold(&stated), &title_words, DEFINITION_MIN_NOVEL_WORDS)
    };
    !(lead_defines || stated_defines())
}

/// The evidence-limit phrasings an exclusion may carry: each clause stays tied to a reading verb so
/// an ordinary product boundary does not match.
fn states_an_evidence_limit(text: &str) -> bool {
    crate::evidence_limit::matches(&fold(text))
}

/// Every finding for the body of a node of `kind` addressed as `slug` and titled `title`, in the
/// order the checks run: definition, boundary, uncertainty, exclusions that are evidence limits.
pub fn body_findings(kind: &str, slug: &str, title: &str, body: &str) -> Vec<BodyFinding> {
    if !(is_definition_kind(kind) || is_boundary_kind(kind) || is_epistemic_kind(kind)) {
        return Vec::new();
    }
    let view = view_of(kind, title, body);
    let mut findings = Vec::new();
    if is_definition_kind(kind) && definition_is_missing(title, &view) {
        findings.push(BodyFinding {
            code: "definition-missing",
            message: definition_missing(slug, kind),
        });
    }
    if is_boundary_kind(kind) {
        for side in [BoundarySide::Includes, BoundarySide::Excludes] {
            let section = boundary_section(&view.parsed.sections, side);
            if !has_content(section, &view.starter.placeholders) {
                findings.push(BodyFinding {
                    code: "boundary-missing",
                    message: boundary_missing(slug, kind, side),
                });
            }
        }
    }
    if is_definition_kind(kind) {
        let section = view
            .parsed
            .sections
            .iter()
            .find(|section| normalized_names(&section.named, &UNCERTAINTY_HEADINGS));
        if !has_content(section, &view.starter.placeholders) {
            findings.push(BodyFinding {
                code: "uncertainty-missing",
                message: uncertainty_missing(slug, kind),
            });
        }
    }
    if is_epistemic_kind(kind)
        && let Some(section) = boundary_section(&view.parsed.sections, BoundarySide::Excludes)
    {
        let offending: Vec<String> = content_lines(Some(section), &view.starter.placeholders)
            .map(strip_marker)
            .filter(|text| !text.is_empty() && states_an_evidence_limit(text))
            .map(str::to_string)
            .collect();
        if !offending.is_empty() {
            findings.push(BodyFinding {
                code: "epistemic-exclusion",
                message: epistemic_exclusion(slug, &offending, REFERENCE_SAMPLE_LIMIT),
            });
        }
    }
    findings
}

#[cfg(test)]
mod tests {
    use super::*;

    fn next(seed: &mut u64) -> u64 {
        *seed ^= *seed << 13;
        *seed ^= *seed >> 7;
        *seed ^= *seed << 17;
        *seed
    }

    #[test]
    fn a_name_is_found_wherever_the_spaced_patterns_find_it() {
        let names = ["a", "a b", "b a", "ab", "a a", " ", ""];
        let mut seed = 0x9E37_79B9_7F4A_7C15u64;
        for _ in 0..20_000 {
            let length = usize::try_from(next(&mut seed) % 9).unwrap_or(0);
            let text: String = (0..length)
                .map(|_| ['a', 'b', ' ', 'z'][usize::try_from(next(&mut seed) % 4).unwrap_or(0)])
                .collect();
            for name in names {
                let patterned = text == name
                    || text.starts_with(&format!("{name} "))
                    || text.ends_with(&format!(" {name}"))
                    || text.contains(&format!(" {name} "));
                assert_eq!(names_word(&text, name), patterned, "{text:?} {name:?}");
            }
        }
    }

    #[test]
    fn a_kept_starter_is_the_one_its_title_would_give() {
        let titles = [
            "Checkout",
            "",
            " ",
            "\u{a0}",
            "\t",
            "#",
            "# x",
            "## Includes",
            "```",
            "x\r",
            "\r",
            "a\u{2028}b",
            "a\nb",
            "a\n## Includes\n- x",
            "\n",
            META_MODEL_REFERENCE,
        ];
        for kind in KNOWN_KINDS.iter().copied().chain(["unknown"]) {
            for title in titles {
                assert_eq!(
                    *starter_for(kind, title),
                    Starter::of(kind, title),
                    "{kind} {title:?}"
                );
            }
        }
    }

    /// `definition_is_missing` as it was, words collected and counted whole.
    fn definition_was_missing(kind: &str, title: &str, body: &str) -> bool {
        let tokens = |text: &str| -> Vec<String> {
            fold(text)
                .split(|character: char| !is_letter_or_digit(character))
                .filter(|token| !token.is_empty())
                .map(str::to_string)
                .collect()
        };
        let parsed = parse_sections(body);
        let starter = starter_body(kind, title).map(|text| parse_sections(&text));
        let placeholders = placeholders_of(starter.as_ref());
        let lead_text = parsed.lead.join(" ");
        let starter_lead = starter
            .as_ref()
            .map_or_default(|starter| starter.lead.join(" "));
        let lead_is_starter =
            !starter_lead.is_empty() && fold(&lead_text).contains(&fold(&starter_lead));
        let stated = content_lines(definition_section(&parsed.sections), &placeholders)
            .map(strip_marker)
            .collect::<Vec<_>>()
            .join(" ");
        let title_words: HashSet<String> = tokens(title).into_iter().collect();
        let candidates = [
            if lead_is_starter {
                ""
            } else {
                lead_text.as_str()
            },
            stated.as_str(),
        ];
        !candidates.iter().any(|candidate| {
            word_count(candidate) >= DEFINITION_MIN_WORDS
                && tokens(candidate)
                    .into_iter()
                    .filter(|token| {
                        !DEFINITION_STOP_WORDS.contains(&token.as_str())
                            && !title_words.contains(token)
                    })
                    .collect::<HashSet<_>>()
                    .len()
                    >= DEFINITION_MIN_NOVEL_WORDS
        })
    }

    #[test]
    fn a_definition_is_judged_as_counting_every_word_judged_it() {
        let titles = ["Ledger", "", "ledger sync", "ΣΟΦΙΑ", "a\nb"];
        let pieces = [
            "Ledger",
            "ledger",
            "sync",
            "the",
            "a",
            "of",
            "keeps",
            "every",
            "entry",
            "balanced",
            "across",
            "books",
            "ΣΟΦΙΑΣ",
            "ΑΣ'Α",
            "σοφιας",
            "Σ",
            "word",
            "word",
            "x1",
            "1",
            "—",
            "`code`",
            "**bold**",
            "\n",
            "\n\n",
            "\n## Definition\n",
            "\n## Summary\n- ",
            "\n## Includes\n",
            "\n- <one thing this capability can do>\n",
            "Describe the observable, implementation-independent ability, its boundary, and the evidence or scenario that proves the product or system can perform it.",
            " ",
            "\t",
            "\u{a0}",
            "#",
        ];
        let mut seed = 0x2545_F491_4F6C_DD1Du64;
        for _ in 0..5_000 {
            let kind = KNOWN_KINDS[usize::try_from(next(&mut seed) % 4).unwrap_or(0)];
            let title = titles[usize::try_from(next(&mut seed)).unwrap_or(0) % titles.len()];
            let length = usize::try_from(next(&mut seed) % 40).unwrap_or(0);
            let body: Vec<&str> = (0..length)
                .map(|_| pieces[usize::try_from(next(&mut seed)).unwrap_or(0) % pieces.len()])
                .collect();
            let body = body.join(" ");
            let view = view_of(kind, title, &body);
            assert_eq!(
                definition_is_missing(title, &view),
                definition_was_missing(kind, title, &body),
                "{kind} {title:?} {body:?}"
            );
        }
    }

    #[test]
    fn a_final_sigma_is_lowercased_by_its_neighbours_in_the_whole_text() {
        // Split before lowercasing, `ΑΣ` would become the title word `ας` and leave five new words.
        for (title, body) in [
            ("ας x", "ΑΣ'Α b c d e x x x"),
            ("ΑΣ'Β x", "ΑΣ b c d e f x x"),
        ] {
            let view = view_of("capability", title, body);
            assert!(!definition_is_missing(title, &view), "{title:?} {body:?}");
        }
    }

    #[test]
    fn a_section_with_a_real_line_after_a_slot_has_content() {
        let body = "# Pay\n\nIt settles every order against the ledger books today.\n\n\
                    ## Includes\n\n- <one thing this capability can do>\n- Refunds\n";
        let codes: Vec<(&str, String)> =
            body_findings("capability", "capabilities/pay", "Pay", body)
                .into_iter()
                .map(|finding| (finding.code, finding.message))
                .collect();
        assert!(
            !codes
                .iter()
                .any(|(code, message)| *code == "boundary-missing" && message.contains("Includes"))
        );
    }

    #[test]
    fn evidence_limits_are_listed_in_the_order_the_body_gives_them() {
        let body = "# Shop\n\n## Excludes\n\n- The billing folder was not read\n\
                    - Webhooks remain outside this scan\n";
        let message = body_findings("project", "shop", "Shop", body)
            .into_iter()
            .find(|finding| finding.code == "epistemic-exclusion")
            .map_or_default(|finding| finding.message);
        let first = message.find("billing folder");
        let second = message.find("Webhooks");
        assert!(
            first.is_some() && second.is_some() && first < second,
            "{message}"
        );
    }
}
