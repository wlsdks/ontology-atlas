//! `add_concepts` (and the retired `add_concept`): create nodes. Each row is its own write, so one
//! failing row is reported as `ok: false` and the rest still land; use one call per row for an
//! all-or-nothing add.

use std::collections::BTreeSet;

use answer_format::whitespace::trim;
use confined_files::PlanEntry;
use vault_document::schema::flat_slug_issue;
use vault_edit::{
    CREATABLE_KINDS, NewNode, NodeFields, NodeUids, Setting, check_node_identity, new_file,
    new_node_fields,
};

use super::answer_fields::{Answer, Fields, failed_row, output};
use super::concept_effect::effect;
use super::expected_mtime::modified_ms;
use super::node_identity::{SessionUids, created_by, identity_refusal};
use super::object_checks::{
    allowed_keys, member, non_blank, one_of, optional_non_blank, optional_text_list, plain_object,
};
use super::sent_setting::setting_of;
use super::size_caps::{Refused, require_body_fits, require_title_fits};
use super::slug_refusal::slug_refusal;
use super::vault_view::VaultView;
use super::write_aftermath::{
    MeasuredCoverage, coverage_change, findings_on_written, share_counts, source_state,
};
use super::write_gates::refuse_recheck_mark;
use crate::arguments::Arguments;
use crate::audit::{ActivityContent, ShareMeasure, WriteDone, WriteRecord};
use crate::error::{NameClashDetails, ToolError};
use crate::revision::Revision;
use crate::write_checkpoint::{Landed, Permit};

const BATCH_ROWS_MAX: usize = 50;
const GRAPH_REF_ARRAY_MAX_ITEMS: usize = 500;
const ROW_KEYS: [&str; 10] = [
    "slug",
    "kind",
    "title",
    "domain",
    "domains",
    "capabilities",
    "elements",
    "path",
    "body",
    "labels",
];

/// `display_<locale>` for each label worth keeping, in the order sent.
fn locale_labels(labels: Option<&Setting>) -> Vec<(String, String)> {
    let Some(Setting::Map(members)) = labels else {
        return Vec::new();
    };
    members
        .iter()
        .filter(|(locale, _)| {
            locale.len() == 2 && locale.bytes().all(|byte| byte.is_ascii_lowercase())
        })
        .filter_map(|(locale, value)| {
            let text = trim(value.as_text()?);
            (!text.is_empty()).then(|| (format!("display_{locale}"), text.to_string()))
        })
        .collect()
}

fn locale_codes_of_vault(view: &VaultView<'_>) -> BTreeSet<String> {
    let mut codes = BTreeSet::new();
    for document in view.documents() {
        for (key, _) in document.frontmatter() {
            let name = key.as_str();
            if let Some(code) = name.strip_prefix("display_")
                && code.len() == 2
                && code.bytes().all(|byte| byte.is_ascii_lowercase())
            {
                codes.insert(code.to_string());
            }
        }
    }
    codes
}

fn normalized_title(title: &str) -> String {
    trim(title)
        .to_lowercase()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

/// A node whose title a new one is compared with.
struct KnownTitle {
    slug: String,
    held_title: String,
    kind: String,
}

impl KnownTitle {
    fn of(document: &vault_document::LoadedDocument) -> Self {
        let frontmatter = document.frontmatter();
        Self {
            slug: document.slug().to_string(),
            held_title: frontmatter
                .truthy("title")
                .or_else(|| frontmatter.truthy("name"))
                .map_or_else(
                    || document.slug().to_string(),
                    vault_document::frontmatter::Value::display_text,
                ),
            kind: frontmatter.text("kind").unwrap_or("unknown").to_string(),
        }
    }
}

fn known_titles(view: &VaultView<'_>) -> Vec<KnownTitle> {
    view.documents().iter().map(KnownTitle::of).collect()
}

/// Advisory: exact match after lowercasing and collapsing whitespace, since fuzzy matching flags
/// different concepts (auth-login vs auth-logout). It never blocks.
fn duplicate_title_warning(known: &[KnownTitle], title: &str, slug: &str) -> Option<String> {
    let wanted = normalized_title(title);
    if wanted.is_empty() {
        return None;
    }
    known
        .iter()
        .find(|other| other.slug != slug && normalized_title(&other.held_title) == wanted)
        .map(|other| {
            format!(
                "a node titled \"{title}\" already exists at \"{}\" (kind: {}): if this is the same concept, patch_concept on \"{}\" instead of adding a duplicate.",
                other.slug, other.kind, other.slug
            )
        })
}

struct Row<'a> {
    members: &'a [(String, Setting)],
    /// What a refusal of the row leaves unwritten.
    refused: Refused,
}

