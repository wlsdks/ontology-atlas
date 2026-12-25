//! Whether the hosted `latest.json` is offered to this app. A beta and the stable release promoted
//! from it share one version, so the stable manifest names its Git source tree in build metadata
//! (`2.5.0+<12 hex>`). An app built from other source of that version is offered the stable;
//! the promoted build itself is not. The tree and not the commit: release files may be built on the
//! version branch, whose merge commit holds the same tree under another id. Build metadata never
//! changes precedence: a higher version is offered and a lower one is not, whatever tree either names.
//!
//! A version the updater offers is still skipped when this Mac runs an older macOS than its
//! platform entry's `minimum_system_version`: macOS would refuse to open the installed bundle. An
//! entry without the field, as every feed before it had, sets no floor. The updater plugin drops
//! fields it does not know before the comparator sees the release, so the page asks
//! [`update_required_system_version`] with the feed's raw JSON once the updater has offered it.

use semver::Version;
use serde_json::Value;
use std::cmp::Ordering;
use std::fmt;

/// The length of the source identity in the manifest's build metadata.
const TREE_ID_LEN: usize = 12;

/// The Git tree the release workflow built this binary from; a local build has none.
const BUILD_TREE: Option<&str> = option_env!("ATLAS_BUILD_TREE");

pub(crate) fn offers_update(current: &Version, remote: &Version) -> bool {
    offers_update_for_build(current, remote, BUILD_TREE)
}

fn is_lower_hex(value: &str) -> bool {
    value
        .bytes()
        .all(|byte| matches!(byte, b'0'..=b'9' | b'a'..=b'f'))
}

/// The first twelve characters of a full lowercase tree hash, or nothing for any other value.
fn build_tree_id(build_tree: Option<&str>) -> Option<&str> {
    let tree = build_tree?;
    if tree.len() < TREE_ID_LEN || !is_lower_hex(tree) {
        return None;
    }
    tree.get(..TREE_ID_LEN)
}

fn offers_update_for_build(current: &Version, remote: &Version, build_tree: Option<&str>) -> bool {
    match remote.cmp_precedence(current) {
        Ordering::Greater => true,
        Ordering::Less => false,
        Ordering::Equal => {
            let remote_tree = remote.build.as_str();
            if remote_tree.len() != TREE_ID_LEN || !is_lower_hex(remote_tree) {
                return false;
            }
            build_tree_id(build_tree).is_some_and(|local| local != remote_tree)
        }
    }
}

/// The platform entry field that names the oldest macOS the entry's build opens on.
const MINIMUM_SYSTEM_VERSION_FIELD: &str = "minimum_system_version";

/// A macOS version as `major.minor.patch`; a part a text version leaves out is zero.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
struct SystemVersion([u64; 3]);

impl SystemVersion {
    /// One to three dot-separated whole numbers, as `tauri.conf.json` writes `minimumSystemVersion`.
    fn parse(text: &str) -> Option<Self> {
        let numbers = text
            .trim()
            .split('.')
            .map(|part| {
                let digits = !part.is_empty() && part.bytes().all(|byte| byte.is_ascii_digit());
                digits.then(|| part.parse::<u64>().ok()).flatten()
            })
            .collect::<Option<Vec<u64>>>()?;
        let mut parts = [0u64; 3];
        if numbers.len() > parts.len() {
            return None;
        }
        for (slot, number) in parts.iter_mut().zip(numbers) {
            *slot = number;
        }
        Some(Self(parts))
    }
}

/// `14`, `14.4` or `14.4.1`: the way a person names a macOS release.
impl fmt::Display for SystemVersion {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        let [major, minor, patch] = self.0;
        match (minor, patch) {
            (0, 0) => write!(formatter, "{major}"),
            (_, 0) => write!(formatter, "{major}.{minor}"),
            _ => write!(formatter, "{major}.{minor}.{patch}"),
        }
    }
}

/// The macOS version this process runs on, read from the system rather than the WebView's user
/// agent, which WebKit freezes at an old macOS number.
#[cfg(target_os = "macos")]
fn running_system_version() -> Option<SystemVersion> {
    let version = objc2_foundation::NSProcessInfo::processInfo().operatingSystemVersion();
    let part = |value: isize| u64::try_from(value).ok();
    Some(SystemVersion([
        part(version.majorVersion)?,
        part(version.minorVersion)?,
        part(version.patchVersion)?,
    ]))
}

/// Only macOS entries carry a floor, so elsewhere no entry sets one this check reads.
#[cfg(not(target_os = "macos"))]
fn running_system_version() -> Option<SystemVersion> {
    None
}

