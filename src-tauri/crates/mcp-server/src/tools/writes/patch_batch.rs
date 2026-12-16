//! `patch_concept` with `patches`: up to twenty nodes changed in one call, under one consent. Every
//! patch is read and checked, and made into the text its file will have, before the first file is
//! touched, and the plan is applied all or none, so a refusal anywhere leaves every node as it was.
//! Every guard is compared with the file as the call found it, and a refused guard names each row it
//! concerns and the one read that answers them: twenty texts would pass what a host shows of one
//! answer, and a revision without its text would let an unread body be replaced.
//! Each node leaves the audit line a single patch would; a patch that leaves every byte is not
//! written and leaves none.

use confined_files::ConfinedPath;
use vault_document::FULL_BODY_MAX_CHARS;
use vault_edit::{Setting, SourceDocument, TakenText};

use super::answer_fields::{Fields, output};
use super::concept_effect::effect;
use super::expected_mtime::modified_ms;
use super::object_checks::{allowed_keys, has_key, member, non_blank, plain_object};
use super::patch_concept::check_title;
use super::patch_document::{OpenedNode, apply_patches, plan_patch, taken_notice};
use super::removed_file::length_given_back;
use super::sent_setting::Sent;
use super::size_caps::{Refused, grouped, require_replacement_fits, require_title_fits};
use super::vault_view::VaultView;
use super::write_aftermath::{findings_on_written, measure_coverage, share_counts, source_state};
use super::write_gates::{require_not_reserved, require_valid_frontmatter_patch};
use super::write_guard::{
    REVISION, Replaced, SentGuard, TIME, WHAT_STILL_WORKS, chars_past_a_read, joined,
};
use crate::arguments::Arguments;
use crate::audit::{ActivityContent, NodeWrite, ShareMeasure, WriteDone, WriteRecord};
use crate::error::{ErrorCode, ToolError};
use crate::revision::Revision;
use crate::write_checkpoint::{Permit, UnaskedVault};

const PATCH_BATCH_MAX: usize = 20;
const PATCH_KEYS: [&str; 5] = ["slug", "frontmatter", "body", REVISION, TIME];
const NOTHING_CHANGED: &str =
    " No node was changed: the files this call touched were put back as they were.";

/// A failure of the batch as an agent reads it: words that name the patch and say what state the call
/// left, under the code of the failure itself. The fields that repair a single call (similar slugs)
/// are left out, because they belong to one node and this answer speaks for several.
fn failed_in_batch(failure: &ToolError, before: &str) -> ToolError {
    ToolError::new(
        failure.code(),
        format!("{before}{}{NOTHING_CHANGED}", failure.message()),
    )
}

/// One patch after its checks: the node, the keys to set or remove, and the guard.
struct Patch {
    slug: String,
    keys: Vec<(String, Setting)>,
    body: Option<String>,
    guard: SentGuard,
}

impl Patch {
    /// Whether the patch replaces text of `source` and sent no guard.
    fn lacks_guard(&self, source: &SourceDocument) -> bool {
        !self.guard.is_sent()
            && Replaced::by_patch(source, &self.keys, self.body.as_deref()).is_some()
    }
}

/// The rows a refusal concerns, as it names them, and the one read that answers all of them.
struct Concerned {
    count: usize,
    rows: String,
    read: String,
}

impl Concerned {
    /// The patches `concerns` picks, or `None` when it picks none.
    fn among(patches: &[Patch], concerns: impl Fn(usize, &Patch) -> bool) -> Option<Self> {
        let picked: Vec<(usize, &str)> = patches
            .iter()
            .enumerate()
            .filter(|(index, patch)| concerns(*index, patch))
            .map(|(index, patch)| (index, patch.slug.as_str()))
            .collect();
        let listed = |text: &dyn Fn(&(usize, &str)) -> String| {
            picked.iter().map(text).collect::<Vec<_>>().join(", ")
        };
        (!picked.is_empty()).then(|| Self {
            count: picked.len(),
            rows: listed(&|(index, slug)| format!("patches[{index}] ({slug})")),
            read: format!(
                "get_concepts({{slugs:[{}], body:\"full\"}})",
                listed(&|(_, slug)| answer_format::json::quote(slug))
            ),
        })
    }
}