impl Row<'_> {
    fn get(&self, key: &str) -> Option<&Setting> {
        member(self.members, key)
    }
}

/// Everything one row writes, once its fields are known to be well formed.
fn new_node_of(row: &Row<'_>, created_by: String) -> Result<NewNode, ToolError> {
    let slug = non_blank(row.get("slug"), "slug")?.to_string();
    non_blank(row.get("kind"), "kind")?;
    let title = non_blank(row.get("title"), "title")?.to_string();
    require_title_fits(row.get("title"), "title", row.refused)?;
    let domain = optional_non_blank(row.get("domain"), "domain")?.map(str::to_string);
    let domains = optional_text_list(row.get("domains"), "domains", GRAPH_REF_ARRAY_MAX_ITEMS)?;
    let capabilities = optional_text_list(
        row.get("capabilities"),
        "capabilities",
        GRAPH_REF_ARRAY_MAX_ITEMS,
    )?;
    let elements = optional_text_list(row.get("elements"), "elements", GRAPH_REF_ARRAY_MAX_ITEMS)?;
    let path = optional_non_blank(row.get("path"), "path")?.map(str::to_string);
    if row.get("body").is_some_and(|body| body.as_text().is_none()) {
        return Err(ToolError::invalid("body must be a string."));
    }
    if let Some(body) = row.get("body").and_then(Setting::as_text) {
        require_body_fits(body, "", "body", row.refused)?;
    }
    let kind = one_of(row.get("kind"), "kind", &CREATABLE_KINDS)?.to_string();
    if domains.is_some() && kind != "project" {
        return Err(ToolError::invalid(format!(
            "domains lists a project's domains; a {kind} names its one parent domain in `domain`."
        )));
    }
    Ok(NewNode {
        slug,
        kind,
        title,
        domain,
        domains,
        capabilities,
        elements,
        path,
        display_names: locale_labels(row.get("labels")),
        created_by,
    })
}

fn expected_field_warnings(kind: &str, fields: &NodeFields) -> Vec<String> {
    let expected: &[&str] = match kind {
        "capability" | "element" => &["domain"],
        _ => &[],
    };
    expected
        .iter()
        .filter(|key| match fields.get(key) {
            None => true,
            Some(Setting::Text(text)) => trim(text).is_empty(),
            Some(_) => false,
        })
        .map(|key| format!("expected field \"{key}\" missing for kind \"{kind}\""))
        .collect()
}

fn partial_locale_warning(
    vault_locales: &BTreeSet<String>,
    used: &[(String, String)],
) -> Option<String> {
    let own: BTreeSet<String> = used
        .iter()
        .filter_map(|(key, _)| key.strip_prefix("display_").map(str::to_string))
        .collect();
    let all: BTreeSet<&String> = vault_locales.iter().chain(own.iter()).collect();
    let missing: Vec<&&String> = all.iter().filter(|code| !own.contains(**code)).collect();
    if all.len() < 2 || missing.is_empty() {
        return None;
    }
    let names: Vec<String> = missing.iter().map(|code| format!("\"{code}\"")).collect();
    let listed: Vec<&str> = all.iter().map(|code| code.as_str()).collect();
    Some(format!(
        "labels has no {}, which other nodes in this vault use; add it (labels: {{ {} }}) so those readers see a native name",
        names.join(", "),
        listed.join(", ")
    ))
}

/// What one written row reports.
struct WrittenRow {
    slug: String,
    title: String,
    kind: String,
    row: Setting,
}

/// The titles a row is compared with: the vault as it is when a single node is added; for a batch,
/// the vault before the batch plus the rows that landed.
enum TitlePool<'a> {
    Vault,
    Batch(&'a [KnownTitle]),
}

