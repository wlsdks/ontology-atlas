use std::sync::Arc;

use act_door::{
    AnswerJson, Catalogue, CatalogueBuilder, Dispatched, DuplicateOperation, Failure, PageMint,
};
use serde_json::Value;
use tauri::Runtime;
use tauri::ipc::{Invoke, InvokeBody, InvokeResolver, Response};

#[cfg(test)]
mod tests;

/// The app's invoke handler: the catalogue answers the names it holds, and `command_list` answers
/// every other name as if nothing stood before it.
pub(crate) fn handler<R: Runtime>(
    command_list: impl Fn(Invoke<R>) -> bool + Send + Sync + 'static,
) -> impl Fn(Invoke<R>) -> bool + Send + Sync + 'static {
    Arc::new(PageTransport {
        mint: PageMint::take().expect("the app installs one invoke handler"),
        catalogue: app_catalogue().expect("every operation has a name of its own"),
    })
    .before(command_list)
}

/// Every operation the app answers. A name used twice fails here, in a test before any launch.
fn app_catalogue() -> Result<Catalogue, DuplicateOperation> {
    CatalogueBuilder::default().build()
}

struct PageTransport {
    mint: PageMint,
    catalogue: Catalogue,
}

impl PageTransport {
    fn before<R: Runtime>(
        self: Arc<Self>,
        command_list: impl Fn(Invoke<R>) -> bool + Send + Sync + 'static,
    ) -> impl Fn(Invoke<R>) -> bool + Send + Sync + 'static {
        move |invoke| match self.dispatch(&invoke) {
            Err(Failure::UnknownOperation) => command_list(invoke),
            Ok(Dispatched::Pending(fetch)) => {
                tauri::async_runtime::spawn_blocking(move || reply(invoke.resolver, fetch.run()));
                true
            }
            Ok(Dispatched::Answered(answer)) => {
                reply(invoke.resolver, Ok(answer));
                true
            }
            Err(failure) => {
                reply(invoke.resolver, Err(failure));
                true
            }
        }
    }

    fn dispatch<R: Runtime>(&self, invoke: &Invoke<R>) -> Result<Dispatched, Failure> {
        let input = match invoke.message.payload() {
            InvokeBody::Json(input) => input,
            InvokeBody::Raw(_) => &Value::Null,
        };
        self.catalogue
            .dispatch(&self.mint.caller(), invoke.message.command(), input)
    }
}

/// The page receives what a `#[tauri::command]` would send it: the value alone, or the code of the
/// failure as the rejection.
fn reply<R: Runtime>(resolver: InvokeResolver<R>, answer: Result<AnswerJson, Failure>) {
    match answer {
        Ok(answer) => resolver.resolve(Response::new(answer.into_string())),
        Err(failure) => resolver.reject(failure.code()),
    }
}
