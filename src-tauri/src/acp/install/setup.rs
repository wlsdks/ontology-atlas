//! Setting up a chat agent from nothing: one plan, built from what is on this computer, that the
//! setup sheet shows and the installer runs. Each line under "Show the exact commands" is rendered
//! from an `Action`, and the installer builds each command from that same `Action`, then refuses
//! to start one whose rendering differs from the line shown (`setup/tests.rs` holds them equal).
//! Conditions: `.claude/rules/surfaces.md` › "Installing an agent tool for the user", decisions
//! (88) for the CLI and (89) for Node.

pub(crate) mod commands;
mod effects;
pub(crate) mod jobs;
pub(crate) mod remove;
pub(crate) mod run;

use std::ffi::OsStr;
use std::path::{Path, PathBuf};

use crate::acp::detection::command_lookup::{FsProbe, candidate_bin_dirs, resolve_command};
use crate::acp::install::failure::{InstallError, Reason};
use crate::acp::install::{cli, node};
use crate::acp::isolation::{CurrentLogin, KeptSignIn, SignInWay};
use crate::acp::launch::AcpLaunch;

/// The runtimes Atlas sets up from nothing: it installs them and signs them in for the app's
/// folder. Follows `SIGNS_IN_FOR_A_FOLDER` in `doctor.rs`, since a setup for an agent whose sign-in
/// stays in the terminal would end on a press that cannot finish.
pub(crate) const SETS_UP_IN_APP: &[&str] = &["claude-acp"];

#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "kebab-case")]
pub(crate) enum StepKind {
    Node,
    Cli,
    Connector,
    SignIn,
}

impl StepKind {
    pub(crate) fn as_str(self) -> &'static str {
        match self {
            Self::Node => "node",
            Self::Cli => "cli",
            Self::Connector => "connector",
            Self::SignIn => "sign-in",
        }
    }
}

/// One thing the installer does, in the order the sheet lists it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum Action {
    /// Atlas's own HTTPS download into `to`.
    Download { url: String, to: PathBuf },
    /// Atlas's own comparison of the file's sha256 with the published value.
    CheckSha256 { file: PathBuf, sha256: String },
    /// A program and its arguments; `env` names only the variables the plan sets on purpose.
    Run {
        program: PathBuf,
        args: Vec<String>,
        env: Vec<(String, PathBuf)>,
    },
}

impl Action {
    /// The program and arguments of an existing command builder, so the plan cannot restate them.
    fn of_command(command: &std::process::Command, env: Vec<(String, PathBuf)>) -> Self {
        Self::Run {
            program: PathBuf::from(command.get_program()),
            args: command
                .get_args()
                .map(|arg| arg.to_string_lossy().into_owned())
                .collect(),
            env,
        }
    }
}

/// Bytes a step downloads and then occupies on disk; `None` where nobody measured them.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct StepSize {
    pub download: u64,
    pub disk: u64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Step {
    pub kind: StepKind,
    pub version: Option<String>,
    pub size: Option<StepSize>,
    pub actions: Vec<Action>,
}

impl Step {
    pub(crate) fn lines(&self) -> Vec<String> {
        self.actions.iter().map(shown_line).collect()
    }
}

/// The Node.js the agent would run on.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "kebab-case")]
pub(crate) enum RuntimeFact {
    Found,
    Missing,
    /// Only a copy Atlas installed before its pin moved is here; it does not count.
    Update,
    /// The person has a Node.js the agents cannot use, too old say. Atlas installs its own beside
    /// it, and the card says nothing of theirs.
    Unusable,
}

/// What the card says is on this computer, each found or not yet.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Facts {
    pub program: bool,
    pub runtime: RuntimeFact,
    pub sign_in: CurrentLogin,
    /// Remove has something to delete, a file an earlier press left behind included.
    pub atlas_installed: bool,
    pub removes: Removes,
    /// A past conversation of this agent is on this computer.
    pub past_chats: bool,
}

/// What Remove would take now, so the page names only that.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Removes {
    pub program: bool,
    pub node: bool,
    pub sign_in: KeptSignIn,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Plan {
    pub runtime_id: String,
    pub facts: Facts,
    /// Whose the chats are, for the page alone: never logged or stored.
    pub chat_address: Option<String>,
    pub steps: Vec<Step>,
    pub home: Option<PathBuf>,
    pub app_data: PathBuf,
    /// The PATH each command runs with: the directories the plan resolved its programs in.
    pub path_env: String,
    /// The adapter launch the connector step fetches for, and the npx cache entry it fills.
    pub connector: Option<(AcpLaunch, PathBuf)>,
    /// The pinned Node archive the Node step fetches; `None` where none is listed.
    pub node_artifact: Option<node::ManagedNodeArtifact>,
}

