use super::*;
use crate::library::file_hashing::hash_path;
#[cfg(unix)]
use crate::library::fixture_folder::fixture_with_vault;
use crate::library::import_destination::SOURCES_DIR;
use std::fs;

fn hash_of(bytes: &[u8]) -> String {
    let (hash, _) = copy_hashing(&mut &bytes[..], &mut std::io::sink()).unwrap();
    hash
}

// Asserts what this build compiled: either writer must land bytes inside the
// sources folder and nowhere else.
#[test]
fn the_platform_writer_lands_inside_sources_and_nowhere_else() {
    let root_temp = tempfile::tempdir().expect("a temporary folder");
    let root = root_temp.path().join("atlas-lib");
    fs::create_dir_all(root.join(SOURCES_DIR)).unwrap();
    let root_path = confined_files::verbatim::canonicalize(&root)
        .unwrap()
        .to_string_lossy()
        .to_string();

    let (hash, length, name) = copy_source_into(
        &root_path,
        "sources",
        std::iter::once("plan.pdf".to_string()),
        &hash_of(b"%PDF-1.7\n"),
        &mut &b"%PDF-1.7\n"[..],
    )
    .unwrap()
    .unwrap();
    assert_eq!(name, "plan.pdf");
    assert_eq!(
        fs::read(root.join("sources/plan.pdf")).unwrap(),
        b"%PDF-1.7\n".to_vec()
    );
    assert_eq!(length, 9);
    assert_eq!(hash, hash_path(&root.join("sources/plan.pdf")).unwrap());

    assert!(
        copy_source_into(
            &root_path,
            "..",
            std::iter::once("escaped.pdf".to_string()),
            &hash_of(b"x"),
            &mut &b"x"[..]
        )
        .is_err()
    );
}

/// A junction swapped in for the sources folder after its path was checked: the copy is refused,
/// and nothing reaches the folder the junction leads to.
#[cfg(windows)]
#[test]
fn on_windows_a_junction_swapped_in_after_the_check_is_refused_outside() {
    use crate::test_folder::{carried_out, swap_in_junction};
    let root_temp = tempfile::tempdir().expect("a temporary folder");
    let root = root_temp.path().join("atlas-lib");
    let sources = root.join(SOURCES_DIR);
    let outside = root_temp.path().join("outside");
    fs::create_dir_all(&sources).unwrap();
    fs::create_dir_all(&outside).unwrap();
    let root_path = confined_files::verbatim::canonicalize(&root)
        .unwrap()
        .to_string_lossy()
        .to_string();

    let copied = copy_source_into_after_check(
        &root_path,
        "sources",
        std::iter::once("plan.pdf".to_string()),
        &mut Watched::new(&mut &b"%PDF-1.7\n"[..], &hash_of(b"%PDF-1.7\n")),
        || swap_in_junction(&sources, &root.join("sources-parked"), &outside),
    );

    assert_eq!(
        carried_out(&sources, &outside),
        Vec::<std::ffi::OsString>::new()
    );
    assert_eq!(
        copied,
        Err("resolved path must stay inside the selected vault".to_string())
    );
}

/// Publishing links under a free name; a name taken after the check is passed over, never replaced.
#[cfg(unix)]
#[test]
fn publishing_passes_over_a_name_taken_since_the_check_and_a_failed_fill_leaves_it_alone() {
    use std::io::Write;
    let (fixture, _vault) = fixture_with_vault("no-replace");
    let folder = fixture.join("folder");
    fs::create_dir_all(&folder).unwrap();
    fs::write(folder.join("a.md"), b"kept").unwrap();
    let parent = fs::File::open(&folder).unwrap();
    let names = ["a.md", "a (2).md"].map(|name| std::ffi::CString::new(name).unwrap());

    let published = confined_files::folder_entries::create_first_free_entry_with(
        &parent,
        names.clone(),
        0o666,
        |file| file.write_all(b"new"),
    )
    .unwrap();
    assert_eq!(published.unwrap().1.to_str().unwrap(), "a (2).md");
    assert_eq!(fs::read(folder.join("a.md")).unwrap(), b"kept");

    let refused =
        confined_files::folder_entries::create_first_free_entry_with(&parent, names, 0o666, |_| {
            Err::<(), _>(std::io::Error::other("disk full"))
        });
    assert!(refused.is_err());
    assert_eq!(fs::read(folder.join("a.md")).unwrap(), b"kept");
    let mut left: Vec<String> = fs::read_dir(&folder)
        .unwrap()
        .flatten()
        .map(|entry| entry.file_name().to_string_lossy().into_owned())
        .collect();
    left.sort();
    assert_eq!(left, vec!["a (2).md", "a.md"]);
    fs::remove_dir_all(fixture).unwrap();
}

