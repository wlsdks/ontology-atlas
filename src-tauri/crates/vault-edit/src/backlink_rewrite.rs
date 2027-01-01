//! Moving every reference to a node when it is renamed, merged away or given another kind: the
//! graph lists that name it, the `domain:` that names it, the notes written about it, and the
//! links to it in other bodies. The result is a plan of whole new file texts; nothing is written
//! here.
//!
//! What a name means is asked of [`ReferenceIndex`], as every reader asks it: of the vault before the
//! move and of the vault after it. Every relation then names after the move what it named before.

use std::borrow::Cow;
use std::sync::LazyLock;

use confined_files::{ModifiedTime, unwritable_slug_reason};
use regex::{Captures, Regex};
use vault_document::nfc;
use vault_document::schema::{CONTAINMENT_LISTS, GRAPH_ARRAY_KEYS, containment_list};
use vault_document::{Document, LoadedDocument, ReferenceIndex, tail_of};

use crate::document_edit::EditRefusal;
use crate::held_value::{NOTES_KEY, held_notes};
use crate::node_fields::NodeFields;
use crate::relative_links::{relative_link, resolved_link};
use crate::setting::Setting;
use crate::source_document::{SourceDocument, SourceRefusal};
use crate::value_edit::{Emptied, Kept, edit_list, edit_notes, edit_text};

/// What to redirect, and how.
pub struct Redirect<'a> {
    pub from: &'a str,
    pub to: &'a str,
    /// Slugs left alone: a node about to be replaced whole must not also be rewritten.
    pub exclude: &'a [String],
    /// Set when the target changes kind, so referrers move it between their kind-named lists.
    pub target_kind: Option<&'a str>,
}

impl<'a> Redirect<'a> {
    /// A note that moves to a slug no other note has.
    pub fn of_move(from: &'a str, to: &'a str) -> Self {
        Self {
            from,
            to,
            exclude: &[],
            target_kind: None,
        }
    }
}

/// One document that would change.
#[derive(Debug, Clone)]
pub struct ReferrerUpdate {
    pub slug: String,
    /// The keys that change, in file order of first change.
    pub keys: Vec<String>,
    pub body_changed: bool,
}

/// An entry a kind change moved from one of its holder's lists to the list for the new kind.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MovedEntry {
    pub reference: String,
    pub from: &'static str,
    pub to: &'static str,
}

/// An entry a kind change left where it was, because its holder keeps no list for the new kind.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct KeptEntry {
    pub slug: String,
    pub key: String,
    pub reference: String,
    pub holder_kind: String,
}

/// A referrer's new text, made from the file as it was read.
#[derive(Debug, Clone)]
pub struct Rewrite {
    pub source: SourceDocument,
    pub text: String,
}

#[derive(Debug, Default)]
pub struct RedirectPlan {
    pub updates: Vec<ReferrerUpdate>,
    pub kept_in_place: Vec<KeptEntry>,
    /// Referrers a write tool never edits (agent instruction files, hidden paths): left as they were.
    pub unwritable_referrers: Vec<String>,
    pub rewrites: Vec<Rewrite>,
    /// The notes about the target in the file it becomes, which go with the references they explain,
    /// and the comments that go with a note.
    pub removed_notes: Vec<RemovedNote>,
}

/// A note that is in no file after the move.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RemovedNote {
    /// The file that held it.
    pub slug: String,
    pub text: String,
}

/// Why references cannot be moved. Nothing is changed then, in any file.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum RedirectRefusal {
    Unreadable(SourceRefusal),
    /// The files that refer to the target and cannot be rewritten without losing text.
    Referrers(Vec<(String, EditRefusal)>),
}

impl From<SourceRefusal> for RedirectRefusal {
    fn from(refusal: SourceRefusal) -> Self {
        Self::Unreadable(refusal)
    }
}

/// The referrers one refusal explains; the rest are counted.
const REFUSED_FILES_EXPLAINED: usize = 10;

