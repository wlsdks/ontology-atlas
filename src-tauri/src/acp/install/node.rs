//! An app-owned Node runtime: a pinned version, a hash from the official SHASUMS256
//! list checked before use, and writes only under the app's runtimes/node folder.
//! Never `curl | bash`: an unverified remote script could run anything.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Condvar, Mutex, PoisonError};
use std::time::Duration;

use super::child_run::ChildFailure;
use super::cli::System;
use super::disk;
use super::failure::{InstallError, Reason, Server};

/// Change the hash and file names with the version; contract tests catch a mismatch.
pub(crate) const MANAGED_NODE_VERSION: &str = "v24.22.1";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct ManagedNodeArtifact {
    pub platform: &'static str,
    pub filename: &'static str,
    pub sha256: &'static str,
    /// Progress denominator. The pinned URL is immutable, so drift fails the hash first.
    pub bytes: u64,
}

/// Only shipped platforms are listed, so the screen never offers an untried install.
#[cfg(all(target_os = "macos", target_arch = "aarch64"))]
pub(crate) const MANAGED_NODE: Option<ManagedNodeArtifact> = Some(ManagedNodeArtifact {
    platform: "darwin-arm64",
    filename: "node-v24.22.1-darwin-arm64.tar.gz",
    sha256: "89c682593d76cd44233fa53b1563264e7de9cbb189cad169135c5b4fadfbc0a7",
    bytes: 53_062_778,
});

#[cfg(all(target_os = "macos", target_arch = "x86_64"))]
pub(crate) const MANAGED_NODE: Option<ManagedNodeArtifact> = Some(ManagedNodeArtifact {
    platform: "darwin-x64",
    filename: "node-v24.22.1-darwin-x64.tar.gz",
    sha256: "d132557e7ee2b85af08b0c8c34338e65c6430f2238d01f727728ef42dc83b035",
    bytes: 54_382_566,
});

#[cfg(all(target_os = "windows", target_arch = "x86_64"))]
pub(crate) const MANAGED_NODE: Option<ManagedNodeArtifact> = Some(ManagedNodeArtifact {
    platform: "win-x64",
    filename: "node-v24.22.1-win-x64.zip",
    sha256: "d2046d28c2c3dcd211ac5145c0bf30e2047ef9dfb306693c8c6e2eccd8b95fa5",
    bytes: 37_748_064,
});

#[cfg(all(target_os = "linux", target_arch = "x86_64"))]
pub(crate) const MANAGED_NODE: Option<ManagedNodeArtifact> = Some(ManagedNodeArtifact {
    platform: "linux-x64",
    filename: "node-v24.22.1-linux-x64.tar.gz",
    sha256: "eb6728e77c576a35162c122c45ccadf224d89ff00abc8dae46cc2897c6002d7c",
    bytes: 58_290_700,
});

#[cfg(not(any(
    all(target_os = "macos", target_arch = "aarch64"),
    all(target_os = "macos", target_arch = "x86_64"),
    all(target_os = "windows", target_arch = "x86_64"),
    all(target_os = "linux", target_arch = "x86_64"),
)))]
pub(crate) const MANAGED_NODE: Option<ManagedNodeArtifact> = None;

/// Nothing is written outside this root.
pub(crate) fn managed_node_root(app_data_dir: &Path) -> PathBuf {
    app_data_dir.join("runtimes").join("node")
}

fn managed_node_install_dir(app_data_dir: &Path, artifact: &ManagedNodeArtifact) -> PathBuf {
    managed_node_root(app_data_dir)
        .join(MANAGED_NODE_VERSION)
        .join(artifact.platform)
}

pub(crate) fn managed_node_bin_dir(app_data_dir: &Path) -> Option<PathBuf> {
    Some(managed_node_bin_dir_for(app_data_dir, &MANAGED_NODE?))
}

pub(crate) fn managed_node_bin_dir_for(
    app_data_dir: &Path,
    artifact: &ManagedNodeArtifact,
) -> PathBuf {
    bin_dir_of(&managed_node_install_dir(app_data_dir, artifact))
}

/// Node.js archives have npm's own layout: programs in `bin/`, and on Windows at the root.
fn bin_dir_of(install_dir: &Path) -> PathBuf {
    System::HERE.bin_dir(install_dir)
}

