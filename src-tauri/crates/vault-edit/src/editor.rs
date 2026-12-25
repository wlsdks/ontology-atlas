//! The app editor's saves. A person's edit goes through the same line edits an agent's does, so a
//! note saved from the editor reads byte for byte as one an agent wrote, with four exceptions where
//! the agent's write would refuse what the editor accepts or would change a note's shape:
//!
//! - A note with no frontmatter stays plain: a body saved into it is the whole file, and an edit
//!   that leaves no key takes the empty block away again.
//! - An opening `---` that never closes is text: a key edit puts a new block above the whole file,
//!   and a body save replaces the whole file.
//! - A key edit the agent's patch refuses because it would drop text no reader shows (comments
//!   inside a replaced value, words under a list item) replaces the key's lines as the editor
//!   always has: the person set the value they saw.
//! - A rename moves Markdown links resolved from the referring note's folder, and wiki links
//!   written from inside an `ontology/` folder, as the app's reader resolves them; a referrer that
//!   cannot be rewritten is reported and left as it was, while the others are written.
//!
//! The `human_decides` reservation is not read here: it keeps agents off a note, and a person may
//! save it.

use std::sync::LazyLock;

use answer_format::whitespace::trim;

use regex::{Captures, Regex};
use vault_document::schema::{
    Currentness, REVIEWED_DIGEST_KEY, is_node_uid, review_currentness, review_digest,
};
use vault_document::{Document, LoadedDocument, RawShape};

use crate::backlink_rewrite::{
    KeptEntry, MovedEntry, Names, Redirect, references_anything, rewritten, tail,
};
use crate::document_edit::{
    EditRefusal, KeyChange, apply, edit_frontmatter, new_file, replace_body,
};
use crate::editor_relation::{EditorRelation, editor_relation_change, editor_relation_removal};
use crate::editor_slug::{editor_domain_ref, editor_kind_folder, editor_slug};
use crate::identity::{
    IdentityRefusal, NodeUids, check_identity_patch, check_node_identity, held_elsewhere,
};
use crate::key_patch::patch_frontmatter;
use crate::new_node::{NewNode, new_node_fields};
use crate::node_fields::NodeFields;
use crate::node_fields::stored_setting;
use crate::setting::Setting;
use crate::source_document::SourceDocument;
use crate::text_shape::in_shape_of;

const BYTE_ORDER_MARK: char = '\u{FEFF}';

fn stored(change: &KeyChange) -> KeyChange {
    match change {
        KeyChange::Set {
            value: Setting::Null,
            key,
        }
        | KeyChange::Remove { key } => KeyChange::remove(key.clone()),
        KeyChange::Set { key, value } => {
            KeyChange::set(key.clone(), stored_setting(key, value.clone()))
        }
    }
}

/// `raw` with an empty block above the text after its byte-order mark, in the file's own line
/// ending. `trim_lead` drops the blank lines the text opened with.
fn framed_above(raw: &str, trim_lead: bool) -> String {
    let document = Document::from_text(raw);
    let ending = document.line_ending();
    let (mark, text) = match raw.strip_prefix(BYTE_ORDER_MARK) {
        Some(rest) => (BYTE_ORDER_MARK.to_string(), rest),
        None => (String::new(), raw),
    };
    let text = if trim_lead {
        text.trim_start_matches(['\r', '\n'])
    } else {
        text
    };
    format!("{mark}---{ending}---{ending}{ending}{text}")
}

/// `text` without its frontmatter block when no line of the block holds anything: the file a note
/// without frontmatter was.
fn without_empty_block(text: &str) -> String {
    let document = Document::from_text(text);
    if document.shape() != RawShape::Framed {
        return text.to_string();
    }
    let parts = document.parts();
    let between = parts
        .get(2..parts.len().saturating_sub(2))
        .unwrap_or_default();
    if between.iter().any(|part| !part.trim().is_empty()) {
        return text.to_string();
    }
    let mark = parts.first().copied().unwrap_or_default();
    let body = parts.last().copied().unwrap_or_default();
    format!("{mark}{}", body.trim_start_matches(['\r', '\n']))
}

