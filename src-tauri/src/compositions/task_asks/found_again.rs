//! The conversations of a folder that a panel can show again: those of this sitting, those whose line is kept,
//! and those the adapter of the chat protocol held before a terminal did.

use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use std::sync::{Arc, PoisonError};

use agent_talk::program::{LastModel, OwnCommand};
use agent_talk::{Earlier, Heard, KeptSession, Said, SaidAt, SessionName};
use started_work::{KeptConversation, kept_words};
use terminal_host::{EarlierTalk, FileState};
use uuid::Uuid;

use super::kept_talks::{self, KeptPanel, KeptTalk, epoch_ms};
use super::panel_run::OfTheApp;
use super::panels::{LineStands, LinesFor, PanelTalk, RunKind};
use super::program_of_talk::ProgramOfTalk;
use super::reads::Reads;

/// The name every chat of the protocol had for Atlas's server.
const SERVER_OF_THE_ADAPTER: &str = "atlas-vault";

/// Whether a conversation can go on, as far as that is known without a start.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum GoesOn {
    MayGoOn,
    /// Its program keeps it no more.
    Gone,
    /// The person's own Claude Code never had it: the adapter kept its conversations apart.
    OnlyRead,
}

pub(crate) struct FoundTalk {
    pub(crate) line: KeptTalk,
    pub(crate) line_stands: LineStands,
    /// Where what was said is held now.
    pub(crate) terminal: Option<String>,
    /// Whether an agent of it may still run, in that terminal.
    pub(crate) runs: bool,
    pub(crate) goes_on: GoesOn,
}

#[derive(Default)]
pub(crate) struct FoundTalks {
    /// The newest first.
    pub(crate) talks: Vec<FoundTalk>,
    pub(crate) unreadable: usize,
}

impl OfTheApp {
    /// What was said in a conversation of a task, and as what its file stood then. `None` where nobody can read it.
    pub(crate) fn said_in_task(
        &self,
        program: ProgramOfTalk,
        session: &KeptSession,
        folder: &Path,
    ) -> Option<(Vec<Heard>, FileState)> {
        // A task brings no server of Atlas.
        let earlier = self.earlier(program, session, folder, "")?;
        let (said, state) = earlier.read();
        Some((said, state?))
    }

    /// The same by where the task keeps it, before any hook named the file.
    pub(crate) fn said_until_now(&self, conversation: KeptConversation<'_>) -> Option<Vec<Heard>> {
        let KeptConversation {
            agent,
            home,
            folder,
            id,
            file,
        } = conversation;
        let program = ProgramOfTalk::called(agent)?;
        let file = match file {
            Some(file) => file.to_path_buf(),
            None if program.talks().names_its_conversations() => return None,
            None => (self.conversation_of_task)(home, folder, id)?,
        };
        let (said, _) = self.said_in_task(program, &session_of(id, file)?, folder)?;
        Some(said)
    }

    /// `None` where no file is named, or one that is not where the program keeps those of `folder`.
    fn earlier<'a>(
        &self,
        program: ProgramOfTalk,
        session: &'a KeptSession,
        folder: &'a Path,
        atlas_server: &'a str,
    ) -> Option<EarlierTalk<'a>> {
        let file = session.file.as_deref()?;
        let is_its_place = match program {
            ProgramOfTalk::ClaudeCode => (self.keeps_conversation)(file, folder),
            // It keeps those of every folder in one place, by day, and the file has the session in its name.
            ProgramOfTalk::Codex => program
                .talks()
                .folder_of_records(file, &session.name)
                .is_some(),
        };
        is_its_place.then_some(EarlierTalk {
            program: program.talks(),
            file,
            session: &session.name,
            folder,
            atlas_server,
        })
    }

    /// The version of its program that ran this conversation last.
    pub(crate) fn ran_last(&self, talk: &PanelTalk) -> Option<String> {
        let session = talk.session()?;
        self.earlier(talk.program, &session, &talk.folder, "")?
            .ran_last()
    }

    /// The model that answered in this conversation last, as its file says.
    pub(crate) fn model_last(&self, talk: &PanelTalk) -> Option<LastModel> {
        let session = talk.session()?;
        self.earlier(talk.program, &session, &talk.folder, "")?
            .model_last()
    }

    pub(crate) fn own_commands(&self, line: &KeptTalk, folder: &Path) -> Vec<OwnCommand> {
        let session = line.session();
        let earlier = session
            .as_ref()
            .and_then(|session| self.earlier(line.program, session, folder, ""));
        earlier.map_or_default(|earlier| earlier.own_commands())
    }

    pub(crate) fn state_of_file(&self, talk: &PanelTalk) -> Option<FileState> {
        let session = talk.session()?;
        self.earlier(talk.program, &session, &talk.folder, "")?
            .file_state()
    }
}

