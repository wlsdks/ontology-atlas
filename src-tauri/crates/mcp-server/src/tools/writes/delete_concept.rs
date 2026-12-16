//! `delete_concept`: remove a node's file. A node others point at is deleted only with `force: true`,
//! which leaves them dangling; `merge_concepts` moves the references first. Without `confirm: true`
//! it only says what it would do.

use confined_files::PlanEntry;
use vault_document::{
    AmbiguousReferences, Backlink, BodyMode, FULL_BODY_MAX_CHARS, ReferrerTable, VaultNames,
    describe_body_delivery, summary_excerpt,
};
use vault_edit::{NodeFields, Setting, SourceDocument};

use super::answer_fields::{Fields, output};
use super::concept_effect::effect;
use super::patch_document::source_refusal;
use super::referrer_rewrites::entered;
use super::removed_file::{too_much_before_asking, unread_notice};
use super::sent_setting;
use super::slug_refusal::slug_refusal;
use super::vault_view::VaultView;
use super::write_aftermath::{counts_after, post_write_maintenance};
use super::write_gates::{PreviewState, require_not_reserved};
use super::write_guard::{NODE, Replaced, SentGuard, joined, revision_of};
use crate::arguments::Arguments;
use crate::audit::{ActivityContent, ShareMeasure, WriteDone, WriteRecord};
use crate::error::ToolError;
use crate::tools::argument_checks::{optional_boolean, required_non_blank_text};
use crate::write_checkpoint::{Permit, UnaskedVault};

const EXCERPT_CHARS: usize = 200;

/// What a delete or a merge removes, for `add_concepts` to recreate: the frontmatter and the body,
/// whole up to the cap `get_concepts` uses for one body, with `bodyInfo` saying what was left out.
pub(super) fn captured_document(fields: &NodeFields, body: &str) -> Result<Setting, ToolError> {
    let hint = format!(
        "The body passed the {FULL_BODY_MAX_CHARS}-char single-call cap, so only its start is here; the rest is in the file's version history (git)."
    );
    let delivery = describe_body_delivery(body, BodyMode::Full, FULL_BODY_MAX_CHARS, Some(&hint));
    let info = serde_json::to_string(&delivery.info)
        .map_err(|error| ToolError::failed(error.to_string()))?;
    Ok(Fields::new()
        .with("frontmatter", Setting::Map(fields.entries().to_vec()))
        .with_text("bodyExcerpt", &summary_excerpt(body, EXCERPT_CHARS))
        .with_text("body", &delivery.text)
        .with("bodyInfo", sent_setting::parse(&info)?)
        .into_setting())
}

/// One referrer as a delete reports it: which node, and through what.
fn referrer_row(backlink: &Backlink<'_>) -> Setting {
    Fields::new()
        .with_text("slug", backlink.slug)
        .with_some("kind", backlink.kind.map(Setting::text))
        .with_some(
            "matchedKeys",
            backlink
                .matched_keys
                .as_ref()
                .map(|keys| Setting::texts(keys.iter().copied())),
        )
        .with_some("matchedInBody", backlink.matched_in_body.map(Setting::Bool))
        .with_some("ambiguousTail", backlink.ambiguous_tail.map(Setting::Bool))
        .into_setting()
}

/// What the call asks for, each argument checked.
struct Call {
    name: String,
    confirm: bool,
    force: bool,
    guard: SentGuard,
}

fn read_call(arguments: &Arguments) -> Result<Call, ToolError> {
    Ok(Call {
        name: required_non_blank_text(arguments, "slug")?,
        confirm: optional_boolean(arguments, "confirm")?.unwrap_or(false),
        force: optional_boolean(arguments, "force")?.unwrap_or(false),
        guard: SentGuard::of(arguments, NODE)?,
    })
}

/// The refusal of a delete that names no version it read, made before anyone is asked. `None` for a
/// preview, and for a call that is refused for another reason after the question.
pub fn missing_guard(vault: &UnaskedVault<'_>, arguments: &Arguments) -> Option<ToolError> {
    let call = read_call(arguments).ok().filter(|call| call.confirm)?;
    let slug = vault.disk_slug(&call.name)?;
    let source = vault.source(&slug)?;
    call.guard
        .missing(&slug, Some(&Replaced::File), &source)
        .or_else(|| too_much_before_asking(&call.guard, &slug, &source))
}