/// The platform keys the updater looks up for this build, in the order it tries them.
fn updater_platform_keys() -> [String; 2] {
    let platform = format!("darwin-{}", std::env::consts::ARCH);
    [format!("{platform}-app"), platform]
}

/// The macOS version the release's entry for this platform needs, when `running` is older than
/// it. An entry without the field, or a field that is not a version, sets no floor.
fn required_system_version(
    release: &Value,
    platform_keys: &[String],
    running: SystemVersion,
) -> Option<String> {
    let platforms = release.get("platforms")?;
    let entry = platform_keys.iter().find_map(|key| platforms.get(key))?;
    let minimum = SystemVersion::parse(entry.get(MINIMUM_SYSTEM_VERSION_FIELD)?.as_str()?)?;
    (running < minimum).then(|| minimum.to_string())
}

#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]
/// The macOS version an offered update needs when this Mac runs an older one, or `None` when the
/// update opens here. `release` is the feed's JSON exactly as the updater fetched it.
#[tauri::command]
pub(crate) fn update_required_system_version(release: Value) -> Option<String> {
    required_system_version(
        &release,
        &updater_platform_keys(),
        running_system_version()?,
    )
}

#[cfg(test)]
mod tests {
    use super::{SystemVersion, offers_update_for_build, required_system_version};
    use semver::Version;
    use serde_json::{Value, json};

    const BUILT: &str = "0123456789abcdef0123456789abcdef01234567";

    fn offered(current: &str, remote: &str, build_tree: Option<&str>) -> bool {
        offers_update_for_build(
            &Version::parse(current).unwrap(),
            &Version::parse(remote).unwrap(),
            build_tree,
        )
    }

    #[test]
    fn the_build_the_manifest_names_is_not_offered_itself() {
        assert!(!offered("2.5.0", "2.5.0+0123456789ab", Some(BUILT)));
    }

    #[test]
    fn other_source_of_the_same_version_is_offered_the_stable() {
        assert!(offered("2.5.0", "2.5.0+fedcba987654", Some(BUILT)));
    }

    #[test]
    fn a_higher_version_is_offered_whatever_tree_either_names() {
        assert!(offered("2.5.0", "2.5.1+0123456789ab", Some(BUILT)));
        assert!(offered("2.4.0", "2.5.0", Some(BUILT)));
        assert!(offered("2.4.0", "2.5.0+0123456789ab", None));
    }

    #[test]
    fn a_lower_version_is_never_offered_even_from_other_source() {
        assert!(!offered("2.5.0", "2.4.0+fedcba987654", Some(BUILT)));
        assert!(!offered("2.5.0", "2.4.0", None));
    }

    #[test]
    fn a_manifest_without_a_tree_compares_versions_alone() {
        assert!(!offered("2.5.0", "2.5.0", Some(BUILT)));
        assert!(offered("2.5.0", "2.5.1", Some(BUILT)));
        for metadata in ["build.7", "0123456789AB", "0123456789abc", "0123456789a"] {
            assert!(
                !offered("2.5.0", &format!("2.5.0+{metadata}"), Some(BUILT)),
                "{metadata}"
            );
        }
    }

    #[test]
    fn a_build_without_a_tree_compares_versions_alone() {
        assert!(!offered("2.5.0", "2.5.0+fedcba987654", None));
        assert!(!offered("2.5.0", "2.5.0+fedcba987654", Some("")));
        assert!(!offered("2.5.0", "2.5.0+fedcba987654", Some("not-a-tree")));
        assert!(offered("2.5.0", "2.6.0+fedcba987654", None));
    }

    fn feed(entry: &Value) -> Value {
        json!({
            "version": "2.6.0+0123456789ab",
            "notes": "",
            "pub_date": "2026-11-29T00:00:00Z",
            "platforms": { "darwin-aarch64": entry },
        })
    }

    fn required(release: &Value, running: &str) -> Option<String> {
        required_system_version(
            release,
            &["darwin-aarch64-app".to_owned(), "darwin-aarch64".to_owned()],
            SystemVersion::parse(running).unwrap(),
        )
    }

    const ARCHIVE_URL: &str =
        "https://github.com/wlsdks/ontology-atlas/releases/download/v2.6.0/a.app.tar.gz";
    const SIGNATURE: &str = "minisign signature line";

    #[test]
    fn a_mac_below_the_floor_skips_the_update_and_names_the_floor() {
        let release = feed(
            &json!({ "url": ARCHIVE_URL, "signature": SIGNATURE, "minimum_system_version": "14.0" }),
        );
        assert_eq!(required(&release, "13.6"), Some("14".to_owned()));
        assert_eq!(required(&release, "13.7.8"), Some("14".to_owned()));
    }