impl std::fmt::Display for RedirectRefusal {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        let referrers = match self {
            Self::Unreadable(refusal) => return refusal.fmt(formatter),
            Self::Referrers(referrers) => referrers,
        };
        formatter.write_str(
            "Nothing was changed: a reference could not be moved without losing text.",
        )?;
        for (slug, refusal) in referrers.iter().take(REFUSED_FILES_EXPLAINED) {
            write!(formatter, " In \"{slug}\": {refusal}")?;
        }
        match referrers.len().saturating_sub(REFUSED_FILES_EXPLAINED) {
            0 => Ok(()),
            more => write!(formatter, " And {more} more files."),
        }
    }
}

impl std::error::Error for RedirectRefusal {}

/// What becomes of the document that holds the new slug already, where one does.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum AtTarget {
    /// The moved one is merged into it.
    Stays,
    IsReplaced,
}

/// What each name means before and after `from` becomes `to`.
pub(crate) struct Names<'a> {
    pub(crate) from: &'a str,
    pub(crate) to: &'a str,
    before: ReferenceIndex<'a>,
    after: ReferenceIndex<'a>,
    /// One of these stands in every text that names the target.
    last_parts: Vec<Cow<'a, str>>,
}

impl<'a> Names<'a> {
    pub(crate) fn new(documents: &'a [LoadedDocument], redirect: &Redirect<'a>) -> Self {
        let named = documents
            .iter()
            .map(|document| (document.slug(), document.frontmatter().text("slug")));
        let (from, to) = (redirect.from, redirect.to);
        if redirect.exclude.iter().any(|replaced| replaced == to) {
            Self::of(named, from, to, AtTarget::IsReplaced)
        } else {
            Self::of(named, from, to, AtTarget::Stays)
        }
    }

    /// O(documents). Each is its slug and the `slug:` it declares.
    fn of(
        documents: impl Iterator<Item = (&'a str, Option<&'a str>)> + Clone,
        from: &'a str,
        to: &'a str,
        at_target: AtTarget,
    ) -> Self {
        let named = |(slug, declared): (&'a str, Option<&'a str>)| vault_document::Names {
            slug: nfc(slug),
            declared: declared.map(Cow::Borrowed),
            target: slug,
        };
        let is_at_target = |slug: &str| slug == nfc(to);
        let declared = documents
            .clone()
            .find(|(slug, _)| *slug == from)
            .and_then(|(_, declared)| declared)
            .map(answer_format::whitespace::trim);
        let is_merge = at_target == AtTarget::Stays
            && from != to
            && documents.clone().any(|(slug, _)| is_at_target(slug));
        // An alias goes along with a moved file, and goes with a merged one.
        let moved = (!is_merge).then_some((to, declared.filter(|name| nfc(name) != from)));
        let stays = documents
            .clone()
            .filter(|(slug, _)| *slug != from && (is_merge || !is_at_target(slug)));
        let mut last_parts = vec![Cow::Borrowed(tail_of(from))];
        last_parts.extend(declared.map(|name| nfc(tail_of(name))));
        Self {
            from,
            to,
            before: ReferenceIndex::of_names(documents.map(named)),
            after: ReferenceIndex::of_names(stays.chain(moved).map(named)),
            last_parts,
        }
    }

    /// The name `reference` becomes, or `None` when it does not name the target. It stays as short as
    /// it was while that still names the target alone.
    pub(crate) fn moved(&self, reference: &str) -> Option<String> {
        let name = nfc(answer_format::whitespace::trim(reference));
        if name == self.from {
            return Some(self.to.to_string());
        }
        if self.before.resolve(&name) != Some(self.from) {
            return None;
        }
        let names_it_after = |short: &str| self.after.resolve(short) == Some(self.to);
        if names_it_after(&name) {
            return Some(reference.to_string());
        }
        let is_an_ending = self.from.ends_with(name.as_ref());
        let short = is_an_ending.then(|| last_segments(self.to, name.split('/').count()));
        let short = short.filter(|short| names_it_after(short));
        Some(short.unwrap_or(self.to).to_string())
    }

    /// The whole slug of the other node `reference` names, where the move takes that meaning from it:
    /// the target's new slug ends as that node's does.
    fn taken_from_another(&self, reference: &str) -> Option<String> {
        let named = self
            .before
            .resolve(reference)
            .filter(|slug| *slug != self.from)?;
        (self.after.resolve(reference) != Some(named)).then(|| named.to_string())
    }

