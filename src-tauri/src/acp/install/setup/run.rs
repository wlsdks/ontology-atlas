//! Install: the plan's steps in order, each command held to the line the sheet showed. A failed or
//! stopped run takes away what it added and nothing else, so it never leaves half an install
//! behind, and the page words the reason it returns (`agentSetup.error.*`).

use std::cell::Cell;
use std::path::Path;
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};

use super::{Action, Plan, Step, StepKind, matches_shown};
use crate::acp::install::adapter::{FetchPlan, fetch_command};
use crate::acp::install::child_run::ChildFailure;
use crate::acp::install::cli::{AgentPackage, UnfinishedPackage};
use crate::acp::install::disk::Volume;
use crate::acp::install::failure::{Disk, InstallError, Program, Reason};
use crate::acp::install::node::{self, NodeInstall};

/// One progress report: the step, its place in the run, and the bytes of the whole run so far.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Progress {
    pub step: usize,
    pub steps: usize,
    pub kind: StepKind,
    pub stage: &'static str,
    /// Download bytes of the run done so far; `None` while a step runs whose bytes nobody counts.
    pub done: Option<u64>,
    pub total: Option<u64>,
    pub note: Option<String>,
}

/// What the run does to the world. The app's own version is in `effects.rs`; tests record.
pub(crate) trait Effects {
    fn volume(&self, at: &Path) -> Option<Volume>;
    fn download(
        &self,
        url: &str,
        to: &Path,
        total: u64,
        stop: &AtomicBool,
        received: &dyn Fn(u64),
    ) -> Result<(), InstallError>;
    /// Runs a command to its end, passing each line it writes to `line`.
    fn run(
        &self,
        command: Command,
        stop: &AtomicBool,
        line: &dyn Fn(&str),
    ) -> Result<(), ChildFailure>;
    /// Fills the adapter's npx cache entry; the fetch builds its command with `fetch_command`.
    fn fetch_connector(&self, plan: FetchPlan, stop: &AtomicBool) -> Result<(), InstallError>;
    /// Whether a program a step just installed answers when it is started.
    fn starts(&self, program: &Path) -> bool;
}

type Tell<'a> = &'a dyn Fn(&'static str, Option<u64>, Option<String>);

/// Runs every install step of `plan`.
pub(crate) fn run_plan(
    plan: &Plan,
    effects: &dyn Effects,
    stop: &AtomicBool,
    report: &dyn Fn(Progress),
) -> Result<(), InstallError> {
    let steps: Vec<&Step> = plan.install_steps().collect();
    if steps.is_empty() {
        return Ok(());
    }
    enough_room(plan, effects)?;

    let mut added = Added::nothing(plan);
    let total = plan.download_bytes();
    let done_before = Cell::new(0u64);
    for (index, step) in steps.iter().enumerate() {
        let tell = |stage: &'static str, received: Option<u64>, note: Option<String>| {
            report(Progress {
                step: index + 1,
                steps: steps.len(),
                kind: step.kind,
                stage,
                done: received.map(|received| done_before.get() + received),
                total,
                note,
            });
        };
        match step.kind {
            StepKind::Node => {
                tell("started", Some(0), None);
                run_node(plan, step, effects, stop, &tell, &mut added)?;
            }
            StepKind::Cli => {
                tell("started", None, None);
                run_cli(plan, step, effects, stop, &tell, &mut added)?;
            }
            StepKind::Connector => {
                tell("started", None, None);
                run_connector(plan, step, effects, stop)?;
            }
            StepKind::SignIn => {}
        }
        if stop.load(Ordering::SeqCst) {
            return Err(Reason::Stopped.into());
        }
        let size = step.size.map_or(0, |size| size.download);
        tell(
            "finished",
            (step.kind == StepKind::Node).then_some(size),
            None,
        );
        done_before.set(done_before.get() + size);
    }
    added.keep();
    if let Some(artifact) = &plan.node_artifact {
        node::older::delete_replaced(&plan.app_data, artifact, &|node| effects.starts(node));
    }
    Ok(())
}

/// The connector lands in npm's cache, everything else in the app's folder, and the two may be on
/// different disks.
fn enough_room(plan: &Plan, effects: &dyn Effects) -> Result<(), InstallError> {
    let room = |need: Option<u64>, volume: Option<&Volume>, disk: Disk| match (need, volume) {
        (Some(need), Some(volume)) if volume.free < need => {
            Err(InstallError::from(Reason::NoRoom {
                need,
                free: volume.free,
                disk,
            }))
        }
        _ => Ok(()),
    };
    let app = effects.volume(&plan.app_data);
    let cache = plan
        .connector
        .as_ref()
        .and_then(|(_, entry)| effects.volume(entry));
    match (&app, &cache) {
        (Some(app), Some(cache)) if app.id != cache.id => {
            room(
                plan.disk_bytes_of(|kind| kind != StepKind::Connector),
                Some(app),
                Disk::App,
            )?;
            room(
                plan.disk_bytes_of(|kind| kind == StepKind::Connector),
                Some(cache),
                Disk::NpmCache,
            )
        }
        _ => room(plan.disk_bytes(), app.as_ref(), Disk::App),
    }
}

fn plan_mismatch() -> InstallError {
    InstallError::failed("plan-mismatch")
}

