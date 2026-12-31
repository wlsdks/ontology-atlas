//! Each merged ticket beside the map of today. The place of a file is what an opened ticket names for one
//! outside its scope: the concept that cites it or in whose module it lies, else its folder; and a folder a
//! scope names has the place of a file that lies in it.

use std::cmp::Reverse;
use std::collections::{BTreeSet, HashMap, HashSet};

use atlas_contract::Moment;
use folder_answers::evidence::Belonging;
use task_changes::PlaceOf;
use ticket_ties::{Changed, FileId, FileKind, Meant, Tie, Ties};
use work_tickets::{Scope, TicketNumber};

use super::often::{Counted, Merged, Parts, is_lately};
use crate::compositions::tickets::belongs::{is_in, stands_in};
use crate::compositions::tickets::git_reads;
use crate::compositions::tickets::operations::PartPlace;
use crate::compositions::tickets::reads::{NamesNow, OnTheMap, Reads, Tops};
use crate::compositions::work_changes::operations::{AskedMap, MapRead};

/// The number of a place among those there are, in their order.
pub(crate) type PlaceId = usize;

/// The map moved on since the page asked, or cannot be read.
pub(crate) struct MapGone;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Stands {
    Compared,
    WithoutScope,
    NeedsMap,
    NotReadable,
}

/// A ticket that was merged lately.
pub(crate) struct Lately<'a> {
    pub(crate) tie: &'a Tie,
    pub(crate) landed_at: Moment,
    stands: Stands,
    /// Without `meant_for` and `outside` where its scope cannot be compared with.
    pub(crate) parts: Parts<PlaceId>,
}

impl Lately<'_> {
    pub(crate) const fn number(&self) -> TicketNumber {
        self.tie.number
    }

    pub(crate) const fn is_compared(&self) -> bool {
        matches!(self.stands, Stands::Compared)
    }

    pub(crate) const fn is_readable(&self) -> bool {
        matches!(self.tie.changed, Changed::Files(_))
    }
}

pub(crate) struct Compared<'a> {
    ties: &'a Ties,
    names: NamesNow,
    /// The ticket merged last first.
    pub(crate) lately: Vec<Lately<'a>>,
    places: Vec<PartPlace>,
    /// Of each file that counts, by the ticket that changed it last or an earlier one.
    files: HashMap<FileId, PlacedFile>,
    pub(crate) last_merged_at: Option<Moment>,
    is_any_merged: bool,
    pub(crate) map: MapRead,
}

struct PlacedFile {
    file: git_reads::Changed,
    belongs: Option<Belonging>,
    place: PlaceId,
}

/// The places a ticket names, as the map calls them now.
fn named_now(places: &[Meant], names: &NamesNow) -> Vec<Scope> {
    let now = |place: &Meant| match &place.scope {
        Scope::Concept(slug) => match names.of(slug, place.uid.as_deref()) {
            Some(now) => Scope::Concept(now.to_string()),
            None => Scope::LostConcept(slug.clone()),
        },
        scope => scope.clone(),
    };
    places.iter().map(now).collect()
}

/// A file as the map and [`is_in`] are asked about it. A moved one stands in the ticket by both its names,
/// each as a file of its own.
fn one_file(path: &str) -> git_reads::Changed {
    git_reads::Changed {
        names: vec![path.to_string()],
        lines: None,
        on_disk_at: None,
    }
}

/// A file in the folder `path` names, and `path` itself where that is a file.
fn file_at(path: &str, is_a_file: impl Fn(&str) -> bool) -> git_reads::Changed {
    let folder = path.trim_end_matches('/');
    let name = folder.rsplit('/').next().unwrap_or(folder);
    let is_file = !path.ends_with('/') && (name.contains('.') || is_a_file(path));
    if is_file {
        one_file(path)
    } else {
        one_file(&format!("{folder}/any file"))
    }
}

fn part_of(place: PlaceOf) -> PartPlace {
    match place {
        PlaceOf::Concept { note, .. } | PlaceOf::ModuleOf { note, .. } => PartPlace::Concept {
            concept: note.strip_suffix(".md").unwrap_or(&note).to_string(),
        },
        PlaceOf::Folder { folder } => PartPlace::Folder { folder },
    }
}

fn is_all(scope: &Scope) -> bool {
    matches!(scope, Scope::Path(path) if path == "./")
}

fn is_lost(scope: &Scope, map: &OnTheMap) -> bool {
    match scope {
        Scope::LostConcept(_) => true,
        Scope::Concept(slug) => map.missing.contains(slug),
        Scope::Path(_) => false,
    }
}

fn stands(tie: &Tie, scopes: &[Scope], map: &OnTheMap) -> Stands {
    let names_concept = scopes.iter().any(|it| matches!(it, Scope::Concept(_)));
    if scopes.is_empty()
        || scopes
            .iter()
            .any(|scope| is_all(scope) || is_lost(scope, map))
    {
        Stands::WithoutScope
    } else if names_concept && map.read != MapRead::Read {
        Stands::NeedsMap
    } else if matches!(tie.changed, Changed::Files(_)) {
        Stands::Compared
    } else {
        Stands::NotReadable
    }
}

