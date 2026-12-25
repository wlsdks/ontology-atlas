use folder_projects::Desk;

#[cfg(test)]
mod generated_types_tests;

act_door::operations! {
    pub(crate) register for Desk;
    cue projects_folder_look_again::ProjectsFolderLookAgain;
    query projects_folder_seen::ProjectsFolderSeen;
    cue projects_folder_stop::ProjectsFolderStop;
}
