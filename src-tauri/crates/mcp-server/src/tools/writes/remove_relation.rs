//! `remove_relation`: take one edge away, or, with `replaceWith`, turn it into another and keep
//! its reason. Without `confirm: true` it only says what it would do.

use answer_format::whitespace::trim;
use vault_edit::{
    EditRefusal, HeldNote, Kept, NameResolver, NodeFields, PatchedFrontmatter, RelationEdit,
    Setting, SourceDocument, edit_notes, edit_relation, edit_text, exists, notes_about,
    typed_containment,
};

use super::answer_fields::{Fields, output};
use super::concept_effect::effect;
use super::object_checks::{allowed_keys, member, non_blank, plain_object};
use super::patch_document::{OpenedNode, entry_refusal, plan_text, write_patch};
use super::relation_notes::{comments_notice, note_to_set, texts_of};
use super::relation_types::{
    containment_notice, key_of, kind_of, relation_type, stored_containment_type,
};
use super::sent_setting::Sent;
use super::size_caps::{Refused, require_why_fits};
use super::vault_view::{ReferenceNames, VaultView};
use super::write_aftermath::post_write_maintenance;
use super::write_gates::{PreviewState, require_not_reserved};
use super::write_guard::{NODE, Replaced, SentGuard, joined, revision_of};
use crate::arguments::Arguments;
use crate::audit::{ActivityContent, ShareMeasure, WriteDone, WriteRecord};
use crate::error::ToolError;
use crate::tools::argument_checks::{optional_boolean, required_non_blank_text};
use crate::write_checkpoint::{Permit, UnaskedVault};

/// The notes of `text` edited, where `text` is `raw` with its relation lists edited. Each comment that
/// goes is given back with the line it is on in `raw`, the file that was read.
fn notes_edited_last(
    raw: &str,
    text: &str,
    edit: impl Fn(&str) -> Result<PatchedFrontmatter, EditRefusal>,
) -> Result<PatchedFrontmatter, EditRefusal> {
    let text = edit(text)?.text;
    let taken = edit(raw)?.taken;
    Ok(PatchedFrontmatter { text, taken })
}

fn preview_fields(state: PreviewState) -> Fields {
    Fields::new()
        .with_bool("previewReady", state.preview_ready)
        .with_bool("canConfirm", state.can_confirm)
        .with_bool("wouldChange", state.would_change)
        .with("blockedReasons", Setting::texts(state.blocked_reasons))
}

fn record(
    from: &str,
    summary: String,
    why: Option<String>,
    changed: bool,
    logged_as: Option<&'static str>,
) -> WriteRecord {
    WriteRecord::Wrote {
        activity: ActivityContent {
            target: from.to_string(),
            summary,
            why,
            logged_as,
        },
        concepts: if changed {
            effect(&[], &[from], &[])
        } else {
            effect(&[], &[], &[])
        },
        share: ShareMeasure::Unchanged,
    }
}

