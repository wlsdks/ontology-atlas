//! `rename_concept`: move a node to another name, or, with `newKind`, change its kind. Either way
//! every reference to it moves too, in one plan applied all or nothing. Without `confirm: true` it
//! only says what it would do.

use confined_files::{PlanEntry, WritablePath};
use vault_document::schema::flat_slug_issue;
use vault_edit::{
    CREATABLE_KINDS, KeyChange, NodeFields, Redirect, Setting, SourceDocument, edit_frontmatter,
    edit_text, keep_links_of_moved_note, keep_relations_of_moved_note, plan_redirect, replace_body,
};

use super::answer_fields::{Fields, output};
use super::concept_effect::effect;
use super::concept_in_tickets::{Following, OlderTickets, uids_of};
use super::object_checks::one_of;
use super::patch_document::{edit_refusal, entry_refusal, source_refusal};
use super::referrer_rewrites::{backlink_updates, entered, rewrite_entries, warnings};
use super::removed_file::{replaced_body_notice, too_much_before_asking, unread_notice};
use super::size_caps::{Refused, require_body_fits};
use super::slug_refusal::slug_refusal;
use super::vault_view::VaultView;
use super::write_aftermath::post_write_maintenance;
use super::write_gates::{PreviewState, require_not_reserved};
use super::write_guard::{NODE, OVERWRITTEN, Replaced, SentGuard, joined};
use crate::arguments::Arguments;
use crate::audit::{ActivityContent, WriteDone, WriteRecord};
use crate::error::{NameClashDetails, ToolError};
use crate::revision::Revision;
use crate::tools::argument_checks::{
    argument, optional_boolean, optional_non_blank_text, required_non_blank_text,
};
use crate::write_checkpoint::{Permit, UnaskedVault};

fn path_text(path: &WritablePath) -> String {
    path.as_path().display().to_string()
}

fn preview_fields(state: &PreviewState) -> Fields {
    Fields::new()
        .with_bool("previewReady", state.preview_ready)
        .with_bool("canConfirm", state.can_confirm)
        .with_bool("wouldChange", state.would_change)
        .with(
            "blockedReasons",
            Setting::texts(state.blocked_reasons.clone()),
        )
}

/// What a call without `newKind` asks for, each argument checked.
struct Move {
    old_slug: String,
    new_slug: String,
    confirm: bool,
    overwrite: bool,
    guard: SentGuard,
    target_guard: SentGuard,
}

fn refuse_unused_target_guard(guard: &SentGuard) -> Result<(), ToolError> {
    if guard.is_sent() {
        return Err(ToolError::invalid(
            "expected_target_revision applies only with overwrite: true; it must be omitted from any other rename.",
        ));
    }
    Ok(())
}

fn read_move(arguments: &Arguments) -> Result<Move, ToolError> {
    let old_slug = required_non_blank_text(arguments, "oldSlug")?;
    for name in ["domain", "body"] {
        if arguments.get(name).is_some() {
            return Err(ToolError::invalid(format!(
                "{name} applies only with newKind; it must be omitted from a plain rename."
            )));
        }
    }
    if arguments.get("newSlug").is_none() {
        return Err(ToolError::invalid(
            "At least one of newSlug or newKind is required.",
        ));
    }
    let new_slug = required_non_blank_text(arguments, "newSlug")?;
    let confirm = optional_boolean(arguments, "confirm")?.unwrap_or(false);
    let overwrite = optional_boolean(arguments, "overwrite")?.unwrap_or(false);
    let guard = SentGuard::of(arguments, NODE)?;
    let target_guard = SentGuard::of(arguments, OVERWRITTEN)?;
    if !overwrite {
        refuse_unused_target_guard(&target_guard)?;
    }
    if old_slug == new_slug {
        return Err(ToolError::invalid("oldSlug and newSlug are identical."));
    }
    if old_slug.to_lowercase() == new_slug.to_lowercase() {
        return Err(ToolError::invalid(format!(
            "oldSlug and newSlug differ only in letter case (\"{old_slug}\" → \"{new_slug}\"). On macOS and Windows those are the same file, so this rename would delete the document instead of renaming it. Rename through a different name first (for example \"{new_slug}-tmp\"), then to \"{new_slug}\"."
        )));
    }
    Ok(Move {
        old_slug,
        new_slug,
        confirm,
        overwrite,
        guard,
        target_guard,
    })
}

