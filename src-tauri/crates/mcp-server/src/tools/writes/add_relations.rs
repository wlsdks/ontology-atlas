//! `add_relations` (and the retired `add_relation`): draw edges between nodes that exist. An edge
//! and the reason for it are written in one change to the source node's frontmatter, so a failure
//! cannot leave a relation with no reason or a reason with no relation.
//!
//! A row's guard is compared with its source as the call found it, so an earlier row of the call never
//! makes a later one stale. Another program's edit between two rows is kept, but nobody has read it, so
//! from then on the call answers no time and no revision for that source. A `why` over another note the
//! file held needs the guard; one over a note an earlier row of the call wrote does not.
//!
//! No row adds, moves or renames a node, so the call lists the vault once. Each row reads its source anew.

use std::cell::OnceCell;

use answer_format::whitespace::trim;
use indexmap::IndexMap;
use vault_edit::{
    EditRefusal, Kept, NodeFields, RelationEdit, Setting, SourceDocument, edit_notes,
    edit_relation, edit_text, exists, notes_about, typed_containment,
};

use super::answer_fields::{Answer, Fields, failed_row, output};
use super::concept_effect::effect;
use super::object_checks::{allowed_keys, member, non_blank, plain_object};
use super::patch_document::{OpenedNode, Patched, entry_refusal, plan_text, write_patch};
use super::relation_notes::{note_to_set, replaced_note, texts_of};
use super::relation_types::{containment_notice, key_of, kind_of, relation_type};
use super::sent_setting::setting_of;
use super::size_caps::{Refused, require_why_fits};
use super::slug_refusal::slug_refusal;
use super::vault_view::{ReferenceNames, VaultView};
use super::write_aftermath::findings_on_written;
use super::write_gates::{require_graph_node, require_not_reserved};
use super::write_guard::{REVISION, SentGuard, TIME, joined, revision_of};
use crate::arguments::Arguments;
use crate::audit::{ActivityContent, ShareMeasure, WriteDone, WriteRecord};
use crate::error::ToolError;
use crate::revision::Revision;
use crate::write_checkpoint::Permit;

const BATCH_ROWS_MAX: usize = 50;
const ROW_KEYS: [&str; 6] = ["from", "to", "type", "why", REVISION, TIME];

/// One source node as the call has known it, from the first row that names it.
struct KnownSource {
    found: SourceDocument,
    /// The text the call last read or left, while nobody else changed the file in between.
    ours: Option<Revision>,
    /// Whether a row's guard matched the file as the call found it, and whether one compared bytes.
    proven: bool,
    proven_by_bytes: bool,
    changed: bool,
    modified_ms: Option<f64>,
}

/// The tokens a guarded answer gives for a file: the time it has and the revision of its text.
#[derive(Default)]
struct Tokens {
    mtime: Option<f64>,
    revision: Option<Revision>,
}

impl KnownSource {
    fn first_seen(source: &SourceDocument) -> Self {
        Self {
            found: source.clone(),
            ours: Some(revision_of(source)),
            proven: false,
            proven_by_bytes: false,
            changed: false,
            modified_ms: source.modified_ms(),
        }
    }

    /// A later row read `source`: any text but the one the call left is another program's.
    fn read_again(&mut self, source: &SourceDocument) {
        self.ours = self.ours.filter(|ours| *ours == revision_of(source));
        self.modified_ms = source.modified_ms();
    }

    fn matched(&mut self, guard: &SentGuard) {
        self.proven |= guard.is_sent();
        self.proven_by_bytes |= guard.compares_bytes();
    }

    fn left_by(&mut self, patched: &Patched) {
        self.changed |= patched.changed;
        self.modified_ms = patched.modified_ms;
        self.ours = self.ours.map(|_| patched.revision);
    }

    /// What the call may answer of the file now: nothing once it holds text the caller never read.
    fn tokens(&self) -> Tokens {
        match self.ours {
            Some(ours) if self.proven => Tokens {
                mtime: self.modified_ms,
                revision: self.proven_by_bytes.then_some(ours),
            },
            _ => Tokens::default(),
        }
    }

