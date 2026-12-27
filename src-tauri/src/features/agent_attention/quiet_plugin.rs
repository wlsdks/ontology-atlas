use tauri::plugin::{Plugin, TauriPlugin};
use tauri::{AppHandle, Runtime};

/// The notification plugin without the script it injects into every page. That script replaces
/// `window.Notification` and, at each page load, calls the plugin's `is_permission_granted`,
/// which the window's capability refuses, leaving a rejected promise. The page never uses the
/// web Notification API, so the plugin keeps its Rust side only: its setup still manages the
/// state a notification is sent by, and its page commands are not routed at all.
pub(super) struct NotificationWithoutPageScript<R: Runtime>(TauriPlugin<R>);

pub(super) fn notification_plugin<R: Runtime>() -> NotificationWithoutPageScript<R> {
    NotificationWithoutPageScript(tauri_plugin_notification::init())
}

impl<R: Runtime> Plugin<R> for NotificationWithoutPageScript<R> {
    fn name(&self) -> &'static str {
        self.0.name()
    }

    fn initialize(
        &mut self,
        app: &AppHandle<R>,
        config: serde_json::Value,
    ) -> Result<(), Box<dyn std::error::Error>> {
        self.0.initialize(app, config)
    }

    /// `initialization_script_2` defaults to this one, so neither form injects anything.
    fn initialization_script(&self) -> Option<String> {
        None
    }

    fn on_event(&mut self, app: &AppHandle<R>, event: &tauri::RunEvent) {
        self.0.on_event(app, event);
    }

    /// The page reaches notifications only through the `attention_notify` cue.
    fn extend_api(&mut self, _invoke: tauri::ipc::Invoke<R>) -> bool {
        false
    }
}

#[cfg(test)]
mod tests {
    use tauri::Manager;
    use tauri::plugin::Plugin;
    use tauri_plugin_notification::Notification;

    #[test]
    fn the_first_operation_of_the_app_can_already_send_a_notification() {
        let app = tauri::test::mock_app();
        let needs = super::super::Needs::of(app.handle());
        assert!(needs.0.can_notify());
    }

    #[test]
    fn atlas_can_notify_before_any_page_asked_for_an_operation() {
        let app = tauri::test::mock_app();
        crate::features::load(app.handle());
        let given = app.try_state::<Notification<tauri::test::MockRuntime>>();
        assert!(given.is_some());
    }

    #[test]
    fn the_notification_plugin_runs_without_its_page_script() {
        let inner = tauri_plugin_notification::init::<tauri::test::MockRuntime>();
        assert!(inner.initialization_script().is_some());
        let plugin = super::notification_plugin::<tauri::test::MockRuntime>();
        assert_eq!(plugin.name(), "notification");
        assert!(plugin.initialization_script().is_none());
        assert!(plugin.initialization_script_2().is_none());
    }
}
