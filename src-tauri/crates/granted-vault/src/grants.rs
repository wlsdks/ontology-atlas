//! The filesystem roots the user actually granted, and the gate keeping vault-scope commands inside them.
//! A `root_path` from the WebView only proves a relative path cannot escape that argument, so a root is
//! honoured only when it equals or sits inside a native-picker choice, the app's vault container, or a
//! Rust-owned record of a prior choice; a verification launch adds its fixture folders for that launch only
//! and never persisted (`grant_launch_vault_root`). A code folder the person picks for project-source
//! inspection keeps its own record beside the vaults', restored through the same refusals.
//! The app's gate is closed from its first instruction: nothing is granted before `initialize`, which
//! every launch calls, nor after it when the app's data folder cannot be named. Only a test build opens
//! it, for a test that sets no grants of its own through `EnforcedScope`.

use std::collections::{HashMap, HashSet};
use std::ffi::OsStr;
use std::path::{Component, Path, PathBuf};
use std::sync::{Mutex, OnceLock};

use ::confined_files::{StoredError, StoredRecord};
pub(crate) use left_the_list::Took;
use narrowing::covers;
pub(crate) use narrowing::{ListedBy, ListedFolder, MapCode, TakenOff, place_of};
use record::{change_record, read_persisted, read_record};

pub(crate) mod left_the_list;
mod narrowing;
mod record;
pub(crate) mod removal;

#[derive(Default)]
pub(crate) struct Registry {
    /// Roots the user chose for vault content: picker result, app vault container,
    /// restored prior choice. Vault read/write/list/git all gate on these.
    vaults: HashSet<PathBuf>,
    /// Roots for project-source inspection only: the repository a granted vault lives
    /// in, and every code folder in `picked_sources`. Never widens what the content
    /// commands can read. A binding may name any folder inside one, so
    /// `harness_source::authorized_source_root` refuses a dot or secret folder below it.
    sources: HashSet<PathBuf>,
    /// The repository found around a vault as it was granted.
    repositories: HashMap<PathBuf, PathBuf>,
    /// Folders the person chose since launch that their record does not hold yet, for vaults and for
    /// code. One the record could not take waits here for the next save.
    unrecorded_vaults: HashSet<PathBuf>,
    unrecorded_sources: HashSet<PathBuf>,
    /// Folders the picker granted for this launch. One is recorded once the person opens it, or a
    /// folder inside it by that pick.
    picked: HashSet<PathBuf>,
    /// The app's own folder of vaults, which each launch grants and no record holds.
    container: Option<PathBuf>,
    /// Recorded vault roots a launch could not restore because they did not resolve: deleted, or
    /// on a drive not attached. Still the person's choices: one named again reads as missing, not
    /// as a folder never granted, and it stays in the record until it is taken off the list.
    missing: HashSet<PathBuf>,
    /// Where granted vault roots persist across launches; `None` in tests.
    store: Option<PathBuf>,
    /// Where picked code folders persist across launches; `None` in tests.
    source_store: Option<PathBuf>,
    /// Whether this launch has read its records, or found that it has none to read.
    is_read: bool,
    removals: left_the_list::Removals,
}

/// What the grants say of a folder.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Standing {
    /// The launch has not read its records yet, so a folder the person chose before may still be
    /// granted.
    Unread,
    Granted,
    NotGranted,
}

/// The spelling grants are kept and compared in: on Windows the plain `C:\…` where it names the
/// same folder as `\\?\C:\…` (`dunce::simplified`), so a grant matches a path in either spelling,
/// and a record written with `\\?\` before grants were kept plain still restores. A path whose
/// plain spelling would name another folder (too long, or a part such as `con` or `notes.`) keeps
/// its prefix. Elsewhere `path` itself.
pub(crate) fn comparable(path: &Path) -> &Path {
    dunce::simplified(path)
}

/// Whether `path` is one of `roots` or below one, whichever spelling each has: a path past
/// `MAX_PATH` keeps its `\\?\` in `comparable`, and its plain parent is still above it.
fn within(roots: &HashSet<PathBuf>, path: &Path) -> bool {
    roots
        .iter()
        .any(|root| ::confined_files::is_within(root, path))
}

impl Registry {
    /// The most specific granted root holding `path`, vault or source.
    fn nearest_root(&self, path: &Path) -> Option<PathBuf> {
        self.vaults
            .iter()
            .chain(self.sources.iter())
            .filter(|root| ::confined_files::is_within(root, path))
            .max_by_key(|root| root.components().count())
            .cloned()
    }

    fn is_vault_granted(&self, path: &Path) -> bool {
        within(&self.vaults, path)
    }

    fn is_source_granted(&self, path: &Path) -> bool {
        within(&self.vaults, path) || within(&self.sources, path)
    }

    fn vault_standing(&self, path: &Path) -> Standing {
        self.standing(self.is_vault_granted(path))
    }

    fn source_standing(&self, path: &Path) -> Standing {
        self.standing(self.is_source_granted(path))
    }

    const fn standing(&self, is_granted: bool) -> Standing {
        match (is_granted, self.is_read) {
            (true, _) => Standing::Granted,
            (false, true) => Standing::NotGranted,
            (false, false) => Standing::Unread,
        }
    }

    /// Opens `root` (already canonical) for this launch and, when given, the repository root the
    /// vault lives in, so a project-source inspection of that repo is allowed.
    fn admit(&mut self, root: &Path, repo_root: Option<PathBuf>) -> PathBuf {
        let root = comparable(root).to_path_buf();
        if let Some(repo) = repo_root {
            let repo = comparable(&repo).to_path_buf();
            self.removals.is_read_anew(&repo);
            self.repositories.insert(root.clone(), repo.clone());
            self.sources.insert(repo);
        }
        self.removals.opens_anew(&root);
        self.missing.remove(&root);
        self.vaults.insert(root.clone());
        root
    }

