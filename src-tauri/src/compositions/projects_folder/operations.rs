use folder_projects::Desk;

#[cfg(all(test, unix))]
pub(crate) use projects_folder_change::tests::crash::change_scene;

#[cfg(test)]
mod generated_types_tests;

act_door::operations! {
    pub(crate) register for Desk;
    fetch projects_folder_as_one::ProjectsFolderAsOne;
    act projects_folder_change::ProjectsFolderChange;
    fetch projects_folder_choices::ProjectsFolderChoices;
    cue projects_folder_choose::ProjectsFolderChoose;
    cue projects_folder_look_again::ProjectsFolderLookAgain;
    fetch projects_folder_map::ProjectsFolderMap;
    query projects_folder_opened::ProjectsFolderOpened;
    cue projects_folder_reopen::ProjectsFolderReopen;
    query projects_folder_seen::ProjectsFolderSeen;
    cue projects_folder_stop::ProjectsFolderStop;
}
