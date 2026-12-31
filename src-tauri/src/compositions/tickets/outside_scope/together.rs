//! The folders one ticket went to, where no count can choose how deep they are told.

use std::collections::BTreeMap;

/// The files of this many first folders are told together.
const FIRST_FOLDERS: usize = 3;

/// Each folder that is told, with how many of `folders`, one of each file, lie in it. A folder that
/// `is_too_wide` is told for the files directly in it alone.
pub(super) fn together<'a>(
    folders: impl Iterator<Item = &'a str>,
    is_too_wide: impl Fn(&str) -> bool,
) -> BTreeMap<&'a str, usize> {
    let mut sets: BTreeMap<&str, Vec<&str>> = BTreeMap::new();
    for folder in folders {
        sets.entry(first_of(folder, FIRST_FOLDERS))
            .or_default()
            .push(folder);
    }
    let mut told = BTreeMap::new();
    let mut left: Vec<Vec<&str>> = sets.into_values().collect();
    while let Some(set) = left.pop() {
        let Some((first, rest)) = set.split_first() else {
            continue;
        };
        let deepest = rest.iter().fold(depth(first), |deepest, other| {
            deepest.min(shared(first, other))
        });
        let folder = first_of(first, deepest);
        if set.iter().all(|one| *one == folder) || !is_too_wide(folder) {
            told.insert(folder, set.len());
            continue;
        }
        let mut deeper: BTreeMap<&str, Vec<&str>> = BTreeMap::new();
        for one in set {
            deeper
                .entry(first_of(one, deepest + 1))
                .or_default()
                .push(one);
        }
        left.extend(deeper.into_values());
    }
    told
}

fn depth(folder: &str) -> usize {
    folder.split('/').filter(|name| !name.is_empty()).count()
}

/// How many first folders both have.
fn shared(one: &str, other: &str) -> usize {
    let both = one.split('/').zip(other.split('/'));
    both.take_while(|(a, b)| a == b && !a.is_empty()).count()
}

pub(super) fn first_of(folder: &str, folders: usize) -> &str {
    if folders == 0 {
        return "";
    }
    let end = folder.match_indices('/').nth(folders - 1);
    end.and_then(|(at, _)| folder.get(..at)).unwrap_or(folder)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn told(folders: &[&'static str], too_wide: &[&str]) -> Vec<(&'static str, usize)> {
        let folders = folders.iter().copied();
        together(folders, |folder| too_wide.contains(&folder))
            .into_iter()
            .collect()
    }

    #[test]
    fn the_files_of_three_first_folders_are_told_by_the_deepest_that_holds_them() {
        let crates = [
            "a/crates/ties/src",
            "a/crates/ties/src/read",
            "a/crates/ties/src",
        ];
        assert_eq!(told(&crates, &[]), [("a/crates/ties/src", 3)]);
        assert_eq!(
            told(&["a/crates/ties/src", "a/crates/ties/tests"], &[]),
            [("a/crates/ties", 2)]
        );
        assert_eq!(
            told(&["a/crates/ties", "a/crates/tickets"], &[]),
            [("a/crates/tickets", 1), ("a/crates/ties", 1)]
        );
        assert_eq!(
            told(&["", "", "src", "src/pay"], &[]),
            [("", 2), ("src", 1), ("src/pay", 1)]
        );
    }

    #[test]
    fn a_folder_that_is_too_wide_is_told_for_its_own_files_and_the_rest_deeper() {
        let folders = ["a/b/c/d/one", "a/b/c/d/two/x", "a/b/c/d/two/y", "a/b/c/d"];
        let expected = [("a/b/c/d", 1), ("a/b/c/d/one", 1), ("a/b/c/d/two", 2)];
        assert_eq!(told(&folders, &["a/b/c/d"]), expected);
        assert_eq!(told(&folders, &[]), [("a/b/c/d", 4)]);
    }
}
