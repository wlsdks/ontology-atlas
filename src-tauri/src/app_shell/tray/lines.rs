//! What stands in the menu, line by line, from what the tower knows. Nothing here draws.
//!
//! One line a project, so that every place is read without opening anything. What is only an aside is
//! `Aside`, which macOS draws faint: no answer may stand in one.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use atlas_contract::Moment;
use control_tower::{Doing, IconState, Missing, Project, Row, Sentence, Standing as RowStanding};
use tower_watch::{NotAsked, Standing};
use unicode_segmentation::UnicodeSegmentation;

use super::Notice;
use super::words::{Language, Phrase};

#[cfg(test)]
mod tests;

/// The rows of projects that stand in the menu at most, but for those a person has to know of.
const ROWS_AT_MOST: usize = 8;
/// A longer name keeps its two ends, which are what tells projects apart.
const NAME_AT_MOST: usize = 24;

/// Where a press goes.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Press {
    /// The window as it stands.
    Window,
    NeedsYou,
    Work,
    /// The setting that has the lists read.
    SessionStatus,
    Quit,
    /// Takes back that Atlas ends once no agent works.
    Stay,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) enum Line {
    Press(String, Press),
    Aside(String),
    More(String, Vec<Self>),
    Separator,
}

/// How the item itself looks and is read aloud.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct Item {
    pub(super) picture: Picture,
    /// How many wait, from two on.
    pub(super) number: Option<String>,
    pub(super) spoken: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Picture {
    NeedsYou,
    Trouble,
    Working,
    Quiet,
    NothingKnown,
}

pub(super) fn item(standing: &Standing, language: Language) -> Item {
    let answer = &standing.answer;
    let count = |doing: fn(Doing) -> bool| {
        let rows = answer.projects.iter().flat_map(|project| &project.rows);
        rows.filter(|row| row.standing == RowStanding::Now && doing(row.doing))
            .count()
    };
    let (picture, phrase) = match (standing.not_asked, answer.icon) {
        (Some(NotAsked::NoFolder), _) => (Picture::NothingKnown, Phrase::SpokenNoFolder),
        (Some(NotAsked::SwitchedOff), _) => (Picture::NothingKnown, Phrase::SpokenSwitchedOff),
        (Some(NotAsked::NotToldYet), _) | (None, IconState::NotReadYet) => {
            (Picture::NothingKnown, Phrase::SpokenReading)
        }
        (None, IconState::NeedsYou { .. }) => {
            let count = count(waits);
            (Picture::NeedsYou, Phrase::SpokenWaits { count })
        }
        (None, IconState::Trouble) => {
            let unclear = count(|doing| doing == Doing::Unclear);
            let phrase = if matches!(answer.sentence, Sentence::Lost { .. }) {
                Phrase::SpokenLost
            } else if unclear > 0 {
                Phrase::SpokenUnclear { count: unclear }
            } else {
                let count = count(|doing| doing == Doing::Failed);
                Phrase::SpokenFailed { count }
            };
            (Picture::Trouble, phrase)
        }
        (None, IconState::Working) => {
            let count = count(|doing| doing == Doing::Works);
            (Picture::Working, Phrase::SpokenWorks { count })
        }
        (None, IconState::Quiet) => (Picture::Quiet, Phrase::SpokenQuiet),
    };
    let number = match phrase {
        Phrase::SpokenWaits { count } if count > 1 => Some(count.to_string()),
        _ => None,
    };
    Item {
        picture,
        number,
        spoken: language.spoken(&phrase.say(language)),
    }
}