/// `raw` with `changes` applied as the editor saves them. A graph list is stored as an agent's is:
/// trimmed, without repeats, in the one order every list uses. Never refuses.
pub fn editor_edit_frontmatter(raw: &str, changes: &[KeyChange]) -> String {
    let changes: Vec<KeyChange> = changes.iter().map(stored).collect();
    let shape = Document::from_text(raw).shape();
    let edited = match shape {
        RawShape::Unclosed | RawShape::Plain => {
            let framed = framed_above(raw, shape == RawShape::Plain);
            changes
                .iter()
                .fold(framed, |text, change| apply(&text, change))
        }
        RawShape::Empty | RawShape::Framed => match patch_frontmatter(raw, &changes) {
            Ok(patched) => patched.text,
            Err(_) => edit_frontmatter(raw, &changes).unwrap_or_else(|_| raw.to_string()),
        },
    };
    if edited == raw {
        return edited;
    }
    without_empty_block(&edited)
}

/// `raw` with its body replaced as the editor saves it. A note with a closed frontmatter keeps it
/// and takes the body after one blank line; any other note is the body alone, after its
/// byte-order mark. The body is written as given, its leading blank lines aside, in the file's line
/// ending.
pub fn editor_replace_body(raw: &str, body: &str) -> String {
    let after = with_body(raw, body);
    // A lone return is no line ending to put back, so such a text keeps the endings it was sent with.
    if raw.contains("\r\n") && !after.replace("\r\n", "\n").contains('\r') {
        // Written in one ending throughout; the lines the edit left alone take their own again.
        return in_shape_of(raw, after.replace("\r\n", "\n"));
    }
    after
}

fn with_body(raw: &str, body: &str) -> String {
    let document = Document::from_text(raw);
    if document.shape() == RawShape::Framed
        && let Ok(text) = replace_body(raw, body)
    {
        return text;
    }
    let ending = document.line_ending();
    let mark = if raw.starts_with(BYTE_ORDER_MARK) {
        BYTE_ORDER_MARK.to_string()
    } else {
        String::new()
    };
    let clean = body.trim_start_matches('\n');
    if ending == "\r\n" {
        format!(
            "{mark}{}",
            clean.replace("\r\n", "\n").replace('\n', "\r\n")
        )
    } else {
        format!("{mark}{clean}")
    }
}

/// A node a person creates in the app.
#[derive(Debug, Clone, Default)]
pub struct EditorNewNode {
    pub kind: String,
    pub title: String,
    pub domain: Option<String>,
    /// Locale and name, `display_<locale>` in the file; a locale that is not two lowercase letters,
    /// or a blank name, is left out.
    pub display_names: Vec<(String, String)>,
    /// `human` from a screen that proves a person; `None` leaves `created_by:` out (unknown).
    pub created_by: Option<String>,
    /// Text after the title heading.
    pub description: Option<String>,
    /// The last part of the address a person chose; `None` takes it from the title.
    pub slug: Option<String>,
}

/// A new note's address and text.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct EditorNewFile {
    pub slug: String,
    pub text: String,
}

/// Why a title cannot become a node.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum EditorNewNodeRefusal {
    #[error("title must not be empty")]
    EmptyTitle,
    #[error("title produced an empty slug")]
    EmptySlug,
    #[error("a {0} cannot be created")]
    UnknownKind(String),
}

/// The slug a new node of `kind` titled `title` gets: `<kind folder>/<editor slug of the title>`.
pub fn editor_new_slug(kind: &str, title: &str) -> Result<String, EditorNewNodeRefusal> {
    let title = title.trim();
    if title.is_empty() {
        return Err(EditorNewNodeRefusal::EmptyTitle);
    }
    let tail = editor_slug(title);
    if tail.is_empty() {
        return Err(EditorNewNodeRefusal::EmptySlug);
    }
    Ok(format!("{}/{tail}", editor_kind_folder(kind)))
}

