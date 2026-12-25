//! The look through a picked folder: its projects first, then what each says of itself.

use std::collections::{HashMap, HashSet, VecDeque};
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::AtomicBool;
use std::time::{Duration, Instant};

use confined_files::{EntryKind, ProbeFolder};
use folder_answers::picked_folder::MAP_PLACES;

use crate::answer::{Ended, Facts, Found, Look, Project, Stage};
use crate::apart::tell_apart;
use crate::asking::{Asker, Disk, NoAnswer, folders_above};
use crate::git_files::{LeadsTo, leads_to, repository_of};
use crate::kept::Sighting;
use crate::names::NamesIn;
use crate::opened::above;
use crate::project_facts::{Read, Signs, below, read_facts};

/// A project stands at most this many folders below the picked one.
const DEEPEST: usize = 4;
const MOST_FOLDERS: u32 = 20_000;
/// The `.git` of a worktree is one line.
const GIT_LINE_BYTES: u64 = 4 * 1024;
/// How often a look says what it found so far.
const TELL_EVERY: Duration = Duration::from_millis(150);

/// What a look goes by.
pub struct Looking {
    pub folder: PathBuf,
    /// The person's own folder: a repository of their settings there takes in nothing below it.
    pub home: Option<PathBuf>,
    pub now_ms: i64,
    /// Set by whoever wants the look to end with what it has.
    pub is_stopped: Arc<AtomicBool>,
    /// The person chose among its projects before, so the look never decides for them.
    pub is_chosen_before: bool,
}

/// What a look knows: what it tells, and where each project stands.
#[derive(Debug, Clone)]
pub struct Looked {
    pub look: Look,
    pub(crate) sightings: Vec<Sighting>,
    /// Every folder that let itself be looked at was.
    pub(crate) is_whole: bool,
}

impl Looked {
    const fn only(look: Look) -> Self {
        Self {
            look,
            sightings: Vec::new(),
            is_whole: false,
        }
    }
}

/// Looks through the folder and tells `hear` what is known each time it is worth drawing. The last
/// answer is the one returned. O(folders down to four levels, at most 20,000), and for each project a
/// fixed number of listings below it and of reads.
pub fn look_in(looking: &Looking, hear: &mut dyn FnMut(&Looked)) -> Looked {
    // Opening it asks the disk too, which may hang as any other question.
    let mut opening = Asker::new(Arc::new(Unopened), Arc::clone(&looking.is_stopped));
    let folder = looking.folder.clone();
    let disk = match opening.ask(move |_: &Unopened| ProbeFolder::open(&folder)) {
        Ok(Ok(disk)) => disk,
        Ok(Err(error)) if error.kind() == ErrorKind::PermissionDenied => {
            return Looked::only(Look::Refused);
        }
        _ => return Looked::only(Look::Gone),
    };
    let top = disk.path().to_path_buf();
    look_on(Arc::new(disk), &top, looking, hear)
}

/// Stands for the disk while no folder of it is open.
struct Unopened;

impl Disk for Unopened {
    fn list_at(&self, _: &str) -> std::io::Result<Vec<confined_files::ProbeEntry>> {
        Err(ErrorKind::NotFound.into())
    }
    fn kind_at(&self, _: &str) -> std::io::Result<Option<EntryKind>> {
        Ok(None)
    }
    fn ends_at(&self, _: &str, _: u64, _: u64) -> std::io::Result<confined_files::ProbedEnds> {
        Err(ErrorKind::NotFound.into())
    }
    fn is_cloud_at(&self, _: &str) -> bool {
        false
    }
}

