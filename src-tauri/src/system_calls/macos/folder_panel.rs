//! The planning folder chooser: an `NSOpenPanel` whose delegate validates each folder the person
//! moves to. `define_class!` spells its protocol conformances and selector methods `unsafe`;
//! nothing else here is.

use crate::planning::picker::PickerBinding;
use objc2::rc::Retained;
use objc2::runtime::{AnyObject, Bool, ProtocolObject};
use objc2::{define_class, msg_send, DefinedClass, MainThreadOnly};
use objc2_app_kit::{NSModalResponseOK, NSOpenPanel, NSOpenSavePanelDelegate};
use objc2_foundation::{
    ns_string, MainThreadMarker, NSDictionary, NSError, NSLocalizedDescriptionKey, NSObject,
    NSObjectProtocol, NSString, NSURL,
};
use std::{cell::RefCell, fs::File, path::PathBuf};

#[derive(Default)]
struct DelegateState {
    binding: RefCell<PickerBinding>,
    error_message: String,
}
fn selection_error(message: &str) -> Retained<NSError> {
    let message = NSString::from_str(message);
    // SAFETY: `NSLocalizedDescriptionKey` is an immutable constant Foundation initialises before
    // any code runs; reading the static only copies the reference.
    let key = unsafe { NSLocalizedDescriptionKey };
    let info: Retained<NSDictionary<NSString, AnyObject>> =
        NSDictionary::from_slices(&[key], &[message.as_ref()]);
    // SAFETY: the user info maps the description key to an `NSString`, the value type NSError
    // documents for it.
    unsafe {
        NSError::errorWithDomain_code_userInfo(ns_string!("AtlasPlanningSelection"), 1, Some(&info))
    }
}
define_class!(
    #[unsafe(super(NSObject))]
    #[thread_kind = MainThreadOnly]
    #[ivars = DelegateState]
    struct PlanningPanelDelegate;
    unsafe impl NSObjectProtocol for PlanningPanelDelegate {}
    unsafe impl NSOpenSavePanelDelegate for PlanningPanelDelegate {}
    impl PlanningPanelDelegate {
        #[unsafe(method(panelSelectionDidChange:))]
        fn selection_changed(&self, panel: &NSOpenPanel) {
            let urls = panel.URLs();
            let path = if urls.len() == 1 {
                urls.objectAtIndex(0).path().map(|value| PathBuf::from(value.to_string()))
            } else {
                panel.directoryURL().and_then(|url| url.path()).map(|value| PathBuf::from(value.to_string()))
            };
            let _ = self.ivars().binding.borrow_mut().observe(path.as_deref());
        }
        #[unsafe(method(panel:didChangeToDirectoryURL:))]
        fn directory_changed(&self, _panel: &AnyObject, url: Option<&NSURL>) {
            let path = url.and_then(|value| value.path()).map(|value| PathBuf::from(value.to_string()));
            let _ = self.ivars().binding.borrow_mut().observe(path.as_deref());
        }
        #[unsafe(method(panel:validateURL:error:))]
        fn validate_url(&self, _panel: &AnyObject, url: &NSURL, error: *mut *mut NSError) -> Bool {
            let path = url.path().map(|value| PathBuf::from(value.to_string()));
            let valid = path.as_deref().is_some_and(|path| self.ivars().binding.borrow_mut().validate(path));
            if !valid && !error.is_null() {
                // SAFETY: AppKit passes a valid out pointer, checked for null above; the error is
                // autoreleased, as the `error:` out-parameter convention requires.
                unsafe { *error = Retained::autorelease_ptr(selection_error(&self.ivars().error_message)); }
            }
            valid.into()
        }
    }
);
impl PlanningPanelDelegate {
    fn new(mtm: MainThreadMarker, error_message: String) -> Retained<Self> {
        let this = Self::alloc(mtm).set_ivars(DelegateState {
            binding: RefCell::new(PickerBinding::default()),
            error_message,
        });
        // SAFETY: `init` on NSObject, the superclass, after the ivars were set; it returns the
        // same initialised object.
        unsafe { msg_send![super(this), init] }
    }
}

pub(crate) fn choose_folder(error_message: &str) -> Result<Option<(PathBuf, File)>, String> {
    let mtm = MainThreadMarker::new().ok_or("picker-main-thread-required")?;
    let panel = NSOpenPanel::openPanel(mtm);
    panel.setCanChooseFiles(false);
    panel.setCanChooseDirectories(true);
    panel.setAllowsMultipleSelection(false);
    let delegate = PlanningPanelDelegate::new(mtm, error_message.chars().take(512).collect());
    // The delegate property is weak and must remain retained through runModal.
    // SAFETY: `delegate` is retained by this frame until after `runModal` returns, so the weak
    // reference the panel keeps never dangles while the panel can call it.
    unsafe {
        panel.setDelegate(Some(ProtocolObject::from_ref(&*delegate)));
    }
    let initial = panel
        .directoryURL()
        .and_then(|url| url.path())
        .map(|value| PathBuf::from(value.to_string()));
    let _ = delegate
        .ivars()
        .binding
        .borrow_mut()
        .observe(initial.as_deref());
    let response = panel.runModal();
    if response != NSModalResponseOK {
        return delegate.ivars().binding.borrow_mut().finish(false, None);
    }
    let urls = panel.URLs();
    let path = if urls.len() == 1 {
        urls.objectAtIndex(0)
            .path()
            .map(|value| PathBuf::from(value.to_string()))
    } else {
        None
    };
    let result = delegate
        .ivars()
        .binding
        .borrow_mut()
        .finish(true, path.as_deref());
    result
}

#[cfg(test)]
mod tests {
    #[test]
    fn validation_error_uses_the_supplied_localized_recovery_message() {
        let message = "The folder changed. Choose it again.";
        assert_eq!(
            super::selection_error(message)
                .localizedDescription()
                .to_string(),
            message
        );
    }
}