/// The refusal of a rename that replaces a file, a body or a `domain:` and names no version of it, made before
/// anyone is asked. `None` for a preview, for a call that replaces no text, and for one that is
/// refused for another reason after the question.
pub fn missing_guard(vault: &UnaskedVault<'_>, arguments: &Arguments) -> Option<ToolError> {
    if arguments.get("newKind").is_some() {
        let call = read_kind_change(arguments)
            .ok()
            .filter(|call| call.confirm)?;
        let slug = vault.meant_slug(&call.slug)?;
        let source = vault.source(&slug)?;
        let change = NextBody::of(&call, &slug, &source).ok()?;
        let replaced = change.replaced(&NextDomain::of(&call, &source));
        return call.guard.missing(&slug, replaced.as_ref(), &source);
    }
    let call = read_move(arguments)
        .ok()
        .filter(|call| call.confirm && call.overwrite)?;
    vault.source(&vault.disk_slug(&call.old_slug)?)?;
    let target = vault
        .disk_slug(&call.new_slug)
        .filter(|target| *target == call.new_slug)?;
    let replaced = vault.source(&target)?;
    call.target_guard
        .missing(&target, Some(&Replaced::File), &replaced)
        .or_else(|| too_much_before_asking(&call.target_guard, &target, &replaced))
}

