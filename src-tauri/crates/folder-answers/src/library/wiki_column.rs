//! The wiki's column: the pages by what they are, the ones that need a look first.

use std::collections::HashSet;
use std::sync::Arc;

use folder_views::{
    AgentFinding, ReaderClock, WikiEntry, WikiGroup, WikiIndex, WikiPage, WikiReason, WriteUpLink,
    agent_findings, source_doubts,
};
use serde::{Deserialize, Serialize};
#[cfg(feature = "typescript")]
use ts_rs::TS;

use super::changes::count;
use super::pages::LibraryPage;
use super::reader::LibraryReader;

/// What the last Check by an agent says of some pages.
#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CheckFinding {
    pub code: CheckFindingCode,
    /// As the report names them, under `wiki/` or not.
    pub pages: Vec<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "kebab-case")]
pub enum CheckFindingCode {
    Disagreement,
    Superseded,
    MissingLink,
}

impl From<CheckFindingCode> for AgentFinding {
    fn from(code: CheckFindingCode) -> Self {
        match code {
            CheckFindingCode::Disagreement => Self::Disagreement,
            CheckFindingCode::Superseded => Self::Superseded,
            CheckFindingCode::MissingLink => Self::MissingLink,
        }
    }
}

/// Why a page needs a look.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum WikiRowReason {
    Disagreement,
    Superseded,
    /// The hash it recorded is not its source's.
    Stale,
    /// It recorded no hash of a source.
    Unhashed,
    /// A check it fails, by its code.
    Rule {
        code: &'static str,
    },
    MissingLink,
}

