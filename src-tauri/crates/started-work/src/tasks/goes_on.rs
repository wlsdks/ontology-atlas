//! Tasks go on while Atlas is closed: as it leaves, each terminal is left with whose it is, and the next Atlas
//! finds the task of each again and hears from its agent's own file what was said meanwhile.

mod said_meanwhile;

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, MutexGuard, PoisonError};
use std::time::SystemTime;

use agent_talk::SaidAt;
use atlas_contract::Moment;
use confined_files::epoch_milliseconds;
use rule_versions::hold_again;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use terminal_host::{CameBack, HeardBefore, Resumes, Span, TookBack};
use uuid::Uuid;

use super::cut_off::ItsAgent;
use super::ends::{AgentTalksIn, EndedTask};
use super::project_folder::{OnAccount, Opened};
use super::while_closed::{DidMeanwhile, TaskMeanwhile, WhileClosed, WorkedSpan};
use super::{Held, KeptConversation, LastAgent, OpensWith, StartedWork, Task};
use crate::answers::{Phase, TaskTerminal, TerminalKind};
use crate::terminals;
use crate::what_came::KeptTurn;
use said_meanwhile::Until;

/// What a terminal is left with. Another version of Atlas may read it: what it cannot read ends the terminal.
#[derive(Serialize, Deserialize)]
#[serde(tag = "of", rename_all = "camelCase", rename_all_fields = "camelCase")]
enum Belongs {
    Task {
        /// Its first conversation, by which every Atlas knows it.
        session: Uuid,
        was_opened_for_an_agent: bool,
        /// Of the terminal of its last one.
        last_agent: Option<LeftAgent>,
    },
    ProjectFolder {
        folder: PathBuf,
        account: OnAccount,
        goes_on_with: Option<Uuid>,
    },
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct LeftAgent {
    opened_at: i64,
    left_at: i64,
    sends_message: bool,
    is_on_the_account: bool,
    talks_in: AgentTalksIn,
}

#[derive(Default)]
pub(super) struct TakingBack {
    first: Option<PathBuf>,
    /// Some stayed held there.
    again: Option<PathBuf>,
    told: TakenBack,
    /// Something came back, and nobody listed the tasks since.
    is_unseen: bool,
}

impl TakingBack {
    fn took(&mut self, of: PathBuf, taken: TakenBack) {
        self.is_unseen |= taken.came_back > 0;
        self.again = taken.stays_held.is_some().then_some(of);
        self.told = taken;
    }
}

/// What came of taking back what an Atlas left.
#[derive(Debug, Default)]
pub struct TakenBack {
    pub came_back: usize,
    /// So many could not be gone on with, and were closed.
    pub lost: usize,
    /// Why a holder still has some.
    pub stays_held: Option<String>,
}

impl Task {
    fn belongs(&self, terminal: &TaskTerminal, left_at: i64) -> Belongs {
        let last = self.last_agent.as_ref();
        let last = last.filter(|last| last.terminal == terminal.id);
        Belongs::Task {
            session: self.session,
            was_opened_for_an_agent: terminal.kind == TerminalKind::Agent,
            last_agent: last.map(|last| LeftAgent {
                opened_at: last.opened_at,
                left_at,
                sends_message: last.sends_message,
                is_on_the_account: last.with == OpensWith::TheAccount,
                talks_in: self.agent_talks_in,
            }),
        }
    }

    /// What it did since `left_at`, where no question stands in its terminal and its agent is there.
    fn did_since(&self, left_at: i64) -> DidMeanwhile {
        let Some(turn) = &self.last_turn else {
            return DidMeanwhile::Rested {};
        };
        if turn.is_open() {
            return DidMeanwhile::Works {};
        }
        let ended_at = turn.ended_at.filter(|at| *at > left_at);
        match ended_at.and_then(Moment::at_epoch_ms) {
            None => DidMeanwhile::Rested {},
            Some(at) if turn.has_failed() => DidMeanwhile::Failed { at },
            Some(at) => DidMeanwhile::Finished { at },
        }
    }
}

fn told(span: &Span) -> Option<WorkedSpan> {
    let moment = |at: u64| Moment::at_epoch_ms(at.try_into().ok()?);
    Some(WorkedSpan {
        began_at: moment(span.from)?,
        ended_at: moment(span.to)?,
    })
}

impl StartedWork {
    /// As [`Terminals::leave_all`](terminal_host::Terminals::leave_all), behind [`Self::stop`]: what runs in the
    /// terminals of the tasks and of the projects' own folders goes on, and the next Atlas with the same `of`
    /// [takes it back](Self::take_back).
    pub fn leave(&self, holder: &Path, of: &Path) -> Option<usize> {
        let belongs = self.belongings();
        let whose = |terminal: &str| belongs.get(terminal).cloned();
        self.host.leave_all(holder, of, whose)
    }