    #[cfg(any(test, feature = "test-hooks"))]
    fn grant(&mut self, root: &Path, repo_root: Option<PathBuf>) {
        let root = self.admit(root, repo_root);
        self.unrecorded_vaults.insert(root);
    }

    /// Has the next save record `picked` once `opened`, at it or inside it, is open. Only a folder of
    /// this launch's picker counts, so the page can name no other.
    fn keep_picked(&mut self, picked: &Path, opened: &Path) -> bool {
        if !::confined_files::is_within(picked, opened) || !self.picked.remove(picked) {
            return false;
        }
        self.unrecorded_vaults.insert(picked.to_path_buf());
        true
    }

    /// Grants a picked code folder (already canonical and past the picker's refusals).
    fn grant_source(&mut self, root: &Path) {
        let root = comparable(root).to_path_buf();
        self.removals.is_read_anew(&root);
        self.sources.insert(root.clone());
        self.unrecorded_sources.insert(root);
    }

    fn persist(&mut self) -> Result<(), StoredError> {
        save(self.store.as_deref(), &mut self.unrecorded_vaults)
    }

    fn persist_sources(&mut self) -> Result<(), StoredError> {
        save(self.source_store.as_deref(), &mut self.unrecorded_sources)
    }

    /// Grants what a launch restored and remembers where both records live.
    fn restore(&mut self, store: PathBuf, source_store: PathBuf, restored: Restored) {
        self.is_read = true;
        self.store = Some(store);
        self.source_store = Some(source_store);
        self.container = restored.container;
        self.missing.extend(restored.missing);
        for (root, repo) in restored.vaults {
            self.admit(&root, repo);
        }
        for root in restored.sources {
            self.sources.insert(comparable(&root).to_path_buf());
        }
    }
}

/// Moves `unrecorded` into the record at `store`, or changes neither.
fn save(store: Option<&Path>, unrecorded: &mut HashSet<PathBuf>) -> Result<(), StoredError> {
    let Some(store) = store else {
        return Ok(());
    };
    change_record(store, unrecorded, |_| {})?;
    unrecorded.clear();
    Ok(())
}

fn registry() -> &'static Mutex<Registry> {
    static REGISTRY: OnceLock<Mutex<Registry>> = OnceLock::new();
    REGISTRY.get_or_init(|| Mutex::new(Registry::default()))
}

fn lock() -> std::sync::MutexGuard<'static, Registry> {
    registry()
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
}

/// Finds the repository that holds a folder. The root names Git's, whose module asks these grants.
pub(crate) type RepositoryOf = fn(&Path) -> Option<PathBuf>;

/// Until a launch sets it, a vault is granted without the repository around it.
static REPOSITORY_OF: OnceLock<RepositoryOf> = OnceLock::new();

/// Has the tests of this process find repositories as `find` does.
#[cfg(any(test, feature = "test-hooks"))]
pub fn find_repositories_with(find: RepositoryOf) {
    let _ = REPOSITORY_OF.set(find);
}

/// The repo root a granted vault lives in, for the source allowlist. Runs a hardened
/// git command, so it stays off the registry lock.
fn repo_root_of(path: &Path) -> Option<PathBuf> {
    let Some(find) = REPOSITORY_OF.get() else {
        log::error!("a vault is granted without its repository: the lookup is not set");
        return None;
    };
    find(path)
}

/// What a launch grants again: each vault with the repository it lives in, and each
/// picked code folder.
struct Restored {
    container: Option<PathBuf>,
    vaults: Vec<(PathBuf, Option<PathBuf>)>,
    missing: Vec<PathBuf>,
    sources: Vec<PathBuf>,
}

/// Reads both records and the app's vault container. Finding a vault's repository
/// runs git, so this stays off the registry lock.
fn read_restorable(
    store: &Path,
    source_store: &Path,
    app_vault_container: Option<PathBuf>,
) -> Restored {
    let mut vaults: Vec<(PathBuf, Option<PathBuf>)> = Vec::new();
    let container = app_vault_container.and_then(|c| confined_files::real_path(&c).ok());
    if let Some(container) = &container {
        vaults.push((container.clone(), repo_root_of(container)));
    }
    let recorded = read_persisted(store);
    let missing = missing_roots(&recorded);
    vaults.extend(restorable_roots(recorded).into_iter().map(|root| {
        let repo = repo_root_of(&root);
        (root, repo)
    }));
    Restored {
        container,
        vaults,
        missing,
        sources: restorable_roots(read_persisted(source_store)),
    }
}

/// Where a launch keeps what the person chose.
pub(crate) struct GrantRecords {
    pub(crate) vaults: PathBuf,
    pub(crate) sources: PathBuf,
    /// The app's own folder of vaults, granted at each launch.
    pub(crate) app_vault_container: Option<PathBuf>,
}

/// Production startup: remember where to persist, re-grant the app's own vault container, every
/// vault and every code folder a prior launch recorded. Every launch calls it, one that cannot name
/// its data folder with no `records`: nothing is granted then, and until it runs each folder is
/// [`Standing::Unread`].
pub(crate) fn initialize(records: Option<GrantRecords>, repository_of: RepositoryOf) {
    if REPOSITORY_OF.set(repository_of).is_err() {
        log::error!("a second launch names a repository lookup: the first one stays");
    }
    let Some(records) = records else {
        with_registry(|registry| registry.is_read = true);
        return;
    };
    let restored = read_restorable(
        &records.vaults,
        &records.sources,
        records.app_vault_container,
    );
    with_registry(|registry| registry.restore(records.vaults, records.sources, restored));
}