/// The refusal of a batch in which some patches replace text and sent no guard.
fn guards_missing(patches: &[Patch], sources: &[&SourceDocument]) -> Option<ToolError> {
    let Concerned { count, rows, read } = Concerned::among(patches, |index, patch| {
        sources
            .get(index)
            .is_some_and(|source| patch.lacks_guard(source))
    })?;
    let (need, them) = if count == 1 {
        (
            format!("1 patch replaces text on disk and needs {REVISION}"),
            "it",
        )
    } else {
        (
            format!("{count} patches replace text on disk and need {REVISION}"),
            "them",
        )
    };
    Some(ToolError::new(
        ErrorCode::GuardRequired,
        format!(
            "{need}: {rows}. Nothing was changed. Read {them} with {read} and send each revision it returns."
        ),
    ))
}

/// The refusal of a batch in which some patches replace a body longer than a read shows.
fn bodies_unseen(patches: &[Patch], sources: &[&SourceDocument]) -> Option<ToolError> {
    let Concerned { rows, .. } = Concerned::among(patches, |index, patch| {
        patch.body.is_some()
            && sources
                .get(index)
                .is_some_and(|source| chars_past_a_read(source).is_some())
    })?;
    Some(ToolError::new(
        ErrorCode::TooLarge,
        format!(
            "{rows}: the body is longer than the {} characters a read shows, so replacing it would erase text that was not read. Nothing was changed. {WHAT_STILL_WORKS}",
            grouped(FULL_BODY_MAX_CHARS)
        ),
    ))
}

/// The refusal of a batch in which some files are no longer the version their patch names.
fn guards_stale(
    permit: &Permit<'_>,
    patches: &[Patch],
    opened: &[OpenedNode],
) -> Option<ToolError> {
    let is_stale = |index: usize, patch: &Patch| {
        opened
            .get(index)
            .is_some_and(|node| patch.guard.is_stale(permit, node.file(), &node.source))
    };
    let Concerned { count, rows, read } = Concerned::among(patches, is_stale)?;
    let compared_bytes = patches
        .iter()
        .enumerate()
        .filter(|(index, patch)| is_stale(*index, patch))
        .all(|(_, patch)| patch.guard.compares_bytes());
    let version = if compared_bytes {
        "revision"
    } else {
        "version"
    };
    let sent = if count == 1 { "it sent" } else { "each sent" };
    Some(ToolError::new(
        ErrorCode::VaultConflict,
        format!(
            "{rows} changed after the {version} {sent}. Nothing was changed. Read the changed nodes with {read}, merge your changes into them, and send the patches again with the revisions it returns."
        ),
    ))
}

/// The refusal of a batch whose patches together take out more text that no read shows than the one
/// answer they share gives back.
fn too_much_taken(patches: &[Patch], touched: &[Touched]) -> Option<ToolError> {
    let length: usize = touched
        .iter()
        .map(|row| length_given_back(&row.taken))
        .sum();
    if length <= FULL_BODY_MAX_CHARS {
        return None;
    }
    let Concerned { rows, .. } = Concerned::among(patches, |index, _| {
        touched.get(index).is_some_and(|row| !row.taken.is_empty())
    })?;
    Some(ToolError::new(
        ErrorCode::TooLarge,
        format!(
            "{rows} would lose {} characters of comments that a read does not show as comments, and an answer gives back at most {}. Nothing was changed. Send these patches in more than one call.",
            grouped(length),
            grouped(FULL_BODY_MAX_CHARS)
        ),
    ))
}

/// The refusals `bodies_unseen` and `guards_missing` make, before anyone is asked. `None` when every patch that needs a
/// guard has one, or the call is refused for another reason after the question.
pub(super) fn missing_guard(vault: &UnaskedVault<'_>, arguments: &Arguments) -> Option<ToolError> {
    let patches: Vec<Patch> = sent_patches(arguments)
        .ok()?
        .iter()
        .enumerate()
        .map(|(index, item)| read_patch(item, index))
        .collect::<Result<_, _>>()
        .ok()?;
    let sources: Vec<SourceDocument> = patches
        .iter()
        .map(|patch| vault.source(&patch.slug))
        .collect::<Option<_>>()?;
    let sources: Vec<&SourceDocument> = sources.iter().collect();
    bodies_unseen(&patches, &sources).or_else(|| guards_missing(&patches, &sources))
}

