//! The recorded folders as the crate is handed them. The files under `recorded/` hold each input
//! beside what the app's TypeScript answers for it (`scripts/folder-views/write-recorded-lists.mjs`).
#![allow(dead_code, reason = "each test program uses its own part")]
#![expect(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    clippy::indexing_slicing,
    clippy::panic,
    reason = "a test reads its own recorded files, and fails by panicking"
)]

use std::borrow::Cow;
use std::cmp::Ordering;
use std::fs::File;
use std::path::Path;
use std::sync::OnceLock;

use flate2::read::GzDecoder;
use folder_views::{
    Concept, ConceptGraph, ConceptKind, Document, NameOrder, Relation, RelationKind, SourceRow,
    SourceState, TreeEntry, TreeEntryKind,
};
use icu_collator::options::CollatorOptions;
use icu_collator::{CollatorBorrowed, CollatorPreferences};
use icu_locale_core::locale;
use serde::Deserialize;
use serde::de::DeserializeOwned;
use serde_json::Value;
use vault_document::frontmatter::Frontmatter;

pub const FOLDERS: [&str; 6] = [
    "docs-ontology",
    "storefront-en",
    "storefront-ko",
    "starter-vault-ko",
    "generated-90",
    "generated-2000",
];
pub const LANGUAGES: [&str; 4] = ["ko", "en", "ja", "zh"];

pub fn recorded<T: DeserializeOwned>(name: &str) -> T {
    let file = Path::new(env!("CARGO_MANIFEST_DIR")).join(format!("tests/recorded/{name}.json.gz"));
    let file = File::open(&file).expect("the recorded folder is there");
    serde_json::from_reader(std::io::BufReader::new(GzDecoder::new(file)))
        .expect("the recorded folder has the shape it was written in")
}

/// One language's order from ICU's own tables.
macro_rules! language {
    ($module:ident, $locale:expr) => {
        pub mod $module {
            use super::*;

            fn collator() -> &'static CollatorBorrowed<'static> {
                static COLLATOR: OnceLock<CollatorBorrowed<'static>> = OnceLock::new();
                COLLATOR.get_or_init(|| {
                    let preferences = CollatorPreferences::from(&$locale);
                    CollatorBorrowed::try_new(preferences, CollatorOptions::default())
                        .expect("tables of every language")
                })
            }

            pub fn compare(left: &str, right: &str) -> Ordering {
                collator().compare(left, right)
            }

            pub fn sort_key(name: &str) -> Vec<u8> {
                let mut key = Vec::new();
                let Ok(()) = collator().write_sort_key_to(name, &mut key);
                key
            }

            pub fn javascript_compare(left: &str, right: &str) -> Ordering {
                compare(&by_radical(left), &by_radical(right))
            }

            pub fn javascript_sort_key(name: &str) -> Vec<u8> {
                sort_key(&by_radical(name))
            }
        }
    };
}
language!(korean, locale!("ko"));
language!(english, locale!("en"));
language!(japanese, locale!("ja"));
language!(chinese, locale!("zh"));

/// JavaScript engines carry root tables that order Chinese characters by radical, ICU4X ones that
/// order them by code point. They part at the one character of the recorded names that Unicode
/// added outside the main block; a neighbour of its radical inside the block stands in for it.
fn by_radical(name: &str) -> Cow<'_, str> {
    if name.contains('\u{20bb7}') {
        Cow::Owned(name.replace('\u{20bb7}', "\u{5400}"))
    } else {
        Cow::Borrowed(name)
    }
}

/// The order a JavaScript engine gives.
pub fn name_order(language: &str) -> NameOrder {
    match language {
        "ko" => NameOrder::new(korean::javascript_compare, korean::javascript_sort_key),
        "en" => NameOrder::new(english::javascript_compare, english::javascript_sort_key),
        "ja" => NameOrder::new(japanese::javascript_compare, japanese::javascript_sort_key),
        // Chinese orders every character by its reading, so the two agree.
        _ => NameOrder::new(chinese::compare, chinese::sort_key),
    }
}