fn is_locale(locale: &str) -> bool {
    locale.len() == 2 && locale.bytes().all(|byte| byte.is_ascii_lowercase())
}

/// The new note, in the key order and with the lists an agent's new node has.
pub fn editor_new_node(
    node: &EditorNewNode,
    uid: &str,
) -> Result<EditorNewFile, EditorNewNodeRefusal> {
    let title = node.title.trim();
    let slug = match node.slug.as_deref() {
        Some(chosen) => editor_new_slug(&node.kind, chosen)?,
        None => editor_new_slug(&node.kind, title)?,
    };
    if title.is_empty() {
        return Err(EditorNewNodeRefusal::EmptyTitle);
    }
    let domain = node
        .domain
        .as_deref()
        .map(editor_domain_ref)
        .filter(|domain| !domain.is_empty());
    let display_names = node
        .display_names
        .iter()
        .filter(|(locale, name)| is_locale(locale) && !name.trim().is_empty())
        .map(|(locale, name)| (format!("display_{locale}"), name.trim().to_string()))
        .collect();
    let created_by = node
        .created_by
        .as_deref()
        .map_or_default(str::trim)
        .to_string();
    let described = NewNode {
        slug: slug.clone(),
        kind: node.kind.clone(),
        title: title.to_string(),
        domain,
        display_names,
        created_by: created_by.clone(),
        ..NewNode::default()
    };
    let mut fields = new_node_fields(&described, uid)
        .ok_or_else(|| EditorNewNodeRefusal::UnknownKind(node.kind.clone()))?;
    if created_by.is_empty() {
        fields.remove("created_by");
    }
    let mut body = format!("# {title}\n");
    if let Some(description) = node.description.as_deref().map(str::trim)
        && !description.is_empty()
    {
        body.push('\n');
        body.push_str(description);
        body.push('\n');
    }
    Ok(EditorNewFile {
        slug,
        text: new_file(fields.entries(), &body),
    })
}

/// The kind `changes` give a note whose text is `raw`, when they change it.
pub fn editor_kind_change(raw: &str, changes: &[KeyChange]) -> Option<String> {
    let next = changes.iter().rev().find_map(|change| match change {
        KeyChange::Set {
            key,
            value: Setting::Text(kind),
        } if key == "kind" => Some(kind.trim().to_string()),
        _ => None,
    })?;
    let document = Document::from_text(raw);
    let current = document.frontmatter().text("kind").map(str::trim)?;
    (!next.is_empty() && !current.is_empty() && current != next).then_some(next)
}

/// The renamed note at its new address: `slug:` follows when it held the old address, as an
/// agent's rename leaves it; any other value is an alias and stays. `changes` apply in the same
/// text.
pub fn editor_moved_self(
    raw: &str,
    old_slug: &str,
    new_slug: &str,
    changes: &[KeyChange],
) -> String {
    let declared = Document::from_text(raw)
        .frontmatter()
        .text("slug")
        .map(|slug| slug.trim().to_string());
    let mut all: Vec<KeyChange> = changes.to_vec();
    if declared.as_deref() == Some(old_slug) {
        all.push(KeyChange::set("slug", Setting::text(new_slug)));
    }
    if all.is_empty() {
        return raw.to_string();
    }
    editor_edit_frontmatter(raw, &all)
}

static WIKI_LINK: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(\[\[)([^\]|#]+)((?:[|#][^\]]*)?\]\])")
        .expect("the wiki-link pattern is a valid literal")
});

static MARKDOWN_LINK: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"\[([^\]]+)\]\(([^)]+)\)").expect("the Markdown-link pattern is a valid literal")
});

const NESTED_FOLDER: &str = "ontology/";