/// A note-vault copy writes only at its own path: a link planted at the name or at a folder on
/// the way is refused, never followed, and replacing a hard-linked copy leaves the other link.
#[cfg(unix)]
#[test]
fn a_note_vault_copy_follows_no_planted_link_and_keeps_a_hard_link_apart() {
    let (fixture, root) = fixture_with_vault("place-links");
    let landing = format!("{SOURCES_DIR}/obsidian/obsidian-vault");
    let landing_path = std::path::Path::new(&root).join(&landing);
    fs::create_dir_all(&landing_path).unwrap();
    let outside = fixture.join("outside");
    fs::create_dir_all(&outside).unwrap();
    fs::write(outside.join("Home.md"), b"outside").unwrap();
    let bytes: &[u8] = b"# Home, from the vault\n";
    let earlier = hash_of(b"an earlier copy");
    let place = |folder: &str, name: &str| {
        place_source_at(
            &root,
            folder,
            name,
            &hash_of(bytes),
            Some(&earlier),
            &mut std::io::Cursor::new(bytes),
        )
    };

    std::os::unix::fs::symlink(outside.join("Home.md"), landing_path.join("Home.md")).unwrap();
    assert!(
        place(&landing, "Home.md").is_err(),
        "a link at the name was followed"
    );
    assert_eq!(fs::read(outside.join("Home.md")).unwrap(), b"outside");

    std::os::unix::fs::symlink(&outside, landing_path.join("Projects")).unwrap();
    assert!(place(&format!("{landing}/Projects"), "Home.md").is_err());
    assert_eq!(fs::read(outside.join("Home.md")).unwrap(), b"outside");

    fs::write(landing_path.join("Kept.md"), b"an earlier copy").unwrap();
    fs::hard_link(landing_path.join("Kept.md"), outside.join("Kept.md")).unwrap();
    let (placed, _, _) = place(&landing, "Kept.md").unwrap();
    assert_eq!(placed, Placed::Replaced);
    assert_eq!(fs::read(landing_path.join("Kept.md")).unwrap(), bytes);
    assert_eq!(
        fs::read(outside.join("Kept.md")).unwrap(),
        b"an earlier copy"
    );
    fs::remove_dir_all(fixture).unwrap();
}

/// Obsidian saves by emptying the file and writing it again, so a save during the copy leaves the
/// second read with fewer bytes than the first read hashed.
#[test]
fn a_note_saved_during_the_copy_is_refused_and_leaves_what_was_there() {
    let folder = tempfile::tempdir().expect("a temporary folder");
    let root = confined_files::verbatim::canonicalize(folder.path())
        .unwrap()
        .to_string_lossy()
        .to_string();
    let landing = format!("{SOURCES_DIR}/obsidian/obsidian-vault");
    let landing_path = std::path::Path::new(&root).join(&landing);
    fs::create_dir_all(&landing_path).unwrap();
    let whole: &[u8] = b"# Home\n\nEvery line of the note.\n";
    let earlier = hash_of(b"an earlier copy");
    fs::write(landing_path.join("Kept.md"), b"an earlier copy").unwrap();
    let place = |name: &str| {
        let mut cut_short = std::io::Cursor::new(&whole[..6]);
        let whole = hash_of(whole);
        place_source_at(
            &root,
            &landing,
            name,
            &whole,
            Some(&earlier),
            &mut cut_short,
        )
    };

    let refused = Err("source-changed-since-offered".to_string());
    assert_eq!(place("Home.md"), refused);
    assert!(!landing_path.join("Home.md").exists());
    assert_eq!(place("Kept.md"), refused);
    assert_eq!(
        fs::read(landing_path.join("Kept.md")).unwrap(),
        b"an earlier copy"
    );
}
