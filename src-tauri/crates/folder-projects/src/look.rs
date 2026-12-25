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
use crate::asking::{Asker, Disk, NoAnswer};
use crate::git_files::{LeadsTo, leads_to};
use crate::names::NamesIn;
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
}

/// Looks through the folder and tells `hear` what is known each time it is worth drawing. The last
/// answer is the one returned. O(folders down to four levels, at most 20,000), and for each project a
/// fixed number of reads.
pub fn look_in(looking: &Looking, hear: &mut dyn FnMut(&Look)) -> Look {
    // Opening it asks the disk too, which may hang as any other question.
    let mut opening = Asker::new(Arc::new(Unopened), Arc::clone(&looking.is_stopped));
    let folder = looking.folder.clone();
    let disk = match opening.ask(move |_: &Unopened| ProbeFolder::open(&folder)) {
        Ok(Ok(disk)) => disk,
        Ok(Err(error)) if error.kind() == ErrorKind::PermissionDenied => return Look::Refused,
        _ => return Look::Gone,
    };
    let top = disk.path().to_path_buf();
    look_on(Arc::new(disk), &top, looking, hear)
}

/// Stands for the disk while no folder of it is open.
struct Unopened;

impl Disk for Unopened {
    fn list(&self, _: &str) -> std::io::Result<Vec<confined_files::ProbeEntry>> {
        Err(ErrorKind::NotFound.into())
    }
    fn kind(&self, _: &str) -> Option<EntryKind> {
        None
    }
    fn ends(&self, _: &str, _: u64, _: u64) -> std::io::Result<confined_files::ProbedEnds> {
        Err(ErrorKind::NotFound.into())
    }
    fn is_only_in_the_cloud(&self, _: &str) -> bool {
        false
    }
}

pub(crate) fn look_on<D: Disk + ?Sized + 'static>(
    disk: Arc<D>,
    top: &Path,
    looking: &Looking,
    hear: &mut dyn FnMut(&Look),
) -> Look {
    let mut asker = Asker::new(disk, Arc::clone(&looking.is_stopped));
    let own_top = top.to_path_buf();
    let (names, is_checkout) = match asker.ask(move |disk| seen_in(disk, &own_top, "")) {
        Ok(Seen::Names { names, git }) => (names, git.is_some()),
        Ok(Seen::Refused) => return Look::Refused,
        Err(NoAnswer::Stopped) => return Look::Nothing { looked: 0 },
        Ok(Seen::InTheCloud | Seen::Gone) | Err(_) => return Look::Gone,
    };
    let is_opened_before = names.has_records
        || asker
            .ask(|disk| MAP_PLACES.iter().any(|place| holds_records(disk, place)))
            .unwrap_or(false);
    if is_checkout || is_opened_before {
        return Look::Whole;
    }
    if let Some(project) = project_around(&mut asker, top, looking.home.as_deref()) {
        return project;
    }
    let mut walk = Walk::new(top, looking.now_ms, names, hear);
    walk.go_through(&mut asker);
    walk.answer(&mut asker)
}

/// The nearest folder above that is a repository's checkout, up to the person's own folder.
fn project_around<D: Disk + ?Sized + 'static>(
    asker: &mut Asker<D>,
    top: &Path,
    home: Option<&Path>,
) -> Option<Look> {
    let above = top
        .ancestors()
        .skip(1)
        .take_while(|above| Some(*above) != home && above.parent().is_some())
        .map(Path::to_path_buf)
        .collect::<Vec<_>>();
    let found = asker
        .ask(move |_| {
            above.into_iter().find(|above| {
                ProbeFolder::open(above)
                    .is_ok_and(|above| above.has_file(".git") || above.has_file(".git/HEAD"))
            })
        })
        .ok()??;
    Some(Look::Inside {
        name: name_of(&found),
        path: found.to_string_lossy().into_owned(),
    })
}

fn name_of(path: &Path) -> String {
    path.file_name()
        .map_or_else(String::new, |name| name.to_string_lossy().into_owned())
}

fn holds_records<D: Disk + ?Sized>(disk: &D, place: &str) -> bool {
    disk.kind(place) == Some(EntryKind::Directory)
        && disk
            .list(place)
            .is_ok_and(|entries| NamesIn::of(&entries).has_records)
}

/// Where a folder's repository stands.
#[derive(Debug, Clone, PartialEq, Eq)]
enum GitAt {
    /// Below the picked folder, so it may be read.
    Here(String),
    WorktreeOf(PathBuf),
    /// Outside the picked folder, which is not looked at.
    Elsewhere,
}

enum Seen {
    Names { names: NamesIn, git: Option<GitAt> },
    Refused,
    InTheCloud,
    Gone,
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
        Err(error) if error.kind() == ErrorKind::PermissionDenied => Seen::Refused,
        Err(_) => Seen::Gone,
    }
}

