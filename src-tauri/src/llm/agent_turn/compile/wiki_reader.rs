//! `read_wiki_page`: one page in chunks the model follows by cursor, and the receipt only a
//! complete read of the current page earns. A replacement needs that receipt, so a page the model
//! has not seen whole, or that changed since, is never replaced.

use std::collections::HashSet;

use answer_format::utf16;
use answer_format::whitespace::trim;
use vault_document::Document;
use vault_document::frontmatter::Value;
use wiki_pages::{WIKI_DIR, is_wiki_furniture_slug};

use super::super::ordered_json::{self, Json};
use super::super::protocol::ToolOutcome;
use super::super::rounds::AGENT_TURN_VAULT_CHAR_CAP;
use super::super::tool_branches::{ToolExecution, wrap_untrusted};
use super::proposal::without_md;
use super::protocol::PageSnapshot;
use super::tools::{Budget, Surroundings, js_text_of};
use super::{count, grouped};

const CHUNK_CHAR_CAP: usize = 4_000;
const NEW_NAME_MAX_CHARS: usize = 80;
/// `Number.MAX_SAFE_INTEGER`.
const LARGEST_CURSOR: f64 = 9_007_199_254_740_991.0;

/// A page a call names: listed, or a new one at the top of `wiki/`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct Target {
    /// From the folder's root, without `.md`.
    pub slug: String,
}

impl Target {
    pub(super) fn path(&self) -> String {
        format!("{}.md", self.slug)
    }
}

/// Characters no page address holds: a path separator of another system, a link's fragment and
/// query marks, and controls.
fn has_refused_character(address: &str) -> bool {
    address.contains(|character: char| {
        matches!(character, '\\' | '#' | '?') || character.is_ascii_control()
    })
}

/// A retained answer, which belongs to the person and is never compiled.
fn is_retained_answer(slug: &str) -> bool {
    slug.strip_prefix(WIKI_DIR)
        .and_then(|rest| rest.strip_prefix("/answers"))
        .is_some_and(|rest| rest.is_empty() || rest.starts_with('/'))
}

/// The slug of a page below `wiki/` that Compile may open, or `None`. It is an address only; the
/// folder's list decides whether the page exists.
pub(super) fn page_address(value: &str) -> Option<&str> {
    let raw = trim(value);
    let slug = without_md(raw).unwrap_or(raw);
    (is_plain_page(slug) && !is_retained_answer(slug)).then_some(slug)
}

/// Whether a slug lies below `wiki/` with no part that is empty, hidden or furniture.
pub(super) fn is_plain_page(slug: &str) -> bool {
    let hidden = |part: &str| part.is_empty() || part.starts_with(['.', '_']);
    !has_refused_character(slug)
        && slug
            .strip_prefix(WIKI_DIR)
            .and_then(|rest| rest.strip_prefix('/'))
            .is_some_and(|below| !below.split('/').any(hidden))
}

/// Whether a path the turn reported is a page address spelled in full.
pub(super) fn is_page_path(path: &str) -> bool {
    path.strip_suffix(".md")
        .is_some_and(|slug| page_address(path) == Some(slug))
}

/// `quarter-plan` and `wiki/quarter-plan.md` both name a page at the top of `wiki/`.
fn new_target(value: &str) -> Option<Target> {
    let raw = trim(value);
    let name = match raw
        .strip_prefix(WIKI_DIR)
        .and_then(|rest| rest.strip_prefix('/'))
    {
        Some(rest) => rest.strip_suffix(".md")?,
        None => raw,
    };
    let is_word = |word: &str| {
        !word.is_empty()
            && word
                .bytes()
                .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit())
    };
    let slug = format!("{WIKI_DIR}/{name}");
    (name.len() <= NEW_NAME_MAX_CHARS
        && name.split('-').all(is_word)
        && !is_wiki_furniture_slug(&slug)
        && !is_retained_answer(&slug))
    .then_some(Target { slug })
}

