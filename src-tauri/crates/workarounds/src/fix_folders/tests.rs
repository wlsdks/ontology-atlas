use super::*;
use crate::fix_worktree::new_check_place;
use crate::fix_worktree::tests::{FOLDER, SHAPE, Scene};

/// A started fix and its detached check worktree beside it. The folders are spelled as a session's.
struct StartedFix {
    scene: Scene,
    fix_id: String,
    /// The worktree as the start answered it, which is what the screen hands back.
    started_worktree: PathBuf,
    worktree: PathBuf,
    base: PathBuf,
}

fn as_a_session_has_it(folder: impl AsRef<Path>) -> PathBuf {
    confined_files::verbatim::canonicalize(folder).unwrap()
}

impl StartedFix {
    fn new() -> Self {
        let scene = Scene::new();
        let started = scene.start(FOLDER, SHAPE).unwrap();
        let started_worktree = PathBuf::from(&started.worktree);
        let base = new_check_place(&started_worktree).unwrap();
        let place = base.to_str().unwrap();
        scene.git(&[
            "worktree",
            "add",
            "-q",
            "--detach",
            place,
            &started.base_commit,
        ]);
        Self {
            fix_id: started.fix_id,
            worktree: as_a_session_has_it(&started_worktree),
            base: as_a_session_has_it(&base),
            started_worktree,
            scene,
        }
    }

    fn places(&self) -> Result<FixPlaces, String> {
        FixPlaces::of(&self.scene.starts, &self.scene.fixes, &self.fix_id)
    }

    fn is_inside(&self, path: &Path) -> bool {
        inside_fix_roots(std::slice::from_ref(&self.worktree), path.to_str())
    }
}

fn is_granted(checkout: &Path) -> bool {
    granted_vault::is_source_granted(checkout) || granted_vault::is_vault_granted(checkout)
}

#[test]
fn a_fix_has_its_worktree_and_check_worktree_and_never_the_checkout() {
    let fix = StartedFix::new();
    let places = fix.places().unwrap();
    assert_eq!(places.folders, [fix.worktree.clone(), fix.base.clone()]);
    assert_eq!(places.checkout, as_a_session_has_it(&fix.scene.repo));
    assert_eq!(
        places.git_folders().unwrap(),
        [
            fix.worktree.join(".git"),
            fix.base.join(".git"),
            common_dir(&places.checkout).unwrap()
        ],
        "the sandbox closes each of them"
    );
}

#[test]
fn only_a_fix_this_run_started_or_listed_has_places() {
    let fix = StartedFix::new();
    let of = |starts: &FixStarts, fix_id: &str| FixPlaces::of(starts, &fix.scene.fixes, fix_id);
    assert!(of(&fix.scene.starts, "atlas/fix-focusLater-elsewhere").is_err());
    assert!(of(&fix.scene.starts, "main").is_err());
    // Another run of the app, which has not listed the fix yet.
    assert!(of(&FixStarts::default(), &fix.fix_id).is_err());
}

#[test]
fn a_discarded_fix_has_no_places() {
    let fix = StartedFix::new();
    let worktree = fix.started_worktree.to_str().unwrap();
    fix.scene.git(&["worktree", "remove", "--force", worktree]);
    assert_eq!(fix.places().unwrap_err(), WORKTREE_GONE);
}

#[test]
fn edits_pass_inside_the_fix_folder_and_never_in_the_checkout() {
    let fix = StartedFix::new();
    assert!(fix.is_inside(&fix.worktree.join("a.ts")));
    assert!(fix.is_inside(&fix.worktree.join("src/new-file.ts")));
    // The fixing conversation edits the fix, never the check's old code; the checking one the
    // reverse, so it cannot change the fix it judges.
    assert!(!fix.is_inside(&fix.base.join("a.ts")));
    // ba95a928's falsifier: no file of the checked-out folder may change unasked.
    assert!(!fix.is_inside(&as_a_session_has_it(&fix.scene.repo).join("a.ts")));
    assert!(!fix.is_inside(&as_a_session_has_it(&fix.scene.elsewhere).join("notes.md")));
    // The `.git` file names the repository the worktree belongs to.
    assert!(!fix.is_inside(&fix.worktree.join(".git")));
    assert!(!fix.is_inside(&fix.worktree.join(".env")));
    assert!(!fix.is_inside(&fix.worktree.join("../../../../my repo/a.ts")));
    assert!(!fix.is_inside(Path::new("a.ts")));
    assert!(!inside_fix_roots(std::slice::from_ref(&fix.worktree), None));
}

#[cfg(unix)]
#[test]
fn a_link_out_of_the_worktree_does_not_carry_an_edit_out() {
    let fix = StartedFix::new();
    std::os::unix::fs::symlink(&fix.scene.repo, fix.worktree.join("escape")).unwrap();
    assert!(!fix.is_inside(&fix.worktree.join("escape/a.ts")));
}