/// The whole menu. `open` is the folder the window holds: only its sessions can be answered or seen
/// there, and only where it is a repository, and none that runs in the background, so a press on any other line opens what is known of it
/// instead. `clock` writes a moment as the system does.
pub(super) fn lines(
    standing: &Standing,
    open: Option<&Path>,
    leaves: bool,
    language: Language,
    clock: &dyn Fn(Moment) -> String,
) -> Vec<Line> {
    let writer = Writer {
        open: open
            .and_then(|folder| standing.projects.repository_holding(folder))
            .map(|project| project.key.as_str()),
        names: names(&standing.answer.projects),
        language,
        clock,
    };
    let mut parts = match standing.not_asked {
        Some(NotAsked::NoFolder) => vec![vec![writer.press(Phrase::NoFolder, Press::Window)]],
        Some(NotAsked::SwitchedOff) => vec![vec![
            writer.press(Phrase::SwitchedOff, Press::SessionStatus),
        ]],
        Some(NotAsked::NotToldYet) => vec![vec![writer.aside(Phrase::Reading)]],
        None => writer.known(standing),
    };
    parts.push(vec![writer.press(Phrase::Open, Press::Window)]);
    let mut end = vec![writer.press(Phrase::Quit, Press::Quit)];
    if leaves {
        end.insert(0, writer.press(Phrase::StayAfterAll, Press::Stay));
    }
    parts.push(end);
    parts.retain(|part| !part.is_empty());
    parts.join(&Line::Separator)
}

/// The words of the menu's line for this project, and where to answer. None where nothing waits there.
pub(super) fn notice(
    standing: &Standing,
    project: &str,
    language: Language,
    clock: &dyn Fn(Moment) -> String,
) -> Option<Notice> {
    let projects = &standing.answer.projects;
    let writer = Writer {
        open: None,
        names: names(projects),
        language,
        clock,
    };
    let project = projects.iter().find(|one| one.key == project)?;
    let rows = project.rows.iter();
    let waiting: Vec<&Row> = rows
        .filter(|row| state_of(row) == Some(Strongest::Waits))
        .collect();
    let what = match waiting.as_slice() {
        [] => return None,
        [one] => writer.session(one),
        many => writer.say(Phrase::ManyWait { count: many.len() }),
    };
    let there = there(Strongest::Waits, &waiting);
    Some(Notice {
        title: language.row(writer.name(project), &what),
        body: writer.say(there),
    })
}

/// Where sessions of a project that is not open in the window can be answered or seen.
fn there(state: Strongest, rows: &[&Row]) -> Phrase<'static> {
    let count = rows.len();
    match state {
        _ if rows.iter().all(|row| row.is_in_background) => Phrase::InBackground { count },
        Strongest::Waits => Phrase::AnswerThere { count },
        _ => Phrase::SeeThere { count },
    }
}

struct Writer<'a> {
    /// The key of the project whose folder the window holds.
    open: Option<&'a str>,
    /// What each project is called, by its key.
    names: BTreeMap<&'a str, String>,
    language: Language,
    clock: &'a dyn Fn(Moment) -> String,
}

/// What a project's line says: its strongest state, and how many sessions are in it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
enum Strongest {
    Waits,
    WasWaiting,
    MayWait,
    Failed,
    Works,
    Idle,
}

