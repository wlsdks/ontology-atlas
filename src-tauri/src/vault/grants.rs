//! The filesystem roots the user actually granted, and the gate keeping vault-scope commands inside them.
//! A `root_path` from the WebView only proves a relative path cannot escape that argument, so a root is
//! honoured only when it equals or sits inside a native-picker choice, the app's vault container, or a
//! Rust-owned record of a prior choice; a verification launch adds its fixture folders for that launch only
//! and never persisted (`grant_launch_vault_root`). A code folder the person picks for project-source
//! inspection keeps its own record beside the vaults', restored through the same refusals.
//! Enforcement starts at `initialize`; before it (unit tests) the gate is permissive, and a test enforces
//! on its own thread through `EnforcedScope`.

use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, OnceLock};

/// True once production startup has seeded the registry; keeps test-built commands
/// that never call `initialize` working while production enforces.
static ENFORCING: AtomicBool = AtomicBool::new(false);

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
    /// The code folders the person picked, the subset of `sources` `persist_sources`
    /// records; a vault's repository is found again from the vault at each launch.
    picked_sources: HashSet<PathBuf>,
    /// The subset of `vaults` granted for this launch only. `persist` leaves them out,
    /// so a verification run leaves the person's grant list as it found it.
    launch_only: HashSet<PathBuf>,
    /// Recorded vault roots a launch could not restore because they did not resolve: deleted, or
    /// on a drive not attached. Still the person's choices: one named again reads as missing, not
    /// as a folder never granted, and it stays in the record until it is taken off the list.
    missing: HashSet<PathBuf>,
    /// Where granted vault roots persist across launches; `None` in tests.
    store: Option<PathBuf>,
    /// Where picked code folders persist across launches; `None` in tests.
    source_store: Option<PathBuf>,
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

    /// Adds `root` (already canonical) and, when given, the repository root the vault
    /// lives in so a project-source inspection of that repo is allowed.
    fn grant(&mut self, root: PathBuf, repo_root: Option<PathBuf>) {
        let root = comparable(&root).to_path_buf();
        if let Some(repo) = repo_root {
            self.sources.insert(comparable(&repo).to_path_buf());
        }
        // A genuine choice outlives the launch even when a verification run named it first.
        self.launch_only.remove(&root);
        self.missing.remove(&root);
        self.vaults.insert(root);
    }

    /// Like `grant`, but a root the person had not already chosen is not persisted.
    fn grant_for_launch(&mut self, root: PathBuf, repo_root: Option<PathBuf>) {
        let root = comparable(&root).to_path_buf();
        // An earlier launch grant of the same root is in `vaults` too; it is not a choice.
        let already_chosen = self.vaults.contains(&root) && !self.launch_only.contains(&root);
        self.grant(root.clone(), repo_root);
        if !already_chosen {
            self.launch_only.insert(root);
        }
    }

    /// Adds a picked code folder (already canonical and past the picker's refusals).
    fn grant_source(&mut self, root: PathBuf) {
        let root = comparable(&root).to_path_buf();
        self.sources.insert(root.clone());
        self.picked_sources.insert(root);
    }

    fn persist(&self) {
        if let Some(store) = self.store.as_ref() {
            let chosen = self
                .vaults
                .iter()
                .filter(|root| !self.launch_only.contains(*root))
                .chain(self.missing.iter());
            write_record(store, chosen, "vault");
        }
    }

    fn persist_sources(&self) {
        if let Some(store) = self.source_store.as_ref() {
            write_record(store, self.picked_sources.iter(), "code");
        }
    }

    /// Grants what a launch restored and remembers where both records live.
    fn restore(&mut self, store: PathBuf, source_store: PathBuf, restored: Restored) {
        self.store = Some(store);
        self.source_store = Some(source_store);
        self.missing.extend(restored.missing);
        for (root, repo) in restored.vaults {
            self.grant(root, repo);
        }
        for root in restored.sources {
            self.grant_source(root);
        }
    }
}

/// Writes `roots` as a sorted JSON list of paths; `kind` names the folders in the log.
fn write_record<'a>(store: &Path, roots: impl Iterator<Item = &'a PathBuf>, kind: &str) {
    let mut roots: Vec<String> = roots.map(|p| p.to_string_lossy().to_string()).collect();
    roots.sort();
    // A plain `fs::write` truncates the record first: a crash in between leaves an empty or
    // half-written list, and the next launch forgets every folder the person chose.
    let written = store
        .parent()
        .map_or(Ok(()), std::fs::create_dir_all)
        .and_then(|()| serde_json::to_vec_pretty(&roots).map_err(std::io::Error::from))
        .and_then(|json| ::confined_files::write_file_durably(store, &json));
    match written {
        Ok(::confined_files::FolderFlush::Failed(error)) => log::warn!(
            "saved the granted {kind} folders to {} but could not flush its folder: {error}",
            store.display()
        ),
        Ok(_) => {}
        Err(error) => log::error!(
            "could not save the granted {kind} folders to {}: {error}",
            store.display()
        ),
    }
}

