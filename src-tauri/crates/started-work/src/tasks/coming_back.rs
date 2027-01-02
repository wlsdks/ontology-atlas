//! What a work keeps on the disk, and how it is found again after a restart.

use agent_talk::program::{ModelName, TalkProgram};

use super::cut_off::ItsAgent;
use super::ends::AgentTalksIn;
use super::rules::RunsWith;
use super::{
    FOLDER_LOOKED_AT_AGAIN, Instant, MutexGuard, Opens, Path, PathBuf, Phase, PoisonError, Shared,
    StartedWork, Task, Uuid, title_of,
};
use crate::answers::{InTheAccount, LostLine, OtherConversation, Place, Refusal};
use crate::branch_name::{MOST_KEPT, in_one_line, short_line};
use crate::checks_seen::KeptChecks;
use crate::kept_lines::{KeptLine, KeptLines, Saved, WithoutALine};
use crate::place::{Glance, Look};
use crate::terminals;
use crate::what_came::{AsKept, KeptEnd, KeptTurn, OfATurn, ReportAsked};
use masked_words::without_secrets;

/// Whether the disk has a work as it is now, or is to have nothing of it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum IsSaved {
    Yes,
    No,
}

/// The last look at a work's folder.
pub(super) struct Looked {
    pub(super) place: Place,
    glance: Glance,
    at: Instant,
}

struct Asked {
    id: Uuid,
    repository: PathBuf,
    folder: PathBuf,
    branch: String,
}

impl Asked {
    fn of(task: &Task) -> Self {
        Self {
            id: task.id,
            repository: task.asked_in(),
            folder: task.folder.clone(),
            branch: task.branch.clone(),
        }
    }
}

impl StartedWork {
    /// Keeps the lines in `folder` from here on, and lists the works that are kept there. Without this
    /// call nothing is kept.
    pub fn keep_in(&self, folder: &Path) {
        let tools = self.settings.commands().collect();
        *self.lines() = Some(KeptLines::in_folder(folder.to_path_buf(), tools));
    }