#[expect(
    clippy::too_many_lines,
    reason = "kept whole until the function-size follow-up splits it"
)]
pub fn call(permit: &Permit<'_>, arguments: &Arguments) -> Result<WriteDone, ToolError> {
    let replace_with = arguments
        .read::<Sent>("replaceWith")?
        .map(|Sent(sent)| sent);
    if let Some(replacement) = replace_with {
        return replace_relation(permit, arguments, &replacement);
    }
    let from = required_non_blank_text(arguments, "from")?;
    let to = required_non_blank_text(arguments, "to")?;
    let requested_text = required_non_blank_text(arguments, "type")?;
    let confirm = optional_boolean(arguments, "confirm")?.unwrap_or(false);
    let guard = SentGuard::of(arguments, NODE)?;
    let requested = relation_type(Some(&Setting::text(&requested_text)), "type")?;
    let view = VaultView::read(permit)?;
    let references = view.references();
    let canonical_from = references.slug_of(&from)?;
    let canonical_to = references.slug_of(&to)?;
    require_not_reserved(
        view.document(canonical_from.as_deref().unwrap_or(&from)),
        "remove_relation",
    )?;
    let Some(canonical_from) = canonical_from else {
        return Err(view.not_found("Source slug does not exist in vault", &from, false));
    };
    let Some(canonical_to) = canonical_to else {
        return Err(view.not_found("Target slug does not exist in vault", &to, false));
    };
    let opened = OpenedNode::open(permit, &view, &canonical_from)?;
    guard.check(permit, &canonical_from, None, opened.file(), &opened.source)?;
    let fields = NodeFields::from_frontmatter(opened.source.document.frontmatter());
    let to_kind = kind_of(&view, Some(&canonical_to));
    let relation = stored_containment_type(
        &fields,
        requested,
        to_kind.as_deref(),
        &canonical_to,
        &references,
    );
    let key = key_of(&relation);
    let notice = containment_notice(
        requested,
        &relation,
        fields.text("kind"),
        to_kind.as_deref(),
    );
    let present = exists(&fields, key, &canonical_to, &references);
    let gone = notes_about(&opened.source.document, &canonical_to, &references);
    let rationale = texts_of(&gone);
    let raw = &opened.source.raw;
    let edited = || -> Result<PatchedFrontmatter, EditRefusal> {
        let keep = |name: &str| {
            if gone.iter().any(|note| note.name == name) {
                Kept::Gone
            } else {
                Kept::Same
            }
        };
        let text = if key == "domain" {
            edit_text(raw, "domain", None)
        } else {
            let edit = RelationEdit {
                remove: Some(&canonical_to),
                add: None,
            };
            edit_relation(raw, key, &edit, &references)
        }?;
        notes_edited_last(raw, &text, |text| edit_notes(text, &keep, None))
    };
    let edited = present.then(edited);
    let taken = match &edited {
        Some(Ok(edited)) => edited.taken.as_slice(),
        _ => &[],
    };
    let comments = comments_notice(&canonical_from, taken)?;
    let dry_run = !confirm;
    let state = PreviewState::of(
        dry_run,
        present,
        if present || confirm {
            Vec::new()
        } else {
            vec!["relation does not exist; confirmation would be a no-op".to_string()]
        },
    );
    let summary = format!("remove {canonical_from} --{requested_text}--> {canonical_to}");
    let summary_of = |changed| record(&canonical_from, summary.clone(), None, changed, None);
    let build = |ok: bool,
                 dry: bool,
                 changed: bool,
                 state: PreviewState,
                 left: Option<Setting>,
                 after: Option<Setting>| {
        preview_fields(state)
            .with_bool("exists", present)
            .with_some(
                "alreadyAbsent",
                (!present && !dry).then_some(Setting::Bool(true)),
            )
            .with_text("from", &canonical_from)
            .with_text("to", &canonical_to)
            .with_text("type", &relation)
            .with_text("key", key)
            .with_some("revision", left)
            .with_some(
                "notice",
                joined([notice.clone(), guard.notice(), comments.clone()]),
            )
            .with_some("removedRationale", rationale.as_deref().map(Setting::text))
            .with_some("postWriteMaintenance", after)
            .prefixed(ok, dry, changed)
    };
    let Some(edited) = edited.filter(|_| confirm) else {
        // A confirmed removal of an edge that is not there has what it asked for.
        let left = guard
            .answered(revision_of(&opened.source))
            .filter(|_| confirm);
        let answer = build(present || confirm, dry_run, false, state, left, None);
        return Ok(WriteDone {
            output: output(answer)?,
            record: if dry_run {
                WriteRecord::Nothing
            } else {
                summary_of(false)
            },
        });
    };
    let text = edited
        .map_err(|refusal| entry_refusal(&canonical_from, &refusal))?
        .text;
    let (patched, _) = write_patch(permit, plan_text(&view, &canonical_from, opened, &text)?)?;
    let after = post_write_maintenance(permit.context(), std::slice::from_ref(&canonical_from));
    let answer = build(
        true,
        false,
        true,
        PreviewState::of(false, false, Vec::new()),
        guard.answered(patched.revision),
        Some(after),
    );
    Ok(WriteDone {
        output: output(answer)?,
        record: summary_of(true),
    })
}

/// What a call with `replaceWith` asks for, each argument checked.
struct Replacement {
    from: String,
    old_to: String,
    old_type_text: String,
    old_requested: &'static str,
    new_to: String,
    new_type_text: String,
    new_requested: &'static str,
    /// The reason sent with the new edge.
    why: Option<String>,
    confirm: bool,
    guard: SentGuard,
}

