//! How this build takes an update. The macOS app and an AppImage replace their own file through the
//! updater plugin. A deb or rpm is never installed by Atlas: a system package needs root, and Atlas
//! asks for no password and runs nothing elevated. It downloads the package the feed names, checks
//! it against the updater key, keeps it in the Downloads folder and hands the page the one command
//! that installs it. A file that fails the check is deleted before anything else sees it.

use base64::Engine as _;
use serde::Serialize;
use std::fs::{self, File, OpenOptions};
use std::io::{self, Read, Seek, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::time::{Duration, Instant};
use tauri::ipc::{CapabilityBuilder, Channel};
use tauri::utils::config::BundleType;
use tauri::{AppHandle, Manager, Runtime};
use tauri_plugin_updater::UpdaterExt;

use crate::coded_error::coded;
use crate::llm::http::{self, Call, Flow, Receive, Stop};

/// Larger than any package a release ships, so a runaway answer stops instead of filling the disk.
const MAX_PACKAGE_BYTES: u64 = 1024 * 1024 * 1024;
const DOWNLOAD_LIMIT: Duration = Duration::from_secs(30 * 60);
const DOWNLOAD_IDLE: Duration = Duration::from_secs(60);
/// GitHub answers a release download with a redirect to its file host.
const DOWNLOAD_REDIRECTS: usize = 5;
/// The only address a package download may start from: this project's own release files.
const RELEASE_DOWNLOADS: &str = "https://github.com/wlsdks/ontology-atlas/releases/download/";
/// Where GitHub sends a release download (one hop to `release-assets` as of 2026-12).
const DOWNLOAD_HOSTS: [&str; 3] = [
    "github.com",
    "objects.githubusercontent.com",
    "release-assets.githubusercontent.com",
];
const PROGRESS_EVERY: Duration = Duration::from_millis(150);
/// A name taken this many times over is a folder to clean, not a reason to keep counting.
const MAX_NUMBERED_NAMES: usize = 100;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum PackageFormat {
    Deb,
    Rpm,
}

impl PackageFormat {
    fn extension(self) -> &'static str {
        match self {
            PackageFormat::Deb => "deb",
            PackageFormat::Rpm => "rpm",
        }
    }

    fn package_manager(self) -> &'static str {
        match self {
            PackageFormat::Deb => "apt",
            PackageFormat::Rpm => "dnf",
        }
    }

    /// The bytes every file of the format opens with: an `ar` archive led by `debian-binary`, or
    /// the RPM lead's magic number.
    fn opens_as_package(self, bytes: &[u8]) -> bool {
        match self {
            PackageFormat::Deb => bytes.starts_with(b"!<arch>\ndebian-binary"),
            PackageFormat::Rpm => bytes.starts_with(&[0xED, 0xAB, 0xEE, 0xDB]),
        }
    }

    /// `sudo apt install '<path>'`, the path quoted so no character in it reaches the shell.
    fn install_command(self, path: &Path) -> String {
        let quoted = path.to_string_lossy().replace('\'', r"'\''");
        format!("sudo {} install '{quoted}'", self.package_manager())
    }
}

/// What an update replaces, as the page needs it before offering one.
#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub(crate) enum InstallTarget {
    /// The macOS app, or a build the bundler never marked: the updater plugin replaces it.
    InPlace,
    /// The updater plugin replaces this file, which needs its folder to be writable.
    AppImage { path: String, writable: bool },
    /// Saved for the person to install with their package manager.
    Package { format: PackageFormat },
}

fn install_target_of(bundle: Option<BundleType>, appimage: Option<PathBuf>) -> InstallTarget {
    match (bundle, appimage) {
        (Some(BundleType::Deb), _) => InstallTarget::Package {
            format: PackageFormat::Deb,
        },
        (Some(BundleType::Rpm), _) => InstallTarget::Package {
            format: PackageFormat::Rpm,
        },
        (Some(BundleType::AppImage), Some(path)) => InstallTarget::AppImage {
            writable: path.parent().is_some_and(folder_is_writable),
            path: path.to_string_lossy().into_owned(),
        },
        _ => InstallTarget::InPlace,
    }
}

/// The AppImage this process runs from, as Tauri checked it against the running executable.
#[cfg(target_os = "linux")]
fn running_appimage(app: &AppHandle) -> Option<PathBuf> {
    app.env().appimage.map(PathBuf::from)
}

#[cfg(not(target_os = "linux"))]
fn running_appimage(_app: &AppHandle) -> Option<PathBuf> {
    None
}

/// Whether a file can be created in `folder`, as the updater must to swap an AppImage: a probe file
/// is made and removed, because a read-only mount answers permission bits it will not honour.
fn folder_is_writable(folder: &Path) -> bool {
    let probe = folder.join(format!(
        ".ontology-atlas-write-check-{}",
        std::process::id()
    ));
    match OpenOptions::new().write(true).create_new(true).open(&probe) {
        Ok(_) => {
            let _ = fs::remove_file(&probe);
            true
        }
        Err(error) => error.kind() == io::ErrorKind::AlreadyExists,
    }
}