/// The checks one patch passes before any file is touched; `label` names it in a refusal.
fn check_patch(members: &[(String, Setting)], label: &str) -> Result<Patch, ToolError> {
    let at = |name: &str| format!("{label}.{name}");
    let slug = non_blank(member(members, "slug"), &at("slug"))?.to_string();
    let guard = SentGuard::of_row(members, &at(""))?;
    if !has_key(members, "frontmatter") && !has_key(members, "body") {
        return Err(ToolError::invalid(format!(
            "At least one of `{}` or `{}` is required.",
            at("frontmatter"),
            at("body")
        )));
    }
    let keys = match member(members, "frontmatter") {
        None => Vec::new(),
        Some(sent) => plain_object(sent, &at("frontmatter"))?.to_vec(),
    };
    require_valid_frontmatter_patch(&keys)?;
    let body = match member(members, "body") {
        None => None,
        Some(Setting::Text(text)) => Some(text.clone()),
        Some(_) => {
            return Err(ToolError::invalid(format!(
                "{} must be a string.",
                at("body")
            )));
        }
    };
    check_title(&keys)?;
    require_title_fits(
        member(&keys, "title"),
        &at("frontmatter.title"),
        Refused::Call,
    )?;
    Ok(Patch {
        slug,
        keys,
        body,
        guard,
    })
}

/// The items of `patches`, none read yet.
fn sent_patches(arguments: &Arguments) -> Result<Vec<Setting>, ToolError> {
    if let Some(extra) = PATCH_KEYS.iter().find(|key| arguments.get(key).is_some()) {
        return Err(ToolError::invalid(format!(
            "Send either `patches` or `{extra}` on its own, not both."
        )));
    }
    let sent = arguments.read::<Sent>("patches")?.map(|Sent(sent)| sent);
    let wrong_size =
        || ToolError::invalid(format!("patches must hold 1 to {PATCH_BATCH_MAX} patches."));
    let Some(Setting::List(items)) = sent else {
        return Err(wrong_size());
    };
    if items.is_empty() || items.len() > PATCH_BATCH_MAX {
        return Err(wrong_size());
    }
    Ok(items)
}

fn read_patch(item: &Setting, index: usize) -> Result<Patch, ToolError> {
    let label = format!("patches[{index}]");
    let members = plain_object(item, &label)?;
    allowed_keys(members, &label, &PATCH_KEYS)?;
    check_patch(members, &label)
}

/// The patches of the call, each checked, with no node named twice and none reserved for a person.
fn checked_patches(arguments: &Arguments, view: &VaultView<'_>) -> Result<Vec<Patch>, ToolError> {
    let items = sent_patches(arguments)?;
    let mut patches: Vec<Patch> = Vec::with_capacity(items.len());
    let mut named: Vec<String> = Vec::with_capacity(items.len());
    for (index, item) in items.iter().enumerate() {
        let patch = read_patch(item, index)?;
        // The node a name means, so `domains/b` and `Domains/B` are one node named twice.
        let node = view
            .resolve(&patch.slug)?
            .unwrap_or_else(|| patch.slug.clone());
        if named.contains(&node) {
            return Err(ToolError::invalid(format!(
                "patches[{index}].slug repeats \"{node}\": send one patch per node."
            )));
        }
        require_not_reserved(view.document(&node), "patch_concept")?;
        named.push(node);
        patches.push(patch);
    }
    Ok(patches)
}

/// What one node of the patch's file is now: its time, and whether this call wrote it.
struct Touched {
    file: ConfinedPath,
    minted_uid: Option<String>,
    taken: Vec<TakenText>,
    changed: bool,
    revision: Revision,
}