/// `None` where `.git` is neither a repository nor the line of one, as an empty folder of that name.
fn git_at<D: Disk + ?Sized>(disk: &D, top: &Path, folder: &str) -> Option<GitAt> {
    let git = below(folder, ".git");
    match disk.kind(&git)? {
        EntryKind::Directory => {
            let is_repository = disk.is_only_in_the_cloud(&git)
                || disk.kind(&below(&git, "HEAD")) == Some(EntryKind::File);
            is_repository.then_some(GitAt::Here(git))
        }
        EntryKind::File => {
            let line = disk.ends(&git, GIT_LINE_BYTES, 0).ok()?;
            match leads_to(&place_of(top, folder), &line.head) {
                LeadsTo::WorktreeOf(repository) => Some(GitAt::WorktreeOf(repository)),
                LeadsTo::Below(place) => Some(GitAt::Here(below(folder, &place))),
                LeadsTo::AnotherRepository => Some(GitAt::Elsewhere),
                LeadsTo::Nowhere => None,
            }
        }
        _ => None,
    }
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
    /// Folders to look at, each with whether a project without Git holds it.
    pending: VecDeque<(String, bool)>,
    candidates: Vec<Candidate>,
    documents: usize,
    facts: HashMap<String, Read>,
    found: Found,
    hear: &'a mut dyn FnMut(&Look),
    told_at: Instant,
    ended: Ended,
}

impl<'a> Walk<'a> {
    fn new(top: &'a Path, now_ms: i64, names: NamesIn, hear: &'a mut dyn FnMut(&Look)) -> Self {
        Self {
            top,
            now_ms,
            pending: names
                .folders
                .iter()
                .map(|name| (name.clone(), false))
                .collect(),
            documents: names.documents,
            names,
            candidates: Vec::new(),
            facts: HashMap::new(),
            found: Found {
                projects: Vec::new(),
                stage: Stage::Names,
                looked: 1,
                refused: 0,
                slow: 0,
                is_deeper: false,
            },
            hear,
            told_at: Instant::now(),
            ended: Ended::Whole,
        }
    }