fn folder_of(slug: &str) -> &str {
    slug.rfind('/')
        .map_or("", |at| slug.get(..at).unwrap_or_default())
}

/// The slug a Markdown link `target` in the note `referrer` points at, resolved from its folder.
fn resolved_link(target: &str, referrer: &str) -> String {
    let relative = target.strip_prefix("./").unwrap_or(target);
    let folder = folder_of(referrer);
    let joined = if folder.is_empty() {
        relative.to_string()
    } else {
        format!("{folder}/{relative}")
    };
    let mut stack: Vec<&str> = Vec::new();
    for part in joined.split('/') {
        match part {
            "" | "." => {}
            ".." => {
                stack.pop();
            }
            other => stack.push(other),
        }
    }
    let path = stack.join("/");
    path.strip_suffix(".md").unwrap_or(&path).to_string()
}

/// The link from the note `referrer` to the note `to`, relative to the referrer's folder.
fn relative_link(referrer: &str, to: &str) -> String {
    let from: Vec<&str> = folder_of(referrer)
        .split('/')
        .filter(|part| !part.is_empty())
        .collect();
    let parts: Vec<&str> = to.split('/').collect();
    let mut common = 0;
    while common < from.len() && common + 1 < parts.len() && from.get(common) == parts.get(common) {
        common += 1;
    }
    let ups = std::iter::repeat_n("..", from.len() - common);
    let rest = parts.get(common..).unwrap_or_default().iter().copied();
    format!("{}.md", ups.chain(rest).collect::<Vec<_>>().join("/"))
}

fn is_web_address(target: &str) -> bool {
    let lower = target.get(..8).unwrap_or(target).to_ascii_lowercase();
    lower.starts_with("http://") || lower.starts_with("https://")
}

/// `body` with every link to the renamed note moved, as the app's reader resolves links from
/// `referrer`; `None` when none names it.
fn editor_moved_links(body: &str, referrer: &str, names: &Names<'_>) -> Option<String> {
    let mut changed = false;
    let after_wiki = WIKI_LINK.replace_all(body, |captures: &Captures<'_>| {
        let whole = captures.get(0).map_or("", |found| found.as_str());
        let written = captures.get(2).map_or("", |found| found.as_str()).trim();
        let rest = captures.get(3).map_or("", |found| found.as_str());
        if names.can_rewrite_tail && names.from_tail != names.from && written == names.from_tail {
            changed = true;
            return format!("[[{}{rest}", names.to_tail);
        }
        let nested = referrer.starts_with(NESTED_FOLDER) && !written.starts_with(NESTED_FOLDER);
        let resolved = if nested {
            format!("{NESTED_FOLDER}{written}")
        } else {
            written.to_string()
        };
        if resolved != names.from {
            return whole.to_string();
        }
        changed = true;
        let next = match names.to.strip_prefix(NESTED_FOLDER) {
            Some(inside) if nested => inside,
            _ => names.to,
        };
        format!("[[{next}{rest}")
    });
    let after_markdown = MARKDOWN_LINK.replace_all(&after_wiki, |captures: &Captures<'_>| {
        let whole = captures.get(0).map_or("", |found| found.as_str());
        let text = captures.get(1).map_or("", |found| found.as_str());
        let target = captures.get(2).map_or("", |found| found.as_str());
        if target.starts_with('#') || is_web_address(target) {
            return whole.to_string();
        }
        if !target.ends_with(".md") && !target.contains(".md#") {
            return whole.to_string();
        }
        let mut pieces = target.split('#');
        let file = pieces.next().unwrap_or_default();
        let anchor = pieces.next().unwrap_or_default();
        if resolved_link(file, referrer) != names.from {
            return whole.to_string();
        }
        changed = true;
        let link = relative_link(referrer, names.to);
        if anchor.is_empty() {
            format!("[{text}]({link})")
        } else {
            format!("[{text}]({link}#{anchor})")
        }
    });
    changed.then(|| after_markdown.into_owned())
}

