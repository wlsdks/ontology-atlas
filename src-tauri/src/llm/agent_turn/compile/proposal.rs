//! A `propose_wiki_page` call made into the page Atlas would write, or into what is wrong with
//! it. Atlas writes the frontmatter: `sources:` and `source_hash:` name only what was read this
//! turn, since an invented hash would pass a page off as current.

use std::collections::HashSet;

use answer_format::iso_time::to_iso_string;
use answer_format::utf16;
use answer_format::whitespace::{collapse_whitespace, is_whitespace, trim};
use wiki_pages::{Detail, Values, WIKI_DIR, check_page, cited_sources};

use super::protocol::{
    CompileSourceRefusal, PageSnapshot, ProposalProblem, ProposalSection, UnreadSource,
    WikiPageProposal,
};
use super::source_text::{Measure, dashed};

/// The five sections, always all five in this order. `check_page` refuses a page that departs
/// from the template, so this copy cannot drift unseen.
pub(super) const SECTIONS: [&str; 5] = [
    "Summary",
    "Facts",
    "Decisions",
    "Open questions",
    "Not in sources",
];

/// The longest file name made from a title, in characters.
const SLUG_MAX_CHARS: usize = 80;
/// How much of an uncited bullet its problem quotes, in UTF-16 units.
const QUOTED_BULLET_CHARS: usize = 80;

/// What one attempt to read a source came to.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) enum ReadOutcome {
    Read {
        /// Of the whole file, never of the part the model was given.
        sha256: String,
        truncated: bool,
        measure: Measure,
    },
    Refused(CompileSourceRefusal),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct SourceRead {
    pub path: String,
    pub format: String,
    pub outcome: ReadOutcome,
}

impl SourceRead {
    fn is_truncated(&self) -> bool {
        matches!(
            self.outcome,
            ReadOutcome::Read {
                truncated: true,
                ..
            }
        )
    }
}

/// The fields the model wrote.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(super) struct PageFields {
    pub slug: String,
    pub title: String,
    pub summary: String,
    pub overview: Vec<String>,
    pub facts: Vec<String>,
    pub decisions: Vec<String>,
    pub open_questions: Vec<String>,
    pub not_in_sources: Vec<String>,
}