    /// Taken before [`Self::held`] wherever both are.
    fn lines(&self) -> MutexGuard<'_, Option<KeptLines>> {
        self.held.lines()
    }

    /// The kept works this run did not start itself, once, with the agents that went on without Atlas.
    pub(super) fn bring_back(&self) {
        self.bring_back_lines();
        #[cfg(unix)]
        self.take_back_once();
    }

    fn bring_back_lines(&self) {
        let lines = self.lines();
        let Some(store) = lines.as_ref().filter(|_| !self.held().is_brought_back) else {
            return;
        };
        let (found, lost) = store.all();
        let mut held = self.held();
        let mut kept: Vec<Task> = Vec::new();
        for line in found {
            let here = || held.tasks.iter().chain(&kept);
            if here().any(|task| line.first == task.session) {
                continue;
            }
            let is_free = |id: &Uuid| here().all(|task| task.id != *id);
            let id = line.id.filter(is_free).unwrap_or(line.first);
            // No other line is read.
            let Some(program) = self.settings.called(&line.tool) else {
                continue;
            };
            kept.push(Task::brought_back(id, program, line));
        }
        for account in kept.iter().filter_map(|task| task.account.as_ref()) {
            self.accounts.is_of_a_task(&account.folder);
        }
        held.tasks.splice(0..0, kept);
        held.lost = lost;
        held.is_brought_back = true;
    }

    /// The kept lines that cannot be shown.
    pub fn lost(&self) -> Result<Vec<LostLine>, Refusal> {
        terminals::all(&self.host).ok_or(Refusal::NotSupportedHere)?;
        self.bring_back();
        Ok(self.held().lost.clone())
    }

    /// Writes the line of a work as it is now. A line that cannot be written stops nothing: the row
    /// says that the work will not be listed after a restart.
    pub(super) fn keep(&self, id: Uuid) {
        self.held.save(id, WithoutALine::Write);
    }

    /// The same of a work that has a line, and of no other.
    pub(super) fn keep_on(&self, id: Uuid) {
        self.held.save(id, WithoutALine::Leave);
    }

    /// Another Atlas may have taken a work off the list meanwhile.
    pub(super) fn see_what_is_kept(&self) {
        let lines = self.lines();
        let Some(store) = lines.as_ref() else { return };
        for task in &mut self.held().tasks {
            let was_kept = std::mem::replace(&mut task.is_kept, store.has(task.session));
            if was_kept && !task.is_kept && matches!(store.standing(task.session), Ok(None)) {
                task.line_is_gone();
            }
        }
    }

    /// Removes the line of a work that is not to come back. The row of this run stays.
    pub(super) fn forget_line(&self, id: Uuid) {
        let lines = self.lines();
        let Some(first) = self.held().find(id).map(|task| task.session) else {
            return;
        };
        let is_gone = lines
            .as_ref()
            .is_none_or(|store| store.remove(first).is_ok());
        if is_gone && let Some(task) = self.held().find(id) {
            task.is_kept = false;
        }
    }

    /// Gives the work a name; an empty one takes it away. One the disk does not take is refused, or a
    /// restart would bring the old one back.
    pub fn rename(&self, id: Uuid, name: &str) -> Result<(), Refusal> {
        let typed = in_one_line(name);
        let count = typed.chars().count();
        if count > MOST_KEPT {
            return Err(Refusal::TooLong {
                most: MOST_KEPT,
                count,
            });
        }
        let name = short_line(&without_secrets(&typed));
        let (before, is_ready) = {
            let mut held = self.held();
            let task = held.find(id).ok_or(Refusal::Unknown)?;
            let name = (!name.is_empty()).then_some(name);
            let before = std::mem::replace(&mut task.name, name);
            (before, task.phase == Phase::Ready)
        };
        if is_ready && self.held.save(id, WithoutALine::Write) == IsSaved::No {
            if let Some(task) = self.held().find(id) {
                task.name = before;
            }
            return Err(Refusal::NotSaved);
        }
        Ok(())
    }

    /// Removes the line of a work whose row can still be put back.
    pub fn set_aside(&self, id: Uuid) -> Result<(), Refusal> {
        let lines = self.lines();
        let mut held = self.held();
        let terminals = terminals::all(&self.host).ok_or(Refusal::NotSupportedHere)?;
        let task = held.find(id).ok_or(Refusal::Unknown)?;
        task.may_be_taken_off(&terminals)?;
        if let Some(store) = lines.as_ref() {
            let line = store
                .take_out(task.session)
                .map_err(|error| line_stays(&error))?;
            task.line_taken_out = line.or_else(|| task.line_taken_out.take());
        }
        task.is_kept = false;
        Ok(())
    }

    /// Writes the line that [`Self::set_aside`] removed.
    pub fn put_back(&self, id: Uuid) -> Result<(), Refusal> {
        let lines = self.lines();
        let mut held = self.held();
        let task = held.find(id).ok_or(Refusal::Unknown)?;
        if let (Some(store), Some(line)) = (lines.as_ref(), task.line_taken_out.take()) {
            let line = task.line().over(line);
            task.is_kept = store.save(&line, WithoutALine::Write).is_ok();
        }
        Ok(())
    }

    /// Forgets the task and its message, and removes its line. The folder and the branch stay. The id
    /// of a [`LostLine`] removes that file where it is damaged.
    pub fn take_off(&self, id: Uuid) -> Result<(), Refusal> {
        let lines = self.lines();
        let mut held = self.held();
        let terminals = terminals::all(&self.host).ok_or(Refusal::NotSupportedHere)?;
        if held.lost.iter().any(|lost| lost.id == Some(id)) {
            let store = lines.as_ref().ok_or(Refusal::Unknown)?;
            store.remove(id).map_err(|error| line_stays(&error))?;
            held.lost.retain(|lost| lost.id != Some(id));
            return Ok(());
        }
        let task = held.find(id).ok_or(Refusal::Unknown)?;
        task.may_be_taken_off(&terminals)?;
        if let Some(store) = lines.as_ref() {
            store
                .remove(task.session)
                .map_err(|error| line_stays(&error))?;
        }
        if task.phase == Phase::Ready {
            held.taken_off.push(id);
        }
        held.tasks.retain(|task| task.id != id);
        drop(held);
        if let Some(talks) = self.talks.get() {
            talks.left_the_list(id);
        }
        Ok(())
    }

    /// Looks again at the folders of which the disk says something new, and for a while at those that
    /// were not there. Git is not asked for the others.
    pub(super) fn look_at_folders(&self) {
        let asked: Vec<(Asked, Option<(Glance, bool)>)> = self
            .held()
            .tasks
            .iter()
            .filter(|task| task.phase == Phase::Ready && !task.is_opening)
            .map(|task| {
                let last = task.looked.as_ref().map(|looked| {
                    let holds = looked.place == Place::There
                        || looked.at.elapsed() < FOLDER_LOOKED_AT_AGAIN;
                    (looked.glance.clone(), holds)
                });
                (Asked::of(task), last)
            })
            .collect();
        let mut look = Look::new(&self.settings);
        for (asked, last) in asked {
            let glance = Glance::at(&asked.repository, &asked.folder, &self.settings);
            if last.is_none_or(|(before, holds)| !holds || before != glance) {
                self.look_at(&mut look, &asked, glance);
            }
        }
    }

    /// The place of one work's folder, asked now.
    pub(super) fn place_now(&self, id: Uuid) -> Result<Place, Refusal> {
        let asked = self
            .held()
            .find(id)
            .map(|task| Asked::of(task))
            .ok_or(Refusal::Unknown)?;
        let glance = Glance::at(&asked.repository, &asked.folder, &self.settings);
        Ok(self.look_at(&mut Look::new(&self.settings), &asked, glance))
    }

    fn look_at(&self, look: &mut Look<'_>, asked: &Asked, glance: Glance) -> Place {
        let seen = look.at(&asked.repository, &asked.folder, &asked.branch);
        let mut is_spelled_anew = false;
        let is_commit_unknown = self
            .held()
            .find(asked.id)
            .is_some_and(|task| task.commit.is_none());
        let commit = (is_commit_unknown && seen.place == Place::There)
            .then(|| look.first_commit(&asked.repository, &asked.folder, &asked.branch))
            .flatten();
        if let Some(task) = self.held().find(asked.id) {
            task.commit = task.commit.take().or(commit);
            task.looked = Some(Looked {
                place: seen.place.clone(),
                glance,
                at: Instant::now(),
            });
            if let Some(own) = seen.own_path {
                is_spelled_anew = task.is_kept && task.folder != own;
                task.folder = own;
            }
        }
        let is_told = matches!(seen.place, Place::There | Place::Gone { .. });
        let is_tidied = is_told && self.follow_tidied(asked.id, seen.place == Place::There);
        if seen.is_over && !is_tidied {
            self.forget_line(asked.id);
        } else if is_spelled_anew {
            self.keep_on(asked.id);
        }
        seen.place
    }
}