impl Plan {
    /// Every line the sheet shows, in order; the run compares its request against these.
    pub(crate) fn shown(&self) -> Vec<String> {
        self.steps.iter().flat_map(Step::lines).collect()
    }

    /// The steps Install runs; the sign-in is the card's next press.
    pub(crate) fn install_steps(&self) -> impl Iterator<Item = &Step> {
        self.steps
            .iter()
            .filter(|step| step.kind != StepKind::SignIn)
    }

    pub(crate) fn download_bytes(&self) -> Option<u64> {
        self.install_steps()
            .map(|step| step.size.map(|size| size.download))
            .sum()
    }

    /// The download and what it unpacks to, summed; the disk check compares free space with it.
    pub(crate) fn disk_bytes(&self) -> Option<u64> {
        self.disk_bytes_of(|_| true)
    }

    pub(crate) fn disk_bytes_of(&self, counted: impl Fn(StepKind) -> bool) -> Option<u64> {
        self.install_steps()
            .filter(|step| counted(step.kind))
            .map(|step| step.size.map(|size| size.download + size.disk))
            .sum()
    }
}

/// Who is signed in, and the address where the program names one.
type AskSignIn<'a> = dyn Fn(&Path, &str) -> (CurrentLogin, Option<String>) + 'a;

/// What the plan reads from this computer. Tests swap every part.
pub(crate) struct Inputs<'a> {
    pub runtime_id: &'a str,
    pub home: Option<&'a Path>,
    pub path_env: Option<&'a OsStr>,
    pub app_data: &'a Path,
    pub probe: &'a FsProbe<'a>,
    /// Asked only when the program is already here: the sign-in a conversation started now would use.
    pub sign_in: &'a AskSignIn<'a>,
    /// `node::MANAGED_NODE` in the app.
    pub node_artifact: Option<node::ManagedNodeArtifact>,
}

/// The platform's measured sizes for a pinned package, or `None` for an unmeasured pin.
fn package_size(package: &str) -> Option<StepSize> {
    let platform = node::MANAGED_NODE?.platform;
    PACKAGE_SIZES
        .iter()
        .find(|(name, on, _)| *name == package && *on == platform)
        .map(|(_, _, size)| *size)
}

/// Measured 2026-12-22 from the npm registry for the pinned versions: each tarball's
/// `Content-Length` and `dist.unpackedSize`, the package plus its platform package (for the
/// connector also `@anthropic-ai/claude-agent-sdk`; its three small dependencies are left out).
/// A pinned version's files never change, so only a bump changes a row; a test holds the rows to
/// the pins.
pub(crate) const PACKAGE_SIZES: &[(&str, &str, StepSize)] = &[
    (
        "@anthropic-ai/claude-code@2.1.237",
        "darwin-arm64",
        StepSize {
            download: 90_236_363,
            disk: 317_283_538,
        },
    ),
    (
        "@anthropic-ai/claude-code@2.1.237",
        "darwin-x64",
        StepSize {
            download: 94_609_748,
            disk: 325_966_250,
        },
    ),
    (
        "@anthropic-ai/claude-code@2.1.237",
        "win-x64",
        StepSize {
            download: 102_662_878,
            disk: 330_340_699,
        },
    ),
    (
        "@anthropic-ai/claude-code@2.1.237",
        "linux-x64",
        StepSize {
            download: 100_080_749,
            disk: 334_888_443,
        },
    ),
    (
        "@agentclientprotocol/claude-agent-acp@0.119.2",
        "darwin-arm64",
        StepSize {
            download: 163_257_955,
            disk: 349_219_333,
        },
    ),
    (
        "@agentclientprotocol/claude-agent-acp@0.119.2",
        "darwin-x64",
        StepSize {
            download: 162_363_257,
            disk: 327_739_709,
        },
    ),
    (
        "@agentclientprotocol/claude-agent-acp@0.119.2",
        "win-x64",
        StepSize {
            download: 171_324_944,
            disk: 338_032_461,
        },
    ),
    (
        "@agentclientprotocol/claude-agent-acp@0.119.2",
        "linux-x64",
        StepSize {
            download: 168_432_056,
            disk: 335_969_130,
        },
    ),
];

fn exe(name: &str) -> String {
    if cfg!(windows) {
        format!("{name}.cmd")
    } else {
        name.to_string()
    }
}

