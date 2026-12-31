//! Each merged ticket beside the map of today. The place of a file is what an opened ticket names for one
//! outside its scope: the concept that cites it or in whose module it lies, else its folder; and a path a
//! scope names has the place of the file it is, or of any file that lies in that folder.
//!
//! The map is that of today and the change is not. A file that is there no more and that no concept cites has
//! moved with its module, or is gone: where it lay then nobody can tell, so it is never called outside. Nor is
//! any file of a ticket for a concept that changed nothing of that concept as it is today, whatever else it changed. A figure may be too
//! low for that.

use std::cmp::Reverse;
use std::collections::{BTreeSet, HashMap, HashSet};
use std::time::Instant;

use atlas_contract::Moment;
use confined_files::composed_name;
use folder_answers::evidence::{Belonging, Placing};
use hardened_git::ending_by;
use task_changes::PlaceOf;
use ticket_ties::{Changed, FileId, FileKind, Meant, Tie, Ties, file_kind};
use work_tickets::{MOST_PLACES, Scope, TicketNumber};

use super::files_now::FilesNow;
use super::given_up::GivenUp;
use super::often::{Counted, Figures, Folders, Merged, PartId, Parts, is_lately};
use super::settled::{Mending, mending_untold};
use super::together::{first_of, together};
use crate::compositions::tickets::belongs::{is_in, stands_in};
use crate::compositions::tickets::git_reads;
use crate::compositions::tickets::operations::{PartPlace, WentTo};
use crate::compositions::tickets::reads::{NamesNow, OnTheMap, Reads, Tops};
use crate::compositions::tickets::rows::count;
use crate::compositions::work_changes::operations::{AskedMap, MapRead};

/// The map moved on since the page asked, or cannot be read.
pub(crate) struct MapGone;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Stands {
    Compared,
    WithoutScope,
    NeedsMap,
    NotReadable,
}

/// When a ticket began, in seconds.
#[derive(Debug, Clone, Copy, Default)]
struct Begin {
    /// That of the oldest map its worktree can have held: of its clock, of the commit it stood at then or of the
    /// one its changes are counted from. `None` where one of them is not known.
    map_of: Option<i64>,
    /// When the commit was made that its worktree stood at.
    stood_at: Option<i64>,
}

/// A ticket that was merged lately.
pub(crate) struct Lately<'a> {
    pub(crate) tie: &'a Tie,
    pub(crate) landed_at: Moment,
    stands: Stands,
    scopes: Vec<ScopeId>,
    begin: Begin,
    /// Of each concept it was meant for it is known what that had when it began.
    has_known_scope: bool,
    /// It was meant for a concept and changed nothing that lies in it today. The concept may have had other
    /// files then, so nothing of the ticket is called outside.
    has_missed_a_concept: bool,
    /// Of a file of it nobody can tell whether it lay outside.
    pub(crate) has_untold: bool,
    /// Without `meant_for` and `outside` where its scope cannot be compared with.
    pub(crate) parts: Parts,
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

    /// Whether what landed at `landed_at` was in its worktree from its first moment on.
    pub(super) fn began_with(&self, landed_at: Option<Moment>) -> bool {
        let landed = landed_at.map(|at| at.epoch_ms().div_euclid(1000));
        let stood = self.begin.stood_at.zip(landed);
        self.tie.began > landed_at && stood.is_none_or(|(stood, landed)| landed <= stood)
    }

    fn side_of(&self, file: &PlacedFile) -> Side {
        let is_known = matches!(self.stands, Stands::Compared | Stands::NotReadable);
        let mut covering = file.covered_by.iter();
        let was_in = |(scope, at): &(ScopeId, i64)| {
            self.begin.map_of.is_none_or(|began| began <= *at) && self.scopes.contains(scope)
        };
        if !is_known
            || self.parts.meant_for.contains(&file.place)
            || covering.any(|scope| self.scopes.contains(scope))
            || file.was_in.iter().any(was_in)
        {
            Side::NotOutside
        } else if file.may_have_moved || self.has_missed_a_concept {
            Side::NotTold
        } else {
            Side::Outside
        }
    }
}

/// Where a changed file lies to the first scope of its ticket.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Side {
    /// In it, or the ticket has none to compare with.
    NotOutside,
    /// No place of the scope covers it, nor is its own place one.
    Outside,
    /// [`Side::Outside`] by the map of today, and it or the concept may have moved since.
    NotTold,
}

/// Where a ticket went, for one shown alone.
pub(crate) struct Went {
    /// Outside its scope first, then where it changed most files.
    pub(crate) to: Vec<WentTo>,
    /// The files left out of it, for which nobody can tell.
    pub(crate) untold: usize,
}

