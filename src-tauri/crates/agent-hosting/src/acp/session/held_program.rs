//! An agent program whose conversation the app holds: what it says goes to that conversation, and a page
//! that reloads does not end it.

use std::future::Future;
use std::pin::Pin;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Instant;

use agent_protocol::AgentLine;
use tauri::{AppHandle, Manager};
use tokio::io::{AsyncRead, BufReader};
use turn_engine::{Asking, FromProgram, ProgramEnd, ProgramLines};

use super::fix_scope::FixAgentStart;
use super::registry::HeldBy;
use super::start::{self, Started};
use super::stream::{
    DEAD_SESSION_LOG_LINES, LAST_LINES_WAIT, acp_line_text, clip_for_log, log_exit,
};
use super::{AcpSessions, SEND_DEADLINE};
use agent_setup::agent_process::{Tree, kill_tree, terminate_tree, wait_tree};
use agent_setup::bounded_line::{BoundedLine, Line, MAX_LINE_BYTES};
use agent_setup::connectors::secrets::resolve_secret_refs;
use agent_setup::launch::codex_config::VaultServer;
use command_pool::run_blocking;

pub struct ProgramAsked {
    /// The label of the window that asks: the program ends with it.
    pub window: String,
    pub runtime_id: String,
    /// The folder it works in: the open vault, or the worktree of `fix_id`.
    pub cwd: String,
    pub fix_id: Option<String>,
    pub vault_server: VaultServer,
    pub asking: Asking,
}

/// A program that runs, and that nobody listens to yet.
pub struct HeldProgram {
    pub session: String,
    pub pid: u32,
    /// How it was started, where it works on a fix in its own sandbox.
    pub fix: Option<FixAgentStart>,
    pub listen: Box<dyn FnOnce(Listener) + Send>,
}

/// Who hears a program.
pub struct Listener {
    pub lines: ProgramLines,
    /// What it says beside the protocol, each line cut short.
    pub beside: Box<dyn Fn(String) + Send + Sync>,
    /// Word of its first download.
    pub notice: Box<dyn Fn(String) + Send + Sync>,
    /// Set before Atlas ends it.
    pub was_asked: Arc<AtomicBool>,
    /// Set once its end is seen.
    pub has_ended: Arc<AtomicBool>,
}

/// How a program is ended, by who can still ask.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum End {
    /// Somebody can ask again: it is never ended by force.
    Asked,
    /// Somebody did ask again, of one that still ran.
    AtOnce,
    /// Nobody can: a moment to end by itself, and then by force.
    ForGood,
}

pub(crate) type Sent = Pin<Box<dyn Future<Output = Result<(), String>> + Send>>;

/// The programs of the app, as a conversation needs them.
pub trait Programs: Send + Sync {
    /// Blocks until it runs.
    fn start(&self, asked: ProgramAsked) -> Result<HeldProgram, String>;
    /// The line is written whole, behind those before it.
    fn send(&self, session: &str, line: String) -> Sent;
    /// Whether it may write without a question by an allow it keeps in a file. Blocks: it reads the file.
    fn keeps_an_allow(&self, session: &str) -> bool;
    /// Ends each program whose page is gone, held by a conversation or not. Never waits.
    fn end_orphans(&self);
    /// Blocks until its whole process group is gone, or until `how` waits no longer.
    fn end(&self, session: &str, how: End) -> Result<Tree, String>;
}

impl Programs for AppHandle {
    fn start(&self, asked: ProgramAsked) -> Result<HeldProgram, String> {
        let sessions = self.state::<AcpSessions>();
        let page = sessions.page_of(&asked.window);
        let asked = start::Asked {
            runtime_id: asked.runtime_id,
            cwd: asked.cwd,
            fix_id: asked.fix_id,
            vault_server: asked.vault_server,
            asking: asked.asking,
            held_by: HeldBy::App,
        };
        let started = start::start(self, &sessions, page, asked)?;
        let fix = sessions.fix_session(&started.session_id)?;
        let app = self.clone();
        Ok(HeldProgram {
            session: started.session_id.clone(),
            pid: started.key.pid(),
            fix: fix.and_then(|fix| fix.agent),
            listen: Box::new(move |listener| pass_on(app, started, listener)),
        })
    }

    fn send(&self, session: &str, line: String) -> Sent {
        let (app, session) = (self.clone(), session.to_string());
        Box::pin(async move {
            // A connector's token becomes a value only here, and a Keychain read may wait on a prompt.
            let line = run_blocking(move || resolve_secret_refs(&line)).await?;
            let sessions = app.state::<AcpSessions>();
            sessions.send_line(&session, line, SEND_DEADLINE).await
        })
    }