/// A link whose target does not exist yet, as a checked-in link or one a sandboxed command left:
/// a write through it makes the file where it leads, outside the fix, so it asks. At the end of
/// the path or in the middle.
#[cfg(unix)]
#[test]
fn a_link_to_nothing_yet_does_not_carry_an_edit_out() {
    let fix = StartedFix::new();
    let docs = fix.worktree.join("docs");
    std::fs::create_dir_all(&docs).unwrap();
    std::os::unix::fs::symlink("../../../../outside/planted.sh", docs.join("notes.md")).unwrap();
    std::os::unix::fs::symlink("../../../../outside-missing", docs.join("away")).unwrap();
    let inside = |path: &Path| fix.is_inside(path);
    assert!(!inside(&docs.join("notes.md")));
    assert!(!inside(&docs.join("away/planted.sh")));
    assert!(
        inside(&docs.join("new.md")),
        "a new file beside them passes"
    );
}

#[test]
fn an_agent_of_a_fix_starts_only_in_one_of_its_folders() {
    let fix = StartedFix::new();
    let places = fix.places().unwrap();
    let started = |cwd: &Path| places.folder_to_start_in(cwd.to_str().unwrap(), |_| true);
    assert_eq!(started(&fix.started_worktree), Ok(fix.worktree.clone()));
    assert_eq!(started(&fix.base), Ok(fix.base.clone()));
    assert_eq!(started(&fix.scene.repo), Err("fix-cwd-outside".to_string()));
}

/// An agent starts only for a checkout the person granted, found in the grants as the app records
/// them, whatever spelling the screen hands over.
#[test]
fn an_agent_of_a_fix_starts_only_from_a_granted_checkout() {
    use granted_vault::EnforcedScope;
    let fix = StartedFix::new();
    let places = fix.places().unwrap();
    let start = || places.folder_to_start_in(fix.started_worktree.to_str().unwrap(), is_granted);
    {
        let _nothing_granted = EnforcedScope::granting(&[]);
        assert_eq!(start(), Err("fix-checkout-not-granted".to_string()));
    }
    let _checkout_granted = EnforcedScope::granting(std::slice::from_ref(&fix.scene.repo));
    assert_eq!(start(), Ok(fix.worktree.clone()));
}

/// Agent and Git settings in the fix decide what the next agent or commit runs: an edit to them
/// always asks, in any letter case.
#[test]
fn an_edit_to_agent_or_git_settings_in_the_fix_asks() {
    let fix = StartedFix::new();
    let inside = |relative: &str| fix.is_inside(&fix.worktree.join(relative));
    let passed: Vec<&str> = [
        ".claude/settings.json",
        ".Claude/settings.local.json",
        ".codex/config.toml",
        ".agents/skills/x/SKILL.md",
        ".mcp.json",
        ".MCP.json",
        ".git/hooks/pre-commit",
        "packages/app/.claude/settings.json",
        // Names a file system opens as one of those: APFS folds `ſ` (U+017F) to `s`; Windows drops
        // trailing dots and spaces and reads past `:` into a stream or the folder itself.
        ".agent\u{17F}/skills/x/SKILL.md",
        ".claude./settings.json",
        ".claude /settings.json",
        ".claude::$INDEX_ALLOCATION/settings.json",
        ".git:x/hooks/pre-commit",
        ".mcp.json.",
        ".kube /config",
        "vendor/inner.g\u{131}t/config",
        "config/prod.env::$DATA",
    ]
    .into_iter()
    .filter(|relative| inside(relative))
    .collect();
    assert!(passed.is_empty(), "passed without a card: {passed:?}");
    assert!(inside("docs/claude-notes.md"));
    assert!(
        inside("docs/\u{BA54}\u{BAA8}.md"),
        "a name beyond ASCII that is no dot-name passes"
    );
}

/// Past Windows's `\\?\` `Path` takes only `\` between names, so an agent's `\\?\…\docs/.git/config`
/// parses as one name; it is judged as the file it opens, `docs\.git\config`, because the names
/// re-appended after resolving split at `/` again (`resolve_for_comparison`).
#[cfg(windows)]
#[test]
fn a_windows_path_with_slashes_past_its_verbatim_prefix_is_judged_as_the_file_it_opens() {
    let fix = StartedFix::new();
    let roots = [fix.worktree.clone()];
    let raw = |rest: &str| format!("{}\\{rest}", fix.worktree.display());
    assert!(fix.worktree.to_string_lossy().starts_with(r"\\?\"));
    assert!(!inside_fix_roots(&roots, Some(&raw("docs/.git/config"))));
    assert!(!inside_fix_roots(
        &roots,
        Some(&raw("docs/.claude/settings.json"))
    ));
    assert!(!inside_fix_roots(
        &roots,
        Some(&raw("docs/../../../../my repo/a.ts"))
    ));
    assert!(inside_fix_roots(&roots, Some(&raw("docs/notes.md"))));
}

/// A check worktree whose `.git` file leads elsewhere is left out of the fix rather than trusted.
#[test]
fn a_check_worktree_whose_git_file_leads_elsewhere_is_left_out() {
    let fix = StartedFix::new();
    std::fs::write(
        fix.base.join(".git"),
        format!("gitdir: {}\n", fix.scene.repo.join(".git").display()),
    )
    .unwrap();
    assert_eq!(fix.places().unwrap().folders, [fix.worktree]);
}