fn problem(
    code: &str,
    message: impl Into<String>,
    key: &'static str,
    values: Vec<(&'static str, String)>,
) -> ProposalProblem {
    ProposalProblem {
        code: code.to_string(),
        message: message.into(),
        detail: Detail {
            key,
            values: (!values.is_empty()).then_some(Values(values)),
        },
    }
}

/// A page already there that this turn may not replace. A person needs to know only whether it
/// changed or was not read to its end; the steps of the read are the model's.
pub(super) fn read_problem(code: &str, message: impl Into<String>) -> ProposalProblem {
    let key = match code {
        "wiki-page-changed" | "wiki-page-deleted" => "page-changed-meanwhile",
        "wiki-kind-present" => "kind-present",
        _ => "page-read-incomplete",
    };
    problem(code, message, key, Vec::new())
}

/// `Quarter Plan 2027.md` as `quarter-plan-2027`; a folder or extension in the name is dropped.
pub(super) fn slug_from_name(name: &str) -> String {
    let name = trim(name);
    let stem = without_md(name).unwrap_or(name);
    let last = stem.rsplit('/').next().unwrap_or_default();
    let mut slug = dashed(last);
    slug.truncate(SLUG_MAX_CHARS);
    slug
}

/// `name` without its `.md`, in any letter case; `None` when it has none.
pub(super) fn without_md(name: &str) -> Option<&str> {
    let at = name.len().checked_sub(3)?;
    name.get(at..)
        .is_some_and(|ending| ending.eq_ignore_ascii_case(".md"))
        .then(|| name.get(..at).unwrap_or_default())
}

/// List items on one line each, without the bullet the model may have written itself.
fn bullets(values: &[String]) -> Vec<String> {
    values
        .iter()
        .map(|value| collapse_whitespace(value))
        .filter(|value| !value.is_empty())
        .map(|value| {
            match value
                .strip_prefix(['-', '*'])
                .filter(|rest| rest.starts_with(is_whitespace))
            {
                Some(rest) => trim(rest).to_string(),
                None => value,
            }
        })
        .collect()
}

/// The path and anchor of each well-formed citation, in order. `cited_sources` decides what is
/// well formed, one bracketed text at a time.
fn citations(text: &str) -> impl Iterator<Item = (&str, &str)> {
    const OPEN: &str = "[[src:";
    text.match_indices(OPEN).filter_map(move |(at, _)| {
        let rest = text.get(at..)?;
        let whole = rest.get(..rest.find("]]")? + 2)?;
        let inner = whole.get(OPEN.len()..whole.len() - 2)?;
        if inner.contains('[') || cited_sources(whole).is_empty() {
            return None;
        }
        inner.split_once('#')
    })
}

fn push_new(list: &mut Vec<String>, value: &str) {
    if !list.iter().any(|known| known == value) {
        list.push(value.to_string());
    }
}

/// What the page's citations came to, read against the sources of this turn.
#[derive(Default)]
struct Cited {
    count: usize,
    read: Vec<String>,
    not_read: Vec<String>,
    /// `<path>#<anchor>` of each anchor the given text does not hold.
    unresolvable: Vec<(String, String)>,
}

impl Cited {
    /// How many citations `text` carries.
    fn note(&mut self, text: &str, reads: &[SourceRead]) -> usize {
        let before = self.count;
        for (path, anchor) in citations(text) {
            self.count += 1;
            let read = reads.iter().find(|read| read.path == path);
            let Some(ReadOutcome::Read { measure, .. }) = read.map(|read| &read.outcome) else {
                push_new(&mut self.not_read, path);
                continue;
            };
            push_new(&mut self.read, path);
            if !measure.resolves(anchor)
                && !self
                    .unresolvable
                    .iter()
                    .any(|(known, at)| known == path && at == anchor)
            {
                self.unresolvable
                    .push((path.to_string(), anchor.to_string()));
            }
        }
        self.count - before
    }
}

fn uncited(section: &str, code: &str, bullet: &str) -> ProposalProblem {
    problem(
        code,
        format!(
            "Every bullet under `## {section}` ends in at least one citation (`[[src:sources/<file>#p3]]`). This one does not: \"{}\". A claim a reader cannot check belongs under `## Not in sources`.",
            utf16::prefix(bullet, QUOTED_BULLET_CHARS)
        ),
        "uncited-line",
        vec![(
            "text",
            utf16::prefix(bullet, QUOTED_BULLET_CHARS).to_string(),
        )],
    )
}

/// One quoted YAML text; frontmatter carries prose, so quoting is not optional.
fn yaml_text(value: &str) -> String {
    format!("\"{}\"", value.replace('\\', "\\\\").replace('"', "\\\""))
}

fn section(name: &str, entries: &[String], bullet: &str, between: &str) -> String {
    let mut out = format!("## {name}\n\n");
    for (index, entry) in entries.iter().enumerate() {
        if index > 0 {
            out.push_str(between);
        }
        out.push_str(bullet);
        out.push_str(entry);
    }
    if !entries.is_empty() {
        out.push('\n');
    }
    out
}

#[expect(
    clippy::too_many_lines,
    reason = "kept whole until the function-size follow-up splits it"
)]
/// The page the fields make and everything wrong with it. The page is kept either way, so the
/// card shows the text that was judged.
/// O(text + citations x sources read): a turn reads a handful of sources.
pub(super) fn build(
    fields: &PageFields,
    reads: &[SourceRead],
    model: &str,
    now_ms: i64,
    existing: Option<PageSnapshot>,
) -> WikiPageProposal {
    let mut problems = Vec::new();
    let slug = slug_from_name(if fields.slug.is_empty() {
        &fields.title
    } else {
        &fields.slug
    });
    let title = collapse_whitespace(&fields.title);
    let summary = collapse_whitespace(&fields.summary);
    let overview = bullets(&fields.overview);
    let facts = bullets(&fields.facts);
    let decisions = bullets(&fields.decisions);
    let open_questions = bullets(&fields.open_questions);
    let mut not_in_sources = bullets(&fields.not_in_sources);

    if slug.is_empty() {
        problems.push(problem("page-not-namable", "The page needs a name that can become a file name. Give `slug` a short name such as `quarter-plan`.", "page-not-namable", Vec::new()));
    }
    if title.is_empty() {
        problems.push(problem(
            "missing-field",
            "`title` is missing. Give the page name a person reads.",
            "missing-field",
            vec![("field", "title".into())],
        ));
    }
    if summary.is_empty() {
        problems.push(problem(
            "missing-field",
            "`summary` is missing. One sentence about what this page is about.",
            "missing-field",
            vec![("field", "summary".into())],
        ));
    }

    // Every citation on the page is checked, so a refusal names the writer's own mistake rather
    // than the frontmatter it did not write.
    let mut cited = Cited::default();
    for (name, code, entries) in [
        ("Facts", "uncited-fact", &facts),
        ("Decisions", "uncited-decision", &decisions),
    ] {
        for bullet in entries {
            if cited.note(bullet, reads) == 0 {
                problems.push(uncited(name, code, bullet));
            }
        }
    }
    for line in overview
        .iter()
        .chain(&open_questions)
        .chain(&not_in_sources)
        .chain([&summary])
    {
        cited.note(line, reads);
    }
    for path in &cited.not_read {
        let message = if reads.iter().any(|read| read.path == *path) {
            format!(
                "`{path}` could not be opened this turn, so it cannot be cited \u{2014} a citation points at text you were given. Name the file in plain words instead, with no `[[src:...]]` around it."
            )
        } else {
            format!(
                "`{path}` is cited but was not read this turn. A page may cite only what it was given: open it with `read_source_text` first, or drop the claim."
            )
        };
        problems.push(problem(
            "citation-source-not-read",
            message,
            "citation-source-not-read",
            vec![("path", path.clone())],
        ));
    }
    let read_of = |path: &str| {
        reads.iter().find_map(|read| match &read.outcome {
            ReadOutcome::Read {
                sha256, measure, ..
            } if read.path == path => Some((read, sha256, measure)),
            _ => None,
        })
    };
    for (path, anchor) in &cited.unresolvable {
        let (paragraphs, lines) = read_of(path).map_or((0, 0), |(_, _, measure)| {
            (measure.paragraphs, measure.lines)
        });
        problems.push(problem(
            "citation-anchor-unresolvable",
            format!(
                "`#{anchor}` does not exist in `{path}`. That file gave {paragraphs} paragraphs and {lines} lines this turn. A citation a reader cannot open is not a citation."
            ),
            "citation-place-missing",
            vec![("path", path.clone()), ("anchor", anchor.clone())],
        ));
    }
    if cited.read.is_empty() && problems.is_empty() {
        problems.push(problem("no-source-read", "This page cites no source that was read this turn. Compile writes up documents; a page with nothing behind it is not one.", "no-source-read", Vec::new()));
    }

    let sources = cited.read;
    let truncated: Vec<&String> = sources
        .iter()
        .filter(|path| read_of(path).is_some_and(|(read, ..)| read.is_truncated()))
        .collect();
    let mut page = frontmatter(&FrontmatterParts {
        title: first_filled(&[&title, &slug]),
        summary: first_filled(&[&summary, &title, &slug]),
        model,
        now_ms,
        sources: sources
            .iter()
            .filter_map(|path| read_of(path).map(|(_, sha256, _)| (path.as_str(), sha256.as_str())))
            .collect(),
        truncated: &truncated,
    });

    // A source cut short or not opened is said on the page, where the next reader has the claims.
    let written_here = not_in_sources.clone();
    not_in_sources.extend(truncated.iter().map(|path| {
        format!("Only the first part of `{path}` was read, so anything later in that file is not covered here.")
    }));
    not_in_sources.extend(
        reads
            .iter()
            .filter_map(|read| unopened_note(read, &written_here)),
    );

    let lead = if overview.is_empty() {
        vec![first_filled(&[&summary, &title]).to_string()]
    } else {
        overview
    };
    let [
        summary_name,
        facts_name,
        decisions_name,
        questions_name,
        outside_name,
    ] = SECTIONS;
    page.push_str(
        &[
            // The summary is prose; every other section is a list of claims checked one by one.
            section(summary_name, &lead, "", "\n\n"),
            section(facts_name, &facts, "- ", "\n"),
            section(decisions_name, &decisions, "- ", "\n"),
            section(questions_name, &open_questions, "- ", "\n"),
            section(outside_name, &not_in_sources, "- ", "\n"),
        ]
        .join("\n"),
    );

    let known: HashSet<String> = reads.iter().map(|read| read.path.clone()).collect();
    problems.extend(
        check_page(&page, Some(&known), None)
            .problems
            .into_iter()
            // Said above, with the bullet quoted.
            .filter(|found| found.code != "uncited-fact")
            .map(|found| ProposalProblem {
                code: found.code,
                message: found.message,
                detail: found.detail.unwrap_or(Detail {
                    key: "page-not-in-format",
                    values: None,
                }),
            }),
    );

    let page_slug = format!("{WIKI_DIR}/{}", first_filled(&[&slug, "untitled"]));
    WikiPageProposal {
        path: format!("{page_slug}.md"),
        title: first_filled(&[&title, &slug]).to_string(),
        slug: page_slug,
        page,
        existing,
        ok: problems.is_empty(),
        problems,
        sections: SECTIONS
            .into_iter()
            .zip([
                lead.len(),
                facts.len(),
                decisions.len(),
                open_questions.len(),
                not_in_sources.len(),
            ])
            .map(|(name, entries)| ProposalSection { name, entries })
            .collect(),
        citation_count: cited.count,
        sources_read: sources,
        sources_unreadable: reads
            .iter()
            .filter_map(|read| match &read.outcome {
                ReadOutcome::Refused(refusal) => Some(UnreadSource {
                    path: read.path.clone(),
                    refusal: *refusal,
                    truncated: false,
                }),
                ReadOutcome::Read { .. } => None,
            })
            .collect(),
        sources_truncated: reads
            .iter()
            .filter(|read| read.is_truncated())
            .map(|read| read.path.clone())
            .collect(),
    }
}

