use super::*;

#[test]
fn a_folder_reached_by_a_link_is_the_same_folder() {
    let place = tempfile::tempdir().unwrap();
    let real = place.path().canonicalize().unwrap().join("real");
    let link = place.path().join("link");
    std::fs::create_dir(&real).unwrap();
    std::os::unix::fs::symlink(&real, &link).unwrap();
    let folder = WorkFolder::of(&link);
    assert!(folder.holds(real.to_str().unwrap()));
    assert_eq!(folder.name(real.join("a").to_str().unwrap()), "a");
}

#[test]
fn a_korean_name_is_one_name_however_it_is_spelled() {
    let folder = WorkFolder::of(Path::new("/work/\u{ac00}\u{ac8c}"));
    let decomposed = "/work/\u{1100}\u{1161}\u{1100}\u{1166}/a.ts";
    assert_eq!(folder.name(decomposed), "a.ts");
}

#[test]
fn a_link_that_leads_out_is_shown_by_the_whole_path_it_leads_to() {
    use std::os::unix::fs::symlink;
    let (folder, away) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
    let (work, away) = (folder.path(), away.path().canonicalize().unwrap());
    std::fs::create_dir(work.join("src")).unwrap();
    std::fs::write(away.join("passwd"), "").unwrap();
    symlink(&away, work.join("docs")).unwrap();
    symlink(away.join("not yet"), work.join("new")).unwrap();
    symlink("src", work.join("inside")).unwrap();
    symlink("round", work.join("round")).unwrap();
    let place = WorkFolder::of(work);
    let name = |path: &str| place.name(&work.join(path).to_string_lossy());
    let leads = |path: &str| away.join(path).to_string_lossy().into_owned();
    assert_eq!(name("docs/passwd"), leads("passwd"));
    assert_eq!(name("docs/a/b"), leads("a/b"));
    assert_eq!(name("new"), leads("not yet"));
    assert_eq!(place.name("docs/passwd"), leads("passwd"));
    assert_eq!(name("src/a"), "src/a");
    assert_eq!(name("inside/a"), "inside/a");
    assert_eq!(place.name("src/a"), "src/a");
    assert_eq!(name("round/a"), work.join("round/a").to_string_lossy());
    assert!(!place.holds(&work.join("docs").to_string_lossy()));
    assert!(place.holds(&work.join("src").to_string_lossy()));
}
