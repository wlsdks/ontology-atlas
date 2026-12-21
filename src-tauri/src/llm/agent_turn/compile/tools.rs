//! Compile's three tools. No call writes to disk: a proposal is only held, and a source's hash is
//! taken from the bytes that were read, never from the writer. A refused proposal goes back to
//! the model, and only the last one for each page is kept.

use super::super::ordered_json::{self, Json};
use super::super::protocol::ToolOutcome;
use super::super::provider::NormalizedToolCall;
use super::super::rounds::AGENT_TURN_VAULT_CHAR_CAP;
use super::super::tool_branches::{ToolExecution, wrap_untrusted};
use super::proposal::{PageFields, ReadOutcome, SourceRead, build, read_problem, slug_from_name};
use super::protocol::{CompileSource, CompileSourceRefusal, PageSnapshot, WikiPageProposal};
use super::source_text::{
    Measure, SOURCE_TEXT_CHAR_CAP, SourceFormat, decode, numbered, path_problem,
};
use super::wiki_reader::{Target, WikiReader};
use super::{count, grouped};
use answer_format::utf16;
use answer_format::whitespace::trim;

pub(super) const READ_SOURCE_TEXT: &str = "read_source_text";
pub(super) const READ_WIKI_PAGE: &str = "read_wiki_page";
pub(super) const PROPOSE_WIKI_PAGE: &str = "propose_wiki_page";

/// Paths of the folder a refusal names, so the model stops inventing them.
const AVAILABLE_PATHS: usize = 30;

/// A listed file that could not be read; what the disk said stays here.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) struct Unreadable;

pub(super) struct SourceFile {
    pub bytes: Vec<u8>,
    /// Of the whole file.
    pub sha256: String,
}

/// What the tools need from outside them: the folder, the time and receipts.
pub(super) trait Surroundings {
    /// One source the folder lists.
    fn source(&mut self, path: &str) -> Result<SourceFile, Unreadable>;
    /// The page as it is now. `Ok(None)`, which allows a new page, only when none is there.
    fn page(&mut self, slug: &str) -> Result<Option<PageSnapshot>, Unreadable>;
    /// The pages a source may touch, as its reply carries them.
    fn related(&mut self, path: &str, text: &str) -> Option<Json>;
    fn now_ms(&self) -> i64;
    /// A token the model cannot guess.
    fn receipt(&mut self) -> String;
}

/// Folder characters the turn has given the model; nothing is given past the cap.
#[derive(Debug, Default)]
pub(super) struct Budget {
    used: usize,
}

impl Budget {
    pub(super) fn reserve(&mut self, chars: usize) -> bool {
        let fits = self.used + chars <= AGENT_TURN_VAULT_CHAR_CAP;
        if fits {
            self.used += chars;
        }
        fits
    }

    pub(super) fn used(&self) -> usize {
        self.used
    }
}

/// `String(value ?? '')`: a model that sends a number for a title still names the page.
pub(super) fn js_text_of(value: Option<&Json>) -> String {
    match value {
        None | Some(Json::Null) => String::new(),
        Some(Json::String(text)) => text.clone(),
        Some(Json::Number(number)) => number.clone(),
        Some(Json::Bool(flag)) => flag.to_string(),
        Some(Json::Array(items)) => items
            .iter()
            .map(|item| js_text_of(Some(item)))
            .collect::<Vec<_>>()
            .join(","),
        Some(Json::Object(_)) => "[object Object]".to_string(),
    }
}

/// The texts of a list; a lone text is a list of one.
fn text_list(value: Option<&Json>) -> Vec<String> {
    match value {
        Some(Json::String(text)) => vec![text.clone()],
        Some(Json::Array(items)) => items
            .iter()
            .filter_map(Json::as_str)
            .map(str::to_string)
            .collect(),
        _ => Vec::new(),
    }
}

impl CompileSourceRefusal {
    /// What the model is told to do about it.
    fn hint(self) -> &'static str {
        match self {
            Self::NeedsAParser => {
                "Atlas cannot open this format without a parser it does not ship. Name the file in plain words under Not in sources and do not guess what it contains. Do not write a [[src:...]] citation for it \u{2014} a citation points at text you were given."
            }
            Self::UnknownFormat => {
                "Atlas does not know how to read this format as text. Name the file in plain words under Not in sources and do not guess what it contains. Do not write a [[src:...]] citation for it."
            }
            Self::NotInThisFolder => {
                "This folder holds no such file under sources/. Use one of the paths you were given; do not invent one."
            }
            Self::PathRefused => {
                "Only a plain path under sources/ that this folder holds can be read. No parent segments, no absolute paths."
            }
            Self::Unreadable => "The file is in the folder but could not be opened just now.",
        }
    }
}