pub(crate) struct Compared<'a> {
    names: NamesNow,
    /// The ticket merged last first.
    pub(crate) lately: Vec<Lately<'a>>,
    pub(super) places: Vec<PartPlace>,
    /// Of each place the folder it lies in, where it is one itself.
    above: Vec<Option<PartId>>,
    /// By the index of each file; `None` of one that does not count.
    files: Vec<Option<PlacedFile>>,
    /// The lines that tickets were written to settle, the newest ticket first.
    pub(super) mending: Vec<Mending>,
    /// The unmerged tickets that settle a line of a concept, which without a map is none here.
    pub(super) mending_untold: Vec<TicketNumber>,
    pub(crate) last_merged_at: Option<Moment>,
    is_any_merged: bool,
    pub(crate) map: MapRead,
}

struct PlacedFile {
    file: git_reads::Changed,
    place: PartId,
    /// It is there no more, and no concept cites it.
    may_have_moved: bool,
    /// The scopes it lies in.
    covered_by: Vec<ScopeId>,
    /// The concepts that had it and gave it up, each with the last second it did.
    was_in: Vec<(ScopeId, i64)>,
}

pub(super) type ScopeId = usize;

/// A place some ticket was meant for, on the map of today.
pub(super) struct ScopeNow {
    pub(super) scope: Scope,
    is_lost: bool,
    /// `None` where it is lost, and of tests, documents and translations, which are no part.
    pub(super) part: Option<PartId>,
}

/// The places the tickets were first meant for, each once, and those of each ticket.
#[derive(Default)]
struct Scopes<'a> {
    each: Vec<&'a Meant>,
    of: Vec<Vec<ScopeId>>,
    mended: Vec<(&'a Tie, [ScopeId; 2])>,
}

impl<'a> Scopes<'a> {
    /// The two ends of the lines that `mending` settle are placed as a scope is.
    fn of(ties: impl Iterator<Item = &'a Tie>, mending: impl Iterator<Item = &'a Tie>) -> Self {
        let mut ids: HashMap<&Meant, ScopeId> = HashMap::new();
        let Self {
            mut each,
            mut of,
            mut mended,
        } = Self::default();
        let mut id_of = |place: &'a Meant| {
            *ids.entry(place).or_insert_with(|| {
                each.push(place);
                each.len() - 1
            })
        };
        for tie in ties {
            // With more places than a ticket is begun with, it says of none where the work was meant to be.
            let is_scope = tie.first_scope.len() <= MOST_PLACES;
            let scope = tie.first_scope.iter().filter(|_| is_scope);
            of.push(scope.map(&mut id_of).collect());
        }
        for tie in mending {
            let ends = tie.mends.as_ref();
            mended.extend(ends.map(|ends| (tie, ends.each_ref().map(&mut id_of))));
        }
        Self { each, of, mended }
    }
}

/// The place of `place`, as the map calls it now.
fn named_now(place: &Meant, names: &NamesNow) -> Scope {
    match &place.scope {
        Scope::Concept(slug) => match names.of(slug, place.uid.as_deref()) {
            Some(now) => Scope::Concept(now.to_string()),
            None => Scope::LostConcept(slug.clone()),
        },
        scope => scope.clone(),
    }
}

/// A file as the map and [`is_in`] are asked about it. A moved one stands in the ticket by both its names,
/// each as a file of its own.
pub(crate) fn one_file(path: &str) -> git_reads::Changed {
    git_reads::Changed {
        names: vec![path.to_string()],
        lines: None,
        on_disk_at: None,
    }
}

pub(crate) fn part_of(place: PlaceOf) -> PartPlace {
    match place {
        PlaceOf::Concept { note, .. } | PlaceOf::ModuleOf { note, .. } => PartPlace::Concept {
            concept: note.strip_suffix(".md").unwrap_or(&note).to_string(),
        },
        // macOS once wrote Hangul in letters taken apart, and a scope is written in whole ones.
        PlaceOf::Folder { folder } => PartPlace::Folder {
            folder: composed_name(&folder).into_owned(),
        },
    }
}

/// The files the tickets changed, by whether they say where the work went.
struct Known<'a> {
    counting: Vec<FileId>,
    code: BTreeSet<&'a str>,
    rest: BTreeSet<&'a str>,
}

impl<'a> Known<'a> {
    fn of(ties: &'a Ties, lately: &[(&Tie, Moment)]) -> Self {
        let mut known = Self {
            counting: Vec::new(),
            code: BTreeSet::new(),
            rest: BTreeSet::new(),
        };
        let mut is_seen = vec![false; ties.file_count()];
        for file in lately.iter().flat_map(|(tie, _)| changed(tie)) {
            let Some(is_seen) = is_seen.get_mut(file.index()).filter(|seen| !**seen) else {
                continue;
            };
            *is_seen = true;
            if ties.kind(*file) == FileKind::Code {
                known.counting.push(*file);
                known.code.insert(ties.path(*file));
            } else {
                known.rest.insert(ties.path(*file));
            }
        }
        known
    }