/// The recorded roots a launch may grant again. The record is a file any process of
/// this user can write, so each root passes the picker's refusals again; a refused one
/// grants nothing and stays in the record, where each launch judges it again. Only real paths are recorded,
/// so a path that no longer resolves to itself had a part turned into a link after the
/// grant: following it would grant a folder the person never picked, so it is dropped. The two
/// are compared as grants compare (`comparable`), so a `\\?\` record still resolves to itself.
fn restorable_roots(persisted: Vec<String>) -> Vec<PathBuf> {
    persisted
        .into_iter()
        .filter_map(|raw| {
            let root = confined_files::real_path(Path::new(&raw)).ok()?;
            (comparable(&root) == comparable(Path::new(&raw))).then_some(root)
        })
        .filter(|root| root.is_dir() && super::scope::vault_root_rejection(root).is_none())
        .collect()
}

/// The recorded roots that no longer resolve (`Registry::missing`). Only an absolute path below
/// `/` with no `..` counts, so a damaged entry cannot stand for every path.
fn missing_roots(persisted: &[String]) -> Vec<PathBuf> {
    persisted
        .iter()
        .map(Path::new)
        .filter(|root| {
            root.is_absolute()
                && root.parent().is_some()
                && !root
                    .components()
                    .any(|part| matches!(part, std::path::Component::ParentDir))
                && confined_files::real_path(root).is_err()
        })
        .map(|root| comparable(root).to_path_buf())
        .collect()
}

/// Whether `path`, as spelled, is a recorded root missing at launch or below one. Reads no disk.
pub fn is_recorded_missing(path: &Path) -> bool {
    with_registry(|registry| within(&registry.missing, path))
}

/// Whether the record as it stands now grants `root`. `None` when it cannot tell: it is absent,
/// newer, damaged or unreadable, or this launch knows the folder from elsewhere.
pub(crate) fn is_on_the_list(root: &Path) -> Option<bool> {
    let store = with_registry(|registry| registry.store.clone())?;
    let Ok(StoredRecord::Own(roots)) = read_record(&store) else {
        return None;
    };
    if covers(roots.iter().map(Path::new), root) {
        return Some(true);
    }
    let is_known = with_registry(|registry| {
        registry.is_vault_granted(root) || within(&registry.missing, root)
    });
    (!is_known).then_some(false)
}

/// Whether the record tells what is on the list, an absent one that nothing is: not one that is newer,
/// damaged or unreadable.
pub(crate) fn is_list_readable() -> bool {
    with_registry(|registry| registry.store.clone()).is_some_and(|store| {
        matches!(
            read_record(&store),
            Ok(StoredRecord::Own(_) | StoredRecord::Absent)
        )
    })
}

/// A grant the record does not hold lasts until Atlas quits, unless a later save takes it.
fn log_not_saved(folders: &str, saved: Result<(), StoredError>) {
    if let Err(why) = saved {
        log::error!("the {folders} folder just granted is granted until Atlas quits: {why}");
    }
}

/// What follows a refusal's code when the grants were written by a newer Atlas: the person chose the
/// folder before, and this build cannot read that. `NEWER_GRANTS` in
/// `src/shared/lib/vault-folder/newer-grants.ts` reads it.
const NEWER_GRANTS: &str = "granted-by-newer-atlas";

/// `refusal`, with [`NEWER_GRANTS`] as its detail when the record that would have granted the
/// folder is a newer Atlas's.
pub fn explain_refusal(refusal: String) -> String {
    let store = with_registry(|registry| match refusal.as_str() {
        "vault-root-not-granted" => registry.store.clone(),
        "source-root-not-granted" => registry.source_store.clone(),
        _ => None,
    });
    match store.as_deref().map(read_record) {
        Some(Ok(StoredRecord::Newer)) => format!("{refusal}: {NEWER_GRANTS}"),
        _ => refusal,
    }
}

/// Why a read of a code folder got no folder.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SourceRefusal {
    /// One choice away.
    Ungranted,
    /// A newer Atlas wrote the list, so a choice holds only until Atlas quits.
    UngrantedNewer,
    Unreadable,
}

impl SourceRefusal {
    /// What `refusal` of `canonical_source_root` means.
    pub fn of(refusal: String) -> Self {
        if refusal != "source-root-not-granted" {
            Self::Unreadable
        } else if explain_refusal(refusal).ends_with(NEWER_GRANTS) {
            Self::UngrantedNewer
        } else {
            Self::Ungranted
        }
    }

    pub const fn status(self) -> &'static str {
        match self {
            Self::Unreadable => "unreadable",
            Self::UngrantedNewer => "ungranted-newer",
            Self::Ungranted => "ungranted",
        }
    }
}

/// Grants a folder the person picked, past the picker's refusals, until Atlas quits.
pub(crate) fn grant_picked_root(root: &Path) {
    let Ok(canonical) = confined_files::real_path(root) else {
        return;
    };
    let repo = repo_root_of(&canonical);
    with_registry(|registry| {
        let root = registry.admit(&canonical, repo);
        registry.picked.insert(root);
    });
}

/// Grants projects the person chose in a folder they picked until Atlas quits, and nothing around them,
/// not the repository either: what was left out may stand there. `projects` are real places past the
/// picker's refusals. They are not recorded here, since the choice itself is kept
/// (`folder_projects::Desk`), and each launch grants what it holds then.
pub(crate) fn grant_chosen_projects(projects: &[PathBuf]) {
    with_registry(|registry| {
        for project in projects {
            registry.admit(project, None);
        }
    });
}

/// Records a chosen project that has a row of its own, as the choice that granted it goes.
pub(super) fn keep_chosen_project(project: &Path) {
    with_registry(|registry| {
        let root = registry.admit(project, None);
        registry.unrecorded_vaults.insert(root);
        log_not_saved("vault", registry.persist());
    });
}

/// The person picked `picked` and opened `opened` by it: records the pick, so the next launch restores
/// it, and answers its real place. `None` when no pick of this launch waited for that.
pub(crate) fn keep_picked_root(picked: &Path, opened: &Path) -> Option<PathBuf> {
    let picked = comparable(&confined_files::real_path(picked).ok()?).to_path_buf();
    with_registry(|registry| {
        if !registry.keep_picked(&picked, opened) {
            return None;
        }
        log_not_saved("vault", registry.persist());
        Some(picked)
    })
}

