//! Each wiki page's own check (`check_page`), kept by the session page by page, so a
//! `validate_wiki` over a folder nobody touched reads and judges no page again, and one edited page
//! is the only one judged.
//!
//! A page's check is a function of its text, the raw sources the vault keeps and the vault's
//! concepts. A kept check answers again only when all three are as they were: the page's document
//! is the very read the document cache still hands out (its file's stamp has not moved since), and
//! the sources and every concept's slug, kind and alias compare equal. When the sources or the
//! concepts differ, every page is judged again; a page whose read changed is judged alone. A check is kept only when the text it judged is the very bytes of that read: a
//! file rewritten between the two reads, inside the clock's grain, could otherwise leave a check
//! of other text kept against a read that still matches. The folder's judgement is a function of the pages' checks alone, so it is kept too
//! while every check is and the pages are the same; any other call judges the folder again. A
//! failed read is never kept.

use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, PoisonError};

use vault_document::LoadedDocument;
use wiki_pages::{ConceptEntry, PageCheck};

/// One page judged by a caller.
pub struct PageJudgement {
    pub check: PageCheck,
    /// Whether the text judged is the very bytes the page's document was read from.
    pub from_the_read: bool,
}

/// One concept as a page's check reads it, owned so the next call can compare it.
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

struct KeptPages<F> {
    known_sources: Option<HashSet<String>>,
    concepts: Vec<KeptConcept>,
    /// By the page's slug: the read its check was made from, and the check. The reads are the
    /// document cache's own, never copies that remember their bodies, so no page text is kept.
    pages: HashMap<String, (LoadedDocument, Arc<PageCheck>)>,
    /// The folder judged from exactly these checks.
    folder: Option<Arc<F>>,
}

impl<F> Default for KeptPages<F> {
    fn default() -> Self {
        Self {
            known_sources: None,
            concepts: Vec::new(),
            pages: HashMap::new(),
            folder: None,
        }
    }
}

impl<F> KeptPages<F> {
    /// Whether checks made against these were made against `known_sources` and `concepts`.
    fn asked_alike(
        &self,
        known_sources: Option<&HashSet<String>>,
        concepts: &[ConceptEntry<'_>],
    ) -> bool {
        self.known_sources.as_ref() == known_sources
            && self.concepts.len() == concepts.len()
            && self
                .concepts
                .iter()
                .zip(concepts)
                .all(|(kept, entry)| kept.is(entry))
    }
}

/// The last checks of one session's wiki pages, and the folder `F` judged from them.
pub struct KeptPageChecks<F> {
    kept: Mutex<KeptPages<F>>,
    /// Pages judged, not reused, since the session began.
    judged: AtomicUsize,
}

impl<F> Default for KeptPageChecks<F> {
    fn default() -> Self {
        Self {
            kept: Mutex::new(KeptPages::default()),
            judged: AtomicUsize::new(0),
        }
    }
}

impl<F> KeptPageChecks<F> {
    /// The folder of `pages`, judged by `judge_folder` from each page's check in the order of
    /// `pages`. A page's check is the kept one when it was made from the very read the page is now
    /// and asked alike, else the one `judge_page` returns, kept only when judged from that read's
    /// bytes; the folder is the kept one when every
    /// check was kept and no page came or went. Everything is kept for the next call, and pages left
    /// out of `pages` are forgotten. The first failure is returned and nothing is kept.
    pub fn judged<E>(
        &self,
        pages: &[&LoadedDocument],
        known_sources: Option<&HashSet<String>>,
        concepts: &[ConceptEntry<'_>],
        mut judge_page: impl FnMut(&LoadedDocument) -> Result<PageJudgement, E>,
        judge_folder: impl FnOnce(&[Arc<PageCheck>]) -> F,
    ) -> Result<Arc<F>, E> {
        // Taken out, not held: another call meanwhile finds nothing kept and judges for itself.
        let mut kept =
            std::mem::take(&mut *self.kept.lock().unwrap_or_else(PoisonError::into_inner));
        if !kept.asked_alike(known_sources, concepts) {
            kept = KeptPages {
                known_sources: known_sources.cloned(),
                concepts: concepts.iter().map(KeptConcept::of).collect(),
                ..KeptPages::default()
            };
        }
        let pages_before = kept.pages.len();
        let mut every_check_kept = true;
        let mut now: HashMap<String, (LoadedDocument, Arc<PageCheck>)> =
            HashMap::with_capacity(pages.len());
        let mut checks = Vec::with_capacity(pages.len());
        for page in pages {
            let check = match kept.pages.remove_entry(page.slug()) {
                Some((slug, (read, check))) if read.is_same_read(page) => {
                    now.insert(slug, (read, Arc::clone(&check)));
                    check
                }
                _ => {
                    every_check_kept = false;
                    self.judged.fetch_add(1, Ordering::Relaxed);
                    let judgement = judge_page(page)?;
                    let check = Arc::new(judgement.check);
                    if judgement.from_the_read {
                        now.insert(
                            page.slug().to_string(),
                            ((*page).clone(), Arc::clone(&check)),
                        );
                    }
                    check
                }
            };
            checks.push(check);
        }
        // Every page found its own kept check, so with as many pages as before none came or went.
        let same_folder = every_check_kept && pages_before == pages.len();
        let folder = match kept.folder.take().filter(|_| same_folder) {
            Some(folder) => folder,
            None => Arc::new(judge_folder(&checks)),
        };
        kept.pages = now;
        kept.folder = Some(Arc::clone(&folder));
        *self.kept.lock().unwrap_or_else(PoisonError::into_inner) = kept;
        Ok(folder)
    }

    /// How many pages were judged rather than reused.
    pub fn judged_pages(&self) -> usize {
        self.judged.load(Ordering::Relaxed)
    }
}

#[cfg(test)]
mod tests {
    use std::collections::HashSet;
    use std::convert::Infallible;