pub(crate) fn look_on<D: Disk + ?Sized + 'static>(
    disk: Arc<D>,
    top: &Path,
    looking: &Looking,
    hear: &mut dyn FnMut(&Looked),
) -> Looked {
    let mut asker = Asker::new(disk, Arc::clone(&looking.is_stopped));
    let own_top = top.to_path_buf();
    let (names, is_checkout) = match asker.ask(move |disk| seen_in(disk, &own_top, "")) {
        Ok(Seen::Names { names, git }) => (names, git.is_some()),
        Ok(Seen::Refused) => return Looked::only(Look::Refused),
        Err(NoAnswer::Stopped) => {
            let found = Found::nothing_yet(Stage::Done {
                ended: Ended::Stopped,
            });
            return Looked::only(Look::Nothing { found });
        }
        Ok(Seen::InTheCloud | Seen::Gone | Seen::Unread) | Err(_) => {
            return Looked::only(Look::Gone);
        }
    };
    if looking.is_chosen_before {
        let mut walk = Walk::new(top, looking.now_ms, names, hear);
        walk.go_through(&mut asker);
        return walk.answer_all(&mut asker);
    }
    let is_opened_before = names.has_records
        || asker
            .ask(|disk| MAP_PLACES.iter().any(|place| holds_records(disk, place)))
            .unwrap_or(false);
    if is_checkout || is_opened_before {
        return Looked::only(Look::Whole);
    }
    if let Some(project) = project_around(&mut asker, top, looking.home.as_deref()) {
        return Looked::only(project);
    }
    let mut walk = Walk::new(top, looking.now_ms, names, hear);
    walk.go_through(&mut asker);
    walk.answer(&mut asker)
}

/// The nearest folder above that is a repository's checkout, up to the person's own folder. Each is
/// asked for the kind of its `.git` alone.
fn project_around<D: Disk + ?Sized + 'static>(
    asker: &mut Asker<D>,
    top: &Path,
    home: Option<&Path>,
) -> Option<Look> {
    let (top, home) = (top.to_path_buf(), home.map(Path::to_path_buf));
    let found = asker
        .ask(move |_| {
            // The picked folder has its real path, and a home may be named through a link.
            let home = home.map(|home| match ProbeFolder::open(&home) {
                Ok(home) => home.path().to_path_buf(),
                Err(_) => home,
            });
            top.ancestors()
                .skip(1)
                .take_while(|above| Some(*above) != home.as_deref() && above.parent().is_some())
                .find(|above| ProbeFolder::open(above).is_ok_and(|above| is_checkout(&above)))
                .map(Path::to_path_buf)
        })
        .ok()??;
    Some(Look::Inside {
        name: name_of(&found),
        path: found.to_string_lossy().into_owned(),
    })
}

fn is_checkout<D: Disk + ?Sized>(disk: &D) -> bool {
    disk.kind(".git") == Some(EntryKind::File) || is_repository(disk, ".git")
}

/// One that is only in the cloud is taken for one by its name.
fn is_repository<D: Disk + ?Sized>(disk: &D, git: &str) -> bool {
    disk.kind(git) == Some(EntryKind::Directory)
        && (disk.is_only_in_the_cloud(git)
            || disk.kind(&below(git, "HEAD")) == Some(EntryKind::File))
}

pub(crate) fn name_of(path: &Path) -> String {
    path.file_name()
        .map_or_else(String::new, |name| name.to_string_lossy().into_owned())
}

fn holds_records<D: Disk + ?Sized>(disk: &D, place: &str) -> bool {
    disk.list(place)
        .is_ok_and(|entries| NamesIn::of(&entries).has_records)
}

/// Where a folder's repository stands.
#[derive(Debug, Clone, PartialEq, Eq)]
enum GitAt {
    /// Below the picked folder, so it may be read.
    Here(String),
    /// A linked worktree of `repository`, whose own folder is at `git` where it may be read.
    WorktreeOf {
        repository: PathBuf,
        git: Option<String>,
    },
    /// Outside the picked folder, which is not looked at, or only in the cloud.
    Elsewhere,
}

impl GitAt {
    fn to_read(&self) -> Option<&str> {
        match self {
            Self::Here(git) => Some(git),
            Self::WorktreeOf { git, .. } => git.as_deref(),
            Self::Elsewhere => None,
        }
    }
}

enum Seen {
    Names {
        names: NamesIn,
        git: Option<GitAt>,
    },
    Refused,
    InTheCloud,
    Gone,
    /// Its disk answered with an error.
    Unread,
}

fn seen_in<D: Disk + ?Sized>(disk: &D, top: &Path, folder: &str) -> Seen {
    // Listing a folder that is only in the cloud would download it.
    if disk.is_only_in_the_cloud(folder) {
        return Seen::InTheCloud;
    }
    match disk.list(folder) {
        Ok(entries) => {
            let names = NamesIn::of(&entries);
            let git = names
                .has_git_entry
                .then(|| git_at(disk, top, folder))
                .flatten();
            Seen::Names { names, git }
        }
        Err(error) => match error.kind() {
            ErrorKind::PermissionDenied => Seen::Refused,
            ErrorKind::NotFound => Seen::Gone,
            _ => Seen::Unread,
        },
    }
}