fn read_replacement(
    arguments: &Arguments,
    replacement: &Setting,
) -> Result<Replacement, ToolError> {
    let members = plain_object(replacement, "replaceWith")?;
    allowed_keys(members, "replaceWith", &["to", "type", "why"])?;
    let from = required_non_blank_text(arguments, "from")?;
    let old_to = required_non_blank_text(arguments, "to")?;
    let old_type_text = required_non_blank_text(arguments, "type")?;
    let new_to = non_blank(member(members, "to"), "replaceWith.to")?.to_string();
    let new_type_text = non_blank(member(members, "type"), "replaceWith.type")?.to_string();
    if member(members, "why").is_some_and(|why| why.as_text().is_none()) {
        return Err(ToolError::invalid("replaceWith.why must be a string."));
    }
    require_why_fits(member(members, "why"), "replaceWith.why", Refused::Call)?;
    let confirm = optional_boolean(arguments, "confirm")?.unwrap_or(false);
    let guard = SentGuard::of(arguments, NODE)?;
    let old_requested = relation_type(Some(&Setting::text(&old_type_text)), "type")?;
    let new_requested = relation_type(member(members, "type"), "replaceWith.type")?;
    let why = member(members, "why")
        .and_then(Setting::as_text)
        .map(trim)
        .filter(|why| !why.is_empty())
        .map(str::to_string);
    Ok(Replacement {
        from,
        old_to,
        old_type_text,
        old_requested,
        new_to,
        new_type_text,
        new_requested,
        why,
        confirm,
        guard,
    })
}

/// The edge that goes and the one that comes, as the source node holds them, and the notes about
/// both nodes.
#[expect(
    clippy::struct_excessive_bools,
    reason = "each flag is an independent fact the answer reports, not a state of one machine"
)]
struct Edges {
    old: String,
    new: String,
    old_type: String,
    new_type: String,
    /// Whether the edge stays with one node and changes its type or its reason alone.
    same_node: bool,
    /// Whether the new edge is in the list it belongs to already.
    new_exists: bool,
    old_exists: bool,
    /// A `domain:` the new edge would put another in the place of.
    loses_domain: bool,
    old_notes: Vec<HeldNote>,
    /// The note the new reason takes the place of.
    place: Option<HeldNote>,
    /// The reason the new edge gets: the one sent, else the one the old edge has.
    why: Option<String>,
    /// The notes that are in no line afterwards.
    gone_notes: Vec<HeldNote>,
    notice: Option<String>,
}

impl Edges {
    fn of(
        view: &VaultView<'_>,
        references: &ReferenceNames<'_>,
        call: &Replacement,
        source: &SourceDocument,
        (old, new): (String, String),
    ) -> Self {
        let document = &source.document;
        let fields = NodeFields::from_frontmatter(document.frontmatter());
        let from_kind = fields.text("kind");
        let new_kind = kind_of(view, Some(&new));
        let old_kind = kind_of(view, Some(&old));
        let old_type = stored_containment_type(
            &fields,
            call.old_requested,
            old_kind.as_deref(),
            &old,
            references,
        );
        let new_type = (call.new_requested == "contains")
            .then(|| typed_containment(from_kind, new_kind.as_deref()))
            .flatten()
            .unwrap_or(call.new_requested)
            .to_string();
        let notice = containment_notice(
            call.new_requested,
            &new_type,
            from_kind,
            new_kind.as_deref(),
        );
        let (old_key, new_key) = (key_of(&old_type), key_of(&new_type));
        let same_node = old == new;
        let old_notes = notes_about(document, &old, references);
        let why = call.why.clone().or_else(|| texts_of(&old_notes));
        let place = if same_node {
            note_to_set(&old_notes, &new).cloned()
        } else {
            note_to_set(&notes_about(document, &new, references), &new).cloned()
        };
        let gone_notes: Vec<HeldNote> = old_notes
            .iter()
            .filter(|_| call.why.is_some() && !same_node)
            .chain(&place)
            .filter(|note| {
                !note.text.is_empty() && why.as_ref().is_some_and(|why| note.text != *why)
            })
            .cloned()
            .collect();
        let new_exists = exists(&fields, new_key, &new, references);
        let loses_domain = new_key == "domain"
            && old_key != "domain"
            && !new_exists
            && fields
                .text("domain")
                .is_some_and(|held| !trim(held).is_empty());
        Self {
            old_exists: exists(&fields, old_key, &old, references),
            old,
            new,
            old_type,
            new_type,
            same_node,
            new_exists,
            loses_domain,
            old_notes,
            place,
            why,
            gone_notes,
            notice,
        }
    }

