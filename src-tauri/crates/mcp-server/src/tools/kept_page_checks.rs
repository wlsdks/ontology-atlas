//! Each wiki page's own check (`check_page`), kept by the session page by page, so a
//! `validate_wiki` over a folder nobody touched reads and judges no page again, and one edited page
//! is the only one judged.
//!
//! A page's check is a function of its text, the raw sources the vault keeps and the vault's
//! concepts. A kept check answers again only when all three are as they were: the page's document
//! is the very read the document cache still hands out (its file's stamp has not moved since), and
//! the sources and every concept's slug, kind and alias compare equal. Otherwise every page is
//! judged again. A failed read is never kept. The folder's half (`judge_folder`) is not kept: it
//! runs over the kept facts on every call.

use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, PoisonError};

use vault_document::LoadedDocument;
use wiki_pages::{ConceptEntry, PageCheck};

/// One concept as a page's check reads it, owned so the next call can compare it.
#[derive(PartialEq, Eq)]
struct KeptConcept {
    slug: String,
    kind: Option<String>,
    alias: Option<String>,
}

impl KeptConcept {
    fn of(entry: &ConceptEntry<'_>) -> Self {
        Self {
            slug: entry.slug.to_string(),
            kind: entry.kind.map(str::to_string),
            alias: entry.alias.map(str::to_string),
        }
    }

    fn is(&self, entry: &ConceptEntry<'_>) -> bool {
        self.slug == entry.slug
            && self.kind.as_deref() == entry.kind
            && self.alias.as_deref() == entry.alias
    }
}

#[derive(Default)]
struct KeptPages {
    known_sources: HashSet<String>,
    concepts: Vec<KeptConcept>,
    /// By the page's slug: the read its check was made from, and the check.
    pages: HashMap<String, (LoadedDocument, Arc<PageCheck>)>,
}

impl KeptPages {
    /// Whether checks made against these were made against `known_sources` and `concepts`.
    fn asked_alike(&self, known_sources: &HashSet<String>, concepts: &[ConceptEntry<'_>]) -> bool {
        self.known_sources == *known_sources
            && self.concepts.len() == concepts.len()
            && self
                .concepts
                .iter()
                .zip(concepts)
                .all(|(kept, entry)| kept.is(entry))
    }
}

/// The last checks of one session's wiki pages.
#[derive(Default)]
pub struct KeptPageChecks {
    kept: Mutex<KeptPages>,
    /// Pages judged, not reused, since the session began.
    judged: AtomicUsize,
}

impl KeptPageChecks {
    /// The check of each of `pages`, in their order: the kept one when it was made from the very
    /// read the page is now and asked alike, else the one `judge` returns, kept for the next call.
    /// Pages left out of `pages` are forgotten. The first failure is returned and nothing is kept.
    pub fn checks<E>(
        &self,
        pages: &[&LoadedDocument],
        known_sources: &HashSet<String>,
        concepts: &[ConceptEntry<'_>],
        mut judge: impl FnMut(&LoadedDocument) -> Result<PageCheck, E>,
    ) -> Result<Vec<Arc<PageCheck>>, E> {
        // Taken out, not held: another call meanwhile finds nothing kept and judges for itself.
        let mut kept =
            std::mem::take(&mut *self.kept.lock().unwrap_or_else(PoisonError::into_inner));
        if !kept.asked_alike(known_sources, concepts) {
            kept = KeptPages {
                known_sources: known_sources.clone(),
                concepts: concepts.iter().map(KeptConcept::of).collect(),
                pages: HashMap::new(),
            };
        }
        let mut now: HashMap<String, (LoadedDocument, Arc<PageCheck>)> =
            HashMap::with_capacity(pages.len());
        let mut checks = Vec::with_capacity(pages.len());
        for page in pages {
            let reused = kept
                .pages
                .remove(page.slug())
                .filter(|(read, _)| read.is_same_read(page));
            let check = match reused {
                Some((_, check)) => check,
                None => {
                    self.judged.fetch_add(1, Ordering::Relaxed);
                    Arc::new(judge(page)?)
                }
            };
            now.insert(
                page.slug().to_string(),
                ((*page).clone(), Arc::clone(&check)),
            );
            checks.push(check);
        }
        kept.pages = now;
        *self.kept.lock().unwrap_or_else(PoisonError::into_inner) = kept;
        Ok(checks)
    }

    /// How many pages were judged rather than reused.
    pub fn judged(&self) -> usize {
        self.judged.load(Ordering::Relaxed)
    }
}