impl Shared {
    fn lines(&self) -> MutexGuard<'_, Option<KeptLines>> {
        self.lines.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Whether a line can be written at all.
    pub(super) fn keeps_lines(&self) -> bool {
        self.lines().is_some()
    }

    /// The line of a work as the disk has it now.
    pub(super) fn standing(&self, first: Uuid) -> Option<KeptLine> {
        self.lines().as_ref()?.standing(first).ok()?
    }

    /// [`IsSaved::No`] where the disk does not have the work as it is now; an older line of it may stand.
    /// No line comes back that a person took off here, or that another Atlas did.
    pub(super) fn save(&self, id: Uuid, without_a_line: WithoutALine) -> IsSaved {
        let lines = self.lines();
        let Some(store) = lines.as_ref() else {
            return IsSaved::Yes;
        };
        let read = self.held().find(id).and_then(|task| {
            let is_wanted = task.is_kept || without_a_line == WithoutALine::Write;
            (is_wanted && task.line_taken_out.is_none()).then(|| (task.line(), task.is_kept))
        });
        let Some((line, is_kept)) = read else {
            return IsSaved::Yes;
        };
        let without_a_line = if is_kept {
            WithoutALine::Leave
        } else {
            without_a_line
        };
        self.write(store, &line, id, without_a_line)
    }