/// The file that starts Atlas's own Node.js.
pub(crate) fn managed_node_program(app_data_dir: &Path, artifact: &ManagedNodeArtifact) -> PathBuf {
    managed_node_bin_dir_for(app_data_dir, artifact).join(NODE_FILE)
}

pub(crate) const NODE_FILE: &str = if cfg!(windows) { "node.exe" } else { "node" };

/// Every program a run needs: `node`, and the `npm` and `npx` the installs and the agents start.
/// On Unix the two are links into `lib/node_modules/npm`, so a folder whose unpack stopped
/// part-way has them dangling, and `exists` answers no.
fn node_present_at(bin: &Path) -> bool {
    let programs: [&str; 3] = if cfg!(windows) {
        [NODE_FILE, "npm.cmd", "npx.cmd"]
    } else {
        [NODE_FILE, "npm", "npx"]
    };
    programs.iter().all(|program| bin.join(program).exists())
}

pub(crate) fn managed_node_present_for(
    app_data_dir: &Path,
    artifact: &ManagedNodeArtifact,
) -> bool {
    node_present_at(&managed_node_bin_dir_for(app_data_dir, artifact))
}

/// A complete Node.js of Atlas's own from before the pin moved. It never counts as installed: the
/// pin moves for security releases.
pub(crate) fn older_copy_present(app_data_dir: &Path, artifact: &ManagedNodeArtifact) -> bool {
    std::fs::read_dir(managed_node_root(app_data_dir)).is_ok_and(|versions| {
        versions
            .flatten()
            .filter(|version| version.file_name() != MANAGED_NODE_VERSION)
            .any(|version| node_present_at(&bin_dir_of(&version.path().join(artifact.platform))))
    })
}

pub(crate) fn managed_node_plan() -> Option<String> {
    let artifact = MANAGED_NODE?;
    Some(format!(
        "{} ({})",
        download_url(&artifact),
        &artifact.sha256[..12]
    ))
}

pub(crate) fn download_url(artifact: &ManagedNodeArtifact) -> String {
    format!(
        "https://nodejs.org/dist/{MANAGED_NODE_VERSION}/{}",
        artifact.filename
    )
}

/// Without this comparison the feature would execute unverified downloads.
pub(crate) fn file_sha256_matches(path: &Path, expected: &str) -> Result<bool, String> {
    Ok(crate::library::file_hashing::hash_path(path)?.eq_ignore_ascii_case(expected))
}

/// A callback keeps this module free of Tauri; unknown sizes are `None` so the
/// screen draws no fake percentage.
pub(crate) type NodeProgress<'a> = &'a dyn Fn(&'static str, Option<u64>, Option<u64>);

/// How an install of Node.js ended well.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum NodeInstall {
    /// This run put it here, and may take it away again.
    Added,
    /// It was here, or another run finished it while this one waited.
    Found,
}

/// One Node.js folder of Atlas's own, shared by every install that needs it.
#[derive(Default)]
struct Shared {
    busy: bool,
    /// Something besides the run that added it uses it, so that run may not take it away.
    relied_on: bool,
}

static SHARED: Mutex<Option<HashMap<PathBuf, Shared>>> = Mutex::new(None);
static TURN_ENDED: Condvar = Condvar::new();
/// How often a run that waits for its turn looks at Stop.
const TURN_POLL: Duration = Duration::from_millis(100);

/// The one run that may write a Node.js folder. Ends when dropped, a panic included.
struct Turn(PathBuf);

impl Turn {
    fn take(root: PathBuf, stop: &AtomicBool) -> Result<Self, InstallError> {
        let mut shared = SHARED.lock().unwrap_or_else(PoisonError::into_inner);
        loop {
            if stop.load(Ordering::SeqCst) {
                return Err(Reason::Stopped.into());
            }
            let folder = shared
                .get_or_insert_default()
                .entry(root.clone())
                .or_default();
            if !folder.busy {
                folder.busy = true;
                return Ok(Self(root));
            }
            shared = TURN_ENDED
                .wait_timeout(shared, TURN_POLL)
                .unwrap_or_else(PoisonError::into_inner)
                .0;
        }
    }

