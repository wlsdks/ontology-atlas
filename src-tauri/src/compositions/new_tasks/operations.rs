use started_work::StartedWork;

#[cfg(all(test, unix))]
pub(crate) use new_task_setting_keep::tests::keep_scene;

#[cfg(test)]
mod generated_types_tests;

act_door::operations! {
    pub(crate) register for StartedWork;
    act new_task_setting_keep::NewTaskSettingKeep;
    fetch new_task_settings::NewTaskSettings;
}
