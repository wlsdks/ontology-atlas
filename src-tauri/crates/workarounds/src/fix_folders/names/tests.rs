use std::path::Path;

use super::may_reach_another_computer;

#[test]
fn a_share_is_looked_at_only_on_a_computer_a_root_is_on() {
    let roots = [Path::new(r"C:\map"), Path::new(r"\\?\UNC\Files\maps\shop")];
    for strange in [
        r"\\strange\share\note.md",
        r"\\?\UNC\strange\share\note.md",
        r"\\.\UNC\strange\share\note.md",
        r"\\.\UNC\files\maps\shop\note.md",
        r"\\?\GLOBALROOT\Device\Mup\strange\share\note.md",
        r"\\.\C:\map\note.md",
    ] {
        assert!(
            may_reach_another_computer(Path::new(strange), roots),
            "{strange}"
        );
    }
    assert!(!may_reach_another_computer(
        Path::new(r"\\?\C:\map\note.md"),
        roots
    ));
    assert!(!may_reach_another_computer(
        Path::new(r"\\files\maps\shop\note.md"),
        roots
    ));
    assert!(!may_reach_another_computer(
        Path::new(r"C:\elsewhere\note.md"),
        roots
    ));
}