    fn changes(&self, reference: &str) -> bool {
        self.moved(reference).is_some() || self.taken_from_another(reference).is_some()
    }

    /// The file the link `(target.md)` in the note `referrer` leads to after the move. A target that
    /// is the moved note's slug names it; any other is read from the referrer's folder, as every
    /// Markdown reader does, and one that leads to another note, or starts with a dot, is nothing but a
    /// path from there.
    fn moved_file_link(&self, target: &str, referrer: &str) -> Option<String> {
        let is_slug = nfc(target) == self.from;
        if !is_slug && let Some(leads_to) = resolved_link(target, referrer) {
            let leads_to = nfc(&leads_to);
            if leads_to == self.from {
                return Some(relative_link(referrer, self.to));
            }
            if self.before.has_slug(&leads_to) {
                return None;
            }
        }
        if target.starts_with('.') {
            return None;
        }
        self.moved(target).map(|slug| format!("{slug}.md"))
    }
}

/// The last `count` segments of `slug`, or all of it.
fn last_segments(slug: &str, count: usize) -> &str {
    let cut = slug.rmatch_indices('/').nth(count.saturating_sub(1));
    cut.and_then(|(at, _)| slug.get(at + 1..)).unwrap_or(slug)
}

static WIKI_LINK: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"\[\[([^\]\[|#\r\n]+)((?:#[^\]\[|\r\n]*)?(?:\|[^\]\[\r\n]*)?)\]\]")
        .expect("the wiki-link pattern is a valid literal")
});

static FILE_LINK: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"\(([^()\s]+)\.md(#[^()\s]*)?\)").expect("the file-link pattern is a valid literal")
});

fn moved_wiki_links<'b>(body: &'b str, names: &Names<'_>) -> Cow<'b, str> {
    WIKI_LINK.replace_all(body, |captures: &Captures<'_>| {
        let whole = captures.get(0).map_or("", |found| found.as_str());
        let target = captures.get(1).map_or("", |found| found.as_str());
        let rest = captures.get(2).map_or("", |found| found.as_str());
        match names.moved(answer_format::whitespace::trim(target)) {
            Some(moved) => format!("[[{moved}{rest}]]"),
            None => whole.to_string(),
        }
    })
}

/// `body` of the note `referrer` with every link shape to the target moved: `[[slug]]`,
/// `[[slug#h]]`, `[[slug|alias]]`, `(slug.md)` and `(slug.md#a)`. Bare prose paths are evidence, not
/// references.
fn moved_links(body: &str, referrer: &str, names: &Names<'_>) -> Option<String> {
    let after_wiki = moved_wiki_links(body, names);
    let mut changed = after_wiki != body;
    let after_file = FILE_LINK.replace_all(&after_wiki, |captures: &Captures<'_>| {
        let whole = captures.get(0).map_or("", |found| found.as_str());
        let target = captures.get(1).map_or("", |found| found.as_str());
        let anchor = captures.get(2).map_or("", |found| found.as_str());
        match names.moved_file_link(target, referrer) {
            Some(moved) => {
                changed = true;
                format!("({moved}{anchor})")
            }
            None => whole.to_string(),
        }
    });
    changed.then(|| after_file.into_owned())
}

/// What one referrer's text becomes, one key after another.
struct Edited {
    text: String,
    /// The keys that changed, in the order of their first change.
    touched: Vec<String>,
    removed_notes: Vec<String>,
}

impl Edited {
    fn change(
        &mut self,
        key: &str,
        edit: impl FnOnce(&str) -> Result<String, EditRefusal>,
    ) -> Result<(), EditRefusal> {
        let next = edit(&self.text)?;
        if next != self.text {
            self.text = next;
            if !self.touched.iter().any(|held| held == key) {
                self.touched.push(key.to_string());
            }
        }
        Ok(())
    }

    fn change_list(
        &mut self,
        key: &str,
        keep: &dyn Fn(&str) -> Kept,
        add: &[String],
    ) -> Result<(), EditRefusal> {
        self.change(key, |text| {
            edit_list(text, key, keep, add, Emptied::EmptyValue)
        })
    }
}

