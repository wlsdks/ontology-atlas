use std::time::Duration;

use atlas_contract::{Budget, Fetches};
use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use sent_pictures::{Limits, SentPictures};
use serde_json::json;

use super::talk_picture::{TalkPicture, TalkPictureOutput};
use super::*;
use crate::test_folder::TestFolder;

const PNG: &[u8] = b"\x89PNG\r\n\x1a\nthe rest";

fn kept_in(folder: &TestFolder) -> SentPictures {
    SentPictures::in_folder(folder.join("sent-pictures"), Limits::default())
}

#[test]
fn a_message_gets_its_own_picture_and_no_other_file() {
    let folder = TestFolder::canonical("sent-pictures");
    let pictures = kept_in(&folder);
    let file = pictures.keep(PNG).unwrap().file;
    std::fs::write(folder.join("mine.png"), PNG).unwrap();
    let reads = Reads::of(Some(pictures));
    let shown = |file: &std::path::Path| {
        let asked = serde_json::from_value(json!({ "file": file })).unwrap();
        Fetches::<TalkPicture>::fetch(&reads, asked, &Budget::of(Duration::from_secs(5))).unwrap()
    };
    let picture = TalkPictureOutput::Shown {
        media_type: "image/png".into(),
        picture: STANDARD.encode(PNG),
    };
    assert_eq!(shown(&file), picture);
    assert_eq!(shown(&folder.join("mine.png")), TalkPictureOutput::Gone);
}

/// The crash tests run on Unix alone.
#[cfg(unix)]
pub(crate) mod crash {
    use act_door::{CatalogueBuilder, Door};
    use base64::Engine as _;
    use base64::engine::general_purpose::STANDARD;
    use serde_json::json;

    use super::{PNG, Reads, kept_in, talk_picture_keep, talk_pictures_delete};
    use crate::act_crash_tests::Scene;
    use crate::test_folder::TestFolder;

    pub(crate) fn keep_scene(door: Door) -> Scene {
        let folder = TestFolder::canonical("sent-pictures");
        let pictures = kept_in(&folder);
        let mut catalogue = CatalogueBuilder::with_door(door);
        catalogue.act::<talk_picture_keep::TalkPictureKeep>(Reads::of(Some(pictures.clone())));
        Scene {
            catalogue,
            input: json!({ "picture": STANDARD.encode(PNG) }),
            flips: pictures.folder().to_path_buf(),
            keeps: Box::new(folder),
        }
    }

    pub(crate) fn delete_scene(door: Door) -> Scene {
        let folder = TestFolder::canonical("sent-pictures");
        let pictures = kept_in(&folder);
        let flips = pictures.keep(PNG).unwrap().file;
        let mut catalogue = CatalogueBuilder::with_door(door);
        catalogue.act::<talk_pictures_delete::TalkPicturesDelete>(Reads::of(Some(pictures)));
        Scene {
            catalogue,
            input: json!({}),
            flips,
            keeps: Box::new(folder),
        }
    }
}
