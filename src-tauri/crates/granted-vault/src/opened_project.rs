//! The project a person opened when their vault is the `atlas` folder Atlas made in it.

use std::path::{Component, Path, PathBuf};

use agent_file_scan::read_scope::is_denied_name;

use super::grants;
use super::location::just_start_container;
use super::scope::{canonical_root, may_look_at, vault_root_rejection};

/// The folder Atlas made the vault in: `<project>/atlas`, and only while that project is a granted
/// source and not a position the picker refuses (home, a system folder), a folder that holds the
/// home folder, nor the container the app grants to itself. `read_picked_folder` and `read_code_reach` tell the page the same answer, which
/// its permission rules go by. Without it the server finds the repository by itself, which for
/// `<project>/atlas` may be the vault alone.
pub fn project_root(vault: &Path) -> Option<PathBuf> {
    if vault.file_name()? != "atlas" {
        return None;
    }
    let parent = vault.parent()?;
    // A vault at a filesystem root has no project above it.
    parent.parent()?;
    (grants::is_source_granted(parent)
        && !is_the_apps_container(parent)
        && vault_root_rejection(parent).is_none()
        && !::project_source::is_too_wide_to_infer(parent)
        && !bound_inside_a_hidden_folder(parent)
        && !is_code_itself(vault))
    .then(|| parent.to_path_buf())
}

/// The code a map with no connection yet stands for: the project around it (`project_root`), or the
/// opened folder when it is code itself, as "Open as is" leaves it.
pub fn opened_code(vault: &Path) -> Option<PathBuf> {
    project_root(vault).or_else(|| own_folder(vault).filter(|folder| is_code_itself(folder)))
}

/// The opened folder as one whose own agent files may be read: never home or a folder holding it, a
/// system folder, the folder the app makes maps in, nor one below a dot or secret-named folder.
pub fn own_folder(vault: &Path) -> Option<PathBuf> {
    (!is_the_apps_container(vault)
        && vault_root_rejection(vault).is_none()
        && !::project_source::is_too_wide_to_infer(vault)
        && !bound_inside_a_hidden_folder(vault))
    .then(|| vault.to_path_buf())
}

fn is_the_apps_container(folder: &Path) -> bool {
    just_start_container()
        .is_some_and(|container| grants::comparable(&container) == grants::comparable(folder))
}

/// `project_root` of a vault by the path the page holds, spelled as the page would: it and the
/// agents compare paths as text. The page's own parent folder counts only when it leads to that
/// project, since a vault reached by a link has another one.
pub fn opened_project(vault_path: &str) -> Option<String> {
    let project = project_root(&canonical_root(vault_path).ok()?)?;
    let spelled = Path::new(vault_path)
        .parent()
        .filter(|parent| is_same_folder(parent, &project))
        .map_or_else(|| plainly_spelled(project), Path::to_path_buf);
    Some(spelled.to_string_lossy().into_owned())
}

/// Whether two paths, however they are spelled, lead to one folder.
fn is_same_folder(one: &Path, other: &Path) -> bool {
    real_folder(one).is_some_and(|folder| real_folder(other) == Some(folder))
}

/// Where a path leads; `None` when nothing is there, or the disk may not be asked about it.
fn real_folder(path: &Path) -> Option<PathBuf> {
    may_look_at(path)
        .then(|| confined_files::real_path(path).ok())
        .flatten()
}

/// A folder as another program and the page take it: without the `\\?\` Windows may put before it.
fn plainly_spelled(folder: PathBuf) -> PathBuf {
    confined_files::real_path(&folder).unwrap_or(folder)
}

/// A repository that is itself called `atlas`, opened as it is: the folder above is not its code.
#[expect(
    clippy::disallowed_methods,
    reason = "told of a vault that is open or being taken off the list, and answers only yes or no"
)]
pub(super) fn is_code_itself(vault: &Path) -> bool {
    confined_files::VaultRoot::open(vault)
        .is_ok_and(|root| folder_answers::picked_folder::read_picked_folder(&root).is_code)
}

