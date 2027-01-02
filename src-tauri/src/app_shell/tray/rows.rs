//! What stands in the panel under the item, row by row, from what the tower knows. Nothing here draws,
//! and nothing here is a time that passes: how long a session waits is worked out as it is drawn.

use std::cmp::Reverse;
use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};
use std::time::Duration;

use atlas_contract::Moment;
use control_tower::{
    Answer, Doing, Gap, IconState, Missing, Project, Row, Sentence, Standing as RowStanding,
};
use tower_watch::{NotAsked, Standing};

use super::Notice;
use crate::app_shell::asks_of_tasks::Task;
use crate::app_shell::control_tower::{Asking, Ended};
use crate::app_shell::outside_window::sessions::{Session, Shown, State, Statement, Wish, short};
use crate::app_shell::outside_window::spelled_out::on_one_line;
use crate::app_shell::outside_window::words::{Language, Phrase};
use crate::app_shell::this_mac::Listed;

mod of_tasks;
#[cfg(test)]
mod tests;

/// The lists name sessions of this program alone.
const CLAUDE_CODE: &str = "Claude Code";

impl Shown {
    /// What a reading of this Mac has to know of them.
    pub(super) fn listed(&self) -> Listed {
        let every = [&self.waits, &self.others, &self.works, &self.idle];
        let lives = every
            .into_iter()
            .flatten()
            .filter_map(|one| one.lives.as_ref());
        let repositories: BTreeSet<_> = lives.clone().map(|it| it.repository.clone()).collect();
        Listed {
            repositories: repositories.into_iter().collect(),
            processes: lives.map(|it| it.process).collect(),
        }
    }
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

/// The panel under it shows `shown`, and the two say the same of who waits.
pub(super) fn item(standing: &Standing, shown: &Shown, language: Language) -> Item {
    let answer = &standing.answer;
    let count = |doing: fn(Doing) -> bool| {
        let rows = answer.projects.iter().flat_map(|project| &project.rows);
        rows.filter(|row| row.standing == RowStanding::Now && doing(row.doing))
            .count()
    };
    let icon = match answer.icon {
        IconState::NeedsYou { .. } if shown.waits.is_empty() => beneath(answer),
        icon => icon,
    };
    let (picture, phrase) = match (standing.not_asked, icon) {
        _ if !shown.waits.is_empty() => {
            let count = shown.waits.len();
            (Picture::NeedsYou, Phrase::SpokenWaits { count })
        }
        (Some(NotAsked::NoFolder), _) => (Picture::NothingKnown, Phrase::SpokenNoFolder),
        (Some(NotAsked::SwitchedOff), _) => (Picture::NothingKnown, Phrase::SpokenSwitchedOff),
        (Some(NotAsked::NotToldYet), _) | (None, IconState::NotReadYet) => {
            (Picture::NothingKnown, Phrase::SpokenReading)
        }
        (None, IconState::Trouble) => {
            let unclear = count(|doing| doing == Doing::Unclear);
            let phrase = if answer.gaps.iter().any(is_lost) {
                Phrase::SpokenLost
            } else if unclear > 0 {
                Phrase::SpokenUnclear { count: unclear }
            } else {
                let count = count(|doing| doing == Doing::Failed);
                Phrase::SpokenFailed { count }
            };
            (Picture::Trouble, phrase)
        }
        (None, IconState::Working | IconState::NeedsYou { .. }) => {
            let count = shown.works.len();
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

const fn is_lost(gap: &Gap) -> bool {
    matches!(gap.missing, Missing::Lost { .. })
}

/// What there is to see where every wait of `answer` got its answer since: those agents work again.
fn beneath(answer: &Answer) -> IconState {
    let mut rows = answer.projects.iter().flat_map(|project| &project.rows);
    let is_trouble = |row: &Row| matches!(row.doing, Doing::Unclear | Doing::Failed);
    if answer.gaps.iter().any(is_lost) || rows.any(is_trouble) {
        IconState::Trouble
    } else {
        IconState::Working
    }
}

/// `leaves`: Atlas ends once no agent works.
pub(super) fn shown(standing: &Standing, asking: &Asking, leaves: bool) -> Shown {
    let mut shown = Shown {
        waits: vec![],
        statement: None,
        others: vec![],
        works: vec![],
        idle: vec![],
        sessions: asking.sessions.clone(),
        leaves,
    };
    if standing.not_asked.is_none() {
        shown.fill(standing, asking);
    }
    shown.waits.extend(of_tasks::rows(standing, asking));
    shown
        .waits
        .sort_by_key(|one| (one.since_at.is_some(), one.since_at));
    shown.statement = match standing.not_asked {
        Some(NotAsked::NoFolder) => Some(Statement::NoFolder),
        Some(NotAsked::SwitchedOff) => Some(Statement::SwitchedOff),
        Some(NotAsked::NotToldYet) => Some(Statement::Reading),
        None => shown.statement_on(standing),
    };
    shown
}

impl Shown {
    fn fill(&mut self, standing: &Standing, asking: &Asking) {
        let names = names(&standing.answer.projects);
        for project in &standing.answer.projects {
            for row in &project.rows {
                let state = match state_of(row) {
                    Some(State::Waits(_)) if asking.answered.contains(&row.agent) => State::Works,
                    Some(state) if !of_tasks::is_of_one(row, asking) => state,
                    _ => continue,
                };
                let session = Session {
                    agent: row.agent.clone(),
                    project: names
                        .get(project.key.as_str())
                        .unwrap_or(&project.name)
                        .clone(),
                    worktree: (row.place != project.name).then(|| on_one_line(&row.place)),
                    state,
                    since_at: row.since_at,
                    is_in_background: row.is_in_background,
                    lives: standing.whereabouts(row),
                    task: None,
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
        // An older list may still name a wait: it got its answer since, or it would stand above.
        Some(if answer.sentence == Sentence::NotReadYet {
            Statement::Reading
        } else {
            Statement::Calm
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
}

/// The names in the one line of a group.
#[derive(Debug, PartialEq, Eq)]
pub(super) enum Named<'a> {
    Projects(Vec<&'a str>),
    /// Of one project alone, which stands before them.
    Worktrees {
        names: Vec<&'a str>,
        /// Sessions in the project's own folder.
        unnamed: usize,
    },
}

pub(super) fn named(group: &[Session]) -> Named<'_> {
    let mut projects: Vec<&str> = vec![];
    for one in group {
        if !projects.contains(&one.project.as_str()) {
            projects.push(&one.project);
        }
    }
    let worktrees: Vec<&str> = group
        .iter()
        .filter_map(|one| one.worktree.as_deref())
        .collect();
    if projects.len() > 1 || worktrees.is_empty() {
        return Named::Projects(projects);
    }
    Named::Worktrees {
        unnamed: group.len() - worktrees.len(),
        names: worktrees,
    }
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

/// What a notice says of work that is over: the project, how long it took, and in which of its worktrees.
pub(super) fn notice_of_end(
    standing: &Standing,
    ended: &Ended,
    language: Language,
) -> Option<Notice> {
    let projects = &standing.answer.projects;
    let names = names(projects);
    let project = projects.iter().find(|one| one.key == ended.project)?;
    let row = project.rows.iter().find(|row| row.agent == ended.agent)?;
    let minutes = ended.took.as_secs() / 60;
    let name = names.get(project.key.as_str()).unwrap_or(&project.name);
    let what = Phrase::FinishedAfter { minutes }.say(language);
    let place = (row.place != project.name).then(|| short(&row.place));
    Some(Notice {
        title: language.row(&short(name), &what),
        body: place.map_or_else(
            || CLAUDE_CODE.into(),
            |place| format!("{CLAUDE_CODE} · {place}"),
        ),
    })
}

/// The same of a task of Atlas, also of one that took no minute and of an agent no list names. It says the
/// folders alone, since a task is named by what the person typed.
pub(super) fn notice_of_task(task: &Task, took: Duration, language: Language) -> Notice {
    let minutes = took.as_secs() / 60;
    let what = if minutes == 0 {
        Phrase::Finished
    } else {
        Phrase::FinishedAfter { minutes }
    };
    let name = |folder: &Path| {
        let name = folder.file_name().unwrap_or(folder.as_os_str());
        short(&name.to_string_lossy())
    };
    Notice {
        title: language.row(&name(&task.repository), &what.say(language)),
        body: name(&task.folder),
    }
}

/// So many that one notice each would fill the screen, as where dozens were gone on with at once.
const MANY: usize = 4;
/// How many of them one notice names.
const NAMED: usize = 3;

/// The notices of work that ended in one look, or one that stands for all of them.
pub(super) fn told_together(notices: Vec<Notice>, language: Language) -> Vec<Notice> {
    let count = notices.len();
    if count < MANY {
        return notices;
    }
    let named: Vec<_> = notices
        .into_iter()
        .take(NAMED)
        .map(|one| one.body)
        .collect();
    vec![Notice {
        title: Phrase::ManyFinished { count }.say(language),
        body: format!("{}…", named.join(", ")),
    }]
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

/// Two projects that would read the same are told apart by the folders above, as many as it takes.
fn names(projects: &[Project]) -> BTreeMap<&str, String> {
    let read_as = |project: &Project, above: usize| {
        let folders: Vec<_> = Path::new(&project.key).iter().collect();
        let from = folders.len().saturating_sub(above + 1);
        let named = folders.get(from..).filter(|_| above > 0);
        on_one_line(&named.map_or_else(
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
        let name = (0..depth).find(is_its_own).map_or_else(
            || on_one_line(&project.key),
            |above| read_as(project, above),
        );
        (project.key.as_str(), name)
    });
    named.collect()
}