fn registry() -> &'static Mutex<Registry> {
    static REGISTRY: OnceLock<Mutex<Registry>> = OnceLock::new();
    REGISTRY.get_or_init(|| Mutex::new(Registry::default()))
}

fn lock() -> std::sync::MutexGuard<'static, Registry> {
    registry().lock().unwrap_or_else(|e| e.into_inner())
}

/// The repo root a granted vault lives in, for the source allowlist. Runs a hardened
/// git command, so it stays off the registry lock.
fn repo_root_of(path: &Path) -> Option<PathBuf> {
    crate::git::find_repo_root(path).ok().flatten()
}

/// A record of granted folders is a few kilobytes; one past this is not Atlas's own.
const GRANT_RECORD_MAX_BYTES: u64 = 1024 * 1024;

/// Reads the roots a prior launch persisted. A record written only by a genuine grant
/// is the Rust-owned proof of the user's earlier choice that restore re-grants from.
///
/// A record that is not a list of paths (cut short by a crash, or edited by hand) is set aside as
/// `<name>.damaged-<seconds>` and logged, and the launch goes on with no restored roots: the person
/// picks the folder again, and the next save cannot overwrite what was there.
fn read_persisted(store: &Path) -> Vec<String> {
    match std::fs::symlink_metadata(store) {
        Ok(meta) if !meta.is_file() || meta.len() > GRANT_RECORD_MAX_BYTES => {
            log::error!(
                "the granted folders record at {} is not a plain file within {GRANT_RECORD_MAX_BYTES} bytes; restoring none",
                store.display()
            );
            return Vec::new();
        }
        _ => {}
    }
    let bytes = match std::fs::read(store) {
        Ok(bytes) => bytes,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Vec::new(),
        Err(error) => {
            log::error!(
                "could not read the granted folders from {}: {error}",
                store.display()
            );
            return Vec::new();
        }
    };
    match serde_json::from_slice::<Vec<String>>(&bytes) {
        Ok(roots) => roots,
        Err(error) => {
            set_aside_damaged(store, &error);
            Vec::new()
        }
    }
}

fn set_aside_damaged(store: &Path, error: &serde_json::Error) {
    let seconds = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |elapsed| elapsed.as_secs());
    let mut aside = store.as_os_str().to_owned();
    aside.push(format!(".damaged-{seconds}"));
    let aside = PathBuf::from(aside);
    match std::fs::rename(store, &aside) {
        Ok(()) => log::error!(
            "the granted folders in {} could not be read ({error}); kept as {}",
            store.display(),
            aside.display()
        ),
        Err(rename_error) => log::error!(
            "the granted folders in {} could not be read ({error}) nor set aside: {rename_error}",
            store.display()
        ),
    }
}

/// What a launch grants again: each vault with the repository it lives in, and each
/// picked code folder.
struct Restored {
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
    if let Some(container) = app_vault_container.and_then(|c| confined_files::real_path(&c).ok()) {
        vaults.push((container.clone(), repo_root_of(&container)));
    }
    let recorded = read_persisted(store);
    let missing = missing_roots(&recorded);
    vaults.extend(restorable_roots(recorded).into_iter().map(|root| {
        let repo = repo_root_of(&root);
        (root, repo)
    }));
    Restored {
        vaults,
        missing,
        sources: restorable_roots(read_persisted(source_store)),
    }
}

/// Production startup: turn enforcement on, remember where to persist, re-grant the
/// app's own vault container, every vault and every code folder a prior launch recorded.
pub(crate) fn initialize(
    store: PathBuf,
    source_store: PathBuf,
    app_vault_container: Option<PathBuf>,
) {
    let restored = read_restorable(&store, &source_store, app_vault_container);
    lock().restore(store, source_store, restored);
    ENFORCING.store(true, Ordering::SeqCst);
}

/// The recorded roots a launch may grant again. The record is a file any process of
/// this user can write, so each root passes the picker's refusals again; a refused one
/// is dropped and leaves the record at its next save. Only real paths are recorded,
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
        .filter(|root| root.is_dir() && crate::vault_root_rejection(root).is_none())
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
pub(crate) fn is_recorded_missing(path: &Path) -> bool {
    let check = |reg: &Registry| within(&reg.missing, path);
    if let Some(answer) = thread_override(check) {
        return answer;
    }
    check(&lock())
}

/// A folder taken off the app's list: a recorded root missing at launch leaves the record.
pub(crate) fn forget_missing_root(root: &Path) {
    with_registry(|registry| {
        if registry.missing.remove(comparable(root)) {
            registry.persist();
        }
    });
}