    use confined_files::VaultRoot;
    use vault_document::{DocumentCache, LoadedVault};
    use wiki_pages::PageCheck;

    use super::{KeptPageChecks, PageJudgement};

    fn judgement(from_the_read: bool) -> PageJudgement {
        PageJudgement {
            check: PageCheck {
                problems: Vec::new(),
                sources: Vec::new(),
                links: Vec::new(),
            },
            from_the_read,
        }
    }

    /// Judges the one page of a vault twice through `kept`, the first judgement made as `first`.
    fn judged_twice(first: PageJudgement) -> usize {
        let base = tempfile::tempdir().expect("temp dir");
        let vault = base.path().canonicalize().expect("real");
        std::fs::create_dir_all(vault.join("wiki")).expect("wiki folder");
        std::fs::write(vault.join("wiki/page.md"), "---\ntitle: P\n---\nText.\n").expect("page");
        let root = VaultRoot::open(&vault).expect("vault");
        let cache = DocumentCache::new();
        let kept: KeptPageChecks<()> = KeptPageChecks::default();
        let mut first = Some(first);
        for _ in 0..2 {
            let read = LoadedVault::load(&root, &cache).expect("read");
            let pages: Vec<_> = read.documents().iter().collect();
            kept.judged::<Infallible>(
                &pages,
                Some(&HashSet::new()),
                &[],
                |_| Ok(first.take().unwrap_or_else(|| judgement(true))),
                |_| (),
            )
            .expect("judged");
        }
        kept.judged_pages()
    }

    #[test]
    fn a_check_of_the_read_s_own_bytes_is_kept() {
        assert_eq!(judged_twice(judgement(true)), 1);
    }

    /// The file changed between the document cache's read and the page's: the check judged other
    /// text than the read it would be kept against, so the next call judges the page again.
    #[test]
    fn a_check_of_other_bytes_than_the_read_is_judged_again() {
        assert_eq!(judged_twice(judgement(false)), 2);
    }
}