fn list_items(setting: Option<&Setting>) -> Vec<String> {
    match setting {
        Some(Setting::List(items)) => items
            .iter()
            .filter_map(|item| item.as_text().map(str::to_string))
            .collect(),
        _ => Vec::new(),
    }
}

fn is_reference_slot(key: &str) -> bool {
    key == "domain" || GRAPH_ARRAY_KEYS.contains(&key)
}

/// Moves every name of the target in the frontmatter. In the file the target becomes
/// (`rewriting_self`) the name would name itself, so the reference and its note go.
fn redirect_references(
    fields: &NodeFields,
    names: &Names<'_>,
    rewriting_self: bool,
    edited: &mut Edited,
) -> Result<(), EditRefusal> {
    let keep = |name: &str| match names.moved(name) {
        None => names.taken_from_another(name).map_or(Kept::Same, Kept::As),
        Some(_) if rewriting_self => Kept::Gone,
        Some(moved) if moved == name => Kept::Same,
        Some(moved) => Kept::As(moved),
    };
    for (key, value) in fields.entries() {
        match value {
            Setting::List(_) if GRAPH_ARRAY_KEYS.contains(&key.as_str()) => {
                edited.change_list(key, &keep, &[])?;
            }
            Setting::Text(text) if is_reference_slot(key) => {
                let next = match keep(text) {
                    Kept::Same => continue,
                    Kept::As(next) => Some(next),
                    Kept::Gone => None,
                };
                edited.change(key, |text| edit_text(text, key, next.as_deref()))?;
            }
            Setting::Map(_) if key == NOTES_KEY => {
                if rewriting_self {
                    edited.removed_notes = held_notes(&Document::from_text(&edited.text))
                        .into_iter()
                        .filter(|note| names.moved(&note.name).is_some())
                        .map(|note| note.text)
                        .collect();
                }
                let mut taken = Vec::new();
                edited.change(key, |text| {
                    let after = edit_notes(text, &keep, None)?;
                    taken = after.taken;
                    Ok(after.text)
                })?;
                let comments = taken.into_iter().map(|comment| comment.text);
                edited.removed_notes.extend(comments);
            }
            _ => {}
        }
    }
    Ok(())
}

#[expect(
    clippy::too_many_arguments,
    reason = "one pass over a referrer's lists fills both of its reports"
)]
fn move_between_lists(
    original: &NodeFields,
    holder_kind: &str,
    target_kind: &str,
    slug: &str,
    names: &Names<'_>,
    edited: &mut Edited,
    kept: &mut Vec<KeptEntry>,
    moved: &mut Vec<MovedEntry>,
) -> Result<(), EditRefusal> {
    let destination = containment_list(holder_kind, target_kind);
    let names_target = |value: &str| names.moved(value).is_some();
    for key in CONTAINMENT_LISTS.map(|row| row.list) {
        let Some(Setting::List(_)) = original.get(key) else {
            continue;
        };
        let written = list_items(original.get(key));
        let mut hits: Vec<String> = Vec::new();
        for value in written.iter().filter(|value| names_target(value)) {
            let moved = names.moved(value).unwrap_or_else(|| value.clone());
            if !hits.contains(&moved) {
                hits.push(moved);
            }
        }
        if hits.is_empty() || destination == Some(key) {
            continue;
        }
        let destination_written = destination.and_then(|name| original.get(name));
        let destination_blocked = destination.is_none()
            || destination_written.is_some_and(|written| !matches!(written, Setting::List(_)));
        if destination_blocked {
            for reference in hits {
                kept.push(KeptEntry {
                    slug: slug.to_string(),
                    key: key.to_string(),
                    reference,
                    holder_kind: holder_kind.to_string(),
                });
            }
            continue;
        }
        let Some(destination) = destination else {
            continue;
        };
        let already_listed = list_items(destination_written)
            .iter()
            .any(|value| names_target(value));
        let keep = |value: &str| {
            if names_target(value) || hits.iter().any(|hit| hit == value) {
                Kept::Gone
            } else {
                Kept::Same
            }
        };
        edited.change_list(key, &keep, &[])?;
        let add: &[String] = if already_listed { &[] } else { &hits };
        edited.change_list(destination, &|_: &str| Kept::Same, add)?;
        moved.extend(hits.iter().map(|reference| MovedEntry {
            reference: reference.clone(),
            from: key,
            to: destination,
        }));
    }
    if target_kind != "domain"
        && let Some(parent) = original
            .text("domain")
            .filter(|parent| names_target(parent))
    {
        kept.push(KeptEntry {
            slug: slug.to_string(),
            key: "domain".to_string(),
            reference: names.moved(parent).unwrap_or_else(|| parent.to_string()),
            holder_kind: holder_kind.to_string(),
        });
    }
    Ok(())
}

