//! Install: the plan's steps in order, each command held to the line the sheet showed. A failed or
//! stopped run removes everything it added, so it never leaves half an install behind, and the
//! codes it returns are the screen's (`agentSetup.error.*`), never sentences.

use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};

use super::{Action, Plan, Step, StepKind, matches_shown};
use crate::acp::install::adapter::{FetchPlan, fetch_command};
use crate::acp::install::{cli, node};

/// One progress report: the step, its place in the run, and the bytes of the whole run so far.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Progress {
    pub step: usize,
    pub steps: usize,
    pub kind: StepKind,
    pub stage: &'static str,
    /// Download bytes of the run done so far and in all; `None` where a step's size is unknown.
    pub done: Option<u64>,
    pub total: Option<u64>,
    pub note: Option<String>,
}

/// What the run does to the world. The app's own version is in `commands.rs`; tests record.
pub(crate) trait Effects {
    /// Whether any of these hosts resolves; none resolving means this computer is offline.
    fn online(&self, hosts: &[&str]) -> bool;
    fn free_space(&self, at: &Path) -> Option<u64>;
    fn download(
        &self,
        url: &str,
        to: &Path,
        total: u64,
        stop: &AtomicBool,
        received: &dyn Fn(u64),
    ) -> Result<(), String>;
    /// Runs a command to its end, passing each line it writes to `line`.
    fn run(&self, command: Command, stop: &AtomicBool, line: &dyn Fn(&str)) -> Result<(), String>;
    /// Fills the adapter's npx cache entry; the fetch builds its command with `fetch_command`.
    fn fetch_connector(&self, plan: FetchPlan, stop: &AtomicBool) -> Result<(), String>;
}

const NODE_HOST: &str = "nodejs.org";
const NPM_HOST: &str = "registry.npmjs.org";

/// Runs every install step of `plan`. `Err` is a screen code: `offline:<bytes>`,
/// `disk:<need>:<free>`, `hash-mismatch`, `network`, `stopped`, `unsupported`, or
/// `install-failed:<reason>`.
pub(crate) fn run_plan(
    plan: &Plan,
    effects: &dyn Effects,
    stop: &AtomicBool,
    report: &dyn Fn(Progress),
) -> Result<(), String> {
    let steps: Vec<&Step> = plan.install_steps().collect();
    if steps.is_empty() {
        return Ok(());
    }
    let mut hosts = Vec::new();
    if steps.iter().any(|step| step.kind == StepKind::Node) {
        hosts.push(NODE_HOST);
    }
    if steps.iter().any(|step| step.kind != StepKind::Node) {
        hosts.push(NPM_HOST);
    }
    // A registry mirror in `.npmrc` still resolves while the default host does not, so only
    // every host failing reads as offline.
    if !effects.online(&hosts) {
        return Err(format!("offline:{}", plan.download_bytes().unwrap_or(0)));
    }
    if let Some(need) = plan.disk_bytes()
        && let Some(free) = effects.free_space(&existing_ancestor(&plan.app_data))
        && free < need
    {
        return Err(format!("disk:{need}:{free}"));
    }

    let before = Before::take(plan);
    let total = plan.download_bytes();
    let done_before = std::cell::Cell::new(Some(0u64));
    for (index, step) in steps.iter().enumerate() {
        let tell = |stage: &'static str, received: Option<u64>, note: Option<String>| {
            report(Progress {
                step: index + 1,
                steps: steps.len(),
                kind: step.kind,
                stage,
                done: done_before.get().map(|done| done + received.unwrap_or(0)),
                total,
                note,
            });
        };
        tell("started", None, None);
        let outcome = match step.kind {
            StepKind::Node => run_node(plan, step, effects, stop, &tell),
            StepKind::Cli => run_command(plan, step, effects, stop, &tell),
            StepKind::Connector => run_connector(plan, step, effects, stop),
            StepKind::SignIn => Ok(()),
        };
        let outcome = outcome.and_then(|()| {
            if stop.load(Ordering::SeqCst) {
                Err("stopped".to_string())
            } else {
                Ok(())
            }
        });
        if let Err(raw) = outcome {
            before.restore(plan);
            return Err(screen_reason(&raw));
        }
        done_before.set(
            done_before
                .get()
                .zip(step.size)
                .map(|(done, size)| done + size.download),
        );
        tell("finished", None, None);
    }
    Ok(())
}

