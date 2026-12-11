//! What the runtime takes from the world, each behind a trait a test replaces: the clock, the Mac's
//! memory pressure and load, the parts the analysis and memory modules build, the config homes,
//! and where a changed signal and a log line go.

use super::super::contract::{
    CommandKey, ConfigFs, Findings, FindingsInput, KeepWrite, Kind, MemoryFolder, Reason,
    SessionFile, SessionRow, SessionStartLoad, WriteError,
};
use super::super::{analysis, memory};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

pub(crate) trait Clock: Send + Sync {
    fn now_ms(&self) -> u64;
    /// Waits `ms`; a test clock moves forward instead.
    fn sleep_ms(&self, ms: u64);
}

pub(crate) struct SystemClock;

impl Clock for SystemClock {
    fn now_ms(&self) -> u64 {
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_or(0, |elapsed| elapsed.as_millis() as u64)
    }

    fn sleep_ms(&self, ms: u64) {
        std::thread::sleep(Duration::from_millis(ms));
    }
}

/// macOS's own reading of memory pressure.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Pressure {
    Normal,
    Warning,
    Critical,
}

/// The Mac's memory pressure and load, read at the moment asked.
pub(crate) trait Gauge: Send + Sync {
    /// `None` when macOS refuses the read or names a level outside its three.
    fn pressure(&self) -> Option<Pressure>;
    /// The 1- and 5-minute load averages.
    fn load_averages(&self) -> Option<(f64, f64)>;
    fn logical_cores(&self) -> u32;
}

/// The kernel reads Work status's load sample makes (`work_status/load/source.rs`): one `sysctl`
/// for pressure, one `getloadavg`, the logical core count once.
#[cfg(target_os = "macos")]
pub(crate) struct MacGauge;

#[cfg(target_os = "macos")]
impl Gauge for MacGauge {
    fn pressure(&self) -> Option<Pressure> {
        // `kern.memorystatus_vm_pressure_level` in `<sys/kern_memorystatus.h>`.
        use crate::system_calls::macos::host::sysctl_number;
        match sysctl_number::<i32>(c"kern.memorystatus_vm_pressure_level") {
            Some(1) => Some(Pressure::Normal),
            Some(2) => Some(Pressure::Warning),
            Some(4) => Some(Pressure::Critical),
            _ => None,
        }
    }

    fn load_averages(&self) -> Option<(f64, f64)> {
        crate::system_calls::macos::host::load_averages().map(|[one, five]| (one, five))
    }

    fn logical_cores(&self) -> u32 {
        use std::sync::OnceLock;
        static CORES: OnceLock<u32> = OnceLock::new();
        *CORES.get_or_init(|| {
            crate::system_calls::macos::host::sysctl_number::<i32>(c"hw.logicalcpu")
                .and_then(|count| u32::try_from(count).ok())
                .unwrap_or(1)
        })
    }
}

/// The analysis and memory functions a check and a Keep call, through the contract's signatures.
/// The three reads below the first five have no contract function yet; each answers nothing
/// until the memory module offers one.
pub(crate) trait Parts: Send + Sync {
    fn read_session(
        &self,
        fs: &dyn ConfigFs,
        file: &SessionFile,
        key: &CommandKey,
        salt: &[u8],
    ) -> Result<SessionRow, Reason>;
    fn findings(&self, input: &FindingsInput) -> Findings;
    fn discover(
        &self,
        fs: &dyn ConfigFs,
        config_home: &Path,
        repo_root: &Path,
    ) -> Result<Vec<MemoryFolder>, Reason>;
    fn keep(
        &self,
        memory_folder: &Path,
        versions: &Path,
        kind: Kind,
        locale: &str,
        managed: bool,
    ) -> Result<KeepWrite, WriteError>;
    fn undo(&self, write: &KeepWrite, versions: &Path) -> Result<(), WriteError>;
    /// Bytes Claude Code loads at session start for `repo_root` with `memory_folder`.
    fn session_start(
        &self,
        _fs: &dyn ConfigFs,
        _homes: &[PathBuf],
        _repo_root: &Path,
        _memory_folder: Option<&Path>,
    ) -> SessionStartLoad {
        SessionStartLoad::default()
    }
    /// Whether organisation-managed settings are in force, so Copy replaces Keep.
    fn managed(&self, _fs: &dyn ConfigFs, _homes: &[PathBuf]) -> bool {
        false
    }
    /// Claude Code's own `cleanupPeriodDays`, `None` when it sets none.
    fn cleanup_days(&self, _fs: &dyn ConfigFs, _homes: &[PathBuf]) -> Option<u32> {
        None
    }
}