    fn with_folder<T>(&self, act: impl FnOnce(&mut Shared) -> T) -> T {
        let mut shared = SHARED.lock().unwrap_or_else(PoisonError::into_inner);
        act(shared
            .get_or_insert_default()
            .entry(self.0.clone())
            .or_default())
    }
}

impl Drop for Turn {
    fn drop(&mut self) {
        self.with_folder(|folder| folder.busy = false);
        TURN_ENDED.notify_all();
    }
}

/// Another agent's install or chat starts `program`. When that is Atlas's own Node.js, an install
/// that added it and then fails leaves it here.
pub(crate) fn rely_on(app_data_dir: &Path, program: &Path) {
    let root = managed_node_root(app_data_dir);
    if program.starts_with(&root) {
        SHARED
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .get_or_insert_default()
            .entry(root)
            .or_default()
            .relied_on = true;
    }
}

/// Fails closed: a hash mismatch deletes the download, or the next run would use it.
pub(crate) fn ensure_managed_node(
    app_data_dir: &Path,
    run: NodeRun<'_>,
    stop: &AtomicBool,
    report: NodeProgress<'_>,
) -> Result<NodeInstall, InstallError> {
    let artifact = MANAGED_NODE.ok_or(Reason::Unsupported)?;
    let fetch = |url: &str, dest: &Path, stop: &AtomicBool| {
        download_with_progress(url, dest, artifact.bytes, DOWNLOAD_LIMIT, stop, report)
    };
    install_node(app_data_dir, &artifact, &fetch, run, stop, report)
}

/// Downloads the archive into this path, under the app's Node root.
pub(crate) fn archive_path(app_data_dir: &Path, artifact: &ManagedNodeArtifact) -> PathBuf {
    managed_node_root(app_data_dir).join(artifact.filename)
}

/// The one extract command: the setup sheet shows it and `install_node` runs it.
pub(crate) fn extract_command(archive: &Path, into: &Path) -> Command {
    #[cfg(windows)]
    {
        let mut c = Command::new("powershell");
        crate::child_process::no_console::hide_console(&mut c);
        c.args(["-NoProfile", "-Command", "Expand-Archive", "-LiteralPath"])
            .arg(archive)
            .arg("-DestinationPath")
            .arg(into)
            .arg("-Force");
        c
    }
    #[cfg(not(windows))]
    {
        let mut c = Command::new("/usr/bin/tar");
        c.arg("-xzf").arg(archive).arg("-C").arg(into);
        c
    }
}

/// Downloads into the archive path.
pub(crate) type NodeFetch<'a> = &'a dyn Fn(&str, &Path, &AtomicBool) -> Result<(), InstallError>;
/// Runs one command to its end.
pub(crate) type NodeRun<'a> = &'a dyn Fn(Command) -> Result<(), ChildFailure>;

/// Download, hash check, extract, place. Any failure removes what this call wrote, so a hash
/// mismatch or a dropped connection leaves the Node root as it found it. Two calls for one folder
/// take turns, and the second finds what the first installed.
pub(crate) fn install_node(
    app_data_dir: &Path,
    artifact: &ManagedNodeArtifact,
    fetch: NodeFetch<'_>,
    run: NodeRun<'_>,
    stop: &AtomicBool,
    report: NodeProgress<'_>,
) -> Result<NodeInstall, InstallError> {
    let turn = Turn::take(managed_node_root(app_data_dir), stop)?;
    if managed_node_present_for(app_data_dir, artifact) {
        turn.with_folder(|folder| folder.relied_on = true);
        return Ok(NodeInstall::Found);
    }
    let mut undo = Undo {
        armed: true,
        act: || remove_node_files(app_data_dir, artifact),
    };
    install_node_steps(app_data_dir, artifact, fetch, run, stop, report)?;
    undo.armed = false;
    turn.with_folder(|folder| folder.relied_on = false);
    Ok(NodeInstall::Added)
}

/// Runs its closure when a run ends early, a panic included.
struct Undo<F: Fn()> {
    armed: bool,
    act: F,
}

impl<F: Fn()> Drop for Undo<F> {
    fn drop(&mut self) {
        if self.armed {
            (self.act)();
        }
    }
}

