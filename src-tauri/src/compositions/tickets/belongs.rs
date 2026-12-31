//! Which of a ticket's places each changed file lies in, and what lies outside all of them.

use atlas_contract::Moment;
use folder_answers::evidence::{Belonging, Placing};
use task_changes::PlaceOf;
use work_tickets::{Scope, Widened};

use super::git_reads::Changed;
use super::operations::{ChangedIn, PlaceChanged, TicketFile};
use super::row::TicketPlace;

/// The files told of one ticket, so that a change of a hundred thousand does not reach the page.
pub(super) const FILES_TOLD: usize = 2000;

pub(super) fn place_of(scope: &Scope) -> TicketPlace {
    match scope {
        Scope::Concept(concept) => TicketPlace::Concept {
            concept: concept.clone(),
        },
        Scope::LostConcept(concept) => TicketPlace::LostConcept {
            concept: concept.clone(),
        },
        Scope::Path(path) => TicketPlace::Path { path: path.clone() },
    }
}

fn is_missing(scope: &Scope, missing: &[String]) -> bool {
    match scope {
        Scope::Concept(concept) => missing.contains(concept),
        Scope::LostConcept(_) => true,
        Scope::Path(_) => false,
    }
}

/// A moved file lies in a place by the name it has or the one it had.
pub(super) fn is_in(scope: &Scope, file: &Changed, belongs: Option<&Belonging>) -> bool {
    match scope {
        Scope::LostConcept(_) => false,
        Scope::Path(_) => file.names.iter().any(|name| scope.covers(name)),
        Scope::Concept(concept) => {
            belongs.is_some_and(|belongs| belongs.lies_near.contains(concept))
                || is_surely_in(scope, file, belongs)
        }
    }
}

/// [`is_in`] without the files that only lie near a concept's own: a likeness breaks no promise.
fn is_surely_in(scope: &Scope, file: &Changed, belongs: Option<&Belonging>) -> bool {
    match scope {
        Scope::LostConcept(_) => false,
        Scope::Path(_) => is_in(scope, file, belongs),
        Scope::Concept(concept) => belongs.is_some_and(|it| it.lies_in.contains(concept)),
    }
}

/// Whether only the map can say where the file lies.
pub(super) fn asks_the_map(scopes: &[Scope], file: &Changed) -> bool {
    let is_concept = |scope: &Scope| matches!(scope, Scope::Concept(_));
    scopes.iter().any(is_concept) && !scopes.iter().any(|scope| is_in(scope, file, None))
}

/// How many of `files` lie in none of `scopes`. `None` where that cannot be told: the ticket names no place,
/// or a file lies in none that is known and a concept of it is `missing` from the map, or no map told.
pub(super) fn count_outside<'a>(
    scopes: &[Scope],
    missing: &[String],
    files: impl Iterator<Item = (&'a Changed, Option<&'a Belonging>)>,
) -> Option<usize> {
    let names_missing = scopes.iter().any(|scope| is_missing(scope, missing));
    let mut outside = 0;
    let mut is_known = !scopes.is_empty();
    // Every file is gone through, since the caller deals out what the map told as it goes.
    for (file, belongs) in files {
        if !scopes.iter().any(|scope| is_in(scope, file, belongs)) {
            let is_untold = belongs.is_none() && asks_the_map(scopes, file);
            is_known &= !(names_missing || is_untold);
            outside += 1;
        }
    }
    is_known.then_some(outside)
}

/// When the scope had grown to hold `file` for sure under each name it had: from then on it breaks no promise.
/// The map tells of a file and not of each name, so a concept takes in no moved file.
fn taken_in_at(widened: &[Widened], file: &Changed, belongs: Option<&Belonging>) -> Option<Moment> {
    let is_moved = file.names.len() > 1;
    let holds = |scope: &Scope, name: &String| match scope {
        Scope::LostConcept(_) => false,
        Scope::Path(_) => scope.covers(name),
        Scope::Concept(_) => !is_moved && is_surely_in(scope, file, belongs),
    };
    let taken_in = |name: &String| {
        let into = |more: &&Widened| more.may_change.iter().any(|scope| holds(scope, name));
        widened.iter().find(into).map(|more| more.at)
    };
    let each: Option<Vec<Moment>> = file.names.iter().map(taken_in).collect();
    each?.into_iter().max()
}

/// What became of a place that was to stay as it is.
pub(super) struct Kept {
    /// The files in it that the scope never took in.
    pub(super) changed: usize,
    /// When the first of the others was taken into the scope.
    pub(super) taken_in: Option<Moment>,
}