/// Grants the app's own folder of vaults, made since the launch looked for it.
pub(crate) fn grant_app_container(container: &Path) {
    let Ok(canonical) = confined_files::real_path(container) else {
        return;
    };
    let repo = repo_root_of(&canonical);
    let canonical = comparable(&canonical).to_path_buf();
    with_registry(|registry| {
        // Not as if the person opened every folder in it again.
        registry
            .sources
            .extend(repo.map(|repo| comparable(&repo).to_path_buf()));
        registry.missing.remove(&canonical);
        registry.vaults.insert(canonical.clone());
        registry.container = Some(canonical);
    });
}

/// A folder made, or opened by its name, in the app's own folder of vaults, on the person's press.
pub(crate) fn opens_in_app_container(container: &Path, folder: &Path) {
    // The disk may spell it in other letters than the person did.
    let [container, folder] = [container, folder].map(place_of);
    let [container, folder] = [&container, &folder].map(|place| comparable(place));
    with_registry(|registry| {
        if registry.container.as_deref() == Some(container) && folder != container {
            registry.removals.opens_anew(folder);
        }
    });
}

#[cfg(test)]
pub(crate) fn grant_vault_root(root: &Path) {
    grant_picked_root(root);
    keep_picked_root(root, &confined_files::real_path(root).unwrap());
}

/// Grants a code folder the person picked (`location`, which applies the picker's refusals first) and
/// persists it so the next launch restores it.
pub fn grant_source_root(root: &Path) {
    let Ok(canonical) = confined_files::real_path(root) else {
        return;
    };
    with_registry(|registry| {
        registry.grant_source(&canonical);
        log_not_saved("code", registry.persist_sources());
    });
}

/// Grants the folder of a project Atlas just made on the person's press, as if they had picked it.
pub fn grant_made_project(folder: &Path) {
    grant_source_root(folder);
}

/// Grants, for this launch only, a folder a verification run names in its launch
/// environment. The picker's refusals of named positions (home, a filesystem root,
/// system folders, app bundles) apply to the canonical path, so a symlink or `..` to
/// one is refused too. Returns the canonical root, or why it was refused.
pub fn grant_launch_vault_root(root: &Path) -> Result<PathBuf, String> {
    let canonical = confined_files::real_path(root).map_err(|error| error.to_string())?;
    if !canonical.is_dir() {
        return Err("vault root must be a directory".into());
    }
    if let Some(reason) = super::scope::vault_root_rejection(&canonical) {
        return Err(format!("vault-root-rejected:{reason}"));
    }
    let repo = repo_root_of(&canonical);
    with_registry(|registry| registry.admit(&canonical, repo));
    Ok(canonical)
}

/// Gate for vault content, git and archive commands.
pub fn is_vault_granted(path: &Path) -> bool {
    vault_standing(path) == Standing::Granted
}

pub(crate) fn vault_standing(path: &Path) -> Standing {
    standing(|registry| registry.vault_standing(path))
}

/// Whether `path` (canonical) is a granted vault root or a folder above one. A drop of such a
/// folder would copy the open folder into its own `sources/`.
pub fn holds_a_vault_root(path: &Path) -> bool {
    let holds = |reg: &Registry| {
        reg.vaults
            .iter()
            .any(|root| ::confined_files::is_within(path, root))
    };
    if let Some(answer) = thread_override(holds) {
        return answer;
    }
    holds(&lock())
}

/// Whether a granted folder is on a share of `host`, which Windows names in letters of either case.
pub(crate) fn holds_a_folder_on(host: &OsStr) -> bool {
    use std::path::Prefix;
    let is_on = |root: &PathBuf| match root.components().next() {
        Some(Component::Prefix(prefix)) => match prefix.kind() {
            Prefix::UNC(named, _) | Prefix::VerbatimUNC(named, _) => {
                named.eq_ignore_ascii_case(host)
            }
            _ => false,
        },
        _ => false,
    };
    let holds = |reg: &Registry| reg.vaults.iter().chain(&reg.sources).any(is_on);
    thread_override(holds).unwrap_or_else(|| holds(&lock()))
}

/// Gate for project-source inspection, which may target the repo a granted vault
/// lives in.
pub fn is_source_granted(path: &Path) -> bool {
    source_standing(path) == Standing::Granted
}

pub(crate) fn source_standing(path: &Path) -> Standing {
    standing(|registry| registry.source_standing(path))
}

/// Whether a folder nobody granted counts as granted when a test sets no grants of its own: only in a
/// build for tests. The app refuses to build for release while it does, and to start.
pub const GRANTS_STAND_IN: bool = cfg!(any(test, feature = "test-hooks"));

fn standing(ask: impl Fn(&Registry) -> Standing) -> Standing {
    standing_in(GRANTS_STAND_IN, ask)
}

fn standing_in(is_a_build_for_tests: bool, ask: impl Fn(&Registry) -> Standing) -> Standing {
    match thread_override(&ask) {
        Some(told) => told,
        None if is_a_build_for_tests => Standing::Granted,
        None => ask(&lock()),
    }
}

/// The most specific granted root holding `path` (canonical); none before `initialize`
/// grants anything.
pub(crate) fn nearest_granted_root(path: &Path) -> Option<PathBuf> {
    let nearest = |registry: &Registry| registry.nearest_root(path);
    thread_override(nearest).unwrap_or_else(|| nearest(&lock()))
}

