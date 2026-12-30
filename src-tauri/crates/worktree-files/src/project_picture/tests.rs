use super::*;
use test_folder::TestFolder;

const SVG: &[u8] = b"<?xml version=\"1.0\"?><svg xmlns=\"http://www.w3.org/2000/svg\"/>";
const PNG: &[u8] = b"\x89PNG\r\n\x1a\nrest";

fn project(files: &[(&str, &[u8])]) -> TestFolder {
    let folder = TestFolder::canonical("project-picture");
    for (at, bytes) in files {
        let file = folder.join(at);
        std::fs::create_dir_all(file.parent().unwrap()).unwrap();
        std::fs::write(file, bytes).unwrap();
    }
    folder
}

fn found(files: &[(&str, &[u8])]) -> Option<(PictureKind, Vec<u8>)> {
    let picture = picture_of(&project(files))?;
    Some((
        picture.kind,
        BASE64_STANDARD.decode(picture.base64).unwrap(),
    ))
}

#[test]
fn a_drawing_comes_before_a_large_picture_and_that_before_a_browser_s() {
    let ico: &[u8] = &[0, 0, 1, 0, 1];
    let all = [
        ("favicon.ico", ico),
        ("public/apple-touch-icon.png", PNG),
        ("src/app/icon.svg", SVG),
    ];
    assert_eq!(found(&all), Some((PictureKind::Svg, SVG.to_vec())));
    assert_eq!(found(&all[..2]), Some((PictureKind::Png, PNG.to_vec())));
    assert_eq!(found(&all[..1]), Some((PictureKind::Ico, ico.to_vec())));
    assert_eq!(found(&[("docs/icon.svg", SVG)]), None);
}

#[test]
fn a_file_that_is_no_picture_or_too_long_gives_way_to_the_next() {
    let long = [PNG, &vec![0; 1024 * 1024]].concat();
    let files: [(&str, &[u8]); 3] = [
        ("icon.svg", b"not a drawing"),
        ("icon.png", &long),
        ("public/favicon.png", PNG),
    ];
    assert_eq!(found(&files), Some((PictureKind::Png, PNG.to_vec())));
}

#[cfg(unix)]
#[test]
fn a_link_out_of_the_project_is_not_followed() {
    let outside = project(&[("secret/icon.svg", SVG)]);
    let inside = project(&[("README.md", b"")]);
    std::os::unix::fs::symlink(outside.join("secret/icon.svg"), inside.join("icon.svg")).unwrap();
    std::os::unix::fs::symlink(outside.join("secret"), inside.join("public")).unwrap();
    assert_eq!(picture_of(&inside), None);
}
