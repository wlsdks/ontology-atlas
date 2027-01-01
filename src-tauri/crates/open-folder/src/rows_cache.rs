//! The rows of the notes a folder held when it was last read, kept per file in the app's derived
//! index (`rows.sqlite`, behind [`RowStore`]) so a reopen takes a note's row without reading the
//! note again. Never canonical: the store hands a row back only while its file's stamp is the one
//! the row was made from, the files on disk win, and a store of other code (`producer.rs`) holds
//! nothing for this one. A row the store cannot give back exactly, one whose frontmatter
//! could not be read whole or a finding code this module does not know, is not kept; its note is read again.

use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use confined_files::FileStamp;
use indexmap::IndexMap;
use rayon::prelude::*;
use serde::{Deserialize, Serialize};
use vault_document::frontmatter::{Frontmatter, ReadEntry, Scalar, Value};
use vault_document::schema::{Currentness, review_currentness};

use crate::rows::{DocumentRow, NotMappedAreas};

/// Names the code that made the rows kept, as the store's `<producer>/<version>`.
pub const ROWS_NAMESPACE: &str = concat!("open-folder/", env!("OPEN_FOLDER_ROWS_PRODUCER"));

/// Every finding code a row can carry (`note::finding_codes`), so a kept row gets back the same
/// `&'static str`.
const FINDING_CODES: [&str; 5] = [
    "definition-missing",
    "boundary-missing",
    "uncertainty-missing",
    "epistemic-exclusion",
    "slug-outside-kind-folder",
];

/// What the store holds for one path.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Looked {
    /// The value kept; its file still has the stamp it was made from.
    Hit(String),
    /// The token [`RowStore::keep`] needs to keep a value, or empty when it would keep none.
    Miss(String),
}

/// A value to keep for the file version a lookup's token names.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct KeptValue {
    pub path: String,
    pub token: String,
    pub last_modified_ms: i64,
    pub value: String,
}

/// Every row a store holds, and when it was asked.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Kept {
    pub rows: Vec<(String, Looked)>,
    /// How often the store had been deleted by then; a read hands it back with what it keeps, so
    /// a delete during the read is not undone by it. `None` when the store cannot say: the read
    /// then keeps nothing.
    pub deletions: Option<i64>,
}

/// Where a folder's rows are kept between opens: the app's `rows.sqlite`, under [`ROWS_NAMESPACE`].
/// A store that fails answers every path as a miss and keeps nothing.
pub trait RowStore: Send + Sync {
    /// Every path the store holds a row of, each answered as [`Self::look_up`] would; a path it
    /// holds nothing of is left out. Needs no paths, so it runs while the folder is listed.
    fn kept(&self) -> Kept;
    /// One answer per path, in order; fewer answers count as misses.
    fn look_up(&self, paths: &[String]) -> Vec<Looked>;
    /// Keeps `values`; with `retain` (every note of a complete walk) it drops the rows of others.
    /// Writes nothing when the store was deleted since `deletions` ([`Kept`]) was read.
    fn keep(&self, values: Vec<KeptValue>, retain: Option<Vec<String>>, deletions: i64);
}

/// What a lookup found, by note path.
#[derive(Default)]
pub(crate) struct KeptRows {
    hits: HashMap<Arc<str>, Arc<DocumentRow>>,
    tokens: HashMap<Arc<str>, String>,
    /// Every path the store answered, kept or not.
    answered: HashSet<Arc<str>>,
    /// [`Kept::deletions`] of the lookup.
    deletions: Option<i64>,
}

impl KeptRows {
    /// What `store` holds, with each kept value parsed, in parallel. O(rows kept).
    pub fn of_store(store: &dyn RowStore) -> Self {
        let Kept {
            rows: kept,
            deletions,
        } = store.kept();
        let hits = kept
            .par_iter()
            .filter_map(|(path, looked)| {
                let Looked::Hit(value) = looked else {
                    return None;
                };
                let row = serde_json::from_str::<StoredRow>(value)
                    .ok()
                    .and_then(restored)
                    .filter(|row| *row.path == **path)?;
                Some((Arc::clone(&row.path), Arc::new(row)))
            })
            .collect();
        let mut answered = HashSet::with_capacity(kept.len());
        let mut tokens = HashMap::new();
        for (path, looked) in kept {
            let path: Arc<str> = path.into();
            if let Looked::Miss(token) = looked
                && !token.is_empty()
            {
                tokens.insert(Arc::clone(&path), token);
            }
            answered.insert(path);
        }
        Self {
            hits,
            tokens,
            answered,
            deletions,
        }
    }