/// The analysis and memory modules as they are.
pub(crate) struct ContractParts;

impl Parts for ContractParts {
    fn read_session(
        &self,
        fs: &dyn ConfigFs,
        file: &SessionFile,
        key: &CommandKey,
        salt: &[u8],
    ) -> Result<SessionRow, Reason> {
        analysis::read_session(fs, file, key, salt)
    }

    fn findings(&self, input: &FindingsInput) -> Findings {
        analysis::findings(input)
    }

    fn discover(
        &self,
        fs: &dyn ConfigFs,
        config_home: &Path,
        repo_root: &Path,
    ) -> Result<Vec<MemoryFolder>, Reason> {
        memory::discover(fs, config_home, repo_root)
    }

    fn keep(
        &self,
        memory_folder: &Path,
        versions: &Path,
        kind: Kind,
        locale: &str,
        managed: bool,
    ) -> Result<KeepWrite, WriteError> {
        memory::keep(memory_folder, versions, kind, locale, managed)
    }

    fn undo(&self, write: &KeepWrite, versions: &Path) -> Result<(), WriteError> {
        memory::undo(write, versions)
    }
}

type Homes = dyn Fn() -> Vec<PathBuf> + Send + Sync;
type Granted = dyn Fn(&Path) -> bool + Send + Sync;
type Signal = dyn Fn(&str) + Send + Sync;

/// Everything a check, a look and a command reach outside the store.
pub(crate) struct Env {
    /// The app's data folder; the store is `harness-improve/` in it.
    pub(crate) data: PathBuf,
    /// The config homes, asked for only when a check or a look of a noticed repository runs.
    pub(crate) homes: Arc<Homes>,
    pub(crate) fs: Arc<dyn ConfigFs>,
    pub(crate) clock: Arc<dyn Clock>,
    pub(crate) gauge: Arc<dyn Gauge>,
    pub(crate) parts: Arc<dyn Parts>,
    /// Whether a repository is still one the person granted.
    pub(crate) granted: Arc<Granted>,
    /// Receives a repository key when its state changed: a re-read signal, never a notification.
    pub(crate) changed: Arc<Signal>,
    /// Receives each log line; lines carry counts and reasons only.
    pub(crate) log: Arc<Signal>,
    /// When the app opened.
    pub(crate) opened_at_ms: u64,
    /// False off macOS, where the load gate has no reading.
    pub(crate) supported: bool,
}

/// `~/.claude`, `CLAUDE_CONFIG_DIR` when absolute, and each terminal profile's `home`, each once.
pub(crate) fn system_homes() -> Vec<PathBuf> {
    let Some(home) = std::env::var_os("HOME").map(PathBuf::from) else {
        return Vec::new();
    };
    let mut homes = vec![home.join(".claude")];
    if let Some(configured) = std::env::var_os("CLAUDE_CONFIG_DIR").map(PathBuf::from) {
        if configured.is_absolute() {
            homes.push(configured);
        }
    }
    homes.extend(crate::terminal_profiles::terminal_profile_homes(&home));
    let mut seen = std::collections::HashSet::new();
    homes.retain(|path| seen.insert(path.clone()));
    homes
}

/// Fills `bytes` from the operating system's random source.
pub(crate) fn random_bytes<const N: usize>() -> [u8; N] {
    let mut bytes = [0_u8; N];
    #[cfg(target_os = "macos")]
    if crate::system_calls::macos::fill_random(&mut bytes) {
        return bytes;
    }
    // Off macOS, or if `getentropy` refused: version 4 identifiers, drawn from the same source.
    let mut filled = 0;
    while filled < N {
        let draw = uuid::Uuid::new_v4();
        for byte in draw.as_bytes() {
            if let Some(slot) = bytes.get_mut(filled) {
                *slot = *byte;
                filled += 1;
            }
        }
    }
    bytes
}

/// Lower-case hex.
pub(crate) fn hex(bytes: &[u8]) -> String {
    use std::fmt::Write;
    bytes
        .iter()
        .fold(String::with_capacity(bytes.len() * 2), |mut text, byte| {
            let _ = write!(text, "{byte:02x}");
            text
        })
}

/// SHA-256 of `parts` in order, lower hex.
pub(crate) fn sha256_hex(parts: &[&[u8]]) -> String {
    use sha2::{Digest, Sha256};
    let mut hasher = Sha256::new();
    for part in parts {
        hasher.update(part);
    }
    hex(&hasher.finalize())
}
