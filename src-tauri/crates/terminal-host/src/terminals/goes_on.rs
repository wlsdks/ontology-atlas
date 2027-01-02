//! What goes on while Atlas is closed. As Atlas leaves, the terminals its caller names go to a program that holds
//! them (`held-terminals`), and the next Atlas takes them back under the same ids.

use std::fs::File;
use std::io;
use std::os::fd::AsFd as _;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock, PoisonError};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use agent_talk::program::{AgentProgram, Look, TalkProgram};
use held_terminals::history::{History, Parts};
use held_terminals::{Found, Leaves, NotTaken, Span, leave, take};
use machine_calls::process_key::ProcessKey;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::{Terminal, Terminals, carries, end_once_closed, end_these};
use crate::agent_marks::AgentMarks;
use crate::beside_shell::{BeforeTheFirstLine, KeptBefore};
use crate::carrier::{Carried, Carries};
use crate::flow::Flow;
use crate::hand_over::{HandedOver, LeftToNext};
use crate::judging::JudgesCalls;
use crate::opening::{HearsTalk, Tell};
use crate::pseudo_terminal::AtlasSide;
use crate::talk::{HeardBefore, OfWhat};
use crate::{Agent, OtherRules, Size};

/// A thread that reads its terminal is done with a turn in far less.
const STOPS_READING_WITHIN: Duration = Duration::from_secs(1);
/// No window is so large. A page that attaches says its own size.
const LARGEST: Size = Size {
    cols: 1_000,
    rows: 1_000,
};

/// What the next Atlas is told of a terminal. Another version may read it: what it lacks or cannot read makes
/// the terminal an unknown one.
#[derive(Serialize, Deserialize)]
struct Note {
    belongs: Value,
    folder: PathBuf,
    /// The command of the program. `None` for a plain shell.
    agent: Option<String>,
    root: (u32, u64),
    before_the_first_line: Option<KeptBefore>,
    typed_since_the_agent: bool,
    size: Size,
    marks: Option<AgentMarks>,
    handed_over: Option<LeftToNext>,
}

/// What the caller has to go on with a terminal, as it had it in an [`Opening`](crate::Opening).
#[derive(Default)]
pub struct Resumes {
    pub program: Option<&'static dyn TalkProgram>,
    pub talk: Option<Arc<dyn HearsTalk>>,
    pub judge: Option<Arc<dyn JudgesCalls>>,
    pub tell: Option<Tell>,
    /// Is held until the agent left, as [`OtherRules::laid`](crate::OtherRules).
    pub laid: Option<Arc<dyn Send + Sync>>,
    /// As whoever listens was told of it.
    pub before: HeardBefore,
}

/// A terminal that went on without Atlas.
#[derive(Debug)]
pub struct CameBack {
    pub terminal: String,
    /// As the caller said it to [`Terminals::leave_all`].
    pub belongs: Value,
    pub left_at: SystemTime,
    /// When its programs drew something meanwhile, in milliseconds since the Unix epoch.
    pub drew: Vec<Span>,
    pub agent: Option<Agent>,
    /// What stands on its screen, where that is a question or a menu.
    pub asks: Option<Vec<String>>,
}

/// What [`Terminals::take_back`] found.
#[derive(Debug, Default)]
pub struct TookBack {
    pub came_back: Vec<CameBack>,
    /// So many that a holder gave are nobody's here or could not be gone on with, and were closed.
    pub lost: usize,
    /// Why some of them are still with their holder, whatever runs in them. Another try may get them.
    pub stays_held: Option<io::Error>,
}

/// One that can be gone on with, as far as that is known while its holder still reads it.
struct Ready {
    found: Found,
    note: Note,
    root: ProcessKey,
    side: Arc<AtlasSide>,
}

impl Ready {
    fn new(mut found: Found) -> io::Result<Self> {
        let note: Note = serde_json::from_value(found.note.take())?;
        let root = ProcessKey::found_again(note.root);
        let root = root.map_err(|error| io::Error::other(error.to_string()))?;
        let side = AtlasSide::of(File::from(found.side.try_clone()?))?;
        if !runs_in(root, &side.file) {
            return Err(io::ErrorKind::InvalidData.into());
        }
        Ok(Self {
            found,
            note,
            root,
            side: Arc::new(side),
        })
    }
}

/// What is ended as a terminal's first program has to be one of that terminal, whatever a note says.
fn runs_in(program: ProcessKey, side: &File) -> bool {
    let pid = i32::try_from(program.pid()).ok();
    let session = pid
        .and_then(rustix::process::Pid::from_raw)
        .and_then(|pid| rustix::process::getsid(Some(pid)).ok());
    session.is_some() && session == rustix::termios::tcgetsid(side).ok()
}

impl Terminal {
    /// Whether something in it would be cut off. An unknown answer counts as yes.
    fn is_at_work(&self) -> bool {
        if self.has_ended() {
            return false;
        }
        // Asking what runs beside the shell takes the flow again.
        let agent = self.carried.flow().agent();
        match agent {
            Some(Agent::Left(_)) => self.typed_since_the_agent.load(Ordering::Relaxed),
            Some(_) => true,
            None => {
                self.before_the_first_line.get().is_some()
                    && self.runs_beside_the_shell() != Some(false)
            }
        }
    }