    /// The file whose place `path` has: itself, or any file in the folder it is. `None` where that is no part:
    /// a test, a document or a translation, or a folder in which the tickets changed nothing else.
    fn file_at(&self, path: &str, files_now: &FilesNow) -> Option<String> {
        let folder = path.trim_end_matches('/');
        let has_in_it = |files: &BTreeSet<&str>| {
            let from = format!("{folder}/");
            let mut files = files.range(from.as_str()..);
            files.next().is_some_and(|file| file.starts_with(&from))
        };
        let name = folder.rsplit('/').next().unwrap_or(folder);
        // A folder may have a dot in its name too: what lies below it says which of the two it is.
        let is_folder = path.ends_with('/')
            || files_now.has_below(folder)
            || has_in_it(&self.code)
            || has_in_it(&self.rest);
        if !is_folder && (name.contains('.') || self.code.contains(path) || files_now.has(path)) {
            return (file_kind(path) == FileKind::Code).then(|| path.to_string());
        }
        let any = format!("{folder}/any file");
        let is_part =
            file_kind(&any) == FileKind::Code && (has_in_it(&self.code) || !has_in_it(&self.rest));
        is_part.then_some(any)
    }
}

fn changed(tie: &Tie) -> &[FileId] {
    match &tie.changed {
        Changed::Files(files) => files,
        Changed::NotKnown | Changed::NotInGit => &[],
    }
}

/// Which of `scopes` each file lies in. [`is_in`] decides; the paths above a file and the concepts it belongs
/// to only say of which it is worth asking.
struct Covering<'a> {
    scopes: &'a [ScopeNow],
    by_path: HashMap<&'a str, Vec<ScopeId>>,
    by_concept: HashMap<&'a str, Vec<ScopeId>>,
    /// By each place a concept gave up, with the last second it had it.
    given_up: HashMap<String, Vec<(ScopeId, i64)>>,
    /// By each folder right in which a concept has or had a file, alike.
    beside: HashMap<String, Vec<(ScopeId, i64)>>,
}

impl<'a> Covering<'a> {
    fn of(scopes: &'a [ScopeNow]) -> Self {
        let mut covering = Self {
            scopes,
            by_path: HashMap::new(),
            by_concept: HashMap::new(),
            given_up: HashMap::new(),
            beside: HashMap::new(),
        };
        for (id, now) in scopes.iter().enumerate() {
            let (among, name) = match &now.scope {
                Scope::Path(path) => (&mut covering.by_path, path.trim_end_matches('/')),
                Scope::Concept(slug) => (&mut covering.by_concept, slug.as_str()),
                Scope::LostConcept(_) => continue,
            };
            among.entry(name).or_default().push(id);
        }
        covering
    }

    fn of_file(&self, file: &git_reads::Changed, belongs: Option<&Belonging>) -> Vec<ScopeId> {
        let path = composed_name(file.path());
        let above = with_folders_above(&path);
        let concepts = belongs.into_iter();
        let concepts = concepts.flat_map(|it| it.lies_in.iter().chain(&it.lies_near));
        let by_path = above.filter_map(|path| self.by_path.get(path));
        let by_concept = concepts.filter_map(|slug| self.by_concept.get(slug.as_str()));
        let mut covered_by: Vec<ScopeId> = by_path.chain(by_concept).flatten().copied().collect();
        covered_by.retain(|id| {
            let now = self.scopes.get(*id);
            now.is_some_and(|now| is_in(&now.scope, file, belongs))
        });
        covered_by
    }

    /// `is_cited`: some concept of today cites the file itself. One that none does belongs to those whose files
    /// lie right beside it.
    fn that_had(&self, file: &git_reads::Changed, is_cited: bool) -> Vec<(ScopeId, i64)> {
        let path = composed_name(file.path());
        let had = with_folders_above(&path).filter_map(|place| self.given_up.get(place));
        let beside = self.beside.get(folder_of(&path)).filter(|_| !is_cited);
        had.chain(beside).flatten().copied().collect()
    }

    fn knows_what_was(
        &mut self,
        given_up: Option<&GivenUp>,
        on_the_map: &OnTheMap,
        tops: &Tops,
        files_now: &FilesNow,
    ) {
        for (id, now) in self.scopes.iter().enumerate() {
            let Scope::Concept(slug) = &now.scope else {
                continue;
            };
            for place in on_the_map.cites_of(slug, tops) {
                self.has_beside(id, &place, i64::MAX, files_now);
            }
            let had = given_up.map_or_default(|it| it.of(slug, on_the_map, tops));
            for (place, at) in had.cited {
                self.has_beside(id, &place, at, files_now);
            }
            for (place, at) in had.places {
                let place = place.trim_end_matches('/').to_string();
                self.given_up.entry(place).or_default().push((id, at));
            }
        }
    }

