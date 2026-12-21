//! An app-owned Node runtime: a pinned version, a hash from the official SHASUMS256
//! list checked before use, and writes only under the app's runtimes/node folder.
//! Never `curl | bash`: an unverified remote script could run anything.

use std::path::{Path, PathBuf};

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
    let root = managed_node_install_dir(app_data_dir, artifact);
    // Windows archives put `node.exe` and `npm.cmd` at the root, with no `bin/`.
    if cfg!(windows) {
        root
    } else {
        root.join("bin")
    }
}

/// Every program a run needs: `node`, and the `npm` and `npx` the installs and the agents start.
/// On Unix the two are links into `lib/node_modules/npm`, so a folder whose unpack stopped
/// part-way has them dangling, and `exists` answers no.
fn node_present_at(bin: &Path) -> bool {
    let programs: [&str; 3] = if cfg!(windows) {
        ["node.exe", "npm.cmd", "npx.cmd"]
    } else {
        ["node", "npm", "npx"]
    };
    programs.iter().all(|program| bin.join(program).exists())
}

pub(crate) fn managed_node_present_for(
    app_data_dir: &Path,
    artifact: &ManagedNodeArtifact,
) -> bool {
    node_present_at(&managed_node_bin_dir_for(app_data_dir, artifact))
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

/// Fails closed: a hash mismatch deletes the download, or the next run would use it.
pub(crate) fn ensure_managed_node(
    app_data_dir: &Path,
    report: NodeProgress<'_>,
) -> Result<PathBuf, String> {
    let artifact = MANAGED_NODE.ok_or_else(|| "unsupported-platform".to_string())?;
    let fetch = |url: &str, dest: &Path, stop: &std::sync::atomic::AtomicBool| {
        download_with_progress(
            url,
            dest,
            artifact.bytes,
            std::time::Duration::from_mins(11),
            stop,
            report,
        )
    };
    let run = |command: std::process::Command| run_extract(command);
    install_node(
        app_data_dir,
        &artifact,
        &fetch,
        &run,
        &std::sync::atomic::AtomicBool::new(false),
        report,
    )
}

/// Downloads the archive into this path, under the app's Node root.
pub(crate) fn archive_path(app_data_dir: &Path, artifact: &ManagedNodeArtifact) -> PathBuf {
    managed_node_root(app_data_dir).join(artifact.filename)
}

/// The one extract command: the setup sheet shows it and `install_node` runs it.
pub(crate) fn extract_command(archive: &Path, into: &Path) -> std::process::Command {
    #[cfg(windows)]
    {
        let mut c = std::process::Command::new("powershell");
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
        let mut c = std::process::Command::new("/usr/bin/tar");
        c.arg("-xzf").arg(archive).arg("-C").arg(into);
        c
    }
}

/// Downloads into the archive path; `Err` carries the reason code.
pub(crate) type NodeFetch<'a> =
    &'a dyn Fn(&str, &Path, &std::sync::atomic::AtomicBool) -> Result<(), String>;
/// Runs one command to its end; `Err` carries the reason code.
pub(crate) type NodeRun<'a> = &'a dyn Fn(std::process::Command) -> Result<(), String>;

/// Download, hash check, extract, place. Any failure removes what this call wrote, so a hash
/// mismatch or a dropped connection leaves the Node root as it found it.
pub(crate) fn install_node(
    app_data_dir: &Path,
    artifact: &ManagedNodeArtifact,
    fetch: NodeFetch<'_>,
    run: NodeRun<'_>,
    stop: &std::sync::atomic::AtomicBool,
    report: NodeProgress<'_>,
) -> Result<PathBuf, String> {
    let bin = managed_node_bin_dir_for(app_data_dir, artifact);
    if node_present_at(&bin) {
        return Ok(bin);
    }
    let root = managed_node_root(app_data_dir);
    let root_existed = root.exists();
    let outcome = install_node_steps(app_data_dir, artifact, fetch, run, stop, report);
    if outcome.is_err() {
        remove_node_install(app_data_dir, artifact, root_existed);
    }
    outcome.map(|()| bin)
}

fn install_node_steps(
    app_data_dir: &Path,
    artifact: &ManagedNodeArtifact,
    fetch: NodeFetch<'_>,
    run: NodeRun<'_>,
    stop: &std::sync::atomic::AtomicBool,
    report: NodeProgress<'_>,
) -> Result<(), String> {
    let root = managed_node_root(app_data_dir);
    std::fs::create_dir_all(&root).map_err(|err| format!("node-dir-failed:{err}"))?;
    let archive = archive_path(app_data_dir, artifact);
    let _ = std::fs::remove_file(&archive);

    fetch(&download_url(artifact), &archive, stop)?;
    if stop.load(std::sync::atomic::Ordering::SeqCst) {
        return Err("stopped".to_string());
    }

    report("verifying", None, None);
    let verified = file_sha256_matches(&archive, artifact.sha256)
        .map_err(|err| format!("node-read-failed:{err}"))?;
    if !verified {
        return Err("node-hash-mismatch".to_string());
    }

    report("extracting", None, None);
    run(extract_command(&archive, &root))?;
    let _ = std::fs::remove_file(&archive);

    let unpacked = unpacked_dir(app_data_dir, artifact);
    let target = managed_node_install_dir(app_data_dir, artifact);
    if unpacked.exists() {
        let _ = std::fs::remove_dir_all(&target);
        std::fs::create_dir_all(target.parent().unwrap_or(&root))
            .map_err(|err| format!("node-dir-failed:{err}"))?;
        std::fs::rename(&unpacked, &target).map_err(|err| format!("node-move-failed:{err}"))?;
    }

    if !node_present_at(&managed_node_bin_dir_for(app_data_dir, artifact)) {
        return Err("node-missing-after-install".to_string());
    }
    Ok(())
}

fn unpacked_dir(app_data_dir: &Path, artifact: &ManagedNodeArtifact) -> PathBuf {
    managed_node_root(app_data_dir)
        .join(format!("node-{MANAGED_NODE_VERSION}-{}", artifact.platform))
}

/// Everything one install may have written: the archive, the unpacked folder, the versioned
/// folder, and the root itself when that install created it.
pub(crate) fn remove_node_install(
    app_data_dir: &Path,
    artifact: &ManagedNodeArtifact,
    root_existed: bool,
) {
    let root = managed_node_root(app_data_dir);
    if !root_existed {
        let _ = std::fs::remove_dir_all(&root);
        return;
    }
    let _ = std::fs::remove_file(archive_path(app_data_dir, artifact));
    let _ = std::fs::remove_dir_all(unpacked_dir(app_data_dir, artifact));
    let _ = std::fs::remove_dir_all(managed_node_install_dir(app_data_dir, artifact));
    let version_dir = root.join(MANAGED_NODE_VERSION);
    if std::fs::read_dir(&version_dir).is_ok_and(|mut entries| entries.next().is_none()) {
        let _ = std::fs::remove_dir(&version_dir);
    }
}

/// Only the exit status proves the unpack: `tar` stopped by a full disk prints its reason to the
/// error stream and leaves a partial folder.
fn run_extract(command: std::process::Command) -> Result<(), String> {
    match crate::child_process::command_output::run(
        command,
        std::time::Duration::from_secs(300),
        EXTRACT_OUTPUT_BYTES,
    ) {
        Ok((true, _)) => Ok(()),
        _ => Err("node-extract-failed".to_string()),
    }
}

/// What the unpack may print before it is cut off; `tar -x` prints nothing on success.
const EXTRACT_OUTPUT_BYTES: u64 = 1024 * 1024;

/// The archive's own limit; `limit` is the whole step's.
const NODE_DOWNLOAD_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(600);
/// Redirect hops to follow, each to https; the archive's hash is checked after.
const NODE_DOWNLOAD_REDIRECTS: usize = 10;
/// How often progress reaches the screen.
const PROGRESS_EVERY: std::time::Duration = std::time::Duration::from_millis(250);

/// Writes each piece of the archive to `dest` as it arrives and reports its size so far.
struct ArchiveWriter<'r> {
    file: std::fs::File,
    written: u64,
    total: u64,
    reported: std::time::Instant,
    report: NodeProgress<'r>,
    failure: Option<String>,
}