#[expect(
    clippy::too_many_lines,
    reason = "kept whole until the function-size follow-up splits it"
)]
pub fn call(permit: &Permit<'_>, arguments: &Arguments) -> Result<WriteDone, ToolError> {
    if arguments.get("newKind").is_some() {
        return change_kind(permit, &read_kind_change(arguments)?);
    }
    let Move {
        old_slug,
        new_slug,
        confirm,
        overwrite,
        guard,
        target_guard,
    } = read_move(arguments)?;
    let mut older_tickets = confirm.then(|| OlderTickets::look_for(permit));
    let view = VaultView::read(permit)?;
    let Some(disk_old) = view.disk_slug(&old_slug) else {
        return Err(view.not_found("Source slug does not exist in vault", &old_slug, false));
    };
    require_not_reserved(view.document(&disk_old), "rename_concept")?;
    // A name no write tool may take is refused for that before it is found to exist, so the agent
    // is not offered `overwrite`.
    let source_path = permit
        .write_path(&disk_old)
        .map_err(|error| slug_refusal(&error))?;
    let target_path = permit
        .write_path(&new_slug)
        .map_err(|error| slug_refusal(&error))?;
    if let Some(target) = view
        .disk_slug(&new_slug)
        .filter(|target| *target != new_slug)
    {
        return Err(ToolError::new(
            crate::error::ErrorCode::AlreadyExists,
            format!(
                "Target slug \"{new_slug}\" collides with existing \"{target}\" — the names differ only in letter case, which is the same file on macOS and Windows. Choose a different name or rename that document out of the way first."
            ),
        ));
    }
    let target_exists = view.root().slug_exists(&new_slug);
    if !overwrite && target_exists {
        return Err(ToolError::name_taken(
            format!(
                "Target slug already exists: \"{new_slug}\". Pass overwrite: true to replace it."
            ),
            NameClashDetails {
                subject: "Target slug already exists",
                slug: new_slug,
                recovery_tools: vec!["rename_concept"],
                overwrite_option: Some("overwrite"),
                ..NameClashDetails::default()
            },
        ));
    }
    if target_exists {
        require_not_reserved(view.document(&new_slug), "rename_concept")?;
    }
    let source = SourceDocument::read(source_path.as_confined(), &disk_old)
        .map_err(|refusal| source_refusal(&view, &disk_old, refusal))?;
    let target = if overwrite && target_exists {
        Some(
            SourceDocument::read(target_path.as_confined(), &new_slug)
                .map_err(|refusal| source_refusal(&view, &new_slug, refusal))?,
        )
    } else {
        None
    };
    if let Some(issue) = flat_slug_issue(
        source
            .document
            .frontmatter()
            .text("kind")
            .unwrap_or_default(),
        &new_slug,
    ) {
        return Err(ToolError::invalid(issue));
    }
    match &target {
        Some(target) => target_guard.check(
            permit,
            &new_slug,
            confirm.then_some(&Replaced::File),
            target_path.as_confined(),
            target,
        )?,
        None => {
            if let Some(refusal) = target_guard.gone(&new_slug) {
                return Err(refusal);
            }
        }
    }
    guard.check(permit, &disk_old, None, source_path.as_confined(), &source)?;
    let unread = match &target {
        Some(target) => unread_notice(&new_slug, target)?,
        None => None,
    };
    let replaced_body = target
        .as_ref()
        .and_then(|target| replaced_body_notice(&new_slug, target));
    let notice = joined([guard.notice(), replaced_body, unread]);
    let replaced: Vec<String> = if overwrite {
        vec![new_slug.clone()]
    } else {
        Vec::new()
    };
    let plan = plan_redirect(
        view.documents(),
        &Redirect {
            from: &disk_old,
            to: &new_slug,
            exclude: &replaced,
            target_kind: None,
        },
    )
    .map_err(|refusal| ToolError::failed(refusal.to_string()))?;
    let uid = source.document.frontmatter().text("uid").map(Setting::text);
    let updates = backlink_updates(&plan);
    let total = plan.updates.len();
    let mut notes = warnings(&plan, None, &disk_old);
    let state = PreviewState::of(!confirm, true, Vec::new());
    let head = |dry: bool| Fields::new().with_bool("ok", !dry).with_bool("dryRun", dry);
    let body_fields = |fields: Fields| {
        fields
            .with_some("uid", uid.clone())
            .with_text("oldSlug", &disk_old)
            .with_text("newSlug", &new_slug)
            .with_text("sourcePath", &path_text(&source_path))
            .with_text("targetPath", &path_text(&target_path))
    };
    if !confirm {
        let mut answer = head(true);
        let Setting::Map(preview) = preview_fields(&state).into_setting() else {
            return Err(ToolError::failed("a preview could not be built"));
        };
        for (key, value) in preview {
            answer = answer.with(&key, value);
        }
        let answer = body_fields(answer)
            .with_bool("moved", false)
            .with("backlinkUpdates", updates)
            .with_texts_if_any("warnings", notes)
            .with_some("notice", notice)
            .with_text(
                "message",
                &format!("dry-run — pass confirm:true to actually move the file and redirect {total} backlinks."),
            );
        return Ok(WriteDone {
            output: output(answer)?,
            record: WriteRecord::Nothing,
        });
    }
    let mut next_text = keep_links_of_moved_note(&source.raw, &disk_old, &new_slug);
    next_text = keep_relations_of_moved_note(&next_text, view.documents(), &disk_old, &new_slug)
        .map_err(|refusal| entry_refusal(&disk_old, &refusal))?;
    if source
        .document
        .frontmatter()
        .text("slug")
        .is_some_and(|held| answer_format::whitespace::trim(held) == disk_old)
    {
        next_text = edit_frontmatter(
            &next_text,
            &[KeyChange::set("slug", Setting::text(&new_slug))],
        )
        .map_err(edit_refusal)?;
    }
    // The new file holds the old one's text, so its revision is answered only to a caller that read
    // that: a guard on the replaced file says nothing of it.
    let left = guard.answered(Revision::of(next_text.as_bytes()));
    let mut entries: Vec<PlanEntry> = Vec::new();
    let moved = PlanEntry::write(target_path.clone(), next_text);
    let moved = match &target {
        Some(target) => entered(moved, &target.raw, target.modified),
        None => moved.expecting_absent(),
    };
    entries.push(moved.as_open_as(source_path.as_path()));
    let named = uids_of(&view, &disk_old, source.document.frontmatter());
    if let Some(older) = &mut older_tickets {
        older.name(named);
    }
    entries.extend(rewrite_entries(permit, &view, &plan, &[])?);
    entries.push(entered(
        PlanEntry::delete(source_path.clone()),
        &source.raw,
        source.modified,
    ));
    let landed = permit.apply(
        entries,
        confined_files::Reservations::Refuse(&|path, text| vault_edit::reservation_in(path, text)),
    )?;
    let following = older_tickets.map(OlderTickets::follow);
    let after = post_write_maintenance(permit.context(), std::slice::from_ref(&new_slug));
    notes.extend(following.and_then(Following::warning));
    let mut answer = head(false);
    if let Setting::Map(preview) =
        preview_fields(&PreviewState::of(false, false, Vec::new())).into_setting()
    {
        for (key, value) in preview {
            answer = answer.with(&key, value);
        }
    }
    let answer = body_fields(answer)
        .with_bool("moved", true)
        .with("backlinkUpdates", updates)
        .with_texts_if_any("warnings", notes)
        .with_bool("changed", true)
        .with_some("targetRevision", left)
        .with_some("notice", notice)
        .with("postWriteMaintenance", after);
    let share = landed.share();
    Ok(landed.done(
        answer,
        WriteRecord::Wrote {
            activity: ActivityContent {
                target: new_slug.clone(),
                summary: format!("rename {disk_old} → {new_slug}"),
                why: None,
                logged_as: None,
            },
            concepts: effect(&[], &[&new_slug], &[]),
            share,
        },
    ))
}