/// The binding file is writable by the page and by an agent, so a root it names inside a dot,
/// `*.git` or secret-named folder below the grant would make that folder's files read as plain
/// ones. A root the person picked there is its own grant, with nothing below it to check.
pub fn bound_inside_a_hidden_folder(root: &Path) -> bool {
    let Some(granted) = grants::nearest_granted_root(root) else {
        return false;
    };
    // Grants keep the plain spelling where Windows has one; `root` may carry `\\?\`.
    let Ok(below) = grants::comparable(root).strip_prefix(&granted) else {
        return true;
    };
    below.components().any(|component| {
        let Some(name) = component.as_os_str().to_str() else {
            return true;
        };
        !matches!(component, Component::Normal(_))
            || name.starts_with('.')
            || name.to_ascii_lowercase().ends_with(".git")
            || is_denied_name(name)
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::grants::EnforcedScope;
    use crate::test_folder::TestFolder;

    #[cfg(unix)]
    #[test]
    fn the_opened_project_is_spelled_as_the_page_spells_it_and_never_by_text_alone() {
        let base = TestFolder::canonical("spelled-project");
        let project = base.join("code/shop");
        std::fs::create_dir_all(project.join("atlas")).unwrap();
        let _scope = EnforcedScope::granting(std::slice::from_ref(&project));
        let linked = base.join("linked");
        std::os::unix::fs::symlink(base.join("code"), &linked).unwrap();
        let home = base.join("home");
        std::fs::create_dir_all(&home).unwrap();
        std::os::unix::fs::symlink(project.join("atlas"), home.join("atlas")).unwrap();
        let text = |path: &Path| path.to_string_lossy().into_owned();
        for (label, map, named) in [
            ("as it is", project.join("atlas"), project.clone()),
            (
                "through a link",
                linked.join("shop/atlas"),
                linked.join("shop"),
            ),
            (
                "from a link to the map alone",
                home.join("atlas"),
                project.clone(),
            ),
        ] {
            assert_eq!(opened_project(&text(&map)), Some(text(&named)), "{label}");
        }
    }

    /// Names the home folder the tests below start this binary again with.
    const PLANTED_HOME: &str = "ATLAS_PLANTED_HOME";

    #[test]
    fn reports_the_opened_projects_of_a_planted_home() {
        let Some(home) = std::env::var_os(PLANTED_HOME).map(PathBuf::from) else {
            return;
        };
        let container = home.join("Ontology Atlas");
        let _scope = EnforcedScope::granting(std::slice::from_ref(&container));
        for (label, vault) in [("directly", "atlas"), ("in a folder", "shop/atlas")] {
            println!("\nmade {label}: {:?}", project_root(&container.join(vault)));
        }
        let around = home.parent().unwrap();
        for (label, project) in [
            ("in the home folder", home.clone()),
            ("beside the home folder", around.to_path_buf()),
            ("in a project beside it", around.join("shop")),
        ] {
            grants::grant_source_root(&project);
            println!("\nmade {label}: {:?}", project_root(&project.join("atlas")));
        }
        for (label, folder) in [
            ("as is, the app's own", container),
            ("as is, home", home.clone()),
            ("as is, around home", around.to_path_buf()),
            ("as is, beside home", around.join("shop")),
        ] {
            println!("\nmade {label}: {:?}", opened_code(&folder));
        }
    }

    /// What the test above answers for `home` as the home folder, by the label it prints.
    fn opened_projects_of_a_planted_home(home: &Path) -> impl Fn(&str) -> String {
        let reported = std::process::Command::new(std::env::current_exe().unwrap())
            .args([
                "opened_project::tests::reports_the_opened_projects_of_a_planted_home",
                "--exact",
                "--nocapture",
            ])
            .env(PLANTED_HOME, home)
            .env("HOME", home)
            .env("USERPROFILE", home)
            .output()
            .unwrap();
        let reported = String::from_utf8(reported.stdout).unwrap();
        move |label| {
            reported
                .lines()
                .find_map(|line| line.strip_prefix(&format!("made {label}: ")))
                .unwrap_or_else(|| panic!("no answer: {reported}"))
                .to_string()
        }
    }

    /// The app grants `~/Ontology Atlas` to itself at every launch, and it holds other maps.
    #[test]
    fn the_folder_the_app_makes_maps_in_is_nobodys_opened_project() {
        let home = TestFolder::canonical("planted-home");
        let container = home.join("Ontology Atlas");
        std::fs::create_dir_all(container.join("atlas")).unwrap();
        std::fs::create_dir_all(container.join("shop/atlas")).unwrap();
        let answer = opened_projects_of_a_planted_home(&home);
        assert_eq!(
            answer("in a folder"),
            format!("{:?}", Some(container.join("shop")))
        );
        assert_eq!(answer("directly"), "None");
    }

    /// Granted or not: the page names this project as the code an agent may read.
    #[test]
    fn neither_the_home_folder_nor_one_that_holds_it_is_an_opened_project() {
        let base = TestFolder::canonical("planted-people");
        let around = base.join("people");
        let home = around.join("dana");
        for map in ["dana/atlas", "atlas", "shop/atlas"] {
            std::fs::create_dir_all(around.join(map)).unwrap();
        }
        let answer = opened_projects_of_a_planted_home(&home);
        assert_eq!(answer("in the home folder"), "None");
        assert_eq!(answer("beside the home folder"), "None");
        assert_eq!(
            answer("in a project beside it"),
            format!("{:?}", Some(around.join("shop")))
        );
    }

    #[test]
    fn code_opened_as_it_is_is_never_home_nor_a_folder_that_holds_people_or_maps() {
        let base = TestFolder::canonical("planted-as-is");
        let around = base.join("people");
        let home = around.join("dana");
        let container = home.join("Ontology Atlas");
        for folder in [&around, &home, &container, &around.join("shop")] {
            std::fs::create_dir_all(folder).unwrap();
            std::fs::write(folder.join("package.json"), "{}").unwrap();
        }
        let answer = opened_projects_of_a_planted_home(&home);
        for refused in ["the app's own", "home", "around home"] {
            assert_eq!(answer(&format!("as is, {refused}")), "None", "{refused}");
        }
        assert_eq!(
            answer("as is, beside home"),
            format!("{:?}", Some(around.join("shop")))
        );
    }

    #[test]
    fn a_repository_called_atlas_is_its_own_code_and_an_app_bundle_is_none() {
        let base = TestFolder::canonical("as-is-names");
        for folder in ["atlas", "Shop.app"] {
            std::fs::create_dir_all(base.join(folder)).unwrap();
            std::fs::write(base.join(folder).join("package.json"), "{}").unwrap();
        }
        let _scope = EnforcedScope::granting(std::slice::from_ref(&base));
        assert_eq!(opened_code(&base.join("atlas")), Some(base.join("atlas")));
        assert_eq!(opened_code(&base.join("Shop.app")), None);
    }

    /// A secret-named or dot folder under the grant would make its files read as plain code.
    #[test]
    fn a_project_inside_a_secret_or_dot_folder_is_not_handed_over() {
        let root = TestFolder::canonical("hidden-parent");
        for parent in ["app", "secrets", ".private"] {
            std::fs::create_dir_all(root.join(parent).join("atlas")).unwrap();
        }
        let _scope = EnforcedScope::granting(&[root.join("app").join("atlas")]);
        grants::grant_source_root(&root);
        assert_eq!(
            project_root(&root.join("app").join("atlas")),
            Some(root.join("app"))
        );
        for parent in ["secrets", ".private"] {
            assert_eq!(
                project_root(&root.join(parent).join("atlas")),
                None,
                "{parent}"
            );
        }
    }
}
