//! What was said in a task before the agent that runs now, or before any runs: it stands in the file its program
//! keeps, and is read as that agent begins or as the person opens the task.

use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Instant, SystemTime};

use agent_talk::{Earlier, Heard, KeptSession, Said, SaidAt};
use started_work::{KeptConversation, Talks};
use terminal_host::FileState;
use turn_engine::Talk;
use uuid::Uuid;

use super::{CAN, HeldTalk, HeldTalks, OfTalk, Whose};
use crate::compositions::task_asks::panel_run::OfTheApp;
use crate::compositions::task_asks::program_of_talk::ProgramOfTalk;

/// Hears the agents of every task.
pub(crate) struct OfTasks {
    pub(crate) talks: Arc<HeldTalks>,
    pub(crate) app: Arc<OfTheApp>,
}

impl HeldTalks {
    /// Where the agent works that goes on with a conversation of which nothing is held.
    fn place_of_unread(&self, of: &OfTalk) -> Option<(ProgramOfTalk, PathBuf)> {
        let held = self.held();
        let one = held.get(of)?;
        let folder = one.task_folder.clone()?;
        let is_unread = one.talk.view().lines.is_empty();
        one.program
            .filter(|_| is_unread)
            .map(|program| (program, folder))
    }

    /// What was read of the task's conversation, while its file stands as it did.
    pub(crate) fn read_of_task(&self, task: Uuid, stands: FileState) -> Option<String> {
        let held = self.held();
        let mut read = held.iter().filter(|(_, one)| one.read_from == Some(stands));
        let (of, _) = read.find(|(of, _)| of.whose == Whose::Task(task))?;
        Some(of.terminal.clone())
    }

    fn let_go_of_what_was_read(&self, task: Uuid) {
        let read: Vec<OfTalk> = {
            let held = self.held();
            let read = held.iter().filter(|(_, one)| one.read_from.is_some());
            read.map(|(of, _)| of.clone()).collect()
        };
        self.forget(|of| of.whose == Whose::Task(task) && read.contains(of));
    }

    /// Holds what was read of a task that no agent runs, in the place of what was read before. `None` where nobody
    /// said a word.
    pub(crate) fn hold_of_task(
        &self,
        task: Uuid,
        read: Vec<Heard>,
        from: FileState,
    ) -> Option<String> {
        let mut said = Talk::new(CAN);
        let now = Instant::now();
        for heard in read {
            said.hear(heard, now);
        }
        said.hear(gone_now(), now);
        said.changes();
        if said.view().lines.is_empty() {
            return None;
        }
        self.let_go_of_what_was_read(task);
        let terminal = format!("earlier-{}", Uuid::new_v4());
        let of = OfTalk::new(Whose::Task(task), &terminal);
        let mut one = HeldTalk::new(&of, said, None);
        one.read_from = Some(from);
        self.held().insert(of.clone(), one);
        self.let_go(&of);
        Some(terminal)
    }
}

/// Said behind what a file holds, whose agent is not the one that runs.
fn gone_now() -> Heard {
    Heard {
        at: SaidAt::from(SystemTime::now()),
        said: Said::Gone,
    }
}

/// The conversation that this agent goes on with, as it says when it begins, and when it began.
fn goes_on_with(said: &[Heard]) -> Option<(&KeptSession, SaidAt)> {
    let goes_on = |one: &&Heard| matches!(one.said, Said::Open(Earlier::NotHeard));
    let began = said.iter().find(goes_on)?.at;
    let session = said.iter().find_map(|one| match &one.said {
        Said::GoesOnAs { session } => session.as_ref(),
        _ => None,
    })?;
    Some((session, began))
}

impl Talks for OfTasks {
    fn opened(&self, task: Uuid, terminal: &str, agent: &str, folder: &Path) {
        self.talks.opened(task, terminal, agent, folder);
    }

    fn hear(
        &self,
        task: Uuid,
        terminal: &str,
        mut said: Vec<Heard>,
        now: Instant,
    ) -> Option<Instant> {
        if let Some((session, began)) = goes_on_with(&said)
            && let Some((program, folder)) = self
                .talks
                .place_of_unread(&OfTalk::new(Whose::Task(task), terminal))
            && let Some((mut before, _)) = self.app.said_in_task(program, session, &folder)
        {
            // Its file may hold the first message of this run by now, which the run itself tells.
            before.retain(|one| one.at < began);
            before.push(gone_now());
            before.append(&mut said);
            said = before;
        }
        self.talks.hear(task, terminal, said, now)
    }

    fn said_until_now(&self, conversation: KeptConversation<'_>) -> Vec<Heard> {
        self.app.said_until_now(conversation).unwrap_or_default()
    }

    fn forgotten(&self, task: Uuid, terminal: &str) {
        self.talks.forgotten(task, terminal);
    }

    fn left_the_list(&self, task: Uuid) {
        self.talks.left_the_list(task);
    }
}