    #[test]
    fn a_mac_at_or_above_the_floor_updates() {
        let release = feed(
            &json!({ "url": ARCHIVE_URL, "signature": SIGNATURE, "minimum_system_version": "14.0" }),
        );
        assert_eq!(required(&release, "14.0"), None);
        assert_eq!(required(&release, "14"), None);
        assert_eq!(required(&release, "26.1"), None);
    }

    #[test]
    fn a_feed_without_the_field_sets_no_floor() {
        assert_eq!(
            required(
                &feed(&json!({ "url": ARCHIVE_URL, "signature": SIGNATURE })),
                "12.0"
            ),
            None
        );
        assert_eq!(
            required(
                &json!({ "version": "2.6.0", "url": ARCHIVE_URL, "signature": SIGNATURE }),
                "12.0"
            ),
            None
        );
        let unreadable = feed(
            &json!({ "url": ARCHIVE_URL, "signature": SIGNATURE, "minimum_system_version": "fourteen" }),
        );
        assert_eq!(required(&unreadable, "12.0"), None);
        for text in ["", "14..0", "14.0.0.1", "v14", "-14"] {
            assert_eq!(SystemVersion::parse(text), None, "{text}");
        }
    }

    #[test]
    fn the_floor_is_read_from_the_entry_the_updater_would_install() {
        let release = json!({
            "version": "2.6.0",
            "platforms": {
                "darwin-aarch64-app": { "url": ARCHIVE_URL, "signature": SIGNATURE, "minimum_system_version": "15.0" },
                "darwin-aarch64": { "url": ARCHIVE_URL, "signature": SIGNATURE, "minimum_system_version": "14.0" },
                "darwin-x86_64": { "url": ARCHIVE_URL, "signature": SIGNATURE, "minimum_system_version": "99.0" },
            },
        });
        assert_eq!(required(&release, "14.4"), Some("15".to_owned()));
    }

    #[test]
    fn a_minor_or_patch_floor_is_named_as_written() {
        let release = feed(
            &json!({ "url": ARCHIVE_URL, "signature": SIGNATURE, "minimum_system_version": "14.4.1" }),
        );
        assert_eq!(required(&release, "14.4"), Some("14.4.1".to_owned()));
        assert_eq!(required(&release, "14.4.1"), None);
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn the_running_macos_version_comes_from_the_system() {
        let running = super::running_system_version().unwrap();
        assert!(running >= SystemVersion([11, 0, 0]), "{running}");
    }

    #[test]
    fn the_pinned_updater_still_reads_a_feed_that_carries_the_field() {
        let release = feed(
            &json!({ "url": ARCHIVE_URL, "signature": SIGNATURE, "minimum_system_version": "14.0" }),
        );
        let parsed: tauri_plugin_updater::RemoteRelease = serde_json::from_value(release).unwrap();
        assert_eq!(
            parsed.version,
            Version::parse("2.6.0+0123456789ab").unwrap()
        );
        assert_eq!(
            parsed.download_url("darwin-aarch64").unwrap().as_str(),
            ARCHIVE_URL
        );
    }

    #[test]
    fn the_pinned_updater_finds_each_linux_installer_by_its_own_key() {
        let download = "https://github.com/wlsdks/ontology-atlas/releases/download/v2.6.0";
        let entry =
            |file: &str| json!({ "url": format!("{download}/{file}"), "signature": SIGNATURE });
        let release = json!({
            "version": "2.6.0+0123456789ab",
            "platforms": {
                "darwin-aarch64": entry("a.app.tar.gz"),
                "linux-x86_64-appimage": entry("ontology-atlas_2.6.0_amd64.AppImage"),
                "linux-x86_64-deb": entry("ontology-atlas_2.6.0_amd64.deb"),
                "linux-x86_64-rpm": entry("ontology-atlas-2.6.0-1.x86_64.rpm"),
            },
        });
        let parsed: tauri_plugin_updater::RemoteRelease = serde_json::from_value(release).unwrap();
        for (key, file) in [
            (
                "linux-x86_64-appimage",
                "ontology-atlas_2.6.0_amd64.AppImage",
            ),
            ("linux-x86_64-deb", "ontology-atlas_2.6.0_amd64.deb"),
            ("linux-x86_64-rpm", "ontology-atlas-2.6.0-1.x86_64.rpm"),
        ] {
            assert_eq!(
                parsed.download_url(key).unwrap().as_str(),
                format!("{download}/{file}")
            );
        }
        // No bare key: an installer the feed does not name finds nothing rather than another's file.
        assert!(parsed.download_url("linux-x86_64").is_err());
    }
}
