//! What stands in the panel under the item, row by row, from what the tower knows. Nothing here draws,
//! and nothing here is a time that passes: how long a session waits is worked out as it is drawn.

use std::cmp::Reverse;
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use atlas_contract::Moment;
use control_tower::{Doing, IconState, Missing, Project, Row, Sentence, Standing as RowStanding};
use tower_watch::{NotAsked, Standing, Whereabouts};
use unicode_segmentation::UnicodeSegmentation;

use super::Notice;
use super::words::{Language, Phrase};

#[cfg(test)]
mod tests;

/// In a notice a longer name keeps its two ends, which are what tells projects apart.
const NAME_AT_MOST: usize = 24;

/// All of the panel, from the top.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct Shown {
    /// One whose start nobody saw first, since it may be the longest, then the longest.
    pub(super) waits: Vec<Session>,
    pub(super) statement: Option<Statement>,
    /// Those last seen waiting, those that may wait and those that failed.
    pub(super) others: Vec<Session>,
    /// The last to change first, as in `idle`.
    pub(super) works: Vec<Session>,
    pub(super) idle: Vec<Session>,
    /// Atlas ends once no agent works.
    pub(super) leaves: bool,
}

impl Session {
    /// Work lists no session of the background, and none of a folder outside Git.
    pub(super) const fn opens_in_work(&self) -> bool {
        self.lives.is_some() && !self.is_in_background
    }
}