/// What a rename or a kind change does to one referrer.
#[derive(Debug, Clone)]
pub struct EditorReferrer {
    pub source: SourceDocument,
    /// The new text; equal to `source.raw` when only kept entries are reported.
    pub text: String,
    pub moved: Vec<MovedEntry>,
    pub kept: Vec<KeptEntry>,
}

/// Every referrer of a renamed note, or of one whose kind changed.
#[derive(Debug, Default)]
pub struct EditorRedirectPlan {
    pub referrers: Vec<EditorReferrer>,
    /// Referrers that name the note and could not be read or rewritten; they are left as they were.
    pub failed: Vec<String>,
}

/// The referrers of `from` after it becomes `to` (the same slug for a kind change in place) with
/// `target_kind` set when its kind changes. `documents` is the vault before the rename.
pub fn editor_plan_redirect(
    documents: &[LoadedDocument],
    from: &str,
    to: &str,
    target_kind: Option<&str>,
) -> EditorRedirectPlan {
    let renaming = from != to;
    let mut plan = EditorRedirectPlan::default();
    if !renaming && target_kind.is_none() {
        return plan;
    }
    let from_tail = tail(from);
    let tail_owners = documents
        .iter()
        .filter(|document| tail(document.slug()) == from_tail)
        .count();
    let names = Names {
        from,
        to,
        from_tail,
        to_tail: tail(to),
        can_rewrite_tail: tail_owners == 1
            && documents.iter().any(|document| document.slug() == from),
    };
    let redirect = Redirect {
        from,
        to,
        exclude: &[],
        target_kind,
    };
    for document in documents {
        let slug = document.slug();
        if slug == from || slug == to {
            continue;
        }
        let links_by_tail = renaming
            && document
                .body()
                .map_or(true, |body| body.contains(from_tail));
        if !links_by_tail && !references_anything(document, &names, renaming, target_kind.is_some())
        {
            continue;
        }
        let Ok(source) = SourceDocument::read(document.file(), slug) else {
            plan.failed.push(slug.to_string());
            continue;
        };
        let editor_links = |body: &str| editor_moved_links(body, slug, &names);
        match rewritten(&source, &redirect, &names, &editor_links) {
            Ok(Some(referrer)) => plan.referrers.push(EditorReferrer {
                text: referrer.text,
                moved: referrer.moved,
                kept: referrer.kept,
                source,
            }),
            Ok(None) => {}
            Err(_) => plan.failed.push(slug.to_string()),
        }
    }
    plan
}

/// Why the editor may not give a note the identity a save would leave it with: the code a screen
/// branches on, then the words.
pub fn editor_identity_error(refusal: &IdentityRefusal) -> String {
    let code = match refusal {
        IdentityRefusal::MergeOwned | IdentityRefusal::NotCanonical => "identity-history",
        IdentityRefusal::KindGone => "identity-kind",
        _ => "identity-uid",
    };
    format!("{code}: {refusal}")
}

/// The identities a note claims: its `uid:` and the ones a merge gave it.
fn claims(fields: &NodeFields) -> Vec<String> {
    let mut held: Vec<String> = fields.text("uid").map(str::to_string).into_iter().collect();
    if let Some(Setting::List(items)) = fields.get("merged_uids") {
        held.extend(
            items
                .iter()
                .filter_map(|item| item.as_text().map(str::to_string)),
        );
    }
    held
}

/// Refuses a patch that names `merged_uids:` or changes a settled `uid:`.
pub fn editor_check_patch(
    before: &NodeFields,
    changes: &[KeyChange],
) -> Result<(), IdentityRefusal> {
    let patch: Vec<(String, Setting)> = changes
        .iter()
        .map(|change| match change {
            KeyChange::Set { key, value } => (key.clone(), value.clone()),
            KeyChange::Remove { key } => (key.clone(), Setting::Null),
        })
        .collect();
    check_identity_patch(before, &patch)
}