impl From<WikiReason> for WikiRowReason {
    fn from(reason: WikiReason) -> Self {
        match reason {
            WikiReason::Disagreement => Self::Disagreement,
            WikiReason::Superseded => Self::Superseded,
            WikiReason::Stale => Self::Stale,
            WikiReason::Unhashed => Self::Unhashed,
            WikiReason::Rule(code) => Self::Rule { code },
            WikiReason::MissingLink => Self::MissingLink,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "camelCase")]
pub struct WikiRow {
    pub slug: Box<str>,
    /// Composed.
    pub title: Box<str>,
    /// `null` for no date, or one the clock has not reached.
    #[cfg_attr(feature = "typescript", ts(type = "number | null"))]
    pub written_at_ms: Option<i64>,
    /// The page's own group; one with reasons is listed under `attention` too.
    pub home: String,
    /// The most serious first; empty when the page needs nobody.
    pub reasons: Vec<WikiRowReason>,
}

impl From<&WikiEntry> for WikiRow {
    fn from(entry: &WikiEntry) -> Self {
        Self {
            slug: entry.slug.clone(),
            title: entry.title.clone(),
            written_at_ms: entry.written_at_ms,
            home: key_of(&entry.home),
            reasons: entry.reasons.iter().copied().map(Into::into).collect(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "camelCase")]
pub struct WikiRowGroup {
    /// `attention`, `answers`, `folder:<name>`, `several`, `one` or `none`.
    pub key: String,
    /// Every page of it.
    pub count: u32,
    /// Newest first: all of them, or a large wiki's newest five.
    pub rows: Vec<WikiRow>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "camelCase")]
pub struct WikiColumn {
    /// In the order they are shown.
    pub groups: Vec<WikiRowGroup>,
    /// The group asked for whole; `null` once no page is in it.
    pub whole: Option<WikiRowGroup>,
    /// The pages asked for, in the order asked.
    pub named: Vec<WikiRow>,
}

fn key_of(group: &WikiGroup) -> String {
    match group {
        WikiGroup::Attention => "attention".to_string(),
        WikiGroup::Answers => "answers".to_string(),
        WikiGroup::Folder(name) => format!("folder:{name}"),
        WikiGroup::SeveralSources => "several".to_string(),
        WikiGroup::OneSource => "one".to_string(),
        WikiGroup::NoSource => "none".to_string(),
    }
}

fn group_of(key: &str) -> Option<WikiGroup> {
    Some(match key {
        "attention" => WikiGroup::Attention,
        "answers" => WikiGroup::Answers,
        "several" => WikiGroup::SeveralSources,
        "one" => WikiGroup::OneSource,
        "none" => WikiGroup::NoSource,
        _ => WikiGroup::Folder(key.strip_prefix("folder:")?.into()),
    })
}

fn rows(entries: &[Arc<WikiEntry>]) -> Vec<WikiRow> {
    entries.iter().map(|entry| (&**entry).into()).collect()
}

/// What each page may need a look for, as the folder stands.
pub(super) struct Doubts<'a> {
    pub findings: &'a [CheckFinding],
    /// Every page's claim on every source.
    pub claims: Vec<WriteUpLink<'a>>,
}

/// The column in one language, held between questions.
#[derive(Debug)]
pub(super) struct HeldColumn {
    index: WikiIndex,
    listed: HashSet<Arc<str>>,
}

impl HeldColumn {
    pub fn new(reader: &LibraryReader) -> Self {
        let offset = |moment| reader.offset_minutes(moment);
        let no_pages: [WikiPage<'_, &str>; 0] = [];
        Self {
            index: WikiIndex::new(reader.names(), clock_of(reader, &offset), no_pages),
            listed: HashSet::new(),
        }
    }

    /// O(pages + claims), and each changed group sorted.
    pub fn follow(
        &mut self,
        reader: &LibraryReader,
        pages: &[Arc<LibraryPage>],
        doubts: &Doubts<'_>,
    ) {
        let found = agent_findings(
            doubts
                .findings
                .iter()
                .map(|finding| (finding.code.into(), finding.pages.as_slice())),
        );
        let doubted = source_doubts(doubts.claims.iter().copied());
        let pages: Vec<(&LibraryPage, Vec<&str>)> = pages
            .iter()
            .filter(|page| !page.is_furniture)
            .map(|page| {
                let problems = page.verdict.iter().flat_map(|verdict| &verdict.problems);
                (&**page, problems.map(|problem| &*problem.code).collect())
            })
            .collect();
        let listed = pages.iter().map(|(page, _)| Arc::clone(&page.slug));
        let before = std::mem::replace(&mut self.listed, listed.collect());
        let offset = |moment| reader.offset_minutes(moment);
        self.index.update(
            clock_of(reader, &offset),
            before.difference(&self.listed).map(|slug| &**slug),
            pages.iter().map(|(page, checks)| WikiPage {
                slug: &page.slug,
                title: &page.title,
                compiled_at: page.compiled_at.as_deref(),
                sources: page.source_paths.len(),
                checks,
                agent: found.get(&*page.slug).copied().unwrap_or_default(),
                doubt: doubted.get(&*page.slug).copied(),
            }),
        );
    }

    /// The groups, with the one named `whole` in full and the pages `named`.
    pub fn column(&self, whole: Option<&str>, named: &[String]) -> WikiColumn {
        let whole = whole.and_then(|key| {
            let entries = self.index.group(&group_of(key)?);
            (!entries.is_empty()).then(|| WikiRowGroup {
                key: key.to_string(),
                count: count(entries.len()),
                rows: rows(entries),
            })
        });
        let groups = self.index.groups().into_iter().map(|view| WikiRowGroup {
            key: key_of(view.group),
            count: count(view.count),
            rows: rows(view.shown),
        });
        let named = named.iter().filter_map(|slug| self.index.entry(slug));
        WikiColumn {
            groups: groups.collect(),
            whole,
            named: named.map(Into::into).collect(),
        }
    }
}

fn clock_of<'a>(reader: &LibraryReader, offset_minutes: &'a dyn Fn(i64) -> i64) -> ReaderClock<'a> {
    ReaderClock {
        now_ms: reader.now_ms,
        offset_minutes,
    }
}