impl Reads {
    /// The name under which the conversation of a task is held that Continue would go on with, read from its
    /// file. `None` where the file is gone or nobody said a word in it.
    pub(crate) fn earlier_of_task(&self, task: Uuid) -> Option<String> {
        let _one_at_a_time = self
            .brings_back
            .lock()
            .unwrap_or_else(PoisonError::into_inner);
        let task = self.work.task(task)?;
        let program = ProgramOfTalk::called(task.program)?;
        let session = if program.talks().names_its_conversations() {
            self.work.conversation_it_named(task.id)?
        } else {
            let home = task.account.as_ref();
            let home = home.map(|account| Path::new(&account.folder));
            let file = (self.app.conversation_of_task)(home, &task.folder, task.session)?;
            session_of(task.session, file)?
        };
        let earlier = self.app.earlier(program, &session, &task.folder, "")?;
        if let Some(held) = self.talks.read_of_task(task.id, earlier.file_state()?) {
            return Some(held);
        }
        let (said, state) = self.app.said_in_task(program, &session, &task.folder)?;
        self.talks.hold_of_task(task.id, said, state)
    }

    pub(crate) fn talks_in(&self, folder: &Path, run: &RunKind) -> FoundTalks {
        let lines = (self.app.lines)(run, folder, LinesFor::Reading);
        let lines = lines.map_or_default(|lines| kept_talks::all(&lines));
        let mut talks: Vec<FoundTalk> = Vec::new();
        let mut known = BTreeSet::new();
        for talk in self.panels.all() {
            if talk.folder != folder || talk.run != *run {
                continue;
            }
            self.follow_account(&talk);
            let terminal = talk.terminal().filter(|of| self.talks.holds(of));
            let line = talk.line();
            let runs = self.runs_here(&talk);
            let has_nothing_more = if is_of_the_adapter(&talk) {
                terminal.is_none()
            } else {
                // Its agent was never heard, as where it ended at the question whether the folder is trusted.
                !runs
            };
            // Without words nothing was said since it was cleared.
            if line.session().is_none() && (line.words.is_empty() || has_nothing_more) {
                continue;
            }
            known.insert(line.id);
            talks.push(FoundTalk {
                line,
                line_stands: talk.line_stands(),
                terminal,
                runs,
                goes_on: self.goes_on(&talk),
            });
        }
        for mut line in lines.read {
            if !known.insert(line.id) {
                continue;
            }
            if let Some(kept) = &line.account {
                line.follows_its_account(self.work.account_now(kept));
            }
            let goes_on = if self.is_missing(&line, folder) {
                GoesOn::Gone
            } else {
                GoesOn::MayGoOn
            };
            talks.push(FoundTalk {
                line,
                line_stands: LineStands::AsItShould,
                terminal: None,
                runs: false,
                goes_on,
            });
        }
        let of_the_adapter = (self.app.adapter_talks)(folder).into_iter();
        let of_the_adapter = of_the_adapter.filter(|(id, _)| known.insert(*id));
        talks.extend(of_the_adapter.filter_map(|(id, file)| {
            Some(FoundTalk {
                line: self.line_of_the_adapter(&session_of(id, file)?, folder)?,
                line_stands: LineStands::AsItShould,
                terminal: None,
                runs: false,
                goes_on: GoesOn::OnlyRead,
            })
        }));
        talks.sort_by_key(|talk| std::cmp::Reverse(talk.line.last_at));
        FoundTalks {
            talks,
            unreadable: lines.unreadable,
        }
    }

    fn goes_on(&self, talk: &PanelTalk) -> GoesOn {
        match talk.session() {
            _ if self.is_gone(talk) => GoesOn::Gone,
            None if is_of_the_adapter(talk) => GoesOn::OnlyRead,
            _ => GoesOn::MayGoOn,
        }
    }

    /// Where an agent runs, it has the conversation whatever its file does.
    pub(crate) fn is_gone(&self, talk: &PanelTalk) -> bool {
        !self.runs_here(talk) && self.is_missing(&talk.line(), &talk.folder)
    }

    pub(crate) fn runs_here(&self, talk: &PanelTalk) -> bool {
        talk.terminal().is_some_and(|of| self.talks.is_heard(&of))
    }

    /// One whose file was never named may still be there, and so may one whose account has no folder now: the start
    /// says which.
    fn is_missing(&self, line: &KeptTalk, folder: &Path) -> bool {
        let account = line.account.as_ref();
        if account.is_some_and(|account| !account.folder_is_there()) {
            return false;
        }
        line.session()
            .filter(|session| session.file.is_some())
            .is_some_and(|session| {
                let earlier = self.app.earlier(line.program, &session, folder, "");
                !earlier.is_some_and(|earlier| earlier.is_there())
            })
    }

    pub(crate) fn follow_account(&self, talk: &PanelTalk) {
        if let Some(kept) = talk.line().account {
            talk.follows_its_account(self.work.account_now(&kept));
        }
    }

    /// Whether what is held of it is no more what its file says: nobody here runs it, and it went on elsewhere.
    fn went_on_elsewhere(&self, talk: &PanelTalk) -> bool {
        !self.runs_here(talk) && talk.went_on_since(self.app.state_of_file(talk))
    }

