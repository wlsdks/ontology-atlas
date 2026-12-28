//! What the project held at the end of each week, worked back from the files of `HEAD` over its
//! first-parent line: a file one of those commits added was not there before it, and one it deleted
//! was. Names alone: no file of the history is opened.

use std::collections::HashSet;

use super::{WEEK_DAYS, WEEKS};

/// Where a map keeps its concepts. Only the text of a document names its kind, and old text is not
/// read, so a concept kept elsewhere, as the project's own at the top, is not counted.
const CONCEPT_FOLDERS: [&str; 5] = [
    "projects",
    "domains",
    "capabilities",
    "elements",
    "documents",
];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) struct Held {
    /// `None` where the map lies in no folder of this repository.
    pub(super) concepts: Option<usize>,
    pub(super) agent_guides: usize,
}

pub(super) struct Standing {
    /// The map's folder from the repository's top, ending in `/`, or empty for the top itself.
    map: Option<String>,
    concepts: HashSet<String>,
    /// Both files of a mirrored pair stand here; [`Self::held`] counts them once.
    agent_guides: HashSet<String>,
    /// The next commit of the line, `None` past its first.
    next: Option<String>,
    /// The week that ends today first.
    weeks: Vec<Held>,
}

impl Standing {
    /// `files` are those of the commit `head`.
    pub(super) fn at_head<'a>(
        head: String,
        map: Option<String>,
        files: impl Iterator<Item = &'a str>,
    ) -> Self {
        let mut standing = Self {
            map,
            concepts: HashSet::new(),
            agent_guides: HashSet::new(),
            next: Some(head),
            weeks: Vec::new(),
        };
        for file in files {
            standing.put(file);
        }
        standing
    }

    pub(super) fn is_next(&self, commit: &str) -> bool {
        self.next.as_deref() == Some(commit)
    }

    /// Goes back to a commit of the line that landed `days_ago`: until then the files stood as they
    /// are counted now.
    pub(super) fn reach(&mut self, days_ago: usize, first_parent: Option<&str>) {
        self.fill(|week| week * WEEK_DAYS <= days_ago);
        self.next = first_parent.map(str::to_string);
    }

    /// Takes back one change of the commit reached last.
    pub(super) fn undo(&mut self, status: &[u8], file: &str) {
        match status {
            b"A" => {
                self.concepts.remove(file);
                self.agent_guides.remove(file);
            }
            b"D" => self.put(file),
            _ => {}
        }
    }

    /// Every week, the ones past the last commit reached as they stood before it.
    pub(super) fn into_weeks(mut self) -> Vec<Held> {
        self.fill(|_| true);
        self.weeks
    }

    fn fill(&mut self, is_reached: impl Fn(usize) -> bool) {
        if self.weeks.len() < WEEKS && is_reached(self.weeks.len()) {
            let held = self.held();
            while self.weeks.len() < WEEKS && is_reached(self.weeks.len()) {
                self.weeks.push(held);
            }
        }
    }

    fn held(&self) -> Held {
        let guides: HashSet<&str> = self
            .agent_guides
            .iter()
            .filter_map(|file| agent_guide(file))
            .collect();
        Held {
            concepts: self.map.as_ref().map(|_| self.concepts.len()),
            agent_guides: guides.len(),
        }
    }

    fn put(&mut self, file: &str) {
        let in_map = self.map.as_deref().and_then(|map| file.strip_prefix(map));
        if in_map.is_some_and(is_concept) {
            self.concepts.insert(file.to_string());
        }
        if agent_guide(file).is_some() {
            self.agent_guides.insert(file.to_string());
        }
    }
}

fn is_concept(in_map: &str) -> bool {
    in_map
        .split_once('/')
        .is_some_and(|(folder, name)| CONCEPT_FOLDERS.contains(&folder) && is_markdown(name))
}

/// The skill, agent file or rule that `file` holds, by the name it has in `.claude/` and `.agents/`
/// alike.
fn agent_guide(file: &str) -> Option<&str> {
    let guide = file
        .strip_prefix(".claude/")
        .or_else(|| file.strip_prefix(".agents/"))?;
    let (kind, name) = guide.split_once('/')?;
    let teaches = match kind {
        "skills" => name.ends_with("/SKILL.md"),
        "agents" | "rules" => is_markdown(name),
        _ => false,
    };
    teaches.then_some(guide)
}

fn is_markdown(name: &str) -> bool {
    name.strip_suffix(".md")
        .is_some_and(|stem| !stem.is_empty() && stem != "README" && !stem.ends_with("/README"))
}
