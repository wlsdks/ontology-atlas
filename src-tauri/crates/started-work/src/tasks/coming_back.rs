//! What a work keeps on the disk, and how it is found again after a restart.

use super::{
    FOLDER_LOOKED_AT_AGAIN, Instant, MutexGuard, Path, PathBuf, Phase, PoisonError, Shared,
    StartedWork, Task, Uuid, title_of,
};
use crate::answers::{InTheAccount, LostLine, OtherConversation, Place, Refusal};
use crate::branch_name::{MOST_KEPT, in_one_line, short_line};
use crate::kept_lines::{KeptLine, KeptLines};
use crate::masked_words::without_secrets;
use crate::place::{Glance, Look};
use crate::terminals;
use crate::what_came::{AsKept, KeptEnd, KeptTurn, ReportAsked};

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
            repository: task.repository.clone(),
            folder: task.folder.clone(),
            branch: task.branch.clone(),
        }
    }
}

impl StartedWork {
    /// Keeps the lines in `folder` from here on, and lists the works that are kept there. Without this
    /// call nothing is kept.
    pub fn keep_in(&self, folder: &Path) {
        *self.lines() = Some(KeptLines::in_folder(folder.to_path_buf()));
    }

    /// Taken before [`Self::held`] wherever both are.
    fn lines(&self) -> MutexGuard<'_, Option<KeptLines>> {
        self.held.lines()
    }

    /// The kept works this run did not start itself, once.
    pub(super) fn bring_back(&self) {
        let lines = self.lines();
        let Some(store) = lines.as_ref().filter(|_| !self.held().is_brought_back) else {
            return;
        };
        let (found, lost) = store.all();
        let mut held = self.held();
        let kept: Vec<Task> = found
            .into_iter()
            .filter(|line| {
                let is_own = |task: &Task| line.first == task.session;
                !held.tasks.iter().any(is_own)
            })
            .map(Task::brought_back)
            .collect();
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
        let _ = self.save(id);
    }

    /// `false` where the disk does not have the work as it is now; an older line of it may stand.
    pub(super) fn save(&self, id: Uuid) -> bool {
        self.held.save(id)
    }

    /// Another Atlas may have taken a work off the list meanwhile.
    pub(super) fn see_what_is_kept(&self) {
        let lines = self.lines();
        let Some(store) = lines.as_ref() else { return };
        for task in &mut self.held().tasks {
            task.is_kept = store.has(task.session);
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
        if is_ready && !self.save(id) {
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
            task.is_kept = store.save(&task.line().over(line)).is_ok();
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
        if seen.is_over {
            self.forget_line(asked.id);
        } else if is_spelled_anew {
            self.keep(asked.id);
        }
        seen.place
    }
}

impl Shared {
    fn lines(&self) -> MutexGuard<'_, Option<KeptLines>> {
        self.lines.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// As [`StartedWork::save`].
    pub(super) fn save(&self, id: Uuid) -> bool {
        let lines = self.lines();
        let Some(store) = lines.as_ref() else {
            return true;
        };
        let Some(line) = self.held().find(id).map(|task| task.line()) else {
            return true;
        };
        let is_saved = store.save(&line).is_ok();
        if let Some(task) = self.held().find(id) {
            task.is_kept = is_saved || store.has(line.first);
        }
        is_saved
    }
}

fn line_stays(error: &confined_files::StoredError) -> Refusal {
    Refusal::LineStays {
        reason: error.to_string(),
    }
}

impl Task {
    fn may_be_taken_off(&self, all: &[crate::TaskTerminal]) -> Result<(), Refusal> {
        if self.is_on_its_way() {
            return Err(Refusal::Busy);
        }
        if self.row(all).terminals.iter().any(|one| one.is_running) {
            return Err(Refusal::TerminalsRun);
        }
        Ok(())
    }

    /// The work of a line, stopped.
    fn brought_back(line: KeptLine) -> Self {
        let session = line.first;
        let title = title_of(&line.work, &line.branch);
        let last_turn = line.last_turn.and_then(AsKept::known);
        let came = line.what_came.and_then(AsKept::known).map(KeptEnd::short);
        let is_cut_off = |turn: &&KeptTurn| turn.ended_at.is_none();
        let cut_off = last_turn.as_ref().filter(is_cut_off);
        let cut_off = cut_off.map(|turn| KeptEnd::not_heard(session, turn));
        let came = match (came, cut_off) {
            (Some(came), Some(cut_off)) => Some(came.followed_by(cut_off)),
            (came, cut_off) => came.or(cut_off),
        };
        Self {
            id: session,
            session,
            spare: line.conversations.get(1).copied(),
            begun: Vec::new(),
            is_of_earlier_run: true,
            is_agent_opened: !line.conversations.is_empty(),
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
            last_turn,
            came,
            branch: line.branch,
            folder: line.worktree,
            account_is_there: line.account.is_none(),
            has_begun: line.has_begun,
            conversation: InTheAccount::NotSeen,
            account_check: None,
            account: line.account,
            commit: None,
            started_at: line.started_at,
            phase: Phase::Ready,
            looked: None,
            is_kept: true,
            line_taken_out: None,
            left_before: Vec::new(),
            set_up: None,
            terminals: Vec::new(),
            last_agent: None,
            may_have_sent: true,
            is_opening: false,
            is_ending: false,
        }
    }

    fn line(&self) -> KeptLine {
        let mut line = KeptLine::new(
            self.session,
            self.repository.clone(),
            self.folder.clone(),
            self.branch.clone(),
        );
        line.work.clone_from(&self.work);
        line.name.clone_from(&self.name);
        line.account.clone_from(&self.account);
        if self.is_agent_opened {
            line.conversations = self.conversations().collect();
        }
        line.started_at = self.started_at;
        line.has_begun = self.has_begun;
        line.report_asked = self.report_asked == ReportAsked::Yes;
        line.last_turn = self.last_turn.clone().map(AsKept::Known);
        line.what_came = self.came.clone().map(AsKept::Known);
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