    fn has_beside(&mut self, id: ScopeId, place: &str, at: i64, files_now: &FilesNow) {
        if files_now.has(place) || names_a_file(place) && !files_now.has_below(place) {
            let folder = folder_of(place).to_string();
            self.beside.entry(folder).or_default().push((id, at));
        }
    }
}

fn folder_of(path: &str) -> &str {
    path.rsplit_once('/').map_or("", |(folder, _)| folder)
}

/// Whether what is there no more reads as a file by its name.
fn names_a_file(path: &str) -> bool {
    let name = path.rsplit('/').next().unwrap_or(path);
    name.trim_start_matches('.').contains('.')
}

/// `path`, every folder it lies in, the deepest first, and the top.
fn with_folders_above(path: &str) -> impl Iterator<Item = &str> {
    std::iter::successors(Some(path), |path| {
        (!path.is_empty()).then(|| folder_of(path))
    })
}

fn in_order(places: impl Iterator<Item = PartId>) -> Vec<PartId> {
    let mut each = Vec::new();
    for place in places {
        if !each.contains(&place) {
            each.push(place);
        }
    }
    each
}

/// A commit may name a file thousands of folders deep, and each folder above one is a place too.
const DEEPEST: usize = 64;

fn folder_above(place: &PartPlace) -> Option<PartPlace> {
    match place {
        PartPlace::Folder { folder } if !folder.is_empty() => {
            let above = folder.rsplit_once('/').map_or("", |(above, _)| above);
            let above = first_of(above, DEEPEST);
            Some(PartPlace::Folder {
                folder: above.to_string(),
            })
        }
        PartPlace::Folder { .. } | PartPlace::Concept { .. } => None,
    }
}

/// Whether `inner` is `folder` or lies in it.
fn holds(folder: &str, inner: &str) -> bool {
    let rest = inner.strip_prefix(folder);
    folder.is_empty() || rest.is_some_and(|rest| rest.is_empty() || rest.starts_with('/'))
}

/// Each once and in order, with every folder above one.
fn with_those_above<'a>(places: impl Iterator<Item = &'a PartPlace>) -> Vec<PartPlace> {
    let places: HashSet<&PartPlace> = places.collect();
    let mut each = BTreeSet::new();
    for place in places {
        let mut place = Some(place.clone());
        while let Some(now) = place.take_if(|place| !each.contains(place)) {
            place = folder_above(&now);
            each.insert(now);
        }
    }
    each.into_iter().collect()
}

fn stands(tie: &Tie, scopes: &[&ScopeNow], map: MapRead) -> Stands {
    let is_all = |scope: &Scope| matches!(scope, Scope::Path(path) if path == "./");
    let names_concept = scopes
        .iter()
        .any(|now| matches!(now.scope, Scope::Concept(_)));
    let is_none = |now: &&ScopeNow| now.is_lost || is_all(&now.scope);
    if scopes.is_empty() || scopes.iter().any(is_none) {
        Stands::WithoutScope
    } else if names_concept && map != MapRead::Read {
        Stands::NeedsMap
    } else if matches!(tie.changed, Changed::Files(_)) {
        Stands::Compared
    } else {
        Stands::NotReadable
    }
}

/// [`Lately::begin`] of each ticket.
fn began(lately: &[(&Tie, Moment)], reads: &Reads, tops: &Tops) -> Vec<Begin> {
    let named = lately.iter().flat_map(|(tie, _)| [&tie.start, &tie.base]);
    let made_at = reads.made_at(tops, named.flatten().map(String::as_str));
    let began = lately.iter().map(|(tie, _)| {
        let at = |commit: &Option<String>| match commit {
            Some(commit) => made_at.get(commit.as_str()).copied(),
            None => Some(i64::MAX),
        };
        let clock = tie.began.map(|began| began.epoch_ms().div_euclid(1000));
        let map_of = [clock, at(&tie.start), at(&tie.base)].into_iter();
        let map_of = map_of.collect::<Option<Vec<i64>>>();
        Begin {
            map_of: map_of.and_then(|each| each.into_iter().min()),
            stood_at: tie.start.as_ref().and_then(|_| at(&tie.start)),
        }
    });
    began.collect()
}

/// When the first of those that were meant for a concept began. One that does not say is none of them.
fn began_first(began: &[Begin], of: &[Vec<ScopeId>], scopes: &[Scope]) -> Option<i64> {
    let is_concept = |id: &ScopeId| matches!(scopes.get(*id), Some(Scope::Concept(_)));
    let meant = began.iter().zip(of);
    let meant = meant.filter(|(_, ids)| ids.iter().any(is_concept));
    meant.filter_map(|(begin, _)| begin.map_of).min()
}