/// What Atlas has to say of no session in particular.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Statement {
    Calm,
    Lost {
        /// A session waits all the same.
        some_wait: bool,
        last_read_at: Option<Moment>,
    },
    Reading,
    NoFolder,
    SwitchedOff,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct Session {
    /// Tells it from every other, for as long as it runs.
    pub(super) agent: String,
    pub(super) project: String,
    /// None in the project's own folder.
    pub(super) worktree: Option<String>,
    pub(super) state: State,
    pub(super) since_at: Option<Moment>,
    pub(super) is_in_background: bool,
    /// Where Work shows it, if it does.
    pub(super) lives: Option<Whereabouts>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum State {
    Waits(Wish),
    /// It waited when the panel was opened, and does not now.
    WaitsNoMore,
    WasWaiting(Wish, Moment),
    MayWait,
    Failed,
    Works,
    Idle,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Wish {
    Leave,
    Answer,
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

/// `leaves`: Atlas ends once no agent works.
pub(super) fn shown(standing: &Standing, leaves: bool) -> Shown {
    let mut shown = Shown {
        waits: vec![],
        statement: None,
        others: vec![],
        works: vec![],
        idle: vec![],
        leaves,
    };
    shown.statement = match standing.not_asked {
        Some(NotAsked::NoFolder) => Some(Statement::NoFolder),
        Some(NotAsked::SwitchedOff) => Some(Statement::SwitchedOff),
        Some(NotAsked::NotToldYet) => Some(Statement::Reading),
        None => {
            shown.fill(standing);
            shown.statement_on(standing)
        }
    };
    shown
}

impl Shown {
    fn fill(&mut self, standing: &Standing) {
        let names = names(&standing.answer.projects);
        for project in &standing.answer.projects {
            for row in &project.rows {
                let Some(state) = state_of(row) else {
                    continue;
                };
                let session = Session {
                    agent: row.agent.clone(),
                    project: names
                        .get(project.key.as_str())
                        .unwrap_or(&project.name)
                        .clone(),
                    worktree: (row.place != project.name).then(|| plain(&row.place)),
                    state,
                    since_at: row.since_at,
                    is_in_background: row.is_in_background,
                    lives: standing.whereabouts(row),
                };
                match state {
                    State::Waits(_) => self.waits.push(session),
                    State::Works => self.works.push(session),
                    State::Idle | State::WaitsNoMore => self.idle.push(session),
                    State::WasWaiting(..) | State::MayWait | State::Failed => {
                        self.others.push(session);
                    }
                }
            }
        }
        self.waits
            .sort_by_key(|one| (one.since_at.is_some(), one.since_at));
        self.others.sort_by_key(|one| {
            let rank = match one.state {
                State::WasWaiting(..) => 0,
                State::MayWait => 1,
                _ => 2,
            };
            (rank, Reverse(one.since_at))
        });
        for group in [&mut self.works, &mut self.idle] {
            group.sort_by_key(|one| Reverse(one.since_at));
        }
    }

    /// Calm only where all was read; silence is no answer.
    fn statement_on(&self, standing: &Standing) -> Option<Statement> {
        let answer = &standing.answer;
        let lost = answer.gaps.iter().filter_map(|gap| match gap.missing {
            Missing::Lost { last_read_at } => Some(last_read_at),
            Missing::NotReadYet => None,
        });
        if let Some(last_read_at) = lost.min() {
            let some_wait = !self.waits.is_empty();
            return Some(Statement::Lost {
                some_wait,
                last_read_at,
            });
        }
        if !answer.gaps.is_empty() {
            return Some(Statement::Reading);
        }
        if !self.waits.is_empty() || !self.others.is_empty() {
            return None;
        }
        let is_calm = matches!(answer.sentence, Sentence::Quiet | Sentence::Works { .. });
        Some(if is_calm {
            Statement::Calm
        } else {
            Statement::Reading
        })
    }

    /// This, in the order in which a panel that stands open showed `before`: no row moves under the
    /// hand. A wait keeps its place whatever became of it, and what is new joins below the others.
    pub(super) fn in_the_place_of(mut self, before: &Self) -> Self {
        let mut new = std::mem::take(&mut self.waits);
        for old in &before.waits {
            let is_it = |one: &Session| one.agent == old.agent;
            let looked_at = [&mut new, &mut self.others];
            let now = looked_at
                .into_iter()
                .find_map(|list| Some(list.remove(list.iter().position(is_it)?)));
            if let Some(now) = now {
                self.waits.push(now);
            } else if self.is_lost() && matches!(old.state, State::MayWait | State::Failed) {
                self.waits.push(old.clone());
            } else if self.is_read() {
                self.waits.push(Session {
                    state: State::WaitsNoMore,
                    ..old.clone()
                });
            }
        }
        self.waits.append(&mut new);
        for (now, before) in [
            (&mut self.others, &before.others),
            (&mut self.works, &before.works),
            (&mut self.idle, &before.idle),
        ] {
            let stood = |one: &Session| before.iter().position(|old| old.agent == one.agent);
            now.sort_by_key(|one| stood(one).unwrap_or(before.len()));
        }
        self
    }

    const fn is_lost(&self) -> bool {
        matches!(self.statement, Some(Statement::Lost { .. }))
    }

    /// Whether a session that is not listed is known to wait no more. A lost list still names those
    /// that waited in it.
    const fn is_read(&self) -> bool {
        matches!(
            self.statement,
            None | Some(Statement::Calm | Statement::Lost { .. })
        )
    }
}

/// The names in the one line of a group.
#[derive(Debug, PartialEq, Eq)]
pub(super) enum Named<'a> {
    Projects(Vec<&'a str>),
    /// Of one project alone, which a row above names already.
    Worktrees {
        names: Vec<&'a str>,
        /// Sessions in the project's own folder.
        unnamed: usize,
    },
}

pub(super) fn named<'a>(group: &'a [Session], waits: &[Session]) -> Named<'a> {
    let mut projects: Vec<&str> = vec![];
    for one in group {
        if !projects.contains(&one.project.as_str()) {
            projects.push(&one.project);
        }
    }
    let [only] = projects.as_slice() else {
        return Named::Projects(projects);
    };
    if waits.iter().any(|one| one.project == *only) {
        let worktrees: Vec<&str> = group
            .iter()
            .filter_map(|one| one.worktree.as_deref())
            .collect();
        if !worktrees.is_empty() {
            let unnamed = group.len() - worktrees.len();
            return Named::Worktrees {
                names: worktrees,
                unnamed,
            };
        }
    }
    Named::Projects(projects)
}

/// What a notice says of a project in which sessions wait, and where to answer. None where nothing
/// waits there.
pub(super) fn notice(
    standing: &Standing,
    project: &str,
    language: Language,
    clock: &dyn Fn(Moment) -> String,
) -> Option<Notice> {
    let projects = &standing.answer.projects;
    let names = names(projects);
    let project = projects.iter().find(|one| one.key == project)?;
    let rows = project.rows.iter();
    let waiting: Vec<(&Row, Wish)> = rows
        .filter_map(|row| match state_of(row)? {
            State::Waits(wish) => Some((row, wish)),
            _ => None,
        })
        .collect();
    let count = waiting.len();
    let what = match waiting.as_slice() {
        [] => return None,
        [(row, wish)] => {
            let since = row.since_at.map(clock);
            let since = since.as_deref();
            match wish {
                Wish::Leave => Phrase::WaitsForLeave { since },
                Wish::Answer => Phrase::WaitsForAnswer { since },
            }
            .say(language)
        }
        _ => Phrase::ManyWait { count }.say(language),
    };
    let there = if waiting.iter().all(|(row, _)| row.is_in_background) {
        Phrase::InBackground { count }
    } else {
        Phrase::AnswerThere { count }
    };
    let name = names.get(project.key.as_str()).unwrap_or(&project.name);
    Some(Notice {
        title: language.row(&short(name), &what),
        body: there.say(language),
    })
}

/// `None` for a session of a lost list that did not wait: what it does now is not known, and the
/// statement on the lost list says so for all of them.
fn state_of(row: &Row) -> Option<State> {
    let wish = match row.doing {
        Doing::WaitsForLeave => Some(Wish::Leave),
        Doing::WaitsForAnswer => Some(Wish::Answer),
        _ => None,
    };
    match (row.standing, wish) {
        (RowStanding::Now, Some(wish)) => Some(State::Waits(wish)),
        (RowStanding::LastSeen { at }, Some(wish)) => Some(State::WasWaiting(wish, at)),
        (RowStanding::LastSeen { .. }, None) => None,
        (RowStanding::Now, None) => Some(match row.doing {
            Doing::Unclear => State::MayWait,
            Doing::Failed => State::Failed,
            Doing::Works => State::Works,
            _ => State::Idle,
        }),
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
        plain(&named.map_or_else(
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