fn install_node_steps(
    app_data_dir: &Path,
    artifact: &ManagedNodeArtifact,
    fetch: NodeFetch<'_>,
    run: NodeRun<'_>,
    stop: &AtomicBool,
    report: NodeProgress<'_>,
) -> Result<(), InstallError> {
    let root = managed_node_root(app_data_dir);
    // What a run that never ended left half-made.
    remove_node_files(app_data_dir, artifact);
    std::fs::create_dir_all(&root).map_err(|err| InstallError::writing(&root, &err))?;
    let archive = archive_path(app_data_dir, artifact);

    fetch(&download_url(artifact), &archive, stop)?;
    let go_on = || {
        if stop.load(Ordering::SeqCst) {
            Err(InstallError::from(Reason::Stopped))
        } else {
            Ok(())
        }
    };
    go_on()?;

    report("verifying", None, None);
    if !file_sha256_matches(&archive, artifact.sha256).map_err(InstallError::failed)? {
        return Err(Reason::HashMismatch {
            server: Server::Nodejs,
        }
        .into());
    }

    report("extracting", None, None);
    run(extract_command(&archive, &root))
        .map_err(|failure| unpack_error(failure, disk::volume(&root).map(|volume| volume.free)))?;
    let _ = std::fs::remove_file(&archive);
    go_on()?;

    let unpacked = unpacked_dir(app_data_dir, artifact);
    let target = managed_node_install_dir(app_data_dir, artifact);
    if unpacked.exists() {
        std::fs::create_dir_all(target.parent().unwrap_or(&root))
            .map_err(|err| InstallError::writing(&target, &err))?;
        std::fs::rename(&unpacked, &target).map_err(|err| InstallError::writing(&target, &err))?;
    }

    if !managed_node_present_for(app_data_dir, artifact) {
        return Err(InstallError::failed(
            "the archive holds no node, npm and npx",
        ));
    }
    Ok(())
}

/// The unpacked Node folder, measured 2026-12-20 for v24.22.1 on darwin-arm64 (`du -sk`); the
/// other platforms' archives are within a few MB of it.
pub(crate) const NODE_UNPACKED_BYTES: u64 = 209_072_128;

/// `tar` has no code for a full disk, so the room left says it: it stopped with less than the
/// unpacked files need still free.
fn unpack_error(failure: ChildFailure, free: Option<u64>) -> InstallError {
    let full = matches!(failure, ChildFailure::Exited(_))
        && free.is_some_and(|free| free < NODE_UNPACKED_BYTES / 10);
    let error = match failure {
        ChildFailure::TimedOut => InstallError::failed("unpacking did not end in time"),
        other => InstallError::child(other, Server::Nodejs),
    };
    InstallError {
        reason: if full { Reason::DiskFull } else { error.reason },
        ..error
    }
}

fn unpacked_dir(app_data_dir: &Path, artifact: &ManagedNodeArtifact) -> PathBuf {
    managed_node_root(app_data_dir)
        .join(format!("node-{MANAGED_NODE_VERSION}-{}", artifact.platform))
}

/// Everything one install of `artifact` may have written, and each folder that is empty without it.
fn remove_node_files(app_data_dir: &Path, artifact: &ManagedNodeArtifact) {
    let root = managed_node_root(app_data_dir);
    let _ = std::fs::remove_file(archive_path(app_data_dir, artifact));
    let _ = std::fs::remove_dir_all(unpacked_dir(app_data_dir, artifact));
    let _ = std::fs::remove_dir_all(managed_node_install_dir(app_data_dir, artifact));
    // `remove_dir` refuses a folder that holds anything, an older version included.
    let _ = std::fs::remove_dir(root.join(MANAGED_NODE_VERSION));
    let _ = std::fs::remove_dir(&root);
}

/// Takes away the Node.js a run added, once that run has failed, unless something else has come
/// to use it since.
pub(crate) fn undo_node_install(app_data_dir: &Path, artifact: &ManagedNodeArtifact) {
    let Ok(turn) = Turn::take(managed_node_root(app_data_dir), &AtomicBool::new(false)) else {
        return;
    };
    if !turn.with_folder(|folder| folder.relied_on) {
        remove_node_files(app_data_dir, artifact);
    }
}

/// The whole step's limit.
pub(crate) const DOWNLOAD_LIMIT: Duration = Duration::from_mins(11);
/// The archive's own limit; `limit` is the whole step's.
const NODE_DOWNLOAD_TIMEOUT: Duration = Duration::from_secs(600);
/// Redirect hops to follow, each to https; the archive's hash is checked after.
const NODE_DOWNLOAD_REDIRECTS: usize = 10;
/// How often progress reaches the screen.
const PROGRESS_EVERY: Duration = Duration::from_millis(250);

