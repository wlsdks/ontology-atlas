//! An AppImage runs from a mount point that changes with each launch, so an agent's config cannot
//! name the bundled server there. Connect copies it to one fixed place in app data instead, which
//! keeps answering after Atlas quits or the AppImage file moves.

use std::fs::{self, File, OpenOptions};
use std::io::{self, Read, Write};
use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

use semver::Version;

const EXECUTABLE_MODE: u32 = 0o755;
const MARKER_MODE: u32 = 0o644;
/// Beside the copy: the version of the bundle the copy came from.
const VERSION_MARKER_SUFFIX: &str = ".version";
/// Gives each write in this process its own temp name, so two installs never share one.
static TEMP_SERIAL: AtomicU64 = AtomicU64::new(0);

/// What the marker beside a copy says.
#[derive(Debug, PartialEq, Eq)]
pub(super) enum Installed {
    /// No marker, or a blank one.
    Unmarked,
    Version(Version),
    /// A marker this build cannot read, as a newer Atlas may write.
    Unread,
}

impl Installed {
    fn read(marker: &Path) -> Self {
        let text = match fs::read_to_string(marker) {
            Ok(text) => text,
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Self::Unmarked,
            Err(_) => return Self::Unread,
        };
        match text.trim() {
            "" => Self::Unmarked,
            version => Version::parse(version).map_or(Self::Unread, Self::Version),
        }
    }
}

#[derive(Debug, PartialEq, Eq)]
pub(super) enum CopyStep {
    Keep,
    Replace,
}

/// A newer copy, or one whose version cannot be read, is never replaced. Equal versions replace only differing bytes,
/// which repairs a copy an interrupted install left at the older program.
pub(super) fn copy_step(
    installed: &Installed,
    bundled: &Version,
    copy_matches: impl FnOnce() -> bool,
) -> CopyStep {
    match installed {
        Installed::Unread => CopyStep::Keep,
        Installed::Version(installed) if installed > bundled => CopyStep::Keep,
        Installed::Version(installed) if installed == bundled && copy_matches() => CopyStep::Keep,
        Installed::Version(_) | Installed::Unmarked => CopyStep::Replace,
    }
}

/// The marker is written before the program, so it never names a version older than the copy
/// beside it, and the rule above can never downgrade.
pub(super) fn install_stable_copy(
    bundled: &Path,
    bin_dir: &Path,
    name: &str,
    bundled_version: &Version,
) -> Result<PathBuf, String> {
    let target = bin_dir.join(name);
    let marker = bin_dir.join(format!("{name}{VERSION_MARKER_SUFFIX}"));
    if !target.is_file() {
        return replace(bundled, bin_dir, &target, &marker, bundled_version);
    }
    match copy_step(&Installed::read(&marker), bundled_version, || {
        same_bytes(bundled, &target).unwrap_or(false)
    }) {
        CopyStep::Keep => Ok(target),
        CopyStep::Replace => replace(bundled, bin_dir, &target, &marker, bundled_version),
    }
}

fn replace(
    bundled: &Path,
    bin_dir: &Path,
    target: &Path,
    marker: &Path,
    version: &Version,
) -> Result<PathBuf, String> {
    fs::create_dir_all(bin_dir)
        .map_err(|err| format!("could not create {}: {err}", bin_dir.display()))?;
    write_then_rename(marker, MARKER_MODE, |file| {
        file.write_all(version.to_string().as_bytes())
    })
    .map_err(|err| format!("could not record the MCP program's version: {err}"))?;
    write_then_rename(target, EXECUTABLE_MODE, |file| {
        io::copy(&mut File::open(bundled)?, file).map(|_| ())
    })
    .map_err(|err| {
        format!(
            "could not copy the MCP program to {}: {err}",
            target.display()
        )
    })?;
    Ok(target.to_path_buf())
}

/// A temp file in the same folder, its mode set, flushed to disk, then renamed over the old one:
/// a process still running the old program keeps its file, and nothing ever sees half a copy.
fn write_then_rename(
    target: &Path,
    mode: u32,
    fill: impl FnOnce(&mut File) -> io::Result<()>,
) -> io::Result<()> {
    let dir = target.parent().ok_or(io::ErrorKind::InvalidInput)?;
    let file_name = target
        .file_name()
        .ok_or(io::ErrorKind::InvalidInput)?
        .to_string_lossy();
    let serial = TEMP_SERIAL.fetch_add(1, Ordering::Relaxed);
    let temp = dir.join(format!(".{file_name}.{}.{serial}.tmp", std::process::id()));
    let written = fill_temp(&temp, mode, fill).and_then(|()| fs::rename(&temp, target));
    if written.is_err() {
        // Best effort: the error that matters is the one returned below.
        fs::remove_file(&temp).ok();
        return written;
    }
    File::open(dir)?.sync_all()
}

