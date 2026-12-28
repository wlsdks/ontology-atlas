//! What the project held at the end of each week, worked back from the files of its main branch over
//! the first-parent line: a file one of those commits added was not there before it, and one it
//! deleted was. Names alone: no file of the history is opened.

use std::collections::HashSet;

use confined_files::composed_name;

use super::WEEKS;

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
    /// The map's folder from the repository's top, ending in `/`, or empty for the top itself;
    /// composed, as a disk may keep the name decomposed and Git compose it.
    map: Option<String>,
    concepts: HashSet<String>,
    /// Both files of a mirrored pair stand here; [`Self::held`] counts them once.
    agent_guides: HashSet<String>,
    /// The commits of the first-parent line.
    line: HashSet<String>,
    /// The week that holds today first.
    weeks: Vec<Held>,
}

impl Standing {
    /// `files` are those of the commit `line` begins at.
    pub(super) fn at_head<'a>(
        line: HashSet<String>,
        map: Option<&str>,
        files: impl Iterator<Item = &'a str>,
    ) -> Self {
        let mut standing = Self {
            map: map.map(|map| composed_name(map).into_owned()),
            concepts: HashSet::new(),
            agent_guides: HashSet::new(),
            line,
            weeks: Vec::new(),
        };
        for file in files {
            standing.put(file);
        }
        standing
    }

    pub(super) fn has_on_its_line(&self, commit: &str) -> bool {
        self.line.contains(commit)
    }

    /// Goes back to a commit of the line that landed in the week `landed`: until then the files stood
    /// as they are counted now.
    pub(super) fn reach(&mut self, landed: usize) {
        self.fill(|week| week <= landed);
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
        let composed = composed_name(file);
        let map = self.map.as_deref();
        let in_map = map.and_then(|map| composed.strip_prefix(map));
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