/// Whether this build replaces its own file. A deb or rpm build never does: the plugin would ask
/// for a password and install as root, which Atlas does not do.
fn installs_in_place(bundle: Option<BundleType>) -> bool {
    !matches!(bundle, Some(BundleType::Deb | BundleType::Rpm))
}

/// `capabilities/default.json` lets the page only check. The plugin's download-and-install is
/// granted here, at start, to a build that replaces its own file, and never to a deb or rpm.
pub(crate) fn grant_in_place_install<R: Runtime>(
    app: &AppHandle<R>,
    bundle: Option<BundleType>,
) -> tauri::Result<()> {
    if !installs_in_place(bundle) {
        return Ok(());
    }
    app.add_capability(
        CapabilityBuilder::new("in-place-update")
            .window("main")
            .permission("updater:allow-download-and-install"),
    )
}

#[tauri::command]
pub(crate) fn update_install_target(app: AppHandle) -> InstallTarget {
    install_target_of(
        tauri::utils::platform::bundle_type(),
        running_appimage(&app),
    )
}

/// One package download at a time in this process: a second waits for nothing and is refused.
static PACKAGE_DOWNLOAD: AtomicBool = AtomicBool::new(false);
/// Numbers each staged file, so no two calls ever share one.
static STAGED_NUMBER: AtomicU64 = AtomicU64::new(0);

struct OneDownload<'a>(&'a AtomicBool);

impl<'a> OneDownload<'a> {
    fn begin(running: &'a AtomicBool) -> Result<Self, String> {
        if running.swap(true, Ordering::AcqRel) {
            return Err(coded("package-download-busy", ""));
        }
        Ok(Self(running))
    }
}

impl Drop for OneDownload<'_> {
    fn drop(&mut self) {
        self.0.store(false, Ordering::Release);
    }
}

/// A download in progress inside the destination folder, under a name of its own, removed when
/// dropped. Its open handle is what gets checked, so no other file can stand in for it.
struct StagedPackage {
    path: PathBuf,
    file: File,
}

impl StagedPackage {
    fn create(folder: &Path, file_name: &str) -> io::Result<Self> {
        loop {
            let number = STAGED_NUMBER.fetch_add(1, Ordering::Relaxed);
            let path = folder.join(format!(".{file_name}.{}-{number}.part", std::process::id()));
            match OpenOptions::new()
                .read(true)
                .write(true)
                .create_new(true)
                .open(&path)
            {
                Ok(file) => return Ok(Self { path, file }),
                Err(error) if error.kind() == io::ErrorKind::AlreadyExists => continue,
                Err(error) => return Err(error),
            }
        }
    }
}

impl Drop for StagedPackage {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.path);
    }
}

/// Whether `name` is a staged download this code made, for this format: `.<package>.<n>.part`,
/// or `.<package>.part` from earlier builds.
fn is_staged_name(name: &str, format: PackageFormat) -> bool {
    let Some(inner) = name
        .strip_prefix(".ontology-atlas")
        .and_then(|rest| rest.strip_suffix(".part"))
    else {
        return false;
    };
    let extension = format!(".{}", format.extension());
    inner.ends_with(&extension) || inner.contains(&format!("{extension}."))
}

/// Downloads a crash or a closed app cut off. Runs while this process holds the one download.
fn remove_stale_staged(folder: &Path, format: PackageFormat) {
    let Ok(entries) = fs::read_dir(folder) else {
        return;
    };
    for entry in entries.flatten() {
        let is_file = entry.file_type().is_ok_and(|kind| kind.is_file());
        if is_file && is_staged_name(&entry.file_name().to_string_lossy(), format) {
            let _ = fs::remove_file(entry.path());
        }
    }
}

fn decode_minisign_text(base64_text: &str) -> Option<String> {
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(base64_text.trim())
        .ok()?;
    String::from_utf8(bytes).ok()
}

/// The updater plugin's own check: the feed's base64 minisign signature against the base64 key in
/// `tauri.conf.json`, legacy signatures allowed as the plugin allows them.
fn verify_package(bytes: &[u8], signature: &str, pubkey: &str) -> Result<(), String> {
    let key = decode_minisign_text(pubkey)
        .and_then(|text| minisign_verify::PublicKey::decode(&text).ok())
        .ok_or_else(|| coded("update-key-unreadable", ""))?;
    let signature = decode_minisign_text(signature)
        .and_then(|text| minisign_verify::Signature::decode(&text).ok())
        .ok_or_else(|| coded("package-signature-unreadable", ""))?;
    key.verify(bytes, &signature, true)
        .map_err(|error| coded("package-signature-invalid", error))
}

/// `name.deb`, then `name-1.deb`, `name-2.deb`: an existing file of the same name is never replaced.
fn numbered_name(file_name: &str, number: usize) -> String {
    if number == 0 {
        return file_name.to_owned();
    }
    match file_name.rsplit_once('.') {
        Some((stem, extension)) => format!("{stem}-{number}.{extension}"),
        None => format!("{file_name}-{number}"),
    }
}