fn run_node(
    plan: &Plan,
    step: &Step,
    effects: &dyn Effects,
    stop_pressed: &AtomicBool,
    tell: &dyn Fn(&'static str, Option<u64>, Option<String>),
) -> Result<(), String> {
    let artifact = plan.node_artifact.ok_or("unsupported")?;
    let [download, check, extract] = step.actions.as_slice() else {
        return Err("plan-mismatch".to_string());
    };
    // The hash compared is the one the sheet showed.
    match check {
        Action::CheckSha256 { sha256, .. } if sha256 == artifact.sha256 => {}
        _ => return Err("plan-mismatch".to_string()),
    }
    let fetch = |url: &str, to: &Path, stop_pressed: &AtomicBool| {
        match download {
            Action::Download {
                url: shown,
                to: shown_to,
            } if shown == url && shown_to == to => {}
            _ => return Err("plan-mismatch".to_string()),
        }
        effects.download(url, to, artifact.bytes, stop_pressed, &|received| {
            tell("downloading", Some(received), None);
        })
    };
    let run = |command: Command| {
        matches_shown(&command, extract)?;
        effects.run(command, stop_pressed, &|_| {})
    };
    let report = |stage: &'static str, _: Option<u64>, _: Option<u64>| {
        if stage != "downloading" {
            tell(stage, None, None);
        }
    };
    node::install_node(
        &plan.app_data,
        &artifact,
        &fetch,
        &run,
        stop_pressed,
        &report,
    )
    .map(|_| ())
}

/// A step that is one command: built from its action, checked against its line, then run.
fn run_command(
    plan: &Plan,
    step: &Step,
    effects: &dyn Effects,
    stop_pressed: &AtomicBool,
    tell: &dyn Fn(&'static str, Option<u64>, Option<String>),
) -> Result<(), String> {
    let [action] = step.actions.as_slice() else {
        return Err("plan-mismatch".to_string());
    };
    let command = command_of(action, &plan.path_env)?;
    matches_shown(&command, action)?;
    if step.kind == StepKind::Cli {
        std::fs::create_dir_all(cli::managed_cli_prefix(&plan.app_data))
            .map_err(|err| format!("install-failed:{err}"))?;
    }
    effects.run(command, stop_pressed, &|line| {
        tell("installing", None, Some(line.to_string()));
    })
}

fn run_connector(
    plan: &Plan,
    step: &Step,
    effects: &dyn Effects,
    stop_pressed: &AtomicBool,
) -> Result<(), String> {
    let [action] = step.actions.as_slice() else {
        return Err("plan-mismatch".to_string());
    };
    let (launch, entry) = plan.connector.clone().ok_or("plan-mismatch")?;
    let fetch = FetchPlan {
        runtime_id: plan.runtime_id.clone(),
        launch,
        entry,
        working_dir: plan.app_data.clone(),
    };
    matches_shown(&fetch_command(&fetch)?, action)?;
    effects.fetch_connector(fetch, stop_pressed)
}

/// The command for a `Run` action: its program, arguments and named variables, plus the PATH
/// the plan resolved them in, run from a temporary folder with no input.
pub(crate) fn command_of(action: &Action, path_env: &str) -> Result<Command, String> {
    let Action::Run { program, args, env } = action else {
        return Err("plan-mismatch".to_string());
    };
    let mut command = Command::new(program);
    crate::child_process::no_console::hide_console(&mut command);
    crate::child_process::working_dir::run_from_temp_dir(&mut command);
    command
        .args(args)
        .envs(env.iter().map(|(name, value)| (name, value)))
        .env("PATH", path_env)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped());
    Ok(command)
}