impl Writer<'_> {
    /// First what needs the person or may, then what works, each part to stand between separators.
    fn known(&self, standing: &Standing) -> Vec<Vec<Line>> {
        let answer = &standing.answer;
        let mut by_state: BTreeMap<Strongest, Vec<&Project>> = BTreeMap::new();
        for project in &answer.projects {
            if let Some(strongest) = project.rows.iter().filter_map(state_of).min() {
                by_state.entry(strongest).or_default().push(project);
            }
        }
        let rows = |state: Strongest| -> Vec<Line> {
            let projects = by_state.get(&state).into_iter().flatten();
            projects
                .map(|project| self.project(project, state))
                .collect()
        };
        let mut first = rows(Strongest::Waits);
        first.extend(self.gaps(standing, !first.is_empty()));
        for state in [Strongest::WasWaiting, Strongest::MayWait, Strongest::Failed] {
            first.extend(rows(state));
        }
        let mut works = rows(Strongest::Works);
        let idle = by_state
            .get(&Strongest::Idle)
            .map_or(&[][..], Vec::as_slice);
        let room = ROWS_AT_MOST.saturating_sub(first.len());
        if first.is_empty() {
            // Calm only where all was read, and said beside what works: silence is no answer.
            if matches!(answer.sentence, Sentence::Quiet | Sentence::Works { .. }) {
                first.push(self.press(Phrase::Calm, Press::Work));
                first.push(self.aside(Phrase::Scope));
            } else if works.is_empty() {
                first.push(self.aside(Phrase::Reading));
            }
        }
        // A line that says "1 more" takes the place of the one it hides.
        if works.len() > room.max(1) {
            let folded = works.split_off(room.saturating_sub(1));
            let count = folded.len();
            works.push(Line::More(self.say(Phrase::MoreProjects { count }), folded));
        }
        if !idle.is_empty() {
            let count = idle.len();
            let projects = idle.iter().map(|project| self.idle(project)).collect();
            works.push(Line::More(
                self.say(Phrase::IdleProjects { count }),
                projects,
            ));
        }
        vec![first, works]
    }

    /// What could not be read, once for all of it.
    fn gaps(&self, standing: &Standing, some_wait: bool) -> Vec<Line> {
        let gaps = &standing.answer.gaps;
        let lost = gaps.iter().filter_map(|gap| match gap.missing {
            Missing::Lost { last_read_at } => Some(last_read_at),
            Missing::NotReadYet => None,
        });
        match lost.min() {
            Some(last_read_at) => {
                let unknown = if some_wait {
                    Phrase::UnknownBesides
                } else {
                    Phrase::Unknown
                };
                let at = last_read_at.map(self.clock);
                let read = at.as_deref();
                let read = read.map_or(Phrase::NeverRead, |at| Phrase::LastRead { at });
                vec![self.press(unknown, Press::Work), self.aside(read)]
            }
            None if gaps.is_empty() => vec![],
            None => vec![self.aside(Phrase::Reading)],
        }
    }

    fn project(&self, project: &Project, state: Strongest) -> Line {
        let (here, others): (Vec<&Row>, Vec<&Row>) = project
            .rows
            .iter()
            .partition(|row| state_of(row) == Some(state));
        let count = here.len();
        let what = match (state, here.first()) {
            (Strongest::MayWait, _) => self.say(Phrase::MayWait),
            (Strongest::Waits, _) if count > 1 => self.say(Phrase::ManyWait { count }),
            (Strongest::Failed, _) if count > 1 => self.say(Phrase::ManyFailed { count }),
            (Strongest::Works, _) if count > 1 => self.say(Phrase::ManyWork { count }),
            (_, Some(row)) => self.session(row),
            (_, None) => String::new(),
        };
        let text = self.language.row(self.name(project), &what);
        // Needs you and Work show the sessions of a window or a terminal alone.
        let is_shown = here.iter().any(|row| !row.is_in_background);
        if self.is_open(project) && is_shown {
            let press = match state {
                Strongest::Waits => Press::NeedsYou,
                _ => Press::Work,
            };
            return Line::Press(text, press);
        }
        let mut under = vec![self.aside(there(state, &here))];
        let has_worktrees = project.rows.iter().any(|row| row.place != project.name);
        // A line for one session has said all of it already, but not in which worktree.
        let rest = if count > 1 || has_worktrees {
            here
        } else {
            vec![]
        };
        let rest: Vec<Line> = rest
            .into_iter()
            .chain(others)
            .map(|row| {
                let session = self.session(row);
                Line::Aside(if has_worktrees {
                    self.language.row(&short(&row.place), &session)
                } else {
                    capitalised(&session)
                })
            })
            .collect();
        if !rest.is_empty() {
            under.push(Line::Separator);
            under.extend(rest);
        }
        Line::More(text, under)
    }

    fn idle(&self, project: &Project) -> Line {
        let since = project.rows.iter().find_map(|row| row.since_at);
        let name = self.name(project);
        let text = match since.map(self.clock) {
            Some(at) => self
                .language
                .row(name, &self.say(Phrase::Since { at: &at })),
            None => name.to_string(),
        };
        if self.is_open(project) {
            Line::Press(text, Press::Work)
        } else {
            Line::Aside(text)
        }
    }

    fn session(&self, row: &Row) -> String {
        if let RowStanding::LastSeen { at } = row.standing {
            return self.say(Phrase::WasWaiting {
                at: &(self.clock)(at),
            });
        }
        let since = row.since_at.map(self.clock);
        let since = since.as_deref();
        self.say(match row.doing {
            Doing::WaitsForLeave => Phrase::WaitsForLeave { since },
            Doing::WaitsForAnswer => Phrase::WaitsForAnswer { since },
            Doing::Unclear => Phrase::MayWait,
            Doing::Failed => Phrase::Failed { at: since },
            Doing::Works => Phrase::Works { since },
            Doing::Replied => Phrase::Idle { since },
        })
    }

    fn is_open(&self, project: &Project) -> bool {
        self.open == Some(project.key.as_str())
    }

    fn name<'b>(&'b self, project: &'b Project) -> &'b str {
        self.names
            .get(project.key.as_str())
            .map_or(&project.name, String::as_str)
    }

    fn say(&self, phrase: Phrase<'_>) -> String {
        phrase.say(self.language)
    }

    fn press(&self, phrase: Phrase<'_>, press: Press) -> Line {
        Line::Press(self.say(phrase), press)
    }

    fn aside(&self, phrase: Phrase<'_>) -> Line {
        Line::Aside(self.say(phrase))
    }
}