    fn note(&self, belongs: Value) -> Option<(Value, Option<File>)> {
        let handed_over = match &self.handed_over {
            Some(handed_over) => Some(handed_over.to_be_left()?),
            None => None,
        };
        let (handed_over, lock) = handed_over.unzip();
        let note = Note {
            belongs,
            folder: self.folder.clone(),
            agent: self.agent.map(|agent| agent.command().to_owned()),
            root: self.root.to_be_found_again(),
            before_the_first_line: self
                .before_the_first_line
                .get()
                .map(BeforeTheFirstLine::kept),
            typed_since_the_agent: self.typed_since_the_agent.load(Ordering::Relaxed),
            size: *self.size.lock().unwrap_or_else(PoisonError::into_inner),
            marks: self.carried.flow().marks().cloned(),
            handed_over,
        };
        Some((serde_json::to_value(note).ok()?, lock))
    }
}

/// A terminal whose thread reads it no more, and which this alone keeps open.
struct LetGo {
    terminal: Arc<Terminal>,
    side: Arc<AtlasSide>,
    /// `None` where the next Atlas could not go on with it.
    note: Option<Value>,
    lock: Option<File>,
}

impl LetGo {
    fn new(terminal: &Arc<Terminal>, belongs: Value) -> Option<Self> {
        let side = terminal.side.upgrade()?;
        if !terminal.carried.leaves(STOPS_READING_WITHIN) {
            return None;
        }
        // Only now: a mark may have come with what was read last.
        let (note, lock) = terminal.note(belongs).unzip();
        Some(Self {
            terminal: Arc::clone(terminal),
            side,
            note,
            lock: lock.flatten(),
        })
    }
}

impl Terminals {
    /// Ends Atlas's part as [`Self::end_all`] does, but for the terminals that `whose` names and in which
    /// something runs: those go on, and the next Atlas with the same `of` [takes them back](Self::take_back).
    /// `holder` is the program that calls `held_terminals::run`. Where it does not take them they end with the
    /// others. Answers as [`Self::end`] does of those that end.
    pub fn leave_all(
        &self,
        holder: &Path,
        of: &Path,
        whose: impl Fn(&str) -> Option<Value>,
    ) -> Option<usize> {
        let (terminals, pictures) = self.is_over();
        let mut ending = Vec::new();
        let mut going_on = Vec::new();
        for terminal in terminals {
            let belongs = whose(&terminal.id).filter(|_| terminal.is_at_work());
            match belongs.and_then(|belongs| LetGo::new(&terminal, belongs)) {
                Some(let_go) => going_on.push(let_go),
                None => ending.push(terminal),
            }
        }
        let (mut going_on, mut not_left): (Vec<_>, Vec<_>) =
            going_on.into_iter().partition(|one| one.note.is_some());
        let have_gone = !going_on.is_empty() && hand_over(holder, of, &going_on).is_ok();
        if have_gone {
            if let Some(pictures) = pictures {
                pictures.stay();
            }
            for LetGo { terminal, .. } in &going_on {
                if let Some(handed_over) = &terminal.handed_over {
                    // What waits for an answer here stands in the terminal from now on.
                    if let Some(hooks) = handed_over.hooks() {
                        hooks.leave_to_the_terminal();
                    }
                    handed_over.stays();
                }
                // Atlas goes now. Dropped, it would tell that the agent left.
                std::mem::forget(Arc::clone(terminal));
            }
            going_on.clear();
        }
        not_left.append(&mut going_on);
        let of_the_held = end_let_go(not_left);
        let of_the_others = end_these(&ending);
        for terminal in ending {
            terminal.finish();
            terminal.carried.change(Flow::dismiss);
        }
        Some(of_the_held? + of_the_others?)
    }