    /// The tokens of the row that sent `guard`.
    fn tokens_of(&self, guard: &SentGuard) -> Tokens {
        let known = self.tokens();
        Tokens {
            mtime: known.mtime.filter(|_| guard.is_sent()),
            revision: known.revision.filter(|_| guard.compares_bytes()),
        }
    }
}

/// The sources the rows of one call have named, by slug, in the order they were first named.
#[derive(Default)]
struct KnownSources(IndexMap<String, KnownSource>);

impl KnownSources {
    fn read(&mut self, slug: &str, source: &SourceDocument) -> &mut KnownSource {
        let known = self
            .0
            .entry(slug.to_string())
            .or_insert_with(|| KnownSource::first_seen(source));
        known.read_again(source);
        known
    }
}

/// The vault as the first row that needed it found it.
struct KnownVault<'a, 'p> {
    permit: &'p Permit<'p>,
    view: &'a OnceCell<VaultView<'p>>,
    references: OnceCell<ReferenceNames<'a>>,
}

impl<'a, 'p> KnownVault<'a, 'p> {
    fn new(permit: &'p Permit<'p>, view: &'a OnceCell<VaultView<'p>>) -> Self {
        Self {
            permit,
            view,
            references: OnceCell::new(),
        }
    }

    /// A read that failed refuses its own row, and the next row reads again.
    fn read(&self) -> Result<(&'a VaultView<'p>, &ReferenceNames<'a>), ToolError> {
        let view = match self.view.get() {
            Some(view) => view,
            None => {
                let read = VaultView::read(self.permit)?;
                self.view.get_or_init(|| read)
            }
        };
        Ok((view, self.references.get_or_init(|| view.references())))
    }
}

pub struct RelationRow {
    pub row: Setting,
    pub from: String,
    pub to: String,
    pub changed: bool,
    pub why: Option<String>,
}

fn revision_text(revision: Revision) -> Setting {
    Setting::text(revision.to_string())
}