/// `None` where `.git` is neither a repository nor the line of one, as an empty folder of that name.
fn git_at<D: Disk + ?Sized>(disk: &D, top: &Path, folder: &str) -> Option<GitAt> {
    let git = below(folder, ".git");
    match disk.kind(&git)? {
        EntryKind::Directory => is_repository(disk, &git).then_some(GitAt::Here(git)),
        EntryKind::File if disk.is_only_in_the_cloud(&git) => Some(GitAt::Elsewhere),
        EntryKind::File => {
            let line = disk.ends(&git, GIT_LINE_BYTES, 0).ok()?;
            match leads_to(&place_of(top, folder), &line.head) {
                LeadsTo::WorktreeOf { git } => {
                    let repository = repository_of(&git).to_path_buf();
                    let git = folder_below(top, &git);
                    let is_there = git.as_deref().is_none_or(|git| is_repository(disk, git));
                    is_there.then_some(GitAt::WorktreeOf { repository, git })
                }
                LeadsTo::At(place) => match folder_below(top, &place) {
                    Some(git) => is_repository(disk, &git).then_some(GitAt::Here(git)),
                    None => Some(GitAt::Elsewhere),
                },
                LeadsTo::Nowhere => None,
            }
        }
        _ => None,
    }
}

/// `place` as a path below `top` with `/`.
fn folder_below(top: &Path, place: &Path) -> Option<String> {
    let parts = place.strip_prefix(top).ok()?.components();
    let parts: Vec<_> = parts
        .map(|part| part.as_os_str().to_string_lossy())
        .collect();
    (!parts.is_empty()).then(|| parts.join("/"))
}

/// Something found below the picked folder that may be a project.
struct Candidate {
    folder: String,
    git: Option<GitAt>,
    is_here: bool,
}

struct Walk<'a> {
    top: &'a Path,
    now_ms: i64,
    names: NamesIn,
    pending: VecDeque<String>,
    candidates: Vec<Candidate>,
    documents: usize,
    /// Folders whose own folders are deeper than the look goes.
    deepest: Vec<String>,
    /// Folders whose disk answered with an error.
    unread: u32,
    facts: HashMap<String, Read>,
    found: Found,
    sightings: Vec<Sighting>,
    hear: &'a mut dyn FnMut(&Looked),
    told_at: Instant,
    ended: Ended,
}

impl<'a> Walk<'a> {
    fn new(top: &'a Path, now_ms: i64, names: NamesIn, hear: &'a mut dyn FnMut(&Looked)) -> Self {
        Self {
            top,
            now_ms,
            pending: names.folders.iter().cloned().collect(),
            documents: names.documents,
            names,
            candidates: Vec::new(),
            deepest: Vec::new(),
            unread: 0,
            facts: HashMap::new(),
            found: Found {
                looked: 1,
                ..Found::nothing_yet(Stage::Names)
            },
            sightings: Vec::new(),
            hear,
            told_at: Instant::now(),
            ended: Ended::Whole,
        }
    }