/// Writes each piece of the archive to `dest` as it arrives and reports its size so far.
struct ArchiveWriter<'r> {
    dest: &'r Path,
    file: std::fs::File,
    written: u64,
    total: u64,
    reported: std::time::Instant,
    report: NodeProgress<'r>,
    failure: Option<InstallError>,
}

impl crate::llm::http::Receive for ArchiveWriter<'_> {
    fn head(&mut self, status: u16, _: &reqwest::header::HeaderMap) -> crate::llm::http::Flow {
        // Anything but success is a failed download.
        if (200..300).contains(&status) {
            crate::llm::http::Flow::More
        } else {
            self.failure = Some(InstallError::new(
                Reason::of_status(Server::Nodejs, status),
                format!("HTTP {status}"),
            ));
            crate::llm::http::Flow::Done
        }
    }

    fn chunk(&mut self, bytes: &[u8]) -> crate::llm::http::Flow {
        use std::io::Write;
        if let Err(err) = self.file.write_all(bytes) {
            self.failure = Some(InstallError::writing(self.dest, &err));
            return crate::llm::http::Flow::Done;
        }
        self.written += bytes.len() as u64;
        if self.reported.elapsed() >= PROGRESS_EVERY {
            self.reported = std::time::Instant::now();
            // Never report above the denominator.
            (self.report)(
                "downloading",
                Some(self.written.min(self.total)),
                Some(self.total),
            );
        }
        crate::llm::http::Flow::More
    }
}

fn download_error(failure: crate::llm::http::Failure) -> InstallError {
    use crate::llm::http::Failure;
    let server = Server::Nodejs;
    let detail = failure.coded();
    let reason = match failure {
        Failure::Cancelled => return Reason::Stopped.into(),
        Failure::Deadline | Failure::TimedOut => Reason::TimedOut { server },
        Failure::HostNotFound | Failure::ConnectionRefused => Reason::Offline { server },
        Failure::Tls => Reason::Certificate { server },
        // More bytes than the published file has.
        Failure::TooLarge => Reason::HashMismatch { server },
        Failure::Broken(step) if step == "proxy-tunnel" => Reason::Proxy { server },
        Failure::Broken(_) => Reason::Dropped { server },
        Failure::Invalid(_) => Reason::Failed,
    };
    InstallError::new(reason, detail)
}

/// The archive's pinned size bounds the body: a longer one is not the pinned archive.
fn archive_call(url: &str, total: u64) -> crate::llm::http::Call<'_> {
    use crate::llm::http::{Call, Redirects};
    Call {
        https_only: true,
        redirects: Redirects::FollowHttps(NODE_DOWNLOAD_REDIRECTS),
        max_body: total,
        ..Call::get(url).total(NODE_DOWNLOAD_TIMEOUT)
    }
}

pub(crate) fn download_with_progress(
    url: &str,
    dest: &Path,
    total: u64,
    limit: Duration,
    stop: &AtomicBool,
    report: NodeProgress<'_>,
) -> Result<(), InstallError> {
    use crate::llm::http::{self, Stop};
    let file = std::fs::File::create(dest).map_err(|err| InstallError::writing(dest, &err))?;
    report("downloading", Some(0), Some(total));
    let mut writer = ArchiveWriter {
        dest,
        file,
        written: 0,
        total,
        reported: std::time::Instant::now(),
        report,
        failure: None,
    };
    let call = archive_call(url, total);
    let deadline = std::time::Instant::now() + limit;
    #[expect(
        clippy::disallowed_methods,
        reason = "the app's own send; only the agent turn is held to `send_logged`"
    )]
    let streamed = http::stream(&call, Stop::Flag(stop), Some(deadline), &mut writer);
    if let Some(failure) = writer.failure {
        return Err(failure);
    }
    streamed.map_err(download_error)?;
    writer
        .file
        .sync_all()
        .map_err(|err| InstallError::writing(dest, &err))?;
    report("downloading", Some(total), Some(total));
    Ok(())
}

#[cfg(test)]
mod tests;