#[expect(
    clippy::too_many_lines,
    reason = "kept whole until the function-size follow-up splits it"
)]
/// `batch_row` names the row of a batch (`relations[2]`); the retired `add_relation` has none.
fn add_relation(
    vault: &KnownVault<'_, '_>,
    sources: &mut KnownSources,
    members: &[(String, Setting)],
    batch_row: Option<&str>,
) -> Result<RelationRow, ToolError> {
    let permit = vault.permit;
    let from = non_blank(member(members, "from"), "from")?;
    let to = non_blank(member(members, "to"), "to")?;
    let requested = relation_type(member(members, "type"), "type")
        .or_else(|refusal| non_blank(member(members, "type"), "type").and(Err(refusal)))?;
    let at = batch_row.map_or_else(String::new, |row| format!("{row}."));
    let guard = SentGuard::of_row(members, &at)?;
    let refused_whole = if batch_row.is_some() {
        Refused::Row
    } else {
        Refused::Call
    };
    require_why_fits(member(members, "why"), &format!("{at}why"), refused_whole)?;
    let (view, references) = vault.read()?;
    let canonical_from = references.slug_of(from)?;
    let canonical_to = references.slug_of(to)?;
    let from_kind = kind_of(view, Some(canonical_from.as_deref().unwrap_or(from)));
    let to_kind = kind_of(view, Some(canonical_to.as_deref().unwrap_or(to)));
    let typed = (requested == "contains")
        .then(|| typed_containment(from_kind.as_deref(), to_kind.as_deref()))
        .flatten();
    let relation = typed.unwrap_or(requested);
    let key = key_of(relation);
    let notice = containment_notice(
        requested,
        relation,
        from_kind.as_deref(),
        to_kind.as_deref(),
    );
    require_not_reserved(
        view.document(canonical_from.as_deref().unwrap_or(from)),
        "add_relations",
    )?;
    let Some(canonical_from) = canonical_from else {
        return Err(view.not_found("Source slug does not exist in vault", from, true));
    };
    let Some(canonical_to) = canonical_to else {
        return Err(view.not_found("Target slug does not exist in vault", to, true));
    };
    // A file no write tool may change is refused for that first, so the agent is not told to
    // give it a `kind:`.
    permit
        .write_path(&canonical_from)
        .map_err(|error| slug_refusal(&error))?;
    require_graph_node(view.document(&canonical_from), &canonical_from, "Source")?;
    require_graph_node(view.document(&canonical_to), &canonical_to, "Target")?;
    let opened = OpenedNode::open(permit, view, &canonical_from)?;
    let known = sources.read(&canonical_from, &opened.source);
    match batch_row {
        Some(row) if guard.is_stale(permit, opened.file(), &known.found) => {
            return Err(guard.stale_row(row, &canonical_from));
        }
        Some(_) => {}
        None => guard.check(permit, &canonical_from, None, opened.file(), &known.found)?,
    }
    known.matched(&guard);
    let fields = NodeFields::from_frontmatter(opened.source.document.frontmatter());
    let found = known.tokens_of(&guard);
    let unchanged = |notice: Option<&String>| {
        Fields::new()
            .with_bool("ok", true)
            .with_bool("alreadyExists", true)
            .with_bool("changed", false)
            .with_text("from", &canonical_from)
            .with_text("to", &canonical_to)
            .with_text("type", relation)
            .with_number("mtime", found.mtime)
            .with_some("revision", found.revision.map(revision_text))
            .with_some("notice", joined([notice.cloned(), guard.notice()]))
            .into_setting()
    };
    let why = member(members, "why")
        .and_then(Setting::as_text)
        .map(trim)
        .filter(|why| !why.is_empty())
        .map(str::to_string);

    let raw = &opened.source.raw;
    let refused = |refusal: EditRefusal| entry_refusal(&canonical_from, &refusal);
    let mut removed_note = None;
    let (text, wrote_notice) = if key == "domain" {
        if exists(&fields, "domain", &canonical_to, references) {
            return Ok(RelationRow {
                row: unchanged(None),
                from: canonical_from,
                to: canonical_to,
                changed: false,
                why,
            });
        }
        if let Some(existing) = fields.text("domain").filter(|text| !trim(text).is_empty()) {
            return Err(ToolError::failed(format!(
                "Source slug already has domain \"{existing}\". Use patch_concept to change it explicitly."
            )));
        }
        (
            edit_text(raw, "domain", Some(&canonical_to)).map_err(refused)?,
            None,
        )
    } else {
        let already = exists(&fields, key, &canonical_to, references)
            || (typed.is_some() && exists(&fields, "contains", &canonical_to, references));
        if already {
            return Ok(RelationRow {
                row: unchanged(notice.as_ref()),
                from: canonical_from,
                to: canonical_to,
                changed: false,
                why,
            });
        }
        if relation == "depends_on" && why.is_none() {
            return Err(ToolError::invalid(
                "why is required and must be nonblank for a new depends_on relation. Explain the stable semantic dependency after explicit human approval.",
            ));
        }
        let edit = RelationEdit {
            remove: None,
            add: Some(&canonical_to),
        };
        let mut text = edit_relation(raw, key, &edit, references).map_err(refused)?;
        if let Some(why) = &why {
            let held = notes_about(&opened.source.document, &canonical_to, references);
            if let Some(replaced) = replaced_note(&held, &canonical_to, why) {
                let before = notes_about(&known.found.document, &canonical_to, references);
                // A note an earlier row of this call wrote is the caller's own, while nobody else
                // has changed the file since the call read it.
                let is_the_calls = known.ours.is_some() && texts_of(&before) != texts_of(&held);
                let refusal = match batch_row {
                    _ if is_the_calls => None,
                    Some(row) if guard.is_sent() && known.ours.is_none() => {
                        Some(guard.stale_row(row, &canonical_from))
                    }
                    Some(row) => guard.missing_row(row, &canonical_from, &replaced),
                    None => guard.missing(&canonical_from, Some(&replaced), &opened.source),
                };
                if let Some(refusal) = refusal {
                    return Err(refusal);
                }
            }
            let place = note_to_set(&held, &canonical_to);
            let name = place.map_or(canonical_to.as_str(), |note| note.name.as_str());
            removed_note = place
                .filter(|note| note.text != *why)
                .and_then(|note| texts_of(std::slice::from_ref(note)));
            text = edit_notes(&text, &|_: &str| Kept::Same, Some((name, why)))
                .map_err(refused)?
                .text;
        }
        (text, notice)
    };
    let (patched, _) = write_patch(permit, plan_text(view, &canonical_from, opened, &text)?)?;
    known.left_by(&patched);
    let left = known.tokens_of(&guard);
    let findings = if batch_row.is_some() {
        Vec::new()
    } else {
        findings_on_written(permit.context(), std::slice::from_ref(&canonical_from))
    };
    let row = Fields::new()
        .with_bool("ok", true)
        .with_bool("changed", true)
        .with_text("from", &canonical_from)
        .with_text("to", &canonical_to)
        .with_text("type", relation)
        .with_some("removedRationale", removed_note.map(Setting::Text))
        .with_number("mtime", left.mtime)
        .with_some("revision", left.revision.map(revision_text))
        .with_some("notice", joined([wrote_notice, guard.notice()]))
        .with_texts_if_any("findings", findings)
        .into_setting();
    Ok(RelationRow {
        row,
        from: canonical_from,
        to: canonical_to,
        changed: true,
        why,
    })
}