/// The files of `tie` that say where its work went.
fn counting<'a>(ties: &'a Ties, tie: &'a Tie) -> impl Iterator<Item = FileId> + Clone + 'a {
    let files = match &tie.changed {
        Changed::Files(files) => files.as_slice(),
        Changed::NotKnown | Changed::NotInGit => &[],
    };
    let files = files.iter().copied();
    files.filter(|file| ties.kind(*file) == FileKind::Code)
}

fn once_each(places: impl Iterator<Item = PlaceId>) -> Vec<PlaceId> {
    places.collect::<BTreeSet<_>>().into_iter().collect()
}

impl<'a> Compared<'a> {
    /// Asks the map once, of every path the tickets of the last days name.
    pub(crate) fn of(
        ties: &'a Ties,
        reads: &Reads,
        map: Option<&AskedMap>,
        tops: &Tops,
        now_ms: i64,
    ) -> Result<Self, MapGone> {
        let merged = ties.tickets.iter().filter_map(|tie| {
            let landed = tie.landed.as_ref()?;
            Some((tie, landed.at))
        });
        let last_merged_at = merged.clone().filter_map(|(_, at)| at).max();
        let mut lately: Vec<(&Tie, Moment)> = merged
            .clone()
            .filter_map(|(tie, at)| Some((tie, at?)))
            .filter(|(_, at)| is_lately(*at, now_ms))
            .collect();
        lately.sort_unstable_by_key(|(tie, at)| Reverse((*at, tie.number)));

        let names = reads.names_on(map);
        let scopes: Vec<Vec<Scope>> = lately
            .iter()
            .map(|(tie, _)| named_now(&tie.first_scope, &names))
            .collect();
        let mut seen = HashSet::new();
        let files = lately.iter().flat_map(|(tie, _)| counting(ties, tie));
        let files: Vec<FileId> = files.filter(|file| seen.insert(*file)).collect();
        let known: HashSet<&str> = files.iter().map(|file| ties.path(*file)).collect();
        let mut seen = HashSet::new();
        let paths = scopes.iter().flatten().filter_map(|scope| match scope {
            Scope::Path(path) => seen.insert(path.as_str()).then_some(path.as_str()),
            Scope::Concept(_) | Scope::LostConcept(_) => None,
        });
        let paths: Vec<&str> = paths.collect();
        let asked: Vec<git_reads::Changed> = (files.iter().map(|file| one_file(ties.path(*file))))
            .chain(
                paths
                    .iter()
                    .map(|path| file_at(path, |path| known.contains(path))),
            )
            .collect();
        let of_each: Vec<&[String]> = asked.iter().map(|file| file.names.as_slice()).collect();
        let on_the_map = reads.on_the_map(map, tops, &of_each, scopes.iter().flatten());
        if on_the_map.read == MapRead::Unread {
            return Err(MapGone);
        }
        let mut told = on_the_map.files.iter();
        let asked: Vec<(git_reads::Changed, Option<Belonging>, PartPlace)> = asked
            .into_iter()
            .map(|file| {
                let belongs = told.next().cloned();
                let place = part_of(stands_in(&file, belongs.as_ref()));
                (file, belongs, place)
            })
            .collect();

        let concepts = scopes.iter().flatten().filter_map(|scope| match scope {
            Scope::Concept(slug) => Some(PartPlace::Concept {
                concept: slug.clone(),
            }),
            Scope::LostConcept(_) | Scope::Path(_) => None,
        });
        let places = asked.iter().map(|(_, _, place)| place.clone());
        let places: BTreeSet<PartPlace> = places.chain(concepts).collect();
        let places: Vec<PartPlace> = places.into_iter().collect();
        let id_of = |place: &PartPlace| places.binary_search(place).unwrap_or_default();
        let mut asked = asked.into_iter();
        let files = files.into_iter().zip(asked.by_ref());
        let files: HashMap<FileId, PlacedFile> = files
            .map(|(id, (file, belongs, place))| {
                let place = id_of(&place);
                (
                    id,
                    PlacedFile {
                        file,
                        belongs,
                        place,
                    },
                )
            })
            .collect();
        let paths: HashMap<&str, PlaceId> = paths
            .into_iter()
            .zip(asked.map(|(_, _, place)| id_of(&place)))
            .collect();

        let of_scope = |scope: &Scope| match scope {
            Scope::Path(path) => paths.get(path.as_str()).copied(),
            Scope::Concept(slug) => Some(id_of(&PartPlace::Concept {
                concept: slug.clone(),
            })),
            Scope::LostConcept(_) => None,
        };
        let one = |((tie, landed_at), scopes): ((&'a Tie, Moment), &Vec<Scope>)| {
            let stands = stands(tie, scopes, &on_the_map);
            let went = counting(ties, tie).filter_map(|file| files.get(&file));
            let changed = once_each(went.clone().map(|file| file.place));
            let (mut meant_for, mut outside) = (Vec::new(), Vec::new());
            if matches!(stands, Stands::Compared | Stands::NotReadable) {
                meant_for = once_each(scopes.iter().filter_map(of_scope));
                let is_covered = |one: &PlacedFile| {
                    let mut scopes = scopes.iter();
                    scopes.any(|scope| is_in(scope, &one.file, one.belongs.as_ref()))
                };
                let left = went.filter(|one| !meant_for.contains(&one.place) && !is_covered(one));
                outside = once_each(left.map(|one| one.place));
            }
            Lately {
                tie,
                landed_at,
                stands,
                parts: Parts {
                    meant_for,
                    changed,
                    outside,
                },
            }
        };
        let lately = lately.into_iter().zip(&scopes).map(one).collect();
        Ok(Self {
            is_any_merged: merged.count() > 0,
            ties,
            names,
            lately,
            places,
            files,
            last_merged_at,
            map: on_the_map.read,
        })
    }

    pub(crate) fn place(&self, id: PlaceId) -> PartPlace {
        let place = self.places.get(id).cloned();
        place.unwrap_or(PartPlace::Folder {
            folder: String::new(),
        })
    }

    pub(crate) fn id_of(&self, place: &PartPlace) -> Option<PlaceId> {
        self.places.binary_search(place).ok()
    }

    pub(crate) const fn names(&self) -> &NamesNow {
        &self.names
    }

    pub(crate) fn compared(&self) -> impl Iterator<Item = &Lately<'a>> {
        self.lately.iter().filter(|ticket| ticket.is_compared())
    }

