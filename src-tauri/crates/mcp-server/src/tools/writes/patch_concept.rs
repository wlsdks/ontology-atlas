//! `patch_concept`: change the frontmatter keys and the body of one node, and only those.

use vault_edit::Setting;

use super::answer_fields::{Fields, output};
use super::concept_effect::effect;
use super::object_checks::{member, plain_object};
use super::patch_batch;
use super::patch_document::{OpenedNode, plan_patch, write_patch};
use super::sent_setting::Sent;
use super::size_caps::{require_replacement_fits, require_title_fits};
use super::vault_view::VaultView;
use super::write_aftermath::{findings_on_written, measure_coverage, share_counts, source_state};
use super::write_gates::{require_not_reserved, require_valid_frontmatter_patch};
use super::write_guard::{NODE, Replaced, SentGuard, joined};
use crate::arguments::Arguments;
use crate::audit::{ActivityContent, ShareMeasure, WriteDone, WriteRecord};
use crate::error::ToolError;
use crate::revision::Revision;
use crate::tools::argument_checks::{argument, required_non_blank_text};
use crate::write_checkpoint::{Permit, UnaskedVault};

/// A patch that names `title` gives it a non-empty text: `null` would delete the key a node cannot
/// live without.
pub(super) fn check_title(patch: &[(String, Setting)]) -> Result<(), ToolError> {
    match member(patch, "title") {
        None => Ok(()),
        Some(Setting::Null) => Err(ToolError::invalid(
            "title cannot be deleted from a vault node — pass a new non-empty string instead.",
        )),
        Some(Setting::Text(title)) if !answer_format::whitespace::trim(title).is_empty() => Ok(()),
        Some(_) => Err(ToolError::invalid("title must be a non-empty string.")),
    }
}

/// The revision a patch answers: only when its guard compared the bytes. One made without a guard,
/// or on a file's time, may have left text the caller never read.
pub(super) fn answered_revision(guard: &SentGuard, revision: Revision) -> Option<Setting> {
    guard
        .compares_bytes()
        .then(|| Setting::text(revision.to_string()))
}

/// What a call without `patches` asks for, each argument checked.
struct Call {
    slug: String,
    guard: SentGuard,
    patch: Vec<(String, Setting)>,
    body: Option<String>,
}

fn read_call(arguments: &Arguments) -> Result<Call, ToolError> {
    let slug = required_non_blank_text(arguments, "slug")?;
    let guard = SentGuard::of(arguments, NODE)?;
    let frontmatter = arguments
        .read::<Sent>("frontmatter")?
        .map(|Sent(sent)| sent);
    let body = argument(arguments, "body")?;
    if frontmatter.is_none() && body.is_none() {
        return Err(ToolError::invalid(
            "At least one of `frontmatter` or `body` is required.",
        ));
    }
    let patch: Vec<(String, Setting)> = match &frontmatter {
        Some(sent) => plain_object(sent, "frontmatter")?.to_vec(),
        None => Vec::new(),
    };
    require_valid_frontmatter_patch(&patch)?;
    let body = match body {
        None => None,
        Some(serde_json::Value::String(text)) => Some(text),
        Some(_) => return Err(ToolError::invalid("body must be a string.")),
    };
    check_title(&patch)?;
    require_title_fits(member(&patch, "title"), "title")?;
    Ok(Call {
        slug,
        guard,
        patch,
        body,
    })
}

/// The refusal of a patch that replaces text and sent no guard, made before anyone is asked. `None`
/// for a call that has one, needs none, or is refused for another reason after the question.
pub fn missing_guard(vault: &UnaskedVault, arguments: &Arguments) -> Option<ToolError> {
    if arguments.get("patches").is_some() {
        return patch_batch::missing_guard(vault, arguments);
    }
    let call = read_call(arguments).ok()?;
    let source = vault.source(&call.slug)?;
    let replaced = Replaced::by_patch(&source, &call.patch, call.body.as_deref());
    call.guard.missing(&call.slug, replaced.as_ref(), &source)
}

pub fn call(permit: &Permit<'_>, arguments: &Arguments) -> Result<WriteDone, ToolError> {
    if arguments.get("patches").is_some() {
        return patch_batch::call(permit, arguments);
    }
    let Call {
        slug,
        guard,
        patch,
        body,
    } = read_call(arguments)?;

    let context = permit.context();
    let view = VaultView::read(permit)?;
    require_not_reserved(view.document(&slug), "patch_concept")?;
    let opened = OpenedNode::open(permit, &view, &slug)?;
    let replaced = Replaced::by_patch(&opened.source, &patch, body.as_deref());
    guard.check(
        permit,
        &slug,
        replaced.as_ref(),
        opened.file(),
        &opened.source,
    )?;
    require_replacement_fits(&view, &slug, body.as_deref(), "body")?;
    let patched = write_patch(
        permit,
        plan_patch(&view, &slug, opened, &patch, body.as_deref())?,
    )?;

    let findings = findings_on_written(context, std::slice::from_ref(&slug));
    let notice = patched.minted_uid.as_ref().map(|uid| {
        format!(
            "This node had no `uid:` (hand-written in an editor), which stops the whole vault from compiling. This write minted {uid} for it. Tell the human — the node now has a permanent identity."
        )
    });
    let answer = Fields::new()
        .with_bool("ok", true)
        .with_text("slug", &slug)
        .with_bool("changed", patched.changed)
        .with_number("mtime", patched.modified_ms.filter(|_| guard.is_sent()))
        .with_some("revision", answered_revision(&guard, patched.revision))
        .with_some(
            "mintedUid",
            patched.minted_uid.as_deref().map(Setting::text),
        )
        .with_some("notice", joined([notice, guard.notice()]))
        .with_texts_if_any("findings", findings);
    if !patched.changed {
        return Ok(WriteDone {
            output: output(answer)?,
            record: WriteRecord::Nothing,
        });
    }
    let documents = VaultView::read(permit)?;
    let coverage = measure_coverage(context, documents.documents());
    let counts = share_counts(coverage.as_ref(), source_state(context));
    Ok(WriteDone {
        output: output(answer)?,
        record: WriteRecord::Wrote {
            activity: ActivityContent {
                target: slug.clone(),
                summary: format!("patch_concept {slug}"),
                why: None,
                logged_as: None,
            },
            concepts: effect(&[], &[&slug], &[]),
            share: ShareMeasure::Measure(Box::new(move || counts)),
        },
    })
}