/// In which round each place was met last, so that no round clears what the one before left.
struct Met {
    round: usize,
    last_in: Figures,
}

/// The tickets merged in the last days, the one merged last first.
fn merged_lately<'a>(
    merged: impl Iterator<Item = (&'a Tie, Moment)>,
    now_ms: i64,
) -> Vec<(&'a Tie, Moment)> {
    let mut lately: Vec<_> = merged.filter(|(_, at)| is_lately(*at, now_ms)).collect();
    lately.sort_unstable_by_key(|(tie, at)| Reverse((*at, tie.number)));
    lately
}

/// The places of the changed files and of the scopes, on the map of today.
struct Places<'a> {
    of_files: Vec<(Option<&'a Belonging>, PartPlace)>,
    of_scopes: Vec<Option<PartPlace>>,
}

impl<'a> Places<'a> {
    /// `on_the_map` was asked of `files`, then of those of `named` that are paths.
    fn of(
        files: &[git_reads::Changed],
        scopes: &[Scope],
        named: &[Option<git_reads::Changed>],
        on_the_map: &'a OnTheMap,
    ) -> Self {
        let mut told = on_the_map.files.iter();
        let mut placed = |file: &git_reads::Changed| {
            let belongs = told.next();
            (belongs, part_of(stands_in(file, belongs)))
        };
        let of_files = files.iter().map(&mut placed).collect();
        let of_scopes = scopes.iter().zip(named).map(|(scope, file)| match scope {
            Scope::Concept(slug) => Some(PartPlace::Concept {
                concept: slug.clone(),
            }),
            Scope::Path(_) | Scope::LostConcept(_) => file.as_ref().map(|file| placed(file).1),
        });
        let of_scopes = of_scopes.collect();
        Self {
            of_files,
            of_scopes,
        }
    }
}

impl Folders for Compared<'_> {
    fn above(&self, part: PartId) -> Option<PartId> {
        self.above.get(part).copied().flatten()
    }

    fn may_lead(&self, from: PartId, to: PartId) -> bool {
        self.folder(to) != Some("") && !self.lies_in(from, to)
    }
}

impl<'a> Compared<'a> {
    /// Asks the map once, of every path the tickets of the last days name. O(files the tickets changed) after
    /// that.
    pub(crate) fn of(
        ties: &'a Ties,
        reads: &Reads,
        map: Option<&AskedMap>,
        tops: &Tops,
        files_now: &FilesNow,
        git_ends: Instant,
        now_ms: i64,
    ) -> Result<Self, MapGone> {
        let merged = ties.tickets.iter().filter_map(|tie| {
            let landed = tie.landed.as_ref()?;
            Some((tie, landed.at))
        });
        let dated = merged.clone().filter_map(|(tie, at)| Some((tie, at?)));
        let lately = merged_lately(dated.clone(), now_ms);

        let names_now = reads.names_on(map);
        let mending = ties.tickets.iter().rev().filter(|tie| tie.mends.is_some());
        let Scopes { each, of, mended } = Scopes::of(lately.iter().map(|(tie, _)| *tie), mending);
        let scopes = each.iter().map(|place| named_now(place, &names_now));
        let scopes: Vec<Scope> = scopes.collect();
        let known = Known::of(ties, &lately);
        let files = known.counting.iter().map(|file| one_file(ties.path(*file)));
        let files: Vec<git_reads::Changed> = files.collect();
        let named = scopes.iter().map(|scope| match scope {
            Scope::Path(path) => known.file_at(path, files_now).map(|path| one_file(&path)),
            Scope::Concept(_) | Scope::LostConcept(_) => None,
        });
        let named: Vec<Option<git_reads::Changed>> = named.collect();
        let asked = files.iter().chain(named.iter().flatten());
        let asked: Vec<&[String]> = asked.map(|file| file.names.as_slice()).collect();
        let given_up = |began: &[Begin]| {
            let map = map?;
            let since = began_first(began, &of, &scopes)?;
            reads.given_up(map, &names_now, since)
        };
        let (began, given_up) = ending_by(Some(git_ends), || {
            let began = began(&lately, reads, tops);
            let given_up = given_up(&began);
            (began, given_up)
        });
        let went_with_another = given_up.iter().flat_map(|given_up| given_up.concepts());
        let went_with_another = went_with_another.map(|slug| Scope::Concept(slug.to_string()));
        let went_with_another: Vec<Scope> = went_with_another.collect();
        let asked_about = scopes.iter().chain(&went_with_another);
        let on_the_map = reads.on_the_map(map, tops, &asked, asked_about);
        if on_the_map.read == MapRead::Unread {
            return Err(MapGone);
        }

        let Places {
            of_files,
            of_scopes,
        } = Places::of(&files, &scopes, &named, &on_the_map);
        let each_place = of_files.iter().map(|(_, place)| place);
        let each_place = with_those_above(each_place.chain(of_scopes.iter().flatten()));
        let id_of = |place: &PartPlace| each_place.binary_search(place).ok();
        let above = each_place.iter().map(|place| id_of(&folder_above(place)?));
        let above: Vec<Option<PartId>> = above.collect();
        let scopes = scopes.into_iter().zip(&of_scopes).map(|(scope, place)| {
            let is_lost = match &scope {
                Scope::LostConcept(_) => true,
                Scope::Concept(slug) => on_the_map.missing.contains(slug),
                Scope::Path(_) => false,
            };
            ScopeNow {
                part: place.as_ref().filter(|_| !is_lost).and_then(id_of),
                is_lost,
                scope,
            }
        });
        let scopes: Vec<ScopeNow> = scopes.collect();
        let mut covering = Covering::of(&scopes);
        covering.knows_what_was(given_up.as_deref(), &on_the_map, tops, files_now);
        let mut by_index: Vec<Option<PlacedFile>> = Vec::new();
        by_index.resize_with(ties.file_count(), || None);
        for ((id, file), (belongs, place)) in known.counting.iter().zip(files).zip(&of_files) {
            if let (Some(at), Some(place)) = (by_index.get_mut(id.index()), id_of(place)) {
                let cites = |it: &Belonging| matches!(it.place, Placing::Concept { .. });
                *at = Some(PlacedFile {
                    may_have_moved: !belongs.is_some_and(cites) && !files_now.has(file.path()),
                    covered_by: covering.of_file(&file, *belongs),
                    was_in: covering.that_had(&file, belongs.is_some_and(cites)),
                    file,
                    place,
                });
            }
        }

        let mut compared = Self {
            lately: Vec::new(),
            mending: Vec::new(),
            mending_untold: mending_untold(&mended, &scopes, on_the_map.read),
            is_any_merged: merged.count() > 0,
            last_merged_at: dated.map(|(_, at)| at).max(),
            names: names_now,
            above,
            places: each_place,
            files: by_index,
            map: on_the_map.read,
        };
        let mut met = Met {
            round: 0,
            last_in: Figures::none(compared.places.len()),
        };
        let lately = lately.into_iter().zip(began).zip(of);
        let given_up = given_up.as_deref();
        let lately =
            lately.map(|(merged, ids)| compared.placed(merged, ids, &scopes, given_up, &mut met));
        compared.lately = lately.collect();
        compared.mending = compared.mending_now(mended, &scopes);
        Ok(compared)
    }

