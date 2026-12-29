use started_work::StartedWork;

#[cfg(all(test, unix))]
pub(crate) use new_task_setting_keep::tests::{Desk, keep_scene};
#[cfg(all(test, unix))]
pub(crate) use new_task_settings_start_over::tests::start_over_scene;

#[cfg(test)]
mod generated_types_tests;

act_door::operations! {
    pub(crate) register for StartedWork;
    act new_task_setting_keep::NewTaskSettingKeep;
    act new_task_settings_start_over::NewTaskSettingsStartOver;
    fetch new_task_settings::NewTaskSettings;
    fetch new_task_settings_projects::NewTaskSettingsProjects;
}