/// Every document that refers to `redirect.from`, as it would read after the move. `Err` names every
/// referrer that could not be read, or whose lines cannot be moved without losing text: a move
/// changes all its referrers or none.
pub fn plan_redirect(
    documents: &[LoadedDocument],
    redirect: &Redirect<'_>,
) -> Result<RedirectPlan, RedirectRefusal> {
    let renaming = redirect.from != redirect.to;
    let mut plan = RedirectPlan::default();
    if !renaming && redirect.target_kind.is_none() {
        return Ok(plan);
    }
    let names = Names::new(documents, redirect);
    let mut refused: Vec<(String, EditRefusal)> = Vec::new();
    for document in documents {
        let slug = document.slug();
        if slug == redirect.from || redirect.exclude.iter().any(|excluded| excluded == slug) {
            continue;
        }
        if !references_anything(document, &names, renaming, redirect.target_kind.is_some()) {
            continue;
        }
        let source = SourceDocument::read(document.file(), slug)?;
        let can_be_written = unwritable_slug_reason(slug).is_none();
        let agent_links = |body: &str| moved_links(body, slug, &names);
        let Referrer {
            edited, kept, text, ..
        } = match rewritten(&source, redirect, &names, &agent_links) {
            Ok(Some(referrer)) => referrer,
            Ok(None) => continue,
            Err(refusal) if can_be_written => {
                refused.push((slug.to_string(), refusal));
                continue;
            }
            Err(_) => {
                plan.unwritable_referrers.push(slug.to_string());
                continue;
            }
        };
        if text == source.raw {
            plan.kept_in_place.extend(kept);
            continue;
        }
        if !can_be_written {
            plan.unwritable_referrers.push(slug.to_string());
            continue;
        }
        plan.kept_in_place.extend(kept);
        plan.removed_notes
            .extend(edited.removed_notes.into_iter().map(|text| RemovedNote {
                slug: slug.to_string(),
                text,
            }));
        plan.updates.push(ReferrerUpdate {
            slug: slug.to_string(),
            keys: edited.touched,
            body_changed: text_body_changed(&source, &text),
        });
        plan.rewrites.push(Rewrite { source, text });
    }
    if refused.is_empty() {
        Ok(plan)
    } else {
        Err(RedirectRefusal::Referrers(refused))
    }
}

pub(crate) struct Referrer {
    edited: Edited,
    /// The entries a kind change moved from one of its lists to another.
    pub(crate) moved: Vec<MovedEntry>,
    pub(crate) kept: Vec<KeptEntry>,
    /// The whole file after the move.
    pub(crate) text: String,
}