    /// The text the call puts another in the place of, beside the edge it names.
    fn replaced(&self) -> Option<Replaced> {
        match self.gone_notes.first() {
            Some(note) => Some(Replaced::Note(note.name.clone())),
            None => self
                .loses_domain
                .then(|| Replaced::Keys(vec!["domain".to_string()])),
        }
    }

    /// `raw` with the old edge and its reason gone and the new ones in their place.
    fn written(
        &self,
        raw: &str,
        sent_why: Option<&str>,
        resolver: &dyn NameResolver,
    ) -> Result<PatchedFrontmatter, EditRefusal> {
        let (old_key, new_key) = (key_of(&self.old_type), key_of(&self.new_type));
        let new = Some(self.new.as_str());
        let mut text = raw.to_string();
        if !(self.same_node && old_key == new_key) {
            let removing = RelationEdit {
                remove: Some(&self.old),
                add: new.filter(|_| old_key == new_key && !self.new_exists),
            };
            let adding = RelationEdit {
                remove: None,
                add: new.filter(|_| !self.new_exists),
            };
            text = match old_key {
                "domain" => edit_text(&text, "domain", new.filter(|_| new_key == "domain"))?,
                _ => edit_relation(&text, old_key, &removing, resolver)?,
            };
            text = match new_key {
                _ if old_key == new_key || self.new_exists => text,
                "domain" => edit_text(&text, "domain", new)?,
                _ => edit_relation(&text, new_key, &adding, resolver)?,
            };
        }
        notes_edited_last(raw, &text, |text| self.with_notes_moved(text, sent_why))
    }

    /// `raw` with the reason of the old edge gone or moved to the new one, or the one sent in its place.
    fn with_notes_moved(
        &self,
        raw: &str,
        sent_why: Option<&str>,
    ) -> Result<PatchedFrontmatter, EditRefusal> {
        let name = self
            .place
            .as_ref()
            .map_or(self.new.as_str(), |note| note.name.as_str());
        let holds = |notes: &[HeldNote], held: &str| notes.iter().any(|note| note.name == held);
        // Without a new reason the note of the old edge moves to the new one, with every line it has.
        let keep = |held: &str| {
            if !self.same_node && holds(&self.old_notes, held) {
                match sent_why {
                    Some(_) => Kept::Gone,
                    None => Kept::As(name.to_string()),
                }
            } else if sent_why.is_none() && holds(&self.gone_notes, held) {
                Kept::Gone
            } else {
                Kept::Same
            }
        };
        edit_notes(raw, &keep, sent_why.map(|why| (name, why)))
    }
}

/// The refusal of a replacement that puts another note or domain in the place of one and sent no
/// guard, made before anyone is asked. `None` for a call that is refused for another reason after the
/// question.
pub fn missing_guard(vault: &UnaskedVault<'_>, arguments: &Arguments) -> Option<ToolError> {
    let Sent(replacement) = arguments.read::<Sent>("replaceWith").ok()??;
    let call = read_replacement(arguments, &replacement)
        .ok()
        .filter(|call| call.confirm)?;
    let view = VaultView::before_asking(vault)?;
    let references = view.references();
    let resolved = |name: &str| references.slug_of(name).ok().flatten();
    let from = resolved(&call.from)?;
    let ends = (resolved(&call.old_to)?, resolved(&call.new_to)?);
    let source = vault.source(&from)?;
    let edges = Edges::of(&view, &references, &call, &source, ends);
    call.guard
        .missing(&from, edges.replaced().as_ref(), &source)
        .filter(|_| edges.old_exists)
}

fn relation_row(to: &str, relation: &str) -> Setting {
    Fields::new()
        .with_text("to", to)
        .with_text("type", relation)
        .with_text("key", key_of(relation))
        .into_setting()
}