/// `None` for a session of a lost list that did not wait: what it does now is not known, and the line
/// on the lost list says so for all of them.
fn state_of(row: &Row) -> Option<Strongest> {
    match (row.standing, row.doing) {
        (RowStanding::Now, doing) if waits(doing) => Some(Strongest::Waits),
        (RowStanding::LastSeen { .. }, doing) if waits(doing) => Some(Strongest::WasWaiting),
        (RowStanding::LastSeen { .. }, _) => None,
        (RowStanding::Now, Doing::Unclear) => Some(Strongest::MayWait),
        (RowStanding::Now, Doing::Failed) => Some(Strongest::Failed),
        (RowStanding::Now, Doing::Works) => Some(Strongest::Works),
        (RowStanding::Now, _) => Some(Strongest::Idle),
    }
}

const fn waits(doing: Doing) -> bool {
    matches!(doing, Doing::WaitsForLeave | Doing::WaitsForAnswer)
}

/// Two projects that would read the same are told apart by the folders above, as many as it takes.
fn names(projects: &[Project]) -> BTreeMap<&str, String> {
    let read_as = |project: &Project, above: usize| {
        let folders: Vec<_> = Path::new(&project.key).iter().collect();
        let from = folders.len().saturating_sub(above + 1);
        let named = folders.get(from..).filter(|_| above > 0);
        short(&named.map_or_else(
            || project.name.clone(),
            |folders| folders.iter().collect::<PathBuf>().display().to_string(),
        ))
    };
    let named = projects.iter().map(|project| {
        let depth = Path::new(&project.key).iter().count();
        let is_its_own = |above: &usize| {
            let own = read_as(project, *above);
            let mut others = projects.iter().filter(|other| other.key != project.key);
            others.all(|other| read_as(other, *above) != own)
        };
        // Where cutting hides every difference, the whole path stands.
        let name = (0..depth)
            .find(is_its_own)
            .map_or_else(|| plain(&project.key), |above| read_as(project, above));
        (project.key.as_str(), name)
    });
    named.collect()
}

/// One line of plain text, cut in its middle and never inside a syllable.
fn short(name: &str) -> String {
    let plain = plain(name);
    let signs: Vec<&str> = plain.graphemes(true).collect();
    if signs.len() <= NAME_AT_MOST {
        return plain;
    }
    let (start, end) = (NAME_AT_MOST / 2, NAME_AT_MOST - NAME_AT_MOST / 2 - 1);
    let first = signs.iter().take(start);
    let last = signs.iter().skip(signs.len() - end);
    first.chain(&["…"]).chain(last).copied().collect()
}

fn plain(name: &str) -> String {
    name.chars().filter(|sign| !is_hidden(*sign)).collect()
}

/// A folder's name can hold signs that turn the text around or break the line.
const fn is_hidden(sign: char) -> bool {
    sign.is_control()
        || matches!(sign, '\u{200e}' | '\u{200f}' | '\u{2028}'..='\u{202e}' | '\u{2066}'..='\u{2069}')
}

fn capitalised(text: &str) -> String {
    let mut signs = text.chars();
    signs.next().map_or_else(String::new, |first| {
        first.to_uppercase().chain(signs).collect()
    })
}