    pub fn deletions(&self) -> Option<i64> {
        self.deletions
    }

    /// Asks `store` about the listed notes it held no row of, for the tokens their rows are kept
    /// with. O(notes) on a first open, O(new notes) after.
    pub fn complete(&mut self, store: &dyn RowStore, paths: &[Arc<str>]) {
        let unasked: Vec<&Arc<str>> = paths
            .iter()
            .filter(|path| !self.answered.contains(&***path))
            .collect();
        if unasked.is_empty() {
            return;
        }
        let asked: Vec<String> = unasked.iter().map(ToString::to_string).collect();
        for (path, looked) in unasked.into_iter().zip(store.look_up(&asked)) {
            match looked {
                Looked::Hit(value) => {
                    if let Some(row) = serde_json::from_str::<StoredRow>(&value)
                        .ok()
                        .and_then(restored)
                        .filter(|row| row.path == *path)
                    {
                        self.hits.insert(Arc::clone(path), Arc::new(row));
                    }
                }
                Looked::Miss(token) if !token.is_empty() => {
                    self.tokens.insert(Arc::clone(path), token);
                }
                Looked::Miss(_) => {}
            }
        }
    }

    /// The values to keep for the rows of `notes` read now, made in parallel.
    pub fn values_of(&self, notes: &[Arc<DocumentRow>]) -> Vec<KeptValue> {
        if self.tokens.is_empty() {
            return Vec::new();
        }
        notes
            .par_iter()
            .filter_map(|row| self.value_of(row))
            .collect()
    }

    pub fn is_empty(&self) -> bool {
        self.hits.is_empty()
    }

    /// The kept row of `path` when its file, stamped now, is the version the row was made from.
    pub fn row(&self, path: &str, stamp: FileStamp) -> Option<Arc<DocumentRow>> {
        let row = self.hits.get(path)?;
        (row.mtime == stamp.modified_whole_milliseconds()).then(|| Arc::clone(row))
    }

    /// The value to keep for a row read now, when the lookup gave its file a token.
    fn value_of(&self, row: &DocumentRow) -> Option<KeptValue> {
        let token = self.tokens.get(&*row.path)?;
        let value = serde_json::to_string(&stored(row)?).ok()?;
        Some(KeptValue {
            path: row.path.to_string(),
            token: token.clone(),
            last_modified_ms: row.mtime,
            value,
        })
    }
}

#[derive(Serialize, Deserialize)]
struct StoredRow {
    path: String,
    slug: String,
    title: String,
    description: Option<String>,
    tags: Vec<String>,
    /// In the order the file wrote them, which a graph compares.
    frontmatter: Vec<(String, StoredValue)>,
    definition_preview: Option<String>,
    definition_unread: Option<bool>,
    meaning_evidence_paths: Option<Vec<String>>,
    meaning_findings: Option<Vec<String>>,
    cites_read_lines: Option<bool>,
    not_mapped_areas: Option<[u64; 4]>,
    links_out: Vec<String>,
    files_named: Vec<String>,
    mtime: i64,
}

/// Whether judging a person's approval needs the note's text: only one bound to the text by a
/// digest does. The kept rows hold no verdict, so such a row is kept but never restored, and its
/// file is read again on each open; the store is still asked once.
fn review_needs_body(review: Currentness) -> bool {
    matches!(
        review,
        Currentness::Current | Currentness::ChangedSinceReview
    )
}

/// A number keeps its bits, so it comes back exactly whatever the JSON reader's float mode.
#[derive(Serialize, Deserialize)]
enum StoredValue {
    Text(String),
    Number(u64),
    Bool(bool),
    List(Vec<String>),
    Map(Vec<(String, StoredScalar)>),
}

#[derive(Serialize, Deserialize)]
enum StoredScalar {
    Text(String),
    Number(u64),
    Bool(bool),
}