/// Why a text is not saved: its identity, or the other notes could not be read to judge it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum EditorIdentityError<E> {
    Refused(IdentityRefusal),
    OthersUnread(E),
}

impl<E> From<IdentityRefusal> for EditorIdentityError<E> {
    fn from(refusal: IdentityRefusal) -> Self {
        Self::Refused(refusal)
    }
}

/// `after`, saved over `before`, with a `uid:` where a node's text has no such line: the note's own,
/// or a fresh one when it has none or another note (a copied file) claims the same. A person who
/// wrote the note by hand, or whose draft is older than the line, has nothing to restore. `others`
/// reads the folder's notes, and only when the note's own uid is to be put back. An approval bound to
/// the text as it was sent is bound to it with the uid: the line says nothing the person did not read.
pub fn editor_given_uid<E>(
    slug: &str,
    before: Option<&str>,
    after: String,
    uids: &dyn NodeUids,
    others: impl Fn() -> Result<Vec<LoadedDocument>, E>,
) -> Result<String, E> {
    let fields = fields_of(&after);
    if fields.node_kind().is_none() || !lacks_uid(&fields) {
        return Ok(after);
    }
    let before = before.map(fields_of);
    let own = before.as_ref().and_then(valid_uid).map(str::to_string);
    let uid = match own {
        Some(own) if held_elsewhere(&others()?, slug, std::slice::from_ref(&own)).is_none() => own,
        _ => uids.mint(),
    };
    let given = editor_edit_frontmatter(&after, &[KeyChange::set("uid", Setting::Text(uid))]);
    let sent = Document::from_text(&after);
    if review_currentness(sent.frontmatter(), &sent.body()) != Currentness::Current {
        return Ok(given);
    }
    let saved = Document::from_text(&given);
    let digest = review_digest(saved.frontmatter(), &saved.body());
    Ok(editor_edit_frontmatter(
        &given,
        &[KeyChange::set(REVIEWED_DIGEST_KEY, Setting::Text(digest))],
    ))
}

/// `text` for a new note at `slug`, without the identity another note claims: words kept over a note
/// that was renamed outside are a second note, and the renamed one keeps the first's identity.
pub fn editor_as_own_note<E>(
    slug: &str,
    text: String,
    others: impl Fn() -> Result<Vec<LoadedDocument>, E>,
) -> Result<String, E> {
    let fields = fields_of(&text);
    let claimed = claims(&fields);
    if fields.node_kind().is_none()
        || claimed.is_empty()
        || held_elsewhere(&others()?, slug, &claimed).is_none()
    {
        return Ok(text);
    }
    let without = ["uid", "merged_uids"]
        .into_iter()
        .filter(|key| fields.get(key).is_some())
        .map(|key| KeyChange::Remove {
            key: key.to_string(),
        })
        .collect::<Vec<_>>();
    Ok(editor_edit_frontmatter(&text, &without))
}

/// `after` as it is saved over `before`: with the uid [`editor_given_uid`] gives it, and refused for
/// another `uid:` than the note's, a changed `merged_uids:`, a malformed identity and one another
/// note claims. `others` is asked for the last only when the text claims an identity the note did not.
pub fn editor_identify<E>(
    slug: &str,
    before: Option<&str>,
    after: String,
    uids: &dyn NodeUids,
    others: impl Fn() -> Result<Vec<LoadedDocument>, E>,
) -> Result<String, EditorIdentityError<E>> {
    let held = before.map(fields_of);
    let sent = fields_of(&after);
    if let Some(held) = &held {
        let settled = valid_uid(held).is_some();
        if settled && sent.node_kind().is_none() && held.node_kind().is_some() && lacks_uid(&sent) {
            return Err(IdentityRefusal::KindGone.into());
        }
        if settled && !lacks_uid(&sent) && held.get("uid") != sent.get("uid") {
            return Err(IdentityRefusal::Immutable.into());
        }
        if held.get("merged_uids") != sent.get("merged_uids") {
            return Err(IdentityRefusal::MergeOwned.into());
        }
    }
    let text = editor_given_uid(slug, before, after, uids, &others)
        .map_err(EditorIdentityError::OthersUnread)?;
    let fields = fields_of(&text);
    check_node_identity(&[], slug, &fields)?;
    let claimed = held.as_ref().map_or_default(claims);
    let claims_more = claims(&sent).iter().any(|claim| !claimed.contains(claim));
    if fields.node_kind().is_some() && claims_more {
        let others = others().map_err(EditorIdentityError::OthersUnread)?;
        check_node_identity(&others, slug, &fields)?;
    }
    Ok(text)
}