fn looks_like_generated_starter(body: &str, kind: &str) -> bool {
    if body.chars().count() > 800 {
        return false;
    }
    let lowered = body.to_lowercase();
    let markers: &[&str] = match kind {
        "project" => &["one- or two-line summary of this project"],
        "domain" => &[
            "describe the stable responsibility or problem boundary",
            "a *domain* is a large area of the project",
        ],
        "capability" => &[
            "describe the observable, implementation-independent ability",
            "a *capability* is one user-visible feature",
        ],
        "element" => &[
            "describe the distinct implementation role",
            "implementation element",
        ],
        "document" => &[
            "state what this narrative or reference artifact explains",
            "source document",
        ],
        _ => return false,
    };
    markers.iter().any(|marker| lowered.contains(marker))
}

#[expect(
    clippy::option_option,
    reason = "the outer None is not asked or not read, the inner None is asked and empty"
)]
/// What a call with `newKind` asks for, each argument checked.
struct KindChange {
    slug: String,
    new_kind: String,
    new_slug: Option<String>,
    confirm: bool,
    guard: SentGuard,
    /// `Some(None)` is a `domain` sent as `null`, which takes the key away.
    domain: Option<Option<String>>,
    body: Option<String>,
}

fn read_kind_change(arguments: &Arguments) -> Result<KindChange, ToolError> {
    let slug = required_non_blank_text(arguments, "oldSlug")?;
    if optional_boolean(arguments, "overwrite")?.unwrap_or(false) {
        return Err(ToolError::invalid(
            "overwrite must not be combined with newKind: a kind change never replaces an existing file.",
        ));
    }
    let new_kind_value = argument(arguments, "newKind")?;
    let new_kind_setting = new_kind_value.as_ref().map(|value| match value {
        serde_json::Value::String(text) => Setting::text(text),
        _ => Setting::Null,
    });
    if !matches!(new_kind_setting, Some(Setting::Text(ref text)) if !answer_format::whitespace::trim(text).is_empty())
    {
        return Err(ToolError::invalid("newKind must be a non-empty string."));
    }
    let new_kind = one_of(new_kind_setting.as_ref(), "newKind", &CREATABLE_KINDS)?.to_string();
    let new_slug = optional_non_blank_text(arguments, "newSlug")?;
    let confirm = optional_boolean(arguments, "confirm")?.unwrap_or(false);
    let guard = SentGuard::of(arguments, NODE)?;
    refuse_unused_target_guard(&SentGuard::of(arguments, OVERWRITTEN)?)?;
    let domain = match argument(arguments, "domain")? {
        None => None,
        Some(serde_json::Value::Null) => Some(None),
        Some(value) => Some(Some(crate::tools::argument_checks::non_blank_text(
            &value, "domain",
        )?)),
    };
    let body = match argument(arguments, "body")? {
        None => None,
        Some(serde_json::Value::String(text)) => Some(text),
        Some(_) => return Err(ToolError::invalid("body must be a string.")),
    };
    if matches!(new_kind.as_str(), "capability" | "element") && !matches!(domain, Some(Some(_))) {
        return Err(ToolError::invalid(format!(
            "domain is required when changing the kind to \"{new_kind}\"."
        )));
    }
    Ok(KindChange {
        slug,
        new_kind,
        new_slug,
        confirm,
        guard,
        domain,
        body,
    })
}

