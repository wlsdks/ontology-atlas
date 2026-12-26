//! The conversations of a folder that a panel can show again: those of this sitting, those whose line is kept,
//! and those the adapter of the chat protocol held before a terminal did.

use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use std::sync::{Arc, PoisonError};

use agent_talk::{KeptSession, SessionName};
use started_work::kept_words;
use terminal_host::EarlierTalk;
use uuid::Uuid;

use super::kept_talks::{self, KeptPanel, KeptTalk, epoch_ms};
use super::panels::{LinesFor, PanelTalk, RunKind};
use super::reads::Reads;

/// The name every chat of the protocol had for Atlas's server.
const SERVER_OF_THE_ADAPTER: &str = "atlas-vault";

/// Whether a conversation can go on, as far as that is known without a start.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum GoesOn {
    MayGoOn,
    /// Claude Code keeps it no more.
    Gone,
    /// The person's own Claude Code never had it: the adapter kept its conversations apart.
    OnlyRead,
}

pub(crate) struct FoundTalk {
    pub(crate) line: KeptTalk,
    /// Where what was said is held now.
    pub(crate) terminal: Option<String>,
    pub(crate) goes_on: GoesOn,
}

#[derive(Default)]
pub(crate) struct FoundTalks {
    /// The newest first.
    pub(crate) talks: Vec<FoundTalk>,
    pub(crate) unreadable: usize,
}

fn earlier<'a>(
    session: &'a KeptSession,
    file: &'a Path,
    folder: &'a Path,
    atlas_server: &'a str,
) -> EarlierTalk<'a> {
    EarlierTalk {
        file,
        session: &session.name,
        folder,
        atlas_server,
    }
}

impl Reads {
    pub(crate) fn talks_in(&self, folder: &Path, run: &RunKind) -> FoundTalks {
        let lines = (self.app.lines)(run, folder, LinesFor::Reading);
        let lines = lines.map_or_default(|lines| kept_talks::all(&lines));
        let mut talks: Vec<FoundTalk> = Vec::new();
        let mut known = BTreeSet::new();
        for talk in self.panels.all() {
            if talk.folder != folder || talk.run != *run {
                continue;
            }
            let terminal = talk.terminal().filter(|of| self.talks.holds(of));
            if terminal.is_none() && talk.session().is_none() {
                continue;
            }
            known.insert(talk.id);
            talks.push(FoundTalk {
                line: talk.line(),
                terminal,
                goes_on: self.goes_on(&talk),
            });
        }
        for line in lines.read {
            if !known.insert(line.id) {
                continue;
            }
            let goes_on = if is_missing(line.session().as_ref(), folder) {
                GoesOn::Gone
            } else {
                GoesOn::MayGoOn
            };
            talks.push(FoundTalk {
                line,
                terminal: None,
                goes_on,
            });
        }
        let of_the_adapter = (self.app.adapter_talks)(folder).into_iter();
        let of_the_adapter = of_the_adapter.filter(|(id, _)| known.insert(*id));
        talks.extend(of_the_adapter.filter_map(|(id, file)| {
            Some(FoundTalk {
                line: line_of_the_adapter(&session_of(id, file)?, folder)?,
                terminal: None,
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
            None if talk.atlas_server == SERVER_OF_THE_ADAPTER => GoesOn::OnlyRead,
            _ => GoesOn::MayGoOn,
        }
    }

    /// Where an agent runs, it has the conversation whatever its file does.
    pub(crate) fn is_gone(&self, talk: &PanelTalk) -> bool {
        let runs = talk.terminal().is_some_and(|of| self.talks.is_heard(&of));
        !runs && is_missing(talk.session().as_ref(), &talk.folder)
    }

    /// One whose line is kept, though nobody opened it since Atlas began.
    pub(crate) fn kept_talk(
        &self,
        folder: &Path,
        run: RunKind,
        id: Uuid,
    ) -> Option<Arc<PanelTalk>> {
        if let Some(talk) = self.panels.of(id) {
            return (talk.folder == folder && talk.run == run).then_some(talk);
        }
        let lines = (self.app.lines)(&run, folder, LinesFor::Reading)?;
        let line = kept_talks::read(&lines, id)?;
        let lines = self.app.lines_of(&run, folder);
        let talk = PanelTalk::kept(folder.to_path_buf(), run, line, lines);
        Some(self.panels.remember(&Arc::new(talk)))
    }

    /// The terminal under which the conversation is held, with what was said before read from Claude Code's own
    /// file where nobody holds it. `None` where the folder has no such conversation.
    pub(crate) fn bring_back(&self, folder: &Path, run: RunKind, id: Uuid) -> Option<String> {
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
        if let Some(terminal) = talk.terminal().filter(|of| self.talks.holds(of)) {
            return Some(terminal);
        }
        let session = talk.line().session().or_else(of_the_adapter)?;
        let nowhere = PathBuf::new();
        let file = session.file.as_ref().unwrap_or(&nowhere);
        let read = earlier(&session, file, folder, &talk.atlas_server).read();
        // No terminal has such a name.
        let terminal = format!("earlier-{id}");
        self.talks.bring_back(&talk, &terminal, read);
        Some(terminal)
    }

    fn talk_of_the_adapter(
        &self,
        folder: &Path,
        run: RunKind,
        session: &KeptSession,
    ) -> Option<Arc<PanelTalk>> {
        let line = line_of_the_adapter(session, folder)?;
        let talk = PanelTalk::new(folder.to_path_buf(), run, line, Box::new(|_| None));
        Some(self.panels.remember(&Arc::new(talk)))
    }
}

/// One whose file was never named may still be there.
fn is_missing(session: Option<&KeptSession>, folder: &Path) -> bool {
    session.is_some_and(|session| {
        let file = session.file.as_deref();
        file.is_some_and(|file| !earlier(session, file, folder, "").is_there())
    })
}

fn session_of(id: Uuid, file: PathBuf) -> Option<KeptSession> {
    Some(KeptSession {
        name: SessionName::read(&id.to_string())?,
        file: Some(file),
    })
}

/// It names no session, so nothing goes on with it. `None` for a file in which nobody said a word.
fn line_of_the_adapter(session: &KeptSession, folder: &Path) -> Option<KeptTalk> {
    let id = session.name.as_str().parse().ok()?;
    let file = session.file.as_deref()?;
    let (text, at) = earlier(session, file, folder, SERVER_OF_THE_ADAPTER).began()?;
    let mut line = KeptTalk::new(
        id,
        kept_words(&text),
        KeptPanel::OfTheFolder,
        SERVER_OF_THE_ADAPTER.to_owned(),
    );
    line.started_at = at.moment()?.epoch_ms();
    let changed = std::fs::metadata(file).and_then(|found| found.modified());
    line.last_at = changed.map_or(line.started_at, epoch_ms);
    Some(line)
}