    fn belongings(&self) -> HashMap<String, Value> {
        let left_at = epoch_milliseconds(SystemTime::now());
        let all = terminals::all(&self.host).unwrap_or_default();
        let held = self.held();
        // The next Atlas knows a task by its line alone.
        let tasks = held.tasks.iter().filter(|task| task.is_kept);
        let of_tasks = tasks.flat_map(|task| {
            let own = all.iter().filter(|one| task.terminals.contains(&one.id));
            own.map(|one| (one.id.clone(), task.belongs(one, left_at)))
        });
        let of_folders = held.own_folders.iter().flat_map(|own| {
            own.terminals.iter().map(|one| {
                let belongs = Belongs::ProjectFolder {
                    folder: own.folder.clone(),
                    account: one.account.clone(),
                    goes_on_with: one.goes_on_with,
                };
                (one.terminal.clone(), belongs)
            })
        });
        let all = of_tasks.chain(of_folders);
        all.filter_map(|(terminal, belongs)| Some((terminal, serde_json::to_value(belongs).ok()?)))
            .collect()
    }

    /// Has the first who asks for the tasks take back what an Atlas with the same `of` [left](Self::leave). Called
    /// after everybody who hears their agents is set.
    pub fn takes_back_from(&self, of: &Path) {
        self.taking_back().first = Some(of.to_path_buf());
    }

    fn taking_back(&self) -> MutexGuard<'_, TakingBack> {
        (self.taking_back.lock()).unwrap_or_else(PoisonError::into_inner)
    }

    /// Nothing below it may ask for the tasks, which waits for it. What belongs to a task that is not listed yet
    /// would end, so it waits for the lines.
    pub(super) fn take_back_once(&self) {
        let mut state = self.taking_back();
        if !self.held().is_brought_back {
            return;
        }
        if let Some(of) = state.first.take() {
            let taken = self.take_back(&of);
            state.took(of, taken);
        }
    }

    /// Takes back what the Atlas before this one left, and tells what came of it. As long as some stays held another
    /// call asks for it again.
    pub fn take_back_what_was_left(&self) -> TakenBack {
        self.bring_back();
        let again = self.taking_back().again.take();
        if let Some(of) = again {
            // Who asks for the tasks meanwhile does not wait.
            let taken = self.take_back(&of);
            self.taking_back().took(of, taken);
        }
        std::mem::take(&mut self.taking_back().told)
    }

    /// Whether something runs here that came back and that no list showed yet, so that no page can ask about it.
    pub fn has_come_back_unseen(&self) -> bool {
        self.taking_back().is_unseen
    }

    pub(super) fn are_seen(&self) {
        self.taking_back().is_unseen = false;
    }

    fn take_back(&self, of: &Path) -> TakenBack {
        let mut last_said = HashMap::new();
        let TookBack {
            came_back,
            lost,
            stays_held,
        } = self.host.take_back(of, |belongs| {
            self.resumes(Belongs::deserialize(belongs).ok()?, &mut last_said)
        });
        let taken = TakenBack {
            came_back: came_back.len(),
            lost,
            stays_held: stays_held.map(|why| why.to_string()),
        };
        self.tells_while_closed(came_back, &last_said);
        for task in &mut self.held().tasks {
            task.its_agent.may_be_held(taken.stays_held.is_some());
        }
        taken
    }

    fn tells_while_closed(&self, came_back: Vec<CameBack>, last_said: &HashMap<Uuid, SaidAt>) {
        let Some(left_at) = came_back.iter().map(|one| one.left_at).min() else {
            return;
        };
        let mut tasks: Vec<(Uuid, TaskMeanwhile)> = came_back
            .into_iter()
            .filter_map(|one| self.came_back(one, last_said))
            .collect();
        let moment = |at| Moment::at_epoch_ms(epoch_milliseconds(at));
        let (Some(closed_at), Some(opened_at)) = (moment(left_at), moment(SystemTime::now()))
        else {
            return;
        };
        let mut held = self.held();
        tasks.sort_by_key(|(id, _)| held.tasks.iter().position(|task| task.id == *id));
        held.while_closed = Some(WhileClosed {
            closed_at,
            opened_at,
            tasks: tasks.into_iter().map(|(_, did)| did).collect(),
        });
    }

    /// `None` ends the terminal.
    fn resumes(&self, belongs: Belongs, last_said: &mut HashMap<Uuid, SaidAt>) -> Option<Resumes> {
        match belongs {
            Belongs::Task {
                session,
                was_opened_for_an_agent,
                last_agent,
            } => {
                let (id, program) = {
                    let mut held = self.held();
                    let task = held.came_back_to(session)?;
                    (task.id, was_opened_for_an_agent.then_some(task.program))
                };
                let Some(agent) = last_agent else {
                    return Some(Resumes {
                        program,
                        ..Resumes::default()
                    });
                };
                let (resumes, said_at) = self.hears_again(id, &agent)?;
                last_said.extend(said_at.map(|at| (id, at)));
                Some(Resumes { program, ..resumes })
            }
            Belongs::ProjectFolder { folder, .. } => {
                let stands = self.stands_granted(&folder).ok()? == folder;
                stands.then(Resumes::default)
            }
        }
    }