/// Checks the staged download through its own open handle and keeps it under `file_name` in its
/// folder, or deletes it. A file that fails the signature or is not a package of `format` never
/// takes the name.
fn keep_verified_package(
    mut staged: StagedPackage,
    file_name: &str,
    format: PackageFormat,
    signature: &str,
    pubkey: &str,
) -> Result<PathBuf, String> {
    let saving = |error: io::Error| coded("package-save-failed", error);
    staged.file.sync_all().map_err(saving)?;
    staged.file.rewind().map_err(saving)?;
    let mut bytes = Vec::new();
    staged.file.read_to_end(&mut bytes).map_err(saving)?;
    verify_package(&bytes, signature, pubkey)?;
    if !format.opens_as_package(&bytes) {
        return Err(coded("package-not-a-package", format.extension()));
    }
    set_readable_by_everyone(&staged.file)?;
    place_package(&staged, &bytes, file_name, |from, to| {
        fs::hard_link(from, to)
    })
}

/// Gives the checked file the first free numbered name: a hard link to the staged file, or, on a
/// file system without hard links (vfat, exFAT), a new copy of the checked bytes.
fn place_package(
    staged: &StagedPackage,
    bytes: &[u8],
    file_name: &str,
    link: impl Fn(&Path, &Path) -> io::Result<()>,
) -> Result<PathBuf, String> {
    let folder = staged.path.parent().unwrap_or(Path::new("."));
    let mut linking = true;
    for number in 0..MAX_NUMBERED_NAMES {
        let candidate = folder.join(numbered_name(file_name, number));
        if linking {
            // A hard link takes the name only if no file holds it; the staged name then goes.
            match link(&staged.path, &candidate) {
                Ok(()) => return confirm_linked(&staged.file, candidate),
                Err(error) if error.kind() == io::ErrorKind::AlreadyExists => continue,
                Err(_) => linking = false,
            }
        }
        match write_new_copy(&candidate, bytes) {
            Ok(()) => return Ok(candidate),
            Err(error) if error.kind() == io::ErrorKind::AlreadyExists => continue,
            Err(error) => return Err(coded("package-save-failed", error)),
        }
    }
    Err(coded("package-save-failed", "every numbered name is taken"))
}

/// The linked name must be the file that was checked, not one put in the staged file's place.
#[cfg(unix)]
fn confirm_linked(checked: &File, linked: PathBuf) -> Result<PathBuf, String> {
    use std::os::unix::fs::MetadataExt;
    let same = match (checked.metadata(), fs::symlink_metadata(&linked)) {
        (Ok(checked), Ok(named)) => checked.dev() == named.dev() && checked.ino() == named.ino(),
        _ => false,
    };
    if same {
        return Ok(linked);
    }
    let _ = fs::remove_file(&linked);
    Err(coded("package-save-failed", "the staged file changed"))
}

#[cfg(not(unix))]
fn confirm_linked(_checked: &File, linked: PathBuf) -> Result<PathBuf, String> {
    Ok(linked)
}

fn write_new_copy(path: &Path, bytes: &[u8]) -> io::Result<()> {
    let mut file = OpenOptions::new().write(true).create_new(true).open(path)?;
    let written = file
        .write_all(bytes)
        .and_then(|()| file.sync_all())
        .and_then(|()| set_file_readable_by_everyone(&file));
    if written.is_err() {
        drop(file);
        let _ = fs::remove_file(path);
    }
    written
}

fn set_readable_by_everyone(file: &File) -> Result<(), String> {
    set_file_readable_by_everyone(file).map_err(|error| coded("package-save-failed", error))
}

/// The package manager reads the file as another account.
#[cfg(unix)]
fn set_file_readable_by_everyone(file: &File) -> io::Result<()> {
    use std::os::unix::fs::PermissionsExt;
    file.set_permissions(fs::Permissions::from_mode(0o644))
}

#[cfg(not(unix))]
fn set_file_readable_by_everyone(_file: &File) -> io::Result<()> {
    Ok(())
}

/// The last part of the feed's URL, when it names a package of `format` in plain characters: it
/// becomes a file name in the person's Downloads folder and part of a shell command.
fn package_file_name(url: &tauri::Url, format: PackageFormat) -> Option<String> {
    let name = url.path_segments()?.next_back()?;
    let plain = name.bytes().enumerate().all(|(index, byte)| {
        byte.is_ascii_alphanumeric() || (index > 0 && matches!(byte, b'.' | b'_' | b'-' | b'+'))
    });
    (plain && name.ends_with(&format!(".{}", format.extension()))).then(|| name.to_owned())
}

/// The Downloads folder, or the home folder when there is none.
fn downloads_folder() -> Option<PathBuf> {
    dirs::download_dir()
        .filter(|folder| folder.is_dir())
        .or_else(crate::home::home_folder)
}

#[derive(Clone, Copy, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PackageProgress {
    received: u64,
    total: Option<u64>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SavedPackage {
    version: String,
    format: PackageFormat,
    path: String,
    command: String,
}