fn stored(row: &DocumentRow) -> Option<StoredRow> {
    if !row.diagnostics.is_empty() || row.frontmatter_unclosed.is_some() || row.not_utf8.is_some() {
        return None;
    }
    let frontmatter = row
        .frontmatter
        .iter()
        .map(|(key, value)| (key.to_string(), stored_value(value)))
        .collect();
    Some(StoredRow {
        path: row.path.to_string(),
        slug: row.slug.to_string(),
        title: row.title.to_string(),
        description: row.description.as_deref().map(str::to_string),
        tags: row.tags.iter().map(ToString::to_string).collect(),
        frontmatter,
        definition_preview: row.definition_preview.as_deref().map(str::to_string),
        definition_unread: row.definition_unread,
        meaning_evidence_paths: row.meaning_evidence_paths.clone(),
        meaning_findings: row
            .meaning_findings
            .as_ref()
            .map(|codes| codes.iter().map(|code| (*code).to_string()).collect()),
        cites_read_lines: row.cites_read_lines,
        not_mapped_areas: row.not_mapped_areas.map(|areas| {
            [
                areas.remaining,
                areas.total,
                areas.abilities_uncovered,
                areas.abilities_total,
            ]
        }),
        links_out: row.links_out.iter().map(ToString::to_string).collect(),
        files_named: row.files_named.iter().map(ToString::to_string).collect(),
        mtime: row.mtime,
    })
}

fn stored_value(value: &Value) -> StoredValue {
    match value {
        Value::Text(text) => StoredValue::Text(text.clone()),
        Value::Number(number) => StoredValue::Number(number.to_bits()),
        Value::Bool(flag) => StoredValue::Bool(*flag),
        Value::List(items) => StoredValue::List(items.clone()),
        Value::Map(map) => StoredValue::Map(
            map.iter()
                .map(|(key, scalar)| {
                    let scalar = match scalar {
                        Scalar::Text(text) => StoredScalar::Text(text.clone()),
                        Scalar::Number(number) => StoredScalar::Number(number.to_bits()),
                        Scalar::Bool(flag) => StoredScalar::Bool(*flag),
                    };
                    (key.clone(), scalar)
                })
                .collect(),
        ),
    }
}

fn restored_value(value: StoredValue) -> Value {
    match value {
        StoredValue::Text(text) => Value::Text(text),
        StoredValue::Number(bits) => Value::Number(f64::from_bits(bits)),
        StoredValue::Bool(flag) => Value::Bool(flag),
        StoredValue::List(items) => Value::List(items),
        StoredValue::Map(entries) => Value::Map(Box::new(
            entries
                .into_iter()
                .map(|(key, scalar)| {
                    let scalar = match scalar {
                        StoredScalar::Text(text) => Scalar::Text(text),
                        StoredScalar::Number(bits) => Scalar::Number(f64::from_bits(bits)),
                        StoredScalar::Bool(flag) => Scalar::Bool(flag),
                    };
                    (key, scalar)
                })
                .collect::<IndexMap<_, _>>(),
        )),
    }
}

fn restored(row: StoredRow) -> Option<DocumentRow> {
    let meaning_findings = match row.meaning_findings {
        None => None,
        Some(codes) => Some(
            codes
                .iter()
                .map(|code| FINDING_CODES.iter().copied().find(|known| known == code))
                .collect::<Option<Vec<&'static str>>>()?,
        ),
    };
    let entries = row
        .frontmatter
        .into_iter()
        .map(|(key, value)| ReadEntry {
            key,
            first_line: 0,
            line_count: 0,
            owned_line_count: 0,
            value: Some(restored_value(value)),
        })
        .collect();
    let frontmatter = Frontmatter::from_entries(entries);
    // Without an approval bound to the text, the frontmatter alone says how the review stands.
    let review = review_currentness(&frontmatter, "");
    if review_needs_body(review) {
        return None;
    }
    Some(DocumentRow {
        slug: row.slug.into(),
        path: row.path.into(),
        title: row.title.into(),
        description: row.description.map(Into::into),
        tags: row.tags.into_iter().map(Into::into).collect(),
        frontmatter,
        diagnostics: Vec::new(),
        frontmatter_unclosed: None,
        not_utf8: None,
        definition_preview: row.definition_preview.map(Into::into),
        definition_unread: row.definition_unread,
        meaning_evidence_paths: row.meaning_evidence_paths,
        meaning_findings,
        cites_read_lines: row.cites_read_lines,
        not_mapped_areas: row.not_mapped_areas.map(
            |[remaining, total, abilities_uncovered, abilities_total]| NotMappedAreas {
                remaining,
                total,
                abilities_uncovered,
                abilities_total,
            },
        ),
        links_out: row.links_out.into_iter().map(Into::into).collect(),
        files_named: row.files_named.into_iter().map(Into::into).collect(),
        mtime: row.mtime,
        review,
    })
}
