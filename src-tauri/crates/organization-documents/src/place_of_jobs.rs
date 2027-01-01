//! Whether a path leads to the jobs a person taught in one folder, however the path is spelled.

use std::path::{Component, Path, PathBuf};

use confined_files::{
    ProbeFolder, composed_name, folded_name, is_same_folder, real_path, resolve_path,
    where_it_leads,
};

use crate::rules_file::{RULES_DIR, is_among_the_rules};
use crate::shape::ORGANIZATION_DIR;

/// A note says what it is in its first lines.
const HEAD_BYTES: u64 = 4096;
/// An organization folder is found among its first notes.
const MOST_NOTES: usize = 2000;
const MOST_LEVELS: usize = 4;

/// Whether `folder` holds an organization map: below `organization/` a note of the folder's furniture
/// (`_template.md`) or one that says what it is. Code or prose in a folder of that name is none.
pub fn has_organization_map(folder: &Path) -> bool {
    let Ok(probe) = ProbeFolder::open(&folder.join(ORGANIZATION_DIR)) else {
        return false;
    };
    let mut seen = 0;
    let mut level = vec![String::new()];
    for _ in 0..MOST_LEVELS {
        let mut below = Vec::new();
        for folder in level {
            for entry in probe.list(&folder).unwrap_or_default() {
                let name = &entry.name;
                let place = if folder.is_empty() {
                    name.clone()
                } else {
                    format!("{folder}/{name}")
                };
                if entry.is_directory {
                    below.push(place);
                } else if name.to_ascii_lowercase().ends_with(".md") {
                    seen += 1;
                    if name.starts_with('_') || says_what_it_is(&probe, &place) {
                        return true;
                    }
                }
                if seen >= MOST_NOTES {
                    return false;
                }
            }
        }
        level = below;
    }
    false
}

fn says_what_it_is(probe: &ProbeFolder, place: &str) -> bool {
    let head = probe.read_prefix(place, HEAD_BYTES).unwrap_or_default();
    let head = String::from_utf8_lossy(&head);
    let mut lines = head.trim_start_matches('\u{feff}').lines();
    lines.next().is_some_and(|first| first.trim_end() == "---")
        && lines
            .take_while(|line| line.trim_end() != "---")
            .filter_map(|line| line.split_once(':'))
            .any(|(key, value)| matches!(key, "type" | "kind") && !value.trim().is_empty())
}

/// The jobs of one folder, whether one is taught already or not.
#[derive(Debug, Clone)]
pub struct PlaceOfJobs {
    folder: PathBuf,
    /// Where its `organization/rules` leads, which may be a link.
    jobs: PathBuf,
}

impl PlaceOfJobs {
    /// `None` where the folder holds no organization map: a folder of that name is ordinary there.
    pub fn of(folder: &Path) -> Option<Self> {
        has_organization_map(folder)
            .then(|| Self::in_a_copy(folder))
            .flatten()
    }

    /// Of a copy of a folder that holds an organization map, whatever the copy holds of it.
    pub fn in_a_copy(folder: &Path) -> Option<Self> {
        let folder = real_path(folder).ok()?;
        let jobs = where_it_leads(&folder.join(RULES_DIR))?;
        Some(Self { folder, jobs })
    }

    /// The place among the jobs that a write to `path` would change, below the folder. A program may take
    /// `gone/..` for no step at all, where the disk finds nothing, so both readings count. `path` is absolute.
    pub fn lands(&self, path: &Path) -> Option<String> {
        places(path)
            .iter()
            .find_map(|place| self.place_among_them(place))
    }

    /// Whether the folder at `path` has a taught job somewhere below it.
    pub fn stand_below(&self, path: &Path) -> bool {
        ProbeFolder::open(&self.jobs).is_ok()
            && places(path).iter().any(|place| {
                let mut above = self.jobs.ancestors();
                above.any(|above| is_same_folder(above, place))
            })
    }

    /// Whether a name with `*` or `?` in it takes in the jobs, or the folder they stand in. `above` is the
    /// folder before the first such name, and `names` are that one and those after it. The folder alone counts
    /// only `with_all_below`.
    pub fn is_matched(&self, above: &Path, names: &[&str], with_all_below: bool) -> bool {
        if self.lands(above).is_some() {
            return true;
        }
        let jobs_below = places(above).into_iter().find_map(|place| {
            let mut parts = Vec::new();
            for folder in self.jobs.ancestors() {
                if is_same_folder(folder, &place) {
                    parts.reverse();
                    return Some(parts);
                }
                parts.push(folded_name(&folder.file_name()?.to_string_lossy()));
            }
            None
        });
        ProbeFolder::open(&self.jobs).is_ok()
            && jobs_below.is_some_and(|parts| {
                let mut both = parts.iter().zip(names);
                (with_all_below || names.len() >= parts.len())
                    && both.all(|(part, name)| matches_name(&folded_name(name), part))
            })
    }