/// The first text that is not empty.
fn first_filled<'a>(texts: &[&'a str]) -> &'a str {
    texts
        .iter()
        .copied()
        .find(|text| !text.is_empty())
        .unwrap_or_default()
}

/// The line that says a source was not opened, unless the writer already named the file.
fn unopened_note(read: &SourceRead, written: &[String]) -> Option<String> {
    let ReadOutcome::Refused(refusal) = &read.outcome else {
        return None;
    };
    let path = &read.path;
    let name = path.rsplit('/').next().unwrap_or(path);
    if written.iter().any(|line| line.contains(name)) {
        return None;
    }
    Some(match refusal {
        CompileSourceRefusal::NeedsAParser => format!(
            "`{path}` is a {} file, which Atlas cannot open on this route, so nothing from it is on this page.",
            read.format.to_uppercase()
        ),
        other => format!(
            "`{path}` could not be read on this route ({}), so nothing from it is on this page.",
            other.code()
        ),
    })
}

struct FrontmatterParts<'a> {
    title: &'a str,
    summary: &'a str,
    model: &'a str,
    now_ms: i64,
    /// Each source cited and read, with the sha256 of its bytes.
    sources: Vec<(&'a str, &'a str)>,
    truncated: &'a [&'a String],
}

fn frontmatter(parts: &FrontmatterParts<'_>) -> String {
    let now = to_iso_string(parts.now_ms);
    // `compiled_at` is written to the second.
    let seconds = now.rsplit_once('.').map_or(now.as_str(), |(head, _)| head);
    let mut lines = vec![
        "---".to_string(),
        format!("title: {}", yaml_text(parts.title)),
        format!("created_by: model:{}", parts.model),
        format!("compiled_at: {seconds}Z"),
    ];
    if parts.sources.is_empty() {
        lines.extend(["sources: []".into(), "source_hash: {}".into()]);
    } else {
        lines.push("sources:".into());
        lines.extend(parts.sources.iter().map(|(path, _)| format!("  - {path}")));
        lines.push("source_hash:".into());
        lines.extend(
            parts
                .sources
                .iter()
                .map(|(path, sha256)| format!("  {path}: {sha256}")),
        );
    }
    // Left out when nothing was cut short: an always-present empty key stops being read.
    if !parts.truncated.is_empty() {
        lines.push("sources_truncated:".into());
        lines.extend(parts.truncated.iter().map(|path| format!("  - {path}")));
    }
    lines.extend([
        "status: draft".into(),
        format!("summary: {}", yaml_text(parts.summary)),
        "---".into(),
        String::new(),
    ]);
    lines.join("\n")
}