/// Grants a root the user chose through a Rust-validated path (the native picker or
/// the app vault container) and persists it so the next launch restores it.
pub(crate) fn grant_vault_root(root: &Path) {
    let Ok(canonical) = confined_files::real_path(root) else {
        return;
    };
    let repo = repo_root_of(&canonical);
    let mut reg = lock();
    reg.grant(canonical, repo);
    reg.persist();
}

/// Grants a code folder the person picked (`project_source::access`, which applies the
/// picker's refusals first) and persists it so the next launch restores it.
pub(crate) fn grant_source_root(root: &Path) {
    let Ok(canonical) = confined_files::real_path(root) else {
        return;
    };
    with_registry(|registry| {
        registry.grant_source(canonical);
        registry.persist_sources();
    });
}

/// Grants, for this launch only, a folder a verification run names in its launch
/// environment. The picker's refusals of named positions (home, a filesystem root,
/// system folders, app bundles) apply to the canonical path, so a symlink or `..` to
/// one is refused too. Returns the canonical root, or why it was refused.
pub(crate) fn grant_launch_vault_root(root: &Path) -> Result<PathBuf, String> {
    let canonical = confined_files::real_path(root).map_err(|error| error.to_string())?;
    if !canonical.is_dir() {
        return Err("vault root must be a directory".into());
    }
    if let Some(reason) = crate::vault_root_rejection(&canonical) {
        return Err(format!("vault-root-rejected:{reason}"));
    }
    let repo = repo_root_of(&canonical);
    with_registry(|registry| registry.grant_for_launch(canonical.clone(), repo));
    Ok(canonical)
}

/// Gate for vault content, git and archive commands. Permissive until `initialize`.
pub(crate) fn is_vault_granted(path: &Path) -> bool {
    if let Some(answer) = thread_override(|reg| reg.is_vault_granted(path)) {
        return answer;
    }
    if !ENFORCING.load(Ordering::SeqCst) {
        return true;
    }
    lock().is_vault_granted(path)
}