/// `None` for a concept the map did not tell of.
pub(super) fn kept(
    scope: &Scope,
    widened: &[Widened],
    missing: &[String],
    files: &[(TicketFile, Changed, Option<Belonging>)],
) -> Option<Kept> {
    let is_concept = matches!(scope, Scope::Concept(_));
    let is_told = files.iter().all(|(_, _, belongs)| belongs.is_some());
    if is_missing(scope, missing) || (is_concept && !is_told) {
        return None;
    }
    let in_it = files
        .iter()
        .filter(|(_, file, belongs)| is_surely_in(scope, file, belongs.as_ref()));
    let mut kept = Kept {
        changed: 0,
        taken_in: None,
    };
    for (_, file, belongs) in in_it {
        match taken_in_at(widened, file, belongs.as_ref()) {
            Some(at) => kept.taken_in = Some(kept.taken_in.map_or(at, |first| first.min(at))),
            None => kept.changed += 1,
        }
    }
    Some(kept)
}

/// The concept that has the file, or else its folder.
pub(super) fn stands_in(file: &Changed, belongs: Option<&Belonging>) -> PlaceOf {
    let place = belongs.map(|belongs| belongs.place.clone());
    match place {
        Some(Placing::Concept { concept, note }) => PlaceOf::Concept { concept, note },
        Some(Placing::ModuleOf {
            concept,
            note,
            folder,
        }) => PlaceOf::ModuleOf {
            concept,
            note,
            folder,
        },
        Some(Placing::Nowhere | Placing::OutsideCode) | None => PlaceOf::Folder {
            folder: file
                .path()
                .rsplit_once('/')
                .map_or_default(|(folder, _)| folder.to_string()),
        },
    }
}

/// Puts each file under the first of its places that has it, in their order, and what is in none after them:
/// the place outside with the most files first.
pub(super) fn grouped(
    scopes: &[Scope],
    files: Vec<(TicketFile, Changed, Option<Belonging>)>,
) -> Vec<PlaceChanged> {
    let mut inside: Vec<Vec<TicketFile>> = scopes.iter().map(|_| Vec::new()).collect();
    let mut outside: Vec<(PlaceOf, Vec<TicketFile>)> = Vec::new();
    for (told, file, belongs) in files {
        let at = scopes
            .iter()
            .position(|scope| is_in(scope, &file, belongs.as_ref()));
        if let Some(group) = at.and_then(|at| inside.get_mut(at)) {
            group.push(told);
            continue;
        }
        push_in(&mut outside, stands_in(&file, belongs.as_ref()), told);
    }
    outside.sort_by_key(|(_, files)| std::cmp::Reverse(files.len()));
    let inside = scopes
        .iter()
        .zip(inside)
        .map(|(scope, files)| PlaceChanged {
            of: ChangedIn::Scope {
                place: place_of(scope),
            },
            files,
        });
    let outside = outside.into_iter().map(|(place, files)| PlaceChanged {
        of: ChangedIn::Outside { place },
        files,
    });
    let mut left = FILES_TOLD;
    let told = inside.chain(outside).map(|mut place| {
        place.files = with_most_lines_first(place.files, left);
        left -= place.files.len();
        place
    });
    told.collect()
}

pub(super) fn push_in(
    groups: &mut Vec<(PlaceOf, Vec<TicketFile>)>,
    place: PlaceOf,
    file: TicketFile,
) {
    match groups.iter_mut().find(|(at, _)| *at == place) {
        Some((_, files)) => files.push(file),
        None => groups.push((place, vec![file])),
    }
}

pub(super) fn with_most_lines_first(mut files: Vec<TicketFile>, most: usize) -> Vec<TicketFile> {
    files.sort_by_cached_key(|file| {
        let lines = file
            .lines
            .map(|lines| lines.added.get() + lines.removed.get());
        (std::cmp::Reverse(lines), file.path.clone())
    });
    files.truncate(most);
    files
}

#[cfg(test)]
mod tests {
    use atlas_contract::Count;

    use super::super::operations::LinesChanged;
    use super::*;