    fn go_through<D: Disk + ?Sized + 'static>(&mut self, asker: &mut Asker<D>) {
        while let Some(folder) = self.pending.pop_front() {
            if self.found.looked >= MOST_FOLDERS {
                self.ended = Ended::TooMany;
                break;
            }
            let (top, place) = (self.top.to_path_buf(), folder.clone());
            match asker.ask(move |disk| seen_in(disk, &top, &place)) {
                Ok(seen) => self.take(&folder, seen),
                Err(NoAnswer::Late) => {}
                Err(why) => {
                    self.ended = ended_by(why);
                    break;
                }
            }
            self.found.slow = asker.left_behind + self.unread;
            self.tell_in_time();
        }
    }

    fn take(&mut self, folder: &str, seen: Seen) {
        self.found.looked += 1;
        let mut keep = |git, is_here| {
            let folder = folder.to_string();
            self.candidates.push(Candidate {
                folder,
                git,
                is_here,
            });
        };
        let names = match seen {
            Seen::Names { git: Some(git), .. } => return keep(Some(git), true),
            Seen::InTheCloud => return keep(None, false),
            Seen::Refused => {
                self.found.refused += 1;
                return;
            }
            Seen::Unread => {
                self.unread += 1;
                return;
            }
            Seen::Gone => return,
            Seen::Names { names, git: None } => names,
        };
        if names.is_code() {
            keep(None, true);
        }
        self.documents += names.documents;
        if folder.split('/').count() < DEEPEST {
            let inside = names.folders.iter().map(|name| below(folder, name));
            self.pending.extend(inside);
        } else if !names.folders.is_empty() {
            self.deepest.push(folder.to_string());
        }
    }

    fn read_all_facts<D: Disk + ?Sized + 'static>(&mut self, asker: &mut Asker<D>) {
        self.found.stage = Stage::Facts;
        self.tell();
        for (folder, git) in self.to_read() {
            let (now_ms, place) = (self.now_ms, folder.clone());
            match asker.ask(move |disk| read_facts(disk, &place, git.as_deref(), now_ms)) {
                Ok(read) => {
                    self.facts.insert(folder, read);
                }
                Err(NoAnswer::Late) => {}
                Err(why) => {
                    self.ended = ended_by(why);
                    break;
                }
            }
            self.found.slow = asker.left_behind + self.unread;
            self.tell_in_time();
        }
    }

    /// The projects on this disk, each with the place of its repository where that may be read.
    fn to_read(&self) -> Vec<(String, Option<String>)> {
        let listed: HashSet<&str> = self
            .found
            .projects
            .iter()
            .map(|p| p.path.as_str())
            .collect();
        self.candidates
            .iter()
            .filter(|one| one.is_here)
            .filter(|one| {
                listed.contains(place_of(self.top, &one.folder).to_string_lossy().as_ref())
            })
            .map(|one| {
                let git = one.git.as_ref().and_then(GitAt::to_read);
                (one.folder.clone(), git.map(str::to_string))
            })
            .collect()
    }

    /// The projects as they stand now. A worktree goes into its repository, also one whose repository
    /// lies outside the picked folder or has no checkout. A guess that holds a repository is only a
    /// folder, and then what it holds may be projects; in one that stays, it is part of it.
    /// O(candidates).
    fn gather(&mut self) {
        let mut projects: Vec<Project> = Vec::with_capacity(self.candidates.len());
        let mut signs: Vec<Signs> = Vec::with_capacity(self.candidates.len());
        let signs_of = |one: &Candidate| {
            let read = self.facts.get(&one.folder);
            read.map_or_else(Signs::default, |read| read.signs.clone())
        };
        let mut at: HashMap<PathBuf, usize> = HashMap::new();
        // A build file at the top makes it one project, but not above two repositories.
        let repositories = self.candidates.iter().filter(|one| one.git.is_some());
        let is_top_a_project = self.names.has_build_file && repositories.count() < 2;
        let holders: HashSet<&str> = self
            .candidates
            .iter()
            .filter(|one| one.git.is_some())
            .flat_map(|one| folders_above(&one.folder))
            .collect();
        let mut guesses: HashSet<&str> = HashSet::new();
        let is_worktree = |one: &&Candidate| matches!(one.git, Some(GitAt::WorktreeOf { .. }));
        let paths: Vec<PathBuf> = (self.candidates.iter())
            .map(|one| place_of(self.top, &one.folder))
            .collect();
        let with_paths = || self.candidates.iter().zip(&paths);
        for (one, path) in with_paths().filter(|(one, _)| !is_worktree(one)) {
            // The outer of two was found first.
            if one.git.is_none() && one.is_here {
                let is_part = is_top_a_project
                    || folders_above(&one.folder).any(|above| guesses.contains(above));
                if is_part || holders.contains(one.folder.as_str()) {
                    continue;
                }
                guesses.insert(&one.folder);
            }
            if let Some(GitAt::Here(git)) = &one.git {
                at.insert(place_of(self.top, git), projects.len());
            }
            at.insert(path.clone(), projects.len());
            projects.push(self.project(one, path));
            signs.push(signs_of(one));
        }
        for (one, path) in with_paths().filter(|(one, _)| is_worktree(one)) {
            let Some(GitAt::WorktreeOf { repository, .. }) = &one.git else {
                continue;
            };
            if let Some(project) = at
                .get(repository)
                .and_then(|index| projects.get_mut(*index))
            {
                project.worktrees += 1;
                continue;
            }
            at.insert(repository.clone(), projects.len());
            projects.push(self.project(one, path));
            signs.push(signs_of(one));
        }
        // What lies deep in a project is part of it.
        self.found.is_deeper = !is_top_a_project
            && (self.deepest.iter())
                .any(|deep| !in_and_above(deep).any(|above| guesses.contains(above)));
        tell_apart(&mut projects, &signs, self.now_ms);
        self.sightings = (projects.iter().zip(&signs))
            .map(|(project, signs)| Sighting {
                path: PathBuf::from(&project.path),
                mark: signs.mark,
                is_by_hand: false,
            })
            .collect();
        self.found.projects = projects;
    }

    fn project(&self, one: &Candidate, path: &Path) -> Project {
        let read = self.facts.get(&one.folder);
        Project {
            name: name_of(path),
            path: path.to_string_lossy().into_owned(),
            above: one
                .folder
                .rsplit_once('/')
                .map_or_else(String::new, |(above, _)| above.to_string()),
            has_git: one.git.is_some(),
            worktrees: 0,
            is_here: one.is_here,
            is_ticked: false,
            facts: read.map_or(Facts::NotRead, facts_of),
        }
    }

    fn tell_in_time(&mut self) {
        if self.told_at.elapsed() >= TELL_EVERY {
            self.tell();
        }
    }

    /// A folder that holds one project, or none, is no question to the person, so nothing is told yet.
    fn tell(&mut self) {
        self.gather();
        self.told_at = Instant::now();
        if self.found.projects.len() > 1 {
            let looked = Looked {
                look: Look::Several {
                    found: self.found.clone(),
                },
                sightings: self.sightings.clone(),
                is_whole: false,
            };
            (self.hear)(&looked);
        }
    }

    /// Decides for the person only what a look that saw everything can decide.
    fn answer<D: Disk + ?Sized + 'static>(mut self, asker: &mut Asker<D>) -> Looked {
        self.gather();
        // Of a checkout whose repository lies elsewhere nothing is known.
        let is_known = |one: &Candidate| one.git != Some(GitAt::Elsewhere);
        let is_known = self.candidates.iter().all(is_known);
        let opens_as_it_is = self.names.is_code() || self.names.is_empty || self.documents > 0;
        let is_to_the_end = self.ended == Ended::Whole && self.found.slow == 0;
        let is_all_seen = is_to_the_end && self.found.refused == 0 && !self.found.is_deeper;
        match self.found.projects.as_slice() {
            // Documents may lie as deep as they like: a folder of them opens as it always did.
            [] if opens_as_it_is && is_to_the_end && self.found.refused == 0 => {
                return Looked::only(Look::Whole);
            }
            [_] if opens_as_it_is && is_all_seen => return Looked::only(Look::Whole),
            [one] if is_all_seen && is_known && one.is_here => {
                return Looked::only(Look::One {
                    path: one.path.clone(),
                });
            }
            _ => {}
        }
        self.answer_all(asker)
    }

    /// Everything that was found, whatever it is.
    fn answer_all<D: Disk + ?Sized + 'static>(mut self, asker: &mut Asker<D>) -> Looked {
        self.gather();
        if matches!(self.ended, Ended::Whole | Ended::TooMany) {
            self.read_all_facts(asker);
            self.gather();
        }
        self.found.stage = Stage::Done { ended: self.ended };
        let is_whole = self.ended == Ended::Whole && self.found.slow == 0;
        Looked {
            look: Look::of(self.found),
            sightings: self.sightings,
            is_whole,
        }
    }
}

