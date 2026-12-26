//! Finds, checks and starts the agent program of one conversation, and registers it. Who reads what
//! it says is the caller's.

use super::first_run::FirstRun;
use super::hand_server::HandServer;
use super::kept_allows::KeptAllows;
use super::registry::{NewSession, Registered, WindowPage};
use super::{AcpSessions, fix_scope};
use agent_setup::agent_process;
use agent_setup::launch::codex_config::{self, VaultServer};
use agent_setup::launch::npx_cache::{self, NpxCachePreflight};
use granted_vault::{GrantedVault, vault_root_rejection};
use machine_calls::process_key::ProcessKey;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use tauri::{AppHandle, Manager};
use tokio::process::{ChildStderr, ChildStdin, ChildStdout};
use turn_door::HandFor;
use turn_judge::Asking;

/// The page that asked for the session reloaded or closed while it started.
const PAGE_GONE: &str = "page-gone";

/// A counter, not the pid, which the OS reuses.
static ACP_SESSION_SEQ: AtomicU64 = AtomicU64::new(1);

pub(super) struct Asked {
    pub(super) runtime_id: String,
    /// The folder it works in: the open folder, or the worktree of `fix_id`.
    pub(super) cwd: String,
    pub(super) fix_id: Option<String>,
    pub(super) vault_server: VaultServer,
    /// The person's setting as the program begins, which it is told of what it was allowed for good.
    pub(super) asking: Asking,
    /// Its page shows what the hand does and lets the person stop it.
    pub(super) may_have_hand: bool,
}

/// A registered agent whose output nobody reads yet.
pub(super) struct Started {
    pub(super) session_id: String,
    pub(super) child: Child,
    pub(super) key: ProcessKey,
    pub(super) stdout: ChildStdout,
    pub(super) stderr: ChildStderr,
    pub(super) first_run: Option<FirstRun>,
}

struct Folder {
    root: PathBuf,
    fix: Option<fix_scope::FixSession>,
}

impl Folder {
    fn of(app: &AppHandle, asked: &Asked) -> Result<Self, String> {
        if let Some(fix_id) = &asked.fix_id {
            let (root, fix) = fix_scope::begin(app, &asked.runtime_id, fix_id.clone(), &asked.cwd)?;
            return Ok(Self {
                root,
                fix: Some(fix),
            });
        }
        let root =
            GrantedVault::named(&asked.cwd).map_err(|err| format!("cwd-unreadable:{err}"))?;
        if let Some(reason) = vault_root_rejection(&root) {
            return Err(format!("vault-root-rejected:{reason}"));
        }
        Ok(Self {
            root: root.into_path(),
            fix: None,
        })
    }

    /// `path` without the folders of programs this folder's own repository brings.
    fn trusted_path(&self, path: &str) -> String {
        // A Git that does not answer must not let in a program the repository itself brings.
        let repo_root = git_calls::repo::find_repo_root(&self.root).unwrap_or_else(|_| {
            let mut above = self.root.ancestors();
            above
                .find(|folder| folder.join(".git").exists())
                .map(Path::to_path_buf)
        });
        agent_setup::detection::search_path::path_without_vault_node_modules_bin(
            path,
            &self.root,
            repo_root.as_deref(),
        )
    }
}

pub(super) fn adapter_command(
    program: &Path,
    args: &[String],
    launch_dir: &Path,
    vault_root: &Path,
) -> Command {
    debug_assert!(!launch_dir.starts_with(vault_root));
    let mut command = Command::new(program);
    machine_calls::no_console::hide_console(&mut command);
    command
        .args(args)
        .current_dir(launch_dir)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    command
}

/// The program to start and how, found on this computer for one folder.
struct Found {
    runtime_id: String,
    home: Option<PathBuf>,
    app_data: PathBuf,
    launch: agent_setup::launch::AcpLaunch,
    npx: NpxCachePreflight,
    /// `claude`, where it is the runtime asked for and this computer has it.
    claude: Option<PathBuf>,
    /// The adapter in the npx cache, which starts without npx.
    cached: Option<agent_setup::launch::AcpLaunch>,
    /// Atlas's own server program, where this build has one.
    atlas_server: Option<PathBuf>,
}