fn add_one<'p>(
    permit: &'p Permit<'p>,
    row: &Row<'_>,
    vault_locales: &BTreeSet<String>,
    pool: &TitlePool<'_>,
) -> Result<(WrittenRow, Landed<'p>), ToolError> {
    let context = permit.context();
    let node = new_node_of(row, created_by(context))?;
    let body = row.get("body").and_then(Setting::as_text);
    let uid = SessionUids.mint();
    let fields = new_node_fields(&node, &uid)
        .ok_or_else(|| ToolError::failed(format!("Unknown kind: {}.", node.kind)))?;
    let view = VaultView::read(permit)?;
    let duplicate = match pool {
        TitlePool::Vault => duplicate_title_warning(&known_titles(&view), &node.title, &node.slug),
        TitlePool::Batch(_) => None,
    };
    let writable = permit
        .write_path(&node.slug)
        .map_err(|error| slug_refusal(&error))?;
    if writable.as_confined().exists() {
        return Err(ToolError::name_taken(
            format!(
                "Doc already exists at \"{}\". To change it, read it with get_concepts(body:\"full\") and send that revision to patch_concept as expected_revision. To rename, use rename_concept(oldSlug, newSlug). Never delete-then-add: that loses backlinks.",
                node.slug
            ),
            NameClashDetails {
                subject: "Doc already exists",
                slug: node.slug,
                recovery_tools: vec!["patch_concept", "rename_concept"],
                avoid_tools: vec!["delete_concept"],
                ..NameClashDetails::default()
            },
        ));
    }
    if let Some(issue) = flat_slug_issue(&node.kind, &node.slug) {
        return Err(ToolError::invalid(issue));
    }
    check_node_identity(view.documents(), &node.slug, &fields)
        .map_err(|refusal| identity_refusal(&refusal))?;
    let default_body =
        vault_document::starter_body::starter_body(&node.kind, &node.title).unwrap_or_default();
    let text = new_file(fields.entries(), body.unwrap_or(&default_body));
    let revision = Revision::of(text.as_bytes());
    let file = writable.as_confined().clone();
    let landed = permit.apply(
        vec![PlanEntry::write(writable, text).expecting_absent()],
        confined_files::Reservations::Refuse(&|path, text| vault_edit::reservation_in(path, text)),
    )?;
    let mut warnings = expected_field_warnings(&node.kind, &fields);
    warnings.extend(duplicate);
    if let Some(warning) = partial_locale_warning(vault_locales, &node.display_names) {
        warnings.push(warning);
    }
    if let TitlePool::Batch(known) = pool {
        warnings.extend(duplicate_title_warning(known, &node.title, &node.slug));
    }
    let findings = match pool {
        TitlePool::Batch(_) => Vec::new(),
        TitlePool::Vault => findings_on_written(context, std::slice::from_ref(&node.slug)),
    };
    let row = Fields::new()
        .with_bool("ok", true)
        .with_text("slug", &node.slug)
        .with_bool("changed", true)
        .with_number("mtime", modified_ms(&file))
        .with_text("revision", &revision.to_string())
        .with_texts_if_any("warnings", warnings)
        .with_texts_if_any("findings", findings)
        .into_setting();
    let written = WrittenRow {
        slug: node.slug,
        title: node.title,
        kind: node.kind,
        row,
    };
    Ok((written, landed))
}

fn duplicate_in_batch(index: usize, slug: &str, first: usize) -> ToolError {
    let first_seen = format!("concepts[{first}]");
    ToolError::name_repeated(
        format!("concepts[{index}] duplicate slug in input batch; first seen at {first_seen}"),
        NameClashDetails {
            row_name: Some(format!("concepts[{index}]")),
            subject: "Duplicate slug in input batch",
            slug: slug.to_string(),
            first_seen_at: Some(first_seen),
            ..NameClashDetails::default()
        },
    )
}

fn batch_row<'p>(
    permit: &'p Permit<'p>,
    raw: &Setting,
    index: usize,
    seen: &mut Vec<(String, usize)>,
    vault_locales: &BTreeSet<String>,
    known: &[KnownTitle],
) -> Result<(WrittenRow, Landed<'p>), (String, ToolError)> {
    let label = format!("concepts[{index}]");
    let mut slug = String::new();
    let mut attempt = || -> Result<(WrittenRow, Landed<'p>), ToolError> {
        let members = plain_object(raw, &label)?;
        slug = member(members, "slug")
            .and_then(Setting::as_text)
            .unwrap_or_default()
            .to_string();
        refuse_recheck_mark(members, &label)?;
        allowed_keys(members, &label, &ROW_KEYS)?;
        if let Some((_, first)) = seen
            .iter()
            .find(|(held, _)| !slug.is_empty() && *held == slug)
        {
            return Err(duplicate_in_batch(index, &slug, *first));
        }
        if !slug.is_empty() {
            seen.push((slug.clone(), index));
        }
        add_one(
            permit,
            &Row {
                members,
                refused: Refused::Row,
            },
            vault_locales,
            &TitlePool::Batch(known),
        )
    };
    let result = attempt();
    result.map_err(|error| (slug.clone(), error))
}

fn locales_of_labels(row: &Setting) -> Vec<String> {
    let Setting::Map(members) = row else {
        return Vec::new();
    };
    locale_labels(member(members, "labels"))
        .into_iter()
        .filter_map(|(key, _)| key.strip_prefix("display_").map(str::to_string))
        .collect()
}

