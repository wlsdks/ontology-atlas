//! A question about a name no file has is answered "not there" on every system. Windows refuses
//! some names other systems only fail to find, and that refusal is no failure to look.

use std::path::Path;

use confined_files::{DiskSource, ScanRoots, SourceFiles, SourceReadError};

#[test]
fn a_name_the_system_cannot_spell_is_not_there_and_never_unreadable() {
    let folder = tempfile::tempdir().expect("temp dir");
    let root = dunce::canonicalize(folder.path()).expect("real");
    std::fs::write(root.join("here.ts"), "export {};\n").expect("file");
    let scan = ScanRoots::new(root.clone(), root.clone()).expect("roots");
    let source = DiskSource::new(&scan.allow(&root, "rootPath").expect("allowed"), 1024);

    assert_eq!(source.regular_file_exists(Path::new("here.ts")), Ok(true));
    for name in [
        "gone.ts",
        "gone/deeper.ts",
        "here.ts/below.ts",
        "what?.ts",
        "https://example.com/docs/SPEC.md",
    ] {
        let path = Path::new(name);
        assert_eq!(source.regular_file_exists(path), Ok(false), "{name}");
        assert_eq!(source.kind(path), Ok(None), "{name}");
        assert_eq!(
            source.read_text(path).err(),
            Some(SourceReadError::Absent),
            "{name}"
        );
    }
}