    fn write(
        &self,
        store: &KeptLines,
        line: &KeptLine,
        id: Uuid,
        without_a_line: WithoutALine,
    ) -> IsSaved {
        let saved = store.save(line, without_a_line);
        if let Some(task) = self.held().find(id) {
            match saved {
                Ok(Saved::Written) => (task.is_kept, task.was_taken_off) = (true, false),
                Ok(Saved::NoLine) => task.line_is_gone(),
                Err(_) => task.is_kept = store.has(line.first),
            }
        }
        if saved.is_ok() {
            IsSaved::Yes
        } else {
            IsSaved::No
        }
    }

    /// Changes what came of a task and has its line say so. `change` is given how many turns the task had,
    /// also by another Atlas, whose end of it is taken in first. `None` where the task is off the list, here
    /// or by another Atlas.
    ///
    /// The lines are held from the first look to the write, so none is taken off in between.
    pub(super) fn change<T>(
        &self,
        id: Uuid,
        change: impl FnOnce(&mut Task, u64) -> T,
    ) -> Option<(T, IsSaved)> {
        let lines = self.lines();
        let (first, is_kept) = self
            .held()
            .find(id)
            .map(|task| (task.session, task.is_kept))?;
        let store = lines.as_ref().filter(|_| is_kept);
        let standing = store.map(|store| store.standing(first));
        let (done, line) = {
            let mut held = self.held();
            let task = held.find(id)?;
            let mut turns = 0;
            match standing {
                Some(Ok(Some(standing))) => {
                    turns = standing.turns();
                    task.takes_in(standing);
                }
                Some(Ok(None)) => task.line_is_gone(),
                Some(Err(_)) | None => {}
            }
            if task.was_taken_off {
                return None;
            }
            turns = turns.max(task.turns());
            (change(task, turns), task.line())
        };
        let is_saved = match store {
            Some(store) => self.write(store, &line, id, WithoutALine::Leave),
            None => IsSaved::Yes,
        };
        Some((done, is_saved))
    }
}

fn line_stays(error: &confined_files::StoredError) -> Refusal {
    Refusal::LineStays {
        reason: error.to_string(),
    }
}

impl Task {
    fn may_be_taken_off(&self, all: &[crate::TaskTerminal]) -> Result<(), Refusal> {
        if self.is_on_its_way() || self.is_folder_claimed {
            return Err(Refusal::Busy);
        }
        if self.row(all).terminals.iter().any(|one| one.is_running) {
            return Err(Refusal::TerminalsRun);
        }
        if self.tidied.as_ref().is_some_and(|it| it.changes.is_some()) {
            return Err(Refusal::HoldsFiles);
        }
        Ok(())
    }

    /// Whoever took the line off wants none of its words kept, so they are let go here as well.
    fn line_is_gone(&mut self) {
        (self.is_kept, self.was_taken_off) = (false, true);
        (self.last_turn, self.came, self.checks) = (None, None, None);
    }

    fn turns(&self) -> u64 {
        let turn = self.last_turn.as_ref().map_or(0, OfATurn::turn);
        turn.max(self.came.as_ref().map_or(0, OfATurn::turn))
    }

    /// What another Atlas heard of the task, or was told of its end.
    fn takes_in(&mut self, standing: KeptLine) {
        let own = self.last_turn.take().map(AsKept::Known);
        self.last_turn = AsKept::newer(own, standing.last_turn).and_then(AsKept::known);
        let own = self.came.take().map(AsKept::Known);
        let came = AsKept::newer(own, standing.what_came).and_then(AsKept::known);
        self.came = came.map(KeptEnd::short);
        let own = self.checks.take().map(AsKept::Known);
        let checks = AsKept::newer(own, standing.checks_seen).and_then(AsKept::known);
        self.checks = checks.map(KeptChecks::short);
    }

    /// Its agent went on without Atlas, so what its line says of it holds still.
    #[cfg(unix)]
    pub(super) fn was_never_cut_off(&mut self, line: KeptLine) {
        (self.last_turn, self.came, self.checks) = (None, None, None);
        self.takes_in(line);
    }

