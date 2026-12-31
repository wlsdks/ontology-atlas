//! Where the concepts a ticket names have their code, by the vault this server serves. The rule is
//! `folder-answers`', which Review and Monitor go by.

use std::collections::{BTreeSet, HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::time::Instant;

use folder_answers::evidence::{
    CodeFolders, ConceptNames, EvidenceReply, EvidenceRows, FILES_PER_QUESTION_MAX, FileAnswer,
    FileConcepts, FileMark, FileReason, SourceChoice,
};
use folder_answers::listed_folder::of_listed_folder;
use project_source::{BindingsRead, read_source_bindings};
use work_tickets::{Addition, ConceptUid, Named, Scope, Ticket, TicketStore};

use crate::dispatch::CallContext;
use crate::runtime::Config;
use crate::tools::read_vault::open_root;

/// The files of one concept that are held against another ticket's, the first it cites.
const MOST_PLACES: usize = 500;
/// The source of a concept whose code is in another repository, or in none that is known.
const ELSEWHERE: usize = usize::MAX;

/// What the vault says of the concepts it was asked about.
#[derive(Default)]
pub(super) struct ConceptPlaces {
    concepts: FileConcepts,
    folders: CodeFolders,
    known: HashMap<String, Known>,
}

struct Known {
    /// The notes of the concept and of every one it contains.
    notes: HashSet<String>,
    places: Vec<Scope>,
}

/// The ticket a call is about.
pub(super) struct Own<'a> {
    pub(super) ticket: &'a mut Ticket,
    pub(super) uids: Uids<'a>,
}

/// What becomes of the uids of the concepts it names.
pub(super) enum Uids<'a> {
    /// The call only reads.
    Left,
    /// It gets each it has none for, and that of each concept of `just_named`. Where they cannot be written,
    /// the next call that adds to it brings them.
    Written { just_named: &'a [Scope] },
}

impl Own<'_> {
    /// Gives the ticket the uids it lacks and answers with what its file is to get.
    fn learn_uids(&mut self, names: &ConceptNames) -> Vec<Addition> {
        let Uids::Written { just_named } = self.uids else {
            return Vec::new();
        };
        let uids_of = |slugs: Vec<&str>| -> Vec<ConceptUid> {
            let uids = slugs.into_iter();
            let uids = uids.filter_map(|slug| ConceptUid::of(slug, names.uid_of(slug)?));
            uids.collect()
        };
        let before = uids_of(self.ticket.concepts_without_uid());
        self.ticket.concept_uids.extend(before.iter().cloned());
        let mut anew = uids_of(just_named.iter().filter_map(slug_of).collect());
        anew.retain(|one| {
            let mut known = self.ticket.concept_uids.iter();
            known.rfind(|known| known.slug() == one.slug()) != Some(one)
        });
        self.ticket.concept_uids.extend(anew.iter().cloned());
        let more = [(before, Named::Before), (anew, Named::JustNow)];
        let more = more.into_iter().filter(|(uids, _)| !uids.is_empty());
        more.map(|(uids, named)| Addition::ConceptUids { uids, named })
            .collect()
    }
}

impl ConceptPlaces {
    /// Reads the vault where the `places` of a ticket name a concept, and gives `own` and `others` the names
    /// its concepts have now. `worktree` is where the files that are asked about later lie. A vault that
    /// cannot be read, is too large to read for one answer or is come to only after `ends`, knows none.
    pub(super) fn of(
        context: &CallContext<'_>,
        store: &TicketStore,
        ends: Instant,
        worktree: Option<&Path>,
        mut own: Own<'_>,
        others: &mut [Ticket],
        places: impl Fn(&Ticket) -> Vec<Scope>,
    ) -> Self {
        let names_one = |ticket: &Ticket| places(ticket).iter().any(|it| slug_of(it).is_some());
        let is_asked = names_one(own.ticket) || others.iter().any(names_one);
        if !is_asked || Instant::now() >= ends {
            return Self::default();
        }
        let Ok(root) = open_root(context) else {
            return Self::default();
        };
        // The file is written, Git asked and the code read beside the rest, so that an answer takes no longer
        // for the names.
        let read = std::thread::scope(|beside| {
            let lies_at = beside.spawn(|| CodeOfVault::of(context.config(), store, ends));
            of_listed_folder(root, |folder, _| {
                let rows = EvidenceRows::of(folder);
                let code = lies_at.join().unwrap_or_default();
                std::thread::scope(|beside| {
                    let concepts = beside.spawn(|| FileConcepts::of(&rows, &code.choice));
                    let names = rows.concept_names();
                    let number = own.ticket.number;
                    let more = own.learn_uids(&names);
                    if !more.is_empty() {
                        beside.spawn(move || {
                            let _kept_by_the_next_call = store.add(number, &more);
                        });
                    }
                    let mut slugs: BTreeSet<String> = BTreeSet::new();
                    for ticket in std::iter::once(own.ticket).chain(others) {
                        let now = |one: &ConceptUid| {
                            let slug = names.slug_now(one.slug(), one.uid());
                            slug.map(Into::into)
                        };
                        if let Some(followed) = ticket.followed(now) {
                            *ticket = followed;
                        }
                        let places = places(ticket);
                        slugs.extend(places.iter().filter_map(slug_of).map(str::to_string));
                    }
                    let slugs: Vec<String> = slugs.into_iter().collect();
                    let folders = code.folders(context.config(), store, ends, worktree);
                    let known = code.known(&rows, &slugs);
                    Self {
                        concepts: concepts.join().unwrap_or_default(),
                        folders,
                        known,
                    }
                })
            })
        });
        read.ok().flatten().unwrap_or_default()
    }