#[expect(
    clippy::too_many_lines,
    reason = "kept whole until the function-size follow-up splits it"
)]
/// Builds the plan. `Unsupported` for a runtime Atlas does not set up, or a computer without a
/// pinned Node when Node is missing.
pub(crate) fn plan(inputs: &Inputs<'_>) -> Result<Plan, InstallError> {
    let unsupported = || InstallError::from(Reason::Unsupported);
    let runtime_id = inputs.runtime_id;
    if !SETS_UP_IN_APP.contains(&runtime_id) {
        return Err(unsupported());
    }
    let agent = crate::acp::registry::registry_agent(runtime_id).ok_or_else(unsupported)?;
    let cli_name = agent.cli.as_deref().ok_or_else(unsupported)?;
    let package = cli::installable_package(runtime_id).ok_or_else(unsupported)?;
    let app_data = inputs.app_data;
    let managed_bin = cli::managed_cli_bin_dir(app_data);
    let artifact = inputs.node_artifact;
    let managed_node_bin =
        artifact.map(|artifact| node::managed_node_bin_dir_for(app_data, &artifact));

    let dirs = candidate_bin_dirs(
        inputs.home,
        inputs.path_env,
        inputs.probe,
        Some(&managed_bin),
        managed_node_bin.as_deref(),
    );
    let found = |name: &str| resolve_command(name, &dirs, inputs.probe);
    let node_found = ["node", "npm", "npx"]
        .iter()
        .all(|name| found(name).is_some());
    let unusable_node = dirs
        .iter()
        .filter(|dir| Some(*dir) != managed_node_bin.as_ref())
        .any(|dir| {
            (inputs.probe.list_dir)(dir)
                .iter()
                .any(|name| name == node::NODE_FILE)
        });
    let cli_now = found(cli_name);

    // After a step, its programs are where the step puts them; the later steps resolve with that.
    let mut predicted: Vec<PathBuf> = Vec::new();
    let mut steps = Vec::new();
    if !node_found {
        let artifact = artifact.ok_or_else(unsupported)?;
        let bin = managed_node_bin.clone().ok_or_else(unsupported)?;
        predicted.push(bin.join(node::NODE_FILE));
        predicted.extend(["npm", "npx"].map(|name| bin.join(exe(name))));
        let archive = node::archive_path(app_data, &artifact);
        steps.push(Step {
            kind: StepKind::Node,
            version: Some(node::MANAGED_NODE_VERSION.to_string()),
            size: Some(StepSize {
                download: artifact.bytes,
                disk: node::NODE_UNPACKED_BYTES,
            }),
            actions: vec![
                Action::Download {
                    url: node::download_url(&artifact),
                    to: archive.clone(),
                },
                Action::CheckSha256 {
                    file: archive.clone(),
                    sha256: artifact.sha256.to_string(),
                },
                Action::of_command(
                    &node::extract_command(&archive, &node::managed_node_root(app_data)),
                    Vec::new(),
                ),
            ],
        });
    }
    if cli_now.is_none() {
        predicted.push(managed_bin.join(exe(cli_name)));
    }
    let is_executable =
        |path: &Path| predicted.iter().any(|p| p == path) || (inputs.probe.is_executable)(path);
    let after = FsProbe {
        is_executable: &is_executable,
        list_dir: inputs.probe.list_dir,
        read_text: inputs.probe.read_text,
        login_ok: inputs.probe.login_ok,
    };
    let dirs_after = candidate_bin_dirs(
        inputs.home,
        inputs.path_env,
        &after,
        Some(&managed_bin),
        managed_node_bin.as_deref(),
    );
    let path_env = std::env::join_paths(dirs_after.iter())
        .map_or_default(|joined| joined.to_string_lossy().into_owned());

    if cli_now.is_none() {
        let npm = resolve_command("npm", &dirs_after, &after).ok_or_else(unsupported)?;
        steps.push(Step {
            kind: StepKind::Cli,
            version: package
                .rsplit_once('@')
                .map(|(_, version)| version.to_string()),
            size: package_size(package),
            actions: vec![Action::Run {
                program: npm,
                args: cli::managed_install_args(package, app_data),
                env: Vec::new(),
            }],
        });
    }

    let launch = crate::acp::launch::resolve_launch(
        runtime_id,
        inputs.home,
        inputs.path_env,
        &after,
        Some(&managed_bin),
        managed_node_bin.as_deref(),
    )
    .map_err(|_| unsupported())?;
    let mut connector = None;
    if let Some(adapter) = crate::acp::launch::npx_cache::npx_launch_package(&launch)
        && let Some(entry) =
            crate::acp::launch::npx_cache::npx_cache_entry_for_launch(&launch, inputs.home)
        && crate::acp::launch::npx_cache::npx_entry_health(&entry, adapter)
            != crate::acp::launch::npx_cache::NpxEntryHealth::Usable
        && let Some(args) = crate::acp::install::adapter::fetch_args(&launch)
    {
        steps.push(Step {
            kind: StepKind::Connector,
            version: adapter
                .rsplit_once('@')
                .map(|(_, version)| version.to_string()),
            size: package_size(adapter),
            actions: vec![Action::Run {
                program: launch.program.clone(),
                args,
                env: Vec::new(),
            }],
        });
        connector = Some((launch, entry));
    }

    let config_dir = app_data.join("agent-config").join(runtime_id);
    let (sign_in, chat_address) = cli_now
        .as_deref()
        .map_or((CurrentLogin::SignedOut, None), |cli| {
            (inputs.sign_in)(cli, &path_env)
        });
    if sign_in == CurrentLogin::SignedOut {
        let cli = cli_now
            .clone()
            .or_else(|| resolve_command(cli_name, &dirs_after, &after))
            .ok_or_else(unsupported)?;
        steps.push(Step {
            kind: StepKind::SignIn,
            version: None,
            size: None,
            // One line for each way; the person picks one of them after the install.
            actions: SignInWay::ALL
                .map(|way| {
                    Action::of_command(
                        &crate::acp::isolation::sign_in_command(&cli, way, &config_dir, &path_env),
                        vec![(
                            crate::acp::isolation::SIGN_IN_FOLDER_ENV.to_string(),
                            config_dir.clone(),
                        )],
                    )
                })
                .into(),
        });
    }

    let kept = crate::acp::isolation::kept_for(runtime_id, app_data);
    let removes = Removes {
        program: cli::AgentPackage::of(runtime_id, app_data).is_some_and(|own| own.is_here()),
        node: !node::older::older_copies(app_data).is_empty()
            || node::managed_node_root(app_data).exists()
                && remove::agent_node_serves(
                    runtime_id,
                    inputs.home,
                    inputs.path_env,
                    app_data,
                    inputs.probe,
                )
                .is_none(),
        sign_in: kept.sign_in,
    };
    Ok(Plan {
        runtime_id: runtime_id.to_string(),
        facts: Facts {
            program: cli_now.is_some(),
            runtime: if node_found {
                RuntimeFact::Found
            } else if artifact
                .is_some_and(|artifact| node::older::older_copy_present(app_data, &artifact))
            {
                RuntimeFact::Update
            } else if unusable_node {
                RuntimeFact::Unusable
            } else {
                RuntimeFact::Missing
            },
            sign_in,
            atlas_installed: removes.program || removes.node || kept.removable,
            removes,
            past_chats: kept.past_chats,
        },
        chat_address,
        steps,
        home: inputs.home.map(Path::to_path_buf),
        app_data: app_data.to_path_buf(),
        path_env,
        connector,
        node_artifact: artifact,
    })
}