pub fn call(permit: &Permit<'_>, arguments: &Arguments) -> Result<WriteDone, ToolError> {
    let Call {
        name,
        confirm,
        force,
        guard,
    } = read_call(arguments)?;
    permit
        .write_path(&name)
        .map_err(|error| slug_refusal(&error))?;
    let view = VaultView::read(permit)?;
    let Some(slug) = view.disk_slug(&name) else {
        return Err(view.not_found("Doc not found", &name, false));
    };
    let path = permit
        .write_path(&slug)
        .map_err(|error| slug_refusal(&error))?;
    let source = SourceDocument::read(path.as_confined(), &slug)
        .map_err(|refusal| source_refusal(&view, &slug, refusal))?;
    require_not_reserved(view.document(&slug), "delete_concept")?;
    if confirm {
        guard.check(
            permit,
            &slug,
            Some(&Replaced::File),
            path.as_confined(),
            &source,
        )?;
    }
    let unread = unread_notice(&slug, &source)?;
    let names = VaultNames::new(view.documents());
    let backlinks =
        ReferrerTable::for_target(view.documents(), &names, &slug, AmbiguousReferences::Count)
            .find_backlinks(view.documents(), &names, &slug)
            .map_err(|error| ToolError::failed(error.to_string()))?;
    let rows = Setting::List(backlinks.iter().map(referrer_row).collect());
    let fields = NodeFields::from_frontmatter(source.document.frontmatter());
    let uid = fields.text("uid").map(Setting::text);
    let file_path = path.as_path().display().to_string();
    let head = |ok: bool, dry: bool, state: &PreviewState| {
        Fields::new()
            .with_bool("ok", ok)
            .with_bool("dryRun", dry)
            .with_bool("previewReady", state.preview_ready)
            .with_bool("canConfirm", state.can_confirm)
            .with_bool("wouldChange", state.would_change)
            .with(
                "blockedReasons",
                Setting::texts(state.blocked_reasons.clone()),
            )
            .with_some("uid", uid.clone())
            .with_text("slug", &slug)
            .with_text("filePath", &file_path)
    };
    let count = backlinks.len();
    if !confirm {
        let blocked = if count > 0 && !force {
            vec![format!(
                "{count} backlink(s) require force:true before confirmation"
            )]
        } else {
            Vec::new()
        };
        let message = if count > 0 {
            format!(
                "dry-run — {count} backlinks point here, so confirm:true alone is refused. Pass force:true as well to push through."
            )
        } else {
            "dry-run — pass confirm:true to delete it for real.".to_string()
        };
        let answer = head(false, true, &PreviewState::of(true, true, blocked))
            .with("backlinks", rows)
            .with("captured", captured_document(&fields, &source.body())?)
            .with_text("revision", &revision_of(&source).to_string())
            .with_some("notice", joined([unread]))
            .with_text("message", &message);
        return Ok(WriteDone {
            output: output(answer)?,
            record: WriteRecord::Nothing,
        });
    }
    if count > 0 && !force {
        let names: Vec<&str> = backlinks.iter().map(|backlink| backlink.slug).collect();
        return Err(ToolError::failed(format!(
            "Refusing to delete: {count} backlinks point here: {} — force:true pushes through (the referring nodes are left dangling).",
            names.join(", ")
        )));
    }
    // Built before the delete: once the file is gone, a failure here would lose the body it gives
    // back.
    let captured = captured_document(&fields, &source.body())?;
    permit.apply(
        vec![entered(
            PlanEntry::delete(path.clone()),
            &source.raw,
            source.modified,
        )],
        confined_files::Reservations::Refuse(&|path, text| vault_edit::reservation_in(path, text)),
    )?;
    let after = post_write_maintenance(permit.context(), &[]);
    let counts = counts_after(permit)?;
    let answer = head(true, false, &PreviewState::of(false, false, Vec::new()))
        .with_some("forced", (count > 0).then_some(Setting::Bool(true)))
        .with_some("backlinksAtDelete", (count > 0).then_some(rows))
        .with_bool("changed", true)
        .with("captured", captured)
        .with_some("notice", joined([guard.notice(), unread]))
        .with("postWriteMaintenance", after);
    Ok(WriteDone {
        output: output(answer)?,
        record: WriteRecord::Wrote {
            activity: ActivityContent {
                target: slug.clone(),
                summary: format!("delete {slug}"),
                why: None,
                logged_as: None,
            },
            concepts: effect(&[], &[], &[&slug]),
            share: ShareMeasure::Measure(Box::new(move || counts)),
        },
    })
}