    /// The concepts of `scopes` that the vault does not have, or whose files it does not tell.
    pub(super) fn not_known<'a>(&self, scopes: impl IntoIterator<Item = &'a Scope>) -> Vec<String> {
        let slugs = scopes.into_iter().filter_map(slug_of);
        let missing: BTreeSet<&str> = slugs
            .filter(|slug| !self.known.contains_key(*slug))
            .collect();
        missing.into_iter().map(str::to_string).collect()
    }

    pub(super) fn paths_of(&self, slug: &str) -> Vec<Scope> {
        self.known
            .get(slug)
            .map_or_else(Vec::new, |it| it.places.clone())
    }

    /// The concepts each of `paths` touches and why; the paths are absolute.
    pub(super) fn touched_by(&self, paths: &[String]) -> Vec<Vec<FileMark>> {
        let mut touched = Vec::with_capacity(paths.len());
        for asked in paths.chunks(FILES_PER_QUESTION_MAX) {
            let reply = self.concepts.answer(&self.folders, &[], asked, None, None);
            let EvidenceReply::ConceptsOf { files } = reply else {
                continue;
            };
            touched.extend(files.into_iter().map(|file| match file {
                FileAnswer::Touches { marks } => marks,
                FileAnswer::NoConcept | FileAnswer::NotLookedAt { .. } => Vec::new(),
            }));
        }
        touched
    }

    /// Whether a file with these `marks` lies in the concept `slug`. That it lies near the concept's code,
    /// cited by nothing, is a likeness: it counts only where `near_counts`.
    pub(super) fn holds(&self, slug: &str, marks: &[FileMark], near_counts: bool) -> bool {
        let Some(known) = self.known.get(slug) else {
            return false;
        };
        let counts =
            |mark: &&FileMark| near_counts || !matches!(mark.reason, FileReason::Near { .. });
        marks
            .iter()
            .filter(counts)
            .any(|mark| known.notes.contains(&mark.note))
    }
}

fn slug_of(scope: &Scope) -> Option<&str> {
    match scope {
        Scope::Concept(slug) => Some(slug),
        Scope::Path(_) => None,
    }
}

/// Where the vault's code lies in the repository of the tickets.
#[derive(Default)]
struct CodeOfVault {
    choice: SourceChoice,
    /// The folder of each source below the top of a worktree.
    below: Vec<PathBuf>,
}

impl CodeOfVault {
    /// A project's code is in the folder it is connected to, any other's in the repository the vault
    /// belongs to. A repository known only from where the server was started belongs to nothing here.
    fn of(config: &Config, store: &TicketStore, ends: Instant) -> Self {
        let mut below: Vec<PathBuf> = Vec::new();
        let mut source_at = |root: &Path| -> usize {
            let found = TicketStore::of_until(root, ends).ok();
            let Some(found) = found.filter(|found| found.shared() == store.shared()) else {
                return ELSEWHERE;
            };
            let Ok(root) = confined_files::real_path(root) else {
                return ELSEWHERE;
            };
            let Ok(place) = root.strip_prefix(found.top()) else {
                return ELSEWHERE;
            };
            below.iter().position(|it| it == place).unwrap_or_else(|| {
                below.push(place.to_path_buf());
                below.len() - 1
            })
        };
        let mut other = ELSEWHERE;
        if config.repo_grounded {
            other = source_at(&config.repo_root);
        }
        let mut by_project = HashMap::new();
        match read_source_bindings(&config.vault_root) {
            BindingsRead::Missing => {}
            BindingsRead::Ok(bindings) => {
                for binding in bindings {
                    let source = source_at(Path::new(&binding.root_path));
                    by_project.insert(binding.project_slug, source);
                }
            }
            // Which project is connected elsewhere cannot be told.
            BindingsRead::UnsafePath | BindingsRead::Malformed | BindingsRead::Newer => {
                other = ELSEWHERE;
            }
        }
        Self {
            choice: SourceChoice::new(by_project, other),
            below,
        }
    }

    fn folders(
        &self,
        config: &Config,
        store: &TicketStore,
        ends: Instant,
        worktree: Option<&Path>,
    ) -> CodeFolders {
        let of_the_vault = TicketStore::of_until(&config.vault_root, ends).ok();
        let of_the_vault = of_the_vault.filter(|found| found.shared() == store.shared());
        let tops = [
            Some(store.top()),
            worktree,
            of_the_vault.as_ref().map(TicketStore::top),
        ];
        let mut folders = CodeFolders::default();
        for top in tops.into_iter().flatten() {
            for (source, below) in self.below.iter().enumerate() {
                folders.add(&top.join(below).to_string_lossy(), source);
            }
        }
        let vault = confined_files::real_path(&config.vault_root);
        let vault = vault.unwrap_or_else(|_| config.vault_root.clone());
        folders.set_ontology(&vault.to_string_lossy());
        folders
    }

    /// Those of `slugs` that are concepts with a file in this repository.
    fn known(&self, rows: &EvidenceRows, slugs: &[String]) -> HashMap<String, Known> {
        let known = rows.reach_of(&self.choice, slugs).into_iter();
        let known = known.filter_map(|(slug, reach)| {
            let place_of = |(source, path): (usize, String)| {
                let below = self.below.get(source)?;
                Scope::of(&below.join(path).to_string_lossy())
            };
            let places = reach.paths.into_iter().filter_map(place_of);
            let places: Vec<Scope> = places.take(MOST_PLACES).collect();
            let notes = reach.notes;
            (!places.is_empty()).then_some((slug, Known { notes, places }))
        });
        known.collect()
    }
}