/// The order ICU4X's own tables give.
pub fn icu_order(language: &str) -> NameOrder {
    match language {
        "ko" => NameOrder::new(korean::compare, korean::sort_key),
        "en" => NameOrder::new(english::compare, english::sort_key),
        "ja" => NameOrder::new(japanese::compare, japanese::sort_key),
        _ => NameOrder::new(chinese::compare, chinese::sort_key),
    }
}

/// A concept: `id`, `kind`, its projects, and the name shown in each of [`LANGUAGES`].
#[derive(Debug, Clone, Deserialize)]
pub struct HeldConcept(
    pub String,
    pub String,
    pub Vec<String>,
    pub String,
    pub String,
    pub String,
    pub String,
);

impl HeldConcept {
    pub fn name(&self, language: &str) -> &str {
        match language {
            "ko" => &self.3,
            "en" => &self.4,
            "ja" => &self.5,
            _ => &self.6,
        }
    }

    pub fn row(&self, language: &str) -> Concept<'_, String> {
        Concept {
            id: &self.0,
            kind: ConceptKind::of(&self.1),
            name: self.name(language),
            projects: &self.2,
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
pub struct HeldRelation(pub String, pub String, pub String);

impl HeldRelation {
    pub fn row(&self) -> Relation<'_> {
        Relation {
            from: &self.0,
            to: &self.1,
            kind: RelationKind::of(&self.2).expect("a relation the folder can state"),
        }
    }
}

/// A note: slug, path, title, summary, tags, links out, modification time, frontmatter text.
#[derive(Debug, Clone, Deserialize)]
pub struct HeldDocument(
    pub String,
    pub String,
    pub String,
    pub String,
    pub Vec<String>,
    pub Vec<String>,
    pub i64,
    pub String,
);

impl HeldDocument {
    pub fn frontmatter(&self) -> Frontmatter {
        vault_document::Document::from_text(&format!("{}\n", self.7)).into_frontmatter()
    }

    pub fn row<'a>(&'a self, frontmatter: &'a Frontmatter) -> Document<'a, String> {
        Document {
            slug: &self.0,
            path: &self.1,
            title: &self.2,
            summary: &self.3,
            tags: &self.4,
            links_out: &self.5,
            frontmatter,
        }
    }
}

/// A folder's entry: whether it is a folder, its path, its name without a display name, and the
/// position of its note or -1.
#[derive(Debug, Clone, Deserialize)]
pub struct HeldEntry(pub u8, pub String, pub String, pub i64);

#[derive(Debug, Clone, Deserialize)]
pub struct HeldFolderList(pub String, pub Vec<HeldEntry>);

/// A wiki page: slug, title, `compiled_at`, how many sources it cites, its check's codes.
#[derive(Debug, Clone, Deserialize)]
pub struct HeldWikiPage(
    pub String,
    pub String,
    pub Option<String>,
    pub usize,
    pub Vec<String>,
);

/// A source: path, extension, state, whether it waits, its page's day or -1.
#[derive(Debug, Clone, Deserialize)]
pub struct HeldSource(pub String, pub String, pub String, pub u8, pub i64);

impl HeldSource {
    pub fn row(&self) -> SourceRow<'_> {
        SourceRow {
            path: &self.0,
            format: &self.1,
            state: match self.2.as_str() {
                "compiled" => SourceState::Compiled,
                "partial" => SourceState::Partial,
                "stale" => SourceState::Stale,
                "checking" => SourceState::Checking,
                "unreadable" => SourceState::Unreadable,
                "not-compiled" => SourceState::NotCompiled,
                state => panic!("no such state: {state}"),
            },
            is_waiting: self.3 == 1,
            compiled_day: u32::try_from(self.4).ok(),
        }
    }
}

#[derive(Debug, Deserialize)]
pub struct HeldGraph {
    pub concepts: Vec<HeldConcept>,
    pub relations: Vec<HeldRelation>,
}