fn failed_relation(
    members: Option<&[(String, Setting)]>,
    label: &str,
    error: ToolError,
) -> Setting {
    let text = |key: &str| {
        members
            .and_then(|members| member(members, key))
            .and_then(Setting::as_text)
            .unwrap_or_default()
            .to_string()
    };
    let fields = Fields::new()
        .with_bool("ok", false)
        .with_text("from", &text("from"))
        .with_text("to", &text("to"))
        .with_text("type", &text("type"));
    failed_row(fields, &error.naming_row(label))
}

#[expect(
    clippy::too_many_lines,
    reason = "kept whole until the function-size follow-up splits it"
)]
pub fn call(permit: &Permit<'_>, arguments: &Arguments) -> Result<WriteDone, ToolError> {
    let Some(raw_rows) = arguments
        .elements("relations")
        .filter(|_| arguments.get("relations").is_some())
    else {
        return Err(ToolError::invalid(
            "relations must be an array of relation specs",
        ));
    };
    if raw_rows.is_empty() {
        return Ok(WriteDone {
            output: output(Fields::new().with("relations", Setting::List(Vec::new())))?,
            record: WriteRecord::Nothing,
        });
    }
    if raw_rows.len() > BATCH_ROWS_MAX {
        return Err(ToolError::invalid(format!(
            "Too many relations: {}. Max {BATCH_ROWS_MAX} per call — split into multiple add_relations batches.",
            raw_rows.len()
        )));
    }
    // Every row is read before the first is written, so a row that cannot be read refuses the
    // call while nothing is on disk.
    let rows: Vec<Setting> = raw_rows
        .iter()
        .map(|raw| setting_of(raw))
        .collect::<Result<_, _>>()?;
    let context = permit.context();
    let view = OnceCell::new();
    let vault = KnownVault::new(permit, &view);
    let mut sources = KnownSources::default();
    let mut results: Vec<Setting> = Vec::new();
    let mut done: Vec<Option<RelationRow>> = Vec::new();
    for (index, parsed) in rows.iter().enumerate() {
        let label = format!("relations[{index}]");
        let outcome = plain_object(parsed, &label).and_then(|members| {
            allowed_keys(members, &label, &ROW_KEYS)?;
            add_relation(&vault, &mut sources, members, Some(&label))
        });
        match outcome {
            Ok(row) => {
                results.push(row.row.clone());
                done.push(Some(row));
            }
            Err(error) => {
                let members = match parsed {
                    Setting::Map(members) => Some(members.as_slice()),
                    _ => None,
                };
                results.push(failed_relation(members, &label, error));
                done.push(None);
            }
        }
    }
    let wrote: Vec<&RelationRow> = done.iter().flatten().collect();
    let ok_rows = wrote.len();
    // A row's own tokens go stale when a later row writes the same source, so the batch also returns
    // those each guarded source has after the last row.
    let mut mtimes: Vec<(String, Setting)> = Vec::new();
    let mut revisions: Vec<(String, Setting)> = Vec::new();
    for (slug, source) in sources.0.iter().filter(|(_, source)| source.changed) {
        let Tokens { mtime, revision } = source.tokens();
        mtimes.extend(mtime.map(|at| (slug.clone(), Setting::Number(at))));
        revisions.extend(revision.map(|now| (slug.clone(), revision_text(now))));
    }
    let mut touched: Vec<String> = Vec::new();
    for row in wrote.iter().filter(|row| row.changed) {
        if !touched.contains(&row.from) {
            touched.push(row.from.clone());
        }
    }
    let findings = findings_on_written(context, &touched);
    let answer = Fields::new()
        .with("relations", Setting::List(results))
        .with_some(
            "mtimes",
            (!mtimes.is_empty()).then_some(Setting::Map(mtimes)),
        )
        .with_some(
            "revisions",
            (!revisions.is_empty()).then_some(Setting::Map(revisions)),
        )
        .with_texts_if_any("findings", findings);
    let out = output(answer)?;
    if ok_rows == 0 {
        return Ok(WriteDone {
            output: out,
            record: WriteRecord::Nothing,
        });
    }
    let mut reasons: Vec<String> = Vec::new();
    for why in wrote.iter().filter_map(|row| row.why.clone()) {
        if !reasons.contains(&why) {
            reasons.push(why);
        }
    }
    let changed_from: Vec<&str> = wrote
        .iter()
        .filter(|row| row.changed)
        .map(|row| row.from.as_str())
        .collect();
    Ok(WriteDone {
        output: out,
        record: WriteRecord::Wrote {
            activity: ActivityContent {
                target: "(batch)".to_string(),
                summary: format!("add_relations {ok_rows} rows written"),
                why: (!reasons.is_empty()).then(|| reasons.join(" · ")),
                logged_as: None,
            },
            concepts: effect(&[], &changed_from, &[]),
            share: ShareMeasure::Unchanged,
        },
    })
}

/// The retired `add_relation`: one row, answered as the row.
pub fn call_one(permit: &Permit<'_>, arguments: &Arguments) -> Result<WriteDone, ToolError> {
    let mut members: Vec<(String, Setting)> = Vec::new();
    for key in arguments.keys() {
        if let Some(raw) = arguments.get(key) {
            members.push((key.to_string(), setting_of(raw)?));
        }
    }
    let view = OnceCell::new();
    let vault = KnownVault::new(permit, &view);
    let row = add_relation(&vault, &mut KnownSources::default(), &members, None)?;
    let relation_type = member(&members, "type")
        .and_then(Setting::as_text)
        .unwrap_or_default();
    Ok(WriteDone {
        output: crate::answer::ToolOutput::json(&Answer(&row.row))?,
        record: WriteRecord::Wrote {
            activity: ActivityContent {
                target: row.from.clone(),
                summary: format!("{} --{relation_type}--> {}", row.from, row.to),
                why: member(&members, "why")
                    .and_then(Setting::as_text)
                    .map(str::to_string),
                logged_as: None,
            },
            concepts: if row.changed {
                effect(&[], &[&row.from], &[])
            } else {
                effect(&[], &[], &[])
            },
            share: ShareMeasure::Unchanged,
        },
    })
}
