//! Which of the projects are copies of one repository, and which the person most likely means.

use std::cmp::Reverse;
use std::collections::HashMap;

use atlas_contract::Moment;

use crate::answer::{Facts, Project, Worked};
use crate::git_files::one_spelling;
use crate::project_facts::Signs;

/// Worked on within this long is lately.
const LATELY_MS: i64 = 30 * 24 * 60 * 60 * 1000;

/// Names each copy's leader and ticks what was worked on lately. Two are one repository when an
/// address of one is an address of the other, or the folder the other was cloned from, or when their
/// logs begin with the same line. The one worked on last leads; near O(n) for n projects.
pub(crate) fn tell_apart(projects: &mut [Project], signs: &[Signs], now_ms: i64) {
    let mut groups = Groups::of(projects.len());
    let mut first_with: HashMap<String, usize> = HashMap::new();
    for (index, project) in projects.iter().enumerate() {
        let signs = signs.get(index);
        let of_it = signs
            .into_iter()
            .flat_map(|signs| signs.addresses.iter().cloned());
        let own = project
            .has_git
            .then(|| one_spelling(&project.path))
            .flatten();
        let mark = signs
            .and_then(|signs| signs.mark.as_ref())
            .map(|mark| format!("log {mark}"));
        for key in of_it.chain(own).chain(mark) {
            match first_with.get(&key) {
                Some(other) => groups.join(*other, index),
                None => {
                    first_with.insert(key, index);
                }
            }
        }
    }
    let mut leaders: HashMap<usize, usize> = HashMap::new();
    for index in 0..projects.len() {
        let group = groups.top_of(index);
        let leader = leaders.entry(group).or_insert(index);
        if let (Some(one), Some(best)) = (projects.get(index), projects.get(*leader))
            && standing(one) > standing(best)
        {
            *leader = index;
        }
    }
    let paths: Vec<String> = projects
        .iter()
        .map(|project| project.path.clone())
        .collect();
    let lately = Moment::at_epoch_ms(now_ms.saturating_sub(LATELY_MS));
    for (index, project) in projects.iter_mut().enumerate() {
        let leader = leaders.get(&groups.top_of(index)).copied().unwrap_or(index);
        if let Facts::Read {
            worked, copy_of, ..
        } = &mut project.facts
        {
            let is_lately = matches!(*worked, Worked::At { at } if Some(at) >= lately);
            *copy_of = (leader != index)
                .then(|| paths.get(leader).cloned())
                .flatten();
            project.is_ticked = is_lately && copy_of.is_none() && project.is_here;
        }
    }
}

/// Higher leads: worked on last, then nearest the top, then found first.
fn standing(project: &Project) -> (bool, Option<Moment>, Reverse<usize>) {
    let worked = project.facts.worked();
    let worked_at = match worked {
        Worked::At { at } => Some(at),
        Worked::OnlyFetched | Worked::Unknown => None,
    };
    let depth = project
        .above
        .split('/')
        .filter(|part| !part.is_empty())
        .count();
    (worked != Worked::Unknown, worked_at, Reverse(depth))
}

struct Groups(Vec<usize>);

impl Groups {
    fn of(count: usize) -> Self {
        Self((0..count).collect())
    }

    fn top_of(&self, mut index: usize) -> usize {
        while let Some(above) = self.0.get(index).copied()
            && above != index
        {
            index = above;
        }
        index
    }

    /// The lower index stays the top, so every chain ends.
    fn join(&mut self, one: usize, other: usize) {
        let (one, other) = (self.top_of(one), self.top_of(other));
        if let Some(above) = self.0.get_mut(one.max(other)) {
            *above = one.min(other);
        }
    }
}