struct PackageWriter<'a> {
    file: &'a mut File,
    received: u64,
    total: Option<u64>,
    reported: Instant,
    progress: &'a dyn Fn(PackageProgress),
    redirect: Option<String>,
    failure: Option<String>,
}

impl PackageWriter<'_> {
    fn report(&self) {
        (self.progress)(PackageProgress {
            received: self.received,
            total: self.total,
        });
    }
}

impl Receive for PackageWriter<'_> {
    fn head(&mut self, status: u16, headers: &reqwest::header::HeaderMap) -> Flow {
        if matches!(status, 301 | 302 | 303 | 307 | 308) {
            self.redirect = headers
                .get(reqwest::header::LOCATION)
                .and_then(|value| value.to_str().ok())
                .map(str::to_owned);
            if self.redirect.is_none() {
                self.failure = Some(coded("package-download-failed", status));
            }
            return Flow::Done;
        }
        if status != 200 {
            self.failure = Some(coded("package-download-failed", status));
            return Flow::Done;
        }
        self.total = headers
            .get(reqwest::header::CONTENT_LENGTH)
            .and_then(|value| value.to_str().ok())
            .and_then(|value| value.parse().ok());
        self.report();
        Flow::More
    }

    fn chunk(&mut self, bytes: &[u8]) -> Flow {
        if let Err(error) = self.file.write_all(bytes) {
            self.failure = Some(coded("package-save-failed", error));
            return Flow::Done;
        }
        self.received += bytes.len() as u64;
        if self.reported.elapsed() >= PROGRESS_EVERY {
            self.reported = Instant::now();
            self.report();
        }
        Flow::More
    }
}

/// The feed's address, when it is one of this project's release files.
fn release_download(url: &str) -> Result<tauri::Url, String> {
    tauri::Url::parse(url)
        .ok()
        .filter(|parsed| parsed.as_str().starts_with(RELEASE_DOWNLOADS))
        .ok_or_else(|| coded("package-download-refused", ""))
}

/// Where a redirect may lead: https on the default port to a GitHub file host. A loopback or
/// private address is no such host, so the download never reaches this computer's own services.
fn download_hop(from: &tauri::Url, location: &str) -> Result<tauri::Url, String> {
    from.join(location)
        .ok()
        .filter(|next| {
            next.scheme() == "https"
                && next.port().is_none()
                && next.username().is_empty()
                && next.password().is_none()
                && matches!(next.host(), Some(url::Host::Domain(host)) if DOWNLOAD_HOSTS.contains(&host))
        })
        .ok_or_else(|| coded("package-download-refused", ""))
}

/// Streams the release file at `url` into `file`, following GitHub's redirects one hop at a time
/// so each hop is judged before it is asked.
fn download_into(
    file: &mut File,
    url: &str,
    progress: &dyn Fn(PackageProgress),
) -> Result<(), String> {
    let deadline = Instant::now() + DOWNLOAD_LIMIT;
    let mut address = release_download(url)?;
    for _ in 0..=DOWNLOAD_REDIRECTS {
        let mut writer = PackageWriter {
            file: &mut *file,
            received: 0,
            total: None,
            reported: Instant::now(),
            progress,
            redirect: None,
            failure: None,
        };
        let call = Call {
            https_only: true,
            idle: Some(DOWNLOAD_IDLE),
            max_body: MAX_PACKAGE_BYTES,
            ..Call::get(address.as_str())
        };
        #[expect(
            clippy::disallowed_methods,
            reason = "the app's own send; only the agent turn is held to `send_logged`"
        )]
        let streamed = http::stream(&call, Stop::Never, Some(deadline), &mut writer);
        if let Some(failure) = writer.failure.take() {
            return Err(failure);
        }
        if let Some(location) = writer.redirect.take() {
            address = download_hop(&address, &location)?;
            continue;
        }
        streamed.map_err(|failure| coded("package-download-failed", failure.coded()))?;
        writer.report();
        return Ok(());
    }
    Err(coded("package-download-failed", "too-many-redirects"))
}

/// Downloads, checks and keeps one package in `folder`, refusing a second call while one runs.
/// Staged files earlier runs left behind go first.
fn save_package(
    running: &AtomicBool,
    folder: &Path,
    file_name: &str,
    format: PackageFormat,
    signature: &str,
    pubkey: &str,
    download: impl FnOnce(&mut File) -> Result<(), String>,
) -> Result<PathBuf, String> {
    let _one = OneDownload::begin(running)?;
    remove_stale_staged(folder, format);
    let mut staged = StagedPackage::create(folder, file_name)
        .map_err(|error| coded("package-save-failed", error))?;
    download(&mut staged.file)?;
    keep_verified_package(staged, file_name, format, signature, pubkey)
}

fn updater_pubkey(app: &AppHandle) -> Option<String> {
    let config = app.config();
    let pubkey = config.plugins.0.get("updater")?.get("pubkey")?.as_str()?;
    Some(pubkey.to_owned())
}

