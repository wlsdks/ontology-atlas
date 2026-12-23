use std::sync::{Arc, OnceLock};

use act_door::{
    AnswerJson, Catalogue, CatalogueBuilder, Dispatched, DuplicateOperation, Failure, PageMint,
};
use serde_json::Value;
use tauri::ipc::{Invoke, InvokeBody, Response};
use tauri::{AppHandle, Manager, Runtime};

#[cfg(test)]
pub(crate) mod tests;

/// Adds every operation the app answers, each bound to what it reads of the app.
pub(crate) type Register<R> = fn(&AppHandle<R>, &mut CatalogueBuilder);

/// The app's invoke handler: the catalogue of what `register` adds answers the names it holds, and
/// `command_list` answers every other name as if nothing stood before it.
pub(crate) fn handler<R: Runtime>(
    register: Register<R>,
    command_list: impl Fn(Invoke<R>) -> bool + Send + Sync + 'static,
) -> impl Fn(Invoke<R>) -> bool + Send + Sync + 'static {
    let mint = PageMint::take().expect("the app installs one invoke handler");
    PageTransport::new(Arc::new(mint), register).before(command_list)
}

fn catalogue_of<R: Runtime>(
    app: &AppHandle<R>,
    register: Register<R>,
) -> Result<Catalogue, DuplicateOperation> {
    let mut catalogue = CatalogueBuilder::default();
    register(app, &mut catalogue);
    catalogue.build()
}

/// The handler is installed before the app and its state exist, so the first call builds the
/// catalogue: a call carries the app.
struct PageTransport<R: Runtime> {
    mint: Arc<PageMint>,
    register: Register<R>,
    catalogue: OnceLock<Catalogue>,
}

impl<R: Runtime> PageTransport<R> {
    fn new(mint: Arc<PageMint>, register: Register<R>) -> Self {
        Self {
            mint,
            register,
            catalogue: OnceLock::new(),
        }
    }

    fn before(
        self,
        command_list: impl Fn(Invoke<R>) -> bool + Send + Sync + 'static,
    ) -> impl Fn(Invoke<R>) -> bool + Send + Sync + 'static {
        move |invoke| match self.dispatch(&invoke) {
            Err(Failure::UnknownOperation) => command_list(invoke),
            Ok(Dispatched::Pending(fetch)) => {
                tauri::async_runtime::spawn_blocking(move || reply(invoke, fetch.run()));
                true
            }
            Ok(Dispatched::Answered(answer)) => {
                reply(invoke, Ok(answer));
                true
            }
            Err(failure) => {
                reply(invoke, Err(failure));
                true
            }
        }
    }

    fn dispatch(&self, invoke: &Invoke<R>) -> Result<Dispatched, Failure> {
        let message = &invoke.message;
        let input = match message.payload() {
            InvokeBody::Json(input) => input,
            InvokeBody::Raw(_) => &Value::Null,
        };
        self.catalogue(message.webview_ref().app_handle()).dispatch(
            &self.mint.caller(),
            message.command(),
            input,
        )
    }

    /// A name used twice fails here, in a test before any launch.
    fn catalogue(&self, app: &AppHandle<R>) -> &Catalogue {
        self.catalogue.get_or_init(|| {
            catalogue_of(app, self.register).expect("every operation has a name of its own")
        })
    }
}

/// The page receives what a `#[tauri::command]` would send it: the value alone, or the code of the
/// failure as the rejection. The app log names the operation and the code; an error under the
/// failure is not written, since it can quote what the page sent.
fn reply<R: Runtime>(invoke: Invoke<R>, answer: Result<AnswerJson, Failure>) {
    match answer {
        Ok(answer) => invoke.resolver.resolve(Response::new(answer.into_string())),
        Err(failure) => {
            let code = failure.code();
            log::warn!("operation {} failed: {code}", invoke.message.command());
            invoke.resolver.reject(code);
        }
    }
}