fn fields_of(text: &str) -> NodeFields {
    NodeFields::from_frontmatter(Document::from_text(text).frontmatter())
}

fn valid_uid(fields: &NodeFields) -> Option<&str> {
    fields.text("uid").filter(|uid| is_node_uid(uid))
}

/// No `uid:` line, or one with nothing on it. A value that is no uid is the person's to correct.
fn lacks_uid(fields: &NodeFields) -> bool {
    match fields.get("uid") {
        None | Some(Setting::Null) => true,
        Some(Setting::Text(line)) => trim(line).is_empty(),
        Some(_) => false,
    }
}

static FRONTMATTER_BLOCK: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)").expect("the block pattern")
});
static TITLE_HEADING: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^ {0,3}#\s+(.+?)(?:\s+#+)?\s*$").expect("the heading pattern"));

/// `raw` with its title heading, the first line of the body that is not blank, renamed from
/// `previous` to `next`; unchanged when that line is no heading or names something else. The line
/// keeps its ending.
pub fn editor_rename_heading(raw: &str, previous: &str, next: &str) -> String {
    let text = raw.strip_prefix(BYTE_ORDER_MARK).unwrap_or(raw);
    let frontmatter_end = FRONTMATTER_BLOCK.find(text).map_or(0, |found| found.end());
    let (_, body) = text.split_at(frontmatter_end);
    let blank_lines_len: usize = body
        .split_inclusive('\n')
        .take_while(|line| trim(line).is_empty())
        .map(str::len)
        .sum();
    let (before_heading, from_heading) = raw.split_at(raw.len() - body.len() + blank_lines_len);
    let line = from_heading.split('\n').next().unwrap_or(from_heading);
    let heading = line.strip_suffix('\r').unwrap_or(line);
    let is_previous_title = TITLE_HEADING
        .captures(heading)
        .is_some_and(|found| trim(&found[1]) == trim(previous));
    if !is_previous_title {
        return raw.to_string();
    }
    let (_, after_heading) = from_heading.split_at(heading.len());
    format!("{before_heading}# {}{after_heading}", trim(next))
}

/// What a key edit may carry besides its keys: a relation the meaning editor changes and the
/// title heading a rename follows.
#[derive(Debug, Clone, Copy, Default)]
pub struct EditorAlongside<'a> {
    pub relation_from: Option<EditorRelation<'a>>,
    pub relation_to: Option<EditorRelation<'a>>,
    pub why: &'a str,
    pub heading: Option<(&'a str, &'a str)>,
}

/// `text`, already given its key edits, with what `alongside` asks: a relation written (and the
/// one it replaces taken away) or, with no new side, the old one removed; then the heading renamed.
pub fn editor_alongside(
    text: String,
    alongside: &EditorAlongside<'_>,
) -> Result<String, EditRefusal> {
    let text = match (alongside.relation_from, alongside.relation_to) {
        (from, Some(to)) => editor_relation_change(&text, from, to, alongside.why)?,
        (Some(from), None) => editor_relation_removal(&text, from)?,
        (None, None) => text,
    };
    Ok(match alongside.heading {
        Some((previous, next)) => editor_rename_heading(&text, previous, next),
        None => text,
    })
}

#[cfg(test)]
mod tests;