/// Every folder the person chose, once: first those granted for documents, which the window can open,
/// an outer one before those in it; then those for code alone, the repositories of the first among
/// them. The app's own folder of vaults is none of them, but each vault made in it is.
pub fn chosen_folders() -> Vec<PathBuf> {
    let (documents, code, container) = with_registry(|registry| {
        let (documents, code) = (registry.vaults.clone(), registry.sources.clone());
        (documents, code, registry.container.clone())
    });
    let mut chosen: Vec<PathBuf> = documents.into_iter().collect();
    let made = container.as_ref();
    let made = made.and_then(|container| std::fs::read_dir(container).ok());
    for entry in made.into_iter().flatten().flatten() {
        let is_folder = entry.file_type().is_ok_and(|kind| kind.is_dir());
        let is_hidden = entry.file_name().as_encoded_bytes().starts_with(b".");
        if is_folder && !is_hidden && !chosen.contains(&entry.path()) {
            chosen.push(entry.path());
        }
    }
    chosen.sort();
    let of_code = code.into_iter().filter(|root| !chosen.contains(root));
    let mut of_code: Vec<PathBuf> = of_code.collect();
    of_code.sort();
    chosen.append(&mut of_code);
    chosen.retain(|root| container.as_ref() != Some(root));
    chosen
}

thread_local! {
    /// The grants a test set for its thread. Nothing in a build a person runs can: what sets them is
    /// not compiled there.
    static THREAD_REGISTRY: std::cell::RefCell<Option<Registry>> =
        const { std::cell::RefCell::new(None) };
}

fn thread_override<T>(check: impl Fn(&Registry) -> T) -> Option<T> {
    THREAD_REGISTRY.with(|slot| slot.borrow().as_ref().map(check))
}

/// Changes this thread's test registry when a test set one, else the app's.
fn with_registry<T>(change: impl FnOnce(&mut Registry) -> T) -> T {
    let change = match THREAD_REGISTRY.with(|slot| match slot.borrow_mut().as_mut() {
        Some(registry) => Ok(change(registry)),
        None => Err(change),
    }) {
        Ok(changed) => return changed,
        Err(change) => change,
    };
    change(&mut lock())
}

#[cfg(any(test, feature = "test-hooks"))]
pub struct EnforcedScope;

#[cfg(any(test, feature = "test-hooks"))]
impl EnforcedScope {
    /// As a launch is before it has read its records.
    #[cfg(test)]
    pub(crate) fn before_the_records_are_read() -> Self {
        THREAD_REGISTRY.with(|slot| *slot.borrow_mut() = Some(Registry::default()));
        Self
    }

    pub fn granting(vaults: &[PathBuf]) -> Self {
        let mut reg = Registry {
            is_read: true,
            ..Registry::default()
        };
        for vault in vaults {
            reg.grant(&vault.clone(), None);
        }
        THREAD_REGISTRY.with(|slot| *slot.borrow_mut() = Some(reg));
        Self
    }
}

#[cfg(any(test, feature = "test-hooks"))]
impl EnforcedScope {
    /// As the app holds them once `vault` is open and the person picked `code`: content grants for
    /// the vault alone, source grants for the repository around it and for the picked folders.
    pub fn as_the_app(vault: &Path, code: &[&Path]) -> Self {
        let real = |folder: &Path| confined_files::real_path(folder).expect("the folder of a test");
        let mut reg = Registry {
            is_read: true,
            ..Registry::default()
        };
        let vault = real(vault);
        reg.grant(&vault, repo_root_of(&vault));
        for folder in code {
            reg.grant_source(&real(folder));
        }
        THREAD_REGISTRY.with(|slot| *slot.borrow_mut() = Some(reg));
        Self
    }

    /// As a launch restores from `store`: the recorded roots still there granted, the missing
    /// ones remembered.
    pub fn restoring(store: &Path, source_store: &Path) -> Self {
        let mut reg = Registry::default();
        let restored = read_restorable(store, source_store, None);
        reg.restore(store.to_path_buf(), source_store.to_path_buf(), restored);
        THREAD_REGISTRY.with(|slot| *slot.borrow_mut() = Some(reg));
        Self
    }

    /// As a launch restores `vaults` beside a newer Atlas's list of code folders, both in `records`.
    pub fn beside_newer_sources(records: &Path, vaults: &[&Path]) -> Self {
        let store = records.join("granted-vault-roots.json");
        let source_store = records.join("granted-source-roots.json");
        let listed = serde_json::to_vec(vaults).expect("a list of paths");
        std::fs::write(&store, listed).expect("the record of vaults");
        std::fs::write(
            &source_store,
            include_bytes!(
                "../../../tests/fixtures/format-plus-one/grants/granted-source-roots.json"
            ),
        )
        .expect("the record of code folders");
        Self::restoring(&store, &source_store)
    }
}

#[cfg(any(test, feature = "test-hooks"))]
impl Drop for EnforcedScope {
    fn drop(&mut self) {
        THREAD_REGISTRY.with(|slot| *slot.borrow_mut() = None);
    }
}

#[cfg(test)]
mod newer_record_tests;

#[cfg(test)]
mod tests {
    use super::*;

    /// Spelled as grants keep a folder: plain on Windows where that names the same place.
    fn tmp(label: &str) -> crate::test_folder::TestFolder {
        crate::test_folder::TestFolder::plain(&format!("grant-{label}"))
    }

    #[test]
    fn a_granted_root_admits_itself_and_descendants_but_nothing_else() {
        let base = tmp("scope");
        let vault = base.join("vault");
        std::fs::create_dir_all(vault.join("nested")).unwrap();
        let mut reg = Registry::default();
        reg.grant(&vault, None);

        assert!(reg.is_vault_granted(&vault), "the granted root itself");
        assert!(reg.is_vault_granted(&vault.join("nested")), "a descendant");
        assert!(
            !reg.is_vault_granted(&base),
            "the parent of a granted root is not granted"
        );
        // The kind of secret path outside every granted root the exploit reached
        // (a fixed absolute path, so the test does not depend on $HOME/%USERPROFILE%).
        let secret = tmp("outside").join(".ssh/id_rsa");
        assert!(
            !reg.is_vault_granted(secret.parent().unwrap()),
            "an outside dir is not granted"
        );
        assert!(
            !reg.is_vault_granted(&secret),
            "a secret outside every granted root stays refused"
        );
    }