fn run_node(
    plan: &Plan,
    step: &Step,
    effects: &dyn Effects,
    stop_pressed: &AtomicBool,
    tell: Tell<'_>,
    added: &mut Added<'_>,
) -> Result<(), InstallError> {
    let artifact = plan.node_artifact.ok_or(Reason::Unsupported)?;
    let [download, check, extract] = step.actions.as_slice() else {
        return Err(plan_mismatch());
    };
    // The hash compared is the one the sheet showed.
    match check {
        Action::CheckSha256 { sha256, .. } if sha256 == artifact.sha256 => {}
        _ => return Err(plan_mismatch()),
    }
    let fetch = |url: &str, to: &Path, stop_pressed: &AtomicBool| {
        match download {
            Action::Download {
                url: shown,
                to: shown_to,
            } if shown == url && shown_to == to => {}
            _ => return Err(plan_mismatch()),
        }
        effects.download(url, to, artifact.bytes, stop_pressed, &|received| {
            tell("downloading", Some(received), None);
        })
    };
    let run = |command: Command| {
        matches_shown(&command, extract)
            .map_err(|mismatch| ChildFailure::NotStarted(mismatch.to_string()))?;
        effects.run(command, stop_pressed, &|_| {})
    };
    let report = |stage: &'static str, _: Option<u64>, _: Option<u64>| {
        if stage != "downloading" {
            tell(stage, Some(artifact.bytes), None);
        }
    };
    let installed = node::install_node(
        &plan.app_data,
        &artifact,
        &fetch,
        &run,
        stop_pressed,
        &report,
    )?;
    added.node = installed == NodeInstall::Added;
    starts(
        effects,
        &node::managed_node_program(&plan.app_data, &artifact),
        Program::Node,
    )
}

/// A program that was installed and does not start would be missing again on the next look.
fn starts(effects: &dyn Effects, path: &Path, program: Program) -> Result<(), InstallError> {
    if effects.starts(path) {
        Ok(())
    } else {
        Err(InstallError::new(
            Reason::DoesNotStart { program },
            format!("{} --version did not answer", path.display()),
        ))
    }
}

/// npm's install: built from its action, checked against its line, then run.
fn run_cli(
    plan: &Plan,
    step: &Step,
    effects: &dyn Effects,
    stop_pressed: &AtomicBool,
    tell: Tell<'_>,
    added: &mut Added<'_>,
) -> Result<(), InstallError> {
    let [action] = step.actions.as_slice() else {
        return Err(plan_mismatch());
    };
    let command = command_of(action, &plan.path_env)?;
    matches_shown(&command, action)?;
    let package = AgentPackage::of(&plan.runtime_id, &plan.app_data).ok_or(Reason::Unsupported)?;
    let package = added.package.insert(begin(package)?);
    effects
        .run(command, stop_pressed, &|line| {
            tell("installing", None, Some(line.to_string()));
        })
        .map_err(InstallError::npm)?;
    starts(effects, &package.program_path(), Program::Cli)?;
    finished(package)
}

pub(super) fn begin(package: AgentPackage) -> Result<UnfinishedPackage, InstallError> {
    let program = package.program_path();
    package
        .begin()
        .map_err(|err| InstallError::writing(&program, &err))
}

pub(super) fn finished(package: &UnfinishedPackage) -> Result<(), InstallError> {
    package
        .finished()
        .map_err(|err| InstallError::writing(&package.program_path(), &err))
}

fn run_connector(
    plan: &Plan,
    step: &Step,
    effects: &dyn Effects,
    stop_pressed: &AtomicBool,
) -> Result<(), InstallError> {
    let [action] = step.actions.as_slice() else {
        return Err(plan_mismatch());
    };
    let (launch, entry) = plan.connector.clone().ok_or_else(plan_mismatch)?;
    let fetch = FetchPlan {
        runtime_id: plan.runtime_id.clone(),
        launch,
        entry,
        home: plan.home.clone(),
        working_dir: plan.app_data.clone(),
    };
    matches_shown(&fetch_command(&fetch)?, action)?;
    effects.fetch_connector(fetch, stop_pressed)
}

/// The command for a `Run` action: its program, arguments and named variables, plus the PATH
/// the plan resolved them in, run from a temporary folder with no input.
pub(crate) fn command_of(action: &Action, path_env: &str) -> Result<Command, InstallError> {
    let Action::Run { program, args, env } = action else {
        return Err(plan_mismatch());
    };
    let mut command = Command::new(program);
    crate::child_process::no_console::hide_console(&mut command);
    crate::child_process::working_dir::run_from_temp_dir(&mut command);
    command
        .args(args)
        .envs(env.iter().map(|(name, value)| (name, value)))
        .env("PATH", path_env)
        .stdin(Stdio::null());
    Ok(command)
}

/// What this run put in the app's folders. Dropped before [`Self::keep`], by a failure, a Stop or a
/// panic, it takes that away again. The connector is not here: its own fetch leaves npm's cache
/// whole or as it was.
struct Added<'a> {
    plan: &'a Plan,
    node: bool,
    package: Option<UnfinishedPackage>,
}

impl<'a> Added<'a> {
    fn nothing(plan: &'a Plan) -> Self {
        Self {
            plan,
            node: false,
            package: None,
        }
    }

    fn keep(mut self) {
        self.node = false;
        if let Some(package) = self.package.take() {
            package.keep();
        }
    }
}

impl Drop for Added<'_> {
    fn drop(&mut self) {
        drop(self.package.take());
        if self.node
            && let Some(artifact) = self.plan.node_artifact
        {
            node::undo_node_install(&self.plan.app_data, &artifact);
        }
    }
}