pub fn call(permit: &Permit<'_>, arguments: &Arguments) -> Result<WriteDone, ToolError> {
    let Some(raw_rows) = arguments
        .elements("concepts")
        .filter(|_| arguments.get("concepts").is_some())
    else {
        return Err(ToolError::invalid(
            "concepts must be an array of concept specs",
        ));
    };
    if raw_rows.is_empty() {
        return nothing_written(output(
            Fields::new().with("concepts", Setting::List(Vec::new())),
        )?);
    }
    if raw_rows.len() > BATCH_ROWS_MAX {
        return Err(ToolError::invalid(format!(
            "Too many concepts: {}. Max {BATCH_ROWS_MAX} per call — split into multiple add_concepts batches.",
            raw_rows.len()
        )));
    }
    let context = permit.context();
    let rows: Vec<Setting> = raw_rows
        .iter()
        .map(|raw| setting_of(raw))
        .collect::<Result<_, _>>()?;
    let before_view = VaultView::read(permit)?;
    let before = MeasuredCoverage::of(
        context,
        before_view.documents(),
        &MeasuredCoverage::default(),
    );
    let mut known = known_titles(&before_view);
    let mut vault_locales = locale_codes_of_vault(&before_view);
    vault_locales.extend(rows.iter().flat_map(locales_of_labels));
    drop(before_view);
    let mut seen: Vec<(String, usize)> = Vec::new();
    let mut results: Vec<Setting> = Vec::new();
    let mut written: Vec<String> = Vec::new();
    let mut last_landed: Option<Landed<'_>> = None;
    for (index, raw) in rows.iter().enumerate() {
        match batch_row(permit, raw, index, &mut seen, &vault_locales, &known) {
            Ok((row, landed)) => {
                known.push(KnownTitle {
                    slug: row.slug.clone(),
                    held_title: row.title.clone(),
                    kind: row.kind.clone(),
                });
                written.push(row.slug);
                results.push(row.row);
                last_landed = Some(landed);
            }
            Err((slug, error)) => {
                let fields = Fields::new()
                    .with_text("slug", &slug)
                    .with_bool("ok", false);
                results.push(failed_row(fields, &error));
            }
        }
    }
    let findings = findings_on_written(context, &written);
    let Some(landed) = last_landed else {
        let answer = Fields::new()
            .with("concepts", Setting::List(results))
            .with_texts_if_any("findings", findings);
        return nothing_written(output(answer)?);
    };
    let after = landed.coverage(&before);
    let answer = Fields::new()
        .with("concepts", Setting::List(results))
        .with_texts_if_any("findings", findings)
        .with_some(
            "coverage",
            coverage_change(before.coverage.as_ref(), after.as_ref()),
        );
    let counts = share_counts(after.as_ref(), source_state(context));
    let summary = format!("add_concepts {} rows written", written.len());
    let target = match written.as_slice() {
        [only] => only.clone(),
        _ => "(batch)".to_string(),
    };
    let added: Vec<&str> = written.iter().map(String::as_str).collect();
    Ok(landed.done(
        answer,
        WriteRecord::Wrote {
            activity: ActivityContent {
                target,
                summary,
                why: None,
                logged_as: None,
            },
            concepts: effect(&added, &[], &[]),
            share: ShareMeasure::Measure(Box::new(move || counts)),
        },
    ))
}

#[expect(
    clippy::unnecessary_wraps,
    reason = "its signature matches the functions it stands beside, which can fail"
)]
fn nothing_written(output: crate::answer::ToolOutput) -> Result<WriteDone, ToolError> {
    Ok(WriteDone {
        output,
        record: WriteRecord::Nothing,
    })
}

/// The retired `add_concept`: one row, answered as the row.
pub fn call_one(permit: &Permit<'_>, arguments: &Arguments) -> Result<WriteDone, ToolError> {
    let mut members: Vec<(String, Setting)> = Vec::new();
    for key in arguments.keys() {
        if let Some(raw) = arguments.get(key) {
            members.push((key.to_string(), setting_of(raw)?));
        }
    }
    let view = VaultView::read(permit)?;
    let vault_locales = locale_codes_of_vault(&view);
    drop(view);
    let (written, landed) = add_one(
        permit,
        &Row {
            members: &members,
            refused: Refused::Call,
        },
        &vault_locales,
        &TitlePool::Vault,
    )?;
    let kind = member(&members, "kind")
        .and_then(Setting::as_text)
        .unwrap_or_default();
    let share = landed.share();
    Ok(landed.done_as(
        &Answer(&written.row),
        WriteRecord::Wrote {
            activity: ActivityContent {
                target: written.slug.clone(),
                summary: format!("add_concept {kind}:{}", written.slug),
                why: None,
                logged_as: None,
            },
            concepts: effect(&[&written.slug], &[], &[]),
            share,
        },
    ))
}