    /// Has the agent of a task heard again, and notes what came of the task until now. With it when its
    /// conversation last went on.
    fn hears_again(&self, id: Uuid, agent: &LeftAgent) -> Option<(Resumes, Option<SaidAt>)> {
        if agent.talks_in == AgentTalksIn::NotHeard {
            self.looks_for_its_name(id);
        }
        let (program, folder, account, has_rules, last_turn, talks_in, file) = {
            let session = self.held().find(id)?.session;
            let standing = self.held.standing(session);
            let mut held = self.held();
            let task = held.find(id)?;
            if let Some(line) = standing {
                task.was_never_cut_off(line);
            }
            task.agent_talks_in = agent.talks_in;
            let talks_in = match agent.talks_in {
                AgentTalksIn::NotHeard => {
                    (!task.has_no_name_yet()).then(|| task.first_conversation())
                }
                AgentTalksIn::One(id) => Some(id),
                AgentTalksIn::OneThatHoldsNothing => None,
            };
            let named = (task.named.clone()).filter(|named| Some(named.id) == talks_in);
            (
                task.program.command(),
                task.folder.clone(),
                task.account.clone(),
                task.runs_with.rules.is_some(),
                task.last_turn.clone(),
                talks_in,
                named.and_then(|named| named.file),
            )
        };
        let said = self.talks.get().zip(talks_in).map(|(talks, id)| {
            talks.said_until_now(KeptConversation {
                agent: program,
                home: account.as_ref().map(|account| Path::new(&account.folder)),
                folder: &folder,
                id,
                file: file.as_deref(),
            })
        });
        let until = Until::now(said.unwrap_or_default(), last_turn.as_ref());
        let last_said_at = until.last_said_at();
        let was_open = last_turn.as_ref().is_some_and(KeptTurn::is_open);
        let of_task = self.of_task(id, program, &folder);
        if let Some(of) = &of_task {
            let (turn, unheard) = until.since(SaidAt::epoch_ms(agent.left_at), was_open);
            of.hears_since(agent.talks_in, turn.cloned().zip(last_turn), unheard);
        }
        let Until { said, under_way } = until;
        let was_heard = agent.talks_in != AgentTalksIn::NotHeard || last_said_at.is_some();
        let before = match under_way {
            Some(turn) => HeardBefore::Works(turn),
            None if was_heard => HeardBefore::Rests,
            None => HeardBefore::Nothing,
        };
        let account = account.map(|account| account.id);
        let laid = has_rules.then(|| hold_again(&folder)).flatten();
        let resumes = Resumes {
            program: None,
            talk: of_task.map(|of| Arc::new(of.tells_first(said)) as _),
            judge: self.judge_of(id, program, &folder),
            tell: (agent.is_on_the_account).then(|| self.tells_usage(account, agent.opened_at)),
            laid: laid.map(|laid| Arc::new(laid) as _),
            before,
        };
        Some((resumes, last_said_at))
    }

    /// `None` for a terminal of a project's own folder, or of a task without an agent.
    fn came_back(
        &self,
        one: CameBack,
        last_said: &HashMap<Uuid, SaidAt>,
    ) -> Option<(Uuid, TaskMeanwhile)> {
        let CameBack {
            terminal,
            belongs,
            left_at,
            drew,
            agent,
            asks,
        } = one;
        let (session, last_agent) = match Belongs::deserialize(belongs).ok()? {
            Belongs::Task {
                session,
                last_agent,
                ..
            } => (session, last_agent),
            Belongs::ProjectFolder {
                folder,
                account,
                goes_on_with,
            } => {
                let opened = Opened {
                    terminal,
                    account,
                    goes_on_with,
                };
                self.held().own_folder_at(&folder)?.terminals.push(opened);
                return None;
            }
        };
        let has_left = matches!(agent, Some(terminal_host::Agent::Left(_)));
        let (id, did) = {
            let mut held = self.held();
            let task = held.came_back_to(session)?;
            task.terminals.push(terminal.clone());
            let agent = last_agent?;
            task.last_agent = Some(LastAgent {
                terminal: terminal.clone(),
                opened_at: agent.opened_at,
                sends_message: agent.sends_message,
                with: if agent.is_on_the_account {
                    OpensWith::TheAccount
                } else {
                    OpensWith::ASignInToCome
                },
            });
            task.its_agent = if has_left {
                ItsAgent::Gone
            } else {
                ItsAgent::Open
            };
            let did = match asks {
                _ if has_left => DidMeanwhile::Left {},
                Some(screen) => DidMeanwhile::Asks {
                    asked_at: last_said.get(&task.id).and_then(|at| at.moment()),
                    screen,
                },
                None => task.did_since(epoch_milliseconds(left_at)),
            };
            (task.id, did)
        };
        self.keep_on(id);
        let did = TaskMeanwhile {
            task: EndedTask(id.to_string()),
            terminal,
            did,
            worked: drew.iter().filter_map(told).collect(),
        };
        Some((id, did))
    }
}

impl Held {
    fn came_back_to(&mut self, session: Uuid) -> Option<&mut Task> {
        let mut tasks = self.tasks.iter_mut();
        tasks.find(|task| task.session == session && task.phase == Phase::Ready && task.is_kept)
    }
}
