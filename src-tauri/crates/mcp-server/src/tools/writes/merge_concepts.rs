//! `merge_concepts`: fold one node into another. Every reference to the absorbed node moves to the
//! survivor, the survivor remembers the absorbed node's identities and its `path:`, and the absorbed
//! file is deleted, in one plan applied all or nothing. Without `confirm: true` it only says what it would do.

use confined_files::PlanEntry;
use vault_edit::{
    AbsorbedPath, Emptied, Kept, NodeFields, Redirect, Setting, SourceDocument, edit_list,
    merge_identity_history, plan_redirect,
};

use super::answer_fields::{Fields, output};
use super::concept_effect::effect;
use super::concept_in_tickets::{Following, OlderTickets, uids_of};
use super::delete_concept::captured_document;
use super::node_identity::identity_refusal;
use super::patch_document::{entry_refusal, source_refusal};
use super::referrer_rewrites::{backlink_updates, entered, rewrite_entries, warnings};
use super::removed_file::{too_much_before_asking, unread_notice};
use super::slug_refusal::slug_refusal;
use super::vault_view::VaultView;
use super::write_aftermath::post_write_maintenance;
use super::write_gates::{PreviewState, require_not_reserved};
use super::write_guard::{NODE, Replaced, SURVIVOR, SentGuard, joined, revision_of};
use crate::arguments::Arguments;
use crate::audit::{ActivityContent, WriteDone, WriteRecord};
use crate::error::ToolError;
use crate::revision::Revision;
use crate::tools::argument_checks::{optional_boolean, required_non_blank_text};
use crate::write_checkpoint::{Permit, UnaskedVault};

fn kind_text(fields: &NodeFields) -> String {
    fields
        .text("kind")
        .map_or_default(|kind| answer_format::whitespace::trim(kind).to_string())
}

/// What the answer says of the absorbed node's `path:`, before the merge and after it.
fn path_note(path: &AbsorbedPath, from_slug: &str, into_slug: &str) -> String {
    match path {
        AbsorbedPath::Moved(path) => {
            format!("{into_slug} names no path: of its own and takes {path} from {from_slug}.")
        }
        AbsorbedPath::Noted(path) => format!(
            "{path}, the path: of {from_slug}, goes into one line of the body of {into_slug}, whose own path: stays as it is."
        ),
    }
}

/// What the call asks for, each argument checked.
struct Call {
    from_name: String,
    into_name: String,
    confirm: bool,
    from_guard: SentGuard,
    into_guard: SentGuard,
}

fn read_call(arguments: &Arguments) -> Result<Call, ToolError> {
    Ok(Call {
        from_name: required_non_blank_text(arguments, "fromSlug")?,
        into_name: required_non_blank_text(arguments, "intoSlug")?,
        confirm: optional_boolean(arguments, "confirm")?.unwrap_or(false),
        from_guard: SentGuard::of(arguments, NODE)?,
        into_guard: SentGuard::of(arguments, SURVIVOR)?,
    })
}

/// The refusal of a merge that names no version of the node it deletes, made before anyone is asked.
/// `None` for a preview, and for a call that is refused for another reason after the question.
pub fn missing_guard(vault: &UnaskedVault<'_>, arguments: &Arguments) -> Option<ToolError> {
    let call = read_call(arguments).ok().filter(|call| call.confirm)?;
    let from_slug = vault.disk_slug(&call.from_name)?;
    let into_slug = vault.disk_slug(&call.into_name)?;
    let from = vault.source(&from_slug)?;
    vault
        .source(&into_slug)
        .filter(|_| from_slug != into_slug)?;
    call.from_guard
        .missing(&from_slug, Some(&Replaced::File), &from)
        .or_else(|| too_much_before_asking(&call.from_guard, &from_slug, &from))
}