/// What a change of kind does to the body: the caller's, another starter, or none.
enum NextBody {
    Sent(String),
    Starter(Option<String>),
    Kept,
}

impl NextBody {
    /// The body `call` leaves in `source`, the file of `slug`, or why it cannot have the new kind.
    fn of(call: &KindChange, slug: &str, source: &SourceDocument) -> Result<Self, ToolError> {
        let held = source.body();
        if let Some(body) = &call.body {
            require_body_fits(body, &held, "body", Refused::Call)?;
        }
        let new_slug = call.new_slug.as_deref().unwrap_or(slug);
        if let Some(issue) = flat_slug_issue(&call.new_kind, new_slug) {
            return Err(ToolError::invalid(issue));
        }
        if let Some(body) = &call.body {
            return Ok(Self::Sent(body.clone()));
        }
        let fields = NodeFields::from_frontmatter(source.document.frontmatter());
        if !looks_like_generated_starter(&held, fields.text("kind").unwrap_or_default()) {
            return Ok(Self::Kept);
        }
        let title = fields
            .text("title")
            .filter(|title| !title.is_empty())
            .unwrap_or_else(|| new_slug.rsplit('/').next().unwrap_or(new_slug));
        Ok(Self::Starter(vault_document::starter_body::starter_body(
            &call.new_kind,
            title,
        )))
    }

    /// The `bodyAction` an answer names.
    fn action(&self) -> &'static str {
        match self {
            Self::Sent(_) => "replaced_explicitly",
            Self::Starter(_) => "regenerated_starter",
            Self::Kept => "preserved",
        }
    }

    fn text(&self) -> Option<&str> {
        match self {
            Self::Sent(body) => Some(body),
            Self::Starter(body) => body.as_deref(),
            Self::Kept => None,
        }
    }

    /// What the call replaces of the file beside its kind and slug: the body, or else the `domain:`
    /// it changes or takes away.
    fn replaced(&self, domain: &NextDomain<'_>) -> Option<Replaced> {
        if !matches!(self, Self::Kept) {
            return Some(Replaced::Body);
        }
        domain
            .replaces()
            .then(|| Replaced::Keys(vec!["domain".to_string()]))
    }
}

/// The `domain:` a node holds and the one a change of kind leaves it.
struct NextDomain<'a> {
    held: Option<String>,
    next: Option<&'a str>,
}

impl<'a> NextDomain<'a> {
    fn of(call: &'a KindChange, source: &SourceDocument) -> Self {
        let keeps_domain = matches!(call.new_kind.as_str(), "capability" | "element");
        Self {
            held: source
                .document
                .frontmatter()
                .get("domain")
                .map(vault_document::frontmatter::Value::display_text),
            next: call
                .domain
                .as_ref()
                .and_then(|domain| domain.as_deref())
                .filter(|_| keeps_domain),
        }
    }