/// What the turn knows of one page it asked for.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct PageRead {
    /// `None` for a page that does not exist.
    pub snapshot: Option<PageSnapshot>,
    /// Where the next chunk starts; `None` once the page was given whole.
    pub next_cursor: Option<usize>,
    /// The receipt of a complete read.
    pub receipt: Option<String>,
    /// The read can no longer authorize a replacement.
    pub failed: bool,
}

/// A page whose ready proposal no longer stands, and why.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct Revocation {
    pub slug: String,
    pub code: &'static str,
    pub message: String,
}

/// The refusal of one read, before it is written as the reply.
struct Refusal<'a> {
    reason: &'static str,
    summary: &'a str,
    extra: Vec<(&'static str, Json)>,
}

pub(super) struct WikiReader {
    /// Every page that exists and that Compile may open.
    listed: HashSet<String>,
    reads: Vec<(String, PageRead)>,
    revocations: Vec<Revocation>,
}

impl WikiReader {
    pub(super) fn new<'a>(slugs: impl Iterator<Item = &'a str>) -> WikiReader {
        WikiReader {
            listed: slugs.filter_map(page_address).map(str::to_string).collect(),
            reads: Vec::new(),
            revocations: Vec::new(),
        }
    }

    /// The page a call names: a listed one by its exact address or top-level name, else a new one.
    pub(super) fn target(&self, value: Option<&Json>) -> Option<Target> {
        let value = value?.as_str()?;
        if let Some(slug) = page_address(value).filter(|slug| self.listed.contains(*slug)) {
            return Some(Target {
                slug: slug.to_string(),
            });
        }
        new_target(value)
    }

    pub(super) fn read_of(&self, slug: &str) -> Option<&PageRead> {
        self.reads
            .iter()
            .find_map(|(known, read)| (known == slug).then_some(read))
    }

    /// The read of this page can no longer authorize a replacement.
    pub(super) fn mark_failed(&mut self, slug: &str) {
        if let Some((_, read)) = self.reads.iter_mut().find(|(known, _)| known == slug) {
            read.failed = true;
        }
    }

    fn set(&mut self, slug: &str, read: PageRead) {
        match self.reads.iter_mut().find(|(known, _)| known == slug) {
            Some((_, known)) => *known = read,
            None => self.reads.push((slug.to_string(), read)),
        }
    }

    /// The proposals the last call made untrue.
    pub(super) fn take_revocations(&mut self) -> Vec<Revocation> {
        std::mem::take(&mut self.revocations)
    }

    fn revoke(&mut self, slug: &str, code: &'static str, message: String) {
        self.revocations.push(Revocation {
            slug: slug.to_string(),
            code,
            message,
        });
    }

    fn invalidate(&mut self, slug: &str, code: &'static str, message: String) {
        self.mark_failed(slug);
        self.revoke(slug, code, message);
    }

    pub(super) fn execute(
        &mut self,
        args: &Json,
        world: &mut dyn Surroundings,
        budget: &mut Budget,
    ) -> ToolExecution {
        let Some(target) = self.target(args.get("slug")) else {
            return refused(
                &js_text_of(args.get("slug")),
                None,
                Refusal {
                    reason: "path-refused",
                    summary: "Refused the Wiki path before opening the vault",
                    extra: vec![(
                        "detail",
                        Json::str(
                            "Use a safe basename for a new page or an exact listed Wiki address for an existing page.",
                        ),
                    )],
                },
            );
        };
        // `from` is an older spelling of `cursor`.
        let asked = args.get("cursor").or_else(|| args.get("from"));
        let cursor = match asked.map(whole_cursor) {
            None => None,
            Some(Some(cursor)) => Some(cursor),
            Some(None) => {
                self.invalidate(
                    &target.slug,
                    "wiki-cursor-invalid",
                    "The Wiki continuation cursor was not a non-negative integer.".into(),
                );
                return target.refuse(Refusal {
                    reason: "invalid-cursor",
                    summary: "The Wiki continuation cursor is invalid",
                    extra: vec![("cursor", asked.cloned().unwrap_or(Json::Null))],
                });
            }
        };
        let in_progress = self
            .read_of(&target.slug)
            .is_some_and(|read| !read.failed && read.next_cursor.is_some());
        match cursor {
            // Zero may restart a failed or complete read, never skip one in progress.
            Some(cursor) if cursor > 0 || in_progress => {
                self.continue_read(&target, cursor, world, budget)
            }
            None if in_progress => {
                self.revoke(
                    &target.slug,
                    "wiki-read-restarted",
                    "The Wiki read was restarted before its previous cursor was consumed.".into(),
                );
                target.refuse(Refusal {
                    reason: "cursor-required",
                    summary: "Continue the existing Wiki read with its returned cursor",
                    extra: Vec::new(),
                })
            }
            _ => self.start_read(&target, world, budget),
        }
    }

    fn start_read(
        &mut self,
        target: &Target,
        world: &mut dyn Surroundings,
        budget: &mut Budget,
    ) -> ToolExecution {
        let slug = &target.slug;
        let path = target.path();
        let known_exists = self.read_of(slug).map(|read| read.snapshot.is_some());
        if known_exists.is_some() {
            self.invalidate(
                slug,
                "wiki-read-restarted",
                "The previous Wiki receipt is no longer valid; the page is being read again."
                    .into(),
            );
        }
        let nowhere = |exists: Json| {
            vec![
                ("exists", exists),
                ("cursor", count(0)),
                ("nextCursor", Json::Null),
            ]
        };
        let page = match world.page(slug) {
            Ok(page) => page,
            Err(_) => {
                let message = format!("Could not read {path} on this turn");
                self.invalidate(slug, "wiki-unreadable", format!("{message}."));
                return target.refuse(Refusal {
                    reason: "unreadable",
                    summary: &message,
                    extra: nowhere(known_exists.map_or(Json::Null, Json::Bool)),
                });
            }
        };
        let Some(page) = page else {
            if known_exists == Some(true) {
                return self.page_deleted(target, nowhere(Json::Bool(false)));
            }
            self.set(
                slug,
                PageRead {
                    snapshot: None,
                    next_cursor: None,
                    receipt: None,
                    failed: false,
                },
            );
            return absent(target);
        };
        // A page with a `kind` is an ontology node: not the writer's to read or rewrite.
        let is_node = matches!(
            Document::from_text(&page.text).frontmatter().get("kind"),
            Some(Value::Text(kind)) if !trim(kind).is_empty()
        );
        if is_node {
            self.invalidate(
                slug,
                "wiki-kind-present",
                format!("{slug} is an ontology node and cannot be compiled."),
            );
            return target.refuse(Refusal {
                reason: "wiki-kind-present",
                summary: &format!(
                    "{slug} is an ontology node and cannot be read or rewritten by Compile."
                ),
                extra: Vec::new(),
            });
        }
        self.set(
            slug,
            PageRead {
                snapshot: Some(page),
                next_cursor: Some(0),
                receipt: None,
                failed: false,
            },
        );
        self.chunk(target, 0, world, budget)
    }

    fn page_deleted(&mut self, target: &Target, extra: Vec<(&'static str, Json)>) -> ToolExecution {
        let message = format!("{} disappeared while it was being read", target.path());
        self.invalidate(&target.slug, "wiki-page-deleted", format!("{message}."));
        target.refuse(Refusal {
            reason: "page-deleted",
            summary: &message,
            extra,
        })
    }

    fn continue_read(
        &mut self,
        target: &Target,
        cursor: usize,
        world: &mut dyn Surroundings,
        budget: &mut Budget,
    ) -> ToolExecution {
        let slug = &target.slug;
        let path = target.path();
        let refuse = |reason, summary: &str, extra| {
            target.refuse(Refusal {
                reason,
                summary,
                extra,
            })
        };
        let Some(previous) = self.read_of(slug) else {
            self.invalidate(
                slug,
                "wiki-read-missing",
                "The Wiki read must start at cursor 0 before a continuation.".into(),
            );
            return refuse(
                "missing-read",
                "No prior Wiki read exists for this continuation",
                Vec::new(),
            );
        };
        if previous.failed {
            return refuse(
                "read-invalidated",
                "The previous Wiki read was invalidated; start a new turn",
                Vec::new(),
            );
        }
        let Some(expected) = previous.next_cursor else {
            self.revoke(
                slug,
                "wiki-read-complete",
                "The Wiki page was already read completely; use its receipt for replacement."
                    .into(),
            );
            return refuse(
                "read-complete",
                "The Wiki page was already read completely",
                Vec::new(),
            );
        };
        if cursor != expected {
            let message = "The Wiki continuation cursor did not match the returned next cursor";
            self.invalidate(slug, "wiki-cursor-mismatch", format!("{message}."));
            return refuse(
                "cursor-mismatch",
                message,
                vec![
                    ("cursor", count(cursor)),
                    ("expectedCursor", count(expected)),
                ],
            );
        }
        let at = |exists: bool| vec![("exists", Json::Bool(exists)), ("cursor", count(cursor))];
        match world.page(slug) {
            Err(_) => {
                let message = format!("Could not re-read {path} on this turn");
                self.invalidate(slug, "wiki-unreadable", format!("{message}."));
                refuse("unreadable", &message, at(true))
            }
            Ok(None) => self.page_deleted(target, at(false)),
            Ok(current) if current != previous.snapshot => {
                let message = format!("{path} changed while it was being read");
                self.invalidate(slug, "wiki-page-changed", format!("{message}."));
                refuse("page-changed", &message, at(true))
            }
            Ok(_) => self.chunk(target, cursor, world, budget),
        }
    }

    /// The part of the page that starts at `cursor`. O(page); a page larger than the turn's
    /// budget stops being read after ten chunks.
    fn chunk(
        &mut self,
        target: &Target,
        cursor: usize,
        world: &mut dyn Surroundings,
        budget: &mut Budget,
    ) -> ToolExecution {
        let slug = &target.slug;
        let path = target.path();
        let snapshot = self.read_of(slug).and_then(|read| read.snapshot.as_ref());
        let whole = snapshot.map_or("", |page| page.text.as_str());
        let total = utf16::len(whole);
        // A character the cap would cut in half opens the next chunk instead.
        let text = utf16::slice(whole, cursor, cursor + CHUNK_CHAR_CAP).to_string();
        let length = utf16::len(&text);
        let end = cursor + length;
        let complete = end == total;
        let coverage = |end: usize, complete: bool| {
            Json::object(vec![
                ("start", count(cursor)),
                ("end", count(end)),
                ("total", count(total)),
                ("complete", Json::Bool(complete)),
            ])
        };
        if !budget.reserve(length) {
            self.invalidate(
                slug,
                "wiki-read-over-budget",
                "The current Wiki page could not be read within the 40,000-character turn budget."
                    .into(),
            );
            return target.refuse(Refusal {
                reason: "over-budget",
                summary: "The Wiki read stopped before this chunk could be returned",
                extra: vec![
                    ("exists", Json::Bool(true)),
                    ("cursor", count(cursor)),
                    ("nextCursor", count(cursor)),
                    ("coverage", coverage(cursor, false)),
                    ("remainingChars", count(total - cursor)),
                    ("budget", count(AGENT_TURN_VAULT_CHAR_CAP)),
                    ("used", count(budget.used())),
                ],
            });
        }
        let receipt = complete.then(|| world.receipt());
        let next_cursor = (!complete).then_some(end);
        if let Some((_, read)) = self.reads.iter_mut().find(|(known, _)| known == slug) {
            read.next_cursor = next_cursor;
            read.receipt.clone_from(&receipt);
        }
        let next = next_cursor.map_or(Json::Null, count);
        let mut reply = vec![
            ("path", Json::str(&path)),
            ("slug", Json::str(slug)),
            ("exists", Json::Bool(true)),
            ("readable", Json::Bool(true)),
            ("cursor", count(cursor)),
            // `from` and `next` are older spellings some local runners still follow.
            ("from", count(cursor)),
            ("nextCursor", next.clone()),
        ];
        if next_cursor.is_some() {
            reply.push(("next", next));
        }
        reply.extend([
            ("complete", Json::Bool(complete)),
            ("truncated", Json::Bool(!complete)),
            ("coverage", coverage(end, complete)),
            ("totalChars", count(total)),
            ("remainingChars", count(total - end)),
            ("text", Json::String(wrap_untrusted(&text))),
        ]);
        if let Some(receipt) = receipt {
            reply.push(("receipt", Json::String(receipt)));
        }
        ToolExecution {
            content: ordered_json::to_text(&Json::object(reply)),
            is_error: false,
            outcome: ToolOutcome::Ok,
            summary: if complete {
                format!("Read {path} completely; the replacement receipt is ready")
            } else {
                format!(
                    "Read {path} characters {}\u{2013}{}",
                    grouped(cursor),
                    grouped(end)
                )
            },
            target: path,
            read_slugs: Vec::new(),
            vault_chars: length,
            applied: false,
        }
    }
}