#[expect(
    clippy::too_many_lines,
    reason = "kept whole until the function-size follow-up splits it"
)]
pub fn call(permit: &Permit<'_>, arguments: &Arguments) -> Result<WriteDone, ToolError> {
    let Call {
        from_name,
        into_name,
        confirm,
        from_guard,
        into_guard,
    } = read_call(arguments)?;
    if from_name == into_name {
        return Err(ToolError::invalid("fromSlug and intoSlug are identical."));
    }
    let mut older_tickets = confirm.then(|| OlderTickets::look_for(permit));
    let view = VaultView::read(permit)?;
    let Some(from_slug) = view.disk_slug(&from_name) else {
        return Err(view.not_found("fromSlug does not exist in vault", &from_name, false));
    };
    require_not_reserved(view.document(&from_slug), "merge_concepts")?;
    let into_slug = view.disk_slug(&into_name);
    require_not_reserved(
        into_slug.as_deref().and_then(|slug| view.document(slug)),
        "merge_concepts",
    )?;
    let Some(into_slug) = into_slug else {
        return Err(view.not_found("intoSlug does not exist in vault", &into_name, false));
    };
    if from_slug == into_slug {
        return Err(ToolError::invalid(format!(
            "fromSlug and intoSlug name the same document on disk (\"{from_slug}\") — the spellings differ only in letter case."
        )));
    }
    let from_path = permit
        .write_path(&from_slug)
        .map_err(|error| slug_refusal(&error))?;
    let into_path = permit
        .write_path(&into_slug)
        .map_err(|error| slug_refusal(&error))?;
    let from = SourceDocument::read(from_path.as_confined(), &from_slug)
        .map_err(|refusal| source_refusal(&view, &from_slug, refusal))?;
    let into = SourceDocument::read(into_path.as_confined(), &into_slug)
        .map_err(|refusal| source_refusal(&view, &into_slug, refusal))?;
    from_guard.check(
        permit,
        &from_slug,
        confirm.then_some(&Replaced::File),
        from_path.as_confined(),
        &from,
    )?;
    into_guard.check(permit, &into_slug, None, into_path.as_confined(), &into)?;
    let notice = joined([
        from_guard.notice(),
        into_guard.notice(),
        unread_notice(&from_slug, &from)?,
    ]);
    let from_fields = NodeFields::from_frontmatter(from.document.frontmatter());
    let into_fields = NodeFields::from_frontmatter(into.document.frontmatter());
    let history = merge_identity_history(&from_fields, &into_fields)
        .map_err(|refusal| identity_refusal(&refusal))?;

    let from_kind = kind_text(&from_fields);
    let into_kind = kind_text(&into_fields);
    let differs = !from_kind.is_empty() && !into_kind.is_empty() && from_kind != into_kind;
    let plan = plan_redirect(
        view.documents(),
        &Redirect {
            from: &from_slug,
            to: &into_slug,
            exclude: &[],
            target_kind: differs.then_some(into_kind.as_str()),
        },
    )
    .map_err(|refusal| ToolError::failed(refusal.to_string()))?;
    let mut notes = warnings(&plan, Some(&into_kind), &from_slug);
    let kept_path = AbsorbedPath::of(&from_fields, &into_fields);
    notes.extend(
        kept_path
            .as_ref()
            .map(|path| path_note(path, &from_slug, &into_slug)),
    );
    let state = PreviewState::of(!confirm, true, Vec::new());
    let captured = captured_document(&from_fields, &from.body())?;
    let head = |ok: bool, dry: bool, deleted: bool, notes: Vec<String>| {
        let mut fields = Fields::new().with_bool("ok", ok).with_bool("dryRun", dry);
        fields = fields
            .with_bool("previewReady", state.preview_ready)
            .with_bool("canConfirm", state.can_confirm)
            .with_bool("wouldChange", state.would_change)
            .with(
                "blockedReasons",
                Setting::texts(state.blocked_reasons.clone()),
            );
        fields
            .with_some("fromUid", from_fields.text("uid").map(Setting::text))
            .with_some("intoUid", into_fields.text("uid").map(Setting::text))
            .with(
                "absorbedUids",
                Setting::texts(history.absorbed_uids.clone()),
            )
            .with_text("fromSlug", &from_slug)
            .with_text("intoSlug", &into_slug)
            .with_text("fromPath", &from_path.as_path().display().to_string())
            .with_bool("deleted", deleted)
            .with("backlinkUpdates", backlink_updates(&plan))
            .with_texts_if_any("warnings", notes)
    };
    if !confirm {
        let total = plan.updates.len();
        let answer = head(false, true, false, notes)
            .with("capturedFrom", captured)
            .with_text("fromRevision", &revision_of(&from).to_string())
            .with_some("notice", notice)
            .with_text(
                "message",
                &format!("dry-run — pass confirm:true to redirect {total} backlinks and then permanently delete {from_slug}.md."),
            );
        return Ok(WriteDone {
            output: output(answer)?,
            record: WriteRecord::Nothing,
        });
    }

    let named = uids_of(&view, &from_slug, from.document.frontmatter());
    if let Some(older) = &mut older_tickets {
        older.name(named);
    }
    let mut entries: Vec<PlanEntry> = Vec::new();
    entries.extend(rewrite_entries(
        permit,
        &view,
        &plan,
        &[into_slug.as_str()],
    )?);
    let surviving = plan
        .rewrites
        .iter()
        .find(|rewrite| rewrite.source.slug == into_slug)
        .map_or_else(|| into.raw.clone(), |rewrite| rewrite.text.clone());
    let survivor_text = edit_list(
        &surviving,
        "merged_uids",
        &|_: &str| Kept::Same,
        &history.merged_uids,
        Emptied::EmptyValue,
    )
    .and_then(|text| match &kept_path {
        Some(path) => path.kept_in(&text),
        None => Ok(text),
    })
    .map_err(|refusal| entry_refusal(&into_slug, &refusal))?;
    // The survivor's revision is worth something only to a caller that had read the survivor.
    let into_revision = into_guard.answered(Revision::of(survivor_text.as_bytes()));
    entries.push(entered(
        PlanEntry::write(into_path, survivor_text),
        &into.raw,
        into.modified,
    ));
    entries.push(entered(
        PlanEntry::delete(from_path.clone()),
        &from.raw,
        from.modified,
    ));
    let landed = permit.apply(
        entries,
        confined_files::Reservations::Refuse(&|path, text| vault_edit::reservation_in(path, text)),
    )?;
    let following = older_tickets.map(OlderTickets::follow);
    let after = post_write_maintenance(permit.context(), std::slice::from_ref(&into_slug));
    notes.extend(following.and_then(Following::warning));
    let answer = head(true, false, true, notes)
        .with_bool("changed", true)
        .with("capturedFrom", captured)
        .with_some("intoRevision", into_revision)
        .with_some("notice", notice)
        .with("postWriteMaintenance", after);
    let share = landed.share();
    Ok(landed.done(
        answer,
        WriteRecord::Wrote {
            activity: ActivityContent {
                target: into_slug.clone(),
                summary: format!("merge {from_slug} → {into_slug}"),
                why: None,
                logged_as: None,
            },
            concepts: effect(&[], &[&into_slug], &[&from_slug]),
            share,
        },
    ))
}