    fn file(
        names: &[&str],
        lines: u64,
        lies_in: &[&str],
    ) -> (TicketFile, Changed, Option<Belonging>) {
        let changed = Changed {
            names: names.iter().map(ToString::to_string).collect(),
            lines: Some(LinesChanged {
                added: Count::of(lines),
                removed: Count::of(0),
            }),
            on_disk_at: None,
        };
        let told = TicketFile {
            path: changed.path().to_string(),
            lines: changed.lines,
            is_committed: true,
            changed_at: None,
        };
        let belongs = Belonging {
            place: Placing::Nowhere,
            lies_in: lies_in.iter().map(ToString::to_string).collect(),
            lies_near: Vec::new(),
        };
        (told, changed, Some(belongs))
    }

    fn scopes(texts: &[&str]) -> Vec<Scope> {
        texts.iter().filter_map(|text| Scope::of(text)).collect()
    }

    #[test]
    fn a_file_stands_in_the_first_place_that_has_it_and_what_is_in_none_comes_after() {
        let files = vec![
            file(&["src/pay/a.ts"], 1, &["capabilities/pay"]),
            file(&["src/pay/b.ts"], 9, &[]),
            file(&["lib/card.ts"], 1, &["elements/card", "capabilities/pay"]),
            file(&["src/pay2/c.ts"], 1, &[]),
            file(&["docs/x.md"], 1, &[]),
            file(&["docs/moved.md", "src/pay/moved.md"], 0, &[]),
            file(&["docs/y.md"], 5, &[]),
        ];
        let places = grouped(&scopes(&["src/pay/", "capabilities/pay", "tests/"]), files);
        let told: Vec<(String, Vec<&str>)> = places
            .iter()
            .map(|place| {
                let of = match &place.of {
                    ChangedIn::Scope { place } => format!("{place:?}"),
                    ChangedIn::Outside { place } => format!("outside {place:?}"),
                };
                (
                    of,
                    place.files.iter().map(|file| file.path.as_str()).collect(),
                )
            })
            .collect();
        let told: Vec<(&str, &[&str])> = told
            .iter()
            .map(|(of, files)| (of.as_str(), files.as_slice()))
            .collect();
        assert_eq!(
            told,
            [
                (
                    r#"Path { path: "src/pay/" }"#,
                    &["src/pay/b.ts", "src/pay/a.ts", "docs/moved.md"][..]
                ),
                (
                    r#"Concept { concept: "capabilities/pay" }"#,
                    &["lib/card.ts"][..]
                ),
                (r#"Path { path: "tests/" }"#, &[][..]),
                (
                    r#"outside Folder { folder: "docs" }"#,
                    &["docs/y.md", "docs/x.md"][..]
                ),
                (
                    r#"outside Folder { folder: "src/pay2" }"#,
                    &["src/pay2/c.ts"][..]
                ),
            ]
        );
    }

    #[test]
    fn what_lies_outside_is_a_number_only_where_every_file_can_be_placed() {
        let files = [
            file(&["src/pay/a.ts"], 1, &[]),
            file(&["lib/a.ts"], 1, &["capabilities/pay"]),
            file(&["lib/b.ts"], 1, &[]),
        ];
        let told = |scope: &[&str], missing: &[&str], has_map: bool| {
            let missing: Vec<String> = missing.iter().map(ToString::to_string).collect();
            let files = files.iter();
            let files = files.map(|(_, file, at)| (file, at.as_ref().filter(|_| has_map)));
            count_outside(&scopes(scope), &missing, files)
        };
        assert_eq!(told(&["src/pay/"], &[], false), Some(2));
        assert_eq!(
            told(&["src/", "lib/", "capabilities/pay"], &[], false),
            Some(0)
        );
        assert_eq!(told(&["src/pay/", "capabilities/pay"], &[], true), Some(1));
        assert_eq!(told(&["src/pay/", "capabilities/pay"], &[], false), None);
        let gone = ["capabilities/gone"];
        assert_eq!(told(&["src/pay/", "capabilities/gone"], &gone, true), None);
        assert_eq!(told(&["./", "capabilities/gone"], &gone, true), Some(0));
        assert_eq!(told(&[], &[], true), None, "no place was set");
    }

    #[test]
    fn the_map_is_asked_only_of_a_file_no_path_has_in_a_ticket_that_names_a_concept() {
        let (_, inside, _) = file(&["src/pay/a.ts"], 1, &[]);
        let (_, elsewhere, _) = file(&["lib/a.ts"], 1, &[]);
        let both = scopes(&["src/pay/", "capabilities/pay"]);
        assert!(!asks_the_map(&both, &inside));
        assert!(asks_the_map(&both, &elsewhere));
        assert!(!asks_the_map(&scopes(&["src/pay/"]), &elsewhere));
    }
}