fn fill_temp(
    temp: &Path,
    mode: u32,
    fill: impl FnOnce(&mut File) -> io::Result<()>,
) -> io::Result<()> {
    // A leftover of an earlier run goes first; `create_new` then refuses anything planted at the
    // name, a symbolic link included, instead of writing through it.
    match fs::remove_file(temp) {
        Err(err) if err.kind() != io::ErrorKind::NotFound => return Err(err),
        _ => {}
    }
    let mut copy = OpenOptions::new()
        .write(true)
        .create_new(true)
        .mode(mode)
        .open(temp)?;
    fill(&mut copy)?;
    // The creation mode passes through the umask; the copy must stay runnable by its agent.
    copy.set_permissions(fs::Permissions::from_mode(mode))?;
    copy.sync_all()
}

fn same_bytes(left: &Path, right: &Path) -> io::Result<bool> {
    let (mut left, mut right) = (File::open(left)?, File::open(right)?);
    if left.metadata()?.len() != right.metadata()?.len() {
        return Ok(false);
    }
    let (mut left_chunk, mut right_chunk) = (vec![0u8; 1 << 16], vec![0u8; 1 << 16]);
    loop {
        let read = left.read(&mut left_chunk)?;
        if read == 0 {
            return Ok(true);
        }
        let right_slice = right_chunk.get_mut(..read).ok_or(io::ErrorKind::Other)?;
        right.read_exact(right_slice)?;
        if left_chunk.get(..read) != Some(&*right_slice) {
            return Ok(false);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{BufRead, BufReader};
    use std::process::{Command, Stdio};

    const NAME: &str = "ontology-atlas-mcp";

    fn temp_dir(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "atlas-stable-copy-{tag}-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    /// A stand-in program that says it started, then answers one line with its version. The first
    /// line proves the shell holds the file open, as a running binary holds its own.
    fn bundle(dir: &Path, version: &str) -> PathBuf {
        let path = dir.join(format!("bundle-{version}"));
        let script = format!("echo started\nread line\necho \"{version} $line\"\n");
        fs::write(&path, script).unwrap();
        path
    }

    fn version(text: &str) -> Version {
        Version::parse(text).unwrap()
    }

    fn installed_version(bin: &Path) -> String {
        fs::read_to_string(bin.join(format!("{NAME}{VERSION_MARKER_SUFFIX}"))).unwrap()
    }

    fn ask(program: &Path) -> String {
        let output = Command::new("/bin/sh")
            .arg(program)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .and_then(|mut child| {
                child.stdin.take().unwrap().write_all(b"ping\n")?;
                child.wait_with_output()
            })
            .unwrap();
        let answer = String::from_utf8(output.stdout).unwrap();
        answer.lines().last().unwrap_or_default().to_string()
    }

    #[test]
    fn the_copy_is_runnable_and_records_its_version() {
        let root = temp_dir("first");
        let bin = root.join("bin");
        let copy =
            install_stable_copy(&bundle(&root, "2.0.0"), &bin, NAME, &version("2.0.0")).unwrap();
        assert_eq!(copy, bin.join(NAME));
        let mode = fs::metadata(&copy).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode, EXECUTABLE_MODE);
        assert_eq!(installed_version(&bin), "2.0.0");
        assert_eq!(ask(&copy), "2.0.0 ping");
        let leftovers: Vec<_> = fs::read_dir(&bin)
            .unwrap()
            .filter_map(std::result::Result::ok)
            .filter(|entry| entry.file_name().to_string_lossy().ends_with(".tmp"))
            .collect();
        assert!(leftovers.is_empty(), "a temp file outlived the install");
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn replacing_the_copy_leaves_a_running_old_copy_answering() {
        let root = temp_dir("replace");
        let bin = root.join("bin");
        let copy =
            install_stable_copy(&bundle(&root, "2.0.0"), &bin, NAME, &version("2.0.0")).unwrap();
        let mut running = Command::new("/bin/sh")
            .arg(&copy)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .unwrap();
        let mut output = BufReader::new(running.stdout.take().unwrap());
        let mut started = String::new();
        output.read_line(&mut started).unwrap();
        assert_eq!(started.trim(), "started");

        install_stable_copy(&bundle(&root, "2.1.0"), &bin, NAME, &version("2.1.0")).unwrap();

        running.stdin.take().unwrap().write_all(b"ping\n").unwrap();
        let mut answer = String::new();
        output.read_line(&mut answer).unwrap();
        assert!(running.wait().unwrap().success());
        assert_eq!(
            answer.trim(),
            "2.0.0 ping",
            "the old process lost its program"
        );
        assert_eq!(ask(&copy), "2.1.0 ping");
        assert_eq!(installed_version(&bin), "2.1.0");
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn an_older_bundle_never_replaces_a_newer_copy() {
        let root = temp_dir("downgrade");
        let bin = root.join("bin");
        let copy =
            install_stable_copy(&bundle(&root, "2.1.0"), &bin, NAME, &version("2.1.0")).unwrap();
        for older in ["2.0.9", "2.1.0-beta.3"] {
            install_stable_copy(&bundle(&root, older), &bin, NAME, &version(older)).unwrap();
            assert_eq!(ask(&copy), "2.1.0 ping", "{older} replaced a newer copy");
            assert_eq!(installed_version(&bin), "2.1.0");
        }
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn a_newer_installed_program_is_kept_as_it_is() {
        const PROGRAM: &[u8] =
            include_bytes!("../../../../tests/fixtures/format-plus-one/bin/ontology-atlas-mcp");
        const MARKER: &[u8] = include_bytes!(
            "../../../../tests/fixtures/format-plus-one/bin/ontology-atlas-mcp.version"
        );
        let root = temp_dir("unread");
        let bin = root.join("bin");
        fs::create_dir_all(&bin).unwrap();
        let marker = bin.join(format!("{NAME}{VERSION_MARKER_SUFFIX}"));
        fs::write(bin.join(NAME), PROGRAM).unwrap();
        fs::write(&marker, MARKER).unwrap();
        let copy =
            install_stable_copy(&bundle(&root, "2.0.0"), &bin, NAME, &version("2.0.0")).unwrap();
        assert_eq!(fs::read(copy).unwrap(), PROGRAM);
        assert_eq!(fs::read(&marker).unwrap(), MARKER);

        for unmarked in [Some(""), None] {
            match unmarked {
                Some(blank) => fs::write(&marker, blank).unwrap(),
                None => fs::remove_file(&marker).unwrap(),
            }
            let copy = install_stable_copy(&bundle(&root, "2.0.0"), &bin, NAME, &version("2.0.0"))
                .unwrap();
            assert_eq!(ask(&copy), "2.0.0 ping");
        }
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn an_equal_version_repairs_only_a_copy_whose_bytes_differ() {
        let root = temp_dir("repair");
        let bin = root.join("bin");
        let bundled = bundle(&root, "2.1.0");
        let copy = install_stable_copy(&bundled, &bin, NAME, &version("2.1.0")).unwrap();
        // An install interrupted after its marker leaves the older program under the new version.
        fs::copy(bundle(&root, "2.0.0"), &copy).unwrap();
        install_stable_copy(&bundled, &bin, NAME, &version("2.1.0")).unwrap();
        assert_eq!(ask(&copy), "2.1.0 ping");
        assert_eq!(
            copy_step(
                &Installed::Version(version("2.1.0")),
                &version("2.1.0"),
                || true
            ),
            CopyStep::Keep
        );
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn two_installs_at_once_both_succeed_and_leave_one_whole_copy() {
        let root = temp_dir("parallel");
        let bin = root.join("bin");
        let bundled = bundle(&root, "2.1.0");
        for round in 0..20 {
            let installs: Vec<_> = (0..2)
                .map(|_| {
                    let (bundled, bin) = (bundled.clone(), bin.clone());
                    std::thread::spawn(move || {
                        install_stable_copy(&bundled, &bin, NAME, &version("2.1.0"))
                    })
                })
                .collect();
            for install in installs {
                assert!(install.join().unwrap().is_ok(), "round {round} failed");
            }
            assert_eq!(ask(&bin.join(NAME)), "2.1.0 ping");
            fs::remove_dir_all(&bin).unwrap();
        }
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn a_link_planted_at_a_temp_name_is_never_written_through() {
        let root = temp_dir("planted");
        let victim = root.join("victim");
        fs::write(&victim, "untouched").unwrap();
        let temp = root.join("planted.tmp");
        std::os::unix::fs::symlink(&victim, &temp).unwrap();
        fill_temp(&temp, MARKER_MODE, |file| file.write_all(b"written")).unwrap();
        assert_eq!(fs::read_to_string(&victim).unwrap(), "untouched");
        assert_eq!(fs::read_to_string(&temp).unwrap(), "written");
        assert!(
            !fs::symlink_metadata(&temp)
                .unwrap()
                .file_type()
                .is_symlink()
        );
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn a_missing_or_older_marker_installs_the_bundle() {
        assert_eq!(
            copy_step(&Installed::Unmarked, &version("2.0.0"), || true),
            CopyStep::Replace
        );
        assert_eq!(
            copy_step(
                &Installed::Version(version("1.9.0")),
                &version("2.0.0"),
                || true
            ),
            CopyStep::Replace
        );
    }
}