impl Found {
    fn on_this_computer(
        app: &AppHandle,
        runtime_id: &str,
        folder: &Folder,
    ) -> Result<Self, String> {
        let app_data = app
            .path()
            .app_data_dir()
            .map_err(|err| format!("app-data-dir-unavailable:{err}"))?;
        let (_, list_dir, read_text, login_ok) = agent_setup::detection::login_probe::real_probe();
        let programs = agent_setup::install::answers::AgentPrograms::here(Some(&app_data));
        let is_executable = |path: &Path| programs.count(path);
        let probe = agent_setup::detection::command_lookup::FsProbe {
            is_executable: &is_executable,
            list_dir: &list_dir,
            read_text: &read_text,
            login_ok: &login_ok,
        };
        let home = machine_calls::home::home_folder();
        let path_env = std::env::var_os("PATH");
        // Include what the app installed, or the screen keeps asking for installation.
        let managed_bin = agent_setup::install::cli::managed_cli_bin_dir(&app_data);
        let managed_node_bin = agent_setup::install::node::managed_node_bin_dir(&app_data);
        let mut launch = agent_setup::launch::resolve_launch(
            runtime_id,
            home.as_deref(),
            path_env.as_deref(),
            &probe,
            Some(&managed_bin),
            managed_node_bin.as_deref(),
        )?;
        launch.path_env = folder.trusted_path(&launch.path_env);

        // Heal a half-downloaded npx entry just before launch, never one the app's own adapter
        // fetch is still writing: that entry is unfinished, not broken.
        let is_fetching = app
            .try_state::<agent_setup::install::adapter::AdapterFetches>()
            .is_some_and(|fetches| fetches.is_fetching(runtime_id));
        let npx = if is_fetching {
            NpxCachePreflight::CacheUnknown
        } else {
            npx_cache::preflight_npx_cache(&launch, home.as_deref())
        };
        let cached = matches!(npx, NpxCachePreflight::CacheReady)
            .then(|| npx_cache::launch_from_npx_cache(&launch, home.as_deref(), &is_executable))
            .flatten();
        let claude = (runtime_id == "claude-acp")
            .then(|| {
                let dirs = agent_setup::detection::command_lookup::candidate_bin_dirs(
                    home.as_deref(),
                    path_env.as_deref(),
                    &probe,
                    Some(&managed_bin),
                    managed_node_bin.as_deref(),
                );
                agent_setup::detection::command_lookup::resolve_command("claude", &dirs, &probe)
            })
            .flatten();
        Ok(Self {
            runtime_id: runtime_id.to_string(),
            home,
            app_data,
            launch,
            npx,
            claude,
            cached,
            atlas_server: app
                .try_state::<codex_config::FindServerProgram>()
                .and_then(|find| find.0(app)),
        })
    }

    /// The command as it runs, behind a verified app-owned boundary: no settings of the person's
    /// own are inherited, since an entry allowed there would bypass the gate.
    fn command(
        &self,
        folder: &Folder,
        vault_server: VaultServer,
        asking: Asking,
    ) -> Result<(Command, KeptAllows), String> {
        let (isolation_env, isolation_dir) = agent_setup::isolation::prepare_runtime_isolation(
            &self.runtime_id,
            &self.app_data,
            self.home.as_deref(),
        )?;
        if let Some(cli) = &self.claude {
            agent_setup::isolation::ClaudeFolder {
                cli,
                app_data_dir: &self.app_data,
                path_env: &self.launch.path_env,
            }
            .may_start()?;
        }
        let runtime_id = &self.runtime_id;
        let program = if let Some(cached) = &self.cached {
            log::info!("acp start {runtime_id}: cached adapter bin");
            cached
        } else {
            log::info!("acp start {runtime_id}: resolved launcher");
            &self.launch
        };
        let mut command = adapter_command(
            &program.program,
            &program.args,
            &self.app_data,
            &folder.root,
        );
        agent_setup::launch::runtime_environment::apply_runtime_environment(
            &mut command,
            runtime_id,
            &program.path_env,
        );
        command.env(isolation_env, &isolation_dir);
        let fix_agent = folder.fix.as_ref().and_then(|fix| fix.agent.as_ref());
        let mut told = fix_agent.map_or_else(Vec::new, |start| start.env.clone());
        let mut kept_allows = KeptAllows::None;
        if runtime_id == "codex-acp" {
            let servers = codex_config::AtlasServers {
                handed: vault_server,
                program: self.atlas_server.as_deref(),
                project_settings: &codex_config::project_settings(&folder.root),
            };
            servers.add_to(&mut told, asking);
            kept_allows = KeptAllows::of_codex(&isolation_dir, &servers, asking)?;
        } else if runtime_id == "claude-acp" && fix_agent.is_none() {
            // The agent of a fix reads no settings file.
            kept_allows = KeptAllows::of_claude(&folder.root, asking);
        }
        command.envs(told);
        Ok((command, kept_allows))
    }