/// One referrer after the move, `None` when nothing in it names the target. `moved_body` is the
/// body with its links moved, `None` when no link in it names the target.
pub(crate) fn rewritten(
    source: &SourceDocument,
    redirect: &Redirect<'_>,
    names: &Names<'_>,
    moved_body: &dyn Fn(&str) -> Option<String>,
) -> Result<Option<Referrer>, EditRefusal> {
    let renaming = redirect.from != redirect.to;
    let fields = NodeFields::from_frontmatter(source.document.frontmatter());
    let rewriting_self = source.slug == redirect.to;
    let mut edited = Edited {
        text: source.raw.clone(),
        touched: Vec::new(),
        removed_notes: Vec::new(),
    };
    if renaming {
        redirect_references(&fields, names, rewriting_self, &mut edited)?;
    }
    let mut kept = Vec::new();
    let mut moved = Vec::new();
    if let (Some(target_kind), false) = (redirect.target_kind, rewriting_self) {
        let holder_kind = fields
            .text("kind")
            .map_or("", answer_format::whitespace::trim);
        move_between_lists(
            &fields,
            holder_kind,
            target_kind,
            &source.slug,
            names,
            &mut edited,
            &mut kept,
            &mut moved,
        )?;
    }
    let moved_body = source
        .document
        .raw()
        .get(source.document.body_range())
        .filter(|_| renaming)
        .and_then(moved_body);
    if edited.touched.is_empty() && moved_body.is_none() && kept.is_empty() {
        return Ok(None);
    }
    let text = match moved_body {
        Some(body) => {
            let at = Document::from_text(&edited.text).body_range().start;
            format!("{}{}", edited.text.get(..at).unwrap_or_default(), body)
        }
        None => edited.text.clone(),
    };
    Ok(Some(Referrer {
        edited,
        moved,
        kept,
        text,
    }))
}

fn text_body_changed(source: &SourceDocument, text: &str) -> bool {
    let before = source
        .raw
        .get(source.document.body_range())
        .unwrap_or_default();
    let after = Document::from_text(text);
    after.raw().get(after.body_range()).unwrap_or_default() != before
}

/// A cheap look before a file is read again: a document with no relation to the target and no
/// body link to it is skipped.
pub(crate) fn references_anything(
    document: &LoadedDocument,
    names: &Names<'_>,
    renaming: bool,
    changing_kind: bool,
) -> bool {
    let frontmatter = document.frontmatter();
    let in_frontmatter = frontmatter.iter().any(|(key, value)| match value {
        vault_document::frontmatter::Value::List(items) => {
            GRAPH_ARRAY_KEYS.contains(&key.as_str()) && items.iter().any(|item| names.changes(item))
        }
        vault_document::frontmatter::Value::Text(text) => {
            is_reference_slot(key.as_str()) && names.changes(text)
        }
        vault_document::frontmatter::Value::Map(members) => {
            key.as_str() == "relation_notes" && members.keys().any(|name| names.changes(name))
        }
        _ => false,
    });
    if in_frontmatter {
        return renaming || changing_kind;
    }
    if !renaming {
        return false;
    }
    // A link names the target by its last part at least, whatever folder it is written from.
    document.body().map_or(true, |body| {
        let body = nfc(&body);
        names
            .last_parts
            .iter()
            .any(|last| body.contains(last.as_ref()))
    })
}

/// `raw`, the text of the note that moves, with each relation in it naming what it named before and
/// each `[[link]]` to itself following it.
pub fn keep_relations_of_moved_note(
    raw: &str,
    documents: &[LoadedDocument],
    redirect: &Redirect<'_>,
) -> Result<String, EditRefusal> {
    let names = Names::new(documents, redirect);
    let mut edited = Edited {
        text: raw.to_string(),
        touched: Vec::new(),
        removed_notes: Vec::new(),
    };
    let fields = NodeFields::from_frontmatter(Document::from_text(raw).frontmatter());
    redirect_references(&fields, &names, false, &mut edited)?;
    let body_start = Document::from_text(&edited.text).body_range().start;
    let (head, body) = edited
        .text
        .split_at_checked(body_start)
        .unwrap_or((&edited.text, ""));
    Ok([head, &moved_wiki_links(body, &names)].concat())
}