    fn keeps_an_allow(&self, session: &str) -> bool {
        self.state::<AcpSessions>().keeps_an_allow(session)
    }

    fn end_orphans(&self) {
        super::ending::end_orphans(self);
    }

    fn end(&self, session: &str, how: End) -> Result<Tree, String> {
        let sessions = self.state::<AcpSessions>();
        match how {
            End::Asked => sessions.ask_to_stop(session),
            End::AtOnce => sessions.stop(session, kill_tree).map(|()| Tree::Gone),
            End::ForGood => sessions.stop(session, terminate_tree).map(|()| Tree::Gone),
        }
    }
}

/// Each line goes on to the conversation, which reads as fast as it can: a full one keeps the program
/// waiting at its own pipe.
async fn pass_said(
    app: AppHandle,
    session: String,
    output: impl AsyncRead + Unpin,
    lines: Arc<ProgramLines>,
) {
    let mut reader = BufReader::new(output);
    let mut bounded = BoundedLine::new(MAX_LINE_BYTES);
    loop {
        let line = match bounded.read_async(&mut reader).await {
            Ok(Some(Line::Whole(bytes))) => {
                let line = acp_line_text(bytes);
                if let Err(error) = app.state::<AcpSessions>().agent_said(&session, &line) {
                    log::warn!("acp session {session}: a line was not counted: {error}");
                }
                AgentLine::read(line)
            }
            Ok(Some(Line::TooLong { front, bytes })) => {
                AgentLine::too_long(&acp_line_text(front), bytes)
            }
            Ok(None) => return,
            Err(error) => {
                log::warn!("acp session {session}: what it says is unreadable: {error}");
                return;
            }
        };
        if lines.tell(FromProgram::Said(line)).await.is_err() {
            return;
        }
    }
}

async fn pass_beside(
    output: impl AsyncRead + Unpin,
    early: Arc<Mutex<Vec<String>>>,
    beside: Box<dyn Fn(String) + Send + Sync>,
) {
    let mut reader = BufReader::new(output);
    let mut bounded = BoundedLine::new(MAX_LINE_BYTES);
    while let Ok(Some(said)) = bounded.read_async(&mut reader).await {
        let Line::Whole(bytes) = said else {
            continue;
        };
        let line = clip_for_log(&acp_line_text(bytes));
        if let Ok(mut early) = early.lock()
            && early.len() < DEAD_SESSION_LOG_LINES
        {
            early.push(line.clone());
        }
        beside(line);
    }
}

fn pass_on(app: AppHandle, started: Started, listener: Listener) {
    let Started {
        session_id,
        child,
        key,
        stdout,
        stderr,
        first_run,
    } = started;
    let Listener {
        lines,
        beside,
        notice,
        was_asked,
        has_ended,
    } = listener;
    let lines = Arc::new(lines);
    let early = Arc::new(Mutex::new(Vec::new()));
    let started_at = Instant::now();
    let said = pass_said(app.clone(), session_id.clone(), stdout, Arc::clone(&lines));
    let mut said = tauri::async_runtime::spawn(said);
    drop(tauri::async_runtime::spawn(pass_beside(
        stderr,
        Arc::clone(&early),
        beside,
    )));
    if let Some(first_run) = first_run {
        let (fetched, heard) = tokio::sync::mpsc::channel(1);
        drop(tauri::async_runtime::spawn(tell_fetched(
            heard,
            Arc::clone(&lines),
        )));
        let tell = move |message| {
            // One that waits says as much as two.
            let _ = fetched.try_send(());
            notice(message);
        };
        drop(tauri::async_runtime::spawn(first_run.tell(
            app.clone(),
            session_id.clone(),
            tell,
        )));
    }
    drop(tauri::async_runtime::spawn(async move {
        let exit = wait_tree(child, key).await;
        let code = exit.ok().and_then(|status| status.code());
        let _ = tokio::time::timeout(LAST_LINES_WAIT, &mut said).await;
        // Its end is the last thing said of it.
        said.abort();
        log_exit(&session_id, code, &early, started_at);
        let _ = app.state::<AcpSessions>().remove(&session_id);
        has_ended.store(true, Ordering::Release);
        let how = if was_asked.load(Ordering::Acquire) {
            ProgramEnd::Asked
        } else {
            ProgramEnd::ByItself
        };
        let _ = lines.tell(FromProgram::Ended(how)).await;
    }));
}

async fn tell_fetched(mut heard: tokio::sync::mpsc::Receiver<()>, lines: Arc<ProgramLines>) {
    while heard.recv().await.is_some() {
        if lines.tell(FromProgram::IsFetched).await.is_err() {
            return;
        }
    }
}