    fn first_run(&self) -> Option<FirstRun> {
        FirstRun::of(&self.npx, &self.launch, self.home.as_deref())
    }
}

/// The program's three pipes, which wait on the runtime and on no thread.
fn pipes(child: &mut Child) -> Result<(ChildStdin, ChildStdout, ChildStderr), String> {
    let _runtime = tauri::async_runtime::handle().inner().enter();
    let stdin = child.stdin.take().ok_or("stdin-unavailable")?;
    let stdout = child.stdout.take().ok_or("stdout-unavailable")?;
    let stderr = child.stderr.take().ok_or("stderr-unavailable")?;
    Ok((
        ChildStdin::from_std(stdin).map_err(|err| format!("stdin-unavailable:{err}"))?,
        ChildStdout::from_std(stdout).map_err(|err| format!("stdout-unavailable:{err}"))?,
        ChildStderr::from_std(stderr).map_err(|err| format!("stderr-unavailable:{err}"))?,
    ))
}

/// `page` is read before anything slow, so a reload during the start is seen at registration.
pub(super) fn start(
    app: &AppHandle,
    sessions: &AcpSessions,
    page: WindowPage,
    asked: Asked,
) -> Result<Started, String> {
    let folder = Folder::of(app, &asked)?;
    let start = sessions.begin_start(&asked.runtime_id, folder.root.clone());
    let found = Found::on_this_computer(app, &asked.runtime_id, &folder)?;
    let (mut command, kept_allows) = found.command(&folder, asked.vault_server, asked.asking)?;
    // The agent of a fix works for no visible chat of its own.
    let hand = if asked.may_have_hand && folder.fix.is_none() {
        let hand_for = app.try_state::<HandFor>();
        HandServer::for_agent(&asked.runtime_id, &folder.root, hand_for.as_deref())
    } else {
        None
    };
    start.may_run()?;
    let (mut child, key) =
        agent_process::start(&mut command).map_err(|err| format!("spawn-failed:{err}"))?;
    if let Some(hand) = &hand {
        hand.belongs_to(key);
    }
    let seq = ACP_SESSION_SEQ.fetch_add(1, Ordering::Relaxed);
    let session_id = format!("acp-{seq}-{}", key.pid());

    let first_run = found.first_run();
    let session = NewSession {
        runtime_id: asked.runtime_id,
        key,
        page,
        vault_root: folder.root,
        fix: folder.fix,
        kept_allows,
        hand,
    };
    let registered = pipes(&mut child).and_then(|(stdin, stdout, stderr)| {
        let registered = sessions.insert_session(session_id.clone(), session, stdin)?;
        Ok((registered, stdout, stderr))
    });
    match registered {
        Ok((Registered::Held, stdout, stderr)) => Ok(Started {
            session_id,
            child,
            key,
            stdout,
            stderr,
            first_run,
        }),
        // The page that asked is gone and the session has no turn, so nothing needs it.
        Ok((Registered::Orphaned, ..)) => {
            sessions.end_start(&session_id, child, key)?;
            Err(PAGE_GONE.to_string())
        }
        Err(err) => {
            // Unregistered, nothing would ever end it.
            let _ = agent_process::end_tree(&mut child, key);
            Err(err)
        }
    }
}