/// A project the person named themselves.
pub(crate) struct Alone {
    pub(crate) project: Project,
    pub(crate) sighting: Sighting,
}

/// What stands at `place`, for the list of the folder `top`; `None` where no folder can be listed.
pub(crate) fn look_alone(place: &Path, top: &Path, now_ms: i64) -> Option<Alone> {
    let mut opening = Asker::new(Arc::new(Unopened), Arc::default());
    let own_place = place.to_path_buf();
    let (git, read) = opening
        .ask(move |_: &Unopened| {
            let disk = ProbeFolder::open(&own_place).ok()?;
            let own_place = disk.path().to_path_buf();
            let Seen::Names { git, .. } = seen_in(&disk, &own_place, "") else {
                return None;
            };
            let to_read = git.as_ref().and_then(GitAt::to_read);
            let read = read_facts(&disk, "", to_read, now_ms);
            Some((git, read))
        })
        .ok()??;
    Some(Alone {
        project: Project {
            name: name_of(place),
            path: place.to_string_lossy().into_owned(),
            above: above(top, place),
            has_git: git.is_some(),
            worktrees: 0,
            is_here: true,
            is_ticked: true,
            facts: facts_of(&read),
        },
        sighting: Sighting {
            path: place.to_path_buf(),
            mark: read.signs.mark,
            is_by_hand: true,
        },
    })
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Standing {
    There,
    Gone,
    /// Its disk gave no answer, or is not attached.
    Unknown,
}

/// Whether a folder stands at each of `places`, which belong to the choice in `top`.
pub(crate) fn standing(places: Vec<PathBuf>, top: &Path) -> HashMap<PathBuf, Standing> {
    let mut asker = Asker::new(Arc::new(Unopened), Arc::default());
    let ask = |place: PathBuf| {
        let (at, own_top) = (place.clone(), top.to_path_buf());
        let answer = asker.ask(move |_: &Unopened| stands_at(&at, &own_top));
        (place, answer.unwrap_or(Standing::Unknown))
    };
    places.into_iter().map(ask).collect()
}

/// Whether the name at `path` is a folder itself, and no link to one.
fn is_folder(path: &Path) -> std::io::Result<bool> {
    let (Some(above), Some(name)) = (path.parent(), path.file_name()) else {
        return ProbeFolder::open(path).map(|_| true);
    };
    let facts = ProbeFolder::open(above)?.facts(&name.to_string_lossy())?;
    let facts = facts.ok_or(ErrorKind::NotFound)?;
    Ok(facts.kind == EntryKind::Directory)
}

/// A disk that is not attached takes the folders above with it, so a place is gone only where one that
/// holds the picked folder, or lies in it, still stands.
fn stands_at(place: &Path, top: &Path) -> Standing {
    match is_folder(place) {
        Ok(true) => Standing::There,
        Ok(false) => Standing::Gone,
        Err(error) if error.kind() != ErrorKind::NotFound => Standing::Unknown,
        Err(_) => {
            let mut above = place.ancestors().skip(1);
            let left = above.find(|above| is_folder(above).is_ok_and(|is_folder| is_folder));
            match left {
                Some(left) if left.starts_with(top) || top.starts_with(left) => Standing::Gone,
                _ => Standing::Unknown,
            }
        }
    }
}

fn facts_of(read: &Read) -> Facts {
    Facts::Read {
        language: read.language,
        worked: read.worked,
        has_map: read.has_map,
        copy_of: None,
    }
}

fn in_and_above(folder: &str) -> impl Iterator<Item = &str> {
    folders_above(folder).chain(std::iter::once(folder))
}

const fn ended_by(why: NoAnswer) -> Ended {
    match why {
        NoAnswer::Stopped => Ended::Stopped,
        NoAnswer::Late | NoAnswer::GivenUp => Ended::TooSlow,
    }
}

fn place_of(top: &Path, folder: &str) -> PathBuf {
    folder
        .split('/')
        .filter(|part| !part.is_empty())
        .fold(top.to_path_buf(), |place, part| place.join(part))
}

#[cfg(test)]
mod tests {
    use std::io;

    use confined_files::{ProbeEntry, ProbedEnds};

    use super::*;

    /// A disk whose folders named `hangs…` give no answer.
    struct Slow {
        top: Vec<String>,
    }

    impl Disk for Slow {
        fn list_at(&self, folder: &str) -> io::Result<Vec<ProbeEntry>> {
            Self::assert_is_not_downloaded(folder);
            if folder.starts_with("hangs") {
                std::thread::park();
            }
            let names: Vec<String> = match folder {
                "" => self.top.clone(),
                shop if shop.starts_with("shop") => vec![".git".into()],
                "partly" => vec![".git".into(), "src".into(), "docs".into()],
                "partly/.git/worktrees" => vec!["fix".into()],
                _ => Vec::new(),
            };
            let entry = |name| ProbeEntry {
                name,
                is_directory: true,
            };
            Ok(names.into_iter().map(entry).collect())
        }
        fn kind_at(&self, path: &str) -> io::Result<Option<EntryKind>> {
            if path == "broken" {
                return Err(io::ErrorKind::Other.into());
            }
            let is_file = path.ends_with("HEAD");
            Ok(Some(if is_file {
                EntryKind::File
            } else {
                EntryKind::Directory
            }))
        }
        fn ends_at(&self, file: &str, _: u64, _: u64) -> io::Result<ProbedEnds> {
            Self::assert_is_not_downloaded(file);
            Err(io::ErrorKind::NotFound.into())
        }
        fn is_cloud_at(&self, path: &str) -> bool {
            Self::IN_THE_CLOUD.contains(&path)
        }
    }

    impl Slow {
        const IN_THE_CLOUD: [&str; 4] = [
            "cloud",
            "partly/src",
            "partly/docs",
            "partly/.git/worktrees/fix",
        ];

        /// A question that panics is one that gave no answer, and is counted as such.
        fn assert_is_not_downloaded(path: &str) {
            let mut on_the_way = folders_above(path).chain(std::iter::once(path));
            assert!(!on_the_way.any(|one| Self::IN_THE_CLOUD.contains(&one)));
        }
    }

    fn look(top: Vec<String>) -> Found {
        let looking = Looking {
            folder: PathBuf::from("/picked"),
            home: Some(PathBuf::from("/")),
            now_ms: 0,
            is_stopped: Arc::new(AtomicBool::new(false)),
            is_chosen_before: false,
        };
        match look_on(
            Arc::new(Slow { top }),
            &looking.folder,
            &looking,
            &mut |_| {},
        )
        .look
        {
            Look::Several { found } | Look::Nothing { found } => found,
            other => panic!("it was decided for the person: {other:?}"),
        }
    }

    fn with_shops(others: impl Iterator<Item = String>) -> Vec<String> {
        ["shop-a".to_string(), "shop-b".into()]
            .into_iter()
            .chain(others)
            .collect()
    }

    #[test]
    fn a_folder_that_gives_no_answer_is_passed_over_and_counted() {
        let found = look(with_shops(std::iter::once("hangs".into())));
        let ended = Ended::Whole;
        assert_eq!(found.projects.len(), 2);
        assert_eq!((found.slow, found.stage), (1, Stage::Done { ended }));
    }

    #[test]
    fn a_folder_whose_disk_answers_with_an_error_is_counted_too() {
        let found = look(vec!["broken".into(), "shop".into()]);
        assert_eq!((found.projects.len(), found.slow), (1, 1));
    }

    #[test]
    fn a_disk_that_answers_nothing_ends_the_look_with_what_it_has() {
        let hanging = (0..20).map(|index| format!("hangs-{index}"));
        let mut top = with_shops(hanging);
        top.push("shop-c".into());
        let found = look(top);
        let ended = Ended::TooSlow;
        assert_eq!(found.stage, Stage::Done { ended });
        assert_eq!(found.slow, crate::asking::MOST_LEFT_BEHIND);
    }

    #[test]
    fn a_look_ends_at_its_most_folders_and_says_so() {
        let many = (0..=MOST_FOLDERS).map(|index| format!("shop{index}"));
        let found = look(many.collect());
        let ended = Ended::TooMany;
        assert_eq!(found.stage, Stage::Done { ended });
        assert_eq!(found.looked, MOST_FOLDERS);
        assert!(found.projects.iter().all(|one| one.facts != Facts::NotRead));
    }

    #[test]
    fn what_a_project_keeps_only_in_the_cloud_is_neither_listed_nor_read() {
        let found = look(with_shops(std::iter::once("partly".into())));
        assert_eq!((found.projects.len(), found.slow), (3, 0));
        assert!(found.projects.iter().all(|one| one.has_git));
    }

    #[test]
    fn a_folder_only_in_the_cloud_is_named_and_neither_listed_nor_ticked() {
        let found = look(with_shops(std::iter::once("cloud".into())));
        let cloud = found.projects.iter().find(|one| one.name == "cloud");
        assert!(
            cloud.is_some_and(|one| !one.is_here && !one.is_ticked && one.facts == Facts::NotRead)
        );
    }
}
