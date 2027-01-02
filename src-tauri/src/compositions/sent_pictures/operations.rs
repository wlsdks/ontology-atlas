use super::reads::Reads;

#[cfg(test)]
mod generated_types_tests;
#[cfg(test)]
pub(crate) mod picture_tests;

act_door::operations! {
    pub(crate) register for Reads;
    act talk_picture_keep::TalkPictureKeep;
    fetch talk_picture::TalkPicture;
    fetch talk_pictures_held::TalkPicturesHeld;
    act talk_pictures_delete::TalkPicturesDelete;
}