    /// Reads it again where it went on elsewhere since, before an agent goes on with it here.
    pub(crate) fn bring_up_to_date(&self, talk: &Arc<PanelTalk>) {
        if self.went_on_elsewhere(talk)
            && let Some(session) = talk.session()
        {
            self.read_again(talk, &session);
        }
    }

    fn read_again(&self, talk: &Arc<PanelTalk>, session: &KeptSession) -> String {
        let earlier = self
            .app
            .earlier(talk.program, session, &talk.folder, &talk.atlas_server);
        let (read, state) =
            earlier.map_or_else(|| (nothing_heard(), None), |earlier| earlier.read());
        // No terminal has such a name, and each reading has its own: a page may still show the one before.
        let terminal = format!("earlier-{}", Uuid::new_v4());
        self.talks.bring_back(talk, &terminal, read);
        talk.is_as_its_file(state);
        terminal
    }

    /// One whose line is kept, though nobody opened it since Atlas began.
    pub(crate) fn kept_talk(
        &self,
        folder: &Path,
        run: RunKind,
        id: Uuid,
    ) -> Option<Arc<PanelTalk>> {
        if let Some(talk) = self.panels.of(id) {
            self.follow_account(&talk);
            return (talk.folder == folder && talk.run == run).then_some(talk);
        }
        let lines = (self.app.lines)(&run, folder, LinesFor::Reading)?;
        let mut line = kept_talks::read(&lines, id)?;
        if let Some(kept) = &line.account {
            line.follows_its_account(self.work.account_now(kept));
        }
        let lines = self.app.lines_of(&run, folder);
        let talk = PanelTalk::kept(folder.to_path_buf(), run, line, lines);
        Some(self.remembers(&Arc::new(talk)))
    }

    /// The terminal under which the conversation is held, with what was said before read from the program's own
    /// file where nobody holds it. `None` where the folder has no such conversation.
    pub(crate) fn bring_back(
        &self,
        folder: &Path,
        run: RunKind,
        id: Uuid,
        panel: &KeptPanel,
    ) -> Option<String> {
        let _one_at_a_time = self
            .brings_back
            .lock()
            .unwrap_or_else(PoisonError::into_inner);
        let of_the_adapter = || {
            let mut talks = (self.app.adapter_talks)(folder).into_iter();
            let (_, file) = talks.find(|(one, _)| *one == id)?;
            session_of(id, file)
        };
        let talk = match self.kept_talk(folder, run.clone(), id) {
            Some(talk) => talk,
            None => self.talk_of_the_adapter(folder, run, &of_the_adapter()?)?,
        };
        if !talk.line().panel.is_for(panel) {
            return None;
        }
        let held = talk.terminal().filter(|of| self.talks.holds(of));
        if let Some(terminal) = held.filter(|_| !self.went_on_elsewhere(&talk)) {
            return Some(terminal);
        }
        let session = talk.session().or_else(of_the_adapter)?;
        Some(self.read_again(&talk, &session))
    }

    fn talk_of_the_adapter(
        &self,
        folder: &Path,
        run: RunKind,
        session: &KeptSession,
    ) -> Option<Arc<PanelTalk>> {
        let line = self.line_of_the_adapter(session, folder)?;
        let talk = PanelTalk::new(folder.to_path_buf(), run, line, Box::new(|_| None));
        Some(self.remembers(&Arc::new(talk)))
    }

    /// It names no session, so nothing goes on with it. `None` for a file in which nobody said a word.
    fn line_of_the_adapter(&self, session: &KeptSession, folder: &Path) -> Option<KeptTalk> {
        let id = session.name.as_str().parse().ok()?;
        let earlier = self.app.earlier(
            ProgramOfTalk::ClaudeCode,
            session,
            folder,
            SERVER_OF_THE_ADAPTER,
        )?;
        let (text, at) = earlier.began()?;
        let mut line = KeptTalk::new(
            id,
            kept_words(&text),
            KeptPanel::OfTheFolder,
            SERVER_OF_THE_ADAPTER.to_owned(),
        );
        line.started_at = at.moment()?.epoch_ms();
        let changed = std::fs::metadata(earlier.file).and_then(|found| found.modified());
        line.last_at = changed.map_or(line.started_at, epoch_ms);
        Some(line)
    }
}

fn is_of_the_adapter(talk: &PanelTalk) -> bool {
    talk.atlas_server == SERVER_OF_THE_ADAPTER
}

/// What stands where nothing of it can be read.
fn nothing_heard() -> Vec<Heard> {
    vec![Heard {
        at: SaidAt::epoch_micros(0),
        said: Said::Open(Earlier::NotHeard),
    }]
}

fn session_of(id: Uuid, file: PathBuf) -> Option<KeptSession> {
    Some(KeptSession {
        name: SessionName::read(&id.to_string())?,
        file: Some(file),
    })
}