impl HeldGraph {
    pub fn graph(&self, language: &str) -> ConceptGraph {
        ConceptGraph::new(
            self.concepts.iter().map(|concept| concept.row(language)),
            self.relations.iter().map(HeldRelation::row),
        )
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HeldFolder {
    #[serde(flatten)]
    pub graph: HeldGraph,
    pub documents: Vec<HeldDocument>,
    pub folders: Vec<HeldFolderList>,
    pub now: i64,
    pub wiki: Vec<HeldWikiPage>,
    /// Slug, whether a source moved on, whether no hash was recorded.
    pub wiki_links: Vec<(String, bool, bool)>,
    pub wiki_findings: Vec<(String, Vec<String>)>,
    pub sources: Vec<HeldSource>,
}

/// The name a row of the tree shows: the note's own for the language, else its title.
pub fn shown_name<'a>(
    frontmatter: Option<&'a Frontmatter>,
    language: &str,
    title: &'a str,
) -> &'a str {
    frontmatter
        .and_then(|frontmatter| frontmatter.text(&format!("display_{language}")))
        .map(str::trim)
        .filter(|name| !name.is_empty())
        .unwrap_or(title)
}

impl HeldFolder {
    pub fn frontmatters(&self) -> Vec<Frontmatter> {
        self.documents
            .iter()
            .map(HeldDocument::frontmatter)
            .collect()
    }

    pub fn tree<'a>(
        &'a self,
        frontmatters: &'a [Frontmatter],
        language: &str,
    ) -> Vec<(&'a str, Vec<TreeEntry<'a>>)> {
        let row = |entry: &'a HeldEntry| {
            let note = usize::try_from(entry.3).ok();
            TreeEntry {
                path: &entry.1,
                name: shown_name(note.map(|at| &frontmatters[at]), language, &entry.2),
                kind: if entry.0 == 1 {
                    TreeEntryKind::Folder
                } else {
                    TreeEntryKind::Note {
                        modified_ms: note.map_or(0, |at| self.documents[at].6),
                    }
                },
            }
        };
        self.folders
            .iter()
            .map(|folder| (folder.0.as_str(), folder.1.iter().map(row).collect()))
            .collect()
    }
}

/// Draws that are the same on every run (SplitMix64).
pub struct Draws(pub u64);

impl Draws {
    pub fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut mixed = self.0;
        mixed = (mixed ^ (mixed >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        mixed = (mixed ^ (mixed >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        mixed ^ (mixed >> 31)
    }

    pub fn below(&mut self, limit: usize) -> usize {
        usize::try_from(self.next() % limit.max(1) as u64).expect("below a usize")
    }

    pub fn one_in(&mut self, times: usize) -> bool {
        self.below(times) == 0
    }

    pub fn pick<'a, T>(&mut self, items: &'a [T]) -> &'a T {
        &items[self.below(items.len())]
    }
}

/// The place and both values where two answers first differ.
pub fn first_difference(ours: &Value, theirs: &Value) -> Option<String> {
    match (ours, theirs) {
        (Value::Array(left), Value::Array(right)) => {
            let within = left
                .iter()
                .zip(right)
                .enumerate()
                .find_map(|(at, (left, right))| {
                    first_difference(left, right).map(|found| format!("[{at}]{found}"))
                });
            within.or_else(|| {
                (left.len() != right.len())
                    .then(|| format!(": {} items, recorded {}", left.len(), right.len()))
            })
        }
        (Value::Object(left), Value::Object(right)) if left.len() == right.len() => {
            left.iter().find_map(|(key, value)| {
                let other = right.get(key).unwrap_or(&Value::Null);
                first_difference(value, other).map(|found| format!(".{key}{found}"))
            })
        }
        _ => (ours != theirs).then(|| format!(": {ours}, recorded {theirs}")),
    }
}

#[track_caller]
pub fn assert_recorded(what: &str, ours: &Value, theirs: &Value) {
    if let Some(difference) = first_difference(ours, theirs) {
        panic!("{what}{difference}");
    }
}
