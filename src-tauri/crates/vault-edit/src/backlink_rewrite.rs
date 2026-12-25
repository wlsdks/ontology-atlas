//! Moving every reference to a node when it is renamed, merged away or given another kind: the
//! graph lists that name it, the `domain:` that names it, the notes written about it, and the
//! links to it in other bodies. The result is a plan of whole new file texts; nothing is written
//! here.
//!
//! A bare name or a `…/name` suffix is moved only while the name belongs to one node, so
//! `capabilities/foo` beside `elements/foo` never redirects the wrong one.

use std::borrow::Cow;
use std::sync::LazyLock;

use confined_files::{ModifiedTime, unwritable_slug_reason};
use icu_normalizer::ComposingNormalizerBorrowed;
use regex::{Captures, Regex};
use vault_document::schema::{CONTAINMENT_LISTS, GRAPH_ARRAY_KEYS, containment_list};
use vault_document::{Document, LoadedDocument, tail_of};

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

fn composed(text: &str) -> Cow<'_, str> {
    ComposingNormalizerBorrowed::new_nfc().normalize(text)
}

pub(crate) struct Names<'a> {
    pub(crate) from: &'a str,
    pub(crate) to: &'a str,
    pub(crate) from_tail: &'a str,
    pub(crate) to_tail: &'a str,
    pub(crate) can_rewrite_tail: bool,
}

impl Names<'_> {
    /// The name `reference` becomes, or `None` when it does not name the target.
    pub(crate) fn moved(&self, reference: &str) -> Option<String> {
        let reference = composed(reference);
        if reference == self.from {
            return Some(self.to.to_string());
        }
        if !self.can_rewrite_tail {
            return None;
        }
        if reference == self.from_tail {
            return Some(self.to_tail.to_string());
        }
        let prefix = reference.strip_suffix(self.from_tail)?.strip_suffix('/')?;
        Some(format!("{prefix}/{}", self.to_tail))
    }

    /// The file the link `(target.md)` in the note `referrer` leads to after the move. A target that
    /// is the moved note's slug names it; any other is read from the referrer's folder, as every
    /// Markdown reader does, and one that starts with a dot is nothing but a path from there.
    fn moved_file_link(&self, target: &str, referrer: &str) -> Option<String> {
        let is_slug = composed(target) == self.from;
        let resolved = resolved_link(target, referrer);
        if !is_slug && resolved.is_some_and(|slug| composed(&slug) == self.from) {
            return Some(relative_link(referrer, self.to));
        }
        if target.starts_with('.') {
            return None;
        }
        self.moved(target).map(|slug| format!("{slug}.md"))
    }
}

static WIKI_LINK: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"\[\[([^\]\[|#\r\n]+)((?:#[^\]\[|\r\n]*)?(?:\|[^\]\[\r\n]*)?)\]\]")
        .expect("the wiki-link pattern is a valid literal")
});

static FILE_LINK: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"\(([^()\s]+)\.md(#[^()\s]*)?\)").expect("the file-link pattern is a valid literal")
});

/// `body` of the note `referrer` with every link shape to the target moved: `[[slug]]`,
/// `[[slug#h]]`, `[[slug|alias]]`, `(slug.md)` and `(slug.md#a)`. Bare prose paths are evidence, not
/// references.
fn moved_links(body: &str, referrer: &str, names: &Names<'_>) -> Option<String> {
    let mut changed = false;
    let after_wiki = WIKI_LINK.replace_all(body, |captures: &Captures<'_>| {
        let whole = captures.get(0).map_or("", |found| found.as_str());
        let target = captures.get(1).map_or("", |found| found.as_str());
        let rest = captures.get(2).map_or("", |found| found.as_str());
        match names.moved(answer_format::whitespace::trim(target)) {
            Some(moved) => {
                changed = true;
                format!("[[{moved}{rest}]]")
            }
            None => whole.to_string(),
        }
    });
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
        None => Kept::Same,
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
                if let Some(moved) = names.moved(text) {
                    let next = (!rewriting_self).then_some(moved);
                    edited.change(key, |text| edit_text(text, key, next.as_deref()))?;
                }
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
    let from_tail = tail_of(redirect.from);
    let tail_owners = documents
        .iter()
        .filter(|document| tail_of(document.slug()) == from_tail)
        .count();
    let names = Names {
        from: redirect.from,
        to: redirect.to,
        from_tail,
        to_tail: tail_of(redirect.to),
        can_rewrite_tail: tail_owners == 1
            && documents
                .iter()
                .any(|document| document.slug() == redirect.from),
    };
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
            GRAPH_ARRAY_KEYS.contains(&key.as_str())
                && items.iter().any(|item| names.moved(item).is_some())
        }
        vault_document::frontmatter::Value::Text(text) => {
            is_reference_slot(key.as_str()) && names.moved(text).is_some()
        }
        vault_document::frontmatter::Value::Map(members) => {
            key.as_str() == "relation_notes"
                && members.keys().any(|name| names.moved(name).is_some())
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
    names.can_rewrite_tail
        || document
            .body()
            .map_or(true, |body| composed(&body).contains(names.from_tail))
}

/// The modification time a planned entry expects of a rewritten referrer.
pub fn expected_modified(rewrite: &Rewrite) -> Option<ModifiedTime> {
    rewrite.source.modified
}

#[cfg(test)]
mod tests {
    use super::*;

    fn names<'a>(from: &'a str, to: &'a str, can_rewrite_tail: bool) -> Names<'a> {
        Names {
            from,
            to,
            from_tail: tail_of(from),
            to_tail: tail_of(to),
            can_rewrite_tail,
        }
    }

    #[test]
    fn a_tail_is_moved_only_while_the_name_belongs_to_one_node() {
        let unique = names("capabilities/foo", "capabilities/bar", true);
        assert_eq!(
            unique.moved("capabilities/foo").as_deref(),
            Some("capabilities/bar")
        );
        assert_eq!(unique.moved("foo").as_deref(), Some("bar"));
        assert_eq!(unique.moved("x/foo").as_deref(), Some("x/bar"));
        assert_eq!(unique.moved("food"), None);
        let shared = names("capabilities/foo", "capabilities/bar", false);
        assert_eq!(shared.moved("foo"), None);
        assert_eq!(
            shared.moved("capabilities/foo").as_deref(),
            Some("capabilities/bar")
        );
    }

    #[test]
    fn a_decomposed_hangul_reference_names_the_composed_slug() {
        let hangul = names("domains/\u{c8fc}\u{bb38}", "domains/order", false);
        assert_eq!(
            hangul
                .moved("domains/\u{110c}\u{116e}\u{1106}\u{116e}\u{11ab}")
                .as_deref(),
            Some("domains/order")
        );
    }

    #[test]
    fn every_link_shape_moves_and_prose_paths_stay() {
        let moved = names("a/old", "a/new", true);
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
        for is_only_readme in [true, false] {
            let moved = names("README", "GUIDE", is_only_readme);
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
        for is_only_cart in [true, false] {
            let moved = names("capabilities/cart", "elements/basket", is_only_cart);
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