/// A cursor the model sent back: a whole number from zero, at most JavaScript's largest exact one.
fn whole_cursor(value: &Json) -> Option<usize> {
    let number = value.as_f64()?;
    ((0.0..=LARGEST_CURSOR).contains(&number) && number.fract() == 0.0).then_some(number as usize)
}

impl Target {
    fn refuse(&self, refusal: Refusal<'_>) -> ToolExecution {
        refused(&self.path(), Some(&self.slug), refusal)
    }
}

fn refused(path: &str, slug: Option<&str>, refusal: Refusal<'_>) -> ToolExecution {
    let mut reply = vec![("path", Json::str(path))];
    reply.extend(slug.map(|slug| ("slug", Json::str(slug))));
    reply.extend([
        ("readable", Json::Bool(false)),
        ("reason", Json::str(refusal.reason)),
        ("refusal", Json::str(refusal.reason)),
        ("complete", Json::Bool(false)),
    ]);
    reply.extend(refusal.extra);
    ToolExecution {
        content: ordered_json::to_text(&Json::object(reply)),
        is_error: true,
        outcome: ToolOutcome::Error,
        target: path.to_string(),
        summary: refusal.summary.to_string(),
        read_slugs: Vec::new(),
        vault_chars: 0,
        applied: false,
    }
}

/// The reply for a page that does not exist: the model may propose it as a new one.
fn absent(target: &Target) -> ToolExecution {
    let path = target.path();
    let reply = Json::object(vec![
        ("path", Json::str(&path)),
        ("slug", Json::str(&target.slug)),
        ("exists", Json::Bool(false)),
        ("readable", Json::Bool(false)),
        ("cursor", count(0)),
        ("from", count(0)),
        ("nextCursor", Json::Null),
        ("complete", Json::Bool(true)),
        ("truncated", Json::Bool(false)),
        (
            "coverage",
            Json::object(vec![
                ("start", count(0)),
                ("end", count(0)),
                ("total", count(0)),
                ("complete", Json::Bool(true)),
            ]),
        ),
        ("totalChars", count(0)),
        ("remainingChars", count(0)),
        ("text", Json::str("")),
    ]);
    ToolExecution {
        content: ordered_json::to_text(&reply),
        is_error: false,
        outcome: ToolOutcome::Ok,
        summary: format!("{path} does not exist; a create-only proposal is allowed"),
        target: path,
        read_slugs: Vec::new(),
        vault_chars: 0,
        applied: false,
    }
}