/// Quoted for a POSIX shell only where needed, so a line reads as it would be typed.
fn quote(text: &str) -> String {
    let plain = !text.is_empty()
        && text
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || "@%+=:,./_-".contains(c));
    if plain {
        text.to_string()
    } else {
        format!("'{}'", text.replace('\'', r"'\''"))
    }
}

fn quote_path(path: &Path) -> String {
    quote(&path.to_string_lossy())
}

/// The sheet's line for one action.
pub(crate) fn shown_line(action: &Action) -> String {
    match action {
        Action::Download { url, to } => format!("download {url} {}", quote_path(to)),
        Action::CheckSha256 { file, sha256 } => format!("sha256 {} {sha256}", quote_path(file)),
        Action::Run { program, args, env } => env
            .iter()
            .map(|(name, value)| format!("{name}={}", quote_path(value)))
            .chain(std::iter::once(quote_path(program)))
            .chain(args.iter().map(|arg| quote(arg)))
            .collect::<Vec<_>>()
            .join(" "),
    }
}

/// The same rendering, read back from a built command: its program, its arguments, and the
/// values of the variables the plan names. The installer compares this with `shown_line`.
pub(crate) fn rendered_command(command: &std::process::Command, named_env: &[&str]) -> String {
    let env = named_env.iter().map(|name| {
        let value = command
            .get_envs()
            .find(|(key, _)| *key == OsStr::new(name))
            .and_then(|(_, value)| value)
            .map_or_default(|value| quote(&value.to_string_lossy()));
        format!("{name}={value}")
    });
    env.chain(std::iter::once(quote(
        &command.get_program().to_string_lossy(),
    )))
    .chain(command.get_args().map(|arg| quote(&arg.to_string_lossy())))
    .collect::<Vec<_>>()
    .join(" ")
}

/// Holds a command to the line the sheet showed for it; `Err` means the command would run
/// something the person did not see.
pub(crate) fn matches_shown(
    command: &std::process::Command,
    action: &Action,
) -> Result<(), InstallError> {
    let mismatch = || InstallError::failed("plan-mismatch");
    let Action::Run { env, .. } = action else {
        return Err(mismatch());
    };
    let names: Vec<&str> = env.iter().map(|(name, _)| name.as_str()).collect();
    if rendered_command(command, &names) == shown_line(action) {
        Ok(())
    } else {
        Err(mismatch())
    }
}

#[cfg(test)]
mod tests;

#[cfg(test)]
#[cfg(unix)]
mod come_back_tests;