    /// What a build a person runs answers, whatever the build of these tests stands in for.
    #[test]
    fn without_the_stand_in_a_folder_nobody_granted_is_refused() {
        let folder = tmp("nobody");
        assert!(is_vault_granted(&folder), "a test that sets no grants");
        for ask in [Registry::vault_standing, Registry::source_standing] {
            let standing = standing_in(false, |registry| ask(registry, &folder));
            assert_ne!(standing, Standing::Granted, "[R-VAL-5]");
        }
        let _scope = EnforcedScope::granting(std::slice::from_ref(&*folder));
        for ask in [Registry::vault_standing, Registry::source_standing] {
            let standing = standing_in(false, |registry| ask(registry, &folder));
            assert_eq!(standing, Standing::Granted, "one granted on this thread");
        }
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn the_chosen_folders_are_those_the_window_opens_and_then_those_of_code() {
        let base = tmp("chosen");
        let (repository, code) = (base.join("shop"), base.join("code"));
        let (documents, own) = (repository.join("docs"), base.join("own"));
        let (made, hidden) = (own.join("made"), own.join(".hidden"));
        for folder in [&documents, &code, &made, &hidden] {
            std::fs::create_dir_all(folder).unwrap();
        }
        let _scope = EnforcedScope::before_the_records_are_read();
        with_registry(|registry| {
            registry.grant(&documents.join("specs"), None);
            registry.grant(&documents, Some(repository.clone()));
            registry.grant_source(&code);
            registry.container = Some(registry.admit(&own, None));
        });
        let inner = documents.join("specs");
        let opened = [made, documents, inner];
        assert_eq!(
            chosen_folders(),
            [&opened[..], &[code, repository]].concat()
        );
    }

    #[test]
    fn a_source_root_never_widens_the_content_gate() {
        let base = tmp("source");
        let vault = base.join("repo/atlas");
        let repo = base.join("repo");
        std::fs::create_dir_all(&vault).unwrap();
        let mut reg = Registry::default();
        reg.grant(&vault, Some(repo.clone()));

        assert!(
            reg.is_source_granted(&repo),
            "the vault's repo is a source root"
        );
        assert!(
            !reg.is_vault_granted(&repo),
            "but the repo is not a content root, so reads stay scoped to the vault"
        );
    }

    #[test]
    fn persist_and_reload_round_trip_the_granted_roots() {
        let base = tmp("persist");
        let store = base.join("granted-vault-roots.json");
        let vault = base.join("vault");
        std::fs::create_dir_all(&vault).unwrap();
        let mut reg = Registry {
            store: Some(store.clone()),
            ..Registry::default()
        };
        reg.grant(
            &confined_files::verbatim::canonicalize(&vault).unwrap(),
            None,
        );
        reg.persist().unwrap();

        let reloaded = read_persisted(&store);
        assert_eq!(reloaded.len(), 1, "one root persisted");
        assert!(
            reloaded[0].ends_with("vault"),
            "the canonical vault path is what a later launch re-grants"
        );
    }

    /// A record cut short is set aside, not read as an empty list the next save writes over.
    #[test]
    fn a_damaged_record_is_set_aside_and_kept() {
        let base = tmp("damaged");
        let store = base.join("granted-vault-roots.json");
        let truncated = "[\n  \"/Users/me/notes\",\n  \"/Users/me/wo";
        std::fs::write(&store, truncated).unwrap();

        assert!(read_persisted(&store).is_empty());
        let chosen = HashSet::from([base.to_path_buf()]);
        change_record(&store, &chosen, |_| {}).unwrap();
        assert_eq!(read_persisted(&store).len(), 1);
        let aside: Vec<PathBuf> = std::fs::read_dir(&base)
            .unwrap()
            .map(|entry| entry.unwrap().path())
            .filter(|path| {
                path.file_name()
                    .unwrap()
                    .to_string_lossy()
                    .starts_with("granted-vault-roots.json.damaged-")
            })
            .collect();
        assert_eq!(aside.len(), 1, "{aside:?}");
        assert_eq!(std::fs::read_to_string(&aside[0]).unwrap(), truncated);
    }

    /// The record is replaced by a rename, never truncated in place: a hard link to the old record
    /// keeps the old list, where an in-place write would change both.
    #[cfg(unix)]
    #[test]
    fn persist_replaces_the_record_without_truncating_it() {
        let base = tmp("persist-atomic");
        let store = base.join("granted-vault-roots.json");
        let earlier = base.join("earlier.json");
        let vault = base.join("vault");
        std::fs::create_dir_all(&vault).unwrap();
        std::fs::write(&store, "[]").unwrap();
        std::fs::hard_link(&store, &earlier).unwrap();
        let mut reg = Registry {
            store: Some(store.clone()),
            ..Registry::default()
        };
        reg.grant(
            &confined_files::verbatim::canonicalize(&vault).unwrap(),
            None,
        );
        reg.persist().unwrap();

        assert_eq!(read_persisted(&store).len(), 1);
        assert_eq!(std::fs::read_to_string(&earlier).unwrap(), "[]");
        let names: Vec<String> = std::fs::read_dir(&base)
            .unwrap()
            .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
            .filter(|name| name.contains("oatlas-tmp"))
            .collect();
        assert!(names.is_empty(), "{names:?}");
    }

    #[test]
    fn a_launch_grant_admits_its_root_but_never_reaches_the_persisted_list() {
        let base = tmp("launch");
        let store = base.join("granted-vault-roots.json");
        let chosen = base.join("chosen");
        let fixture = base.join("fixture");
        std::fs::create_dir_all(&chosen).unwrap();
        std::fs::create_dir_all(&fixture).unwrap();
        let mut reg = Registry {
            store: Some(store.clone()),
            ..Registry::default()
        };
        reg.grant(&chosen.clone(), None);
        reg.admit(&fixture.clone(), None);
        // A verify list may name one folder twice, or by two spellings of one path.
        reg.admit(&fixture.clone(), None);
        assert!(
            reg.is_vault_granted(&fixture),
            "the fixture opens this launch"
        );

        reg.persist().unwrap();
        let chosen_only = vec![chosen.to_string_lossy().to_string()];
        assert_eq!(
            read_persisted(&store),
            chosen_only,
            "the fixture is not kept"
        );

        reg.admit(&chosen, None);
        reg.persist().unwrap();
        assert_eq!(
            read_persisted(&store),
            chosen_only,
            "a run naming a folder the person chose does not drop it"
        );

        reg.grant(&fixture, None);
        reg.persist().unwrap();
        assert_eq!(
            read_persisted(&store).len(),
            2,
            "a later genuine choice of the fixture is kept"
        );
    }

    /// A record written before grants were kept plain holds `\\?\C:\…`; it restores, and the
    /// folder is granted in either spelling.
    #[cfg(windows)]
    #[test]
    fn a_verbatim_record_restores_and_grants_both_spellings() {
        let base = tmp("verbatim");
        let kept = base.join("notes");
        std::fs::create_dir_all(&kept).unwrap();
        let verbatim = confined_files::verbatim::canonicalize(&kept).unwrap();
        assert!(verbatim.to_string_lossy().starts_with(r"\\?\"));

        let restored = restorable_roots(vec![verbatim.to_string_lossy().into_owned()]);
        assert_eq!(restored, vec![kept.clone()], "the old record restores");

        let mut reg = Registry::default();
        reg.grant(&verbatim, None);
        assert!(reg.is_vault_granted(&kept.join("x")), "the plain spelling");
        assert!(
            reg.is_vault_granted(&verbatim.join("x")),
            "the long spelling"
        );
        assert_eq!(reg.nearest_root(&verbatim.join("x")), Some(kept));
    }

    /// Past `MAX_PATH` `comparable` keeps the `\\?\`, so a long vault is kept in the long spelling
    /// while its parent may arrive plain; both still compare as one place.
    #[cfg(windows)]
    #[test]
    fn a_long_vault_and_its_plain_parent_compare_as_one_place() {
        let parent = PathBuf::from(r"C:\vaults");
        let long_root = PathBuf::from(format!(r"\\?\C:\vaults\{}\notes", "a".repeat(300)));
        assert_eq!(
            comparable(&long_root),
            long_root.as_path(),
            "the long spelling stays"
        );
        let plain_child = PathBuf::from(format!(r"C:\vaults\{}\notes\x", "a".repeat(300)));

        let mut reg = Registry::default();
        reg.grant(&long_root, None);
        assert!(reg.is_vault_granted(&plain_child), "a plain path below it");
        assert_eq!(reg.nearest_root(&plain_child), Some(long_root.clone()));
        assert!(!reg.is_vault_granted(&parent), "its parent is not granted");

        let _scope = EnforcedScope::granting(&[long_root]);
        assert!(
            holds_a_vault_root(&parent),
            "a drop of the plain parent of a long vault is refused"
        );
    }

    #[test]
    fn a_recorded_root_the_picker_would_refuse_is_not_granted_again() {
        let base = tmp("restore");
        let kept = base.join("notes");
        std::fs::create_dir_all(&kept).unwrap();
        let home = std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).unwrap();
        let file = base.join("not-a-folder.md");
        std::fs::write(&file, "x").unwrap();
        let persisted = vec![
            kept.to_string_lossy().to_string(),
            home.to_string_lossy().to_string(),
            "/".to_string(),
            file.to_string_lossy().to_string(),
            base.join("gone").to_string_lossy().to_string(),
        ];
        assert_eq!(restorable_roots(persisted), vec![kept]);
    }

    fn restored_from(store: &Path, source_store: &Path) -> Registry {
        let mut reg = Registry::default();
        let restored = read_restorable(store, source_store, None);
        reg.restore(store.to_path_buf(), source_store.to_path_buf(), restored);
        reg
    }

    #[test]
    fn a_picked_source_root_survives_a_relaunch() {
        let base = tmp("source-relaunch");
        let store = base.join("granted-vault-roots.json");
        let source_store = base.join("granted-source-roots.json");
        let code = base.join("code");
        std::fs::create_dir_all(code.join("src")).unwrap();
        let mut before = Registry {
            store: Some(store.clone()),
            source_store: Some(source_store.clone()),
            ..Registry::default()
        };
        before.grant_source(&code);
        before.persist_sources().unwrap();

        let after = restored_from(&store, &source_store);
        assert!(
            after.is_source_granted(&code),
            "the picked folder opens again"
        );
        assert!(
            after.is_source_granted(&code.join("src")),
            "and what it holds"
        );
        assert!(
            !after.is_source_granted(&base),
            "but not the folder above it"
        );
        assert!(
            !after.is_vault_granted(&code),
            "a code folder never becomes a content root"
        );
    }

    #[test]
    fn a_recorded_source_root_that_is_now_rejected_grants_nothing_and_stays_recorded() {
        let base = tmp("source-rejected");
        let store = base.join("granted-vault-roots.json");
        let source_store = base.join("granted-source-roots.json");
        let kept = base.join("code");
        std::fs::create_dir_all(&kept).unwrap();
        let home = std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).unwrap();
        let home = confined_files::verbatim::canonicalize(home).unwrap();
        let gone = base.join("gone");
        let recorded = vec![
            kept.to_string_lossy().to_string(),
            home.to_string_lossy().to_string(),
            "/".to_string(),
            gone.to_string_lossy().to_string(),
        ];
        std::fs::write(&source_store, serde_json::to_vec(&recorded).unwrap()).unwrap();

        let mut reg = restored_from(&store, &source_store);
        assert!(reg.is_source_granted(&kept));
        assert!(!reg.is_source_granted(&home), "the home folder is refused");
        assert!(
            !reg.is_source_granted(Path::new("/etc")),
            "a filesystem root"
        );

        reg.persist_sources().unwrap();
        let mut unchanged = recorded;
        unchanged.sort();
        assert_eq!(
            read_persisted(&source_store),
            unchanged,
            "a root that grants nothing now stays for a launch that can judge it"
        );
    }

    #[cfg(unix)]
    #[test]
    fn a_recorded_source_root_turned_into_a_link_is_not_followed() {
        let base = tmp("source-link-swap");
        let store = base.join("granted-vault-roots.json");
        let source_store = base.join("granted-source-roots.json");
        let picked = base.join("repo").join("pkg");
        std::fs::create_dir_all(&picked).unwrap();
        let elsewhere = base.join("private-notes");
        std::fs::create_dir_all(&elsewhere).unwrap();
        let recorded = vec![picked.to_string_lossy().to_string()];
        std::fs::write(&source_store, serde_json::to_vec(&recorded).unwrap()).unwrap();
        std::fs::remove_dir(&picked).unwrap();
        std::os::unix::fs::symlink(&elsewhere, &picked).unwrap();

        let reg = restored_from(&store, &source_store);
        assert!(
            !reg.is_source_granted(&elsewhere),
            "a link made after the pick must not grant its target"
        );
        assert!(!reg.is_source_granted(&picked));
    }

    /// A recorded folder missing at launch (deleted, or its drive not attached) still reads as
    /// missing and stays in the record until it is taken off the list; a path never recorded reads
    /// only as not granted.
    #[test]
    fn a_recorded_folder_missing_at_launch_reads_as_missing() {
        use crate::scope::canonical_root;
        let base = tmp("missing-at-launch");
        let store = base.join("granted-vault-roots.json");
        let source_store = base.join("granted-source-roots.json");
        let gone = base.join("gone");
        let recorded = vec![gone.to_string_lossy().to_string()];
        std::fs::write(&store, serde_json::to_vec(&recorded).unwrap()).unwrap();
        let _scope = EnforcedScope::restoring(&store, &source_store);

        let not_found = confined_files::verbatim::canonicalize(&gone)
            .unwrap_err()
            .to_string();
        assert_eq!(
            canonical_root(&gone.to_string_lossy()).unwrap_err(),
            not_found
        );
        for never in [base.join("never"), gone.join("..").join("never")] {
            assert_eq!(
                canonical_root(&never.to_string_lossy()).unwrap_err(),
                "vault-root-not-granted"
            );
        }

        with_registry(Registry::persist).unwrap();
        assert_eq!(read_persisted(&store), recorded);
        let gone_folder = ListedFolder {
            place: gone.clone(),
            code: MapCode::Known(Vec::new()),
            by: ListedBy::Row,
        };
        let off = TakenOff {
            removed: &[gone_folder],
            staying: &[],
        };
        assert!(removal::forget(&off).unwrap().is_known);
        assert!(read_persisted(&store).is_empty());
        assert!(!is_recorded_missing(&gone));
    }

    #[test]
    fn an_oversized_grant_record_restores_nothing() {
        let base = tmp("source-oversized");
        let store = base.join("granted-vault-roots.json");
        let source_store = base.join("granted-source-roots.json");
        let kept = base.join("code");
        std::fs::create_dir_all(&kept).unwrap();
        let mut recorded = vec![kept.to_string_lossy().to_string()];
        recorded.extend((0..20_000).map(|i| format!("/nowhere/{i:0>60}")));
        std::fs::write(&source_store, serde_json::to_vec(&recorded).unwrap()).unwrap();

        let reg = restored_from(&store, &source_store);
        assert!(!reg.is_source_granted(&kept));
    }

    #[test]
    fn a_vault_grant_or_its_repository_never_enters_the_code_folder_record() {
        let base = tmp("source-record-scope");
        let store = base.join("granted-vault-roots.json");
        let source_store = base.join("granted-source-roots.json");
        let repo = base.join("repo");
        let vault = repo.join("atlas");
        let fixture = base.join("fixture");
        std::fs::create_dir_all(&vault).unwrap();
        std::fs::create_dir_all(&fixture).unwrap();
        let mut reg = Registry {
            store: Some(store.clone()),
            source_store: Some(source_store.clone()),
            ..Registry::default()
        };
        reg.grant(&vault, Some(repo));
        reg.admit(&fixture, Some(base.clone()));
        reg.persist().unwrap();
        reg.persist_sources().unwrap();

        assert!(read_persisted(&source_store).is_empty());
        let after = restored_from(&store, &source_store);
        assert!(!after.is_source_granted(&base), "a launch-only repository");
    }

    #[test]
    fn a_launch_grant_refuses_the_home_folder_like_the_picker() {
        let _scope = EnforcedScope::granting(&[]);
        let home = std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" })
            .map(PathBuf::from)
            .unwrap();
        let refusal = grant_launch_vault_root(&home).unwrap_err();
        assert!(refusal.contains("home-directory"), "{refusal}");
        assert!(!is_vault_granted(
            &confined_files::verbatim::canonicalize(&home).unwrap()
        ));
    }

    #[cfg(unix)]
    #[test]
    fn a_launch_grant_judges_a_link_to_the_home_folder_where_it_leads() {
        let _scope = EnforcedScope::granting(&[]);
        let home = PathBuf::from(std::env::var_os("HOME").unwrap());
        let base = tmp("launch-link");
        let link = base.join("looks-like-a-fixture");
        std::os::unix::fs::symlink(&home, &link).unwrap();
        let refusal = grant_launch_vault_root(&link).unwrap_err();
        assert!(refusal.contains("home-directory"), "{refusal}");
        assert!(!is_vault_granted(
            &confined_files::verbatim::canonicalize(&home).unwrap()
        ));
    }
}