    fn place_among_them(&self, place: &Path) -> Option<String> {
        place.ancestors().find_map(|above| {
            let below = |folder: &Path| {
                let names = place.strip_prefix(above).ok()?;
                let names = names.components().map(|part| match part {
                    Component::Normal(name) => name.to_str(),
                    _ => None,
                });
                let names: Option<Vec<&str>> = names.collect();
                let folder = folder.to_str()?;
                let all = folder.split('/').chain(names?);
                let all: Vec<&str> = all.filter(|name| !name.is_empty()).collect();
                Some(composed_name(&all.join("/")).to_string())
            };
            if is_same_folder(above, &self.jobs) {
                return below(Path::new(RULES_DIR));
            }
            if !is_same_folder(above, &self.folder) {
                return None;
            }
            below(Path::new("")).filter(|place| is_among_the_rules(&format!("{place}/")))
        })
    }
}

/// Every place a write to `path` may reach: past the links on the way, where the name itself stands when
/// it is a link, and each of these with the dots folded first.
fn places(path: &Path) -> Vec<PathBuf> {
    let folded = resolve_path(Path::new("/"), path);
    let mut all = Vec::new();
    for path in [path, folded.as_path()] {
        all.extend(where_it_leads(path));
        let own = path.parent().zip(path.file_name());
        all.extend(own.and_then(|(folder, name)| Some(where_it_leads(folder)?.join(name))));
    }
    all.dedup();
    all
}

/// `*` and `?` as a shell reads them in one name, which never stand for a first dot.
fn matches_name(pattern: &str, name: &str) -> bool {
    let pattern: Vec<char> = pattern.chars().collect();
    let name: Vec<char> = name.chars().collect();
    let (mut at, mut read) = (0, 0);
    let mut last_star = None;
    while read < name.len() {
        match pattern.get(at) {
            Some('*') => {
                last_star = Some((at, read));
                at += 1;
            }
            Some(letter) if *letter == '?' || name.get(read) == Some(letter) => {
                at += 1;
                read += 1;
            }
            _ => {
                let Some((star, from)) = last_star else {
                    return false;
                };
                last_star = Some((star, from + 1));
                at = star + 1;
                read = from + 1;
            }
        }
    }
    pattern.iter().skip(at).all(|rest| *rest == '*')
}

#[cfg(test)]
#[expect(
    clippy::disallowed_methods,
    reason = "a test builds its folders with the standard library"
)]
mod tests {
    use super::*;

    fn folder(notes: &[(&str, &str)]) -> (tempfile::TempDir, PathBuf) {
        let held = tempfile::tempdir().expect("a folder");
        let root = real_path(held.path()).expect("its path").join("vault");
        for (place, text) in notes {
            let file = root.join(place);
            std::fs::create_dir_all(file.parent().expect("a folder")).expect("folders");
            std::fs::write(file, text).expect("a note");
        }
        (held, root)
    }

    const ROLE: (&str, &str) = ("organization/roles/mina.md", "---\ntype: role\n---\n");

    #[test]
    fn a_folder_of_that_name_is_an_organization_map_only_with_a_note_that_says_so() {
        let is_map = |notes| has_organization_map(&folder(notes).1);
        assert!(is_map(&[ROLE]));
        assert!(is_map(&[("organization/_template.md", "x")]));
        assert!(is_map(&[(
            "organization/rules/a.md",
            "---\ntype: rules\n---\n"
        )]));
        assert!(!is_map(&[
            ("organization/rules/old.ts", "type: a"),
            ("organization/readme.md", "type: prose")
        ]));
        assert!(!is_map(&[("notes/a.md", "---\ntype: role\n---\n")]));
    }

    #[cfg(unix)]
    #[test]
    fn the_jobs_are_found_by_where_a_path_leads_and_nowhere_else() {
        let (_held, root) = folder(&[
            ROLE,
            ("organization/rules/quotes.md", "x"),
            ("src/organization/rules/old.ts", "x"),
            ("notes/a.md", "x"),
        ]);
        let link = |to: &str, at: &str| {
            std::os::unix::fs::symlink(root.join(to), root.join(at)).expect("a link");
        };
        link("organization/rules/new.md", "notes/dangling.md");
        link("organization", "notes/org");
        link("notes/a.md", "organization/rules/linked.md");
        let jobs = PlaceOfJobs::of(&root).expect("an organization map");
        for path in [
            "organization/rules",
            "organization/rules/quotes.md",
            "organization/rules/sub/new.md",
            "organization/rules/linked.md",
            "Organization/Rules/New.md",
            "nope/../organization/rules/quotes.md",
            "organization/rules/nope/../quotes.md",
            "notes/../organization/rules/quotes.md",
            "notes/dangling.md",
            "notes/org/rules/quotes.md",
        ] {
            assert!(jobs.lands(&root.join(path)).is_some(), "{path}");
        }
        for path in [
            "src/organization/rules/old.ts",
            "organization/rules.md",
            "organization/roles/mina.md",
            "organization",
            "notes/a.md",
            "../other/organization/rules/x.md",
        ] {
            assert_eq!(jobs.lands(&root.join(path)), None, "{path}");
        }
        for (path, holds) in [("", true), ("organization", true), ("notes", false)] {
            assert_eq!(jobs.stand_below(&root.join(path)), holds, "{path}");
        }
        for (names, takes) in [
            (&["*"][..], true),
            (&["organi*"], true),
            (&["*", "rul??", "quotes.md"], true),
            (&["*.md"], false),
            (&["*", "roles"], false),
        ] {
            assert_eq!(jobs.is_matched(&root, names, true), takes, "{names:?}");
        }
        assert!(!jobs.is_matched(&root, &["*"], false));
    }
}