    /// Takes the terminals that an Atlas with the same `of` left. What `whose` does not know by what was said of
    /// it ends. Empty as well where none was left.
    pub fn take_back(
        &self,
        of: &Path,
        mut whose: impl FnMut(&Value) -> Option<Resumes>,
    ) -> TookBack {
        let mut all = TookBack::default();
        for taken in take(of) {
            let mut taken = match taken {
                Ok(taken) => taken,
                Err(NotTaken::Stranger) => continue,
                Err(NotTaken::StaysHeld(why)) => {
                    all.stays_held = Some(why);
                    continue;
                }
            };
            let found = std::mem::take(&mut taken.terminals).into_iter();
            // One that is none of these is closed, and its programs are hung up.
            let (ready, lost): (Vec<_>, Vec<_>) = found.map(Ready::new).partition(Result::is_ok);
            if let Err(why) = taken.has_them() {
                all.stays_held = Some(why);
                continue;
            }
            all.lost += lost.len();
            let left_at = UNIX_EPOCH + Duration::from_millis(taken.left_at);
            for ready in ready.into_iter().flatten() {
                let Ready { found, note, .. } = &ready;
                let drew = found.drew.clone();
                let belongs = note.belongs.clone();
                // Before the caller reads what was said: of what comes later this tells again.
                if let Some((left, lock)) = note.handed_over.as_ref().zip(found.lock.as_ref()) {
                    left.forgets_what_was_missed(lock.as_fd());
                }
                let resumes = whose(&belongs).filter(|resumes| {
                    let program = resumes.program.map(AgentProgram::command);
                    program == note.agent.as_deref()
                });
                let is_known = resumes.is_some();
                let Ok(terminal) = self.goes_on(ready, resumes) else {
                    all.lost += 1;
                    continue;
                };
                if !is_known {
                    all.lost += 1;
                    end_these(&[terminal]);
                    continue;
                }
                let agent = terminal.carried.flow().agent();
                if matches!(agent, Some(Agent::Left(_))) {
                    // Its thread tells it only of what is drawn from now on.
                    terminal.agent_left();
                }
                let drawn = terminal.hand().drawn();
                let asks = (drawn.look() == Look::Menu).then(|| drawn.rows());
                let hooks = terminal.handed_over.as_ref().and_then(HandedOver::hooks);
                if let Some(hooks) = hooks.filter(|_| asks.is_some()) {
                    hooks.a_question_stands();
                }
                let id = terminal.id.clone();
                self.held().terminals.push(terminal);
                all.came_back.push(CameBack {
                    terminal: id,
                    belongs,
                    left_at,
                    drew,
                    agent,
                    asks,
                });
            }
        }
        all
    }

    fn goes_on(&self, ready: Ready, resumes: Option<Resumes>) -> io::Result<Arc<Terminal>> {
        let Ready {
            found,
            note,
            root,
            side,
        } = ready;
        let Resumes {
            program,
            talk,
            judge,
            tell,
            laid,
            before: heard_before,
        } = resumes.unwrap_or_default();
        let hear = talk.zip(program).map(|(talk, program)| {
            let of = OfWhat {
                before: heard_before,
                ..OfWhat::of_a_task(program, &found.id, &note.folder, None, judge)
            };
            |folder: &Path| {
                let reporter = self.reporter().ok_or(io::ErrorKind::NotFound)?;
                self.hook_desk()?.open(folder, &reporter, of, talk)
            }
        });
        let handed_over = note
            .handed_over
            .zip(found.lock)
            .and_then(|(left, lock)| HandedOver::goes_on(left, File::from(lock), hear, tell));
        let flow = flow_of(&found.history, found.read_to, found.is_whole, note.marks);
        let (carried, listener) = Carried::with(flow)?;
        let before = note.before_the_first_line;
        let before = before.map(BeforeTheFirstLine::of_an_earlier_atlas);
        let terminal = Arc::new(Terminal {
            id: found.id,
            folder: note.folder,
            agent: program,
            root,
            side: Arc::downgrade(&side),
            before_the_first_line: before.map_or_else(OnceLock::new, OnceLock::from),
            typed_since_the_agent: AtomicBool::new(note.typed_since_the_agent),
            size: Mutex::new(Size {
                cols: note.size.cols.min(LARGEST.cols),
                rows: note.size.rows.min(LARGEST.rows),
            }),
            carried,
            handed_over,
            other_rules: Mutex::new(laid.map(|laid| OtherRules {
                leaves_out: Vec::new(),
                unwritten: Vec::new(),
                laid,
            })),
        });
        carries(&terminal, listener, side, Carries::Found(root))?;
        Ok(terminal)
    }
}

/// Atlas's line draws its marks also while nobody takes them out, so what came since goes through them now.
fn flow_of(held: &History, read_to: usize, is_whole: bool, mut marks: Option<AgentMarks>) -> Flow {
    let Parts {
        settings,
        mut held,
        seen,
    } = held.parts();
    let unread = held.split_off(read_to.min(held.len()));
    if !is_whole && let Some(marks) = &mut marks {
        marks.may_have_missed_one();
    }
    let read = History::of(&settings, &held, seen);
    Flow::goes_on(marks, read, &unread)
}

fn hand_over(holder: &Path, of: &Path, going_on: &[LetGo]) -> io::Result<()> {
    let leaving = going_on.iter().filter_map(|one| {
        Some(Leaves {
            id: &one.terminal.id,
            side: one.side.file.as_fd(),
            lock: one.lock.as_ref().map(File::as_fd),
            note: one.note.clone()?,
            drawn: one.terminal.carried.flow().history().parts(),
        })
    });
    leave(holder, of, &leaving.collect::<Vec<_>>())
}

/// The end rule for terminals that nobody took. Their threads are gone, so closing them is done here.
fn end_let_go(let_go: Vec<LetGo>) -> Option<usize> {
    if let_go.is_empty() {
        return Some(0);
    }
    let (terminals, sides): (Vec<_>, Vec<_>) = let_go
        .into_iter()
        .map(|one| (one.terminal, one.side))
        .unzip();
    let close = |_| {
        drop(sides);
        for terminal in &terminals {
            terminal.finish();
        }
    };
    end_once_closed(&terminals.iter().collect::<Vec<_>>(), close, || true)
}