    fn placed(
        &self,
        ((tie, landed_at), begin): ((&'a Tie, Moment), Begin),
        ids: Vec<ScopeId>,
        scopes: &[ScopeNow],
        given_up: Option<&GivenUp>,
        met: &mut Met,
    ) -> Lately<'a> {
        let own: Vec<&ScopeNow> = ids.iter().filter_map(|id| scopes.get(*id)).collect();
        let stands = stands(tie, &own, self.map);
        let is_known = matches!(stands, Stands::Compared | Stands::NotReadable);
        let meant_for = own.iter().filter_map(|now| now.part);
        let mut ticket = Lately {
            tie,
            landed_at,
            stands,
            begin,
            scopes: ids,
            has_known_scope: true,
            has_missed_a_concept: false,
            has_untold: false,
            parts: Parts {
                meant_for: in_order(meant_for.filter(|_| is_known)),
                changed: Vec::new(),
                outside: Vec::new(),
            },
        };
        let is_met = |id: &ScopeId, part: Option<PartId>| {
            let mut files = self.went(&ticket).map(|(file, _)| file);
            files.any(|file| file.covered_by.contains(id) || Some(file.place) == part)
        };
        let is_unknown = |now: &&ScopeNow| match &now.scope {
            Scope::Concept(slug) => {
                let told = given_up.zip(ticket.begin.map_of);
                !told.is_some_and(|(given_up, began)| given_up.tells_of(slug, began))
            }
            Scope::Path(_) | Scope::LostConcept(_) => false,
        };
        let unknown = ticket.scopes.iter().filter_map(|id| {
            let concept = scopes.get(*id).filter(is_unknown)?;
            Some(is_met(id, concept.part))
        });
        let unknown: Vec<bool> = unknown.collect();
        ticket.has_known_scope = unknown.is_empty();
        ticket.has_missed_a_concept = unknown.contains(&false);
        let went = self.went(&ticket);
        let has_untold = went.clone().any(|(_, side)| side == Side::NotTold);
        let changed = self.with_above(went.clone().map(|(file, _)| file.place), met);
        let outside = went.filter(|(_, side)| *side == Side::Outside);
        let outside = self.with_above(outside.map(|(file, _)| file.place), met);
        ticket.has_untold = has_untold;
        ticket.parts.changed = changed;
        ticket.parts.outside = outside;
        ticket
    }

    /// Each of `places` once, and each folder above one of them.
    fn with_above(&self, places: impl Iterator<Item = PartId>, met: &mut Met) -> Vec<PartId> {
        met.round += 1;
        let mut each = Vec::new();
        for place in places {
            // Above one that is there already, all are.
            for place in std::iter::successors(Some(place), |place| self.above(*place)) {
                if met.last_in.put(place, met.round) == met.round {
                    break;
                }
                each.push(place);
            }
        }
        each
    }

    fn lies_in(&self, place: PartId, folder: PartId) -> bool {
        std::iter::successors(Some(place), |place| self.above(*place)).any(|it| it == folder)
    }

    /// Whether a file of `ticket` for which nobody can tell where it lay lies in `to`, or may have.
    pub(super) fn may_have_changed(&self, ticket: &Lately<'_>, to: PartId) -> bool {
        let is_in_it = |(file, side): (&PlacedFile, Side)| {
            side == Side::NotTold && (ticket.has_missed_a_concept || self.lies_in(file.place, to))
        };
        ticket.has_untold && self.went(ticket).any(is_in_it)
    }

    /// The files of `ticket` that count.
    fn went<'b>(
        &'b self,
        ticket: &'b Lately<'_>,
    ) -> impl Iterator<Item = (&'b PlacedFile, Side)> + Clone {
        let files = changed(ticket.tie).iter();
        let files = files.filter_map(|file| self.file(*file));
        files.map(|file| (file, ticket.side_of(file)))
    }