/// What one node of the call answers: whether it was written, and for a guarded patch the time its
/// file has now and the revision of the text it was left with.
fn row(patch: &Patch, touched: &Touched) -> Setting {
    let minted_uid = touched.minted_uid.as_deref();
    let notice = minted_uid.map(|uid| {
        format!(
            "This node had no `uid:` (hand-written in an editor), which stops the whole vault from compiling. This write minted {uid} for it. Tell the human — the node now has a permanent identity."
        )
    });
    Fields::new()
        .with_bool("ok", true)
        .with_text("slug", &patch.slug)
        .with_bool("changed", touched.changed)
        .with_number(
            "mtime",
            modified_ms(&touched.file).filter(|_| patch.guard.is_sent()),
        )
        .with_some("revision", patch.guard.answered(touched.revision))
        .with_some("mintedUid", minted_uid.map(Setting::text))
        .with_some(
            "notice",
            joined([
                notice,
                patch.guard.notice(),
                taken_notice(&patch.slug, &touched.taken),
            ]),
        )
        .into_setting()
}

pub fn call(permit: &Permit<'_>, arguments: &Arguments) -> Result<WriteDone, ToolError> {
    let context = permit.context();
    let view = VaultView::read(permit)?;
    let patches = checked_patches(arguments, &view)?;

    let at = |index: usize, patch: &Patch| format!("patches[{index}] ({}): ", patch.slug);
    let opened: Vec<OpenedNode> = patches
        .iter()
        .enumerate()
        .map(|(index, patch)| {
            OpenedNode::open(permit, &view, &patch.slug)
                .map_err(|refused| failed_in_batch(&refused, &at(index, patch)))
        })
        .collect::<Result<_, _>>()?;
    let sources: Vec<&SourceDocument> = opened.iter().map(|node| &node.source).collect();
    if let Some(refusal) = bodies_unseen(&patches, &sources)
        .or_else(|| guards_missing(&patches, &sources))
        .or_else(|| guards_stale(permit, &patches, &opened))
    {
        return Err(refusal);
    }

    let mut entries = Vec::with_capacity(patches.len());
    let mut touched: Vec<Touched> = Vec::with_capacity(patches.len());
    for (index, (patch, node)) in patches.iter().zip(opened).enumerate() {
        require_replacement_fits(
            &view,
            &patch.slug,
            patch.body.as_deref(),
            &format!("patches[{index}].body"),
        )?;
        let plan = plan_patch(&view, &patch.slug, node, &patch.keys, patch.body.as_deref())
            .map_err(|refused| failed_in_batch(&refused, &at(index, patch)))?;
        let revision = plan.revision;
        let minted_uid = plan.minted_uid.clone();
        let taken = plan.taken.clone();
        let changed = !plan.unchanged;
        let (entry, file) = plan.into_parts();
        if changed {
            entries.push(entry);
        }
        touched.push(Touched {
            file,
            minted_uid,
            taken,
            changed,
            revision,
        });
    }
    if let Some(refusal) = too_much_taken(&patches, &touched) {
        return Err(refusal);
    }
    if !entries.is_empty() {
        apply_patches(permit, entries).map_err(|failed| failed_in_batch(&failed, ""))?;
    }

    let slugs: Vec<String> = patches.iter().map(|patch| patch.slug.clone()).collect();
    let rows: Vec<Setting> = patches
        .iter()
        .zip(&touched)
        .map(|(patch, touched)| row(patch, touched))
        .collect();
    let findings = findings_on_written(context, &slugs);
    let answer = Fields::new()
        .with_bool("ok", true)
        .with("patches", Setting::List(rows))
        .with_texts_if_any("findings", findings);
    let written: Vec<&String> = slugs
        .iter()
        .zip(&touched)
        .filter(|(_, touched)| touched.changed)
        .map(|(slug, _)| slug)
        .collect();
    if written.is_empty() {
        return Ok(WriteDone {
            output: output(answer)?,
            record: WriteRecord::Nothing,
        });
    }
    let documents = VaultView::read(permit)?;
    let coverage = measure_coverage(context, documents.documents());
    let counts = share_counts(coverage.as_ref(), source_state(context));
    let writes = written
        .into_iter()
        .map(|slug| {
            let counts = counts.clone();
            NodeWrite {
                activity: ActivityContent {
                    target: slug.clone(),
                    summary: format!("patch_concept {slug}"),
                    why: None,
                    logged_as: None,
                },
                concepts: effect(&[], &[slug], &[]),
                share: ShareMeasure::Measure(Box::new(move || counts)),
            }
        })
        .collect();
    Ok(WriteDone {
        output: output(answer)?,
        record: WriteRecord::WroteEach(writes),
    })
}
