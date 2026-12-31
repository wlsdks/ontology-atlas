//! Which files stood at a few commits under a few names, asked with one `git ls-tree` per commit.

use std::collections::{HashMap, HashSet};
use std::path::Path;

use hardened_git::each_at_once;
use shown_changes::named_commit::is_file_at;

use super::READERS;
use crate::runner::run_git;

/// Names one `git ls-tree` takes, well under a platform's command-line limit.
const NAMES_A_LISTING: usize = 64;

/// By commit and name, the content of the plain file there; `None` where there is none. A name that
/// was not asked, or whose listing failed, is missing.
#[derive(Default)]
pub(super) struct FilesAt(HashMap<String, HashMap<String, Option<String>>>);

impl FilesAt {
    pub(super) fn read(root: &Path, asked: &HashMap<&str, HashSet<&str>>) -> Self {
        let mut pages: Vec<(&str, Vec<&str>)> = Vec::new();
        for (commit, names) in asked {
            let names: Vec<&str> = names.iter().copied().filter(|it| is_plain(it)).collect();
            pages.extend(
                names
                    .chunks(NAMES_A_LISTING)
                    .map(|page| (*commit, page.to_vec())),
            );
        }
        let listed = each_at_once(READERS, &pages, |(commit, names)| {
            listed(root, commit, names)
        });
        let mut files: HashMap<String, HashMap<String, Option<String>>> = HashMap::new();
        for ((commit, _), found) in pages.iter().zip(listed) {
            let at_commit = files.entry((*commit).to_string()).or_default();
            at_commit.extend(found.into_iter().flatten());
        }
        Self(files)
    }

    fn known(&self, commit: &str, name: &str) -> Option<&Option<String>> {
        self.0.get(commit)?.get(name)
    }

    pub(super) fn is_file(&self, root: &Path, commit: &str, name: &str) -> bool {
        self.known(commit, name).map_or_else(
            || is_file_at(root, commit, name).is_ok_and(|at| at == Some(true)),
            Option::is_some,
        )
    }

    /// Whether both are known to hold the same bytes, between which Git finds no change.
    pub(super) fn are_the_same(&self, one: (&str, &str), other: (&str, &str)) -> bool {
        let content = |(commit, name)| self.known(commit, name).and_then(Option::as_ref);
        content(one).is_some_and(|content_of_one| Some(content_of_one) == content(other))
    }
}

/// Whether Git prints the name as it was asked: one in another Unicode form it may compose, and one
/// that is no plain path it shortens, or refuses with every name beside it.
fn is_plain(name: &str) -> bool {
    name.is_ascii()
        && name
            .split('/')
            .all(|part| !matches!(part, "" | "." | "..") && !part.contains('\0'))
}

fn listed(root: &Path, commit: &str, names: &[&str]) -> Option<Vec<(String, Option<String>)>> {
    let args = [&["ls-tree", "--full-tree", "-z", commit, "--"], names].concat();
    let printed = run_git(root, &args).ok().filter(|out| out.success)?;
    // `<mode> <type> <id>\t<name>`; a plain file's mode begins with 100.
    let files: HashMap<&str, &str> = printed
        .stdout
        .split('\0')
        .filter_map(|entry| entry.split_once('\t'))
        .filter(|(facts, _)| facts.starts_with("100"))
        .filter_map(|(facts, name)| Some((name, facts.rsplit(' ').next()?)))
        .collect();
    let answer = |name: &&str| {
        let content = files.get(name).map(ToString::to_string);
        ((*name).to_string(), content)
    };
    Some(names.iter().map(answer).collect())
}

#[cfg(test)]
mod tests {
    use shown_changes::test_support::Scratch;

    use super::*;

    #[test]
    fn a_listing_answers_as_asking_for_each_name_does() {
        let scratch = Scratch::new("files-at");
        for (path, text) in [
            ("src/a.ts", "same"),
            ("src/b.ts", "same"),
            ("src/c.ts", "other"),
            ("한글.ts", "same"),
        ] {
            let path = scratch.work.join(path);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, text).unwrap();
        }
        scratch.git(&["add", "."]);
        scratch.git(&["commit", "-qm", "files"]);
        let head = scratch.git(&["rev-parse", "HEAD"]);
        let names = [
            "src/a.ts",
            "src/b.ts",
            "src/c.ts",
            "src",
            "src/none.ts",
            "../out.ts",
            "한글.ts",
        ];
        let asked = HashMap::from([(head.as_str(), HashSet::from(names))]);
        let files = FilesAt::read(&scratch.work, &asked);
        for name in names {
            let alone = is_file_at(&scratch.work, &head, name).is_ok_and(|at| at == Some(true));
            assert_eq!(files.is_file(&scratch.work, &head, name), alone, "{name}");
        }
        assert_eq!(
            files.known(&head, "src/none.ts"),
            Some(&None),
            "listed, not asked again"
        );
        assert_eq!(
            files.known(&head, "../out.ts"),
            None,
            "left to be asked alone"
        );
        assert!(files.are_the_same((&head, "src/a.ts"), (&head, "src/b.ts")));
        assert!(!files.are_the_same((&head, "src/a.ts"), (&head, "src/c.ts")));
        assert!(!files.are_the_same((&head, "src/none.ts"), (&head, "src/none.ts")));
    }
}