    /// The held domain, when the change takes it away or puts another in its place.
    fn lost(&self) -> Option<&str> {
        self.held
            .as_deref()
            .filter(|held| !answer_format::whitespace::trim(held).is_empty())
            .filter(|held| self.next != Some(*held))
    }

    fn replaces(&self) -> bool {
        self.lost().is_some()
    }

    /// What an answer says of a domain that is lost, in the preview too.
    fn warning(&self, new_kind: &str) -> Option<String> {
        let lost = self.lost()?;
        Some(match self.next {
            Some(next) => format!("domain: \"{lost}\" is replaced by \"{next}\"."),
            None => format!("domain: \"{lost}\" goes: a {new_kind} keeps no domain."),
        })
    }
}

#[expect(
    clippy::too_many_lines,
    reason = "kept whole until the function-size follow-up splits it"
)]
fn change_kind(permit: &Permit<'_>, call: &KindChange) -> Result<WriteDone, ToolError> {
    let slug = call.slug.as_str();
    let new_kind = &call.new_kind;
    let mut older_tickets = call.confirm.then(|| OlderTickets::look_for(permit));
    let view = VaultView::read(permit)?;
    let canonical_old = view.references().slug_of(slug)?;
    require_not_reserved(
        view.document(canonical_old.as_deref().unwrap_or(slug)),
        "rename_concept",
    )?;
    let Some(canonical_old) = canonical_old else {
        return Err(view.not_found("Source slug does not exist in vault", slug, false));
    };
    let canonical_new = call
        .new_slug
        .clone()
        .unwrap_or_else(|| canonical_old.clone());
    let source_path = permit
        .write_path(&canonical_old)
        .map_err(|error| slug_refusal(&error))?;
    let target_path = permit
        .write_path(&canonical_new)
        .map_err(|error| slug_refusal(&error))?;
    if canonical_new != canonical_old && view.root().slug_exists(&canonical_new) {
        return Err(ToolError::new(
            crate::error::ErrorCode::AlreadyExists,
            format!("Target slug already exists: \"{canonical_new}\"."),
        ));
    }
    let source = SourceDocument::read(source_path.as_confined(), &canonical_old)
        .map_err(|refusal| source_refusal(&view, &canonical_old, refusal))?;
    let next_body = NextBody::of(call, &canonical_old, &source)?;
    let next_domain = NextDomain::of(call, &source);
    let replaced = next_body.replaced(&next_domain);
    // Refused in the preview too: no guard makes it possible.
    if let Some(refusal) = replaced
        .as_ref()
        .and_then(|replaced| replaced.of_unseen_text(&canonical_old, &source))
    {
        return Err(refusal);
    }
    call.guard.check(
        permit,
        &canonical_old,
        replaced.as_ref().filter(|_| call.confirm),
        source_path.as_confined(),
        &source,
    )?;
    let fields = NodeFields::from_frontmatter(source.document.frontmatter());
    let old_kind = fields.text("kind").map(str::to_string);
    let kind_changes = old_kind.as_deref() != Some(new_kind.as_str());
    let rewrites_referrers = canonical_new != canonical_old || kind_changes;
    let plan = if rewrites_referrers {
        plan_redirect(
            view.documents(),
            &Redirect {
                from: &canonical_old,
                to: &canonical_new,
                exclude: &[],
                target_kind: kind_changes.then_some(new_kind.as_str()),
            },
        )
        .map_err(|refusal| ToolError::failed(refusal.to_string()))?
    } else {
        vault_edit::RedirectPlan::default()
    };
    let mut notes = warnings(&plan, Some(new_kind), &canonical_old);
    notes.extend(next_domain.warning(new_kind));
    let dry_run = !call.confirm;
    let uid = fields.text("uid").map(Setting::text);
    let build = |ok: bool,
                 dry: bool,
                 changed: bool,
                 notes: Vec<String>,
                 left: Option<Setting>,
                 extra: Option<Setting>| {
        let mut answer = Fields::new()
            .with_bool("ok", ok)
            .with_bool("dryRun", dry)
            .with_bool("changed", changed);
        if let Setting::Map(preview) =
            preview_fields(&PreviewState::of(dry, true, Vec::new())).into_setting()
        {
            for (key, value) in preview {
                answer = answer.with(&key, value);
            }
        }
        answer
            .with_some("uid", uid.clone())
            .with_text("oldSlug", &canonical_old)
            .with_text("newSlug", &canonical_new)
            .with_some("oldKind", old_kind.as_deref().map(Setting::text))
            .with_text("newKind", new_kind)
            .with_text("sourcePath", &path_text(&source_path))
            .with_text("targetPath", &path_text(&target_path))
            .with_text("bodyAction", next_body.action())
            .with("backlinkUpdates", backlink_updates(&plan))
            .with_texts_if_any("warnings", notes)
            .with_some("targetRevision", left)
            .with_some("notice", joined([call.guard.notice()]))
            .with_some("postWriteMaintenance", extra)
    };
    if dry_run {
        return Ok(WriteDone {
            output: output(build(false, true, false, notes, None, None))?,
            record: WriteRecord::Nothing,
        });
    }
    let mut changes = vec![KeyChange::set("kind", Setting::text(new_kind))];
    let declared = fields.text("slug");
    if declared.is_none_or(|held| answer_format::whitespace::trim(held) == canonical_old) {
        changes.push(KeyChange::set("slug", Setting::text(&canonical_new)));
    }
    let kept_links = keep_links_of_moved_note(&source.raw, &canonical_old, &canonical_new);
    let kept_links = keep_relations_of_moved_note(
        &kept_links,
        view.documents(),
        &canonical_old,
        &canonical_new,
    )
    .map_err(|refusal| entry_refusal(&canonical_old, &refusal))?;
    let mut next_text = edit_frontmatter(&kept_links, &changes).map_err(edit_refusal)?;
    next_text = edit_text(&next_text, "domain", next_domain.next)
        .map_err(|refusal| entry_refusal(&canonical_old, &refusal))?;
    if let Some(body) = next_body.text() {
        next_text = replace_body(&next_text, body).map_err(edit_refusal)?;
    }
    let left = call.guard.answered(Revision::of(next_text.as_bytes()));
    let mut entries: Vec<PlanEntry> = Vec::new();
    let written = PlanEntry::write(target_path.clone(), next_text);
    let written = if source_path == target_path {
        entered(written, &source.raw, source.modified)
    } else {
        written.expecting_absent()
    };
    entries.push(written.as_open_as(source_path.as_path()));
    let named = if canonical_new == canonical_old {
        Vec::new()
    } else {
        uids_of(&view, &canonical_old, source.document.frontmatter())
    };
    if let Some(older) = &mut older_tickets {
        older.name(named);
    }
    entries.extend(rewrite_entries(permit, &view, &plan, &[])?);
    if source_path != target_path {
        entries.push(entered(
            PlanEntry::delete(source_path.clone()),
            &source.raw,
            source.modified,
        ));
    }
    let landed = permit.apply(
        entries,
        confined_files::Reservations::Refuse(&|path, text| vault_edit::reservation_in(path, text)),
    )?;
    let following = older_tickets.map(OlderTickets::follow);
    let after = post_write_maintenance(permit.context(), std::slice::from_ref(&canonical_new));
    notes.extend(following.and_then(Following::warning));
    let share = landed.share();
    Ok(landed.done(
        build(true, false, true, notes, left, Some(after)),
        WriteRecord::Wrote {
            activity: ActivityContent {
                target: canonical_new.clone(),
                summary: format!("reclassify {canonical_old} → {new_kind}"),
                why: None,
                logged_as: Some("reclassify_concept"),
            },
            concepts: effect(&[], &[&canonical_new], &[]),
            share,
        },
    ))
}