    pub(crate) fn went_to(&self, ticket: &Lately<'_>) -> Went {
        let meant_for: Vec<&str> = (ticket.parts.meant_for.iter())
            .filter_map(|place| self.folder(*place))
            .collect();
        let mut each: HashMap<PartPlace, WentTo> = HashMap::new();
        for side in [Side::Outside, Side::NotOutside] {
            let is_outside = side == Side::Outside;
            let went = self.went(ticket).filter(|(_, its)| *its == side);
            let folders = went.clone().filter_map(|(file, _)| self.folder(file.place));
            let is_too_wide = |folder: &str| {
                meant_for.iter().any(|named| holds(folder, named))
                    && (is_outside || !meant_for.iter().any(|named| holds(named, folder)))
            };
            let folders = together(folders, is_too_wide).into_iter();
            let folders = folders.map(|(folder, files)| {
                let folder = folder.to_string();
                (PartPlace::Folder { folder }, files)
            });
            let mut concepts: HashMap<PartId, usize> = HashMap::new();
            for (file, _) in went.filter(|(file, _)| self.folder(file.place).is_none()) {
                *concepts.entry(file.place).or_default() += 1;
            }
            let concepts = concepts.into_iter();
            let concepts = concepts.map(|(place, files)| (self.place(place), files));
            for (place, files) in folders.chain(concepts) {
                // A place it went to outside its scope as well is told as one outside.
                each.entry(place.clone()).or_insert_with(|| WentTo {
                    place,
                    is_outside,
                    files: count(files),
                });
            }
        }
        let mut went: Vec<WentTo> = each.into_values().collect();
        went.sort_unstable_by(|one, other| {
            let by = |went: &WentTo| (Reverse(went.is_outside), Reverse(went.files));
            by(one)
                .cmp(&by(other))
                .then_with(|| one.place.cmp(&other.place))
        });
        let untold = self.went(ticket).filter(|(_, side)| *side == Side::NotTold);
        Went {
            to: went,
            untold: untold.count(),
        }
    }

    fn folder(&self, place: PartId) -> Option<&str> {
        match self.places.get(place)? {
            PartPlace::Folder { folder } => Some(folder),
            PartPlace::Concept { .. } => None,
        }
    }

    fn file(&self, id: FileId) -> Option<&PlacedFile> {
        self.files.get(id.index())?.as_ref()
    }

    pub(crate) fn place(&self, id: PartId) -> PartPlace {
        let place = self.places.get(id).cloned();
        place.unwrap_or(PartPlace::Folder {
            folder: String::new(),
        })
    }

    pub(crate) fn id_of(&self, place: &PartPlace) -> Option<PartId> {
        self.places.binary_search(place).ok()
    }

    pub(crate) const fn names(&self) -> &NamesNow {
        &self.names
    }