    pub(crate) fn counted(&self) -> Counted<PlaceId> {
        Counted::of(self.compared().map(|ticket| &ticket.parts))
    }

    pub(crate) fn merged(&self) -> Merged {
        Merged {
            lately: self.lately.len(),
            without_scope: self.without_scope(),
            is_any_ever: self.is_any_merged,
        }
    }

    pub(crate) fn without_scope(&self) -> usize {
        self.how_many(Stands::WithoutScope)
    }

    pub(crate) fn needing_a_map(&self) -> usize {
        self.how_many(Stands::NeedsMap)
    }

    pub(crate) fn not_readable(&self) -> usize {
        self.how_many(Stands::NotReadable)
    }

    fn how_many(&self, stands: Stands) -> usize {
        let of = self.lately.iter().filter(|ticket| ticket.stands == stands);
        of.count()
    }

    /// The times each of `tickets` was widened to a place that has a file of `to` it changed, or to `to`
    /// itself. The map is asked for the concepts they were widened to.
    pub(crate) fn widened_into(
        &self,
        to: PlaceId,
        tickets: &[&Lately<'a>],
        reads: &Reads,
        map: Option<&AskedMap>,
        tops: &Tops,
    ) -> Vec<Vec<usize>> {
        let widened: Vec<Vec<Vec<Scope>>> = tickets
            .iter()
            .map(|ticket| {
                let wider = ticket.tie.wider.iter();
                let named = wider.map(|more| named_now(&more.places, &self.names));
                named.collect()
            })
            .collect();
        let changed = tickets.iter().map(|ticket| {
            let files = counting(self.ties, ticket.tie);
            files.filter(|file| self.files.get(file).is_some_and(|it| it.place == to))
        });
        let changed: Vec<Vec<FileId>> = changed.map(Iterator::collect).collect();
        let asked: Vec<FileId> = changed
            .iter()
            .flatten()
            .copied()
            .collect::<HashSet<_>>()
            .into_iter()
            .collect();
        let files = asked.iter().filter_map(|file| self.files.get(file));
        let files: Vec<&[String]> = files.map(|one| one.file.names.as_slice()).collect();
        let scopes = widened.iter().flatten().flatten();
        let on_the_map = reads.on_the_map(map, tops, &files, scopes);
        let belongs: HashMap<FileId, &Belonging> =
            asked.into_iter().zip(&on_the_map.files).collect();
        let to = self.place(to);
        let is_into = |scope: &Scope, files: &[FileId]| {
            let is_named = matches!((scope, &to), (Scope::Concept(slug), PartPlace::Concept { concept }) if slug == concept);
            is_named
                || files.iter().any(|file| {
                    let one = self.files.get(file);
                    one.is_some_and(|one| is_in(scope, &one.file, belongs.get(file).copied()))
                })
        };
        let times = widened.iter().zip(&changed).map(|(wider, files)| {
            let wider = wider.iter().enumerate();
            let into = wider.filter(|(_, places)| places.iter().any(|it| is_into(it, files)));
            into.map(|(at, _)| at).collect()
        });
        times.collect()
    }
}