/// For a deb or rpm build: asks the feed again, downloads the package it names for this format,
/// checks it and keeps it in the Downloads folder. `None` when the feed offers nothing newer.
/// Nothing from the page chooses the address, the folder or the name.
#[tauri::command]
pub(crate) async fn update_download_package(
    app: AppHandle,
    progress: Channel<PackageProgress>,
) -> Result<Option<SavedPackage>, String> {
    let InstallTarget::Package { format } =
        install_target_of(tauri::utils::platform::bundle_type(), None)
    else {
        return Err(coded("package-install-not-packaged", ""));
    };
    let updater = app
        .updater()
        .map_err(|error| coded("package-download-failed", error))?;
    let Some(update) = updater
        .check()
        .await
        .map_err(|error| coded("package-download-failed", error))?
    else {
        return Ok(None);
    };
    let file_name = package_file_name(&update.download_url, format)
        .ok_or_else(|| coded("package-not-a-package", format.extension()))?;
    let pubkey = updater_pubkey(&app).ok_or_else(|| coded("update-key-unreadable", ""))?;
    let folder =
        downloads_folder().ok_or_else(|| coded("package-save-failed", "no home folder"))?;
    let url = update.download_url.to_string();
    let signature = update.signature.clone();
    let path = tauri::async_runtime::spawn_blocking(move || {
        let report = |sent: PackageProgress| {
            let _ = progress.send(sent);
        };
        save_package(
            &PACKAGE_DOWNLOAD,
            &folder,
            &file_name,
            format,
            &signature,
            &pubkey,
            |file| download_into(file, &url, &report),
        )
    })
    .await
    .map_err(|error| coded("package-download-failed", error))??;
    Ok(Some(SavedPackage {
        version: update.version,
        format,
        command: format.install_command(&path),
        path: path.to_string_lossy().into_owned(),
    }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_folder::TestFolder;

    /// A key pair made for these tests alone (`tauri signer generate`), never the release key.
    const TEST_PUBKEY: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IDE3NTNDNkQwRkRCNEIzMjcKUldRbnM3VDkwTVpURndJQ3ZWODdpMWd4U2NKd1dHR2NOTU52aHZXR05xYkEvRHJJUzlaQTNQbncK";
    /// `PACKAGE` signed with the test key by `tauri signer sign`, as `sign-linux` signs a release.
    const PACKAGE_SIGNATURE: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IHNpZ25hdHVyZSBmcm9tIHRhdXJpIHNlY3JldCBrZXkKUlVRbnM3VDkwTVpURi9xWi9SOFliaFVpMG44a2UzSkFzK0ZXY3F2UkxSaUxBdGNiQkhlcm5iTmdWSXVVaXljQU9Wd2NoTWlYRnVQWmdsTzlucDRCZ0ZIK0hvVERQNEc1aVE0PQp0cnVzdGVkIGNvbW1lbnQ6IHRpbWVzdGFtcDoxNzk3MDE4MDgzCWZpbGU6cGFja2FnZS5kZWIKWC9sVjRjTDN0TGFQZDNuUkJZVXRkakRlNHpWMlMxeVpjM01qajNlUkpUQk1oSm1oN3RmU2dvM055d0lucWRCKzRhL0M0aVM1SmwrK0RZTnROeE1HQnc9PQo=";
    const PACKAGE: &[u8] = b"!<arch>\ndebian-binary   a test package, not an install";
    const FILE_NAME: &str = "ontology-atlas_2.11.0_amd64.deb";

    fn staged_with(folder: &Path, bytes: &[u8]) -> StagedPackage {
        let mut staged = StagedPackage::create(folder, FILE_NAME).unwrap();
        staged.file.write_all(bytes).unwrap();
        staged
    }

    fn entries(folder: &Path) -> Vec<String> {
        let mut names: Vec<String> = fs::read_dir(folder)
            .unwrap()
            .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        names.sort();
        names
    }

    #[test]
    fn a_signed_package_is_verified_and_saved_under_its_own_name() {
        let folder = TestFolder::new("package-update");
        let staged = staged_with(&folder, PACKAGE);
        let saved = keep_verified_package(
            staged,
            FILE_NAME,
            PackageFormat::Deb,
            PACKAGE_SIGNATURE,
            TEST_PUBKEY,
        )
        .unwrap();
        assert_eq!(saved, folder.join(FILE_NAME));
        assert_eq!(fs::read(&saved).unwrap(), PACKAGE);
        assert_eq!(entries(&folder), vec![FILE_NAME.to_owned()]);
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            assert_eq!(
                fs::metadata(&saved).unwrap().permissions().mode() & 0o777,
                0o644
            );
        }
    }

    #[test]
    fn a_tampered_package_is_deleted_and_nothing_is_saved() {
        let folder = TestFolder::new("package-update");
        let mut tampered = PACKAGE.to_vec();
        *tampered.last_mut().unwrap() ^= 1;
        let staged = staged_with(&folder, &tampered);
        let refused = keep_verified_package(
            staged,
            FILE_NAME,
            PackageFormat::Deb,
            PACKAGE_SIGNATURE,
            TEST_PUBKEY,
        )
        .unwrap_err();
        assert!(
            refused.starts_with("package-signature-invalid"),
            "{refused}"
        );
        assert!(entries(&folder).is_empty(), "{:?}", entries(&folder));
    }

    #[test]
    fn a_package_signed_by_another_key_is_deleted() {
        let folder = TestFolder::new("package-update");
        let staged = staged_with(&folder, PACKAGE);
        let release_key = "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IDI5QjYzODY2NDk5MzhDRTQKUldUa2pKTkpaamkyS1k4YmpYSko0RFNQRkVycSs2b2Y4WmxLSFpmQmt5V3dJcWJENlFwakJlbDgK";
        let refused = keep_verified_package(
            staged,
            FILE_NAME,
            PackageFormat::Deb,
            PACKAGE_SIGNATURE,
            release_key,
        )
        .unwrap_err();
        assert!(
            refused.starts_with("package-signature-invalid"),
            "{refused}"
        );
        assert!(entries(&folder).is_empty());
    }

    #[test]
    fn a_signed_file_of_another_format_is_deleted() {
        let folder = TestFolder::new("package-update");
        let staged = staged_with(&folder, PACKAGE);
        let refused = keep_verified_package(
            staged,
            "ontology-atlas-2.11.0-1.x86_64.rpm",
            PackageFormat::Rpm,
            PACKAGE_SIGNATURE,
            TEST_PUBKEY,
        )
        .unwrap_err();
        assert!(refused.starts_with("package-not-a-package"), "{refused}");
        assert!(entries(&folder).is_empty());
    }

    #[test]
    fn an_existing_file_of_the_same_name_is_kept_and_the_download_gets_a_number() {
        let folder = TestFolder::new("package-update");
        fs::write(folder.join(FILE_NAME), b"the person's own file").unwrap();
        let staged = staged_with(&folder, PACKAGE);
        let saved = keep_verified_package(
            staged,
            FILE_NAME,
            PackageFormat::Deb,
            PACKAGE_SIGNATURE,
            TEST_PUBKEY,
        )
        .unwrap();
        assert_eq!(saved, folder.join("ontology-atlas_2.11.0_amd64-1.deb"));
        assert_eq!(
            fs::read(folder.join(FILE_NAME)).unwrap(),
            b"the person's own file"
        );
        assert_eq!(fs::read(&saved).unwrap(), PACKAGE);
    }

    #[test]
    fn a_download_cut_off_before_the_check_leaves_no_file() {
        let folder = TestFolder::new("package-update");
        drop(staged_with(&folder, &PACKAGE[..10]));
        assert!(entries(&folder).is_empty());
    }

    #[test]
    fn the_command_quotes_the_path_for_the_shell() {
        assert_eq!(
            PackageFormat::Deb.install_command(Path::new("/home/a/Downloads/x.deb")),
            "sudo apt install '/home/a/Downloads/x.deb'"
        );
        assert_eq!(
            PackageFormat::Rpm.install_command(Path::new("/home/o'neil/x.rpm")),
            r"sudo dnf install '/home/o'\''neil/x.rpm'"
        );
    }

    #[test]
    fn only_a_plain_name_of_the_build_format_becomes_a_file_name() {
        let url = |name: &str| {
            tauri::Url::parse(&format!(
                "https://github.com/wlsdks/ontology-atlas/releases/download/v2.11.0/{name}"
            ))
            .unwrap()
        };
        assert_eq!(
            package_file_name(&url(FILE_NAME), PackageFormat::Deb).as_deref(),
            Some(FILE_NAME)
        );
        assert_eq!(
            package_file_name(
                &url("ontology-atlas-2.11.0-1.x86_64.rpm"),
                PackageFormat::Rpm
            )
            .as_deref(),
            Some("ontology-atlas-2.11.0-1.x86_64.rpm")
        );
        for refused in [
            "ontology-atlas_2.11.0_amd64.AppImage",
            ".hidden.deb",
            "a%20b.deb",
            "a;rm.deb",
        ] {
            assert_eq!(
                package_file_name(&url(refused), PackageFormat::Deb),
                None,
                "{refused}"
            );
        }
        assert_eq!(package_file_name(&url(FILE_NAME), PackageFormat::Rpm), None);
    }

    #[test]
    fn a_deb_or_rpm_build_is_a_package_and_an_appimage_names_its_file() {
        assert_eq!(
            install_target_of(Some(BundleType::Deb), None),
            InstallTarget::Package {
                format: PackageFormat::Deb
            }
        );
        assert_eq!(
            install_target_of(Some(BundleType::Rpm), None),
            InstallTarget::Package {
                format: PackageFormat::Rpm
            }
        );
        assert_eq!(
            install_target_of(Some(BundleType::App), None),
            InstallTarget::InPlace
        );
        assert_eq!(install_target_of(None, None), InstallTarget::InPlace);
        let folder = TestFolder::new("appimage");
        let appimage = folder.join("Ontology.AppImage");
        assert_eq!(
            install_target_of(Some(BundleType::AppImage), Some(appimage.clone())),
            InstallTarget::AppImage {
                path: appimage.to_string_lossy().into_owned(),
                writable: true
            }
        );
        assert!(entries(&folder).is_empty(), "the write probe is removed");
    }

    #[cfg(unix)]
    #[test]
    fn an_appimage_in_a_folder_it_cannot_write_is_not_writable() {
        use std::os::unix::fs::PermissionsExt;
        let folder = TestFolder::new("appimage");
        let locked = folder.join("locked");
        fs::create_dir(&locked).unwrap();
        fs::set_permissions(&locked, fs::Permissions::from_mode(0o555)).unwrap();
        let target = install_target_of(
            Some(BundleType::AppImage),
            Some(locked.join("Ontology.AppImage")),
        );
        fs::set_permissions(&locked, fs::Permissions::from_mode(0o755)).unwrap();
        // Root writes anywhere, so the probe can only be judged as another account.
        if rustix::process::geteuid().is_root() {
            return;
        }
        assert!(matches!(
            target,
            InstallTarget::AppImage {
                writable: false,
                ..
            }
        ));
    }

    #[test]
    fn a_second_download_is_refused_while_one_runs_and_neither_touches_the_other() {
        let folder = TestFolder::new("package-update");
        let running = AtomicBool::new(false);
        let (started, wait_started) = std::sync::mpsc::channel();
        let (finish, wait_finish) = std::sync::mpsc::channel::<()>();
        let (running, folder_path) = (&running, folder.to_path_buf());
        std::thread::scope(|scope| {
            let first = scope.spawn(move || {
                save_package(
                    running,
                    &folder_path,
                    FILE_NAME,
                    PackageFormat::Deb,
                    PACKAGE_SIGNATURE,
                    TEST_PUBKEY,
                    |file| {
                        started.send(()).unwrap();
                        wait_finish.recv().unwrap();
                        file.write_all(PACKAGE).map_err(|error| error.to_string())
                    },
                )
            });
            wait_started.recv().unwrap();
            let second = save_package(
                running,
                &folder,
                FILE_NAME,
                PackageFormat::Deb,
                PACKAGE_SIGNATURE,
                TEST_PUBKEY,
                |file| {
                    file.write_all(b"other bytes")
                        .map_err(|error| error.to_string())
                },
            )
            .unwrap_err();
            assert!(second.starts_with("package-download-busy"), "{second}");
            finish.send(()).unwrap();
            let saved = first.join().unwrap().unwrap();
            assert_eq!(fs::read(saved).unwrap(), PACKAGE);
        });
        assert_eq!(entries(&folder), vec![FILE_NAME.to_owned()]);
        assert!(!running.load(Ordering::Acquire), "the guard is released");
    }

    #[test]
    fn each_staged_download_has_a_name_of_its_own() {
        let folder = TestFolder::new("package-update");
        let first = StagedPackage::create(&folder, FILE_NAME).unwrap();
        let second = StagedPackage::create(&folder, FILE_NAME).unwrap();
        assert_ne!(first.path, second.path);
        drop(second);
        assert!(first.path.exists(), "dropping one leaves the other");
    }

    #[test]
    fn staged_files_an_earlier_run_left_are_removed_and_nothing_else() {
        let folder = TestFolder::new("package-update");
        for left in [
            ".ontology-atlas_2.10.0_amd64.deb.part",
            ".ontology-atlas_2.10.0_amd64.deb.311-4.part",
        ] {
            fs::write(folder.join(left), b"cut off").unwrap();
        }
        let kept = [
            ".ontology-atlas-2.10.0-1.x86_64.rpm.311-4.part",
            ".other.deb.part",
            "ontology-atlas_2.10.0_amd64.deb",
            "notes.part",
        ];
        for name in kept {
            fs::write(folder.join(name), b"the person's").unwrap();
        }
        remove_stale_staged(&folder, PackageFormat::Deb);
        let mut expected: Vec<String> = kept.iter().map(|name| (*name).to_owned()).collect();
        expected.sort();
        assert_eq!(entries(&folder), expected);
    }

    #[test]
    fn a_folder_without_hard_links_gets_a_checked_copy() {
        let folder = TestFolder::new("package-update");
        fs::write(folder.join(FILE_NAME), b"the person's own file").unwrap();
        let staged = staged_with(&folder, PACKAGE);
        let no_links = |_: &Path, _: &Path| Err(io::Error::from(io::ErrorKind::Unsupported));
        let saved = place_package(&staged, PACKAGE, FILE_NAME, no_links).unwrap();
        assert_eq!(saved, folder.join("ontology-atlas_2.11.0_amd64-1.deb"));
        assert_eq!(fs::read(&saved).unwrap(), PACKAGE);
        drop(staged);
        assert_eq!(
            entries(&folder),
            vec![
                "ontology-atlas_2.11.0_amd64-1.deb".to_owned(),
                FILE_NAME.to_owned()
            ]
        );
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            assert_eq!(
                fs::metadata(&saved).unwrap().permissions().mode() & 0o777,
                0o644
            );
        }
    }

    #[test]
    fn a_download_starts_only_at_this_projects_release_files() {
        let release = format!("{RELEASE_DOWNLOADS}v2.11.0/{FILE_NAME}");
        assert!(release_download(&release).is_ok());
        for refused in [
            format!(
                "http://github.com/wlsdks/ontology-atlas/releases/download/v2.11.0/{FILE_NAME}"
            ),
            format!(
                "https://github.com/other/ontology-atlas/releases/download/v2.11.0/{FILE_NAME}"
            ),
            format!(
                "https://github.com/wlsdks/ontology-atlas/releases/download/../../../other/{FILE_NAME}"
            ),
            format!(
                "https://user@github.com/wlsdks/ontology-atlas/releases/download/v2.11.0/{FILE_NAME}"
            ),
            format!(
                "https://github.com:8443/wlsdks/ontology-atlas/releases/download/v2.11.0/{FILE_NAME}"
            ),
            format!(
                "https://github.com.example/wlsdks/ontology-atlas/releases/download/v2.11.0/{FILE_NAME}"
            ),
            format!("https://release-assets.githubusercontent.com/{FILE_NAME}"),
            format!(
                "https://127.0.0.1/wlsdks/ontology-atlas/releases/download/v2.11.0/{FILE_NAME}"
            ),
            format!(
                "https://localhost/wlsdks/ontology-atlas/releases/download/v2.11.0/{FILE_NAME}"
            ),
        ] {
            assert!(release_download(&refused).is_err(), "{refused}");
        }
    }

    #[test]
    fn a_redirect_may_lead_only_to_a_github_file_host() {
        let from = tauri::Url::parse(&format!("{RELEASE_DOWNLOADS}v2.11.0/{FILE_NAME}")).unwrap();
        for allowed in [
            "https://release-assets.githubusercontent.com/github-production-release-asset/1/2",
            "https://objects.githubusercontent.com/github-production-release-asset-2e65be/1",
            "/wlsdks/ontology-atlas/releases/download/v2.11.0/other.deb",
        ] {
            assert!(download_hop(&from, allowed).is_ok(), "{allowed}");
        }
        for refused in [
            "http://release-assets.githubusercontent.com/asset",
            "https://release-assets.githubusercontent.com:444/asset",
            "https://evil.example/asset",
            "https://githubusercontent.com.evil.example/asset",
            "https://127.0.0.1/asset",
            "https://[::1]/asset",
            "https://localhost/asset",
            "https://169.254.169.254/latest",
            "file:///etc/passwd",
        ] {
            assert!(download_hop(&from, refused).is_err(), "{refused}");
        }
    }

    /// Arguments the command cannot use, so only the permission check and the command's own
    /// refusal answer: nothing is downloaded and nothing asks the network.
    fn invoke_updater(
        window: &tauri::WebviewWindow<tauri::test::MockRuntime>,
        command: &str,
        body: serde_json::Value,
    ) -> String {
        let answer = tauri::test::get_ipc_response(
            window,
            tauri::webview::InvokeRequest {
                cmd: format!("plugin:updater|{command}"),
                callback: tauri::ipc::CallbackFn(0),
                error: tauri::ipc::CallbackFn(1),
                url: if cfg!(windows) {
                    "http://tauri.localhost"
                } else {
                    "tauri://localhost"
                }
                .parse()
                .unwrap(),
                body: body.into(),
                headers: Default::default(),
                invoke_key: tauri::test::INVOKE_KEY.to_string(),
            },
        );
        format!("{answer:?}")
    }

    /// Through Tauri's own permission check with the app's real capability files: every build may
    /// check, and only one that replaces its own file may reach the plugin's install.
    #[test]
    fn a_deb_or_rpm_build_cannot_reach_the_plugins_install() {
        for (bundle, reaches_install) in [
            (Some(BundleType::App), true),
            (Some(BundleType::AppImage), true),
            (None, true),
            (Some(BundleType::Deb), false),
            (Some(BundleType::Rpm), false),
        ] {
            let app = tauri::test::mock_builder()
                .plugin(tauri_plugin_updater::Builder::new().build())
                .build(tauri::generate_context!(test = true))
                .unwrap();
            grant_in_place_install(app.handle(), bundle.clone()).unwrap();
            let window = tauri::WebviewWindowBuilder::new(&app, "main", Default::default())
                .build()
                .unwrap();
            let check = invoke_updater(&window, "check", serde_json::json!({ "timeout": "never" }));
            assert!(!check.contains("not allowed"), "{bundle:?}: {check}");
            let answer = invoke_updater(
                &window,
                "download_and_install",
                serde_json::json!({ "rid": 4242, "onEvent": "__CHANNEL__:7" }),
            );
            let refused = answer.contains("not allowed");
            assert!(refused || answer.contains("resource id"), "{answer}");
            assert_eq!(refused, !reaches_install, "{bundle:?}: {answer}");
        }
    }
}
