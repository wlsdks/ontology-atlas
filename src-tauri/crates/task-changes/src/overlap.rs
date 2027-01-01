//! Which place each file stands in, and which other task changes the same one.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::sync::Arc;

use atlas_contract::{Count, Moment};

use crate::answer::{
    ChangedFile, NotRead, Place, PlaceOf, SharedWith, Shares, TaskChanges, TaskId, TaskRead,
};
use crate::read::{Changes, FileChange};

/// The most files of one task the answer names. What two tasks share is told of these.
pub const FILES_TOLD: usize = 2000;

type OfTask = (String, Result<Arc<Changes>, NotRead>);

/// The answer about every task. `ask_the_map` gives what the map says of each file it is asked about, by
/// the names the file has and had, in order; `None` for one the map says nothing of.
pub fn told(
    tasks: &[OfTask],
    ask_the_map: impl FnOnce(&[Vec<String>]) -> Vec<Option<PlaceOf>>,
) -> Vec<TaskChanges> {
    let files_of = |changes: &Arc<Changes>| changes.files.len().min(FILES_TOLD);
    let read = || {
        tasks
            .iter()
            .filter_map(|(_, changes)| changes.as_ref().ok())
    };
    let named: Vec<Vec<String>> = read()
        .flat_map(|changes| changes.files.iter().take(FILES_TOLD))
        .map(|file| file.names().map(str::to_string).collect())
        .collect();
    let mut on_the_map = ask_the_map(&named).into_iter();
    let placed: Vec<Option<Placed>> = tasks
        .iter()
        .map(|(_, changes)| {
            let changes = changes.as_ref().ok()?;
            let of_files = (0..files_of(changes)).map(|_| on_the_map.next().flatten());
            Some(Placed::of(changes, of_files.collect()))
        })
        .collect();
    let all = Everyone::of(tasks, &placed);
    let answers = tasks.iter().zip(&placed).enumerate();
    let answers = answers.map(|(at, ((task, changes), placed))| TaskChanges {
        task: TaskId(task.clone()),
        read: match (changes, placed) {
            (Ok(changes), Some(placed)) => TaskRead::Read {
                since: changes.since.clone(),
                total: changes.total,
                uncommitted: changes.uncommitted,
                landed: changes.landed,
                files: placed.files(changes),
                places: placed.places(at, changes, &all),
            },
            (Err(why), _) => TaskRead::NotRead { why: *why },
            (Ok(_), None) => TaskRead::NotRead {
                why: NotRead::Unreadable,
            },
        },
    });
    answers.collect()
}

/// The files of one task by the place each stands in.
struct Placed {
    places: Vec<PlaceOf>,
    /// By file, its place in `places`.
    of_files: Vec<usize>,
}

impl Placed {
    fn of(changes: &Changes, on_the_map: Vec<Option<PlaceOf>>) -> Self {
        let mut known: HashMap<PlaceOf, usize> = HashMap::new();
        let mut places = Vec::new();
        let files = changes.files.iter().zip(on_the_map);
        let of_files = files.map(|(file, place)| {
            let place = place.unwrap_or_else(|| folder_of(&file.path));
            *known.entry(place).or_insert_with_key(|place| {
                places.push(place.clone());
                places.len() - 1
            })
        });
        let of_files = of_files.collect();
        Self { places, of_files }
    }

    fn files(&self, changes: &Changes) -> Vec<ChangedFile> {
        let files = changes.files.iter().zip(&self.of_files);
        let told = files.map(|(file, place)| ChangedFile {
            path: file.path.clone(),
            how: file.how.clone(),
            lines: file.lines,
            kind: file.kind,
            changed_at: file.changed_at.and_then(Moment::at_epoch_ms),
            place: Count::of(*place as u64),
        });
        told.collect()
    }

    fn places(&self, own: usize, changes: &Changes, all: &Everyone<'_>) -> Vec<Place> {
        let mut shared: Vec<BTreeMap<usize, Vec<String>>> =
            vec![BTreeMap::new(); self.places.len()];
        for (file, place) in changes.files.iter().zip(&self.of_files) {
            let tasks: HashSet<usize> = file
                .names()
                .filter_map(|name| all.by_name.get(name))
                .flatten()
                .copied()
                .filter(|task| *task != own)
                .collect();
            let Some(shared) = shared.get_mut(*place) else {
                continue;
            };
            for task in tasks {
                shared.entry(task).or_default().push(file.path.clone());
            }
        }
        let places = self.places.iter().zip(shared);
        let told = places.map(|(place, mut shared)| {
            for task in all.by_concept(place) {
                if *task != own {
                    shared.entry(*task).or_default();
                }
            }
            let shared = shared.into_iter().filter_map(|(task, paths)| {
                Some(SharedWith {
                    task: TaskId((*all.ids.get(task)?).to_string()),
                    shares: if paths.is_empty() {
                        Shares::Part
                    } else {
                        Shares::Files { paths }
                    },
                })
            });
            Place {
                of: place.clone(),
                shared_with: shared.collect(),
            }
        });
        told.collect()
    }
}

/// Every task by what it changes.
struct Everyone<'a> {
    ids: Vec<&'a str>,
    by_name: HashMap<&'a str, Vec<usize>>,
    by_concept: HashMap<&'a str, Vec<usize>>,
}

impl<'a> Everyone<'a> {
    fn of(tasks: &'a [OfTask], placed: &'a [Option<Placed>]) -> Self {
        let mut by_name: HashMap<&str, Vec<usize>> = HashMap::new();
        let mut by_concept: HashMap<&str, Vec<usize>> = HashMap::new();
        for (at, ((_, changes), placed)) in tasks.iter().zip(placed).enumerate() {
            let files = changes.iter().flat_map(|changes| &changes.files);
            for name in files.take(FILES_TOLD).flat_map(FileChange::names) {
                by_name.entry(name).or_default().push(at);
            }
            for place in placed.iter().flat_map(|placed| &placed.places) {
                if let PlaceOf::Concept { concept, .. } = place {
                    by_concept.entry(concept).or_default().push(at);
                }
            }
        }
        Self {
            ids: tasks.iter().map(|(task, _)| task.as_str()).collect(),
            by_name,
            by_concept,
        }
    }

    /// A concept is shared by the files that it cites. One a file only lies beside is a likeness, and
    /// a folder is none.
    fn by_concept(&self, place: &PlaceOf) -> &[usize] {
        match place {
            PlaceOf::Concept { concept, .. } => self
                .by_concept
                .get(concept.as_str())
                .map_or(&[], Vec::as_slice),
            PlaceOf::ModuleOf { .. } | PlaceOf::Folder { .. } => &[],
        }
    }
}

fn folder_of(path: &str) -> PlaceOf {
    let folder = path.rsplit_once('/').map_or("", |(folder, _)| folder);
    PlaceOf::Folder {
        folder: folder.to_string(),
    }
}