/// The modification time a planned entry expects of a rewritten referrer.
pub fn expected_modified(rewrite: &Rewrite) -> Option<ModifiedTime> {
    rewrite.source.modified
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The names of a vault that holds `from` and `others`, as `from` becomes `to`.
    fn names<'a>(from: &'a str, to: &'a str, others: &[&'a str]) -> Names<'a> {
        let slugs: Vec<_> = std::iter::once(from)
            .chain(others.iter().copied())
            .map(|slug| (slug, None))
            .collect();
        Names::of(slugs.into_iter(), from, to, AtTarget::Stays)
    }

    #[test]
    fn a_file_link_that_leads_to_another_note_stays_though_its_name_is_the_moved_ones_too() {
        let vault = [
            ("elements/z", Some("pay")),
            ("capabilities/pay", None),
            ("elements/w", None),
        ];
        let names = Names::of(
            vault.into_iter(),
            "elements/z",
            "elements/w",
            AtTarget::Stays,
        );
        assert_eq!(names.moved_file_link("pay", "capabilities/x"), None);
        assert_eq!(
            names.moved_file_link("pay", "domains/x").as_deref(),
            Some("elements/w.md")
        );
    }

    #[test]
    fn the_declared_name_of_a_replaced_note_is_written_as_its_slug() {
        let vault = [
            ("capabilities/auth", None),
            ("capabilities/login", Some("sign-in")),
            ("domains/sign-in", None),
        ];
        let (from, to) = ("capabilities/auth", "capabilities/login");
        let replaced = Names::of(vault.into_iter(), from, to, AtTarget::IsReplaced);
        assert_eq!(
            replaced.taken_from_another("sign-in").as_deref(),
            Some("capabilities/login")
        );
        let merged = Names::of(vault.into_iter(), from, to, AtTarget::Stays);
        assert_eq!(merged.taken_from_another("sign-in"), None);
    }

    #[test]
    fn a_new_slug_typed_in_parts_takes_a_name_as_its_composed_form_does() {
        let vault = [("capabilities/pay", None), ("domains/caf\u{e9}", None)];
        for to in ["capabilities/caf\u{e9}", "capabilities/cafe\u{301}"] {
            let names = Names::of(vault.into_iter(), "capabilities/pay", to, AtTarget::Stays);
            assert_eq!(
                names.taken_from_another("caf\u{e9}").as_deref(),
                Some("domains/caf\u{e9}")
            );
        }
    }

    #[test]
    fn a_short_name_moves_only_while_it_names_the_target_alone() {
        let unique = names("capabilities/foo", "capabilities/bar", &[]);
        assert_eq!(
            unique.moved("capabilities/foo").as_deref(),
            Some("capabilities/bar")
        );
        assert_eq!(unique.moved("foo").as_deref(), Some("bar"));
        assert_eq!(unique.moved("food"), None);
        assert_eq!(unique.moved("src/foo"), None, "a folder of code is no name");
        let shared = names("capabilities/foo", "capabilities/bar", &["elements/foo"]);
        assert_eq!(shared.moved("foo"), None);
        assert_eq!(
            shared.moved("capabilities/foo").as_deref(),
            Some("capabilities/bar")
        );
    }

    #[test]
    fn a_longer_ending_that_names_the_target_moves_too() {
        let moved = names("a/x/billing", "a/x/invoicing", &["b/y/billing"]);
        assert_eq!(moved.moved("billing"), None);
        assert_eq!(moved.moved("x/billing").as_deref(), Some("x/invoicing"));
    }

    #[test]
    fn a_short_name_another_node_would_take_is_written_whole() {
        for other in ["domains/login", "login"] {
            let moved = names("capabilities/auth", "capabilities/login", &[other]);
            assert_eq!(
                moved.moved("auth").as_deref(),
                Some("capabilities/login"),
                "beside {other}"
            );
        }
        let beside = names(
            "capabilities/auth",
            "capabilities/login",
            &["domains/login"],
        );
        assert_eq!(
            beside.taken_from_another("login").as_deref(),
            Some("domains/login")
        );
        assert_eq!(beside.taken_from_another("domains/login"), None);
    }

    /// Every vault of up to three notes over a few slugs and one alias, every rename and merge in it,
    /// and every name over the same words: after the move each names what it named before.
    #[test]
    fn every_name_means_after_a_move_what_it_meant_before() {
        const SLUGS: [&str; 7] = ["a", "b", "x/a", "x/b", "y/a", "y/b", "y/x/a"];
        const DECLARED: [Option<&str>; 4] = [None, Some("b"), Some("x/a"), Some("old")];
        const REFERENCES: [&str; 10] = [
            "a", "b", "old", "x/a", "x/b", "y/a", "y/b", "y/x/a", "x", "src/a",
        ];
        let mut asked = 0;
        for (at, from) in SLUGS.iter().enumerate() {
            for declared in DECLARED {
                for held in 0..(1_u32 << SLUGS.len()) {
                    if held & (1 << at) != 0 || held.count_ones() > 2 {
                        continue;
                    }
                    let others = SLUGS.iter().enumerate();
                    let others = others.filter(|(other, _)| held & (1 << other) != 0);
                    let vault: Vec<(&str, Option<&str>)> = std::iter::once((*from, declared))
                        .chain(others.map(|(_, slug)| (*slug, None)))
                        .collect();
                    for to in SLUGS.iter().filter(|to| *to != from) {
                        let names = Names::of(vault.iter().copied(), from, to, AtTarget::Stays);
                        for reference in REFERENCES {
                            let Some(before) = names.before.resolve(reference) else {
                                assert_eq!(names.moved(reference), None);
                                continue;
                            };
                            let written = names
                                .moved(reference)
                                .or_else(|| names.taken_from_another(reference))
                                .unwrap_or_else(|| reference.to_string());
                            let meant = if before == *from { to } else { before };
                            assert_eq!(
                                names.after.resolve(&written),
                                Some(meant),
                                "{reference} in {vault:?} as {from} becomes {to}"
                            );
                            asked += 1;
                        }
                    }
                }
            }
        }
        assert!(asked > 10_000, "only {asked} names were asked about");
    }

    #[test]
    fn a_decomposed_hangul_reference_names_the_composed_slug() {
        let hangul = names("domains/\u{c8fc}\u{bb38}", "domains/order", &[]);
        assert_eq!(
            hangul
                .moved("domains/\u{110c}\u{116e}\u{1106}\u{116e}\u{11ab}")
                .as_deref(),
            Some("domains/order")
        );
    }

    #[test]
    fn every_link_shape_moves_and_prose_paths_stay() {
        let moved = names("a/old", "a/new", &[]);
        let body =
            "[[a/old]] [[old#h|alias]] [x](a/old.md#top) [y](../a/old.md) a/old in prose [[other]]";
        assert_eq!(
            moved_links(body, "b/note", &moved).as_deref(),
            Some(
                "[[a/new]] [[new#h|alias]] [x](a/new.md#top) [y](../a/new.md) a/old in prose [[other]]"
            )
        );
        assert_eq!(moved_links("nothing [[else]]", "b/note", &moved), None);
    }

    #[test]
    fn a_link_out_of_the_vault_is_not_the_note_of_that_name_inside_it() {
        for others in [&[][..], &["guide/README"][..]] {
            let moved = names("README", "GUIDE", others);
            let links = |body| moved_links(body, "domains/shop", &moved);
            assert_eq!(links("[repo](../../README.md)"), None);
            assert_eq!(
                links("[vault](../README.md)").as_deref(),
                Some("[vault](../GUIDE.md)")
            );
        }
    }

    /// The folder a link is written from decides which note it means, also while another note has the
    /// same last name.
    #[test]
    fn a_link_written_from_the_notes_folder_leads_to_the_moved_note() {
        for others in [&[][..], &["elements/cart"][..]] {
            let moved = names("capabilities/cart", "elements/basket", others);
            for (referrer, before, after) in [
                (
                    "domains/shop",
                    "(../capabilities/cart.md#pay)",
                    Some("(../elements/basket.md#pay)"),
                ),
                (
                    "capabilities/pay",
                    "(./cart.md)",
                    Some("(../elements/basket.md)"),
                ),
                (
                    "capabilities/pay",
                    "(cart.md)",
                    Some("(../elements/basket.md)"),
                ),
                (
                    "shop",
                    "(./capabilities/cart.md)",
                    Some("(elements/basket.md)"),
                ),
                (
                    "domains/shop",
                    "(capabilities/cart.md)",
                    Some("(elements/basket.md)"),
                ),
                ("domains/shop", "(../elements/cart.md)", None),
                ("elements/list", "(./cart.md)", None),
            ] {
                assert_eq!(
                    moved_links(before, referrer, &moved).as_deref(),
                    after,
                    "{before} in {referrer}"
                );
            }
        }
    }
}