impl crate::llm::http::Receive for ArchiveWriter<'_> {
    fn head(&mut self, status: u16, _: &reqwest::header::HeaderMap) -> crate::llm::http::Flow {
        // Anything but success is a failed download.
        if (200..300).contains(&status) {
            crate::llm::http::Flow::More
        } else {
            self.failure = Some("node-download-failed".to_string());
            crate::llm::http::Flow::Done
        }
    }

    fn chunk(&mut self, bytes: &[u8]) -> crate::llm::http::Flow {
        use std::io::Write;
        if let Err(err) = self.file.write_all(bytes) {
            self.failure = Some(format!("node-download-failed:{err}"));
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
    limit: std::time::Duration,
    stop: &std::sync::atomic::AtomicBool,
    report: NodeProgress<'_>,
) -> Result<(), String> {
    use crate::llm::http::{self, Failure, Stop};
    let file = std::fs::File::create(dest).map_err(|err| format!("node-download-failed:{err}"))?;
    report("downloading", Some(0), Some(total));
    let mut writer = ArchiveWriter {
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
    match streamed {
        Ok(_) => {
            writer
                .file
                .sync_all()
                .map_err(|err| format!("node-download-failed:{err}"))?;
            report("downloading", Some(total), Some(total));
            Ok(())
        }
        Err(Failure::Deadline) => Err("node-download-failed:timeout".to_string()),
        Err(Failure::Cancelled) => Err("stopped".to_string()),
        Err(Failure::HostNotFound | Failure::ConnectionRefused) => {
            Err("node-download-failed:offline".to_string())
        }
        Err(_) => Err("node-download-failed".to_string()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn managed_node_present(app_data_dir: &Path) -> bool {
        MANAGED_NODE.is_some_and(|artifact| managed_node_present_for(app_data_dir, &artifact))
    }

    #[test]
    fn hash_check_accepts_the_real_thing_and_refuses_anything_else() {
        let dir_temp = tempfile::tempdir().expect("a temporary folder");
        let dir = dir_temp.path().join("atlas-node-hash");
        std::fs::create_dir_all(&dir).unwrap();
        let empty_file = dir.join("empty");
        let x_file = dir.join("x");
        std::fs::write(&empty_file, b"").unwrap();
        std::fs::write(&x_file, b"x").unwrap();
        // sha256 of empty input.
        let empty = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
        assert_eq!(file_sha256_matches(&empty_file, empty), Ok(true));
        assert_eq!(
            file_sha256_matches(&empty_file, &empty.to_uppercase()),
            Ok(true)
        );
        assert_eq!(file_sha256_matches(&x_file, empty), Ok(false));
        let mut tampered = empty.to_string();
        tampered.replace_range(0..1, "f");
        assert_eq!(file_sha256_matches(&empty_file, &tampered), Ok(false));
        assert!(file_sha256_matches(&dir.join("missing"), empty).is_err());
    }

    #[test]
    fn artifact_filename_matches_the_pinned_version() {
        let Some(artifact) = MANAGED_NODE else {
            return;
        };
        assert!(
            artifact.filename.contains(MANAGED_NODE_VERSION),
            "file name differs from the pinned version: {} vs {MANAGED_NODE_VERSION}",
            artifact.filename
        );
        assert!(artifact.filename.contains(artifact.platform));
        assert_eq!(artifact.sha256.len(), 64, "sha256 is not 64 characters");
        assert!(artifact.sha256.chars().all(|c| c.is_ascii_hexdigit()));
    }

    /// CI cannot reach the network, so this checks the size is usable as progress;
    /// a wrong value fails the hash first.
    #[test]
    fn artifact_bytes_can_serve_as_a_denominator() {
        let Some(artifact) = MANAGED_NODE else { return };
        assert!(artifact.bytes > 0, "size must be non-zero");
        assert!(
            (10_000_000..200_000_000).contains(&artifact.bytes),
            "size magnitude is implausible: {}",
            artifact.bytes
        );
    }

    #[test]
    fn the_archive_download_is_bounded_by_its_pinned_size() {
        let call = archive_call("https://nodejs.org/dist/node.tar.gz", 41_000_000);
        assert_eq!(call.max_body, 41_000_000);
        assert!(call.https_only);
        assert!(call.headers.is_empty() && call.body.is_none());
    }

    #[test]
    fn download_url_is_the_official_https_dist() {
        let Some(artifact) = MANAGED_NODE else { return };
        let url = download_url(&artifact);
        assert!(url.starts_with("https://nodejs.org/dist/"), "{url}");
        assert!(url.ends_with(artifact.filename), "{url}");
    }

    #[test]
    fn everything_lives_under_the_app_private_root() {
        let app_data = Path::new("/tmp/atlas-app-data");
        let root = managed_node_root(app_data);
        assert!(root.starts_with(app_data), "outside app data: {root:?}");
        if let Some(bin) = managed_node_bin_dir(app_data) {
            assert!(bin.starts_with(app_data), "outside app data: {bin:?}");
        }
    }

    #[test]
    fn only_the_pinned_version_counts_as_installed() {
        let Some(artifact) = MANAGED_NODE else { return };
        let app_data_temp = tempfile::tempdir().expect("a temporary folder");
        let app_data = app_data_temp.path().join("atlas-node-pinned");
        let programs: [&str; 3] = if cfg!(windows) {
            ["node.exe", "npm.cmd", "npx.cmd"]
        } else {
            ["node", "npm", "npx"]
        };
        let place = |dir: PathBuf| {
            let bin = if cfg!(windows) { dir } else { dir.join("bin") };
            std::fs::create_dir_all(&bin).unwrap();
            for program in programs {
                std::fs::write(bin.join(program), b"").unwrap();
            }
        };
        let root = managed_node_root(&app_data);
        place(root.join(artifact.platform));
        place(root.join("v0.0.0").join(artifact.platform));
        assert!(
            !managed_node_present(&app_data),
            "an unpinned install was used"
        );
        place(root.join(MANAGED_NODE_VERSION).join(artifact.platform));
        assert!(managed_node_present(&app_data));
    }

    /// An unpack that exits non-zero, a full disk part-way say, is a failed install.
    #[cfg(unix)]
    #[test]
    fn an_unpack_that_fails_fails_the_install() {
        assert_eq!(
            run_extract(std::process::Command::new("/usr/bin/false")),
            Err("node-extract-failed".to_string())
        );
        assert_eq!(
            run_extract(std::process::Command::new("/usr/bin/true")),
            Ok(())
        );
    }

    /// A Node folder holding `node` without npm or npx is not installed: Install runs again and
    /// repairs it instead of answering "installed" from `node` alone.
    #[test]
    fn node_without_npm_or_npx_is_not_installed_and_install_runs_again() {
        let artifact = ManagedNodeArtifact {
            platform: "test-platform",
            filename: "node-test.tar.gz",
            sha256: "0000000000000000000000000000000000000000000000000000000000000000",
            bytes: 1_000,
        };
        let app_data_temp = tempfile::tempdir().expect("a temporary folder");
        let app_data = app_data_temp.path();
        let bin = managed_node_bin_dir_for(app_data, &artifact);
        std::fs::create_dir_all(&bin).unwrap();
        let node = if cfg!(windows) { "node.exe" } else { "node" };
        std::fs::write(bin.join(node), b"").unwrap();
        assert!(!managed_node_present_for(app_data, &artifact));

        let fetched = std::cell::Cell::new(false);
        let fetch = |_: &str, _: &Path, _: &std::sync::atomic::AtomicBool| {
            fetched.set(true);
            Err("node-download-failed".to_string())
        };
        let run = |_: std::process::Command| Ok(());
        let outcome = install_node(
            app_data,
            &artifact,
            &fetch,
            &run,
            &std::sync::atomic::AtomicBool::new(false),
            &|_, _, _| {},
        );
        assert_eq!(outcome, Err("node-download-failed".to_string()));
        assert!(fetched.get(), "a half Node folder was taken as installed");
    }

    #[test]
    fn plan_shows_where_it_comes_from_before_anyone_presses() {
        let Some(_) = MANAGED_NODE else { return };
        let plan = managed_node_plan().unwrap();
        assert!(plan.contains("https://nodejs.org/dist/"), "{plan}");
        assert!(plan.contains('('), "{plan}");
    }
}