    fn go_through<D: Disk + ?Sized + 'static>(&mut self, asker: &mut Asker<D>) {
        while let Some((folder, is_in_a_guess)) = self.pending.pop_front() {
            if self.found.looked >= MOST_FOLDERS {
                self.ended = Ended::TooMany;
                break;
            }
            let (top, place) = (self.top.to_path_buf(), folder.clone());
            match asker.ask(move |disk| seen_in(disk, &top, &place)) {
                Ok(seen) => self.take(&folder, is_in_a_guess, seen),
                Err(NoAnswer::Late) => {}
                Err(why) => {
                    self.ended = ended_by(why);
                    break;
                }
            }
            self.found.slow = asker.left_behind;
            self.tell_in_time();
        }
    }

    fn take(&mut self, folder: &str, is_in_a_guess: bool, seen: Seen) {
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
            Seen::Gone => return,
            Seen::Names { names, git: None } => names,
        };
        if names.is_bare_repository {
            return;
        }
        let is_guess = names.is_code() && !is_in_a_guess;
        if is_guess {
            keep(None, true);
        }
        self.documents += names.documents;
        let is_in_a_guess = is_in_a_guess || is_guess;
        if folder.split('/').count() < DEEPEST {
            let inside = names.folders.iter().map(|name| below(folder, name));
            self.pending
                .extend(inside.map(|folder| (folder, is_in_a_guess)));
        } else if !is_in_a_guess && !names.folders.is_empty() {
            self.found.is_deeper = true;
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
            self.found.slow = asker.left_behind;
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
                let git = match &one.git {
                    Some(GitAt::Here(git)) => Some(git.clone()),
                    _ => None,
                };
                (one.folder.clone(), git)
            })
            .collect()
    }

    /// The projects as they stand now. A worktree goes into its repository, also one whose repository
    /// lies outside the picked folder; a guess that holds a repository is only a folder. O(candidates).
    fn gather(&mut self) {
        let mut projects: Vec<Project> = Vec::with_capacity(self.candidates.len());
        let mut signs: Vec<Signs> = Vec::with_capacity(self.candidates.len());
        let signs_of = |one: &Candidate| {
            let read = self.facts.get(&one.folder);
            read.map_or_else(Signs::default, |read| read.signs.clone())
        };
        let mut at: HashMap<PathBuf, usize> = HashMap::new();
        let holders: HashSet<&str> = self
            .candidates
            .iter()
            .filter(|one| one.git.is_some())
            .flat_map(|one| folders_above(&one.folder))
            .collect();
        let is_worktree = |one: &&Candidate| matches!(one.git, Some(GitAt::WorktreeOf(_)));
        for one in self.candidates.iter().filter(|one| !is_worktree(one)) {
            let is_guess = one.git.is_none() && one.is_here;
            if is_guess && (self.names.has_build_file || holders.contains(one.folder.as_str())) {
                continue;
            }
            let path = place_of(self.top, &one.folder);
            at.insert(path.clone(), projects.len());
            projects.push(self.project(one, &path, name_of(&path)));
            signs.push(signs_of(one));
        }
        for one in self.candidates.iter().filter(is_worktree) {
            let Some(GitAt::WorktreeOf(repository)) = &one.git else {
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
            let path = place_of(self.top, &one.folder);
            projects.push(self.project(one, &path, name_of(repository)));
            signs.push(signs_of(one));
        }
        tell_apart(&mut projects, &signs, self.now_ms);
        self.found.projects = projects;
    }

    fn project(&self, one: &Candidate, path: &Path, name: String) -> Project {
        let read = self.facts.get(&one.folder);
        Project {
            name,
            path: path.to_string_lossy().into_owned(),
            above: one
                .folder
                .rsplit_once('/')
                .map_or_else(String::new, |(above, _)| above.to_string()),
            has_git: one.git.is_some(),
            worktrees: 0,
            is_here: one.is_here,
            is_ticked: false,
            facts: read.map_or(Facts::NotRead, |read| Facts::Read {
                language: read.language,
                worked: read.worked,
                has_map: read.has_map,
                copy_of: None,
            }),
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
            let found = self.found.clone();
            (self.hear)(&Look::Several { found });
        }
    }

    fn answer<D: Disk + ?Sized + 'static>(mut self, asker: &mut Asker<D>) -> Look {
        self.gather();
        let is_cut_short = self.ended != Ended::Whole || self.found.slow > 0;
        let opens_as_it_is = self.names.is_code() || self.names.is_empty || self.documents > 0;
        match self.found.projects.as_slice() {
            // What was not looked at may hold more, so only a whole look decides for the person.
            [] | [_] if opens_as_it_is => return Look::Whole,
            [] if !is_cut_short => {
                return Look::Nothing {
                    looked: self.found.looked,
                };
            }
            [one] if !is_cut_short && one.is_here => {
                return Look::One {
                    path: one.path.clone(),
                };
            }
            _ => {}
        }
        if matches!(self.ended, Ended::Whole | Ended::TooMany) {
            self.read_all_facts(asker);
            self.gather();
        }
        self.found.stage = Stage::Done { ended: self.ended };
        Look::Several { found: self.found }
    }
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

/// `a` and `a/b` of `a/b/c`.
fn folders_above(folder: &str) -> impl Iterator<Item = &str> {
    folder
        .match_indices('/')
        .filter_map(|(at, _)| folder.get(..at))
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
        fn list(&self, folder: &str) -> io::Result<Vec<ProbeEntry>> {
            if folder.starts_with("hangs") {
                std::thread::park();
            }
            let names: Vec<String> = match folder {
                "" => self.top.clone(),
                shop if shop.starts_with("shop") => vec![".git".into()],
                _ => Vec::new(),
            };
            let entry = |name| ProbeEntry {
                name,
                is_directory: true,
            };
            Ok(names.into_iter().map(entry).collect())
        }
        fn kind(&self, path: &str) -> Option<EntryKind> {
            path.ends_with("HEAD")
                .then_some(EntryKind::File)
                .or(Some(EntryKind::Directory))
        }
        fn ends(&self, _: &str, _: u64, _: u64) -> io::Result<ProbedEnds> {
            Err(io::ErrorKind::NotFound.into())
        }
        fn is_only_in_the_cloud(&self, path: &str) -> bool {
            path.starts_with("cloud")
        }
    }

    fn look(top: Vec<String>) -> Found {
        let looking = Looking {
            folder: PathBuf::from("/picked"),
            home: Some(PathBuf::from("/")),
            now_ms: 0,
            is_stopped: Arc::new(AtomicBool::new(false)),
        };
        match look_on(
            Arc::new(Slow { top }),
            &looking.folder,
            &looking,
            &mut |_| {},
        ) {
            Look::Several { found } => found,
            other => panic!("not several projects: {other:?}"),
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
    fn a_folder_only_in_the_cloud_is_named_and_neither_listed_nor_ticked() {
        let found = look(with_shops(std::iter::once("cloud".into())));
        let cloud = found.projects.iter().find(|one| one.name == "cloud");
        assert!(
            cloud.is_some_and(|one| !one.is_here && !one.is_ticked && one.facts == Facts::NotRead)
        );
    }
}