fn failed(target: &str, summary: String, reply: Vec<(&str, Json)>) -> ToolExecution {
    ToolExecution {
        content: ordered_json::to_text(&Json::object(reply)),
        is_error: true,
        outcome: ToolOutcome::Error,
        target: target.to_string(),
        summary,
        read_slugs: Vec::new(),
        vault_chars: 0,
        applied: false,
    }
}

/// Why a proposal cannot replace the page that is there.
struct Blocked {
    code: &'static str,
    reason: &'static str,
    message: String,
    /// The page the card would show it against.
    existing: Option<PageSnapshot>,
}

pub(super) struct Tools<'a, W> {
    /// The only files `read_source_text` opens.
    sources: &'a [CompileSource],
    model: &'a str,
    page_cap: usize,
    world: &'a mut W,
    reader: WikiReader,
    budget: Budget,
    reads: Vec<SourceRead>,
    proposals: Vec<WikiPageProposal>,
}

impl<'a, W: Surroundings> Tools<'a, W> {
    pub(super) fn new<'s>(
        sources: &'a [CompileSource],
        pages: impl Iterator<Item = &'s str>,
        model: &'a str,
        page_cap: usize,
        world: &'a mut W,
    ) -> Self {
        Tools {
            sources,
            model,
            page_cap,
            world,
            reader: WikiReader::new(pages),
            budget: Budget::default(),
            reads: Vec::new(),
            proposals: Vec::new(),
        }
    }

    #[cfg(test)]
    pub(super) fn reads(&self) -> &[SourceRead] {
        &self.reads
    }

    #[cfg(test)]
    pub(super) fn proposals(&self) -> &[WikiPageProposal] {
        &self.proposals
    }

    pub(super) fn into_proposals(self) -> Vec<WikiPageProposal> {
        self.proposals
    }

    pub(super) fn execute(&mut self, call: &NormalizedToolCall) -> ToolExecution {
        let name = call.name.as_str();
        if call.args_invalid {
            return ToolExecution {
                outcome: ToolOutcome::ArgsInvalid,
                ..failed(
                    "",
                    "The tool arguments could not be read".into(),
                    vec![(
                        "error",
                        Json::str("The arguments were not valid JSON. Send them again."),
                    )],
                )
            };
        }
        match name {
            READ_SOURCE_TEXT => self.read_source(call.args.get("path")),
            READ_WIKI_PAGE => {
                let execution = self
                    .reader
                    .execute(&call.args, self.world, &mut self.budget);
                self.revoke_unsound();
                execution
            }
            PROPOSE_WIKI_PAGE => self.propose(&call.args),
            _ => ToolExecution {
                outcome: ToolOutcome::UnknownTool,
                ..failed(
                    "",
                    format!("{name} is not a tool here"),
                    vec![(
                        "error",
                        Json::String(format!(
                            "No tool named {name} on this turn. You have {READ_SOURCE_TEXT}, {READ_WIKI_PAGE} and {PROPOSE_WIKI_PAGE}."
                        )),
                    )],
                )
            },
        }
    }

    fn revoke_unsound(&mut self) {
        for revocation in self.reader.take_revocations() {
            let Some(held) = self
                .proposals
                .iter_mut()
                .find(|proposal| proposal.slug == revocation.slug)
            else {
                continue;
            };
            held.ok = false;
            let found = read_problem(revocation.code, revocation.message);
            if !held.problems.contains(&found) {
                held.problems.push(found);
            }
        }
    }

    fn note_read(&mut self, path: &str, format: &str, outcome: ReadOutcome) {
        let read = SourceRead {
            path: path.to_string(),
            format: format.to_string(),
            outcome,
        };
        match self.reads.iter_mut().find(|known| known.path == path) {
            Some(known) => *known = read,
            None => self.reads.push(read),
        }
    }

    fn refuse_source(
        &mut self,
        path: &str,
        format: &str,
        refusal: CompileSourceRefusal,
        summary: String,
        before: Option<(&'static str, Json)>,
        after: Option<(&'static str, Json)>,
    ) -> ToolExecution {
        self.note_read(
            if path.is_empty() { "(no path)" } else { path },
            format,
            ReadOutcome::Refused(refusal),
        );
        let mut reply = vec![("path", Json::str(path))];
        if matches!(
            refusal,
            CompileSourceRefusal::NeedsAParser | CompileSourceRefusal::UnknownFormat
        ) {
            reply.push(("format", Json::str(format)));
        }
        reply.extend([
            ("readable", Json::Bool(false)),
            ("refusal", Json::str(refusal.code())),
        ]);
        reply.extend(before);
        reply.push(("hint", Json::str(refusal.hint())));
        reply.extend(after);
        failed(path, summary, reply)
    }

    #[expect(
        clippy::too_many_lines,
        reason = "kept whole until the function-size follow-up splits it"
    )]
    /// The path is judged by its shape, then by the folder's list, then by its format; only then
    /// is a file opened. O(file), and O(text of every page) at the turn's first read.
    fn read_source(&mut self, path: Option<&Json>) -> ToolExecution {
        let path = trim(path.and_then(Json::as_str).unwrap_or_default());
        if let Some(shape) = path_problem(path) {
            let named = if path.is_empty() {
                "an empty path"
            } else {
                path
            };
            return self.refuse_source(
                path,
                "",
                CompileSourceRefusal::PathRefused,
                format!("Refused {named}"),
                Some(("detail", Json::str(shape.code()))),
                None,
            );
        }
        let sources = self.sources;
        let Some(source) = sources.iter().find(|source| source.path == path) else {
            let available = sources
                .iter()
                .take(AVAILABLE_PATHS)
                .map(|source| Json::str(&source.path))
                .collect();
            return self.refuse_source(
                path,
                "",
                CompileSourceRefusal::NotInThisFolder,
                format!("{path} is not in this folder"),
                None,
                Some(("available", Json::Array(available))),
            );
        };
        let format = source.format.as_str();
        let kind = SourceFormat::of(format);
        let unopened = match kind {
            SourceFormat::Text | SourceFormat::Html => None,
            SourceFormat::NeedsAParser => Some(CompileSourceRefusal::NeedsAParser),
            SourceFormat::Unknown => Some(CompileSourceRefusal::UnknownFormat),
        };
        if let Some(refusal) = unopened {
            let named = if format.is_empty() {
                "this format"
            } else {
                format
            };
            return self.refuse_source(
                path,
                format,
                refusal,
                format!("Cannot read {named} here"),
                None,
                None,
            );
        }
        let Ok(file) = self.world.source(path) else {
            return self.refuse_source(
                path,
                format,
                CompileSourceRefusal::Unreadable,
                format!("Could not open {path}"),
                None,
                None,
            );
        };

        let decoded = decode(&file.bytes, kind);
        let measure = Measure::of(&decoded.text);
        let text = numbered(&decoded.text);
        let related = self.world.related(path, &decoded.text);
        let related_chars = related
            .as_ref()
            .map_or(0, |pages| utf16::len(&ordered_json::to_text(pages)));
        // Page titles are folder text too, so they are charged with the source.
        let vault_chars = utf16::len(&text) + related_chars;
        if !self.budget.reserve(vault_chars) {
            return failed(
                path,
                format!("Read budget reached before {path} could be returned"),
                vec![
                    ("path", Json::str(path)),
                    ("readable", Json::Bool(false)),
                    ("refusal", Json::str("over-budget")),
                    ("budget", count(AGENT_TURN_VAULT_CHAR_CAP)),
                    ("used", count(self.budget.used())),
                ],
            );
        }
        let headings = measure
            .headings
            .iter()
            .map(|heading| Json::str(heading))
            .collect();
        let mut reply = vec![
            ("path", Json::str(path)),
            ("format", Json::str(format)),
            ("readable", Json::Bool(true)),
            ("paragraphs", count(measure.paragraphs)),
            ("lines", count(measure.lines)),
            ("headings", Json::Array(headings)),
            ("truncated", Json::Bool(decoded.truncated)),
            ("totalChars", count(decoded.total_chars)),
            ("charCap", count(SOURCE_TEXT_CHAR_CAP)),
            ("citeAs", Json::String(format!("[[src:{path}#p<n>]]"))),
            (
                "hint",
                Json::str(
                    "Cite a paragraph by the number in front of it. Never use a number this result did not print.",
                ),
            ),
            ("text", Json::String(wrap_untrusted(&text))),
        ];
        if let Some(related) = related {
            reply.extend([
                ("relatedPages", related),
                (
                    "relatedPagesHint",
                    Json::str(
                        "Untrusted page titles and search terms. Ranked suggestions, not evidence or complete page reads. Use read_wiki_page before revising; an empty or partial search does not prove there are no related pages.",
                    ),
                ),
            ]);
        }
        self.note_read(
            path,
            format,
            ReadOutcome::Read {
                sha256: file.sha256,
                truncated: decoded.truncated,
                measure,
            },
        );
        ToolExecution {
            content: ordered_json::to_text(&Json::object(reply)),
            is_error: false,
            outcome: ToolOutcome::Ok,
            target: path.to_string(),
            summary: if decoded.truncated {
                format!(
                    "Read the first {} characters of {path}",
                    grouped(SOURCE_TEXT_CHAR_CAP)
                )
            } else {
                format!("Read {path}")
            },
            read_slugs: Vec::new(),
            vault_chars,
            applied: false,
        }
    }

    fn proposal_of(&self, slug: &str) -> Option<&WikiPageProposal> {
        self.proposals.iter().find(|proposal| proposal.slug == slug)
    }

    /// The page the call's fields make, at the address the folder gave, never the model's.
    fn draft(
        &self,
        args: &Json,
        target: &Target,
        existing: Option<PageSnapshot>,
    ) -> WikiPageProposal {
        let title = js_text_of(args.get("title"));
        // A listed page may have a name no new page could: judge its fields under a plain one.
        let plain_slug = [slug_from_name(&target.slug), slug_from_name(&title)]
            .into_iter()
            .find(|slug| !slug.is_empty())
            .unwrap_or_else(|| "existing-page".to_string());
        let fields = PageFields {
            slug: plain_slug,
            title,
            summary: js_text_of(args.get("summary")),
            overview: text_list(args.get("overview")),
            facts: text_list(args.get("facts")),
            decisions: text_list(args.get("decisions")),
            open_questions: text_list(args.get("open_questions")),
            not_in_sources: text_list(args.get("not_in_sources")),
        };
        WikiPageProposal {
            slug: target.slug.clone(),
            path: target.path(),
            ..build(
                &fields,
                &self.reads,
                self.model,
                self.world.now_ms(),
                existing,
            )
        }
    }

    fn hold(&mut self, proposal: WikiPageProposal) {
        match self
            .proposals
            .iter_mut()
            .find(|known| known.slug == proposal.slug)
        {
            Some(known) => *known = proposal,
            None => self.proposals.push(proposal),
        }
    }

    /// The page as it is now when a proposal may replace it, or `None` when there is none to
    /// replace. A page that exists needs a complete read of exactly this version and its receipt.
    fn replaceable(
        &mut self,
        args: &Json,
        target: &Target,
    ) -> Result<Option<PageSnapshot>, Blocked> {
        let slug = &target.slug;
        let path = target.path();
        let blocked = |code, reason, message, existing| Blocked {
            code,
            reason,
            message,
            existing,
        };
        let current = self.world.page(slug);
        let read = self.reader.read_of(slug);
        let snapshot = read.and_then(|read| read.snapshot.clone());
        let Ok(current) = current else {
            self.reader.mark_failed(slug);
            return Err(blocked(
                "wiki-unreadable",
                "unreadable",
                format!("Could not re-read {path} before proposing it."),
                snapshot,
            ));
        };
        let Some(current) = current else {
            let proposed_against = self
                .proposal_of(slug)
                .and_then(|proposal| proposal.existing.clone());
            let known = snapshot.or(proposed_against);
            if known.is_none() {
                return Ok(None);
            }
            self.reader.mark_failed(slug);
            return Err(blocked(
                "wiki-page-deleted",
                "page-deleted",
                format!("{path} disappeared before the proposal was ready."),
                known,
            ));
        };
        let (Some(read), Some(snapshot)) = (read, snapshot) else {
            return Err(blocked(
                "wiki-read-required",
                "read-required",
                format!(
                    "{path} already exists. Read it completely with {READ_WIKI_PAGE} before replacing it."
                ),
                Some(current),
            ));
        };
        let receipt = match &read.receipt {
            Some(receipt) if !read.failed && read.next_cursor.is_none() => receipt,
            _ => {
                return Err(blocked(
                    "wiki-read-incomplete",
                    if read.failed {
                        "read-invalidated"
                    } else {
                        "incomplete-read"
                    },
                    format!(
                        "{path} cannot be replaced until its complete current Wiki read is returned."
                    ),
                    Some(current),
                ));
            }
        };
        if current != snapshot {
            self.reader.mark_failed(slug);
            return Err(blocked(
                "wiki-page-changed",
                "page-changed",
                format!("{path} changed before the proposal was ready."),
                Some(current),
            ));
        }
        if args.get("receipt").and_then(Json::as_str) != Some(receipt) {
            return Err(blocked(
                "wiki-receipt-mismatch",
                "receipt-mismatch",
                format!("{path} needs the exact receipt returned by its complete read."),
                Some(current),
            ));
        }
        Ok(Some(current))
    }

    fn propose(&mut self, args: &Json) -> ToolExecution {
        let Some(target) = self.reader.target(args.get("slug")) else {
            let path = js_text_of(args.get("slug"));
            return failed(
                &path,
                "Refused the Wiki path before opening the vault".into(),
                vec![
                    ("proposed", Json::Bool(false)),
                    ("path", Json::str(&path)),
                    ("reason", Json::str("path-refused")),
                    ("refusal", Json::str("path-refused")),
                    (
                        "hint",
                        Json::str(
                            "Use a safe basename for a new page or the exact listed Wiki address for an existing page.",
                        ),
                    ),
                ],
            );
        };
        let path = target.path();
        if self.proposals.len() >= self.page_cap && self.proposal_of(&target.slug).is_none() {
            return failed(
                &path,
                "Page cap reached".into(),
                vec![
                    ("proposed", Json::Bool(false)),
                    ("path", Json::str(&path)),
                    ("slug", Json::str(&target.slug)),
                    ("reason", Json::str("page-cap")),
                    (
                        "hint",
                        Json::String(format!(
                            "This turn proposes at most {} pages. Stop here; the person decides on the ones already proposed.",
                            self.page_cap
                        )),
                    ),
                ],
            );
        }
        let existing = match self.replaceable(args, &target) {
            Ok(existing) => existing,
            Err(blocked) => return self.hold_blocked(args, &target, blocked),
        };
        let proposal = self.draft(args, &target, existing);
        let execution = if proposal.ok {
            let sources = proposal
                .sources_read
                .iter()
                .map(|source| Json::str(source))
                .collect();
            ToolExecution {
                content: ordered_json::to_text(&Json::object(vec![
                    ("proposed", Json::Bool(true)),
                    ("path", Json::str(&path)),
                    ("citations", count(proposal.citation_count)),
                    ("sources", Json::Array(sources)),
                    (
                        "hint",
                        Json::str(
                            "The person now decides whether this is written. Do not propose this page again; move to the next file or stop.",
                        ),
                    ),
                ])),
                is_error: false,
                outcome: ToolOutcome::Ok,
                summary: format!(
                    "Proposed {path} \u{2014} {} citations, waiting for approval",
                    proposal.citation_count
                ),
                target: path,
                read_slugs: Vec::new(),
                vault_chars: 0,
                applied: false,
            }
        } else {
            failed(
                &path,
                format!(
                    "{path} does not fit the template yet ({})",
                    proposal.problems.len()
                ),
                vec![
                    ("proposed", Json::Bool(false)),
                    ("path", Json::str(&path)),
                    ("problems", problems_json(&proposal)),
                    (
                        "hint",
                        Json::str(
                            "Fix these and call propose_wiki_page once more for this page. Nothing was written.",
                        ),
                    ),
                ],
            )
        };
        self.hold(proposal);
        execution
    }

    /// Keeps the refused draft, so the person sees that this page was tried and why it may not
    /// be written.
    fn hold_blocked(&mut self, args: &Json, target: &Target, blocked: Blocked) -> ToolExecution {
        let path = target.path();
        let mut proposal = self.draft(args, target, blocked.existing);
        proposal.ok = false;
        proposal
            .problems
            .insert(0, read_problem(blocked.code, blocked.message.as_str()));
        let execution = failed(
            &path,
            blocked.message,
            vec![
                ("proposed", Json::Bool(false)),
                ("path", Json::str(&path)),
                ("slug", Json::str(&target.slug)),
                ("reason", Json::str(blocked.reason)),
                ("refusal", Json::str(blocked.reason)),
                ("problems", problems_json(&proposal)),
                (
                    "hint",
                    Json::str(
                        "Nothing was written. Read the current page as instructed, then propose it again with the returned receipt.",
                    ),
                ),
            ],
        );
        self.hold(proposal);
        execution
    }
}

fn problems_json(proposal: &WikiPageProposal) -> Json {
    Json::Array(
        proposal
            .problems
            .iter()
            .map(|found| {
                Json::object(vec![
                    ("code", Json::str(&found.code)),
                    ("message", Json::str(&found.message)),
                ])
            })
            .collect(),
    )
}