fn replace_relation(
    permit: &Permit<'_>,
    arguments: &Arguments,
    replacement: &Setting,
) -> Result<WriteDone, ToolError> {
    let call = read_replacement(arguments, replacement)?;
    let guard = call.guard;
    let view = VaultView::read(permit)?;
    let references = view.references();
    let canonical_from = references.slug_of(&call.from)?;
    let canonical_old = references.slug_of(&call.old_to)?;
    let canonical_new = references.slug_of(&call.new_to)?;
    require_not_reserved(
        view.document(canonical_from.as_deref().unwrap_or(&call.from)),
        "remove_relation",
    )?;
    let missing = |subject, name: &str| Err(view.not_found(subject, name, false));
    let Some(canonical_from) = canonical_from else {
        return missing("Source slug does not exist in vault", &call.from);
    };
    let Some(canonical_old) = canonical_old else {
        return missing("Old target slug does not exist in vault", &call.old_to);
    };
    let Some(canonical_new) = canonical_new else {
        return missing("New target slug does not exist in vault", &call.new_to);
    };
    let opened = OpenedNode::open(permit, &view, &canonical_from)?;
    guard.check(permit, &canonical_from, None, opened.file(), &opened.source)?;
    let edges = Edges::of(
        &view,
        &references,
        &call,
        &opened.source,
        (canonical_old, canonical_new),
    );
    let Edges {
        old,
        new,
        old_type,
        new_type,
        ..
    } = &edges;
    if !edges.old_exists {
        return Err(ToolError::new(
            crate::error::ErrorCode::NotFound,
            format!("Relation does not exist: {canonical_from} --{old_type}--> {old}."),
        ));
    }
    if call.confirm
        && let Some(refusal) =
            guard.missing(&canonical_from, edges.replaced().as_ref(), &opened.source)
    {
        return Err(refusal);
    }
    if new_type == "depends_on" && edges.why.is_none() {
        return Err(ToolError::invalid(format!(
            "why is required and must be nonblank when converting a relation to depends_on ({canonical_from} --{old_type}--> {old} carries no relation note to inherit). One sentence: why does the source depend on the target?"
        )));
    }
    let edited = edges.written(&opened.source.raw, call.why.as_deref(), &references);
    let taken = edited.as_ref().map_or(&[][..], |edited| &edited.taken);
    let comments = comments_notice(&canonical_from, taken)?;
    let build =
        |ok: bool, dry: bool, changed: bool, left: Option<Setting>, after: Option<Setting>| {
            preview_fields(PreviewState::of(dry, true, Vec::new()))
                .with_text("from", &canonical_from)
                .with("oldRelation", relation_row(old, old_type))
                .with("newRelation", relation_row(new, new_type))
                .with_some("revision", left)
                .with_some(
                    "notice",
                    joined([edges.notice.clone(), guard.notice(), comments.clone()]),
                )
                .with_some(
                    "removedRationale",
                    texts_of(&edges.gone_notes).map(Setting::Text),
                )
                .with_some("postWriteMaintenance", after)
                .prefixed(ok, dry, changed)
        };
    if !call.confirm {
        return Ok(WriteDone {
            output: output(build(false, true, false, None, None))?,
            record: WriteRecord::Nothing,
        });
    }
    let text = edited
        .map_err(|refusal| entry_refusal(&canonical_from, &refusal))?
        .text;
    let (patched, _) = write_patch(permit, plan_text(&view, &canonical_from, opened, &text)?)?;
    let left = guard.answered(patched.revision);
    let after = post_write_maintenance(permit.context(), std::slice::from_ref(&canonical_from));
    Ok(WriteDone {
        output: output(build(true, false, patched.changed, left, Some(after)))?,
        record: record(
            &canonical_from,
            format!(
                "replace {canonical_from} --{}--> {old} with --{}--> {new}",
                call.old_type_text, call.new_type_text
            ),
            call.why,
            patched.changed,
            Some("replace_relation"),
        ),
    })
}

trait Prefixed {
    fn prefixed(self, ok: bool, dry_run: bool, changed: bool) -> Fields;
}

impl Prefixed for Fields {
    /// The three fields every answer of this tool opens with, ahead of the rest.
    fn prefixed(self, ok: bool, dry_run: bool, changed: bool) -> Fields {
        let Setting::Map(rest) = self.into_setting() else {
            return Self::new();
        };
        let mut head = Self::new()
            .with_bool("ok", ok)
            .with_bool("dryRun", dry_run)
            .with_bool("changed", changed);
        for (key, value) in rest {
            head = head.with(&key, value);
        }
        head
    }
}