    /// The work of a line, stopped.
    fn brought_back(id: Uuid, program: &'static dyn TalkProgram, line: KeptLine) -> Self {
        let session = line.first;
        let title = title_of(&line.work, &line.branch);
        let last_turn = line.last_turn.and_then(AsKept::known);
        let came = line.what_came.and_then(AsKept::known).map(KeptEnd::short);
        let last_turn = last_turn.map(KeptTurn::heard_no_more);
        let checks = line.checks_seen.and_then(AsKept::known);
        let mut checks = checks.map(KeptChecks::short);
        let is_cut_off = |turn: &&KeptTurn| turn.ended_at.is_none();
        let cut_off = last_turn.as_ref().filter(is_cut_off);
        let is_at_work = cut_off.is_some_and(KeptTurn::waits_to_go_on);
        let its_agent = ItsAgent::of_an_earlier_run(line.agent_open, is_at_work);
        let cut_off = cut_off.map(|turn| KeptEnd::not_heard(session, turn));
        // What the agent did until Atlas was closed was not written down.
        if let Some(checks) = checks.as_mut().filter(|_| cut_off.is_some()) {
            checks.has_a_gap();
        }
        let came = match (came, cut_off) {
            (Some(came), Some(cut_off)) => Some(came.followed_by(cut_off)),
            (came, cut_off) => came.or(cut_off),
        };
        Self {
            id,
            program,
            session,
            named: line.named,
            goes_on_only: false,
            spare: line.conversations.get(1).copied(),
            begun: Vec::new(),
            is_of_earlier_run: true,
            is_agent_opened: !line.conversations.is_empty(),
            its_agent,
            repository: line.repository,
            shared: PathBuf::new(),
            title,
            work: line.work,
            name: line.name,
            message: None,
            report_asked: if line.report_asked {
                ReportAsked::Yes
            } else {
                ReportAsked::No
            },
            opens: if line.without_agent {
                Opens::Shell
            } else {
                Opens::Agent
            },
            last_turn,
            came,
            checks,
            branch: line.branch,
            folder: line.worktree,
            account_is_there: line.account.is_none(),
            has_begun: line.has_begun,
            conversation: InTheAccount::NotSeen,
            account_check: None,
            account: line.account,
            runs_with: RunsWith {
                model: line.model.as_deref().and_then(ModelName::read),
                rules: line.rules,
            },
            rules_refused: None,
            is_cleared_of_rules: false,
            commit: None,
            base_gone: None,
            started_at: line.started_at,
            phase: Phase::Ready,
            looked: None,
            is_kept: true,
            was_taken_off: false,
            line_taken_out: None,
            tidied: line.tidied,
            let_go: None,
            is_folder_claimed: false,
            has_made_branch: line.made_branch,
            left_before: Vec::new(),
            set_up: None,
            terminals: Vec::new(),
            last_agent: None,
            agent_talks_in: AgentTalksIn::NotHeard,
            may_have_sent: true,
            is_opening: false,
            is_ending: false,
        }
    }

    fn line(&self) -> KeptLine {
        let mut line = KeptLine::new(
            self.session,
            self.program.command(),
            self.repository.clone(),
            self.folder.clone(),
            self.branch.clone(),
        );
        line.id = Some(self.id);
        line.work.clone_from(&self.work);
        line.name.clone_from(&self.name);
        line.account.clone_from(&self.account);
        let model = self.runs_with.model.as_ref();
        line.model = model.map(|model| model.as_str().to_owned());
        line.rules.clone_from(&self.runs_with.rules);
        if self.is_agent_opened {
            line.conversations = std::iter::once(self.session).chain(self.spare).collect();
            line.named.clone_from(&self.named);
        }
        line.started_at = self.started_at;
        line.has_begun = self.has_begun;
        line.report_asked = self.report_asked == ReportAsked::Yes;
        line.without_agent = self.is_without_agent();
        line.agent_open = self.its_agent != ItsAgent::Gone;
        line.made_branch = self.has_made_branch;
        line.last_turn = self.last_turn.clone().map(AsKept::Known);
        line.what_came = self.came.clone().map(AsKept::Known);
        line.checks_seen = self.checks.clone().map(AsKept::Known);
        line.tidied.clone_from(&self.tidied);
        line.let_go.clone_from(&self.let_go);
        line
    }

    pub(super) fn other_conversation(
        &self,
        all: &[crate::TaskTerminal],
    ) -> Option<OtherConversation> {
        let live = self.live_conversation(all);
        let session = self.conversations().find(|one| *one != live)?;
        Some(OtherConversation {
            session,
            has_begun: self.begun.contains(&session),
        })
    }
}