/// The screen's code for a raw failure. A dropped connection reads as `network`, whether Atlas's
/// own download or npm's saw it.
pub(crate) fn screen_reason(raw: &str) -> String {
    const NETWORK: &[&str] = &[
        "ENOTFOUND",
        "ECONNRESET",
        "ETIMEDOUT",
        "EAI_AGAIN",
        "ECONNREFUSED",
        "network",
    ];
    if raw == "stopped" || raw == "unsupported" {
        return raw.to_string();
    }
    if raw == "node-hash-mismatch" {
        return "hash-mismatch".to_string();
    }
    if raw.starts_with("node-download-failed") || NETWORK.iter().any(|marker| raw.contains(marker))
    {
        return "network".to_string();
    }
    let reason = raw
        .strip_prefix("install-failed:")
        .or_else(|| raw.strip_prefix("adapter-fetch-failed:"))
        .unwrap_or(raw);
    format!("install-failed:{reason}")
}

/// The free-space question needs a folder that exists; the app's folder may not yet.
fn existing_ancestor(path: &Path) -> PathBuf {
    path.ancestors()
        .find(|dir| dir.exists())
        .unwrap_or(path)
        .to_path_buf()
}

/// What the app's install folders held before the run, so a failure removes only what it added.
struct Before {
    node_root_existed: bool,
    node_present: bool,
    prefix: PathBuf,
    prefix_existed: bool,
    /// Each folder npm may add to, with the names it held.
    listed: Vec<(PathBuf, Vec<OsString>)>,
    /// The connector's cache entry, if this run fills one, and whether it was there.
    entry: Option<(PathBuf, bool)>,
}

impl Before {
    fn take(plan: &Plan) -> Self {
        let prefix = cli::managed_cli_prefix(&plan.app_data);
        let scope = cli::installable_package(&plan.runtime_id)
            .and_then(|package| package.strip_prefix('@'))
            .and_then(|rest| rest.split_once('/'))
            .map(|(scope, _)| format!("@{scope}"));
        let mut folders = vec![
            prefix.clone(),
            prefix.join("bin"),
            prefix.join("lib"),
            prefix.join("lib").join("node_modules"),
            prefix.join("node_modules"),
        ];
        if let Some(scope) = scope {
            folders.push(prefix.join("lib").join("node_modules").join(&scope));
            folders.push(prefix.join("node_modules").join(&scope));
        }
        let listed = folders
            .into_iter()
            .map(|dir| {
                let names = std::fs::read_dir(&dir).map_or_default(|entries| {
                    entries.flatten().map(|entry| entry.file_name()).collect()
                });
                (dir, names)
            })
            .collect();
        let fills_entry = plan
            .steps
            .iter()
            .any(|step| step.kind == StepKind::Connector);
        Self {
            node_root_existed: node::managed_node_root(&plan.app_data).exists(),
            node_present: plan
                .node_artifact
                .is_some_and(|artifact| node::managed_node_present_for(&plan.app_data, &artifact)),
            prefix_existed: prefix.exists(),
            prefix,
            listed,
            entry: plan
                .connector
                .as_ref()
                .filter(|_| fills_entry)
                .map(|(_, entry)| (entry.clone(), entry.exists())),
        }
    }

    fn restore(&self, plan: &Plan) {
        if !self.node_present
            && let Some(artifact) = plan.node_artifact
        {
            node::remove_node_install(&plan.app_data, &artifact, self.node_root_existed);
        }
        if self.prefix_existed {
            // Deepest first, so a scope folder this run made is emptied before its parent is read.
            for (dir, names) in self.listed.iter().rev() {
                let Ok(entries) = std::fs::read_dir(dir) else {
                    continue;
                };
                for entry in entries.flatten() {
                    if names.contains(&entry.file_name()) {
                        continue;
                    }
                    let path = entry.path();
                    let removed = if path.is_dir() && !path.is_symlink() {
                        std::fs::remove_dir_all(&path)
                    } else {
                        std::fs::remove_file(&path)
                    };
                    let _ = removed;
                }
            }
        } else {
            let _ = std::fs::remove_dir_all(&self.prefix);
        }
        if let Some((entry, false)) = &self.entry {
            let _ = std::fs::remove_dir_all(entry);
        }
    }
}