/// Whether `path` (canonical) is a granted vault root or a folder above one. A drop of such a
/// folder would copy the open folder into its own `sources/`.
pub(crate) fn holds_a_vault_root(path: &Path) -> bool {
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

/// Gate for project-source inspection, which may target the repo a granted vault
/// lives in. Permissive until `initialize`.
pub(crate) fn is_source_granted(path: &Path) -> bool {
    if let Some(answer) = thread_override(|reg| reg.is_source_granted(path)) {
        return answer;
    }
    if !ENFORCING.load(Ordering::SeqCst) {
        return true;
    }
    lock().is_source_granted(path)
}

/// The most specific granted root holding `path` (canonical); none before `initialize`
/// grants anything, when every path passes.
pub(crate) fn nearest_granted_root(path: &Path) -> Option<PathBuf> {
    #[cfg(test)]
    if let Some(found) =
        THREAD_REGISTRY.with(|slot| slot.borrow().as_ref().map(|reg| reg.nearest_root(path)))
    {
        return found;
    }
    lock().nearest_root(path)
}

#[cfg(not(test))]
fn thread_override(_check: impl Fn(&Registry) -> bool) -> Option<bool> {
    None
}

#[cfg(test)]
thread_local! {
    static THREAD_REGISTRY: std::cell::RefCell<Option<Registry>> =
        const { std::cell::RefCell::new(None) };
}

#[cfg(test)]
fn thread_override(check: impl Fn(&Registry) -> bool) -> Option<bool> {
    THREAD_REGISTRY.with(|slot| slot.borrow().as_ref().map(check))
}

/// Changes this thread's test registry when a test set one, else the app's.
fn with_registry<T>(change: impl FnOnce(&mut Registry) -> T) -> T {
    #[cfg(test)]
    let change = match THREAD_REGISTRY.with(|slot| match slot.borrow_mut().as_mut() {
        Some(registry) => Ok(change(registry)),
        None => Err(change),
    }) {
        Ok(changed) => return changed,
        Err(change) => change,
    };
    change(&mut lock())
}

#[cfg(test)]
pub(crate) struct EnforcedScope;

#[cfg(test)]
impl EnforcedScope {
    pub(crate) fn granting(vaults: &[PathBuf]) -> Self {
        let mut reg = Registry::default();
        for vault in vaults {
            reg.grant(vault.clone(), None);
        }
        THREAD_REGISTRY.with(|slot| *slot.borrow_mut() = Some(reg));
        EnforcedScope
    }
}

#[cfg(test)]
impl EnforcedScope {
    /// As a launch restores from `store`: the recorded roots still there granted, the missing
    /// ones remembered.
    pub(crate) fn restoring(store: &Path, source_store: &Path) -> Self {
        let mut reg = Registry::default();
        let restored = read_restorable(store, source_store, None);
        reg.restore(store.to_path_buf(), source_store.to_path_buf(), restored);
        THREAD_REGISTRY.with(|slot| *slot.borrow_mut() = Some(reg));
        EnforcedScope
    }
}

#[cfg(test)]
impl Drop for EnforcedScope {
    fn drop(&mut self) {
        THREAD_REGISTRY.with(|slot| *slot.borrow_mut() = None);
    }
}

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
        reg.grant(vault.clone(), None);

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

    #[test]
    fn a_source_root_never_widens_the_content_gate() {
        let base = tmp("source");
        let vault = base.join("repo/atlas");
        let repo = base.join("repo");
        std::fs::create_dir_all(&vault).unwrap();
        let mut reg = Registry::default();
        reg.grant(vault.clone(), Some(repo.clone()));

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
        reg.grant(crate::verbatim::canonicalize(&vault).unwrap(), None);
        reg.persist();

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

        assert!(
            !store.exists(),
            "the damaged record is still where the next save writes"
        );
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
        assert!(
            read_persisted(&store).is_empty(),
            "a missing record is simply empty"
        );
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
        reg.grant(crate::verbatim::canonicalize(&vault).unwrap(), None);
        reg.persist();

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
        reg.grant(chosen.clone(), None);
        reg.grant_for_launch(fixture.clone(), None);
        // A verify list may name one folder twice, or by two spellings of one path.
        reg.grant_for_launch(fixture.clone(), None);
        assert!(
            reg.is_vault_granted(&fixture),
            "the fixture opens this launch"
        );

        reg.persist();
        let chosen_only = vec![chosen.to_string_lossy().to_string()];
        assert_eq!(
            read_persisted(&store),
            chosen_only,
            "the fixture is not kept"
        );

        reg.grant_for_launch(chosen.clone(), None);
        reg.persist();
        assert_eq!(
            read_persisted(&store),
            chosen_only,
            "a run naming a folder the person chose does not drop it"
        );

        reg.grant(fixture.clone(), None);
        reg.persist();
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
        let verbatim = crate::verbatim::canonicalize(&kept).unwrap();
        assert!(verbatim.to_string_lossy().starts_with(r"\\?\"));

        let restored = restorable_roots(vec![verbatim.to_string_lossy().into_owned()]);
        assert_eq!(restored, vec![kept.clone()], "the old record restores");

        let mut reg = Registry::default();
        reg.grant(verbatim.clone(), None);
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
        reg.grant(long_root.clone(), None);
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
        before.grant_source(code.clone());
        before.persist_sources();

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
    fn a_recorded_source_root_that_is_now_rejected_is_dropped() {
        let base = tmp("source-rejected");
        let store = base.join("granted-vault-roots.json");
        let source_store = base.join("granted-source-roots.json");
        let kept = base.join("code");
        std::fs::create_dir_all(&kept).unwrap();
        let home = std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).unwrap();
        let home = crate::verbatim::canonicalize(home).unwrap();
        let gone = base.join("gone");
        let recorded = vec![
            kept.to_string_lossy().to_string(),
            home.to_string_lossy().to_string(),
            "/".to_string(),
            gone.to_string_lossy().to_string(),
        ];
        std::fs::write(&source_store, serde_json::to_vec(&recorded).unwrap()).unwrap();

        let reg = restored_from(&store, &source_store);
        assert!(reg.is_source_granted(&kept));
        assert!(!reg.is_source_granted(&home), "the home folder is refused");
        assert!(
            !reg.is_source_granted(Path::new("/etc")),
            "a filesystem root"
        );

        reg.persist_sources();
        assert_eq!(
            read_persisted(&source_store),
            vec![kept.to_string_lossy().to_string()],
            "a refused root leaves the record at its next save"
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
        use crate::vault::scope::canonical_root;
        let base = tmp("missing-at-launch");
        let store = base.join("granted-vault-roots.json");
        let source_store = base.join("granted-source-roots.json");
        let gone = base.join("gone");
        let recorded = vec![gone.to_string_lossy().to_string()];
        std::fs::write(&store, serde_json::to_vec(&recorded).unwrap()).unwrap();
        let _scope = EnforcedScope::restoring(&store, &source_store);

        let not_found = crate::verbatim::canonicalize(&gone)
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

        with_registry(|registry| registry.persist());
        assert_eq!(read_persisted(&store), recorded);
        forget_missing_root(&gone);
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
        reg.grant(vault.clone(), Some(repo.clone()));
        reg.grant_for_launch(fixture.clone(), Some(base.clone()));
        reg.persist();
        reg.persist_sources();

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
            &crate::verbatim::canonicalize(&home).unwrap()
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
            &crate::verbatim::canonicalize(&home).unwrap()
        ));
    }
}