    pub(crate) fn compared(&self) -> impl Iterator<Item = &Lately<'a>> + Clone {
        self.lately.iter().filter(|ticket| ticket.is_compared())
    }

    pub(crate) fn is_map_history_known(&self) -> bool {
        self.compared().all(|ticket| ticket.has_known_scope)
    }

    pub(crate) fn counted(&self) -> Counted {
        Counted::of(
            self.places.len(),
            self.compared().map(|ticket| &ticket.parts),
        )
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

    /// The times each of `tickets` was widened to a place that has a file it changed in `to`, or to `to`
    /// itself. The map is asked for the concepts they were widened to.
    pub(crate) fn widened_into(
        &self,
        to: PartId,
        tickets: &[&Lately<'a>],
        reads: &Reads,
        map: Option<&AskedMap>,
        tops: &Tops,
    ) -> Result<Vec<Vec<usize>>, MapGone> {
        let widened: Vec<Vec<Vec<Scope>>> = tickets
            .iter()
            .map(|ticket| {
                let wider = ticket.tie.wider.iter();
                let named = wider.map(|more| {
                    let places = more.places.iter();
                    places.map(|place| named_now(place, &self.names)).collect()
                });
                named.collect()
            })
            .collect();
        let files_of = tickets.iter().map(|ticket| {
            let files = changed(ticket.tie).iter().copied();
            files.filter(|file| {
                let file = self.file(*file);
                file.is_some_and(|it| {
                    self.lies_in(it.place, to) && ticket.side_of(it) == Side::Outside
                })
            })
        });
        let files_of: Vec<Vec<FileId>> = files_of.map(Iterator::collect).collect();
        let asked: Vec<FileId> = files_of
            .iter()
            .flatten()
            .copied()
            .collect::<HashSet<_>>()
            .into_iter()
            .collect();
        let files = asked.iter().filter_map(|file| self.file(*file));
        let files: Vec<&[String]> = files.map(|one| one.file.names.as_slice()).collect();
        let scopes = widened.iter().flatten().flatten();
        let on_the_map = reads.on_the_map(map, tops, &files, scopes);
        if on_the_map.read == MapRead::Unread {
            return Err(MapGone);
        }
        let belongs: HashMap<FileId, &Belonging> =
            asked.into_iter().zip(&on_the_map.files).collect();
        let to = self.place(to);
        let is_into = |scope: &Scope, files: &[FileId]| {
            let is_named = matches!((scope, &to), (Scope::Concept(slug), PartPlace::Concept { concept }) if slug == concept);
            is_named
                || files.iter().any(|file| {
                    let one = self.file(*file);
                    one.is_some_and(|one| is_in(scope, &one.file, belongs.get(file).copied()))
                })
        };
        let times = widened.iter().zip(&files_of).map(|(wider, files)| {
            let wider = wider.iter().enumerate();
            let into = wider.filter(|(_, places)| places.iter().any(|it| is_into(it, files)));
            into.map(|(at, _)| at).collect()
        });
        Ok(times.collect())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_file_thousands_of_folders_deep_makes_no_place_for_each_of_them() {
        let deep = PartPlace::Folder {
            folder: vec!["a"; 5000].join("/"),
        };
        let places = with_those_above(std::iter::once(&deep));
        assert_eq!(places.len(), DEEPEST + 2);
        assert!(places.contains(&deep));
        let first = PartPlace::Folder {
            folder: "a".to_string(),
        };
        assert!(places.contains(&first));
    }

    /// The paths above a file only narrow down what [`is_in`] is asked of, so they leave none out.
    #[test]
    fn a_file_is_covered_by_each_scope_it_lies_in_and_by_no_other() {
        let scopes = [
            "src/",
            "src",
            "src/pay",
            "src/pay/till.ts",
            "src/pay/till",
            "src/payment/",
            "./",
            "문서/",
            "capabilities/pay",
            "capabilities/coins",
            "capabilities/none",
        ];
        let scopes = scopes.iter().filter_map(|text| Scope::of(text));
        let scopes: Vec<ScopeNow> = scopes
            .map(|scope| ScopeNow {
                scope,
                is_lost: false,
                part: None,
            })
            .collect();
        let covering = Covering::of(&scopes);
        let belongs = Belonging {
            place: Placing::Nowhere,
            lies_in: vec!["capabilities/pay".into()],
            lies_near: vec!["capabilities/coins".into()],
        };
        let korean = confined_files::decomposed_name("문서/가.ts").into_owned();
        for path in ["src/pay/till.ts", "src/pay/tills/a.ts", "top.ts", &korean] {
            for belongs in [None, Some(&belongs)] {
                let file = one_file(path);
                let is_all =
                    |now: &ScopeNow| matches!(&now.scope, Scope::Path(path) if path == "./");
                // All of the repository is no scope to compare with, so no file is asked about it.
                let each = scopes.iter().enumerate().filter(|(_, now)| !is_all(now));
                let expected: Vec<ScopeId> = each
                    .filter(|(_, now)| is_in(&now.scope, &file, belongs))
                    .map(|(id, _)| id)
                    .collect();
                let mut told = covering.of_file(&file, belongs);
                told.sort_unstable();
                assert_eq!(told, expected, "{path}");
            }
        }
    }
}
